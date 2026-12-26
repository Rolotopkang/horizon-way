// 物理世界查询：地面高度 / 法线 / 材质、护栏、静态碰撞体。纯 JS，浏览器与 Node 测试共用
import { HALF, CELL, GN, GV, SIZE, LAKE_Y, LAKE, POND, POND_Y } from './layout.js';
import { clamp, lerp, smooth, sat, polyDist } from '../core/noise.js';
import { Rails } from './rails.js';

export const SURF = { asphalt: 0, dirt: 1, grass: 2, sand: 3, rock: 4, snow: 5, pave: 6 };
// 抓地系数、滚阻、颠簸幅度（米）
export const SURF_PROP = [
  { mu: 1, roll: .012, bump: .0015, name: '沥青' }, { mu: .72, roll: .03, bump: .018, name: '土路' }, { mu: .6, roll: .055, bump: .022, name: '草地' }, { mu: .52, roll: .1, bump: .016, name: '沙地' }, { mu: .66, roll: .03, bump: .03, name: '岩石' }, { mu: .4, roll: .05, bump: .01, name: '积雪' }, { mu: .95, roll: .014, bump: .003, name: '铺装' },
];
const RC = 32, RN = Math.ceil(SIZE / RC), REACH = 13;

export class Ground {
  constructor(W) {
    this.H = W.H; this.biome = W.biome; this.norm = W.norm; this.roads = W.roads; this.W = W; this.wet = 0; this.snow = 0; this.snowLine = 640;
    const cells = new Map(); const push = (k, v) => { const c = cells.get(k); if (c) c.push(v); else cells.set(k, [v]); };
    W.roads.forEach((r, ri) => {
      const n = r.p.length / 3; r.n = n; r.len = (r.closed ? n : n - 1) * r.ds;
      for (let i = 0; i < (r.closed ? n : n - 1); i++) {
        const a = i * 3, b = ((i + 1) % n) * 3, m = r.hw + REACH;
        const x0 = Math.floor((Math.min(r.p[a], r.p[b]) - m + HALF) / RC), x1 = Math.floor((Math.max(r.p[a], r.p[b]) + m + HALF) / RC), z0 = Math.floor((Math.min(r.p[a + 2], r.p[b + 2]) - m + HALF) / RC), z1 = Math.floor((Math.max(r.p[a + 2], r.p[b + 2]) + m + HALF) / RC);
        for (let u = x0; u <= x1; u++) for (let v = z0; v <= z1; v++) if (u >= 0 && v >= 0 && u < RN && v < RN) push(v * RN + u, ri * 65536 + i);
      }
    });
    this.rails = new Rails(W.roads); this.cells = new Map(); for (const [k, v] of cells) this.cells.set(k, Int32Array.from(v));
    // 街区人行道
    this.blk = new Map(); W.blocks.forEach((b) => { b.ca = Math.cos(b.rot); b.sa = Math.sin(b.rot); this.insert(this.blk, b, b.x, b.z, Math.hypot(b.w, b.d) / 2); });
    this.col = new Map(); this.colliders = []; for (const b of W.buildings) this.addBox(b.x, b.z, b.w, b.d, b.rot, b.y - 2, b.h + 2);
    this._c = []; this._r = { h: -1e9, road: null, i: 0, t: 0, lat: 0, d: 1e9 };
  }
  insert(map, o, x, z, r) { const x0 = Math.floor((x - r + HALF) / RC), x1 = Math.floor((x + r + HALF) / RC), z0 = Math.floor((z - r + HALF) / RC), z1 = Math.floor((z + r + HALF) / RC); for (let u = x0; u <= x1; u++) for (let v = z0; v <= z1; v++) { const k = v * RN + u, c = map.get(k); if (c) c.push(o); else map.set(k, [o]); } }
  addBox(x, z, w, d, rot, y, h, extra) { const o = { x, z, hw: w / 2, hd: d / 2, ca: Math.cos(rot), sa: Math.sin(rot), y0: y, y1: y + h, r: Math.hypot(w, d) / 2, id: this.colliders.length, ...extra }; this.colliders.push(o); this.insert(this.col, o, x, z, o.r + 1); return o; }
  boxesNear(x, z) { return this.col.get(Math.floor((z + HALF) / RC) * RN + Math.floor((x + HALF) / RC)); }
  terrain(x, z) {
    const H = this.H, u = clamp((x + HALF) / CELL, 0, GN - .001), v = clamp((z + HALF) / CELL, 0, GN - .001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * GV + i;
    return a + b <= 1 ? H[k] + (H[k + 1] - H[k]) * a + (H[k + GV] - H[k]) * b : H[k + GV + 1] + (H[k + GV] - H[k + GV + 1]) * (1 - a) + (H[k + 1] - H[k + GV + 1]) * (1 - b);
  }
  // 路面高度：交叉口处低等级道路贴合高等级道路，网格与物理使用同一函数，保证完全一致
  road(x, z, yRef = 1e9, out = this._r) {
    out.road = null; out.h = -1e9; out.d = 1e9;
    const c = this.cells.get(Math.floor((z + HALF) / RC) * RN + Math.floor((x + HALF) / RC)); if (!c) return out;
    const L = this._c; L.length = 0;
    for (let q = 0; q < c.length; q++) {
      const v = c[q], ri = v >> 16, i = v & 65535, r = this.roads[ri], p = r.p, a = i * 3, b = ((i + 1) % r.n) * 3;
      const ex = p[b] - p[a], ez = p[b + 2] - p[a + 2], wx = x - p[a], wz = z - p[a + 2], l2 = ex * ex + ez * ez, t0 = (wx * ex + wz * ez) / l2, t = t0 < 0 ? 0 : t0 > 1 ? 1 : t0, dx = wx - ex * t, dz = wz - ez * t, d2 = dx * dx + dz * dz, lim = r.hw + REACH;
      if (d2 > lim * lim) continue;
      const h = p[a + 1] + (p[b + 1] - p[a + 1]) * t; if (h > yRef + 1.6) continue;
      let e = null; for (const o of L) if (o.r === r && Math.abs(o.h - h) < 4) { e = o; break; }
      if (e) { if (d2 < e.d2) { e.d2 = d2; e.i = i; e.t = t; e.h = h; e.lat = (wx * -ez + wz * ex) / Math.sqrt(l2); } } else L.push({ r, d2, i, t, h, lat: (wx * -ez + wz * ex) / Math.sqrt(l2) });
    }
    if (!L.length) return out;
    for (const o of L) o.d = Math.sqrt(o.d2) - o.r.hw;
    // 主道路 = 覆盖该点、等级最高者
    let m = null; for (const o of L) { if (!m) { m = o; continue; } const io = o.d <= 0, im = m.d <= 0; if (io && im ? o.r.pri > m.r.pri && o.h > m.h - 3 || o.h > m.h + 3 : io || (!im && o.d < m.d)) m = o; }
    let h = m.h; if (L.length > 1) { L.sort((a, b) => a.r.pri - b.r.pri); for (const o of L) if (o !== m && o.r.pri > m.r.pri && Math.abs(o.h - m.h) < 3) h = lerp(h, o.h, 1 - smooth(0, 12, Math.max(0, o.d))); }
    out.road = m.r; out.i = m.i; out.t = m.t; out.lat = m.lat; out.d = m.d; out.h = h; return out;
  }
  // 综合地面：o.{h,nx,ny,nz,surf,road,...}
  at(x, z, y, o) {
    const T = this.terrain(x, z); let h = T, surf = -1; const r = this.road(x, z, y, this._r); o.road = null;
    const bi = Math.min(GN, Math.max(0, Math.round((z + HALF) / CELL))) * GV + Math.min(GN, Math.max(0, Math.round((x + HALF) / CELL)));
    if (r.road && r.d < 1.6) {
      const rh = r.d <= 0 ? r.h : r.h - r.d / 1.6 * .45;
      if (rh > T - .4) {
        h = rh; surf = r.road.type === 'dirt' ? 1 : r.d > 0 ? 1 : 0; const p = r.road.p, a = r.i * 3, b = ((r.i + 1) % r.road.n) * 3, ex = p[b] - p[a], ez = p[b + 2] - p[a + 2], l = Math.hypot(ex, ez), g = (p[b + 1] - p[a + 1]) / l; const q = 1 / Math.sqrt(1 + g * g); o.nx = -g * ex / l * q; o.ny = q; o.nz = -g * ez / l * q;
        o.road = r.road; o.ri = r.i; o.rt = r.t; o.lat = r.lat; o.rd = r.d; if (r.road.bridge[r.i]) o.bridge = true; else o.bridge = false;
      }
    }
    if (surf < 0) {
      const bl = this.blk.get(Math.floor((z + HALF) / RC) * RN + Math.floor((x + HALF) / RC)); o.nx = 0; o.ny = 1; o.nz = 0;
      if (bl) for (const b of bl) { const dx = x - b.x, dz = z - b.z, u = Math.abs(dx * b.ca + dz * b.sa) - b.w / 2, v = Math.abs(-dx * b.sa + dz * b.ca) - b.d / 2, m = Math.max(u, v); if (m < 0 && y > b.y - 2) { h = b.y + .15 * Math.min(1, -m / .3); surf = 6; break; } }
      if (surf < 0) {
        const e = .8, hx = this.terrain(x + e, z) - this.terrain(x - e, z), hz = this.terrain(x, z + e) - this.terrain(x, z - e), l = Math.hypot(hx, 2 * e, hz); o.nx = -hx / l; o.ny = 2 * e / l; o.nz = -hz / l;
        const B = this.biome, N = this.norm, k = bi * 4; surf = B[k + 2] > 120 ? 6 : B[k] > 110 ? (o.ny < .9 ? 4 : 3) : N[k + 2] > 90 ? 3 : o.ny < .76 ? 4 : B[k + 3] > 100 || B[k + 1] > 120 ? 1 : 2; if (surf === 1 && B[k + 1] > 120) surf = 2;
        if (h > this.snowLine + 60 && surf !== 4) surf = 5;
      }
    }
    o.h = h; o.surf = surf; o.terr = T; return o;
  }
  water(x, z) { // 该处水面高度（无水则 -1e9）
    const T = this.terrain(x, z); if (T < 0) return 0; if (T < LAKE_Y && z < -1500 && z > -3200 && x > -2200 && x < 1000 && polyDist(LAKE, x, z) > -40) return LAKE_Y; if (T < POND_Y && Math.hypot(x - POND.c[0], z - POND.c[1]) < 112) return POND_Y; return -1e9;
  }
  grip(surf, x) { let m = SURF_PROP[surf].mu; if (this.snow > .3) m = Math.min(m, surf === 0 || surf === 6 ? .74 : .5); if (this.wet > 0) m *= 1 - this.wet * (surf === 0 || surf === 6 ? .2 : .14); return m; }
}
