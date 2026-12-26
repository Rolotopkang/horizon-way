// 驾驶输入验证：倒车途中、溜坡、撞停后按 W，都必须刹停后前进，绝不能继续向后加速
globalThis.addEventListener = () => {}; Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
const { Input } = await import('../public/js/game/input.js'); const { CarSim } = await import('../public/js/car/physics.js'); const { CARS } = await import('../public/js/car/specs.js');
const ground = (g) => { const l = Math.hypot(1, g); return { at: (x, z, y, o) => Object.assign(o, { h: -z * g, nx: 0, ny: 1 / l, nz: g / l, surf: 0, road: null }), road: (x, z, y, o) => { o.road = null; return o; }, boxesNear: () => null, grip: () => 1 }; };
const DT = 1 / 240; let bad = 0; const ok = (c, m, x = '') => { console.log(c ? '✓' : '✗', m, x); if (!c) bad++; };
// 按画面帧率推进：每帧读一次输入，再跑若干固定步长物理，与游戏主循环一致
function sim(spec, fps, grade = 0, auto = 1) { const c = new CarSim(spec, ground(grade)), inp = new Input(); c.assist.auto = auto; c.place(0, 0, 0); let acc = 0; return { c, inp, run(t, f) { for (let i = 0; i < t * fps; i++) { inp.drive(c, 1 / fps, true); acc += 1 / fps; while (acc >= DT) { acc -= DT; c.step(DT); } if (f?.(c) === false) return i / fps; } return t; } }; }
let worst = 0, stuck = 0, n = 0, slow = 0;
for (const spec of CARS) for (const fps of [30, 60, 75, 144]) for (const hold of [.6, 1.1, 2, 3.5]) for (const auto of [1, 0]) {
  const s = sim(spec, fps, 0, auto); s.run(.5); s.inp.k = { brk: 1 }; s.run(hold); const v0 = s.c.vf; s.inp.k = { thr: 1 }; let mn = 0; const t = s.run(4, (c) => { mn = Math.min(mn, c.vf - v0); return !(c.vf > 2); }); n++; if (s.c.vf < 2) stuck++; worst = Math.min(worst, mn); slow = Math.max(slow, t);
}
ok(!stuck, `倒车后按 W 能前进（${n} 种车型 / 帧率 / 倒车时长 / 挡位组合）`, stuck ? `${stuck} 种仍在后退` : `最慢 ${slow.toFixed(1)} 秒`); ok(worst > -.6, '按 W 后不会继续向后加速', worst.toFixed(2) + ' m/s');
{ let f = 0; for (const spec of CARS) for (const g of [.12, .2]) { const s = sim(spec, 60, g); const a = Math.atan(g) / 2; s.c.pos[1] += .05; s.c.q = [Math.sin(a), 0, 0, Math.cos(a)]; s.c.mat(); /* 车身先与坡面对齐 */ s.inp.k = {}; s.run(.2); s.c.v[2] = 3 * Math.cos(Math.atan(g)); s.c.gear = -1; s.c.wantRev = true; s.inp.k = { thr: 1 }; s.run(5); if (s.c.vf < 2) { f++; console.log("  ", spec.id, g, s.c.vf.toFixed(2), "gear", s.c.gear); } } ok(!f, '上坡溜车时按 W 能起步', f ? f + ' 种失败' : ''); }
{ const s = sim(CARS[0], 60); s.inp.k = { brk: 1 }; s.run(3); ok(s.c.vf < -3, '停稳后按住 S 仍能倒车', s.c.vf.toFixed(1) + ' m/s'); s.inp.k = { thr: 1, brk: 1 }; s.run(3); ok(s.c.vf > -.5, 'W 与 S 同时按不会后退', s.c.vf.toFixed(1) + ' m/s'); }
process.exit(bad ? 1 : 0);
