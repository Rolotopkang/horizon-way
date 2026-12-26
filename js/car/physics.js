// 六自由度车辆动力学：射线悬挂、复合滑移轮胎、发动机/变速箱/差速器、气动、碰撞。纯 JS，Node 可测
import { tyreR } from './specs.js';
import { clamp, lerp, sat, noise } from '../core/noise.js';
import { SURF_PROP } from '../world/ground.js';

const G0 = 9.81, RHO = 1.2;
const mf = (r) => Math.sin(1.38 * Math.atan(2.24 * r)); // r=1 为峰值，滑动后保留约 83%
// 前进方向 -z，右 +x
export class CarSim {
  constructor(spec, ground, up = {}) { this.ground = ground; this.setSpec(spec, up); this.pos = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.w = [0, 0, 0]; this.in = { thr: 0, brk: 0, steer: 0, hand: 0, nitro: 0, up: 0, down: 0 }; this.assist = { abs: 1, tcs: 1, stab: .55, auto: 1 }; this.R = new Float64Array(9); this.reset(0, 1, 0, 0); this.hits = []; this.trunks = []; }
  setSpec(s, up = {}) {
    this.s = s; const e = up.engine || 0, w = up.weight || 0, t = up.tyre || 0, b = up.brake || 0, su = up.susp || 0; const m = this.m = (s.mass + 75) * (1 - .035 * w); this.pk = 1 + .09 * e; this.mu = s.mu * (1 + .035 * t); this.brakeK = 1 + .1 * b; this.rb = s.drive === 'RWD' ? 1.06 : 1;
    this.rf = tyreR(s.tyreF || s.tyre); this.rr = tyreR(s.tyre); this.cgh = s.shape.box ? .72 : s.shape.mid ? .45 : .30 + s.H * .16; const a = s.wb * (1 - s.wd), bb = s.wb * s.wd; const tr = s.W / 2 - (s.tyre[0] / 2000) - .035, tf = s.W / 2 - ((s.tyreF || s.tyre)[0] / 2000) - .035;
    const fr = (s.shape.box ? 1.55 : s.cl > .5 ? 2.35 : 1.95) * (1 + .07 * su), trv = s.travel || .1; this.a = a; this.b = bb;
    this.I = [m * (s.H * s.H * .55 + s.L * s.L) / 12.5, m * (s.L * s.L + s.W * s.W) / 12.8, m * (s.W * s.W + s.H * s.H * .8) / 11.5]; // 俯仰 横摆 侧倾
    this.wh = [[-tf, -a, 1], [tf, -a, 1], [-tr, bb, 0], [tr, bb, 0]].map(([x, z, f], i) => { const load = m * G0 * (f ? s.wd : 1 - s.wd) / 2, k = Math.pow(2 * Math.PI * fr, 2) * load / G0, r = f ? this.rf : this.rr; return { x, z, f, r, k, c: 2 * .42 * Math.sqrt(k * load / G0), load, trv, sag: load / k, w: 0, rot: 0, comp: 0, pc: 0, N: 0, sr: 0, sa: 0, slip: 0, steer: 0, surf: 0, on: false, I: .55 * (f ? 21 : 25) * r * r + .35, hy: 0, cx: 0, cy: 0, cz: 0, fx: 0, fy: 0 }; });
    for (const h of this.wh) h.top = -(this.cgh - h.r) - h.sag; // 自由伸长时轮心位置；静载下沉 sag 后轮心恰为 r
    this.arb = [m * (s.shape.box ? 7 : 16), m * (s.shape.box ? 6 : 12)]; this.gear = 1; this.rpm = 900; this.shiftT = 0; this.clutch = 1; this.nitro = 1; this.ev = !s.cyl; this.idle = this.ev ? 0 : 850; this.launch = this.ev ? 0 : s.turbo ? 3200 : 3800;
    this.df = s.drive === 'FWD' ? 1 : s.drive === 'AWD' ? (s.wd > .52 ? .42 : .33) : 0; this.lock = Math.min(.62, 5.4 / s.wb * .3 + .02);
  }
  torque(rpm) { // 发动机外特性
    const s = this.s, pw = s.hp * 735.5 * this.pk, t = s.tq * this.pk; if (rpm > s.rl) return 0; if (this.ev) return Math.min(t, pw / Math.max(1, rpm * .10472));
    const x = rpm / s.rl, pp = s.turbo ? .88 : .95, low = s.turbo ? (x < .28 ? .52 + 1.7 * x : 1) : .70 + .30 * Math.sin(Math.min(1, x / .66) * 1.5708); const lim = pw / (rpm * .10472 + 1); return Math.max(0, Math.min(t * low, lim * (x > pp ? 1 - (x - pp) * 1.1 : 1)));
  }
  reset(x, y, z, yaw, h) { this.pos = [x, y, z]; this.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; this.v = [0, 0, 0]; this.w = [0, 0, 0]; for (const w of this.wh) { w.w = 0; w.comp = w.pc = w.sag; w.steer = 0; } this.gear = 1; this.rpm = this.idle; this.st = 0; this.mat(); this.air = 0; this.damage = 0; }
  place(x, z, yaw, yRef = 1e9) { const o = this.ground.at(x, z, yRef, {}); this.reset(x, o.h + this.cgh + .03, z, yaw); }
  mat() { const [x, y, z, w] = this.q, R = this.R; R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w); R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w); R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y); }
  get yaw() { return Math.atan2(this.R[2], this.R[8]); }
  get speed() { return Math.hypot(this.v[0], this.v[1], this.v[2]); }
  get vf() { return -(this.v[0] * this.R[2] + this.v[1] * this.R[5] + this.v[2] * this.R[8]); }
  get vs() { return this.v[0] * this.R[0] + this.v[1] * this.R[3] + this.v[2] * this.R[6]; }
  addForce(fx, fy, fz, rx, ry, rz) { const F = this.F, T = this.T; F[0] += fx; F[1] += fy; F[2] += fz; T[0] += ry * fz - rz * fy; T[1] += rz * fx - rx * fz; T[2] += rx * fy - ry * fx; }
  impulse(jx, jy, jz, rx, ry, rz) { const m = this.m, v = this.v; v[0] += jx / m; v[1] += jy / m; v[2] += jz / m; this.angImp(ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx); }
  angImp(tx, ty, tz) { const R = this.R, I = this.I, w = this.w; const a = (R[0] * tx + R[3] * ty + R[6] * tz) / I[0], b = (R[1] * tx + R[4] * ty + R[7] * tz) / I[1], c = (R[2] * tx + R[5] * ty + R[8] * tz) / I[2]; w[0] += R[0] * a + R[1] * b + R[2] * c; w[1] += R[3] * a + R[4] * b + R[5] * c; w[2] += R[6] * a + R[7] * b + R[8] * c; }
  effMass(rx, ry, rz, nx, ny, nz) { const tx = ry * nz - rz * ny, ty = rz * nx - rx * nz, tz = rx * ny - ry * nx, R = this.R, I = this.I; const a = R[0] * tx + R[3] * ty + R[6] * tz, b = R[1] * tx + R[4] * ty + R[7] * tz, c = R[2] * tx + R[5] * ty + R[8] * tz; return 1 / (1 / this.m + a * a / I[0] + b * b / I[1] + c * c / I[2]); }
  step(dt) { // 建议 dt = 1/240
    const s = this.s, R = this.R, v = this.v, w = this.w, inp = this.in, W = this.wh, gd = this.ground; this.F = [0, -this.m * G0, 0]; this.T = [0, 0, 0]; const vf = this.vf, vs = this.vs, sp = this.speed, av = Math.abs(vf);
    // ---- 转向：速度相关转角 + 轻度反打辅助 ----
    const grip = this.mu * 9.81 * 1.05, need = Math.atan(s.wb * grip / Math.max(30, vf * vf)) + .085, max = Math.min(this.lock, need); let tgt = inp.steer * max; const beta = av > 4 ? Math.atan2(vs, av) : 0; if (vf > 5) tgt = clamp(tgt + Math.sign(beta) * Math.max(0, Math.abs(beta) - .1) * 1.05 * this.assist.stab, -this.lock, this.lock); const rate = (inp.fast ? 7 : 3.4) * dt; this.st += clamp(tgt - this.st, -rate, rate); const st = this.st;
    // 阿克曼
    if (Math.abs(st) > 1e-4) { const rad = s.wb / Math.tan(st), t = W[1].x; W[0].steer = Math.atan(s.wb / (rad + t)); W[1].steer = Math.atan(s.wb / (rad - t)); } else W[0].steer = W[1].steer = 0;
    // ---- 传动 ----
    const drv = this.df, wF = (W[0].w + W[1].w) / 2, wR = (W[2].w + W[3].w) / 2, wd = drv * wF + (1 - drv) * wR; const rev = this.gear < 0, gr = rev ? -3.4 : s.gears[Math.max(0, this.gear - 1)], ratio = gr * s.fd; let thr = inp.thr; const er = Math.abs(wd * ratio) * 9.5493; if (this.shiftT > 0) { this.shiftT -= dt; }
    this.auto(dt, er, vf); const free = this.idle + thr * (this.launch - this.idle); let slipClutch = er < free && !this.ev; const rt = this.shiftT > 0 ? er * .92 + 300 : slipClutch ? Math.max(free, er) : er; this.rpm += (rt - this.rpm) * (1 - Math.exp(-dt * 26)); let tq = 0;
    const nit = inp.nitro && this.nitro > 0 && thr > .1 && this.gear > 0; this.nitroOn = !!nit; if (nit) this.nitro = Math.max(0, this.nitro - dt / 5.5); else this.nitro = Math.min(1, this.nitro + dt / 45);
    if (this.shiftT <= 0) { if (thr > .01) tq = this.torque(Math.max(this.rpm, this.ev ? 0 : 1200)) * thr * .9 * (nit ? 1.38 : 1); if (er > s.rl) tq = -s.tq * .3; else if (thr < .05 && !slipClutch) tq = -(this.ev ? .16 : .11) * s.tq * Math.min(1, er / 2500); }
    let axT = tq * ratio; if (rev && vf < -13) axT = Math.max(axT, 0); this.load = thr; const tF = axT * drv, tR = axT * (1 - drv);
    // ---- 悬挂与接地 ----
    const g = this._g || (this._g = {}); let on = 0; const rg = this.rough || 0;
    for (const h of W) {
      const lx = h.x, ly = h.top, lz = h.z; const ax = this.pos[0] + R[0] * lx + R[1] * ly + R[2] * lz, ay = this.pos[1] + R[3] * lx + R[4] * ly + R[5] * lz, az = this.pos[2] + R[6] * lx + R[7] * ly + R[8] * lz; const ux = R[1], uy = R[4], uz = R[7];
      gd.at(ax - ux * h.sag, az - uz * h.sag, ay, g); const bmp = SURF_PROP[g.surf].bump; const hh = g.h + (bmp > .004 ? bmp * noise(ax * 1.9, az * 1.9) * 1.6 : 0); h.surf = g.surf; h.gx = g.nx; h.gy = g.ny; h.gz = g.nz; h.road = g.road;
      const dot = ux * g.nx + uy * g.ny + uz * g.nz; const dist = dot > .2 ? ((ay - hh) * g.ny) / dot : 9; let c = h.r - dist; /* 压缩量：顶点到地面不足 r 时为正 */ c = Math.min(c, h.trv + h.sag + .06); h.pc = h.comp; h.comp = Math.max(c, -h.trv * .4); h.on = c > 0 && dot > .2; if (h.on) on++;
      h.hy = ly - Math.max(0, 0) + h.comp; // 轮心车身系高度
      const vc = (h.comp - h.pc) / dt; let N = h.on ? h.k * c + clamp(vc, -3, 3) * h.c * (vc > 0 ? .85 : 1.15) : 0; if (c > h.trv + h.sag * .9) N += (c - h.trv - h.sag * .9) * h.k * 9; h.N = Math.max(0, N);
    }
    for (const [i, j, k] of [[0, 1, 0], [2, 3, 1]]) { const d = (W[i].comp - W[j].comp) * this.arb[k]; if (W[i].on) W[i].N = Math.max(0, W[i].N + d); if (W[j].on) W[j].N = Math.max(0, W[j].N - d); }
    // ---- 轮胎 ----
    const ws = this._ws || (this._ws = [0, 0, 0, 0]); for (let i = 0; i < 4; i++) ws[i] = W[i].w; let maxSlip = 0; const brk = inp.brk; const bt = this.m * 9.81 * 1.28 * this.mu * this.brakeK * brk; this.tcsOn = this.absOn = false;
    for (let i = 0; i < 4; i++) {
      const h = W[i], cx = this.pos[0] + R[0] * h.x + R[1] * (h.hy - h.r) + R[2] * h.z, cy = this.pos[1] + R[3] * h.x + R[4] * (h.hy - h.r) + R[5] * h.z, cz = this.pos[2] + R[6] * h.x + R[7] * (h.hy - h.r) + R[8] * h.z; h.cx = cx; h.cy = cy; h.cz = cz; const rx = cx - this.pos[0], ry = cy - this.pos[1], rz = cz - this.pos[2];
      let Td = (h.f ? tF : tR) / 2; const mw = ws[i ^ 1]; if ((h.f ? drv : 1 - drv) > 0) Td -= clamp((ws[i] - mw) * (h.f ? 90 : 170), -900, 900); if (drv > 0 && drv < 1) Td -= clamp(((h.f ? wF : wR) - wd) * 60, -700, 700);
      const cs = Math.cos(h.steer), sn = Math.sin(h.steer); // 轮前向（车身系）= (sn,0,-cs)
      let fx = R[0] * sn - R[2] * cs, fy = R[3] * sn - R[5] * cs, fz = R[6] * sn - R[8] * cs; const nx = h.gx, ny = h.gy, nz = h.gz; let d = fx * nx + fy * ny + fz * nz; fx -= nx * d; fy -= ny * d; fz -= nz * d; d = Math.hypot(fx, fy, fz) || 1; fx /= d; fy /= d; fz /= d; const sx = fy * nz - fz * ny, sy = fz * nx - fx * nz, sz = fx * ny - fy * nx; // 右
      const px = v[0] + w[1] * rz - w[2] * ry, py = v[1] + w[2] * rx - w[0] * rz, pz = v[2] + w[0] * ry - w[1] * rx; const vl = px * fx + py * fy + pz * fz, vt = px * sx + py * sy + pz * sz; let mu = this.mu * gd.grip(h.surf, 0) * (h.f ? 1 : this.rb); if (h.surf > 0 && h.surf < 6 && s.off) mu *= s.off; mu *= clamp(1.06 - .06 * h.N / h.load, .82, 1.08);
      const den = Math.max(Math.abs(vl), 2.6), Fm = mu * h.N; const srP = h.surf === 0 || h.surf === 6 ? .105 : .2, saP = (h.surf === 0 || h.surf === 6 ? .135 : .24) * (h.f ? 1 : .92);
      if (!inp.hand || h.f) { const sr0 = (h.w * h.r - vl) / den; const strict = this.assist.tcs > 1, lim = strict ? srP * Math.max(.3, 1 - .75 * Math.abs(Math.atan2(vt, den) / saP)) : srP * 1.25 * (inp.hand ? 9 : 1); if (this.assist.tcs && Td * Math.sign(vl || 1) > 0 && Math.abs(sr0) > lim) { Td *= clamp(1 - (Math.abs(sr0) - lim) * (strict ? 11 : 3.2), strict ? 0 : .15, 1); this.tcsOn = av > 2; } }
      // 横向 + 纵向复合滑移，轮速半隐式积分
      const al = Math.atan2(vt, den) / saP; let sr = (h.w * h.r - vl) / den, sn2 = sr / srP, rho = Math.hypot(sn2, al) + 1e-6, Fr = Fm * mf(rho) / rho; const Kx = Fr / srP / den; // Fx = Kx*(w r - vl)
      let Tb = bt * (h.f ? .66 : .34) / 2 * h.r; if (this.assist.abs && brk > .05 && av > 3 && sr < -srP * 1.05) { Tb *= clamp(1 + (sr + srP * 1.05) * 9, .12, 1); this.absOn = true; } if (inp.hand && !h.f) Tb = Math.max(Tb, 3600 + this.m); Tb += SURF_PROP[h.surf].roll * h.N * h.r;
      const Ie = h.I + dt * h.r * h.r * Kx; let nw = (h.I * h.w + dt * (Td + h.r * Kx * vl)) / Ie; const db = dt * Tb / Ie; nw = Math.abs(nw) <= db ? 0 : nw - Math.sign(nw) * db; h.w = nw; h.rot += nw * dt;
      sr = (nw * h.r - vl) / den; sn2 = sr / srP; rho = Math.hypot(sn2, al) + 1e-6; Fr = Fm * mf(rho) / rho; let Fx = Fr * sn2, Fy = -Fr * al; if (sp < .35 && thr < .02) { Fx = clamp(-vl * this.m * 18, -Fm, Fm) * .25 * (brk || inp.hand || 1); Fy = clamp(-vt * this.m * 18, -Fm, Fm) * .25; }
      h.sr = sr; h.sa = al * saP; h.slip = h.on ? Math.max(0, rho - 1.05) * Math.min(1, (Math.abs(vt) + Math.abs(nw * h.r - vl)) / 5) : 0; h.fx = Fx; h.fy = Fy; if (h.slip > maxSlip) maxSlip = h.slip;
      if (h.on) { this.addForce(fx * Fx + sx * Fy + nx * h.N, fy * Fx + sy * Fy + ny * h.N, fz * Fx + sz * Fy + nz * h.N, rx, ry * .82, rz); }
    }
    this.on = on; this.slip = maxSlip; this.air = on === 0 ? this.air + dt : 0;
    // ---- 气动 ----
    const q = .5 * RHO * sp; const dr = q * s.cd * s.area; this.F[0] -= dr * v[0]; this.F[1] -= dr * v[1]; this.F[2] -= dr * v[2]; const dfc = .5 * RHO * vf * vf * s.cl * s.area; if (on > 1) this.addForce(-R[1] * dfc, -R[4] * dfc, -R[7] * dfc, -R[2] * -.05, -R[5] * -.05, -R[8] * -.05);
    // 横摆稳定（漂移时减弱）
    if (on >= 3 && av > 6) { const yr = -w[1], ideal = clamp(vf * Math.tan(st) / (s.wb * (1 + vf * vf / 1800)), -grip / av * 1.1, grip / av * 1.1); const k = this.assist.stab * (inp.hand ? 0 : 1) * (Math.abs(beta) > .22 ? .45 : 1); this.T[1] += (yr - ideal) * this.I[1] * 2.6 * k; }
    if (on === 0) { this.T[0] -= w[0] * this.I[0] * 1.1; this.T[2] -= w[2] * this.I[2] * 1.1; }
    for (let i = 0; i < 3; i++) this.T[i] -= w[i] * this.I[1] * .05;
    // ---- 积分 ----
    for (let i = 0; i < 3; i++) v[i] += this.F[i] / this.m * dt; this.angImp(this.T[0] * dt, this.T[1] * dt, this.T[2] * dt); for (let i = 0; i < 3; i++) this.pos[i] += v[i] * dt; const Q = this.q, [a, b, c] = w, h = dt / 2; const nx = Q[0] + h * (a * Q[3] + b * Q[2] - c * Q[1]), ny = Q[1] + h * (b * Q[3] + c * Q[0] - a * Q[2]), nz = Q[2] + h * (c * Q[3] + a * Q[1] - b * Q[0]), nw = Q[3] + h * (-a * Q[0] - b * Q[1] - c * Q[2]), l = 1 / Math.hypot(nx, ny, nz, nw); Q[0] = nx * l; Q[1] = ny * l; Q[2] = nz * l; Q[3] = nw * l; this.mat();
  }
  auto(dt, er, vf) {
    const s = this.s, n = s.gears.length, inp = this.in; if (this.shiftT > 0) return; const go = (g) => { if (g === this.gear) return; this.shiftT = this.ev ? 0 : s.cls === 'X' || s.cls === 'S' ? .07 : .13; this.gear = g; this.shifted = 1; };
    if (this.wantRev) { if (this.gear > 0 && vf < 1.2) { this.gear = -1; } return; } if (this.gear < 0) { if (vf > -1.2) this.gear = 1; return; }
    if (!this.assist.auto) { if (inp.up) { inp.up = 0; if (this.gear < n) go(this.gear + 1); } if (inp.down) { inp.down = 0; if (this.gear > 1 && er * s.gears[this.gear - 2] / s.gears[this.gear - 1] < s.rl * 1.04) go(this.gear - 1); } return; }
    const vr = Math.abs(vf) / this.rr * s.gears[this.gear - 1] * s.fd * 9.5493, r = Math.min(er, vr * 1.12); if (r > s.rl * (.80 + .165 * inp.thr) && this.gear < n) go(this.gear + 1); else if (this.gear > 1) { const lo = vr * s.gears[this.gear - 2] / s.gears[this.gear - 1]; if (lo < s.rl * (.42 + .42 * Math.max(inp.thr, inp.brk * .8))) go(this.gear - 1); }
  }
  // ---- 碰撞：车身 OBB 对建筑/护栏/树干/地面 ----
  collide(dt, trunksFn) {
    const s = this.s, R = this.R, hw = s.W / 2, hl = s.L / 2, off = s.shape.fo + s.wb / 2 - s.L / 2; /* 车体中心相对轴距中点 */ const mid = (this.b - this.a) / 2; this.hits.length = 0; const co = mid - off; // 车体中心 z（车身系）
    const base = -this.cgh + .22;
    const solve = (px, py, pz, nx, ny, nz, depth, e = .18, mu = .35, soft = 1) => {
      this.pos[0] += nx * depth * soft; this.pos[1] += ny * depth * soft; this.pos[2] += nz * depth * soft; const rx = px - this.pos[0], ry = (py - this.pos[1]) * .35, rz = pz - this.pos[2], v = this.v, w = this.w; const vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx, vn = vx * nx + vy * ny + vz * nz; if (vn >= 0) return 0; const jn = -(1 + e) * vn * this.effMass(rx, ry, rz, nx, ny, nz); this.impulse(nx * jn, ny * jn, nz * jn, rx, ry, rz); let tx = vx - nx * vn, ty = vy - ny * vn, tz = vz - nz * vn; const tl = Math.hypot(tx, ty, tz); if (tl > .05) { const jt = Math.min(mu * jn, tl * this.m * .5); this.impulse(-tx / tl * jt, -ty / tl * jt, -tz / tl * jt, rx, ry, rz); } const f = -vn; if (f > .6) this.hits.push({ f, x: px, y: py, z: pz, nx, nz }); return f; };
    const cx = this.pos[0] + R[2] * co, cy = this.pos[1], cz = this.pos[2] + R[8] * co, rad = Math.hypot(hw, hl);
    // 建筑 OBB（二维 SAT）
    const bx = this.ground.boxesNear(cx, cz); if (bx) for (const b of bx) {
      if (cy > b.y1 + .4 || cy + 1 < b.y0) continue; const dx = cx - b.x, dz = cz - b.z; if (dx * dx + dz * dz > (rad + b.r) ** 2) continue; const fx = -R[2], fz = -R[8], fl = Math.hypot(fx, fz) || 1, ax = [[b.ca, b.sa], [-b.sa, b.ca], [fx / fl, fz / fl], [-fz / fl, fx / fl]]; let best = 1e9, bnx = 0, bnz = 0; let ok = true;
      for (let i = 0; i < 4; i++) { const [ux, uz] = ax[i], d = dx * ux + dz * uz, rb = b.hw * Math.abs(b.ca * ux + b.sa * uz) + b.hd * Math.abs(-b.sa * ux + b.ca * uz), rc = hl * Math.abs(ax[2][0] * ux + ax[2][1] * uz) + hw * Math.abs(ax[3][0] * ux + ax[3][1] * uz), o = rb + rc - Math.abs(d); if (o <= 0) { ok = false; break; } if (o < best) { best = o; const sg = d < 0 ? -1 : 1; bnx = ux * sg; bnz = uz * sg; } } if (!ok) continue;
      // 接触点：最深角点，两角同深取中点
      let m1 = -1e9, p = null, cnt = 0, sxx = 0, szz = 0; const cs = []; for (const [a, c] of [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]]) { const wx = this.pos[0] + R[0] * a + R[2] * (c + co), wz = this.pos[2] + R[6] * a + R[8] * (c + co), d = -((wx - b.x) * bnx + (wz - b.z) * bnz); cs.push([wx, wz, d]); if (d > m1) m1 = d; } for (const c of cs) if (c[2] > m1 - .12) { sxx += c[0]; szz += c[1]; cnt++; } solve(sxx / cnt, this.pos[1], szz / cnt, bnx, 0, bnz, best, .2, .3);
    }
    // 护栏
    for (const [a, c] of [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl], [-hw, 0], [hw, 0]]) {
      const px = this.pos[0] + R[0] * a + R[2] * (c + co), pz = this.pos[2] + R[6] * a + R[8] * (c + co), py = this.pos[1] + R[3] * a + R[5] * (c + co); const o = this.ground.road(px, pz, py + .5, this._rr || (this._rr = {})); if (!o.road || !o.road.rail) continue; const r = o.road, side = o.lat < 0 ? 1 : 2, i2 = Math.min(r.n - 1, o.i + 1); if (!(r.rail[o.i] & side) || !(r.rail[r.closed ? (o.i + 1) % r.n : i2] & side)) continue; const lim = r.hw + .5; const pen = Math.abs(o.lat) - lim; if (pen <= 0 || pen > 1.5 || py - o.h > 1.25) continue; // 从路内撞向护栏
      const p = r.p, e0 = o.i * 3, e1 = ((o.i + 1) % r.n) * 3, tx = p[e1] - p[e0], tz = p[e1 + 2] - p[e0 + 2], tl = Math.hypot(tx, tz) || 1, sg = o.lat < 0 ? 1 : -1; const inLat = (this.pos[0] - p[e0]) * -tz / tl + (this.pos[2] - p[e0 + 2]) * tx / tl; if (Math.abs(inLat) > lim + .2) continue; solve(px, py, pz, -tz / tl * sg, 0, tx / tl * sg, pen, .12, .22);
    }
    // 树干
    if (trunksFn && this.speed > .5) { const T = trunksFn(cx, cz, rad + 1.2, this.trunks); for (let i = 0; i < T.length; i += 4) { const dx = T[i] - this.pos[0], dz = T[i + 2] - this.pos[2]; if (this.pos[1] - T[i + 1] > 6) continue; const lx = R[0] * dx + R[6] * dz, lz = R[2] * dx + R[8] * dz - co, qx = clamp(lx, -hw, hw), qz = clamp(lz, -hl, hl); let ex = qx - lx, ez = qz - lz, d = Math.hypot(ex, ez); const r = T[i + 3]; if (d > r) continue; if (d < 1e-4) { if (hw - Math.abs(lx) < hl - Math.abs(lz)) { ex = -Math.sign(lx) || 1; ez = 0; d = -(hw - Math.abs(lx)); } else { ex = 0; ez = -Math.sign(lz) || 1; d = -(hl - Math.abs(lz)); } } else { ex /= d; ez /= d; } const nx = R[0] * ex + R[2] * ez, nz = R[6] * ex + R[8] * ez, l = Math.hypot(nx, nz) || 1; solve(T[i], this.pos[1], T[i + 2], nx / l, 0, nz / l, r - d, .15, .3); } }
    // 车身触地（翻滚、坡顶刮底）
    const g = this._g2 || (this._g2 = {}); const top = s.H - this.cgh; for (const [a, h, c] of [[-hw * .9, base, -hl * .95], [hw * .9, base, -hl * .95], [hw * .9, base, hl * .95], [-hw * .9, base, hl * .95], [-hw * .62, top, -hl * .12], [hw * .62, top, -hl * .12], [hw * .62, top, hl * .35], [-hw * .62, top, hl * .35]]) { const z0 = c + co, px = this.pos[0] + R[0] * a + R[1] * h + R[2] * z0, py = this.pos[1] + R[3] * a + R[4] * h + R[5] * z0, pz = this.pos[2] + R[6] * a + R[7] * h + R[8] * z0; this.ground.at(px, pz, py + .6, g); const pen = g.h - py; if (pen > 0 && pen < 3) { this.pos[0] += g.nx * pen * .5; this.pos[1] += g.ny * pen * .5; this.pos[2] += g.nz * pen * .5; const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2], v = this.v, w = this.w, vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx, vn = vx * g.nx + vy * g.ny + vz * g.nz; if (vn < 0) { const jn = -1.12 * vn * this.effMass(rx, ry, rz, g.nx, g.ny, g.nz); this.impulse(g.nx * jn, g.ny * jn, g.nz * jn, rx, ry, rz); const tx = vx - g.nx * vn, ty = vy - g.ny * vn, tz = vz - g.nz * vn, tl = Math.hypot(tx, ty, tz); if (tl > .1) { const jt = Math.min(.45 * jn, tl * this.m * .12); this.impulse(-tx / tl * jt, -ty / tl * jt, -tz / tl * jt, rx, ry, rz); } if (-vn > 1.5) this.hits.push({ f: -vn * .6, x: px, y: py, z: pz, nx: 0, nz: 0, gnd: 1 }); } } }
    let m = 0; for (const h of this.hits) if (h.f > m) m = h.f; return m;
  }
  // 与其它车辆（位姿、速度、质量已知）；返回撞击强度，self 仅解算本车
  hitCar(o, share = 1) { // o:{x,y,z,fx,fz,hw,hl,vx,vz,m}
    const s = this.s, R = this.R, hw = s.W / 2, hl = s.L / 2, dx = this.pos[0] - o.x, dz = this.pos[2] - o.z; if (Math.abs(this.pos[1] - o.y) > 1.6 || dx * dx + dz * dz > (Math.hypot(hw, hl) + Math.hypot(o.hw, o.hl)) ** 2) return 0; const fl = Math.hypot(R[2], R[8]) || 1, fx = -R[2] / fl, fz = -R[8] / fl; const ax = [[fx, fz], [-fz, fx], [o.fx, o.fz], [-o.fz, o.fx]]; let best = 1e9, nx = 0, nz = 0;
    for (const [ux, uz] of ax) { const d = dx * ux + dz * uz, ra = hl * Math.abs(fx * ux + fz * uz) + hw * Math.abs(-fz * ux + fx * uz), rb = o.hl * Math.abs(o.fx * ux + o.fz * uz) + o.hw * Math.abs(-o.fz * ux + o.fx * uz), ov = ra + rb - Math.abs(d); if (ov <= 0) return 0; if (ov < best) { best = ov; const g = d < 0 ? -1 : 1; nx = ux * g; nz = uz * g; } }
    this.pos[0] += nx * best * .55 * share; this.pos[2] += nz * best * .55 * share; const px = o.x + dx * .5, pz = o.z + dz * .5, rx = px - this.pos[0], rz = pz - this.pos[2]; const vx = this.v[0] + this.w[1] * rz - o.vx, vz = this.v[2] - this.w[1] * rx - o.vz, vn = vx * nx + vz * nz; if (vn >= 0) return 0; const me = this.effMass(rx, 0, rz, nx, 0, nz), mm = 1 / (1 / me + 1 / o.m), j = -1.25 * vn * mm; this.impulse(nx * j, 0, nz * j, rx, 0, rz); return -vn;
  }
}
