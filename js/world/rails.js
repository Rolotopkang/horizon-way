// 可变形护栏状态。纯 JS：每段（4 米，两根立柱之间）按半米一个采样记录位移（向路外为正，从路外撞进来为负），撞断处标记为缺口
export const RN = 8; // 每段的半米间隔数
const GAP = 9; // 位移写成这个值表示此处已撕开
export const RAIL_MAX = 1.15; // 波形梁最大外移（米），超过即撕裂

export class Rails {
  constructor(roads) { this.roads = roads; roads.forEach((r, i) => { r.ri = i; }); this.m = new Map(); this.dirty = new Set(); }
  key(ri, sd, i) { return (ri * 2 + sd - 1) * 65536 + i; }
  seg(ri, sd, i, make) { const k = this.key(ri, sd, i); let s = this.m.get(k); if (!s && make) this.m.set(k, s = { k, ri, sd, i, d: new Float32Array(RN + 1), t: 0 }); return s; }
  // 该处护栏已移动多少米；null 表示已撕开
  at(r, sd, i, t) { const s = this.m.get(this.key(r.ri, sd, i)); if (!s) return 0; const u = t * RN, a = Math.min(RN - 1, u | 0), x = s.d[a], y = s.d[a + 1]; return x >= GAP || y >= GAP ? null : x + (y - x) * (u - a); }
  // 屈服力（牛）：普通波形梁钢护栏约 42 kN 起，越外移绷得越紧；桥上是混凝土底座的重型护栏
  force(r, i, def) { def = Math.abs(def); return r.bridge[i] ? 420e3 + 400e3 * def : 42e3 + 75e3 * def; }
  // 把 i 段 t 处推到外移 D 米；沿路按余弦展开。返回 true 表示撕裂
  push(r, sd, i, t, D) {
    const ds = r.ds, n = r.n, A = Math.abs(D), sg = D < 0 ? -1 : 1, tear = A > RAIL_MAX && !r.bridge[i], w = 1.1 + A * 2.3, s0 = (i + t) * ds, a = Math.floor((s0 - w) / ds), b = Math.floor((s0 + w) / ds);
    for (let j = a; j <= b; j++) {
      let q = j; if (r.closed) q = (j % n + n) % n; else if (j < 0 || j >= n - 1) continue; if (!(r.rail[q] & sd) || !(r.rail[(q + 1) % n] & sd)) continue; const s = this.seg(r.ri, sd, q, true);
      for (let e = 0; e <= RN; e++) { if (s.d[e] >= GAP) continue; const x = Math.abs((j + e / RN) * ds - s0); if (tear && x < .8) s.d[e] = GAP; else if (x < w) { const c = Math.cos(x / w * 1.5708); const v = Math.min(A, RAIL_MAX + .2) * c * c; if (v > s.d[e] * sg) s.d[e] = v * sg; } }
      s.t = 0; s.mine = true; this.dirty.add(s);
    }
    return tear;
  }
  // 联机同步与修复
  pack(s) { return [s.ri, s.sd, s.i, ...Array.from(s.d, (v) => (v >= GAP ? 255 : Math.max(0, Math.min(250, Math.round(v * 90) + 110))))]; }
  apply(a) { const [ri, sd, i, ...d] = a, r = this.roads[ri]; if (!r || (sd !== 1 && sd !== 2) || !(i >= 0 && i < r.n) || !(r.rail[i] & sd) || d.length !== RN + 1) return null; const s = this.seg(ri, sd, i, true); d.forEach((v, e) => { const x = v === 255 ? GAP : (Math.max(0, Math.min(250, v | 0)) - 110) / 90; if (Math.abs(x) > Math.abs(s.d[e])) s.d[e] = Math.abs(x) < .006 ? 0 : x; }); s.t = 0; s.mine = false; this.dirty.add(s); return s; }
  heal(s) { this.m.delete(s.k); s.gone = 1; this.dirty.add(s); }
  static torn(v) { return v >= GAP; }
}
