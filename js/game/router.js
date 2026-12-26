// 路网图：寻路、赛事路线、赛车线与速度曲线。纯 JS，Node 可测
import { clamp, lerp, smooth } from '../core/noise.js';
import { P, RACES, ROADS, CATS, ROAD_TYPES, HALF } from '../world/layout.js';

export class Router {
  constructor(W) {
    this.W = W; const N = this.nodes = []; const roads = this.roads = W.roads; this.byId = new Map(roads.map((r, i) => [r.id, i]));
    const at = roads.map(() => []); const find = (x, y, z) => { for (let i = 0; i < N.length; i++) { const n = N[i]; if (Math.hypot(n.x - x, n.z - z) < 9 && Math.abs(n.y - y) < 4) return i; } return N.push({ x, y, z, e: [] }) - 1; };
    for (const n of W.nodes) { const k = find(n.x, n.y, n.z); at[n.a].push([n.ia, k]); at[n.b].push([n.ib, k]); }
    roads.forEach((r, i) => {
      const c = r.p.length / 3, L = at[i]; if (!r.closed) for (const j of [0, c - 1]) { const k = find(r.p[j * 3], r.p[j * 3 + 1], r.p[j * 3 + 2]); L.push([j, k]); }
      L.sort((a, b) => a[0] - b[0]); const U = L.filter((v, j) => !j || v[1] !== L[j - 1][1]); if (r.closed && !U.length) U.push([0, find(r.p[0], r.p[1], r.p[2])]); this.at ||= []; this.at[i] = U; const v = r.spd = r.type === 'highway' ? 30 : r.type === 'avenue' ? 20 : r.type === 'street' ? 13 : r.type === 'dirt' ? 14 : 18;
      const link = (a, b, wrap) => { const len = (wrap ? b[0] + c - a[0] : b[0] - a[0]) * r.ds; if (a[1] === b[1] && !wrap) return; N[a[1]].e.push({ to: b[1], r: i, a: a[0], b: b[0], dir: 1, len, c: len / v }); N[b[1]].e.push({ to: a[1], r: i, a: b[0], b: a[0], dir: -1, len, c: len / v }); };
      for (let j = 0; j + 1 < U.length; j++) link(U[j], U[j + 1]); if (r.closed) link(U[U.length - 1], U[0], true);
    });
  }
  nearest(x, z, filter) { let b = null; this.roads.forEach((r, ri) => { if (filter && !filter(r)) return; const p = r.p; for (let i = 0; i < p.length; i += 3) { const d = (p[i] - x) ** 2 + (p[i + 2] - z) ** 2; if (!b || d < b.d) b = { d, r: ri, i: i / 3 }; } }); if (b) b.d = Math.sqrt(b.d); return b; }
  // 路上位置到两侧节点
  ends(q) { const r = this.roads[q.r], U = this.at[q.r], c = r.p.length / 3, o = []; let lo = null, hi = null; for (const u of U) { if (u[0] <= q.i) lo = u; if (u[0] >= q.i && !hi) hi = u; } if (r.closed) { lo ||= U[U.length - 1]; hi ||= U[0]; } if (lo) o.push({ n: lo[1], i: lo[0], dir: -1, len: ((q.i - lo[0] + c) % c) * r.ds }); if (hi) o.push({ n: hi[1], i: hi[0], dir: 1, len: ((hi[0] - q.i + c) % c) * r.ds }); return o; }
  // A*：返回分段 [{r,a,b,dir}]；prev 为上一段末尾方向，避免原地掉头；penal 为已走过的边（鼓励成环）
  path(A, B, prevDir, used) {
    const S = this.ends(A), T = this.ends(B), N = this.nodes; if (A.r === B.r) { const r = this.roads[A.r], c = r.p.length / 3; let d = B.i - A.i; const same = this.at[A.r].every((u) => !(u[0] > Math.min(A.i, B.i) && u[0] < Math.max(A.i, B.i))); if (same || !r.closed) { const dir = Math.sign(d) || 1; if (!prevDir || prevDir === dir || !r.closed) return [{ r: A.r, a: A.i, b: B.i, dir }]; } }
    const g = new Map(), from = new Map(), open = []; const push = (n, c, f) => { if (g.has(n) && g.get(n) <= c) return; g.set(n, c); from.set(n, f); open.push([c + Math.hypot(N[n].x - tx, N[n].z - tz) / 32, n, c]); }; const tr = this.roads[B.r].p, tx = tr[B.i * 3], tz = tr[B.i * 3 + 2];
    for (const s of S) if (s.len < 1) s.dir = prevDir || 0; for (const s of S) push(s.n, s.len / this.roads[A.r].spd + (prevDir && s.dir && s.dir !== prevDir ? 400 : 0), { start: s }); let best = null; const goal = new Map(T.map((t) => [t.n, t]));
    while (open.length) { let k = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i; const [f, n, c] = open[k]; open[k] = open[open.length - 1]; open.pop(); if (c > g.get(n)) continue; if (best && f >= best.c) break; const t = goal.get(n); if (t) { const F = from.get(n), fr = F.start ? F.start.dir * (A.r === B.r) : F.e.r === B.r ? F.e.dir : 0; const cc = c + t.len / this.roads[B.r].spd + (fr && t.len > 0 && fr !== -t.dir ? 400 : 0); if (!best || cc < best.c) best = { c: cc, n, t }; }
      const F = from.get(n); for (const e of N[n].e) { const inR = F.start ? A.r : F.e.r, inD = F.start ? F.start.dir : F.e.dir; if (e.r === inR && inD && e.dir !== inD) continue; const key = e.r * 1e5 + Math.min(e.a, e.b); push(e.to, c + e.c * (used && used.has(key) ? 5 : 1) * (used && this.roads[e.r].grid ? 4 : 1) + (e.r !== inR ? 1.5 : 0), { e, n }); } }
    if (!best) return null; const out = []; const t = best.t; out.push({ r: B.r, a: t.i, b: B.i, dir: -t.dir }); let n = best.n; while (true) { const F = from.get(n); if (F.start) { out.push({ r: A.r, a: A.i, b: F.start.i, dir: F.start.dir }); break; } out.push({ r: F.e.r, a: F.e.a, b: F.e.b, dir: F.e.dir, e: F.e }); n = F.n; } return out.reverse();
  }
  route(via, closed) { // via: [[x,z]] 世界坐标
    const Q = via.map(([x, z, f]) => this.nearest(x, z, f || ((r) => r.type !== 'street'))); if (closed) Q.push(Q[0]); const segs = [], used = new Set(); let dir = 0;
    for (let i = 0; i + 1 < Q.length; i++) { const s = this.path(Q[i], Q[i + 1], dir, used); if (!s) return null; for (const x of s) { if (x.e) used.add(x.r * 1e5 + Math.min(x.a, x.b)); if (x.a !== x.b || s.length === 1) segs.push(x); } const z = segs[segs.length - 1]; dir = z.r === Q[i + 1].r ? z.dir : 0; } return new Track(this, segs, closed);
  }
  gps(x, z, tx, tz) { const a = this.nearest(x, z), b = this.nearest(tx, tz); const s = this.path(a, b); return s ? new Track(this, s, false, 1) : null; }
}

const STEP = 4;
export class Track {
  constructor(R, segs, closed, light) {
    const raw = []; for (const s of segs) { const r = R.roads[s.r], c = r.p.length / 3; let n = s.dir > 0 ? s.b - s.a : s.a - s.b; if (n < 0) n += c; if (s.a === s.b && r.closed && segs.length === 1) n = c; for (let k = 0; k <= n; k++) { const i = ((s.a + s.dir * k) % c + c) % c, j = i * 3; raw.push([r.p[j], r.p[j + 1], r.p[j + 2], r.hw, s.r, i]); } }
    // 去掉折返重叠与过近点
    const q = [raw[0]]; for (const v of raw) { const l = q[q.length - 1]; if (Math.hypot(v[0] - l[0], v[2] - l[2]) > 1.2) q.push(v); } if (closed && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][2] - q[q.length - 1][2]) < 2) q.pop();
    // 等距重采样
    const n0 = q.length, cum = [0]; for (let i = 1; i < n0 + (closed ? 1 : 0); i++) { const a = q[i - 1], b = q[i % n0]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[2] - a[2])); } const len = this.len = cum[cum.length - 1], n = this.n = Math.max(2, Math.round(len / STEP)), ds = this.ds = len / (closed ? n : n - 1); this.closed = !!closed; const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n), H = new Float64Array(n), RI = this.ri = new Uint16Array(n); for (let i = 0, j = 0; i < n; i++) { const s = i * ds; while (j < cum.length - 2 && cum[j + 1] < s) j++; const t = clamp((s - cum[j]) / (cum[j + 1] - cum[j] || 1), 0, 1), a = q[j], b = q[(j + 1) % n0]; X[i] = lerp(a[0], b[0], t); Y[i] = lerp(a[1], b[1], t); Z[i] = lerp(a[2], b[2], t); H[i] = Math.min(a[3], b[3]); RI[i] = (t < .5 ? a : b)[4]; }
    // 路口圆角：仅对急弯处平滑中心线
    const id = (i) => closed ? (i + n) % n : clamp(i, 0, n - 1); const X0 = X.slice(), Z0 = Z.slice(); for (let it = 0; it < 70; it++) { const cx = X.slice(), cz = Z.slice(); for (let i = 0; i < n; i++) { if (!closed && (i < 2 || i > n - 3)) continue; const a = id(i - 1), b = id(i + 1), a2 = id(i - 2), b2 = id(i + 2); const u = Math.atan2(cz[b2] - cz[i], cx[b2] - cx[i]) - Math.atan2(cz[i] - cz[a2], cx[i] - cx[a2]), t = Math.abs(Math.atan2(Math.sin(u), Math.cos(u))); const k = .5 * smooth(.22, .6, t); X[i] += ((cx[a] + cx[b]) / 2 - cx[i]) * k; Z[i] += ((cz[a] + cz[b]) / 2 - cz[i]) * k; const ex = X[i] - X0[i], ez = Z[i] - Z0[i], el = Math.hypot(ex, ez), m = H[i] * .85; if (el > m) { X[i] = X0[i] + ex / el * m; Z[i] = Z0[i] + ez / el * m; } } }
    this.x = X; this.y = Y; this.z = Z; this.hw = H; this.tx = new Float64Array(n); this.tz = new Float64Array(n); for (let i = 0; i < n; i++) { const a = id(i - 1), b = id(i + 1), dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1; this.tx[i] = dx / l; this.tz[i] = dz / l; }
    this.roads = [...new Set(segs.map((s) => s.r))]; if (!light) this.line(R);
  }
  id(i) { return this.closed ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n - 1); }
  // 赛车线：弹性带在路宽内最小化曲率
  line(R) {
    const n = this.n, o = this.off = new Float64Array(n), w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = Math.max(.6, this.hw[i] - (R.roads[this.ri[i]].type === 'highway' ? 3.7 : 1.75)); const px = (i) => this.x[i] - this.tz[i] * o[i], pz = (i) => this.z[i] + this.tx[i] * o[i];
    for (const [g, its] of [[8, 60], [4, 60], [2, 60], [1, 40]]) for (let it = 0; it < its; it++) for (let i = 0; i < n; i++) { const a = this.id(i - g), b = this.id(i + g); if (a === i || b === i) continue; const mx = (px(a) + px(b)) / 2, mz = (pz(a) + pz(b)) / 2; const d = (mx - px(i)) * -this.tz[i] + (mz - pz(i)) * this.tx[i]; o[i] = clamp(o[i] + d * .9, -w[i], w[i]); }
    for (let k = 0; k < 4; k++) { const c = o.slice(); for (let i = 0; i < n; i++) o[i] = (c[this.id(i - 1)] + c[i] * 2 + c[this.id(i + 1)]) / 4; }
    this.lx = new Float64Array(n); this.lz = new Float64Array(n); for (let i = 0; i < n; i++) { this.lx[i] = px(i); this.lz[i] = pz(i); } const kv = this.k = new Float64Array(n); const g = 3; for (let i = 0; i < n; i++) { const a = this.id(i - g), b = this.id(i + g), ax = this.lx[a], az = this.lz[a], bx = this.lx[i], bz = this.lz[i], cx = this.lx[b], cz = this.lz[b], A = Math.hypot(bx - ax, bz - az), B = Math.hypot(cx - bx, cz - bz), C = Math.hypot(cx - ax, cz - az), cr = (bx - ax) * (cz - az) - (bz - az) * (cx - ax); kv[i] = A * B * C > 1e-6 ? 2 * cr / (A * B * C) : 0; } const CAP = { highway: 99, avenue: 66, road: 56, mountain: 43, dirt: 37, street: 45 }; this.cap = [...this.ri].map((r) => CAP[R.roads[r].type] || 60); this.types = [...this.ri].map((r) => R.roads[r].type === 'dirt' ? 1 : 0);
    const seq = []; for (const r of this.ri) if (seq[seq.length - 1] !== r) seq.push(r); this.names = [...new Set(seq.map((r) => R.roads[r].name).filter(Boolean))];
  }
  // 给定附着与动力，求目标速度（m/s）
  speeds(mu, acc = 6, vmax = 90, brk = 8.5, down = 0) { const n = this.n, v = new Float64Array(n), g = 9.81; for (let i = 0; i < n; i++) { const m = mu * (this.types[i] ? .56 : 1), cap = this.cap[i], k = Math.max(1e-5, Math.abs(this.k[i])); const gr = (this.y[this.id(i + 2)] - this.y[this.id(i - 2)]) / (4 * this.ds), crest = (this.y[this.id(i + 4)] + this.y[this.id(i - 4)] - 2 * this.y[i]) / (16 * this.ds * this.ds); let vv = Math.sqrt(m * g / Math.max(1e-5, k - m * down)); if (k <= m * down) vv = vmax; if (vv > 46) vv = 46 + (vv - 46) * .8; if (crest < -.0015) vv = Math.min(vv, Math.sqrt(g * .7 / -crest)); if (crest > .0015) vv = Math.min(vv, Math.sqrt(g * .95 / crest)); v[i] = Math.min(vmax, vv, cap * (.55 + .45 * Math.min(1.25, mu))); } const ell = (i, s) => { const mm = mu * (this.types[i] ? .56 : 1), r = Math.min(1, s * s * Math.abs(this.k[i]) / (mm * (g + down * s * s))); return Math.max(.16, Math.sqrt(1 - r * r) * .94); }; /* 摩擦椭圆：弯中能用的纵向力随横向占用减少 */ const loop = this.closed ? 2 * n : n; for (let q = loop - 1; q > 0; q--) { const i = this.id(q - 1), j = this.id(q); v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * brk * (this.types[i] ? .62 : 1) * ell(i, v[j]) * this.ds)); } if (!this.closed) v[0] = Math.min(v[0], 60); const t = v.slice(); for (let q = 1; q < loop; q++) { const i = this.id(q - 1), j = this.id(q); t[j] = Math.min(t[j], Math.sqrt(t[i] * t[i] + 2 * Math.min(acc, brk * ell(i, t[i])) * this.ds * Math.max(.1, 1 - t[i] / vmax))); } this.eta = 0; for (let i = 0; i < n; i++) this.eta += this.ds / Math.max(4, t[i]); return v; }
  // 局部最近点（hint 附近搜索，O(1)）
  locate(x, z, hint, win = 40) { let b = hint, bd = 1e18; const go = (a, c) => { for (let q = a; q <= c; q++) { const i = this.id(q), d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } } }; if (hint == null) go(0, this.n - 1); else go(hint - 10, hint + win); this.d = Math.sqrt(bd); this.lat = (x - this.x[b]) * -this.tz[b] + (z - this.z[b]) * this.tx[b]; return b; }
}

// ---- 赛事目录：精选 8 条 + 每条干道派生多种玩法，共 100+ 项 ----
const px = (a) => a.map(([x, y, id]) => [...P(x, y), id && ((r) => r.id === id)]);
export const MODES = { race: { name: '竞速', icon: 'flag' }, drift: { name: '漂移', icon: 'drift' }, time: { name: '计时', icon: 'clock' }, chase: { name: '追逐', icon: 'chase' } };
export function buildEvents(router) {
  const ev = []; for (const r of RACES) ev.push({ ...r, mode: 'race', star: 1, w: px(r.via) });
  const main = router.roads.filter((r) => ROADS.some((q) => q.id === r.id)); for (const r of main) { const c = r.p.length / 3, len = c * r.ds; if (len < 500) continue; const pt = (t) => { const i = Math.round(clamp(t, 0, 1) * (c - 1)) * 3; return [r.p[i], r.p[i + 2], (x) => x === r]; }; const m = r.closed ? [0, .2, .4, .6, .8].map(pt) : [0, .25, .5, .75, 1].map(pt); const base = { cat: r.cat, road: r.id, closed: r.closed ? 1 : 0, laps: 1, w: m, tags: CATS[r.cat].name.slice(0, 2) + (r.type === 'dirt' ? ' / 土路' : ' / 公路'), stars: clamp(Math.round(len / 1300) + (r.type === 'mountain' || r.type === 'dirt' ? 2 : 1), 1, 5) };
    ev.push({ ...base, id: r.id + '.race', mode: 'race', name: r.name + '冲刺' }); ev.push({ ...base, id: r.id + '.time', mode: 'time', name: r.name + '计时赛' }); if (r.type !== 'highway') ev.push({ ...base, id: r.id + '.drift', mode: 'drift', name: r.name + '漂移赛' }); if (!r.closed) ev.push({ ...base, id: r.id + '.back', mode: 'race', name: r.name + '逆行赛', w: [...m].reverse() }); if (r.type === 'highway' || r.type === 'avenue' || len > 1800) ev.push({ ...base, id: r.id + '.chase', mode: 'chase', name: r.name + '追逐' }); }
  return ev;
}
export function trackOf(router, e) { if (!e.track) { e.track = router.route(e.w, e.closed); if (e.track) { const t = e.track; e.track.len2 = t.len * (e.laps || 1); } } return e.track; }
