// 技巧连击：漂移、腾空、极速、擦身而过、氮气冲刺
import { clamp, sat } from '../core/noise.js';
export class Skill {
  constructor(game) { this.g = game; this.race = 0; this.clear(); this.near = new Map(); }
  clear() { this.pts = 0; this.mult = 1; this.t = 0; this.name = ''; this.dr = 0; this.air = 0; this.fast = 0; }
  hit(name, p, bump = .1) { this.pts += p; this.mult = Math.min(6, this.mult + bump); this.name = name; this.t = 1.6; }
  crash(f) { if (f > 7 && this.pts > 40) { this.g.hud.flash('连击中断'); this.clear(); } }
  bank() { const v = Math.round(this.pts * this.mult), g = this.g; if (v > 60) { this.race += v; g.pf.d.st.drift = Math.max(g.pf.d.st.drift, v); g.reward(0, clamp(v / 30, 1, 900), null); } this.clear(); }
  update(dt, car, near) {
    const s = car.sim, sp = s.speed, g = this.g; const vf = s.vf, vs = s.vs, beta = Math.abs(Math.atan2(vs, Math.abs(vf)));
    if (s.on >= 2 && vf > 6 && beta > .19) { const p = sp * Math.min(beta, 1.1) * 38 * dt; this.pts += p; this.t = 1.6; this.dr += p; if (g.act.zone) g.act.zs += p; this.name = beta > .7 ? '极限漂移' : beta > .4 ? '大角度漂移' : '漂移'; if (this.dr > 900) { this.dr = 0; this.mult = Math.min(6, this.mult + .2); } }
    if (s.on === 0 && sp > 12) this.air += dt; else { if (this.air > .45) this.hit(this.air > 1.2 ? '超级腾空' : '腾空', this.air * 700, .3); this.air = 0; }
    if (sp > 61) { this.fast += dt; if (this.fast > 2) { this.fast = 0; this.hit('极速', 220, .1); } } else this.fast = 0;
    if (sp > 19) for (const o of near) { const dx = o.x - car.pos.x, dz = o.z - car.pos.z, d2 = dx * dx + dz * dz; if (d2 > 36) { if (d2 > 400) this.near.delete(o.k); continue; } if (this.near.has(o.k)) continue; const la = Math.abs(-dx * o.fz + dz * o.fx), rel = Math.hypot(car.v.x - o.vx, car.v.z - o.vz); if (la > 1.75 && la < 3.1 && rel > 9) { this.near.set(o.k, 1); this.hit('擦身而过', 180 + rel * 6, .25); } }
    if (this.t > 0) { this.t -= dt; if (this.t <= 0) this.bank(); }
  }
}
