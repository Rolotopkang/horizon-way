// 破坏管理：把物理层的撞击结果变成看得见、听得到、能同步的场景破坏
//   车辆：钣金变形节流、掉件与掉轮、玻璃渣、冒烟、火花、维修
//   环境：路灯 / 树木折断倒下，街道设施撞飞，护栏弯折撕裂，消防栓喷水，墙面撞痕，久无人时复原
//   车流：被重撞的社会车辆升级为完整物理车，可继续被撞、会挡路
//   联机：车损与场景破坏都以精简事件同步，新加入的人也能看到
import * as THREE from 'three';
import { clamp, sat, hash2 } from '../core/noise.js'; import { G } from '../core/shared.js';
import { Things } from '../world/things.js'; import { Props } from '../world/props.js'; import { Debris, wheelPts } from './debris.js'; import { Car, dim } from './car.js'; import { F } from './net.js'; import { PT } from './fx.js';
import { PART, PART_NAME, WHEEL_NAME } from '../car/crush.js';
import { SURF } from '../world/ground.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, R = Math.random, UP = new V3(0, 1, 0), HEAL = 180, FARHEAL = 260, WRECKS = 4;
const WOOD = [[.42, .27, .14], [.55, .37, .2], [.3, .19, .1]], CONC = [[.55, .53, .49], [.42, .4, .37], [.66, .64, .6]], LEAF = [[.12, .24, .06], [.2, .3, .08], [.09, .17, .05]];
const LOOK = { cone: ['plastic', [.95, .3, .04]], barrel: ['plastic', [.9, .33, .05]], barrier: ['metal', [[.9, .9, .86], [.8, .1, .05]]], bin: ['metal', [.1, .24, .15]], bench: ['wood', WOOD], planter: ['stone', [...CONC, ...LEAF, [.12, .08, .05]]], news: ['metal', [[.1, .28, .55], [.9, .9, .9]]], crate: ['wood', WOOD], bale: ['soft', [[.78, .62, .3], [.62, .48, .2]]], sign: ['metal', [[.8, .1, .08], [.6, .62, .64]]], chevron: ['metal', [[.7, .08, .05], [.9, .9, .85]]], hydrant: ['metal', [.7, .07, .08]], bollard: ['metal', [.14, .16, .17]], fence: ['wood', WOOD], lamp: ['metal', [.35, .38, .4]], tree: ['wood', WOOD] };
const PM = [6, 6, 13, 11, 22, 22, 1.2, 1.2, 7]; // 掉落零件的质量（kg）

export class Destruct {
  constructor(game) {
    this.g = game; const w = game.world, W = game.W; this.scene = game.scene; this.ground = game.ground; this.fx = game.fx; this.roads = w.roads; this.veg = w.veg; this.rails = this.ground.rails;
    this.things = new Things(W, this.ground, this.roads.lampPos); this.props = new Props(this.scene, this.things); this.debris = new Debris(this.scene, this.ground); this.broken = new Map(); this.falls = []; this.jets = []; this.wrecks = []; this.out = new Map(); this.sendT = 0; this.healT = 0; this.near = [];
    this.env = { posts: (x, z, r, out) => this.things.posts(x, z, r, out), smash: (p, sim, q) => this.smash(p, q.vx, q.vz, q.f), rail: (r, sd, i, t, sim, q) => this.torn(r, sd, i, t, sim) };
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: .6, metalness: .3 }), mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    this.lampM = [mk(this.roads.lampGeo[0], this.roads.poleMat, 14), mk(this.roads.lampGeo[1], dark, 14)]; this.stump = mk(new THREE.CylinderGeometry(.82, 1, 1, 9).translate(0, .5, 0), new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: .95 }), 24); this.stumps = [];
    this.decals(); this.M = new THREE.Matrix4(); this.M2 = new THREE.Matrix4(); this.q = new Q4(); this.q2 = new Q4(); this.v = new V3(); this.s = new V3();
    game.traffic.promote = (c, o, spec) => this.promote(c, o, spec);
  }
  dist(x, z) { const c = this.g.camera.position; return Math.hypot(x - c.x, z - c.z); }
  snd(x, z) { return 1 / (1 + (this.dist(x, z) / 14) ** 1.5); } // 随距离衰减的音量
  // ---------- 场景物 ----------
  key(p) { return p.g + p.id; }
  smash(p, vx, vz, f, o = {}) { // o.net 来自联机；o.quiet 不演出（新加入时补状态、或离得太远）
    if (!this.things.kill(p)) return; this.broken.set(this.key(p), { p, t: o.age || 0 }); if (!o.net) this.out.set(this.key(p), [p.g, p.id, Math.round(clamp(vx, -90, 90)), Math.round(clamp(vz, -90, 90))]);
    const sp = Math.hypot(vx, vz), quiet = o.quiet || this.dist(p.cx, p.cz) > 420, dx = sp > .1 ? vx / sp : 1, dz = sp > .1 ? vz / sp : 0, [mat, col] = LOOK[p.k] || LOOK.lamp, X = this.fx, y = p.y + Math.min(.6, p.h * .5);
    if (p.g === 'l') { this.roads.setLamp(p.id, false); this.fall('lamp', p, dx, dz, sp, quiet); } else if (p.g === 't') { this.veg.setTree(p.id, p.t, 0); this.fall('tree', p, dx, dz, sp, quiet); }
    if (quiet) return; const k = sat(sp / 25), n = 6 + k * 22 | 0;
    if (p.g === 't') { X.chips(p.cx, y, p.cz, vx * .25, 1, vz * .25, n * 2, col, 3, .035); for (let i = 0; i < 26; i++) X.add(PT.leaf, p.cx + (R() - .5) * 4, p.y + p.h * (.35 + R() * .5), p.cz + (R() - .5) * 4, (R() - .5) * 2, -.6 - R(), (R() - .5) * 2, 2.5 + R() * 2, .07, .07, ...LEAF[R() * 3 | 0], 1, -.6); X.puff(p.cx, p.y, p.cz, vx * .1, vz * .1, 5, [.35, .28, .2], .25); }
    else { X.chips(p.cx, y, p.cz, vx * .45, 1.5, vz * .45, p.k === 'bale' ? n * 3 : n, col, 3 + k * 3, p.k === 'bale' ? .04 : .026); if (mat === 'metal') X.sparks(p.cx, y, p.cz, vx, 1, vz, 4 + k * 10 | 0); if (mat === 'stone' || mat === 'soft') X.puff(p.cx, y, p.cz, vx * .2, vz * .2, 6, mat === 'soft' ? [.6, .5, .28] : [.5, .48, .44], .3); }
    if (p.g === 'l') X.chips(p.cx, p.y + p.h * .9, p.cz, 0, 0, 0, 14, [.8, .85, .9], 1.5, .025, 1);
    if (p.g === 'p') this.launch(p, vx, vz, sp, dx, dz); if (p.k === 'hydrant') this.jets.push({ p, t: 26, n: 0 });
    this.g.audio.smash?.(mat, sat(sp / 22) * (p.m < 10 ? .5 : 1), this.snd(p.cx, p.cz));
  }
  launch(p, vx, vz, sp, dx, dz) { // 街道设施整体飞出
    const geo = this.props.geo[p.k], b = geo.boundingBox, s = p.s, h = [(b.max.x - b.min.x) / 2 * s, (b.max.y - b.min.y) / 2 * s, (b.max.z - b.min.z) / 2 * s], cy = (b.max.y + b.min.y) / 2, g = this.geoC ||= {}; if (!g[p.k]) { g[p.k] = geo.clone().translate(-(b.max.x + b.min.x) / 2, -cy, -(b.max.z + b.min.z) / 2); }
    const m = new THREE.Mesh(g[p.k], this.props.mat); m.scale.setScalar(s); const lite = p.m < 60, k = lite ? .95 + R() * .3 : .8, up = Math.min(6.5, sp * (lite ? .16 + R() * .1 : .05) + .6), sd = (R() - .5) * sp * .22, w = Math.min(14, sp / Math.max(.45, h[1]) * .45);
    this.debris.add(m, { x: p.cx + dx * .25, y: p.y + cy * s + .06, z: p.cz + dz * .25 }, new Q4().setFromAxisAngle(UP, p.yaw), [vx * k - dz * sd, up, vz * k + dx * sd], [dz * w + (R() - .5) * 2, (R() - .5) * w, -dx * w + (R() - .5) * 2], h, { m: p.m, life: HEAL, owner: this.key(p), e: p.k === 'cone' ? .45 : .22, mu: .6, on: (f, q) => this.bump(LOOK[p.k][0], f, q) });
  }
  bump(mat, f, q) { const v = this.snd(q.x, q.z); if (v > .06 && (this.bN = (this.bN || 0) + 1) < 5) this.g.audio.smash?.(mat, sat(f / 14) * .45, v * .7); if (mat === 'metal' && f > 4) this.fx.sparks(q.x, q.y - q.r * .4, q.z, q.v[0], .5, q.v[2], 4); }
  // 高大物体绕根部倒下
  fall(kind, p, dx, dz, sp, quiet) { const sd = hash2(p.id, 3, 7) < .5 ? -1 : 1, an = sd * (.75 + hash2(p.id, 4, 7) * .5), cs = Math.cos(an), sn = Math.sin(an); [dx, dz] = [dx * cs - dz * sn, dx * sn + dz * cs]; /* 朝侧前方倒，不砸在自己车上 */ if (this.falls.filter((f) => f.kind === kind && (kind !== 'tree' || f.p.t === p.t)).length >= (kind === 'lamp' ? 14 : 10)) { const i = this.falls.findIndex((f) => f.kind === kind && (kind !== 'tree' || f.p.t === p.t)); this.falls.splice(i, 1); } this.falls.push({ kind, p, dx, dz, a: quiet ? 1.5 : .04, w: quiet ? 0 : Math.min(1.5, .12 + sp * (kind === 'lamp' ? .05 : .028)), t: 0, sk: 0, sl: 0, sv: quiet ? 0 : Math.min(kind === 'lamp' ? 5 : 2, sp * .16), done: quiet, dust: quiet }); if (kind === 'tree') { this.stumps.push(p); if (this.stumps.length > 24) this.stumps.shift(); this.stumpUp(); } this.fdirty = 1; }
  stumpUp() { const m = this.stump; m.count = this.stumps.length; this.stumps.forEach((p, i) => { const r = p.r * 1.05; m.setMatrixAt(i, this.M.makeScale(r, .42 + .25 * hash2(p.id, 1, 1), r).setPosition(p.cx, p.y - .12, p.cz)); }); m.instanceMatrix.needsUpdate = true; }
  topple(dt) {
    let any = this.fdirty; for (let i = this.falls.length - 1; i >= 0; i--) { const f = this.falls[i]; if (f.kind !== 'tree' || !f.done) continue; f.t += dt; if (f.t > 12) { any = 1; f.sk += dt * (.5 + f.sk); if (f.sk > 5) this.falls.splice(i, 1); } } // 树冠会挡路挡视线，倒地一会儿后沉入地面
    for (const f of this.falls) if (!f.done) { any = 1; const p = f.p, h = p.h, s = Math.sin(f.a), c = Math.cos(f.a); f.w += (f.kind === 'lamp' ? 1.5 : 1.15) * 9.81 / h * s * dt; f.w *= 1 - (f.kind === 'tree' ? .25 : .05) * dt; f.a += f.w * dt; f.sl += f.sv * dt; f.sv *= Math.exp(-dt * 4);
      if (f.a > .7) { const L = h * (f.kind === 'tree' ? .62 : .97), x = p.cx + f.dx * (f.sl + L * s), z = p.cz + f.dz * (f.sl + L * s), g = this.ground.at(x, z, p.y + 6, this._g ||= {}); if (p.y + L * c < g.h + (f.kind === 'tree' ? .5 : .1) || f.a > 2.3) { const v = f.w * L; if (!f.dust) { f.dust = 1; const n = f.kind === 'tree' ? 9 : 4; for (let i = 1; i <= n; i++) { const u = i / n * L; this.fx.puff(p.cx + f.dx * u, g.h + .1, p.cz + f.dz * u, f.dx, f.dz, 2, [.42, .37, .3], .22, 2); } if (f.kind === 'tree') for (let i = 0; i < 40; i++) this.fx.add(PT.leaf, x + (R() - .5) * 5, g.h + .4 + R() * 2, z + (R() - .5) * 5, (R() - .5) * 5, 1 + R() * 2, (R() - .5) * 5, 2 + R() * 2, .07, .07, ...LEAF[R() * 3 | 0], 1, -1.4); else this.fx.sparks(x, g.h + .1, z, 0, 1, 0, 14); this.g.audio.smash?.(f.kind === 'tree' ? 'timber' : 'metal', sat(v / 9), this.snd(x, z) * 1.3); } if (v < 1.1) f.done = true; else { f.w = -f.w * .16; f.a -= .012; } } } }
    if (!any) return; this.fdirty = 0; const cnt = [0, 0, 0], M = this.M; let ln = 0; for (const f of this.falls) { const p = f.p; this.q.setFromAxisAngle(this.v.set(f.dz, 0, -f.dx), f.a); const lift = f.a > 1.2 ? (f.kind === 'tree' ? p.r * .8 : .1) : 0; this.v.set(p.cx + f.dx * f.sl, p.y - f.sk + lift + (f.kind === 'tree' ? .3 * Math.max(0, 1 - f.a) : 0), p.cz + f.dz * f.sl); if (f.kind === 'lamp') { M.compose(this.v, this.q.multiply(this.q2.setFromAxisAngle(UP, p.yaw)), this.s.setScalar(p.s)); this.lampM[0].setMatrixAt(ln, M); this.lampM[1].setMatrixAt(ln++, M); } else { const m = this.veg.fallers(p.t); M.compose(this.v, this.q, this.s.setScalar(p.s)); m.setMatrixAt(cnt[p.t]++, M); } }
    for (const m of this.lampM) { m.count = ln; m.instanceMatrix.needsUpdate = true; } for (let t = 0; t < 3; t++) if (this.veg.fl?.[t] || cnt[t]) { const m = this.veg.fallers(t); m.count = cnt[t]; m.instanceMatrix.needsUpdate = true; }
  }
  torn(r, sd, i, t, sim) { const p = sim.pos; this.fx.sparks(p[0], p[1], p[2], sim.v[0], 2, sim.v[2], 34); this.fx.chips(p[0], p[1], p[2], sim.v[0] * .5, 2, sim.v[2] * .5, 16, [.55, .58, .6], 5, .035); this.g.audio.smash?.('metal', 1, this.snd(p[0], p[2])); }
  heal(b) { const p = b.p; this.things.heal(p); this.debris.forget(this.key(p)); this.falls = this.falls.filter((f) => f.p !== p); this.fdirty = 1; if (p.g === 'l') this.roads.setLamp(p.id, true); else if (p.g === 't') { this.veg.setTree(p.id, p.t, p.s); this.stumps = this.stumps.filter((q) => q !== p); this.stumpUp(); } }
  age(dt) { // 约三分钟后，等玩家走远再复原
    if ((this.healT += dt) < 1) return; const k = this.healT; this.healT = 0; for (const [id, b] of this.broken) { b.t += k; if (b.t > HEAL && this.dist(b.p.cx, b.p.cz) > FARHEAL) { this.heal(b); this.broken.delete(id); } } for (const s of [...this.rails.m.values()]) { s.t += k; const r = this.rails.roads[s.ri]; if (s.t > HEAL && this.dist(r.p[s.i * 3], r.p[s.i * 3 + 2]) > FARHEAL) this.rails.heal(s); }
  }
  // ---------- 墙面撞痕 ----------
  decals() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647; const gr = x.createRadialGradient(128, 128, 4, 128, 128, 92); gr.addColorStop(0, 'rgba(52,48,44,.95)'); gr.addColorStop(.45, 'rgba(86,81,74,.8)'); gr.addColorStop(1, 'rgba(120,114,104,0)'); x.fillStyle = gr; x.beginPath(); for (let i = 0; i <= 26; i++) { const a = i / 26 * 6.283, q = 58 + r() * 34; x.lineTo(128 + Math.cos(a) * q, 128 + Math.sin(a) * q); } x.fill(); for (let i = 0; i < 46; i++) { x.fillStyle = r() < .5 ? 'rgba(168,161,150,.8)' : 'rgba(34,31,29,.8)'; const a = r() * 6.283, q = r() * 58; x.beginPath(); for (let j = 0; j < 4; j++) x.lineTo(128 + Math.cos(a) * q + (r() - .5) * 17, 128 + Math.sin(a) * q + (r() - .5) * 17); x.fill(); } x.strokeStyle = 'rgba(24,22,20,.9)'; for (let i = 0; i < 15; i++) { let a = i / 15 * 6.283 + r() * .3, px = 128 + Math.cos(a) * 30, py = 128 + Math.sin(a) * 30; x.lineWidth = 2.6; x.beginPath(); x.moveTo(px, py); const n = 3 + r() * 5 | 0; for (let j = 0; j < n; j++) { a += (r() - .5) * .9; px += Math.cos(a) * 15; py += Math.sin(a) * 15; x.lineTo(px, py); } x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; this.dN = 48; this.dI = 0; const m = this.dec = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }), this.dN); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 1; this.scene.add(m);
  }
  mark(h) { // 贴在碰撞盒表面；L 形楼的空缺角落没有墙面，跳过
    const b = h.b; if (!b) return; const dx = h.x - b.x, dz = h.z - b.z; let U = dx * b.ca + dz * b.sa, V = -dx * b.sa + dz * b.ca; const nu = h.nx * b.ca + h.nz * b.sa, nv = -h.nx * b.sa + h.nz * b.ca, o = this.g.W.buildings[b.id]; if (Math.max(Math.abs(nu), Math.abs(nv)) < .9) return; if (Math.abs(nu) > Math.abs(nv)) U = Math.sign(nu) * (b.hw + .015); else V = Math.sign(nv) * (b.hd + .015); if (o?.vq && U * o.vq < b.hw * .12 && V > -b.hd * .16) return;
    const w = Math.min(3, .8 + h.f * .09), g = Math.min(1.9, .55 + h.f * .055), m = this.dec, i = this.dI % this.dN; this.dI++; this.q.setFromAxisAngle(UP, Math.atan2(h.nx, h.nz)).multiply(this.q2.setFromAxisAngle(this.v.set(0, 0, 1), (R() - .5) * .5)); m.setMatrixAt(i, this.M.compose(this.v.set(b.x + U * b.ca - V * b.sa, h.y + .1, b.z + U * b.sa + V * b.ca), this.q, this.s.set(w, g, 1))); m.count = Math.min(this.dN, this.dI); m.instanceMatrix.needsUpdate = true;
  }
  // ---------- 撞击瞬间 ----------
  hits(c, list) {
    const now = performance.now(); let b = null; for (const h of list) if (!b || h.f > b.f) b = h; if (!b || b.f < 1.8 || now - (c.hT || 0) < 90) return; if (this.dist(b.x, b.z) > 260) return; c.hT = now; const X = this.fx, v = c.sim.v, f = b.f, k = sat(f / 18), col = this.paint(c);
    if (b.k !== 'gnd' && f > 2.6) X.sparks(b.x, b.y - .1, b.z, v[0], 0, v[2], Math.min(26, f * 1.5 | 0)); if (b.dc > .012) { X.chips(b.x, b.y, b.z, v[0] * .5 + b.nx * 2, 1.5, v[2] * .5 + b.nz * 2, 5 + b.dc * 90 | 0, [col, col, [.03, .03, .035], [.5, .52, .55]], 2.5 + k * 3, .022); }
    if (b.k === 'wall' && f > 4) { X.chips(b.x, b.y, b.z, b.nx * 3, 2, b.nz * 3, 8 + k * 34 | 0, CONC, 2.4 + k * 2, .026); X.puff(b.x, b.y, b.z, b.nx * 2, b.nz * 2, 3 + k * 8 | 0, [.52, .5, .46], .32, 1.8); this.mark(b); } else if (b.k === 'gnd' && f > 3) { const s = this.ground.at(b.x, b.z, b.y + 1, this._g ||= {}).surf; if (s && s !== SURF.pave) X.puff(b.x, b.y, b.z, v[0] * .2, v[2] * .2, 4 + k * 6 | 0, s === SURF.sand ? [.6, .5, .36] : s === SURF.snow ? [.8, .84, .9] : [.35, .28, .2], .3); else X.sparks(b.x, b.y, b.z, v[0], 1, v[2], 10); } else if (b.k === 'tree') X.chips(b.x, b.y, b.z, b.nx * 2, 1, b.nz * 2, 6 + k * 14 | 0, WOOD, 3, .03);
    if (c !== this.g.me) this.g.audio.smash?.('metal', k * .9, this.snd(b.x, b.z));
  }
  paint(c) { if (c._pc?.k === c.cfg.c) return c._pc; const q = new THREE.Color(c.cfg.c ?? c.spec.col), a = [q.r, q.g, q.b]; a.k = c.cfg.c; return c._pc = a; }
  // 物理或网络产生的损伤事件
  event(c, e, quiet) {
    const me = c === this.g.me, H = this.g.hud, A = this.g.audio, X = this.fx, L = c.spec.L, V = this.v, vol = this.snd(c.pos.x, c.pos.z), at = (x, y, z) => V.set(x, y, z).applyQuaternion(c.q).add(c.model.group.position), v = c.sim ? c.sim.v : [c.v.x, c.v.y, c.v.z];
    if (e.k === 'part') { if (e.to === 2) { if (!quiet) { this.shed(c, e.i); A.smash?.(e.i === PART.fb || e.i === PART.rb ? 'plastic' : 'metal', .8, vol); } if (me) H.flash(`${PART_NAME[e.i]}脱落`); } else if (!quiet) A.smash?.('metal', .35, vol * .6); }
    else if (e.k === 'glass' && !quiet) { const [x, y, z] = [[0, 1.05, -L * .14], [0, 1.05, L * .3], [-.8, 1, 0], [.8, 1, 0], [-.65, .65, -L / 2], [.65, .65, -L / 2], [-.65, .75, L / 2], [.65, .75, L / 2]][e.i]; at(x, y, z); X.chips(V.x, V.y, V.z, v[0] * .8, 1, v[2] * .8, e.to === 2 ? (e.i < 4 ? 46 : 14) : 8, e.i > 5 ? [.7, .06, .05] : [.75, .85, .9], 2.6, .018, 1); A.glass?.((e.i < 4 ? 1 : .5) * (e.to === 2 ? 1 : .4), vol); }
    else if (e.k === 'flat') { if (!quiet) { A.smash?.('bang', .9, vol); at(e.i % 2 ? .8 : -.8, .3, (e.i < 2 ? -1 : 1) * c.spec.wb / 2); X.puff(V.x, V.y, V.z, v[0] * .3, v[2] * .3, 5, [.5, .5, .5], .35); } if (me) H.flash(`${WHEEL_NAME[e.i]}爆胎`); } else if (e.k === 'wheel') { if (!quiet) this.shedWheel(c, e.i); if (me) H.flash(`${WHEEL_NAME[e.i]}脱落`); } else if (e.k === 'eng') { if (!quiet) A.smash?.('hiss', .8, vol); if (me) H.flash(c.spec.cyl ? '发动机受损 · 动力下降' : '电驱受损 · 动力下降'); }
  }
  carV(c, x, y, z, k = 1) { const s = c.sim, v = s ? s.v : [c.v.x, c.v.y, c.v.z], w = s ? s.w : [0, 0, 0], rx = x - c.pos.x, ry = y - c.pos.y, rz = z - c.pos.z; return [(v[0] + w[1] * rz - w[2] * ry) * k, v[1] + w[2] * rx - w[0] * rz, (v[2] + w[0] * ry - w[1] * rx) * k]; }
  shed(c, i) {
    const d = c.model.dmg; if (!d || this.dist(c.pos.x, c.pos.z) > 260) return; const s = d.shed(i); if (!s) return; const M = c.model; M.group.updateMatrixWorld(true); const p = new V3(...s.c).applyMatrix4(M.shell.matrixWorld), q = M.group.quaternion, v = this.carV(c, p.x, p.y, p.z, .93), o = new V3(i === PART.dl || i === PART.ml ? -1 : i === PART.dr || i === PART.mr ? 1 : (R() - .5) * .8, i === PART.hood ? 1.6 : i === PART.wing ? 1.2 : .45, i === PART.fb ? -.5 : i === PART.rb || i === PART.trunk || i === PART.wing ? .9 : 0).applyQuaternion(q).multiplyScalar(1.4 + R() * 1.4);
    const w = new V3((R() - .5) * 5 + (i === PART.hood ? 5 : 0), (R() - .5) * 5, (R() - .5) * 5).applyQuaternion(q); const m = new THREE.Mesh(s.geo, s.mat); this.debris.add(m, p, q, [v[0] + o.x, v[1] + o.y, v[2] + o.z], [w.x, w.y, w.z], s.h, { m: PM[i], life: 75, own: true, owner: c.key, mu: .5, on: (f, b) => this.bump(i < 2 || i > 5 ? 'plastic' : 'metal', f, b) });
  }
  shedWheel(c, i) {
    const W = c.model.wheels[i], sp = W.sp; if (this.dist(c.pos.x, c.pos.z) > 260) return; sp.updateWorldMatrix(true, false); const p = new V3().setFromMatrixPosition(sp.matrixWorld), r = c.model.rest[i], w = (i < 2 ? c.spec.tyreF || c.spec.tyre : c.spec.tyre)[0] / 1000, m = new THREE.Group(); for (const o of [W.ty, W.ri]) { const n = new THREE.Mesh(o.geometry, o.material); if (i % 2 === 0) n.scale.x = -1; m.add(n); }
    const q = c.model.group.quaternion, v = this.carV(c, p.x, p.y, p.z, 1.05), o = new V3(i % 2 ? 2 : -2, 1.6, 0).applyQuaternion(q), sp2 = c.sim ? c.sim.vf : c.v.length(), a = new V3(-sp2 / r, 0, 0).applyQuaternion(q); p.addScaledVector(o, .06); this.debris.add(m, p, q, [v[0] + o.x, v[1] + o.y, v[2] + o.z], [a.x, a.y, a.z], [w / 2, r, r], { m: 21, pts: wheelPts(r, w), life: 90, owner: c.key, e: .5, mu: .7, on: (f, b) => this.bump('plastic', f, b) });
  }
  // ---------- 车流升级为完整物理车 ----------
  promote(c, o, spec) {
    const g = this.g; if (this.wrecks.length >= WRECKS) { let k = -1, d = 70; this.wrecks.forEach((w, i) => { const q = this.dist(w.pos.x, w.pos.z); if (q > d) { d = q; k = i; } }); if (k < 0) return null; this.retire(k); }
    const w = new Car(g, 'wreck', { id: spec.id, c: c.c.getHex(), f: 0 }, { id: 'w' + c.id }), s = w.sim, d = w.d, l = Math.hypot(o.fx, o.fz) || 1; s.dm = g.pf.d.set.dmg; s.hard = s.dm > 1; w.tr = c.id; w.name = ''; s.reset(0, 0, 0, Math.atan2(-o.fx / l, -o.fz / l)); s.mat(); const M = s.R; s.pos = [o.x - M[2] * d.z, o.y + .02 + d.cgh, o.z - M[8] * d.z]; s.v = [o.vx, 0, o.vz]; s.gear = 1; s.wh.forEach((h) => { h.w = o.v / h.r; }); s.in.thr = 0; s.in.brk = .55; w.age = 0; w.idle = 0; w.asleep = false; w.hold(); w.render(1, 0); this.wrecks.push(w); g.traffic.state.set(c.id, { delay: 0, vs: 1, real: 1 }); return w;
  }
  retire(i) { const w = this.wrecks[i]; this.wrecks.splice(i, 1); this.debris.forget(w.key); w.dispose(); const st = this.g.traffic.state.get(w.tr); if (st) st.real = 2; }
  wreckTick(dt) {
    for (let i = this.wrecks.length - 1; i >= 0; i--) { const w = this.wrecks[i], s = w.sim, d = this.dist(w.pos.x, w.pos.z); w.age += dt; if ((w.age > 50 && d > 130) || d > 520 || !Number.isFinite(s.pos[0])) { this.retire(i); continue; } const e = s.speed + Math.hypot(...s.w); w.idle = e < .25 ? w.idle + dt : 0; if (w.idle > .8) { w.asleep = true; s.v = [0, 0, 0]; s.w = [0, 0, 0]; } if (s.speed < 1) s.in.hand = 1; w.flags = F.brake | (G.uNight.value > .3 ? F.head : 0); }
  }
  wake(w) { if (w.kind === 'wreck') { w.asleep = false; w.idle = 0; } }
  // ---------- 联机 ----------
  apply(e, quiet) { // 收到别人造成的破坏
    if (!Array.isArray(e)) return; if (e[0] === 'r') { this.rails.apply(e.slice(1)); return; } const p = this.things.get(e[0], e[1]); if (p) this.smash(p, +e[2] || 0, +e[3] || 0, 0, { net: 1, quiet }); }
  gather() { // 本机刚撞出来的护栏变形
    for (const s of this.rails.dirty) if (!s.gone && s.mine !== false) this.out.set('r' + s.k, ['r', ...this.rails.pack(s)]); }
  send(dt) {
    const g = this.g; if (!g.room || (this.sendT -= dt) > 0) return; this.sendT = .25; if (this.out.size && g.net.ready) { const e = [...this.out.entries()].slice(0, 12); for (const [k] of e) this.out.delete(k); g.net.send({ t: 'fx', e: e.map((q) => q[1]) }); }
    for (const c of [g.me, ...(g.race?.bots || [])]) { const s = c.sim; if ((s.dmgV || 0) === c.sentV || !g.net.ready) continue; const d = s.crush.any ? s.crush.pack() : ''; c.sentV = s.dmgV || 0; if (d === c.sentD) continue; c.sentD = d; g.net.send({ t: 'dmg', s: c.slot, d }); }
  }
  resend() { for (const c of [this.g.me, ...(this.g.race?.bots || [])]) { c.sentV = -1; c.sentD = null; } }
  netDmg(c, d, quiet) { const k = c.crush; if (!d) { k.clear(); return; } const e = k.unpack(d); if (e && !quiet) for (const x of e) (c.ev ||= []).push(x); }
  // ---------- 每帧 ----------
  smoke(c, dt) { // 冷却液蒸汽、机油黑烟、明火、掉轮后的轮毂火花
    const k = c.crush, X = this.fx, V = this.v; if (!k || k.cool + k.eng < .3 || !c.spec.cyl) { /* 电车不冒蒸汽 */ } else { const mid = k.mid, z = mid ? c.spec.L * .32 : -c.spec.L / 2 + .55, n = dt * (9 * sat(k.cool - .2) + 13 * sat(k.eng - .5)); if (R() < n) { V.set((R() - .5) * .8, c.spec.H * .56, z).applyQuaternion(c.q).add(c.model.group.position); const b = sat((k.eng - .55) * 2.4), g = .8 - .72 * b; X.add(PT.smoke, V.x, V.y, V.z, c.v.x * .55 + (R() - .5), 1.3 + R(), c.v.z * .55 + (R() - .5), 1.3 + R(), .14, 1.15 + b * .5, g, g, g * 1.02, .15 + .13 * b, .5); } if (k.eng > .86 && R() < dt * 60) { V.set((R() - .5) * .7, c.spec.H * .54, z).applyQuaternion(c.q).add(c.model.group.position); X.add(PT.flame, V.x, V.y, V.z, c.v.x * .8, 1.6 + R(), c.v.z * .8, .22 + R() * .2, .11, .03, 5, 1.6, .25, .7, 1.5); } }
    if (c.sim) c.sim.wh.forEach((h) => { if (h.off && h.on && c.sim.speed > 3 && (h.surf === SURF.asphalt || h.surf === SURF.pave) && R() < dt * 90) X.sparks(h.cx, h.cy + .03, h.cz, c.sim.v[0], .6, c.sim.v[2], 2); });
  }
  scrape(c, dt) { const s = c.scr || 0, q = c.sim?.scp; c.scr = 0; if (s > 4 && q && R() < dt * 60) this.fx.sparks(q[0] + (R() - .5) * .6, q[1] - .05, q[2] + (R() - .5) * .6, c.sim.v[0], .3, c.sim.v[2], 1 + s / 12 | 0); return s; }
  update(dt) {
    const g = this.g, cam = g.camera.position, all = [...g.cars.values(), ...this.wrecks]; this.bN = 0; this.gather(); let bud = 2;
    for (const c of all) { const k = c.crush; if (!k) continue; const q = c.sim ? c.sim.dev : c.ev, ev = q?.length ? q.splice(0) : null, d = this.dist(c.pos.x, c.pos.z), M = c.model; if (M.dmg) { if (ev) M.dmg.wait = 0; if (d > 320 || (!ev && bud <= 0)) M.dmg.wait = Math.max(M.dmg.wait, .02); } const at = M.dmg?.at; if (ev || d < 320 || !k.any) M.hurt(k, dt); if (M.dmg && M.dmg.at !== at) bud--; if (ev) for (const e of ev) this.event(c, e, d > 260 || c.hidden);
      if (M.dmg?.on && d < 200 && !c.hidden) { const a = this._a ||= new V3(), o = c.pv ||= c.v.clone(); a.copy(c.v).sub(o).multiplyScalar(1 / Math.max(dt, .004)); o.copy(c.v); a.clampLength(0, 30).applyQuaternion(this.q.copy(c.q).invert()); M.dmg.swing(Math.min(dt, .033), c.v.length(), a.x, a.z, G.uTime.value); this.smoke(c, dt); } if (c.sim) c.scrV = this.scrape(c, dt); }
    this.debris.update(dt, all.filter((c) => c.vis && !c.hidden).map((c) => g.bodyOf(c)), cam); this.topple(dt); this.props.update(cam);
    for (let i = this.jets.length - 1; i >= 0; i--) { const j = this.jets[i]; j.t -= dt; if (j.t <= 0 || !j.p.gone) { this.jets.splice(i, 1); continue; } const d = this.dist(j.p.cx, j.p.cz); if (d > 180) continue; const pw = Math.min(1, j.t / 5); j.n += dt * 70; while (j.n > 1) { j.n--; this.fx.add(PT.spray, j.p.cx + (R() - .5) * .1, j.p.y + .15, j.p.cz + (R() - .5) * .1, (R() - .5) * 2, (8 + R() * 3) * pw, (R() - .5) * 2, 1.3 + R() * .5, .1, .55, .8, .86, .92, .34, -8.5); } }
    let jv = 0; for (const j of this.jets) jv = Math.max(jv, this.snd(j.p.cx, j.p.cz) * Math.min(1, j.t / 5)); g.audio.jet = jv; this.age(dt); this.send(dt);
  }
  clear() { this.debris.clear(); while (this.wrecks.length) this.retire(0); }
}
