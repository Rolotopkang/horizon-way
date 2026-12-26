// 六自由度车辆动力学：射线悬挂、复合滑移轮胎、发动机/变速箱/差速器、气动、碰撞。纯 JS，Node 可测
import { tyreR } from './specs.js';
import { clamp, lerp, sat, noise } from '../core/noise.js';
import { SURF_PROP } from '../world/ground.js';
import { Crush, B0, B1, work, at } from './crush.js';

const G0 = 9.81, RHO = 1.2;
const mf = (r) => Math.sin(1.38 * Math.atan(2.24 * r)); // r=1 为峰值，滑动后保留约 83%
// 前进方向 -z，右 +x
export class CarSim {
  constructor(spec, ground, up = {}) { this.ground = ground; /* dm：0 无损伤 1 仅外观 2 外观+性能；dk 性能损失倍率；hard 允许掉轮爆胎 */ this.dm = 2; this.dk = 1; this.hard = true; this.dev = []; this.near = []; this.setSpec(spec, up); this.pos = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.w = [0, 0, 0]; this.in = { thr: 0, brk: 0, steer: 0, hand: 0, nitro: 0, up: 0, down: 0 }; this.assist = { abs: 1, tcs: 1, stab: .55, auto: 1 }; this.R = new Float64Array(9); this.reset(0, 1, 0, 0); this.hits = []; }
  setSpec(s, up = {}) {
    this.s = s; const e = up.engine || 0, w = up.weight || 0, t = up.tyre || 0, b = up.brake || 0, su = up.susp || 0; const m = this.m = (s.mass + 75) * (1 - .035 * w); this.pk = 1 + .09 * e; this.mu = s.mu * (1 + .035 * t); this.brakeK = 1 + .1 * b; this.rb = s.drive === 'RWD' ? 1.06 : 1;
    this.rf = tyreR(s.tyreF || s.tyre); this.rr = tyreR(s.tyre); this.cgh = s.shape.box ? .72 : s.shape.mid ? .45 : .30 + s.H * .16; const a = s.wb * (1 - s.wd), bb = s.wb * s.wd; const tr = s.W / 2 - (s.tyre[0] / 2000) - .035, tf = s.W / 2 - ((s.tyreF || s.tyre)[0] / 2000) - .035;
    const fr = (s.shape.box ? 1.55 : s.cl > .5 ? 2.35 : 1.95) * (1 + .07 * su), trv = s.travel || .1; this.a = a; this.b = bb;
    this.I = [m * (s.H * s.H * .55 + s.L * s.L) / 12.5, m * (s.L * s.L + s.W * s.W) / 12.8, m * (s.W * s.W + s.H * s.H * .8) / 11.5]; // 俯仰 横摆 侧倾
    this.wh = [[-tf, -a, 1], [tf, -a, 1], [-tr, bb, 0], [tr, bb, 0]].map(([x, z, f], i) => { const load = m * G0 * (f ? s.wd : 1 - s.wd) / 2, k = Math.pow(2 * Math.PI * fr, 2) * load / G0, r = f ? this.rf : this.rr; return { x, z, f, r, k, c: 2 * .42 * Math.sqrt(k * load / G0), load, trv, sag: load / k, w: 0, rot: 0, comp: 0, pc: 0, N: 0, sr: 0, sa: 0, slip: 0, steer: 0, surf: 0, on: false, I: .55 * (f ? 21 : 25) * r * r + .35, hy: 0, cx: 0, cy: 0, cz: 0, fx: 0, fy: 0 }; });
    for (const h of this.wh) h.top = -(this.cgh - h.r) - h.sag; // 自由伸长时轮心位置；静载下沉 sag 后轮心恰为 r
    this.arb = [m * (s.shape.box ? 7 : 16), m * (s.shape.box ? 6 : 12)]; this.gear = 1; this.rpm = 900; this.shiftT = 0; this.clutch = 1; this.nitro = 1; this.ev = !s.cyl; this.idle = this.ev ? 0 : 850; this.launch = this.ev ? 0 : s.turbo ? 3200 : 3800;
    this.df = s.drive === 'FWD' ? 1 : s.drive === 'AWD' ? (s.wd > .52 ? .42 : .33) : 0; this.lock = Math.min(.62, 5.4 / s.wb * .3 + .02);
    this.co = (this.b - this.a) / 2 - (s.shape.fo + s.wb / 2 - s.L / 2); /* 车体中心相对质心的 z */ if (this.crush?.s !== s) this.crush = new Crush(s); this.mech();
  }
  torque(rpm) { // 发动机外特性
    const s = this.s, pw = s.hp * 735.5 * this.pk, t = s.tq * this.pk; if (rpm > s.rl) return 0; if (this.ev) return Math.min(t, pw / Math.max(1, rpm * .10472));
    const x = rpm / s.rl, pp = s.turbo ? .88 : .95, low = s.turbo ? (x < .28 ? .52 + 1.7 * x : 1) : .70 + .30 * Math.sin(Math.min(1, x / .66) * 1.5708); const lim = pw / (rpm * .10472 + 1); return Math.max(0, Math.min(t * low, lim * (x > pp ? 1 - (x - pp) * 1.1 : 1)));
  }
  reset(x, y, z, yaw, h) { this.pos = [x, y, z]; this.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; this.v = [0, 0, 0]; this.w = [0, 0, 0]; for (const w of this.wh) { w.w = 0; w.comp = w.pc = w.sag; w.steer = 0; } this.gear = 1; this.rpm = this.idle; this.st = 0; this.mat(); this.air = 0; }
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
    if (this.crush.part[2] === 1 && vf > 31) this.gust(dt, vf); // 松脱的引擎盖在 110 km/h 以上会被风撕掉
    // ---- 转向：速度相关转角 + 轻度反打辅助 ----
    const grip = this.mu * 9.81 * 1.05, need = Math.atan(s.wb * grip / Math.max(30, vf * vf)) + .085, max = Math.min(this.lock, need); let tgt = inp.steer * max; const beta = av > 4 ? Math.atan2(vs, av) : 0; if (vf > 5) tgt = clamp(tgt + Math.sign(beta) * Math.max(0, Math.abs(beta) - .1) * 1.05 * this.assist.stab, -this.lock, this.lock); const rate = (inp.fast ? 7 : 3.4) * dt; this.st += clamp(tgt - this.st, -rate, rate); const st = this.st;
    // 阿克曼
    if (Math.abs(st) > 1e-4) { const rad = s.wb / Math.tan(st), t = W[1].x; W[0].steer = Math.atan(s.wb / (rad + t)); W[1].steer = Math.atan(s.wb / (rad - t)); } else W[0].steer = W[1].steer = 0; for (const h of W) if (h.f) h.steer += this.pull + h.toe; else h.steer = h.toe;
    // ---- 传动 ----
    const drv = this.df, wF = (W[0].w + W[1].w) / 2, wR = (W[2].w + W[3].w) / 2, wd = drv * wF + (1 - drv) * wR; const rev = this.gear < 0, gr = rev ? -3.4 : s.gears[Math.max(0, this.gear - 1)], ratio = gr * s.fd; let thr = inp.thr, brk = inp.brk; if (rev && !this.wantRev) { brk = Math.max(brk, thr); thr = 0; } /* 仍挂倒挡但已不想倒车：油门当刹车用，刹停后再换前进挡，绝不能推着车继续后退 */ const er = Math.abs(wd * ratio) * 9.5493; if (this.shiftT > 0) { this.shiftT -= dt; }
    this.auto(dt, er, vf); const free = this.idle + thr * (this.launch - this.idle); let slipClutch = er < free && !this.ev; const rt = this.shiftT > 0 ? er * .92 + 300 : slipClutch ? Math.max(free, er) : er; this.rpm += (rt - this.rpm) * (1 - Math.exp(-dt * 26)); let tq = 0;
    const nit = inp.nitro && this.nitro > 0 && thr > .1 && this.gear > 0; this.nitroOn = !!nit; if (nit) this.nitro = Math.max(0, this.nitro - dt / 5.5); else this.nitro = Math.min(1, this.nitro + dt / 45);
    if (this.shiftT <= 0) { if (thr > .01) tq = this.torque(Math.max(this.rpm, this.ev ? 0 : 1200)) * thr * .9 * (nit ? 1.38 : 1) * this.pd; if (er > s.rl) tq = -s.tq * .3; else if (thr < .05 && !slipClutch) tq = -(this.ev ? .16 : .11) * s.tq * Math.min(1, er / 2500); }
    let axT = tq * ratio; if (rev && vf < -13) axT = Math.max(axT, 0); this.load = thr; const tF = axT * drv, tR = axT * (1 - drv);
    // ---- 悬挂与接地 ----
    const g = this._g || (this._g = {}); let on = 0; const rg = this.rough || 0;
    for (const h of W) {
      const lx = h.x, ly = h.top, lz = h.z; const ax = this.pos[0] + R[0] * lx + R[1] * ly + R[2] * lz, ay = this.pos[1] + R[3] * lx + R[4] * ly + R[5] * lz, az = this.pos[2] + R[6] * lx + R[7] * ly + R[8] * lz; const ux = R[1], uy = R[4], uz = R[7];
      gd.at(ax - ux * h.sag, az - uz * h.sag, ay, g); const bmp = SURF_PROP[g.surf].bump; const hh = g.h + (bmp > .004 ? bmp * noise(ax * 1.9, az * 1.9) * 1.6 : 0); h.surf = g.surf; h.gx = g.nx; h.gy = g.ny; h.gz = g.nz; h.road = g.road;
      const dot = ux * g.nx + uy * g.ny + uz * g.nz; const dist = dot > .2 ? ((ay - hh) * g.ny) / dot : 9; let c = h.r - h.rl - dist; /* 压缩量：顶点到地面不足 r 时为正 */ c = Math.min(c, h.trv + h.sag + .06); h.pc = h.comp; h.comp = Math.max(c, -h.trv * .4); h.on = c > 0 && dot > .2; if (h.on) on++;
      h.hy = ly - Math.max(0, 0) + h.comp; // 轮心车身系高度
      const vc = (h.comp - h.pc) / dt; let N = h.on ? h.k * c + clamp(vc, -3, 3) * h.c * (vc > 0 ? .85 : 1.15) : 0; if (c > h.trv + h.sag * .9) N += (c - h.trv - h.sag * .9) * h.k * 9; h.N = Math.max(0, N);
    }
    for (const [i, j, k] of [[0, 1, 0], [2, 3, 1]]) { const d = (W[i].comp - W[j].comp) * this.arb[k]; if (W[i].on) W[i].N = Math.max(0, W[i].N + d); if (W[j].on) W[j].N = Math.max(0, W[j].N - d); }
    // ---- 轮胎 ----
    const ws = this._ws || (this._ws = [0, 0, 0, 0]); for (let i = 0; i < 4; i++) ws[i] = W[i].w; let maxSlip = 0; const bt = this.m * 9.81 * 1.28 * this.mu * this.brakeK * brk; this.tcsOn = this.absOn = false;
    for (let i = 0; i < 4; i++) {
      const h = W[i], cx = this.pos[0] + R[0] * h.x + R[1] * (h.hy - h.r) + R[2] * h.z, cy = this.pos[1] + R[3] * h.x + R[4] * (h.hy - h.r) + R[5] * h.z, cz = this.pos[2] + R[6] * h.x + R[7] * (h.hy - h.r) + R[8] * h.z; h.cx = cx; h.cy = cy; h.cz = cz; const rx = cx - this.pos[0], ry = cy - this.pos[1], rz = cz - this.pos[2];
      let Td = h.off ? 0 : (h.f ? tF : tR) / 2; const mw = ws[i ^ 1]; if ((h.f ? drv : 1 - drv) > 0) Td -= clamp((ws[i] - mw) * (h.f ? 90 : 170), -900, 900); if (drv > 0 && drv < 1) Td -= clamp(((h.f ? wF : wR) - wd) * 60, -700, 700);
      const cs = Math.cos(h.steer), sn = Math.sin(h.steer); // 轮前向（车身系）= (sn,0,-cs)
      let fx = R[0] * sn - R[2] * cs, fy = R[3] * sn - R[5] * cs, fz = R[6] * sn - R[8] * cs; const nx = h.gx, ny = h.gy, nz = h.gz; let d = fx * nx + fy * ny + fz * nz; fx -= nx * d; fy -= ny * d; fz -= nz * d; d = Math.hypot(fx, fy, fz) || 1; fx /= d; fy /= d; fz /= d; const sx = fy * nz - fz * ny, sy = fz * nx - fx * nz, sz = fx * ny - fy * nx; // 右
      const px = v[0] + w[1] * rz - w[2] * ry, py = v[1] + w[2] * rx - w[0] * rz, pz = v[2] + w[0] * ry - w[1] * rx; const vl = px * fx + py * fy + pz * fz, vt = px * sx + py * sy + pz * sz; let mu = this.mu * h.mg * gd.grip(h.surf, 0) * (h.f ? 1 : this.rb); if (h.surf > 0 && h.surf < 6 && s.off) mu *= s.off; mu *= clamp(1.06 - .06 * h.N / h.load, .82, 1.08);
      const den = Math.max(Math.abs(vl), 2.6), Fm = mu * h.N; const srP = h.surf === 0 || h.surf === 6 ? .105 : .2, saP = (h.surf === 0 || h.surf === 6 ? .135 : .24) * (h.f ? 1 : .92);
      if (!inp.hand || h.f) { const sr0 = (h.w * h.r - vl) / den; const strict = this.assist.tcs > 1, lim = strict ? srP * Math.max(.3, 1 - .75 * Math.abs(Math.atan2(vt, den) / saP)) : srP * 1.25 * (inp.hand ? 9 : 1); if (this.assist.tcs && (Td > 0 || vl < 0) && Math.abs(sr0) > lim) { Td *= clamp(1 - (Math.abs(sr0) - lim) * (strict ? 11 : 3.2), strict ? 0 : .15, 1); this.tcsOn = av > 2; } }
      // 横向 + 纵向复合滑移，轮速半隐式积分
      const al = Math.atan2(vt, den) / saP; let sr = (h.w * h.r - vl) / den, sn2 = sr / srP, rho = Math.hypot(sn2, al) + 1e-6, Fr = Fm * mf(rho) / rho; const Kx = Fr / srP / den; // Fx = Kx*(w r - vl)
      let Tb = bt * (h.f ? .66 : .34) / 2 * h.r; if (this.assist.abs && brk > .05 && av > 3 && sr < -srP * 1.05) { Tb *= clamp(1 + (sr + srP * 1.05) * 9, .12, 1); this.absOn = true; } if (inp.hand && !h.f) Tb = Math.max(Tb, 3600 + this.m); Tb += (SURF_PROP[h.surf].roll + h.dr) * h.N * h.r;
      const Ie = h.I + dt * h.r * h.r * Kx; let nw = (h.I * h.w + dt * (Td + h.r * Kx * vl)) / Ie; const db = dt * Tb / Ie; nw = Math.abs(nw) <= db ? 0 : nw - Math.sign(nw) * db; h.w = nw; h.rot += nw * dt;
      sr = (nw * h.r - vl) / den; sn2 = sr / srP; rho = Math.hypot(sn2, al) + 1e-6; Fr = Fm * mf(rho) / rho; let Fx = Fr * sn2, Fy = -Fr * al; if (sp < .35 && thr < .02) { Fx = clamp(-vl * this.m * 18, -Fm, Fm) * .25 * (brk || inp.hand || 1); Fy = clamp(-vt * this.m * 18, -Fm, Fm) * .25; }
      h.sr = sr; h.sa = al * saP; h.slip = h.on ? Math.max(0, rho - 1.05) * Math.min(1, (Math.abs(vt) + Math.abs(nw * h.r - vl)) / 5) : 0; h.fx = Fx; h.fy = Fy; if (h.slip > maxSlip) maxSlip = h.slip;
      if (h.on) { this.addForce(fx * Fx + sx * Fy + nx * h.N, fy * Fx + sy * Fy + ny * h.N, fz * Fx + sz * Fy + nz * h.N, rx, ry * .82, rz); }
    }
    this.on = on; this.slip = maxSlip; this.air = on === 0 ? this.air + dt : 0;
    // ---- 气动 ----
    const q = .5 * RHO * sp; const dr = q * s.cd * s.area; this.F[0] -= dr * v[0]; this.F[1] -= dr * v[1]; this.F[2] -= dr * v[2]; const dfc = .5 * RHO * vf * vf * s.cl * s.area * this.aeroK; if (on > 1) this.addForce(-R[1] * dfc, -R[4] * dfc, -R[7] * dfc, -R[2] * -.05, -R[5] * -.05, -R[8] * -.05);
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
  // ---- 损伤 → 性能 ----
  // k：性能损失系数（AI 与「仅外观」会调小）。每次外形变化后重算，写回各车轮
  mech() {
    const c = this.crush, k = this.dm > 1 ? this.dk : 0; this.pd = 1 - .62 * c.eng * k; this.aeroK = 1 - k * Math.min(.8, (c.part[0] === 2 ? .3 : 0) + (c.part[2] === 2 ? .25 : 0) + (c.part[8] === 2 ? .45 : 0)); this.pull = k * (c.wd[1] - c.wd[0]) * .055;
    for (let i = 0; i < 4; i++) { const h = this.wh[i], d = c.wd[i] * k, off = c.off[i] && this.dm > 1, flat = c.flat[i] && this.dm > 1; h.mg = off ? .42 : (flat ? .58 : 1) * (1 - .28 * d); h.dr = off ? .12 : (flat ? .055 : 0) + .05 * d * d; h.rl = off ? h.r - .2 : flat ? .032 : 0; h.toe = k * d * (i % 2 ? -1 : 1) * (h.f ? .07 : .045); h.off = off; }
  }
  // 从变形推导零件、玻璃、机械状态，事件交给上层播放
  damaged() { for (const e of this.crush.derive(this.hard && this.dm > 1)) this.dev.push(e); this.mech(); this.dmgV = (this.dmgV || 0) + 1; }
  gust(dt, v) { if ((this.hoodT = (this.hoodT || 0) + dt * (v / 31) ** 2) < 3) return; this.hoodT = 0; this.crush.part[2] = 2; this.crush.ver++; this.dev.push({ k: 'part', i: 2, from: 1, to: 2 }); this.mech(); this.dmgV = (this.dmgV || 0) + 1; }
  repair() { this.hoodT = 0; this.crush.clear(); this.dev.length = 0; this.mech(); this.dmgV = (this.dmgV || 0) + 1; }

  // ---- 碰撞求解 ----
  // 一次接触。n 指向本车；pen 最深穿透；segs 为各段车身需要压入的深度；o 描述对方：
  //   m 质量（缺省为固定物）  vx/vz 速度  F 屈服力（缺省为刚体）  give(d) 对方退让 d 米，返回 true 表示断裂
  // 低于 B0 的撞击只有弹性回弹；高于它时车身或对方先屈服，能量按压溃功扣除，结果与步长无关
  touch(px, py, pz, nx, ny, nz, pen, segs, o) {
    const P = this.pos, v = this.v, w = this.w, cr = this.crush, rx = px - P[0], ry = (py - P[1]) * (o.ky ?? .35), rz = pz - P[2]; const vx = v[0] + w[1] * rz - w[2] * ry - (o.vx || 0), vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx - (o.vz || 0), vn = vx * nx + vy * ny + vz * nz, vc = -vn, R = this._t ||= {}; R.f = R.J = R.dc = R.gave = 0; R.broke = R.rigid = false;
    let out = pen, J = 0; let M = this.effMass(rx, ry, rz, nx, ny, nz); if (o.m) M = M * o.m / (M + o.m); const e = o.e ?? .18;
    if (vc > 0) {
      if (segs?.length && this.dm && vc > B0) {
        const E = .5 * M * (vc * vc - B0 * B0); let a = 0, b = 0, Fc = 0, room = 0; for (const s of segs) { const m = this.m * cr.K[s.k] * cr.wid[s.k] * (s.w ?? 1), c = cr[s.k][s.i]; s.m = m; a += m * B1 * (B0 + B1 * c) * s.d; b += m * B1 * B1 * s.d * s.d / 2; Fc += m * B1 * (B0 + B1 * c); if (cr.room(s.k, s.i) > .004) room = 1; }
        const Fo = o.F ?? Infinity;
        if (Fo < Infinity && (Fo <= Fc || !room)) { // 对方更软：对方先变形
          const g = Math.min(pen, E / Fo); R.gave = g; R.broke = !!o.give(g); const v2 = vc * vc - 2 * Fo * g / M; if (g >= pen - 1e-6 || R.broke) { J = M * (vc - Math.sqrt(Math.max(0, v2))); out = 0; } else { J = M * (vc + e * B0); out = pen - g; }
        } else if (room) { // 车身压溃
          let t = 1; if (a + b > E) t = b > 1e-6 ? (-a + Math.sqrt(a * a + 4 * b * E)) / (2 * b) : E / a; let W = 0, left = 0; for (const s of segs) { const c = cr[s.k][s.i], got = cr.add(s.k, s.i, s.d * t); W += work(s.m, c, got); if (got > R.dc) R.dc = got; left = Math.max(left, s.p * (1 - (s.d > 1e-6 ? got / s.d : 1))); }
          out = Math.min(pen, left); if (t < 1) J = M * (vc + e * B0); else if (left > pen * .35) { J = M * vc * 1.05; R.rigid = true; } else J = M * (vc - Math.sqrt(Math.max(0, vc * vc - 2 * W / M)));
        } else { J = M * vc * 1.05; R.rigid = true; }
        this.cd = 1;
      } else J = M * vc * (1 + e);
    }
    const so = o.soft ?? 1; P[0] += nx * out * so; P[1] += ny * out * so; P[2] += nz * out * so; if (vc <= 0) return R; this.impulse(nx * J, ny * J, nz * J, rx, ry, rz);
    const tx = vx - nx * vn, ty = vy - ny * vn, tz = vz - nz * vn, tl = Math.hypot(tx, ty, tz); if (tl > .05) { const jt = Math.min((o.mu ?? .35) * J, tl * this.m * (o.mt ?? .5)); this.impulse(-tx / tl * jt, -ty / tl * jt, -tz / tl * jt, rx, ry, rz); if (R.dc > 0 && segs[0].k === 'f' | segs[0].k === 'b') { const q = segs[0].k === 'f' ? 0 : 1, l = (tx * this.R[0] + tz * this.R[6]) / tl; cr.sh[q] = clamp(cr.sh[q] - l * R.dc * .22, -.2, .2); } }
    if (this.dm && segs && (vc > .5 || tl > 2)) for (const s of segs) if (s.p > pen * .4) { const k = 'w' + (s.k === 'tl' || s.k === 'tr' ? 't' : s.k); if (cr.scuff(k, s.u ?? .5, Math.min(.35, tl * this.cdt * .09 * Math.min(1, vc + .15) + (vc > B0 ? vc * .02 : 0))) > .004) this.cd = 1; }
    R.f = vc; R.J = J; if (tl > 2 && tl > (this.scrape || 0)) { this.scrape = tl; const q = this.scp ||= [0, 0, 0]; q[0] = px; q[1] = py; q[2] = pz; } if (vc > .6) this.hits.push({ f: vc, x: px, y: py, z: pz, nx, nz, k: o.k || '', dc: R.dc, sl: tl, tx: tl > .1 ? tx / tl : 0, tz: tl > .1 ? tz / tl : 0, rigid: R.rigid, gave: R.gave, b: o.b }); return R;
  }
  // 平面接触：L 为穿透的外廓采样点 [{p:采样点, d:沿法线穿透}]，法线为水平单位向量
  face(L, nx, nz, o) {
    const R = this.R, bx = nx * R[0] + nz * R[6], bz = nx * R[2] + nz * R[8], S = []; let m = 0, sx = 0, sz = 0, sw = 0; for (const { p, d } of L) if (d > m) m = d; if (m <= 0) return null;
    for (const { p, d } of L) { if (d < m * .02) continue; const wx = this.pos[0] + R[0] * p.x + R[2] * (p.z + this.co), wz = this.pos[2] + R[6] * p.x + R[8] * (p.z + this.co); sx += wx * d; sz += wz * d; sw += d; const q = p.k === 'f' ? bz : p.k === 'b' ? -bz : p.k === 'l' ? bx : -bx; if (q < .3) continue; S.push({ k: p.k, i: p.i, u: p.u, p: d, d: p.end ? d * q : Math.min(d / q, d * 1.7) }); }
    return this.touch(sx / sw, this.pos[1] - .05, sz / sw, nx, 0, nz, m, S, o);
  }
  // 柱状接触（树、灯杆、墙角）：局部坐标圆心 (lx,lz)、半径 r
  post(lx, lz, r, wx, wz, o) {
    const R = this.R, cr = this.crush, hw = cr.hw, hl = cr.hl, qx = clamp(lx, -hw, hw), qz = clamp(lz, -hl, hl); let ex = qx - lx, ez = qz - lz, d = Math.hypot(ex, ez), pen, k; if (d > r) return null; const u = (qx / hw + 1) / 2, v = (qz / hl + 1) / 2, A = { f: cr.front(u), b: cr.back(u), l: cr.left(v), r: cr.right(v) };
    if (d > 1e-4) { ex /= d; ez /= d; k = Math.abs(ez) >= Math.abs(ex) ? (ez > 0 ? 'f' : 'b') : ex > 0 ? 'l' : 'r'; pen = r - d - A[k]; } else { pen = 1e9; for (const [c, p, x, z] of [['f', lz + hl, 0, 1], ['b', hl - lz, 0, -1], ['l', lx + hw, 1, 0], ['r', hw - lx, -1, 0]]) { const q = p + r - A[c]; if (q < pen) { pen = q; k = c; ex = x; ez = z; } } }
    if (pen <= 0) return null; const n = cr[k].length - 1, t = (k === 'f' || k === 'b' ? u : v) * n, i = Math.min(n - 1, t | 0), f = t - i, q = (1 - f) * (1 - f) + f * f, W = (o.frac || .3) / cr.wid[k], S = []; for (const [j, g] of [[i, 1 - f], [i + 1, f]]) if (g > .02) S.push({ k, i: j, u: j / n, p: pen, d: (o.free ? Math.max(pen, .5) : pen) * g / q, w: W * g });
    const nx = R[0] * ex + R[2] * ez, nz = R[6] * ex + R[8] * ez, l = Math.hypot(nx, nz) || 1; return this.touch(wx, this.pos[1] - .05, wz, nx / l, 0, nz / l, pen, S, o);
  }
  // env：{ posts(x,z,r,out) 附近的柱状物，smash(p, sim, res) 被撞断 / 撞飞, rail(r,sd,i,t,sim) 护栏撕裂 }，均可缺省
  collide(dt, env) {
    const s = this.s, R = this.R, cr = this.crush, hw = s.W / 2, hl = s.L / 2, co = this.co; this.hits.length = 0; this.cdt = dt; this.scrape = 0; this.cd = 0; const cx = this.pos[0] + R[2] * co, cy = this.pos[1], cz = this.pos[2] + R[8] * co, rad = Math.hypot(hw, hl), L = this._L ||= [];
    const WX = (p) => this.pos[0] + R[0] * p.x + R[2] * (p.z + co), WZ = (p) => this.pos[2] + R[6] * p.x + R[8] * (p.z + co), loc = (x, z) => { const dx = x - this.pos[0], dz = z - this.pos[2]; return [R[0] * dx + R[6] * dz, R[2] * dx + R[8] * dz - co]; };
    // 建筑 OBB：二维 SAT 定法线，再用变形后的外廓求真实穿透
    const bx = this.ground.boxesNear(cx, cz); if (bx) for (const b of bx) {
      if (cy > b.y1 + .4 || cy + 1 < b.y0) continue; const dx = cx - b.x, dz = cz - b.z; if (dx * dx + dz * dz > (rad + b.r) ** 2) continue; const fx = -R[2], fz = -R[8], fl = Math.hypot(fx, fz) || 1, ax = [[b.ca, b.sa], [-b.sa, b.ca], [fx / fl, fz / fl], [-fz / fl, fx / fl]]; let best = 1e9, nx = 0, nz = 0, bi = 0, ok = true;
      for (let i = 0; i < 4; i++) { const [ux, uz] = ax[i], d = dx * ux + dz * uz, rb = b.hw * Math.abs(b.ca * ux + b.sa * uz) + b.hd * Math.abs(-b.sa * ux + b.ca * uz), rc = hl * Math.abs(ax[2][0] * ux + ax[2][1] * uz) + hw * Math.abs(ax[3][0] * ux + ax[3][1] * uz), o = rb + rc - Math.abs(d); if (o <= 0) { ok = false; break; } if (o < best - (i > 1 ? .02 : 0)) { best = o; bi = i; const sg = d < 0 ? -1 : 1; nx = ux * sg; nz = uz * sg; } } if (!ok) continue;
      const O = this._ob ||= { k: 'wall', e: .2, mu: .32 }; O.b = b; L.length = 0; if (bi < 2) for (const p of cr.pts()) { const qx = WX(p) - b.x, qz = WZ(p) - b.z, u = qx * b.ca + qz * b.sa, w = -qx * b.sa + qz * b.ca; if (Math.abs(u) > b.hw || Math.abs(w) > b.hd) continue; const d = bi ? b.hd - w * Math.sign(nx * -b.sa + nz * b.ca) : b.hw - u * Math.sign(nx * b.ca + nz * b.sa); if (d > 0) L.push({ p, d }); }
      if (L.length) this.face(L, nx, nz, O); else { let bd = 0, bl = null; for (const [e, f] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const x = b.x + b.ca * b.hw * e - b.sa * b.hd * f, z = b.z + b.sa * b.hw * e + b.ca * b.hd * f, [lx, lz] = loc(x, z), d = Math.min(hw - Math.abs(lx), hl - Math.abs(lz)); if (d > bd) { bd = d; bl = [lx, lz, x, z]; } } if (bl) { O.frac = .35; this.post(bl[0], bl[1], .02, bl[2], bl[3], O); } }
    }
    // 护栏：按变形后的梁位置求穿透，撕开的缺口可以穿过去
    const o = this.ground.road(cx, cz, cy + .5, this._rr ||= {}); if (o.road?.rail && Math.abs(o.lat) + rad > o.road.hw + .5 && cy - this.cgh - o.h < 1) this.railHit(o.road, o.i, env);
    // 树、灯杆、街道设施
    if (env?.posts && this.speed > .3) for (const p of env.posts(cx, cz, rad + 1.6, this.near)) {
      if (cy - this.cgh > p.y + p.h || cy + .6 < p.y || p.gone) continue; const [lx, lz] = loc(p.x, p.z); if (Math.abs(lx) > hw + p.r || Math.abs(lz) > hl + p.r) continue; const O = this._op ||= {}; O.k = p.k; O.e = .15; O.mu = .3; O.frac = Math.min(.5, .3 + p.r * .3); O.mt = .5;
      if (p.F) { O.m = undefined; O.F = p.F; O.free = 0; O.give = (d) => { p.def = (p.def || 0) + d; return p.def >= (p.D || .16); }; } else { O.m = p.m; O.F = undefined; O.free = 1; O.e = .05; O.mt = Math.min(.5, p.m / this.m); }
      const v0 = [this.v[0], this.v[2]], q = this.post(lx, lz, p.r, p.x, p.z, O); if (!q || !q.f) continue;
      // 压到极限仍有很高速度时，中等粗细的树也会折断
      if (p.F ? q.broke || (q.rigid && p.F < 1.3e6 && q.f > 9) : q.f > .4) { if (p.F && p.m) { const k = p.m / (p.m + this.m), vn = Math.max(0, q.f - q.J / this.m) * k; this.v[0] -= v0[0] / (Math.hypot(...v0) || 1) * vn; this.v[2] -= v0[1] / (Math.hypot(...v0) || 1) * vn; } env.smash?.(p, this, { vx: v0[0], vz: v0[1], f: q.f }); }
    }
    // 车身触地（翻滚压顶、坡顶刮底、栽头）
    const g = this._g2 ||= {}, base = -this.cgh + .22, top = s.H - this.cgh; for (let n = 0; n < 8; n++) {
      const up = n > 3, sd = n % 2 ? 1 : -1, fr = (n & 2) === 0, a = sd * hw * (up ? .62 : .9), h = up ? top - at(sd < 0 ? cr.tl : cr.tr, fr ? .25 : .85) : base, c = up ? (fr ? -hl * .12 : hl * .35) : fr ? -hl * .95 + at(cr.f, sd < 0 ? .08 : .92) : hl * .95 - at(cr.b, sd < 0 ? .08 : .92), z0 = c + co, px = this.pos[0] + R[0] * a + R[1] * h + R[2] * z0, py = this.pos[1] + R[3] * a + R[4] * h + R[5] * z0, pz = this.pos[2] + R[6] * a + R[7] * h + R[8] * z0; this.ground.at(px, pz, py + .6, g); const pen = g.h - py; if (pen <= 0 || pen > 3) continue; const { nx, ny, nz } = g, O = this._og ||= { k: 'gnd', gnd: 1, e: .12, mu: .45, mt: .12, ky: 1, soft: .5 }; let S = null;
      if (up) { const k = sd < 0 ? 'tl' : 'tr'; S = fr ? [{ k, i: 0, p: pen, d: pen, w: .5 }, { k, i: 1, p: pen, d: pen, w: .5 }] : [{ k, i: 1, p: pen, d: pen, w: .5 }, { k, i: 2, p: pen, d: pen, w: .5 }]; } else { const bz = (nx * R[2] + ny * R[5] + nz * R[8]) * (fr ? 1 : -1); if (bz > .45) { const k = fr ? 'f' : 'b', i = sd < 0 ? 0 : 6; S = [{ k, i, u: i / 6, p: pen, d: pen * bz, w: 1.5 }, { k, i: i ? 5 : 1, u: i ? .83 : .17, p: pen, d: pen * bz, w: 1.5 }]; } }
      this.touch(px, py, pz, nx, ny, nz, pen, S, O);
    }
    if (this.cd) { for (const k of ['f', 'b', 'l', 'r', 'tl', 'tr']) cr.relax(k); this.damaged(); }
    let m = 0; for (const h of this.hits) if ((h.k === 'gnd' ? h.f * .6 : h.f) > m) m = h.f; return m;
  }
  railHit(r, i0, env) {
    const R = this.R, L = this._L, p = r.p, lim = r.hw + .5, n = r.n, RL = this.ground.rails; L.length = 0; let bd = 0, B = null;
    const proj = (x, z) => { let bi = 0, bt = 0, b2 = 1e9, bl = 0; for (let q = i0 - 2; q <= i0 + 2; q++) { let j = q; if (r.closed) j = (q % n + n) % n; else if (q < 0 || q >= n - 1) continue; const a = j * 3, b = ((j + 1) % n) * 3, ex = p[b] - p[a], ez = p[b + 2] - p[a + 2], wx = x - p[a], wz = z - p[a + 2], l2 = ex * ex + ez * ez, t = clamp((wx * ex + wz * ez) / l2, 0, 1), dx = wx - ex * t, dz = wz - ez * t, d2 = dx * dx + dz * dz; if (d2 < b2) { b2 = d2; bi = j; bt = t; bl = (wx * -ez + wz * ex) / Math.sqrt(l2); } } return [bi, bt, bl]; };
    const [ci, ct, cl] = proj(this.pos[0], this.pos[2]), al = Math.abs(cl); if (al > lim + this.crush.hl + .3) return;
    const sg = cl < 0 ? -1 : 1, sd = cl < 0 ? 1 : 2, io = al > lim + (RL && RL.at(r, sd, ci, ct) || 0) ? -1 : 1; /* io=-1：车在护栏外侧，朝路内撞 */ for (const q of this.crush.pts()) { const x = this.pos[0] + R[0] * q.x + R[2] * (q.z + this.co), z = this.pos[2] + R[6] * q.x + R[8] * (q.z + this.co), [i, t, lat] = proj(x, z); const e = (lat * sg - lim) * io; if (e <= (io > 0 ? 0 : -1.5) || e > 3 || !(r.rail[i] & sd) || !(r.rail[(i + 1) % n] & sd)) continue; const def = RL ? RL.at(r, sd, i, t) : 0; if (def === null) continue; const d = e - def * io; if (d <= 0) continue; L.push({ p: q, d }); if (d > bd) { bd = d; B = [i, t, def]; } }
    if (!B) return; const [i, t, def] = B, a = i * 3, b = ((i + 1) % n) * 3, tx = p[b] - p[a], tz = p[b + 2] - p[a + 2], tl = Math.hypot(tx, tz) || 1, O = this._or ||= { k: 'rail', e: .14, mu: .2 }; let torn = false; const stiff = r.bridge[i] && def * io > .3; O.F = RL && !stiff ? RL.force(r, i, def) : undefined; O.give = (g) => (torn = RL.push(r, sd, i, t, def + g * io)); const q = this.face(L, tz / tl * sg * io, -tx / tl * sg * io, O); if (torn && env?.rail) env.rail(r, sd, i, t, this, q);
  }
  // 与其它车辆（位姿、速度、质量已知）。换到共同质心系后，每辆车都等价于撞上一堵刚性墙，
  // 因此两端各自计算自己的变形也能互相吻合。o:{x,y,z,fx,fz,hw,hl,vx,vz,m,co,cr}
  hitCar(o, share = 1) { const g = this.meet(o); return g ? this.crash(o, g, share) : 0; }
  // 本机同时模拟的两辆车：先用同一时刻的外形求出两侧接触，再各自结算，保证对称
  static pair(A, a, B, b) { const g = A.meet(b), h = B.meet(a); if (!g || !h) return 0; const f = A.crash(b, g, .5); B.crash(a, h, .5); return f; }
  meet(o) {
    const R = this.R, cr = this.crush, hw = cr.hw, hl = cr.hl, mx = this.pos[0] + R[2] * this.co, mz = this.pos[2] + R[8] * this.co, ox = o.x - o.fx * (o.co || 0), oz = o.z - o.fz * (o.co || 0), dx = mx - ox, dz = mz - oz; if (Math.abs(this.pos[1] - o.y) > 1.6 || dx * dx + dz * dz > (Math.hypot(hw, hl) + Math.hypot(o.hw, o.hl)) ** 2) return null; const fl = Math.hypot(R[2], R[8]) || 1, fx = -R[2] / fl, fz = -R[8] / fl; const ax = [[fx, fz], [-fz, fx], [o.fx, o.fz], [-o.fz, o.fx]]; let best = 1e9, nx = 0, nz = 0;
    for (const [ux, uz] of ax) { const d = dx * ux + dz * uz, ra = hl * Math.abs(fx * ux + fz * uz) + hw * Math.abs(-fz * ux + fx * uz), rb = o.hl * Math.abs(o.fx * ux + o.fz * uz) + o.hw * Math.abs(-o.fz * ux + o.fx * uz), ov = ra + rb - Math.abs(d); if (ov <= 0) return null; if (ov < best) { best = ov; const g = d < 0 ? -1 : 1; nx = ux * g; nz = uz * g; } }
    const side = (x, z) => (Math.abs(z) >= Math.abs(x) ? (z > 0 ? 'f' : 'b') : x > 0 ? 'l' : 'r'), bx = nx * -fz + nz * fx, bz = -(nx * fx + nz * fz), km = side(bx, bz), ux = -(nx * -o.fz + nz * o.fx), uz = nx * o.fx + nz * o.fz, ko = side(ux, uz), am = Math.max(Math.abs(bx), Math.abs(bz)), ao = Math.max(Math.abs(ux), Math.abs(uz)), L = []; let m = 0, sx = 0, sz = 0, sw = 0, u0 = 9, u1 = -9; const put = (x, z, d) => { if (d <= 0) return; const lx = (x - mx) * -fz + (z - mz) * fx, lz = -((x - mx) * fx + (z - mz) * fz), u = km === 'f' || km === 'b' ? (lx / hw + 1) / 2 : (lz / hl + 1) / 2; u0 = Math.min(u0, u); u1 = Math.max(u1, u); sx += x * d; sz += z * d; sw += d; if (d > m) m = d; };
    for (const p of cr.pts()) { const x = mx + p.x * -fz - p.z * fx, z = mz + p.x * fx - p.z * fz, lx = (x - ox) * -o.fz + (z - oz) * o.fx, lz = -((x - ox) * o.fx + (z - oz) * o.fz); if (Math.abs(lx) < o.hw && Math.abs(lz) < o.hl) put(x, z, (o.cr ? o.cr.depth(ko, lx, lz) : ko === 'f' ? lz + o.hl : ko === 'b' ? o.hl - lz : ko === 'l' ? lx + o.hw : o.hw - lx) * ao); }
    for (const p of o.cr ? o.cr.pts() : corners(o)) { const x = ox + p.x * -o.fz - p.z * o.fx, z = oz + p.x * o.fx - p.z * o.fz, lx = (x - mx) * -fz + (z - mz) * fx, lz = -((x - mx) * fx + (z - mz) * fz); if (Math.abs(lx) < hw && Math.abs(lz) < hl) put(x, z, cr.depth(km, lx, lz) * am); }
    if (!sw) return null; return { m: Math.min(m, best), px: sx / sw, pz: sz / sw, nx, nz, km, am, u0, u1 };
  }
  crash(o, g, share) {
    const cr = this.crush, { m, px, pz, nx, nz, km, am, u0, u1 } = g, rx = px - this.pos[0], rz = pz - this.pos[2], Me = this.effMass(rx, 0, rz, nx, 0, nz), k = o.m / (Me + o.m), vx = this.v[0] + this.w[1] * rz, vz = this.v[2] - this.w[1] * rx, rel = (vx - o.vx) * nx + (vz - o.vz) * nz; // 质心系中本车一侧的速度分量占 k
    const pen = m * k, A = cr[km], n = A.length - 1, S = []; for (let i = 0; i <= n; i++) { const u = i / n, d = u < u0 ? u0 - u : u > u1 ? u - u1 : 0; if (d < .55 / n) S.push({ k: km, i, u, p: pen, d: pen / am }); } const C = this._oc ||= { k: 'car', e: .22, mu: .3, ky: 0 }; C.soft = share < 1 ? 1 : .55; const wv = rel * (1 - k); C.vx = vx * 0 + o.vx + nx * wv; C.vz = o.vz + nz * wv; // 接触面速度：法向取质心速度，切向取对方车身
    const n0 = this.hits.length; this.cd = 0; const f = this.touch(px, this.pos[1] - .05, pz, nx, 0, nz, pen, S, C); if (this.hits.length > n0) this.hits[n0].rel = -rel; if (this.cd) { cr.relax(km); this.damaged(); } return f.f ? Math.max(0, -rel) : 0;
  }
}
function corners(o) { const a = []; for (const x of [-1, 0, 1]) for (const z of [-1, -.5, 0, .5, 1]) if (Math.abs(x) === 1 || Math.abs(z) === 1) a.push({ x: x * o.hw, z: z * o.hl }); return a; }
