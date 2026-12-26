// 车辆实体：玩家（本地物理）、AI（本地物理 + 车手）、远端（网络插值）
import * as THREE from 'three';
import { CarSim } from '../car/physics.js'; import { CarModel } from '../car/carmodel.js'; import { CAR, CARS } from '../car/specs.js'; import { Interp, F } from './net.js'; import { clamp } from '../core/noise.js'; import { Crush } from '../car/crush.js';
const dims = new Map(); export function dim(spec) { if (!dims.has(spec.id)) { const s = new CarSim(spec, null); dims.set(spec.id, { cgh: s.cgh, z: (s.b - s.a) / 2, m: s.m, co: s.co }); } return dims.get(spec.id); }
export class Car {
  constructor(game, kind, cfg, o = {}) { this.game = game; this.kind = kind; this.spec = CAR[cfg.id] || CAR.gt; this.cfg = cfg; this.name = o.name || ''; this.id = o.id; this.slot = o.slot || 0; this.up = o.up || {}; this.d = dim(this.spec); this.model = new CarModel(this.spec, cfg, { cockpit: kind === 'player' }); game.scene.add(this.model.group); this.pos = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.flags = 0; this.prog = 0; this.steer = 0; this.rpm = .1; this.gear = 1; this.vis = true; this.off = new THREE.Vector3(); this.pp = [0, 0, 0]; this.pq = [0, 0, 0, 1];
    if (kind !== 'remote') { this.sim = new CarSim(this.spec, game.ground, this.up); this.sim.wh.forEach((h, i) => { h.tw = ((i < 2 ? this.spec.tyreF : null) || this.spec.tyre)[0] / 2300; }); this.acc = 0; } else { this.net = new Interp(); this.nc = new Crush(this.spec); this.model.group.visible = false; } }
  get key() { return (this.id ?? 'me') + ':' + this.slot; }
  get crush() { return this.sim ? this.sim.crush : this.nc; }
  hold() { const s = this.sim; this.pp = [...s.pos]; this.pq = [...s.q]; }
  // 将物理 / 网络姿态写入模型；a = 固定步长插值系数
  render(a, dt) {
    const M = this.model, s = this.sim; if (s) { const p = s.pos, o = this.pp, q = s.q, r = this.pq; this.pos.set(o[0] + (p[0] - o[0]) * a, o[1] + (p[1] - o[1]) * a, o[2] + (p[2] - o[2]) * a); const d = q[0] * r[0] + q[1] * r[1] + q[2] * r[2] + q[3] * r[3] < 0 ? -1 : 1; this.q.set(r[0] + (q[0] * d - r[0]) * a, r[1] + (q[1] * d - r[1]) * a, r[2] + (q[2] * d - r[2]) * a, r[3] + (q[3] * d - r[3]) * a).normalize(); this.v.set(...s.v); M.pose(s); this.steer = s.st / .6; this.rpm = s.rpm / this.spec.rl; this.gear = s.gear; }
    else { const g = this.net.at(this.game.net.now, dt); if (!g) return; const n = this.net; if (M.group.visible && this.pos.distanceToSquared(this._t ||= new THREE.Vector3(...n.p)) > 3600) this.off.set(0, 0, 0); this.pos.set(...n.p); this.q.set(...n.q); this.v.set(...n.v); this.steer = g.steer; this.rpm = g.rpm; this.gear = g.gear; this.flags = g.flags; this.prog = g.prog; const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.q), sp = this.v.dot(f); M.poseNet(g.steer * .6, sp * dt, dt); this.vis = n.stale < 4; }
    M.group.visible = this.vis && !this.hidden; M.group.quaternion.copy(this.q); this.off.set(0, -this.d.cgh, this.d.z).applyQuaternion(this.q); M.group.position.copy(this.pos).add(this.off); const L = this.flags; M.lights(L & F.head ? 1 : 0, L & F.brake ? 1 : 0, L & F.rev ? 1 : 0); M.lod(this.game.camera.position.distanceTo(this.pos));
  }
  fwd(o = new THREE.Vector3()) { return o.set(0, 0, -1).applyQuaternion(this.q); }
  body() { const f = this._f ||= new THREE.Vector3(); this.fwd(f); const l = Math.hypot(f.x, f.z) || 1; return { x: this.pos.x, y: this.pos.y, z: this.pos.z, fx: f.x / l, fz: f.z / l, hw: this.spec.W / 2, hl: this.spec.L / 2, vx: this.v.x, vz: this.v.z, m: this.d.m, co: this.d.co, cr: this.crush, v: Math.hypot(this.v.x, this.v.z) }; }
  state(t) { const s = this.sim; return { slot: this.slot, flags: this.flags, steer: this.steer, rpm: this.rpm, t, p: s.pos, q: s.q, v: s.v, w: s.w, car: CARS.indexOf(this.spec), gear: s.gear, paint: this.paint || 0, prog: this.prog }; }
  dispose() { this.model.dispose(); }
}
