// 车身溃缩与损伤模型。纯 JS，浏览器、联机同步与 Node 测试共用。
//
// 物理依据：事故重建常用的 Campbell / CRASH3 线性溃缩模型。
//   撞击速度 V 与残余变形 C 成线性：V = b0 + b1·C
//   等价于单位质量的压溃力 F/m = b1·(b0 + b1·C)，压得越深越硬
// b0 = 2.2 m/s（约 8 km/h，低于它只有弹性回弹），b1 = 24 /s，
// 对应 56 km/h 正面撞刚性墙约 0.55 m 变形，与真实乘用车碰撞试验同量级。
//
// 变形按 CRASH3 的做法沿车身一圈分段记录深度，物理外廓、画面形变、零件脱落、
// 性能损失和联机同步全部由这一份数据推出，各玩家看到的损伤因此完全一致。
import { clamp, lerp, sat, smooth } from '../core/noise.js';

export const B0 = 2.2, B1 = 24;
export const PART = { fb: 0, rb: 1, hood: 2, trunk: 3, dl: 4, dr: 5, ml: 6, mr: 7, wing: 8 };
export const PART_NAME = ['前保险杠', '后保险杠', '引擎盖', '尾门', '左车门', '右车门', '左后视镜', '右后视镜', '尾翼'];
export const GLASS = { ws: 0, rw: 1, sl: 2, sr: 3, hl: 4, hr: 5, tl: 6, tr: 7 };
export const WHEEL_NAME = ['左前轮', '右前轮', '左后轮', '右后轮'];
const NF = 7, NS = 9, NT = 3; // 车头/车尾、侧面、车顶（每侧）分段数
const ARR = [['f', NF], ['b', NF], ['l', NS], ['r', NS], ['tl', NT], ['tr', NT]], WEAR = [['wf', 3], ['wb', 3], ['wl', 5], ['wr', 5], ['wt', 1]];

export const at = (a, u) => { const n = a.length - 1; if (n < 1) return a[0]; const t = clamp(u, 0, 1) * n, i = Math.min(n - 1, t | 0); return a[i] + (a[i + 1] - a[i]) * (t - i); };
const avg = (a, i = 0, j = a.length) => { let s = 0; for (let k = i; k < j; k++) s += a[k]; return s / (j - i); };
const top = (a, i = 0, j = a.length) => { let s = 0; for (let k = i; k < j; k++) if (a[k] > s) s = a[k]; return s; };

// 压溃 pen 米所吸收的能量（M 为参与压溃的等效质量），以及它的反函数
export const work = (M, c0, pen) => M * B1 * (B0 * pen + B1 * (c0 * pen + pen * pen / 2));
export const depthFor = (M, c0, W) => { const b = B1 * (B0 + B1 * c0); return (Math.sqrt(b * b + 2 * B1 * B1 * W / M) - b) / (B1 * B1); };

export class Crush {
  constructor(spec) {
    this.s = spec; const S = spec.shape, rear = spec.L - S.fo - spec.wb; this.hw = spec.W / 2; this.hl = spec.L / 2; this.af = S.fo; this.ar = S.fo + spec.wb;
    // 溃缩上限：前后不超过轮轴附近的硬点，侧面到座舱防撞结构为止
    const side = .42, roof = .4; this.cap = { f: Math.min(.95, S.fo * .95 + .08), b: Math.min(.85, rear * .95 + .06), l: side, r: side, tl: roof, tr: roof };
    this.K = { f: 1, b: .92, l: .78, r: .78, tl: .6, tr: .6 }; // 各侧刚度系数
    const sw = spec.L / NS / spec.W; this.wid = { f: 1 / NF, b: 1 / NF, l: sw, r: sw, tl: .5, tr: .5 }; // 每段占整个车宽的比例，决定它分担多少压溃力
    this.mid = !!S.mid || spec.id === 'r'; this.hasWing = S.wing >= 3; this.ver = 0; this.clear();
  }
  clear() {
    for (const [k, n] of ARR) this[k] = new Float32Array(n); for (const [k, n] of WEAR) this[k] = new Float32Array(n);
    this.sh = [0, 0]; this.part = new Uint8Array(9); this.glass = new Uint8Array(8); this.wx = new Float32Array(4); this.wd = new Float32Array(4); this.flat = new Uint8Array(4); this.off = new Uint8Array(4); this.eng = 0; this.cool = 0; this.limped = 0; this.mut = (this.mut || 0) + 1; this.ver++;
  }
  get any() { return this.total() > .002; }
  // ---- 外廓：各侧在归一化位置 u 处已经凹进去的深度 ----
  front(u) { return at(this.f, u); } back(u) { return at(this.b, u); } left(v) { return at(this.l, v); } right(v) { return at(this.r, v); }
  add(k, i, c) { const a = this[k], m = this.cap[k]; if (!(c > 0)) return 0; const o = a[i]; a[i] = Math.min(m, o + c); this.mut++; return a[i] - o; }
  room(k, i) { return this.cap[k] - this[k][i]; }
  // 变形后的水平外廓采样点（车体中心为原点，x 右、z 后），带缓存
  pts() {
    if (this._pm === this.mut) return this._p; const P = this._p ||= [], { hw, hl, f, b, l, r } = this, e = NS - 1; let n = 0; const put = (k, i, u, x, z, end) => { const o = P[n] ||= {}; n++; o.k = k; o.i = i; o.u = u; o.x = x; o.z = z; o.end = end; };
    for (let i = 0; i < NF; i++) { const u = i / (NF - 1), end = i === 0 || i === NF - 1; put('f', i, u, lerp(-hw + l[0], hw - r[0], u), -hl + f[i], end); put('b', i, u, lerp(-hw + l[e], hw - r[e], u), hl - b[i], end); }
    for (let j = 0; j < NS; j++) { const v = j / e, end = j === 0 || j === e; put('l', j, v, -hw + l[j], lerp(-hl + f[0], hl - b[0], v), end); put('r', j, v, hw - r[j], lerp(-hl + f[NF - 1], hl - b[NF - 1], v), end); }
    this._pm = this.mut; return P;
  }
  // 局部点到 k 侧（已变形）外廓的深度，正值为在车内
  depth(k, x, z) { const { hw, hl } = this; return k === 'f' ? z + hl - at(this.f, (x / hw + 1) / 2) : k === 'b' ? hl - z - at(this.b, (x / hw + 1) / 2) : k === 'l' ? x + hw - at(this.l, (z / hl + 1) / 2) : hw - x - at(this.r, (z / hl + 1) / 2); }
  // 钣金连续：相邻两段的落差有限，柱撞会把两侧一起拖进去
  relax(k) { const a = this[k], g = k === 'f' || k === 'b' ? .2 : .15; this.mut++; for (let p = 0; p < 2; p++) { for (let i = 1; i < a.length; i++) if (a[i] < a[i - 1] - g) a[i] = a[i - 1] - g; for (let i = a.length - 2; i >= 0; i--) if (a[i] < a[i + 1] - g) a[i] = a[i + 1] - g; } }
  scuff(k, u, c) { const a = this[k], n = a.length - 1, i = Math.round(clamp(u, 0, 1) * n), o = a[i]; a[i] = Math.min(1, o + c); return a[i] - o; }

  // 由变形推导零件、玻璃、机械状态；只会变坏，返回新发生的事件。hard=false 时不掉轮、不爆胎（AI 用）
  derive(hard = true) {
    const E = [], P = this.part, G = this.glass, S = this.s, L = S.L, up = (A, i, v, k) => { if (v > A[i]) { E.push({ k, i, from: A[i], to: v }); A[i] = v; } };
    const F = avg(this.f), B = avg(this.b), fl = top(this.f, 0, 3), fr = top(this.f, 4, 7), bl = top(this.b, 0, 3), br = top(this.b, 4, 7), fm = top(this.f), bm = top(this.b), T = Math.max(top(this.tl), top(this.tr));
    const i0 = Math.max(1, Math.round(this.af / L * 8) + 1), i1 = Math.round((this.af + S.wb * .62) / L * 8), sl = top(this.l, i0, i1 + 1), sr = top(this.r, i0, i1 + 1);
    const st = (v, a, b) => (v > b ? 2 : v > a ? 1 : 0);
    up(P, 0, st(Math.max(F, fm * .62), .09, .3), 'part'); up(P, 1, st(Math.max(B, bm * .62), .09, .28), 'part');
    up(P, 2, st(F, .2, .62), 'part'); up(P, 3, st(B, .17, .5), 'part'); up(P, 4, st(sl, .15, .33), 'part'); up(P, 5, st(sr, .15, .33), 'part');
    if (at(this.l, (this.af + .5) / L) > .06 || this.wl[1] > .75) up(P, 6, 2, 'part'); if (at(this.r, (this.af + .5) / L) > .06 || this.wr[1] > .75) up(P, 7, 2, 'part');
    if (this.hasWing) up(P, 8, st(Math.max(B, T), .16, .3), 'part');
    // 夹层前风挡先裂后碎，钢化的侧窗与后窗直接碎
    up(G, 0, F > .66 || T > .2 ? 2 : F > .28 || T > .05 ? 1 : 0, 'glass'); if (B > .2 || T > .16) up(G, 1, 2, 'glass'); if (sl > .1 || top(this.tl) > .1) up(G, 2, 2, 'glass'); if (sr > .1 || top(this.tr) > .1) up(G, 3, 2, 'glass');
    if (fl > .05) up(G, 4, 2, 'glass'); if (fr > .05) up(G, 5, 2, 'glass'); if (bl > .05) up(G, 6, 2, 'glass'); if (br > .05) up(G, 7, 2, 'glass');
    // 机械：散热器在最前，发动机前置 / 中后置分别看车头与车尾
    const en = this.mid ? B : F, eo = this.eng; this.cool = Math.max(this.cool, S.cyl ? sat((Math.max(F, fm * .6) - .1) / .3) : 0); this.eng = Math.max(this.eng, sat((en - .2) / .72)); if (eo < .35 && this.eng >= .35) E.push({ k: 'eng', to: 1 });
    for (let i = 0; i < 4; i++) {
      const fw = i < 2, lf = i % 2 === 0, d = fw ? this.af : this.ar, sd = at(lf ? this.l : this.r, d / L), end = fw ? this.f : this.b, corner = lf ? Math.max(end[0], end[1] * .8) : Math.max(end[6], end[5] * .8), room = (fw ? this.af : L - this.ar) - .46, w = sat(sd / .3 + Math.max(0, corner - room) / .55 + this.wx[i]);
      if (w > this.wd[i]) this.wd[i] = w; if (!hard) { this.wd[i] = Math.min(this.wd[i], .5); continue; } if (w > .6) up(this.flat, i, 1, 'flat'); if (w >= .98) up(this.off, i, 1, 'wheel');
    }
    this.ver++; return E;
  }
  // 总体损伤 0..1，用于 HUD 与维修费
  total() { return sat((avg(this.f) + avg(this.b)) * .55 + (avg(this.l) + avg(this.r)) * .75 + (avg(this.tl) + avg(this.tr)) * .5 + (this.wd[0] + this.wd[1] + this.wd[2] + this.wd[3]) * .06 + this.eng * .12 + (avg(this.wl) + avg(this.wr) + avg(this.wf) + avg(this.wb)) * .02); }
  zones() { return { f: sat(top(this.f) / .5), b: sat(top(this.b) / .5), l: sat(top(this.l) / .3), r: sat(top(this.r) / .3), t: sat(Math.max(top(this.tl), top(this.tr)) / .3), eng: this.eng, wd: this.wd, flat: this.flat, off: this.off }; }
  // 应急处理：让车重新能开（装回车轮、补胎、机械恢复到勉强可用），外观损伤保留
  limp() { for (let i = 0; i < 4; i++) { this.off[i] = this.flat[i] = 0; this.wx[i] = 0; this.wd[i] = Math.min(this.wd[i], .3); } this.eng = Math.min(this.eng, .4); this.limped = 1; this.ver++; }

  // ---- 画面形变场：静止车身坐标 (x 右, y 上, d 距车头) → 位移 (dx,dy,dz) 与刮擦强度 ----
  field(x, y, d, o, n0 = 0, n1 = 0, n2 = 0) {
    const { hw, s } = this, L = s.L, H = s.H, u = (x / hw + 1) / 2, v = d / L, sg = x < 0 ? -1 : 1, ax = Math.abs(x) / hw; let dx = 0, dy = 0, dz = 0, amp = 0, wr = 0; const hood = s.shape.box ? 1.15 : .92, yk = smooth(hood * .62, hood * .95, y);
    const cf = at(this.f, u); if (cf > .002) { const Z = 1.9 * cf + .3, q = 1 - d / Z; if (q > 0) { const g = q * Math.sqrt(q), arch = Math.sin(Math.PI * Math.min(1, Math.max(0, d) / Z)); dz += cf * g; dy += cf * (.42 * yk - .1 * (1 - yk)) * arch; dx += sg * ax * ax * cf * .14 * arch; amp = Math.max(amp, Math.min(.062, cf * .15) * Math.sqrt(q)); wr = Math.max(wr, sat(cf * 1.5) * .62 * g); } }
    const cb = at(this.b, u); if (cb > .002) { const e = L - d, Z = 1.9 * cb + .28, q = 1 - e / Z; if (q > 0) { const g = q * Math.sqrt(q), arch = Math.sin(Math.PI * Math.min(1, Math.max(0, e) / Z)); dz -= cb * g; dy += cb * (.36 * yk - .08 * (1 - yk)) * arch; dx += sg * ax * ax * cb * .12 * arch; amp = Math.max(amp, Math.min(.06, cb * .15) * Math.sqrt(q)); wr = Math.max(wr, sat(cb * 1.5) * .62 * g); } }
    if (this.sh[0]) { const q = 1 - d / 1.35; if (q > 0) dx += this.sh[0] * Math.pow(q, 1.3); } if (this.sh[1]) { const q = 1 - (L - d) / 1.25; if (q > 0) dx += this.sh[1] * Math.pow(q, 1.3); }
    const hy = 1 - .55 * smooth(H * .66, H * .92, y);
    const cl = at(this.l, v); if (cl > .002) { const Z = 1.9 * cl + .2, q = 1 - (x + hw) / Z; if (q > 0) { const g = q * Math.sqrt(q); dx += cl * g * hy; amp = Math.max(amp, Math.min(.05, cl * .18) * q); wr = Math.max(wr, sat(cl * 2.2) * .62 * g); } }
    const cr = at(this.r, v); if (cr > .002) { const Z = 1.9 * cr + .2, q = 1 - (hw - x) / Z; if (q > 0) { const g = q * Math.sqrt(q); dx -= cr * g * hy; amp = Math.max(amp, Math.min(.05, cr * .18) * q); wr = Math.max(wr, sat(cr * 2.2) * .62 * g); } }
    const T = s.shape.top, c0 = T[2][0], c1 = Math.min(L, T[6][0]), tv = (d - c0) / (c1 - c0); if (tv > -.15 && tv < 1.15) { const ct = lerp(at(this.tl, tv), at(this.tr, tv), sat(u * 1.6 - .3)); if (ct > .002) { const q = 1 - (H - y) / (.5 + 1.2 * ct); if (q > 0) { const w = smooth(-.15, .1, tv) * smooth(1.15, .9, tv); dy -= ct * q * w; dx += sg * ct * .18 * Math.sin(Math.PI * q) * w; amp = Math.max(amp, Math.min(.05, ct * .16) * q * w); wr = Math.max(wr, sat(ct * 2.2) * .62 * q * w); } } }
    dx += n0 * amp; dy += n1 * amp; dz += n2 * amp;
    // 刮擦：只在靠近对应表面处显示
    wr = Math.max(wr, at(this.wf, u) * smooth(.5, .08, d), at(this.wb, u) * smooth(.45, .06, L - d), at(this.wl, v) * smooth(.3, .06, x + hw), at(this.wr, v) * smooth(.3, .06, hw - x), this.wt[0] * smooth(.2, .03, H - y));
    o[0] = dx; o[1] = dy; o[2] = dz; o[3] = wr; return o;
  }

  // ---- 联机：压成约 70 字节 ----
  pack() {
    const o = []; const q = (v, m = 1) => o.push(clamp(Math.round(v / m * 255), 0, 255)); for (const [k] of ARR) for (const v of this[k]) q(v); for (const v of this.sh) q(v + .5); for (const [k] of WEAR) for (const v of this[k]) q(v); for (const v of this.wd) q(v); q(this.eng); q(this.cool);
    let b = 0, n = 0; const bits = (v, k) => { b |= v << n; n += k; while (n >= 8) { o.push(b & 255); b >>= 8; n -= 8; } }; for (const v of this.part) bits(v, 2); for (const v of this.glass) bits(v, 2); for (let i = 0; i < 4; i++) bits(this.flat[i] | this.off[i] << 1, 2); if (n) o.push(b & 255); return btoa(String.fromCharCode(...o));
  }
  // 写入收到的状态；返回与旧状态相比新发生的事件（用于补播碎片与声音），数据非法时返回 null
  unpack(str) {
    let s; try { s = atob(String(str)); } catch { return null; } let i = 0; const need = ARR.reduce((a, [, n]) => a + n, 0) + 2 + WEAR.reduce((a, [, n]) => a + n, 0) + 6 + 6; if (s.length !== need) return null; const g = (m = 1) => s.charCodeAt(i++) / 255 * m, E = [];
    for (const [k, n] of ARR) for (let j = 0; j < n; j++) this[k][j] = Math.min(this.cap[k], g()); for (let j = 0; j < 2; j++) { const v = g() - .5; this.sh[j] = Math.abs(v) < .003 ? 0 : v; } for (const [k, n] of WEAR) for (let j = 0; j < n; j++) this[k][j] = g(); for (let j = 0; j < 4; j++) this.wd[j] = g(); this.eng = g(); this.cool = g();
    let b = 0, n = 0; const bits = (k) => { while (n < k) { b |= s.charCodeAt(i++) << n; n += 8; } const v = b & (1 << k) - 1; b >>= k; n -= k; return v; }, set = (A, j, v, k) => { if (v > A[j]) E.push({ k, i: j, from: A[j], to: v }); A[j] = v; }; for (let j = 0; j < 9; j++) set(this.part, j, Math.min(2, bits(2)), 'part'); for (let j = 0; j < 8; j++) set(this.glass, j, Math.min(2, bits(2)), 'glass'); for (let j = 0; j < 4; j++) { const v = bits(2); set(this.flat, j, v & 1, 'flat'); set(this.off, j, v >> 1, 'wheel'); }
    this.mut++; this.ver++; return E;
  }
}
