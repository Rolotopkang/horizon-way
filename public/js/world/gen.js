// 世界生成器：地形高度场、路网纵断面、城市街区、建筑、植被。确定性生成 —— 所有联机玩家得到同一个世界
import { clamp, lerp, sat, smooth, hypot, rng, hash2, noise, fbm, ridged, polyDist } from '../core/noise.js';
import * as L from './layout.js';
const { HALF, SIZE, CELL, GN, GV, LAKE_Y, POND_Y } = L;

const CSTEP = 40, CN = SIZE / CSTEP + 1;
function coarse(fn) {
  const a = new Float32Array(CN * CN);
  for (let j = 0, k = 0; j < CN; j++) for (let i = 0; i < CN; i++, k++) a[k] = fn(-HALF + i * CSTEP, -HALF + j * CSTEP);
  const f = (x, z) => {
    const u = (x + HALF) / CSTEP, v = (z + HALF) / CSTEP;
    if (u < 0 || v < 0 || u >= CN - 1 || v >= CN - 1) return fn(x, z);
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * CN + i;
    return (a[k] * (1 - fu) + a[k + 1] * fu) * (1 - fv) + (a[k + CN] * (1 - fu) + a[k + CN + 1] * fu) * fv;
  };
  return f;
}

export function makeRaw() {
  const coast = coarse((x, z) => polyDist(L.COAST, x, z));
  const cliff = coarse((x, z) => { polyDist(L.COAST, x, z); const i = polyDist.i, t = polyDist.t, n = L.COAST.length; return lerp(L.COAST[i][2], L.COAST[(i + 1) % n][2], t); });
  const lake = coarse((x, z) => polyDist(L.LAKE, x, z));
  const desert = coarse((x, z) => polyDist(L.DESERT, x, z));
  const ring = coarse((x, z) => polyDist(L.RING, x, z));
  const nl = coarse((x, z) => polyDist(L.NEWLEAF_RING, x, z));
  const T = Object.fromEntries(L.TOWNS.map((t) => [t.id, t]));
  const LM = Object.fromEntries(L.LANDMARKS.map((t) => [t.id, t.p]));
  const harborC = L.P(1090, 876), sunC = L.P(1225, 795), cliffC = L.P(1168, 126), terrC = L.P(1218, 432), outC = L.P(884, 700), capeC = L.P(1428, 925);
  const D = (p, x, z) => hypot(x - p[0], z - p[1]);

  const harborMask = (x, z) => 1 - smooth(.72, 1, hypot((x - harborC[0]) / 1750, (z - harborC[1]) / 720));
  const desertF = (x, z) => smooth(-70, 170, desert(x + noise(x / 260, z / 260) * 90, z + noise(x / 240 + 9, z / 240) * 90));

  function height(x, z) {
    const hm = harborMask(x, z);
    const wk = 1 - hm;
    const wx = (noise(x / 330, z / 330) * 34 + noise(x / 95, z / 95 + 5) * 11) * wk, wz = (noise(x / 310 + 31, z / 310) * 34 + noise(x / 90 + 17, z / 90) * 11) * wk;
    let c = cliff(x, z);
    const bw = lerp(.35, 1, c);
    let d = coast(x + wx * bw, z + wz * bw);
    for (const s of L.ISLES) {
      const di = s.r - D(s.c, x + wx * 1.6, z + wz * 1.6);
      if (di > d) { d = di; c = s.cliff; }
    }
    if (d < 0) { // 海底
      const beach = -Math.min(55, -d * .042), rock = -Math.min(55, 2 + -d * .42);
      let u = lerp(beach, rock, smooth(.15, .6, c));
      if (hm > 0) u = lerp(u, -Math.min(9, -d * 1.6), hm);
      return u;
    }
    // 内陆起伏
    const inland = smooth(0, 1000, d);
    let h = 8 + 44 * inland + fbm(x / 950, z / 950, 3) * 46 * smooth(150, 900, d) + fbm(x / 270 + 4, z / 270, 3) * 13 * smooth(90, 420, d);
    // 西部丘陵
    const hw = smooth(-2300, -4300, x);
    h += hw * (46 + 80 * fbm(x / 760 + 8, z / 760, 4)) * smooth(2300, 900, z);
    // 梯田山
    {
      const q = hypot((x - terrC[0]) / 1300, (z - terrC[1]) / 830), k = 1 - smooth(.1, 1, q);
      if (k > 0) {
        let t = h + 125 * k + 16 * k * noise(x / 240, z / 240);
        const st = 8.5, n = t / st, f = n - Math.floor(n);
        const tq = (Math.floor(n) + smooth(.68, 1, f)) * st;
        h = lerp(t, tq, .92 * smooth(.02, .22, k));
      }
    }
    // 北部 / 西部雪山
    const mN = smooth(-3500, -6700, z + 330 * noise(x / 1100, z / 1100)) * (1 - smooth(150, 1500, x));
    const mW = smooth(-4330, -6900, x + 280 * noise(x / 900 + 5, z / 900));
    const m = Math.max(mN, mW);
    if (m > 0) h += Math.pow(m, 1.15) * (420 + 2150 * ridged(x / 2700 + 1.7, z / 2700 + .4, 6)) + Math.min(1, m * 5) * 34 * ridged(x / 420, z / 420, 3);
    // 通天崖
    {
      const q = D(cliffC, x + noise(x / 300, z / 300) * 80, z + noise(x / 280 + 3, z / 280) * 80) / 1230;
      if (q < 1) {
        const k = 1 - smooth(.06, 1, q);
        h += 420 * Math.pow(k, 1.12) + smooth(-3950, -4600, z) * k * 330 * ridged(x / 640, z / 640, 4);
      }
    }
    // 天文台山 / 城堡山 / 遗迹山
    { const q = D(LM.obs, x, z) / 340; if (q < 1) h = Math.max(h, LAKE_Y + 6 + 96 * (1 - smooth(.12, 1, q)) + 5 * noise(x / 40, z / 40) * smooth(.15, .3, q)); }
    { const q = D(LM.castle, x + noise(x / 70, z / 70) * 22, z + noise(x / 66 + 4, z / 66) * 22) / 330; if (q < 1) h = lerp(h, 62 + 88 * (1 - smooth(.3, 1, q)) + 9 * ridged(x / 60, z / 60, 3) * smooth(.3, .5, q) * smooth(1, .7, q), smooth(1, .82, q)); }
    { const q = D(LM.ruin, x + noise(x / 70, z / 70) * 20, z + noise(x / 60 + 4, z / 60) * 20) / 240; if (q < 1) h += 58 * (1 - smooth(.28, 1, q)); }
    // 红岩沙漠
    const df = desertF(x, z);
    if (df > 0) {
      const mm = smooth(1050, 1750, x);
      const dx = x + noise(x / 170, z / 170) * 60;
      const dune = Math.pow(1 - Math.abs(noise(dx / 210, z / 330 + 3)), 2) * 17 + fbm(x / 420, z / 420, 2) * 12;
      const n = fbm(x / 560 + 2.2, z / 560 + .7, 4) + .16 * smooth(1500, 2700, x);
      const step = (a, b) => smooth(a, b, n);
      const mesa = step(.0, .05) * 26 + step(.1, .14) * 30 + step(.2, .235) * 34 + step(.3, .33) * 26;
      let r = 20 + lerp(dune, 6 + mesa + 5 * noise(x / 60, z / 60), mm);
      const qo = D(outC, x + noise(x / 50, z / 50) * 26, z + noise(x / 50 + 6, z / 50) * 26) / 215;
      if (qo < 1) r += 34 * smooth(1, .7, qo) + 26 * smooth(.62, .45, qo);
      h = lerp(h, r, df);
    }
    // 灯塔角
    { const q = D(capeC, x, z) / 460; if (q < 1) h = lerp(h, 16 + 34 * (1 - smooth(.1, .95, q)), smooth(1, .7, q)); }
    // 风语岛
    { const s = L.ISLES[0], q = D(s.c, x, z) / s.r; if (q < 1.1) h = 32 + s.h * Math.pow(1 - smooth(.05, 1.05, q), 1.2) + 10 * fbm(x / 120, z / 120, 3); }
    { const s = L.ISLES[1], q = D(s.c, x, z) / s.r; if (q < 1.1) h = s.h; }
    // 回音峡谷：沿路两侧耸起岩壁
    { const q = D(LM.echo, x, z); if (q < 520) { const k = 1 - smooth(120, 520, q); h += k * 90 * Math.abs(noise(x / 210 + .3, z / 210)) + k * 24; } }
    // 翡翠瀑布：上游台地与下方水潭
    {
      const fx = x - L.FALLS.c[0], fz = z - (L.FALLS.c[1] + 42);
      const q = hypot(fx, fz + 210) / 330;
      const up = smooth(1, .55, q) * smooth(14, -12, fz + Math.abs(fx) * -.12 + noise(x / 26, z / 26) * 6);
      if (up > 0) h = lerp(h, L.FALLS.top + 4 * noise(x / 60, z / 60) + Math.min(10, Math.abs(fx) * .12), up);
      const pd = D(L.POND.c, x + noise(x / 40, z / 40) * 14, z + noise(x / 40 + 3, z / 40) * 14);
      const low = smooth(300, 150, pd) * smooth(-14, 14, fz);
      if (low > 0) h = lerp(h, POND_Y + 3 + Math.max(0, pd - 130) * .06, low);
      if (pd < L.POND.r) h = Math.min(h, POND_Y - 5 * smooth(L.POND.r, 45, pd) + 1.2 * smooth(L.POND.r - 12, L.POND.r, pd));
    }
    // 湖
    {
      const lw = noise(x / 180, z / 180) * 26 + noise(x / 60, z / 60) * 7;
      const dl = lake(x, z) + lw;
      if (dl > 0) h = LAKE_Y + .6 - 16 * smooth(0, 190, dl) - Math.min(1.2, dl * .12);
      else if (dl > -420) { const o = -dl; h = Math.max(lerp(LAKE_Y + .6 + o * .05, h, smooth(10, 170, o)), Math.min(LAKE_Y + .6 + o * .05, LAKE_Y + 4.5 - Math.max(0, o - 90) * .09)); }
    }
    // 城市场地整平
    { const t = smooth(-330, -55, ring(x, z)); if (t > 0) h = lerp(h, T.horizon.flat, t); }
    { const t = smooth(-300, -45, nl(x, z)); if (t > 0) h = lerp(h, T.newleaf.flat, t); }
    { const q = D(T.cedar.p, x, z), t = 1 - smooth(260, 520, q); if (t > 0) h = lerp(h, T.cedar.flat + fbm(x / 300, z / 300, 2) * 5, t); }
    { const q = D(T.falls.p, x, z), t = 1 - smooth(300, 560, q); if (t > 0) h = lerp(h, T.falls.flat + fbm(x / 260, z / 260, 2) * 14, t); }
    { const q = hypot((x - sunC[0]) / 1.25, z - sunC[1]), t = 1 - smooth(480, 720, q); if (t > 0) h = lerp(h, T.sunset.flat, t); }
    // 岸线剖面
    const beachH = lerp(Math.min(h, .25 + d * .05), h, smooth(45, 330, d));
    const cliffH = smooth(-2, 34 + 10 * noise(x / 55, z / 55), d) * Math.max(h * .8, Math.min(h, 14) + 20 * c) + (h * .2) * smooth(30, 160, d);
    let r = lerp(beachH, cliffH, smooth(.2, .62, c));
    if (hm > 0) r = lerp(r, Math.max(3.7 * smooth(-1, 5, d), lerp(3.7, h, smooth(120, 520, d))), hm);
    return r;
  }
  return { height, coast, cliff, lake, desertF, ring, nl, harborMask };
}

// ---------- 道路 ----------
function catmull(pts, closed) { // 向心 Catmull-Rom → 2m 稠密点
  const n = pts.length, out = [], g = (i) => closed ? pts[(i + n) % n] : i < 0 ? [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]] : i >= n ? [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]] : pts[i];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    const t1 = Math.sqrt(hypot(b[0] - a[0], b[1] - a[1])) || 1e-3, t2 = Math.sqrt(hypot(c[0] - b[0], c[1] - b[1])) || 1e-3, t3 = Math.sqrt(hypot(d[0] - c[0], d[1] - c[1])) || 1e-3;
    const seg = Math.max(2, Math.ceil(hypot(c[0] - b[0], c[1] - b[1]) / 2));
    const m1 = [0, 1].map((k) => t2 * ((b[k] - a[k]) / t1 - (c[k] - a[k]) / (t1 + t2) + (c[k] - b[k]) / t2));
    const m2 = [0, 1].map((k) => t2 * ((c[k] - b[k]) / t2 - (d[k] - b[k]) / (t2 + t3) + (d[k] - c[k]) / t3));
    for (let s = 0; s < seg; s++) {
      const t = s / seg, q = t * t, w = q * t;
      out.push([0, 1].map((k) => (2 * w - 3 * q + 1) * b[k] + (w - 2 * q + t) * m1[k] + (-2 * w + 3 * q) * c[k] + (w - q) * m2[k]));
    }
  }
  if (!closed) out.push(pts[n - 1].slice(0, 2));
  return out;
}
function resample(p, ds, closed) {
  const pts = closed ? [...p, p[0]] : p;
  let len = 0; const cum = [0];
  for (let i = 1; i < pts.length; i++) { len += hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(len); }
  const n = Math.max(2, Math.round(len / ds)), out = [];
  let k = 0;
  for (let i = 0; i < (closed ? n : n + 1); i++) {
    const s = (i / n) * len;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
    out.push([lerp(pts[k][0], pts[k + 1][0], t), lerp(pts[k][1], pts[k + 1][1], t)]);
  }
  return out;
}
function smoothPts(p, it, closed) {
  const n = p.length;
  for (let q = 0; q < it; q++) {
    const o = p.map((v) => v.slice());
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const a = o[(i - 1 + n) % n], b = o[(i + 1) % n];
      p[i][0] = o[i][0] * .5 + (a[0] + b[0]) * .25; p[i][1] = o[i][1] * .5 + (a[1] + b[1]) * .25;
    }
  }
  return p;
}
const PRI = { dirt: 0, street: 1, mountain: 2, road: 3, avenue: 4, highway: 5 };

function buildRoads(rawH) {
  const roads = [];
  const add = (def, pts, closed) => {
    const t = L.ROAD_TYPES[def.type];
    roads.push({ id: def.id, name: def.name, type: def.type, cat: def.cat, closed: !!closed, w: t.w, hw: t.w / 2, pts, pri: PRI[def.type] + (roads.length % 17) * .01, grid: def.grid });
  };
  for (const r of L.ROADS) {
    const base = r.raw ? r.raw.map((p) => p.slice(0, 2)) : r.pts.map(([x, y]) => L.P(x, y));
    let p = resample(catmull(base, r.closed), 4, r.closed);
    p = smoothPts(p, r.type === 'highway' ? 60 : r.type === 'mountain' ? 9 : 24, r.closed);
    add(r, resample(p, 4, r.closed), r.closed);
  }
  // 端点吸附到相邻道路，形成真正的 T 形路口
  const nearest = (x, z, self, skipI) => {
    let b = { d: 1e9 };
    for (const o of roads) {
      const n = o.pts.length;
      for (let i = 0; i < (o.closed ? n : n - 1); i++) {
        if (o === self && Math.abs(i - skipI) < 45) continue;
        const a = o.pts[i], c = o.pts[(i + 1) % n], ex = c[0] - a[0], ez = c[1] - a[1];
        const t = sat(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez + 1e-9));
        const qx = a[0] + ex * t, qz = a[1] + ez * t, d = hypot(x - qx, z - qz);
        if (d < b.d) b = { d, x: qx, z: qz, o };
      }
    }
    return b;
  };
  for (const r of roads) if (!r.closed) for (const end of [0, 1]) {
    const i0 = end ? r.pts.length - 1 : 0, e = r.pts[i0], b = nearest(e[0], e[1], r, i0);
    if (b.d < 95) {
      const dx = b.x - e[0], dz = b.z - e[1], m = Math.min(r.pts.length - 1, 28);
      for (let k = 0; k <= m; k++) { const p = r.pts[end ? i0 - k : k], f = 1 - smooth(0, m, k); p[0] += dx * f; p[1] += dz * f; }
    }
  }
  // 城市街道网格
  const grids = [];
  const trunk = roads.filter((r) => r.type !== 'dirt');
  for (const g of L.CITY_GRIDS) {
    const rr = roads.find((r) => r.id === (g.town === 'horizon' ? 'ring' : g.town === 'newleaf' ? 'nlring' : '?'));
    const poly = rr ? rr.pts.filter((_, i) => i % 5 === 0) : g.ring;
    let cx = 0, cz = 0; for (const p of poly) { cx += p[0] / poly.length; cz += p[1] / poly.length; }
    const ca = Math.cos(g.angle), sa = Math.sin(g.angle);
    const W = (u, v) => [cx + u * ca - v * sa, cz + u * sa + v * ca];
    const nU = Math.ceil(1500 / g.sx), nV = Math.ceil(1300 / g.sz), us = [], vs = [];
    const inside = (x, z) => polyDist(poly, x, z) > 0 && !(g.plaza && hypot(x - g.plaza.p[0], z - g.plaza.p[1]) < g.plaza.r);
    if (g.plaza) {
      const pp = []; for (let i = 0; i < 120; i++) { const a = i / 120 * Math.PI * 2; pp.push([g.plaza.p[0] + Math.cos(a) * g.plaza.r, g.plaza.p[1] + Math.sin(a) * g.plaza.r]); }
      add({ id: 'plaza', name: '中央环岛', type: 'avenue', cat: 'city', grid: 1 }, resample(pp, 4, true), true);
    }
    const line = (axis, k) => {
      const major = k % g.boulevardEvery === 0;
      const o = k * (axis ? g.sz : g.sx) + (axis ? g.sz : g.sx) * .5;
      const lim = 1600; let run = null;
      for (let s = -lim; s <= lim; s += 4) {
        const p = axis ? W(s, o) : W(o, s), inn = inside(p[0], p[1]);
        if (inn && !run) run = [p];
        else if (inn) run.push(p);
        if ((!inn || s >= lim) && run) {
          if (run.length > 30 && !rr) for (const end of [0, 1]) { // 无环路的城镇：街道端头接入最近干道
            const e = run[end ? run.length - 1 : 0], q = run[end ? run.length - 2 : 1], dx = (e[0] - q[0]) / 4, dz = (e[1] - q[1]) / 4;
            for (let d = 0; d <= 170; d += 3) { const x = e[0] + dx * d, z = e[1] + dz * d; if (polyDist(L.COAST, x, z) < 12) break; let hit = null; for (const r of trunk) for (const p of r.pts) if (hypot(p[0] - x, p[1] - z) < 5) { hit = p; break; } if (hit) { run[end ? 'push' : 'unshift']([hit[0], hit[1]]); break; } }
          }
          if (run.length > 30) add({ id: `${g.town}-${axis ? 'v' : 'u'}${k}-${roads.length}`, name: L.TOWNS.find((t) => t.id === g.town).name + (axis ? '横' : '纵') + '街', type: major ? 'avenue' : 'street', cat: 'city', grid: 1 }, resample([run[0], run[run.length - 1]], 8, false), false);
          run = null;
        }
      }
      return major ? L.ROAD_TYPES.avenue.w : L.ROAD_TYPES.street.w;
    };
    for (let i = -nU; i <= nU; i++) us.push({ o: i * g.sx + g.sx * .5, w: line(0, i) });
    for (let j = -nV; j <= nV; j++) vs.push({ o: j * g.sz + g.sz * .5, w: line(1, j) });
    grids.push({ ...g, poly, W, us, vs, cx, cz });
  }
  // 交叉检测
  const H = new Map(), CS = 40, key = (i, j) => i * 4096 + j;
  roads.forEach((r, ri) => {
    const n = r.pts.length;
    for (let i = 0; i < (r.closed ? n : n - 1); i++) {
      const a = r.pts[i], b = r.pts[(i + 1) % n];
      const x0 = Math.floor((Math.min(a[0], b[0]) + HALF - 1) / CS), x1 = Math.floor((Math.max(a[0], b[0]) + HALF + 1) / CS), z0 = Math.floor((Math.min(a[1], b[1]) + HALF - 1) / CS), z1 = Math.floor((Math.max(a[1], b[1]) + HALF + 1) / CS);
      for (let u = x0; u <= x1; u++) for (let v = z0; v <= z1; v++) { const k = key(u, v); if (!H.has(k)) H.set(k, []); H.get(k).push([ri, i]); }
    }
  });
  const nodes = [], seen = new Set();
  for (const list of H.values()) for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
    const [ra, ia] = list[p], [rb, ib] = list[q];
    if (ra === rb && (Math.abs(ia - ib) < 40)) continue;
    const kk = ra < rb ? `${ra},${ia},${rb},${ib}` : `${rb},${ib},${ra},${ia}`;
    if (seen.has(kk)) continue;
    const A = roads[ra], B = roads[rb], a = A.pts[ia], b = A.pts[(ia + 1) % A.pts.length], c = B.pts[ib], d = B.pts[(ib + 1) % B.pts.length];
    const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den, e = .3;
    if (t < -e || t > 1 + e || u < -e || u > 1 + e) continue;
    seen.add(kk);
    const x = a[0] + rx * t, z = a[1] + rz * t, ja = t > .5 ? (ia + 1) % A.pts.length : ia, jb = u > .5 ? (ib + 1) % B.pts.length : ib;
    if (nodes.some((o) => hypot(o.x - x, o.z - z) < 6 && ((o.a === ra && o.b === rb) || (o.a === rb && o.b === ra)))) continue;
    nodes.push({ x, z, a: ra, ia: ja, b: rb, ib: jb });
  }
  // ---- 纵断面求解：高斯平滑 + 坡度限制 + 路口高程同步 ----
  for (const r of roads) {
    const n = r.pts.length, h = new Float32Array(n), raw = new Float32Array(n);
    r.ds = r.grid && r.type !== 'avenue' ? hypot(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]) : hypot(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]);
    for (let i = 0; i < n; i++) raw[i] = h[i] = rawH(r.pts[i][0], r.pts[i][1]);
    // 水面 → 桥
    const minDry = 4.2;
    for (let i = 0; i < n; i++) if (raw[i] < 2.2) {
      let j = i; while (j < n - 1 && raw[j + 1] < 2.2) j++;
      const len = (j - i + 1) * r.ds, h0 = Math.max(minDry, h[Math.max(0, i - 12)]), h1 = Math.max(minDry, j + 12 < n ? raw[j + 12] : raw[n - 1]);
      const arch = r.id === 'east' ? 13 : r.id === 'windy' ? 7 : 1.5;
      for (let k = i; k <= j; k++) { const t = (k - i + 1) / (j - i + 2); h[k] = Math.max(minDry + 1, lerp(h0, h1, t)) + arch * Math.sin(Math.PI * t) * sat(len / 220); }
      i = j;
    } else h[i] = Math.max(raw[i], minDry);
    r.h = h; r.raw = raw;
  }
  const tgrade = (r) => L.ROAD_TYPES[r.type].grade;
  const at = (r, i) => r.closed ? (i + r.pts.length) % r.pts.length : clamp(i, 0, r.pts.length - 1);
  const blur = (r, sigma, it) => {
    const n = r.pts.length, w = Math.max(1, Math.round(sigma / r.ds)); let h = r.h;
    for (let q = 0; q < it; q++) {
      const o = new Float32Array(n); let s = 0;
      for (let k = -w; k <= w; k++) s += h[at(r, k)];
      for (let i = 0; i < n; i++) { o[i] = s / (2 * w + 1); s += h[at(r, i + w + 1)] - h[at(r, i - w)]; }
      h = o;
    }
    r.h = h;
  };
  const limit = (r) => {
    const n = r.pts.length, g = tgrade(r) * r.ds, lo = Float32Array.from(r.h), hi = Float32Array.from(r.h);
    for (let q = 0; q < (r.closed ? 2 : 1); q++) {
      for (let i = r.closed ? 0 : 1; i < n; i++) { const j = at(r, i - 1); lo[i] = Math.min(lo[i], lo[j] + g); hi[i] = Math.max(hi[i], hi[j] - g); }
      for (let i = r.closed ? n - 1 : n - 2; i >= 0; i--) { const j = at(r, i + 1); lo[i] = Math.min(lo[i], lo[j] + g); hi[i] = Math.max(hi[i], hi[j] - g); }
    }
    for (let i = 0; i < n; i++) r.h[i] = (lo[i] + hi[i]) / 2;
  };
  const shift = (r, i0, dh) => {
    const m = Math.ceil(Math.max(50, (Math.abs(dh) / tgrade(r)) * 1.7) / r.ds), n = r.pts.length;
    for (let k = -m; k <= m; k++) { let i = i0 + k; if (r.closed) i = (i + n * 4) % n; else if (i < 0 || i >= n) continue; r.h[i] += dh * (1 - smooth(0, m, Math.abs(k))); }
  };
  const wild = roads.filter((r) => !r.grid), wn = nodes.filter((o) => !(roads[o.a].grid && roads[o.b].grid));
  for (const r of wild) { blur(r, L.ROAD_TYPES[r.type].smooth, 2); limit(r); }
  // 近距离并行路段：低等级道路贴合高等级道路标高
  const pairs = [];
  {
    const hs = new Map(); roads.forEach((r, ri) => r.pts.forEach((p, i) => { const k = Math.floor((p[0] + HALF) / 40) * 512 + Math.floor((p[1] + HALF) / 40); if (!hs.has(k)) hs.set(k, []); hs.get(k).push([ri, i]); }));
    roads.forEach((r, ri) => { if (r.grid || r.id.endsWith('ring')) return; r.pts.forEach((p, i) => { const a = Math.floor((p[0] + HALF) / 40), b = Math.floor((p[1] + HALF) / 40); let best = 1e9, bq = 0, bj = 0; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const [q, j] of hs.get((a + u) * 512 + b + v) || []) { const o = roads[q]; if (q === ri || !(o.grid || o.pri > r.pri)) continue; const d = hypot(o.pts[j][0] - p[0], o.pts[j][1] - p[1]) - o.hw - r.hw; if (d < best) { best = d; bq = q; bj = j; } } if (best < 15) pairs.push([r, i, roads[bq], bj, 1 - smooth(3, 15, best)]); }); });
  }
  const pairSync = () => { for (const [r, i, o, j, w] of pairs) r.h[i] = lerp(r.h[i], o.h[j], w); };
  for (let it = 0; it < 90; it++) {
    for (const o of wn) {
      const A = roads[o.a], B = roads[o.b], dh = B.h[o.ib] - A.h[o.ia];
      if (Math.abs(dh) < .004) continue;
      const fa = A.grid || A.id.endsWith('ring'), fb = B.grid || B.id.endsWith('ring'), wa = fa ? 0 : fb ? 1 : A.pri < B.pri ? .68 : .32;
      if (wa > 0) shift(A, o.ia, dh * wa); if (wa < 1) shift(B, o.ib, -dh * (1 - wa));
    }
    pairSync();
    if (it < 70) for (const r of wild) { if (it % 3 === 0) limit(r); blur(r, 9, 1); }
  }
  for (let q = 0; q < 3; q++) { for (const r of wild) blur(r, 6, 1); pairSync(); }
  for (const r of roads) for (let i = 0; i < r.pts.length; i++) r.h[i] = Math.max(r.h[i], 3.4);
  // 路口：标线淡出 + 连接图
  for (const r of roads) { r.nd = new Float32Array(r.pts.length).fill(60); r.nodes = []; }
  for (const o of nodes) {
    const A = roads[o.a], B = roads[o.b];
    for (const [R, i0, other] of [[A, o.ia, B], [B, o.ib, A]]) {
      R.nodes.push(i0);
      const rad = other.hw + .6, m = Math.ceil((rad + 62) / R.ds);
      for (let k = -m; k <= m; k++) { let i = i0 + k; if (R.closed) i = at(R, i); else if (i < 0 || i >= R.pts.length) continue; R.nd[i] = Math.min(R.nd[i], hypot(R.pts[i][0] - o.x, R.pts[i][1] - o.z) - rad); }
    }
    o.y = (A.h[o.ia] + B.h[o.ib]) / 2;
  }
  return { roads, nodes, grids };
}

// ---------- 主流程 ----------
export function generateWorld(progress = () => {}) {
  const T0 = Date.now();
  progress(.02, '勘测地形…');
  const R = makeRaw();
  // 10m 基础网格
  const BN = 1025, BS = 10, base = new Float32Array(BN * BN);
  for (let j = 0, k = 0; j < BN; j++) {
    for (let i = 0; i < BN; i++, k++) base[k] = R.height(-HALF + i * BS, -HALF + j * BS);
    if ((j & 127) === 0) progress(.02 + .3 * j / BN, '抬升雪山与海岸…');
  }
  const baseAt = (x, z) => {
    const u = clamp((x + HALF) / BS, 0, BN - 1.001), v = clamp((z + HALF) / BS, 0, BN - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * BN + i;
    return (base[k] * (1 - a) + base[k + 1] * a) * (1 - b) + (base[k + BN] * (1 - a) + base[k + BN + 1] * a) * b;
  };
  progress(.33, '铺设路网…');
  const { roads, nodes, grids } = buildRoads(baseAt);
  // 5m 细网格
  progress(.42, '雕刻地貌细节…');
  const H = new Float32Array(GV * GV);
  for (let j = 0, k = 0; j < GV; j++) for (let i = 0; i < GV; i++, k++) {
    const bi = i >> 1, bj = j >> 1, b = bj * BN + bi;
    let h;
    if (!(i & 1) && !(j & 1)) h = base[b];
    else if (!(j & 1)) h = (base[b] + base[b + 1]) / 2;
    else if (!(i & 1)) h = (base[b] + base[b + BN]) / 2;
    else h = (base[b] + base[b + 1] + base[b + BN] + base[b + BN + 1]) / 4;
    H[k] = h;
  }
  // 小尺度起伏（岩壁更粗糙）
  for (let j = 1; j < GV - 1; j++) for (let i = 1; i < GV - 1; i++) {
    const k = j * GV + i, h = H[k]; if (h < 4) continue;
    const s = Math.min(1.6, (Math.abs(H[k + 1] - H[k - 1]) + Math.abs(H[k + GV] - H[k - GV])) / 10);
    const x = -HALF + i * CELL, z = -HALF + j * CELL;
    if (s > .25) H[k] = h + (noise(x / 23, z / 23) * 3.2 + noise(x / 11, z / 11) * 1.4) * (s - .25);
    else H[k] = h + noise(x / 34, z / 34) * .5 * Math.min(1, s * 12);
  }
  // 道路开挖 / 填方
  progress(.5, '开挖路基…');
  const rd = new Float32Array(GV * GV).fill(1e9), rh = new Float32Array(GV * GV);
  for (const r of roads) {
    const n = r.pts.length; r.bridge = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const g = baseAt(r.pts[i][0], r.pts[i][1]); r.bridge[i] = g < 1.2 || r.h[i] - g > (r.type === 'mountain' || r.type === 'dirt' ? 26 : 13) ? 1 : 0; }
    // 去除碎片段
    for (let q = 0; q < 2; q++) { const v = q ? 1 : 0; for (let i = 0; i < n; i++) if (r.bridge[i] === v) { let j = i; while (j < n - 1 && r.bridge[j + 1] === v) j++; if ((j - i + 1) * r.ds < (v ? 24 : 40) && i > 0 && j < n - 1) for (let k = i; k <= j; k++) r.bridge[k] = 1 - v; i = j; } }
  }
  const REACH = 78;
  for (const r of roads) {
    const n = r.pts.length;
    for (let i = 0; i < (r.closed ? n : n - 1); i++) {
      const i2 = (i + 1) % n; if (r.bridge[i] && r.bridge[i2]) continue;
      const a = r.pts[i], b = r.pts[i2], ha = r.h[i], hb = r.h[i2], ex = b[0] - a[0], ez = b[1] - a[1], el = ex * ex + ez * ez + 1e-9;
      const rr = r.hw + (r.grid ? 12 : REACH);
      const x0 = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - rr + HALF) / CELL)), x1 = Math.min(GN, Math.floor((Math.max(a[0], b[0]) + rr + HALF) / CELL));
      const z0 = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - rr + HALF) / CELL)), z1 = Math.min(GN, Math.floor((Math.max(a[1], b[1]) + rr + HALF) / CELL));
      for (let j = z0; j <= z1; j++) for (let u = x0; u <= x1; u++) {
        const x = -HALF + u * CELL, z = -HALF + j * CELL, t = sat(((x - a[0]) * ex + (z - a[1]) * ez) / el);
        const d = hypot(x - a[0] - ex * t, z - a[1] - ez * t) - r.hw, k = j * GV + u;
        const hh = ha + (hb - ha) * t; if (d < 6 && rd[k] < 6) { rh[k] = Math.min(rh[k], hh); rd[k] = Math.min(rd[k], d); } else if (d < rd[k]) { rd[k] = d; rh[k] = hh; }
      }
    }
  }
  const band = [];
  for (let k = 0; k < H.length; k++) if (rd[k] < REACH) {
    const d = rd[k], h = H[k], tgt = rh[k] - .32, M = 7.6;
    if (h < .5 && d > 2) continue; // 不填海
    if (d < M) H[k] = tgt;
    else { const W = clamp(Math.abs(h - tgt) * 1.5, 10, REACH - M); if (d < M + W) { H[k] = lerp(tgt, h, smooth(M, M + W, d)); band.push(k); } }
  }
  for (let q = 0; q < 3; q++) { const nv = new Float32Array(band.length); band.forEach((k, i) => { nv[i] = (H[k] * 2 + H[k - 1] + H[k + 1] + H[k - GV] + H[k + GV]) / 6; }); band.forEach((k, i) => { H[k] = nv[i]; }); }
  // 桥头：引桥段地形不得高出桥面
  for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) if (r.bridge[i] || r.bridge[i + 1]) {
    const a = r.pts[i], b = r.pts[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], el = ex * ex + ez * ez + 1e-9, rr = r.hw + 7.2, x0 = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - rr + HALF) / CELL)), x1 = Math.min(GN, Math.floor((Math.max(a[0], b[0]) + rr + HALF) / CELL)), z0 = Math.max(0, Math.ceil((Math.min(a[1], b[1]) - rr + HALF) / CELL)), z1 = Math.min(GN, Math.floor((Math.max(a[1], b[1]) + rr + HALF) / CELL));
    for (let j = z0; j <= z1; j++) for (let u = x0; u <= x1; u++) { const x = -HALF + u * CELL, z = -HALF + j * CELL, t = sat(((x - a[0]) * ex + (z - a[1]) * ez) / el); if (hypot(x - a[0] - ex * t, z - a[1] - ez * t) > rr) continue; const k = j * GV + u, hh = r.h[i] + (r.h[i + 1] - r.h[i]) * t - .32; if (H[k] > hh && H[k] < hh + 1.8) H[k] = hh; }
  }
  const HA = (x, z) => {
    const u = clamp((x + HALF) / CELL, 0, GN - .001), v = clamp((z + HALF) / CELL, 0, GN - .001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * GV + i;
    return a + b <= 1 ? H[k] + (H[k + 1] - H[k]) * a + (H[k + GV] - H[k]) * b : H[k + GV + 1] + (H[k + GV] - H[k + GV + 1]) * (1 - a) + (H[k + 1] - H[k + GV + 1]) * (1 - b);
  };
  // ---- 护栏：桥梁、临崖侧、高速两侧 ----
  {
    const hs = new Map(); roads.forEach((r, ri) => r.pts.forEach((p, i) => { const k = Math.floor((p[0] + HALF) / 40) * 512 + Math.floor((p[1] + HALF) / 40); if (!hs.has(k)) hs.set(k, []); hs.get(k).push([ri, i]); }));
    const clearOf = (ri, x, z) => { const a = Math.floor((x + HALF) / 40), b = Math.floor((z + HALF) / 40); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const [q, i] of hs.get((a + u) * 512 + b + v) || []) if (q !== ri && hypot(roads[q].pts[i][0] - x, roads[q].pts[i][1] - z) < roads[q].hw + 3.2) return false; return true; };
    roads.forEach((r, ri) => {
      const n = r.pts.length; r.rail = new Uint8Array(n); if (r.grid) return;
      for (const sd of [-1, 1]) {
        const f = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          const a = r.pts[r.closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = r.pts[r.closed ? (i + 1) % n : Math.min(n - 1, i + 1)], tl = hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / tl * sd, nz = (b[0] - a[0]) / tl * sd, [x, z] = r.pts[i];
          const drop = r.h[i] - HA(x + nx * (r.hw + 11), z + nz * (r.hw + 11));
          const need = r.bridge[i] || (r.type === 'highway' && r.id !== 'ring') || (r.id === 'ring') || drop > (r.type === 'dirt' ? 6 : 3.2);
          if (need && clearOf(ri, x + nx * (r.hw + .8), z + nz * (r.hw + .8))) f[i] = 1;
        }
        const run = (v, min) => { for (let i = 0; i < n; i++) if (f[i] === v) { let j = i; while (j < n - 1 && f[j + 1] === v) j++; if (j - i + 1 < min && i > 0 && j < n - 1) { let ok = v === 1; if (!v) { ok = true; for (let k = i; k <= j; k++) if (r.nd[k] < 16) ok = false; } if (ok) for (let k = i; k <= j; k++) f[k] = 1 - v; } i = j; } };
        run(0, 6); run(1, 5); for (let i = 0; i < n; i++) if (f[i]) r.rail[i] |= sd < 0 ? 1 : 2;
      }
    });
  }
  // ---- 建筑 ----
  progress(.6, '建设城市街区…');
  const occ = new Uint8Array(GN * GN);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) if (rd[j * GV + i] < 4) occ[j * GN + i] = 1;
  for (const r of roads) for (let i = 0; i < r.pts.length; i++) if (r.bridge[i]) { const [x, z] = r.pts[i], m = Math.ceil((r.hw + 6) / CELL), ci = Math.floor((x + HALF) / CELL), cj = Math.floor((z + HALF) / CELL); for (let u = -m; u <= m; u++) for (let v = -m; v <= m; v++) { const q = (cj + v) * GN + ci + u; if (q >= 0 && q < occ.length) occ[q] = 1; } }
  const rectCells = (x, z, w, d, rot, pad, fn) => {
    const ca = Math.cos(rot), sa = Math.sin(rot), hw = w / 2 + pad, hd = d / 2 + pad;
    for (let u = -hw; ; u = Math.min(hw, u + 4)) { for (let v = -hd; ; v = Math.min(hd, v + 4)) { const i = Math.floor((x + u * ca - v * sa + HALF) / CELL), j = Math.floor((z + u * sa + v * ca + HALF) / CELL); if (fn(j * GN + i, i, j) === false) return false; if (v >= hd) break; } if (u >= hw) break; }
    return true;
  };
  const free = (x, z, w, d, rot, pad = 0) => rectCells(x, z, w, d, rot, pad, (k, i, j) => i > 2 && j > 2 && i < GN - 2 && j < GN - 2 && !occ[k]);
  const mark = (x, z, w, d, rot, pad = 0) => rectCells(x, z, w, d, rot, pad, (k) => { occ[k] = 2; });
  const blocks = [], buildings = [], cityTrees = [];
  const addB = (o) => { buildings.push(o); mark(o.x, o.z, o.w, o.d, o.rot); };
  for (const g of grids) {
    const rand = rng(g.seed), yb = L.TOWNS.find((t) => t.id === g.town).flat;
    const rot = g.angle;
    const doBlock = (u0, u1, v0, v1, depth) => {
      const w = u1 - u0, d = v1 - v0; if (w < 26 || d < 26) return;
      const [x, z] = g.W((u0 + u1) / 2, (v0 + v1) / 2);
      let ok = true;
      for (let a = 0; a <= 4 && ok; a++) for (let b = 0; b <= 4 && ok; b++) { const p = g.W(lerp(u0, u1, a / 4), lerp(v0, v1, b / 4)); if (polyDist(g.poly, p[0], p[1]) < 16 || (g.plaza && hypot(p[0] - g.plaza.p[0], p[1] - g.plaza.p[1]) < g.plaza.r + 13)) ok = false; }
      const ins = 22; if (ok) ok = free(x, z, w - ins, d - ins, rot, 0);
      if (!ok) {
        if (depth < 2) { const um = (u0 + u1) / 2, vm = (v0 + v1) / 2; doBlock(u0, um - 2, v0, vm - 2, depth + 1); doBlock(um + 2, u1, v0, vm - 2, depth + 1); doBlock(u0, um - 2, vm + 2, v1, depth + 1); doBlock(um + 2, u1, vm + 2, v1, depth + 1); }
        return;
      }
      const dc = hypot(x - g.core[0], z - g.core[1]) / g.coreR, dens = Math.exp(-dc * dc * .9);
      const park = depth === 0 && rand() < (g.town === 'newleaf' ? .16 : .075);
      blocks.push({ x, z, w, d, rot, y: yb, park: park ? 1 : 0 });
      // 行道树
      for (const [au, av, bu, bv] of [[u0 + 2, v0 + 2, u1 - 2, v0 + 2], [u0 + 2, v1 - 2, u1 - 2, v1 - 2], [u0 + 2, v0 + 2, u0 + 2, v1 - 2], [u1 - 2, v0 + 2, u1 - 2, v1 - 2]]) { const ln = hypot(bu - au, bv - av), m = Math.floor(ln / 17); for (let k = 1; k < m; k++) { if (rand() < .22) continue; const p = g.W(lerp(au, bu, k / m), lerp(av, bv, k / m)); cityTrees.push(p[0], yb + .15, p[1], .5 + rand() * .22); } }
      if (park) { for (let k = 0; k < (w * d) / 130; k++) { const p = g.W(lerp(u0 + 8, u1 - 8, rand()), lerp(v0 + 8, v1 - 8, rand())); cityTrees.push(p[0], yb + .15, p[1], .7 + rand() * .5); } rectCells(x, z, w, d, rot, 0, (k) => { if (!occ[k]) occ[k] = 3; }); return; }
      const iw = w - 10, id = d - 10, big = dens > .55 && rand() < .5;
      const nx = big ? Math.max(1, Math.round(iw / 62)) : Math.max(1, Math.round(iw / (dens > .3 ? 38 : 29))), nz = big ? 1 + (id > 90 ? 1 : 0) : Math.max(1, Math.round(id / 38));
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const lw = iw / nx, ld = id / nz, gap = 4 + rand() * 5;
        const bw = Math.max(12, lw - gap - rand() * lw * .18), bd = Math.max(12, ld - gap - rand() * ld * .22);
        const p = g.W(u0 + 5 + lw * (a + .5), v0 + 5 + ld * (b + .5));
        let fl = 3 + rand() * 6 + g.maxFloors * Math.pow(dens, 1.45) * (.2 + .8 * Math.pow(rand(), 1.35));
        if (rand() < .1) fl *= .45;
        fl = Math.max(2, Math.round(fl)); if (!free(p[0], p[1], bw, bd, rot, 0)) continue;
        const style = fl > 22 ? (rand() < .72 ? 0 : 1) : fl > 9 ? (rand() < .4 ? 0 : rand() < .55 ? 1 : 2) : rand() < .5 ? 3 : rand() < .6 ? 2 : 1;
        addB({ x: p[0], z: p[1], y: yb + .15, w: bw, d: bd, h: fl * (style === 0 ? 3.9 : style === 1 ? 3.6 : 3.05) + (style < 2 ? 1.6 : 0), rot, style, seed: (rand() * 1e6) | 0 });
      }
    };
    for (let i = 0; i < g.us.length - 1; i++) for (let j = 0; j < g.vs.length - 1; j++) doBlock(g.us[i].o + g.us[i].w / 2, g.us[i + 1].o - g.us[i + 1].w / 2, g.vs[j].o + g.vs[j].w / 2, g.vs[j + 1].o - g.vs[j + 1].w / 2, 0);
  }
  // 沿路房屋（小镇 / 郊区）
  progress(.68, '布置小镇…');
  {
    const rand = rng(991);
    const zones = [
      { p: L.TOWNS[2].p, r: 520, rows: 3, st: 4 }, { p: L.TOWNS[3].p, r: 560, rows: 3, st: 4 }, { p: L.P(800, 825), r: 1050, rows: 2, st: 5 }, { p: L.P(1050, 810), r: 950, rows: 2, st: 5 },
      { p: L.P(1210, 790), r: 700, rows: 2, st: 5 }, { p: L.P(640, 900), r: 900, rows: 2, st: 4 }, { p: L.P(800, 340), r: 900, rows: 2, st: 4 }, { p: L.P(560, 290), r: 620, rows: 2, st: 4 }, { p: L.P(1090, 330), r: 420, rows: 1, st: 4 },
      { p: L.P(940, 172), r: 420, rows: 2, st: 4 }, { p: L.P(420, 1000), r: 420, rows: 1, st: 4 },
    ];
    for (const zn of zones) for (const r of roads) {
      if (r.grid || r.type === 'highway' && zn.st === 4) continue;
      let next = [0, 0];
      for (let i = 4; i < r.pts.length - 4; i++) {
        const [x, z] = r.pts[i]; if (hypot(x - zn.p[0], z - zn.p[1]) > zn.r || r.bridge[i]) continue;
        const q = r.pts[i + 1], o = r.pts[i - 1], tx = q[0] - o[0], tz = q[1] - o[1], tl = hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl, rot = Math.atan2(tz, tx);
        for (const sd of [0, 1]) {
          if (i * r.ds < next[sd]) continue;
          const s = sd ? 1 : -1, ware = zn.st === 5;
          const w = ware ? 16 + rand() * 20 : 9 + rand() * 5.5, d = ware ? 12 + rand() * 10 : 8 + rand() * 3.5;
          next[sd] = i * r.ds + w + (ware ? 5 : 5 + rand() * 9);
          for (let row = 0; row < zn.rows; row++) {
            if (rand() < .16) continue;
            const off = r.hw + (ware ? 9 : 8) + d / 2 + row * (ware ? 34 : 26) + rand() * 2.5, bx = x + nx * s * off, bz = z + nz * s * off, by = HA(bx, bz);
            if (by < 2.8 || R.desertF(bx, bz) > .6 && row) continue;
            const ca = Math.cos(rot), sa = Math.sin(rot); let mn = 1e9, mx = -1e9;
            for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const yy = HA(bx + a * w / 2 * ca - b * d / 2 * sa, bz + a * w / 2 * sa + b * d / 2 * ca); mn = Math.min(mn, yy); mx = Math.max(mx, yy); }
            if (mx - mn > 3.2 || !free(bx, bz, w, d, rot, 3)) continue;
            const fl = ware ? 2 + (rand() * 4 | 0) : 1 + (rand() * 1.8 | 0) + 1;
            addB({ x: bx, z: bz, y: mn - .1, w, d, h: fl * 3 + (mx - mn) + .4, rot: rot + (s < 0 ? Math.PI : 0), style: ware ? (rand() < .45 ? 3 : rand() < .5 ? 5 : 2) : 4, seed: (rand() * 1e6) | 0 });
          }
        }
      }
    }
  }
  // ---- 生态 / 法线贴图 ----
  progress(.74, '播种植被…');
  const biome = new Uint8Array(GV * GV * 4), norm = new Uint8Array(GV * GV * 4);
  const farmC = [[L.P(745, 645), 620, 520], [L.P(800, 700), 420, 330], [L.P(1040, 372), 330, 230], [L.P(600, 290), 520, 260], [L.P(640, 730), 330, 380], [L.P(560, 640), 330, 260]];
  const forestAt = (x, z, h) => {
    let f = fbm(x / 620 + 3, z / 620 + 9, 3) * 1.5 + .22 + .5 * smooth(-1900, -3400, x) + .3 * smooth(-3000, -3700, z) - .25 * smooth(600, 2200, x) * smooth(-2800, -1800, z);
    f = smooth(.12, .42, f);
    f *= smooth(5, 14, h) * (1 - smooth(720, 980, h + 120 * noise(x / 300, z / 300)));
    return f;
  };
  const farmAt = (x, z) => { let f = 0; for (const [p, a, b] of farmC) f = Math.max(f, 1 - smooth(.75, 1, hypot((x - p[0]) / a, (z - p[1]) / b) + noise(x / 140, z / 140) * .18)); return f; };
  const townF = (x, z) => Math.max(smooth(-60, 10, R.ring(x, z)), smooth(-50, 10, R.nl(x, z)), 1 - smooth(300, 420, hypot((x - L.P(1225, 795)[0]) / 1.25, z - L.P(1225, 795)[1])), R.harborMask(x, z) > .5 && R.coast(x, z) > -8 ? 1 - smooth(120, 260, R.coast(x, z)) : 0);
  for (let j = 0, k = 0; j < GV; j++) for (let i = 0; i < GV; i++, k++) {
    const x = -HALF + i * CELL, z = -HALF + j * CELL, h = H[k];
    const hl = H[i > 0 ? k - 1 : k], hr = H[i < GN ? k + 1 : k], hu = H[j > 0 ? k - GV : k], hd = H[j < GN ? k + GV : k];
    let nx = (hl - hr) / (2 * CELL), nz = (hu - hd) / (2 * CELL); const nl = Math.sqrt(nx * nx + nz * nz + 1); nx /= nl; nz /= nl;
    // 曲率 → 伪 AO
    const lap = (hl + hr + hu + hd) / 4 - h;
    const o = k * 4;
    norm[o] = nx * 127 + 128; norm[o + 1] = nz * 127 + 128; norm[o + 3] = clamp(200 - lap * 60, 90, 255);
    const cd = R.coast(x, z), beach = h > -6 && h < 7 && cd < 220 && R.cliff(x, z) < .3 && cd > -160 ? smooth(5.5, 3, h + noise(x / 30, z / 30)) * smooth(.3, .1, R.cliff(x, z)) : 0;
    const urban = h > 1 ? townF(x, z) : 0;
    norm[o + 2] = beach * (1 - urban) * 255;
    const df = R.desertF(x, z) * (1 - urban * .8);
    biome[o] = df * 255;
    const fm = h > 6 ? farmAt(x, z) * (1 - df) * (1 - urban) * smooth(2, 9, rd[k]) * smooth(.45, .25, nl - 1 + Math.abs(nx) + Math.abs(nz)) : 0;
    biome[o + 1] = forestAt(x, z, h) * (1 - df) * (1 - urban) * (1 - fm) * 255;
    const onRoad = rd[k] < 1 ? 1 : 0;
    biome[o + 2] = Math.max(urban * .62, onRoad) * 255;
    biome[o + 3] = fm * 255;
  }
  // ---- 树木 ----
  const TC = 256, TN = SIZE / TC, tbuf = []; // 每格每类
  const types = 4; // 0 云杉 1 阔叶 2 棕榈 3 灌木
  const cells = Array.from({ length: TN * TN }, () => null);
  let nt = 0;
  const put = (t, x, y, z, s) => { const ci = Math.min(TN - 1, Math.max(0, Math.floor((x + HALF) / TC))), cj = Math.min(TN - 1, Math.max(0, Math.floor((z + HALF) / TC))), c = cells[cj * TN + ci] || (cells[cj * TN + ci] = [[], [], [], []]); c[t].push(x, y, z, s); nt++; };
  const GS = 7.4, GC = Math.floor(SIZE / GS);
  for (let j = 2; j < GC - 2; j++) for (let i = 2; i < GC - 2; i++) {
    const r1 = hash2(i, j, 1), r2 = hash2(i, j, 2), r3 = hash2(i, j, 3), r4 = hash2(i, j, 4);
    const x = -HALF + (i + r1) * GS, z = -HALF + (j + r2) * GS, ci = Math.floor((x + HALF) / CELL), cj = Math.floor((z + HALF) / CELL);
    const k = cj * GV + ci, h = H[k]; if (h < 1.6) continue;
    if (occ[cj * GN + ci] || rd[k] < 6.5) continue;
    const o = k * 4, bf = biome[o + 1] / 255, df = biome[o] / 255, beach = norm[o + 2] / 255, fm = biome[o + 3] / 255;
    const nx = (norm[o] - 128) / 127, nz = (norm[o + 1] - 128) / 127, sl = nx * nx + nz * nz;
    if (sl > .36) continue;
    if (h < LAKE_Y + .8 && R.lake(x, z) > -30 && z < -1500 && x < 900) continue;
    if (hypot(x - L.POND.c[0], z - L.POND.c[1]) < 104) continue;
    const y = HA(x, z) - .12;
    if (df > .35) { if (r3 < .012) put(3, x, y, z, .5 + r4 * .6); continue; }
    if (beach > .3) { if (r3 < .03 && h > 2) put(2, x, y, z, .75 + r4 * .5); continue; }
    if (biome[o + 2] > 120) { if (r3 < .05) put(1, x, y, z, .55 + r4 * .4); continue; }
    const p = bf * bf * .78 + .02 + (fm > .5 ? -.015 : 0);
    if (r3 < p) {
      const cold = smooth(70, 230, h + 90 * noise(x / 400, z / 400)) * .85 + .25 * smooth(-3000, -4200, x) + .12;
      const t = hash2(i, j, 5) < cold ? 0 : 1;
      const near = h < 9 && h > 2 && x > -3800 && z > 2400 && r4 < .5 ? 2 : t;
      put(near, x, y, z, (.62 + r4 * .62) * (rd[k] < 14 ? .85 : 1));
    } else if (r3 < p + .035 * (1 - fm)) put(3, x, y, z, .5 + r4 * .8);
  }
  for (let i = 0; i < cityTrees.length; i += 4) put(1, cityTrees[i], cityTrees[i + 1], cityTrees[i + 2], cityTrees[i + 3]);
  const trees = new Float32Array(nt * 4), treeIdx = new Int32Array(TN * TN * types * 2);
  { let p = 0; for (let c = 0; c < TN * TN; c++) for (let t = 0; t < types; t++) { const a = cells[c] ? cells[c][t] : []; treeIdx[(c * types + t) * 2] = p; treeIdx[(c * types + t) * 2 + 1] = a.length / 4; trees.set(a, p * 4); p += a.length / 4; } }
  progress(.88, '绘制地图…');
  const map = drawMap(H, biome, norm, rd);
  // ---- 远景 ----
  const FN = 513, FS = 40960, far = new Float32Array(FN * FN);
  for (let j = 0, k = 0; j < FN; j++) for (let i = 0; i < FN; i++, k++) { const x = -FS / 2 + i * FS / (FN - 1), z = -FS / 2 + j * FS / (FN - 1); far[k] = R.height(x, z); }
  progress(.97, '完成');
  const outRoads = roads.map((r) => {
    const n = r.pts.length, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = r.pts[i][0]; p[i * 3 + 1] = r.h[i]; p[i * 3 + 2] = r.pts[i][1]; }
    return { id: r.id, name: r.name, type: r.type, cat: r.cat, closed: r.closed, w: r.w, hw: r.hw, ds: r.ds, pri: r.pri, grid: r.grid ? 1 : 0, p, bridge: r.bridge, nd: r.nd, rail: r.rail };
  });
  return { H, biome, norm, roads: outRoads, nodes, blocks, buildings, trees, treeIdx, far: { n: FN, size: FS, h: far }, map, ms: Date.now() - T0, treeCount: nt };
}

const MAPN = 1366;
const polyLake = coarse((x, z) => polyDist(L.LAKE, x, z));
function drawMap(H, biome, norm, rd) {
  const px = new Uint8ClampedArray(MAPN * MAPN * 4);
  for (let j = 0, q = 0; j < MAPN; j++) for (let i = 0; i < MAPN; i++, q += 4) {
    const u = Math.min(GN, Math.round((i + .5) / MAPN * GN)), v = Math.min(GN, Math.round((j + .5) / MAPN * GN)), k = v * GV + u, o = k * 4, h = H[k];
    const nx = (norm[o] - 128) / 127, nz = (norm[o + 1] - 128) / 127;
    let sh = .74 + (-nx * .75 - nz * .75) * .85; sh = clamp(sh, .3, 1.35);
    let r, g, b;
    const x = -HALF + u * CELL, z = -HALF + v * CELL;
    const isLake = h < LAKE_Y && polyLake(x, z) > -40, isPond = h < POND_Y && hypot(x - L.POND.c[0], z - L.POND.c[1]) < 110;
    if (h < .1 || isLake || isPond) {
      const d = isLake ? LAKE_Y - h : isPond ? 3 : -h, t = sat(d / 26), n = noise(x / 60, z / 60) * 3; r = lerp(58, 14, t) + n; g = lerp(150, 52, t) + n; b = lerp(166, 92, t) + n;
    } else {
      const f = biome[o + 1] / 255, d = biome[o] / 255, ur = biome[o + 2] / 255, fm = biome[o + 3] / 255, be = norm[o + 2] / 255, sl = nx * nx + nz * nz, n = noise(x / 45, z / 45) * 8;
      r = 112 + n; g = 128 + n; b = 72 + n * .6;
      r = lerp(r, 62, f); g = lerp(g, 90, f); b = lerp(b, 50, f);
      if (fm > .3) { const c = hash2(Math.floor((x * .94 + z * .34) / 120), Math.floor((z * .94 - x * .34) / 90), 3); r = lerp(r, 130 + c * 70, fm * .8); g = lerp(g, 122 + c * 30, fm * .8); b = lerp(b, 60 + c * 20, fm * .8); }
      const rk = smooth(.12, .34, sl); r = lerp(r, 118, rk); g = lerp(g, 110, rk); b = lerp(b, 100, rk);
      r = lerp(r, lerp(214, 176, rk), d); g = lerp(g, lerp(164, 86, rk), d); b = lerp(b, lerp(106, 56, rk), d);
      r = lerp(r, 226, be); g = lerp(g, 206, be); b = lerp(b, 160, be);
      if (ur > .1 && ur < .9) { r = lerp(r, 112, ur * 1.3); g = lerp(g, 114, ur * 1.3); b = lerp(b, 118, ur * 1.3); }
      const sn = smooth(520, 760, h + n * 8) * smooth(.62, .3, sl); r = lerp(r, 238, sn); g = lerp(g, 243, sn); b = lerp(b, 250, sn);
      r *= sh; g *= sh; b *= sh;
    }
    px[q] = r; px[q + 1] = g; px[q + 2] = b; px[q + 3] = 255;
  }
  return { n: MAPN, px };
}
export { MAPN };
