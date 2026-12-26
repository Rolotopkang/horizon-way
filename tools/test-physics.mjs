// 物理验证：在平直路面上测 0-100、极速、制动距离、侧向极限，并与同级真车量级比较
import { CarSim } from '../public/js/car/physics.js'; import { CARS } from '../public/js/car/specs.js';
const flat = { at: (x, z, y, o) => Object.assign(o, { h: 0, nx: 0, ny: 1, nz: 0, surf: 0, road: null }), road: (x, z, y, o) => { o.road = null; return o; }, boxesNear: () => null, grip: () => 1 };
const DT = 1 / 240, run = (c, t, f) => { for (let i = 0; i < t / DT; i++) { if (f(i * DT) === false) return i * DT; c.step(DT); } return t; }; const REF = { gti: [6.2, 250], rs: [5.2, 230], gt: [4.6, 265], m: [3.5, 300], jdm: [4.2, 280], ev: [2.4, 330], r: [3.4, 296], v10: [2.9, 325], w16: [2.4, 420], suv: [6.3, 205] }; let bad = 0; const rows = [];
for (const s of CARS) {
  const c = new CarSim(s, flat); c.place(0, 0, 0); run(c, 1.5, () => {}); const rest = c.pos[1] - c.cgh, tilt = Math.asin(c.R[5]) * 57.3; c.in.thr = 1; let t100 = 0, t200 = 0; run(c, 90, (t) => { if (!t100 && c.vf > 27.78) t100 = t; if (!t200 && c.vf > 55.56) t200 = t; }); const vmax = c.vf * 3.6, drift = Math.abs(c.pos[0]);
  c.reset(0, c.cgh, 0, 0); run(c, .8, () => {}); c.v[2] = -27.78; for (const w of c.wh) w.w = 27.78 / w.r; c.gear = Math.min(3, s.gears.length); c.in.thr = 0; c.in.brk = 1; const z0 = c.pos[2]; run(c, 8, () => c.vf > .3); const d100 = Math.abs(c.pos[2] - z0); c.in.brk = 0;
  // 稳态侧向：80 km/h 逐渐打满方向
  c.reset(0, c.cgh, 0, 0); c.v[2] = -22.2; for (const w of c.wh) w.w = 22.2 / w.r; c.gear = Math.min(3, s.gears.length); let g = 0; run(c, 7, (t) => { c.in.steer = Math.min(1, t / 2.5); c.in.thr = c.vf < 22.2 ? .5 : .0; if (t > 3.5) g = Math.max(g, Math.abs(c.w[1] * c.vf) / 9.81); }); const beta = Math.abs(Math.atan2(c.vs, c.vf)) * 57.3; const roll = Math.asin(c.R[3]) * 57.3;
  const r = REF[s.id], ok = Math.abs(t100 - r[0]) / r[0] < .25 && Math.abs(vmax - r[1]) / r[1] < .15 && d100 > 26 && d100 < 48 && Math.abs(rest) < .02 && Number.isFinite(g); if (!ok) bad++; rows.push({ 车: s.name, '0-100': t100.toFixed(2), 参考: r[0], '0-200': t200.toFixed(1), 极速: vmax.toFixed(0), 参考极速: r[1], '100-0(m)': d100.toFixed(1), 侧向g: g.toFixed(2), 侧偏角: beta.toFixed(1), 侧倾: roll.toFixed(1), 静态高差mm: (rest * 1000).toFixed(1), 俯仰: tilt.toFixed(2), 跑偏m: drift.toFixed(1), ok });
}
console.table(rows); console.log(bad ? `✗ ${bad} 台车偏离参考范围` : '✓ 全部车辆性能处于真实量级'); process.exitCode = bad ? 1 : 0;
