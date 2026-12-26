// 可破坏场景物：路灯、树木、路牌、锥桶、街道设施、围栏……统一登记，供物理查询与联机同步。纯 JS，与渲染无关
// 布置只由世界数据决定，所有玩家生成的编号一致，因此联机时只需发送编号
import { HALF, SIZE, GN, GV, CELL } from './layout.js';
import { hash2, clamp } from '../core/noise.js';

// r 碰撞半径 h 高度 m 质量kg；F 根部屈服力（牛，无 F 表示没有固定，可直接撞飞）；D 屈服多少米后断裂；hl 半长（长条物）
export const KIND = {
  cone: { r: .18, h: .72, m: 4 }, barrel: { r: .3, h: .95, m: 48 }, barrier: { r: .24, h: .92, m: 36, hl: .55 }, bin: { r: .29, h: .95, m: 22 }, bench: { r: .28, h: .85, m: 46, hl: .7 }, planter: { r: .42, h: .75, m: 210 }, news: { r: .27, h: 1.2, m: 38 }, crate: { r: .4, h: .8, m: 30 }, bale: { r: .6, h: 1.2, m: 170 },
  sign: { r: .05, h: 2.6, m: 14, F: 13e3, D: .1 }, chevron: { r: .06, h: 1.4, m: 12, F: 11e3, D: .1, hl: .3 }, hydrant: { r: .15, h: .78, m: 55, F: 55e3, D: .07 }, bollard: { r: .08, h: .95, m: 28, F: 62e3, D: .1 }, fence: { r: .05, h: 1.15, m: 26, F: 9e3, D: .08, hl: 1.2 },
  lamp: { r: .11, h: 9, m: 115, F: 88e3, D: .16 },
};
export const KINDS = Object.keys(KIND);
const TREE_R = [.32, .34, .24], TREE_H = [21, 13, 10.5], TC = 256, TN = SIZE / TC, TYPES = 4, RC = 32, RN = Math.ceil(SIZE / RC);
const cellOf = (x, z) => Math.floor((z + HALF) / RC) * RN + Math.floor((x + HALF) / RC);

export class Things {
  constructor(W, ground, lamps = []) {
    this.W = W; this.ground = ground; this.props = []; this.lamps = []; this.trees = new Map(); this.cells = new Map(); this.ver = 0; this.o = {}; this.r = {};
    this.layout(); for (let i = 0; i < lamps.length; i += 5) { const s = lamps[i + 4]; this.put(this.lamps, 'lamp', lamps[i], lamps[i + 1], lamps[i + 2], lamps[i + 3], s); }
  }
  put(list, k, x, y, z, yaw, s = 1) { const K = KIND[k], p = { k, g: list === this.lamps ? 'l' : 'p', id: list.length, cx: x, cz: z, x, y, z, yaw, s, r: K.r * (k === 'lamp' ? 1 : s), h: K.h * s, m: K.m * s ** 3, F: K.F, D: K.D, hl: (K.hl || 0) * s, def: 0, gone: 0 }; list.push(p); const c = cellOf(x, z), a = this.cells.get(c); if (a) a.push(p); else this.cells.set(c, [p]); return p; }
  // 离道路、建筑都有余量才放
  free(x, z, y, m = .4) { const r = this.ground.road(x, z, y + 1, this.r); if (r.road && r.d < m) return false; const b = this.ground.boxesNear(x, z); if (b) for (const q of b) { const dx = x - q.x, dz = z - q.z; if (Math.abs(dx * q.ca + dz * q.sa) < q.hw + m && Math.abs(-dx * q.sa + dz * q.ca) < q.hd + m) return false; } return true; }
  layout() {
    const W = this.W, G = this.ground, o = this.o, P = (k, x, z, yref, yaw, s, m) => { if (Math.abs(x) > HALF - 20 || Math.abs(z) > HALF - 20 || !this.free(x, z, yref, m)) return null; G.at(x, z, yref + 1, o); if (Math.abs(o.h - yref) > 3 || o.ny < .86 || o.h < 1.2 || G.water(x, z) > o.h - .3) return null; return this.put(this.props, k, x, o.h, z, yaw, s); };
    W.roads.forEach((r, ri) => {
      const n = r.p.length / 3, p = r.p, fr = (i) => { const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3, tx = p[b] - p[a], tz = p[b + 2] - p[a + 2], l = Math.hypot(tx, tz) || 1; return [p[i * 3], p[i * 3 + 1], p[i * 3 + 2], tx / l, tz / l]; }, at = (i, lat, k, face = 0, s, m) => { if (r.id === 'windy' && Math.abs(i - n * .755) * r.ds < 26) return null; /* 主菜单展示位，不挡镜头 */ const [x, y, z, tx, tz] = fr(i); return P(k, x - tz * lat, z + tx * lat, y, Math.atan2(tx, tz) + face, s, m); }, clear = (i, sd) => !(r.rail[i] & sd) && !r.bridge[i] && r.nd[i] > 22, H = (i, q) => hash2(ri * 131 + q, i, 77); const per = (m) => Math.max(1, Math.round(m / r.ds));
      if (!r.grid && r.type !== 'highway') {
        for (let i = per(60); i < n - 4; i += per(210)) { const s = H(i, 1) < .5 ? 1 : -1; if (clear(i, s < 0 ? 1 : 2)) at(i, s * (r.hw + 1.25), 'sign', s > 0 ? Math.PI : 0, 1); }
        for (let i = 4; i < n - 5; i += per(12)) { const a = fr(i - 3), b = fr(i + 3), c = a[3] * b[4] - a[4] * b[3]; if (Math.abs(c) < .42) continue; const s = c > 0 ? -1 : 1; if (clear(i, s < 0 ? 1 : 2)) at(i, s * (r.hw + 1.5), 'chevron', 0, 1); }
      }
      if (r.type === 'avenue' || r.type === 'road') for (let i = per(140); i < n - per(50); i += per(620)) { if (H(i, 2) > .62 || r.nd[i] < 40) continue; const s = H(i, 3) < .5 ? 1 : -1, sd = s < 0 ? 1 : 2; for (let k = 0; k < 9; k++) { const j = i + Math.round(k * 4 / r.ds); if (j < n - 1 && clear(j, sd)) at(j, s * (r.hw + .42), k === 0 || k === 8 ? 'barrel' : k === 4 ? 'barrier' : 'cone', k === 4 ? Math.PI / 2 : 0, 1, .15); } }
      if (r.type === 'road' || r.type === 'dirt') {
        for (let i = per(80); i < n - per(60); i += per(170)) { if (H(i, 4) > .5) continue; const s = H(i, 5) < .5 ? 1 : -1, sd = s < 0 ? 1 : 2, lat = s * (r.hw + 3.2), m = 6 + (H(i, 6) * 8 | 0); let [x, y, z, tx, tz] = fr(i); x -= tz * lat; z += tx * lat; let last = null; for (let k = 0; k < m; k++) { const j = Math.min(n - 2, i + Math.floor(k * 2.4 / r.ds)); if (!clear(j, sd)) break; const f = fr(j), u = k * 2.4 - (j - i) * r.ds, cx = f[0] + f[3] * u - f[4] * lat, cz = f[2] + f[4] * u + f[3] * lat, q = P('fence', cx, cz, f[1], Math.atan2(-f[4], f[3]), 1, 1); if (!q || (last != null && Math.abs(q.y - last) > .55)) { if (q) this.pop(q); break; } last = q.y; } }
        for (let i = per(150); i < n - 6; i += per(300)) { if (H(i, 7) > .42) continue; const s = H(i, 8) < .5 ? 1 : -1, c = 2 + (H(i, 9) * 4 | 0), lat = s * (r.hw + 7 + H(i, 10) * 7); for (let k = 0; k < c; k++) { const f = fr(Math.min(n - 2, i + (k * 2.6 / r.ds | 0))); const x = f[0] - f[4] * (lat + (k % 2) * 1.9) + f[3] * k * .8, z = f[2] + f[3] * (lat + (k % 2) * 1.9) + f[4] * k * .8; G.at(x, z, f[1] + 1, o); if (o.surf === 2 && o.ny > .965) P('bale', x, z, f[1], H(i, 20 + k) * 6.28, .92 + H(i, 30 + k) * .16, 2); } }
      }
    });
    // 街区人行道：垃圾桶、长椅、消防栓、报箱、花坛、隔离桩；港口与工业区再加货箱
    W.blocks.forEach((b, bi) => {
      const ca = Math.cos(b.rot), sa = Math.sin(b.rot), pt = (u, v) => [b.x + ca * u - sa * v, b.z + sa * u + ca * v]; let e = 0; for (const [ax, len, off] of [[0, b.w, b.d / 2 - .75], [0, b.w, -b.d / 2 + .75], [1, b.d, b.w / 2 - .75], [1, b.d, -b.w / 2 + .75]]) { e++; for (let t = 5, k = 0; t < len - 4; t += 11 + hash2(bi, e * 50 + k, 3) * 7, k++) { const h = hash2(bi * 7 + e, k, 9), u = t - len / 2, [x, z] = ax ? pt(off, u) : pt(u, off), yaw = -b.rot + (ax ? Math.PI / 2 : 0) + (off < 0 ? Math.PI : 0), K = b.park ? (h < .55 ? 'bench' : h < .8 ? 'bin' : 'planter') : h < .24 ? 'bin' : h < .42 ? 'bench' : h < .54 ? 'hydrant' : h < .66 ? 'news' : h < .86 ? 'planter' : 'bollard'; if (K === 'bollard') for (let q = 0; q < 3; q++) { const [x1, z1] = ax ? pt(off, u + q * 1.5) : pt(u + q * 1.5, off); P(K, x1, z1, b.y, yaw, 1, .25); } else P(K, x, z, b.y, yaw, 1, .3); } }
      if (hash2(bi, 5, 21) < .16) { const [x, z] = pt((hash2(bi, 6, 21) - .5) * b.w * .8, b.d / 2 - 2.6), n = 3 + (hash2(bi, 7, 21) * 4 | 0); for (let q = 0; q < n; q++) { const [x1, z1] = [x + ca * (q % 3) * 1.02 - sa * -(q / 3 | 0) * 1.02, z + sa * (q % 3) * 1.02 + ca * -(q / 3 | 0) * 1.02]; P(hash2(bi, 40 + q, 1) < .25 ? 'barrel' : 'crate', x1, z1, b.y, -b.rot + (hash2(bi, 60 + q, 1) - .5) * .3, 1, .4); } }
    });
  }
  pop(p) { this.props.pop(); const a = this.cells.get(cellOf(p.cx, p.cz)); a.splice(a.indexOf(p), 1); }
  tree(e, t) { let p = this.trees.get(e); if (p) return p; const T = this.W.trees, s = T[e * 4 + 3], r = TREE_R[t] * s; p = { k: 'tree', g: 't', id: e, t, cx: T[e * 4], cz: T[e * 4 + 2], x: T[e * 4], y: T[e * 4 + 1], z: T[e * 4 + 2], s, r, h: TREE_H[t] * s, m: 170 * (r / .2) ** 2, F: 150e3 * (r / .2) ** 3, D: .22, def: 0, gone: 0 }; this.trees.set(e, p); return p; }
  typeOf(e) { const T = this.W.trees, X = this.W.treeIdx; if (!(e >= 0 && e * 4 < T.length)) return -1; const ci = Math.floor((T[e * 4 + 2] + HALF) / TC) * TN + Math.floor((T[e * 4] + HALF) / TC); for (let t = 0; t < 3; t++) { const o = X[(ci * TYPES + t) * 2]; if (e >= o && e < o + X[(ci * TYPES + t) * 2 + 1]) return t; } return -1; }
  // 附近的柱状物；长条物返回离查询点最近的位置
  posts(x, z, r, out) {
    out.length = 0; const T = this.W.trees, X = this.W.treeIdx, u0 = Math.floor((x - r + HALF) / RC), u1 = Math.floor((x + r + HALF) / RC), v0 = Math.floor((z - r + HALF) / RC), v1 = Math.floor((z + r + HALF) / RC);
    for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) { const a = this.cells.get(v * RN + u); if (a) for (const p of a) { if (p.gone) continue; const dx = x - p.cx, dz = z - p.cz, l = r + p.hl; if (dx * dx + dz * dz > l * l) continue; if (p.hl) { const cs = Math.cos(p.yaw), sn = -Math.sin(p.yaw), q = clamp(dx * cs + dz * sn, -p.hl, p.hl); p.x = p.cx + cs * q; p.z = p.cz + sn * q; } out.push(p); } }
    if (T && X) for (let j = Math.floor((z - r + HALF) / TC); j <= Math.floor((z + r + HALF) / TC); j++) for (let i = Math.floor((x - r + HALF) / TC); i <= Math.floor((x + r + HALF) / TC); i++) { if (i < 0 || j < 0 || i >= TN || j >= TN) continue; const ci = j * TN + i; for (let t = 0; t < 3; t++) { const o = X[(ci * TYPES + t) * 2], n = X[(ci * TYPES + t) * 2 + 1]; for (let e = o; e < o + n; e++) { const dx = T[e * 4] - x, dz = T[e * 4 + 2] - z; if (dx * dx + dz * dz < r * r) { const p = this.tree(e, t); if (!p.gone) out.push(p); } } } }
    return out;
  }
  // 按同步编号取物体：'p' 街道设施 'l' 路灯 't' 树
  get(g, id) { id |= 0; if (g === 'p') return this.props[id]; if (g === 'l') return this.lamps[id]; if (g === 't') { const t = this.typeOf(id); return t < 0 ? null : this.tree(id, t); } return null; }
  kill(p) { if (p.gone) return false; p.gone = 1; p.t = 0; this.ver++; return true; }
  heal(p) { p.gone = 0; p.def = 0; this.ver++; }
}
