// 碎片刚体：掉落的车身零件、被撞飞的街道设施。每个碎片用若干接触点代表外形，落稳后休眠
import * as THREE from 'three';
import { clamp } from '../core/noise.js';
const H = 1 / 120, MAX = 72, V3 = THREE.Vector3;
const boxPts = (h) => { const a = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) a.push([x * h[0], y * h[1], z * h[2]]); return a; };
export const wheelPts = (r, w) => { const a = []; for (let i = 0; i < 10; i++) for (const s of [-1, 1]) a.push([s * w / 2, Math.cos(i * .6283) * r, Math.sin(i * .6283) * r]); return a; };
export class Debris {
  constructor(scene, ground) { this.scene = scene; this.ground = ground; this.L = []; this.g = {}; this.acc = 0; }
  // mesh 以质心为原点；h 半尺寸；o: { m 质量, pts, life 秒, owner, own 是否独占几何体, e 弹性, mu, on(力度) 落地回调 }
  add(mesh, p, q, v, w, h, o = {}) {
    if (this.L.length >= MAX) { let k = 0; for (let i = 1; i < this.L.length; i++) if (!this.L[i].keep && (this.L[k].keep || this.L[i].t > this.L[k].t)) k = i; this.drop(k); }
    const m = o.m || 5, s = h[0] * h[0] + h[1] * h[1] + h[2] * h[2], b = { mesh, x: p.x, y: p.y, z: p.z, q: q.clone(), v: [...v], w: [...w], h, m, im: 1 / m, ii: 1 / (m * Math.max(.004, s) * .23), pts: o.pts || boxPts(h), r: Math.sqrt(s), t: 0, life: o.life || 60, owner: o.owner, own: o.own, e: o.e ?? .28, mu: o.mu ?? .55, on: o.on, still: 0, sleep: false, hit: 0 };
    mesh.traverse((c) => { if (c.isMesh) { c.castShadow = b.r > .16; c.receiveShadow = true; } }); mesh.position.set(b.x, b.y, b.z); mesh.quaternion.copy(b.q); this.scene.add(mesh); this.L.push(b); return b;
  }
  drop(i) { const b = this.L[i]; if (!b) return; b.mesh.removeFromParent(); if (b.own) b.mesh.traverse((c) => c.geometry?.dispose()); this.L[i] = this.L[this.L.length - 1]; this.L.pop(); }
  forget(owner) { for (let i = this.L.length - 1; i >= 0; i--) if (this.L[i].owner === owner) this.drop(i); }
  step(b, dt) {
    const v = b.v, w = b.w, q = b.q; v[1] -= 9.81 * dt; const sp = Math.hypot(v[0], v[1], v[2]), dr = Math.min(.5, (.006 * sp * b.r * b.r * 12 * b.im + .02) * dt); for (let i = 0; i < 3; i++) { v[i] -= v[i] * dr; w[i] *= 1 - .35 * dt; w[i] = clamp(w[i], -40, 40); } b.x += v[0] * dt; b.y += v[1] * dt; b.z += v[2] * dt;
    const { x, y, z, w: s } = q, h = dt / 2; q.set(x + h * (w[0] * s + w[1] * z - w[2] * y), y + h * (w[1] * s + w[2] * x - w[0] * z), z + h * (w[2] * s + w[0] * y - w[1] * x), s - h * (w[0] * x + w[1] * y + w[2] * z)).normalize();
    // 建筑外墙
    const bx = this.ground.boxesNear(b.x, b.z); if (bx) for (const o of bx) { if (b.y > o.y1) continue; const dx = b.x - o.x, dz = b.z - o.z, U = dx * o.ca + dz * o.sa, V = -dx * o.sa + dz * o.ca, pu = o.hw + b.r * .5 - Math.abs(U), pv = o.hd + b.r * .5 - Math.abs(V); if (pu <= 0 || pv <= 0) continue; let nx, nz, p; if (pu < pv) { p = pu; const g = Math.sign(U) || 1; nx = o.ca * g; nz = o.sa * g; } else { p = pv; const g = Math.sign(V) || 1; nx = -o.sa * g; nz = o.ca * g; } b.x += nx * p; b.z += nz * p; const vn = v[0] * nx + v[2] * nz; if (vn < 0) { v[0] -= nx * vn * 1.35; v[2] -= nz * vn * 1.35; w[1] += vn * .6; if (vn < -3) b.on?.(-vn, b); } }
    const g = this.ground.at(b.x, b.z, b.y + .7, this.g); if (b.y - b.r > g.h + .6) return; const R = this.R ||= new THREE.Matrix4(), M = R.makeRotationFromQuaternion(q).elements, { nx, ny, nz } = g; let mp = 0, n = 0, hard = 0;
    for (const c of b.pts) {
      const rx = M[0] * c[0] + M[4] * c[1] + M[8] * c[2], ry = M[1] * c[0] + M[5] * c[1] + M[9] * c[2], rz = M[2] * c[0] + M[6] * c[1] + M[10] * c[2], pen = (g.h - (nx * rx + nz * rz) / Math.max(.3, ny) - b.y - ry) * ny; if (pen <= 0) continue; n++; if (pen > mp) mp = pen; const ux = v[0] + w[1] * rz - w[2] * ry, uy = v[1] + w[2] * rx - w[0] * rz, uz = v[2] + w[0] * ry - w[1] * rx, un = ux * nx + uy * ny + uz * nz; if (un >= 0) continue; if (-un > hard) hard = -un;
      const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx, k = b.im + (cx * cx + cy * cy + cz * cz) * b.ii, jn = -(1 + (un < -1.2 ? b.e : 0)) * un / k; let tx = ux - nx * un, ty = uy - ny * un, tz = uz - nz * un; const tl = Math.hypot(tx, ty, tz) || 1, jt = -Math.min(b.mu * jn, tl / k * .8) / tl; const jx = nx * jn + tx * jt, jy = ny * jn + ty * jt, jz = nz * jn + tz * jt; v[0] += jx * b.im; v[1] += jy * b.im; v[2] += jz * b.im; w[0] += (ry * jz - rz * jy) * b.ii; w[1] += (rz * jx - rx * jz) * b.ii; w[2] += (rx * jy - ry * jx) * b.ii;
    }
    if (n) { b.x += nx * mp * .5; b.y += ny * mp * .5; b.z += nz * mp * .5; const k = 1 - 2.2 * dt; w[0] *= k; w[1] *= k; w[2] *= k; if (hard > 1.6 && b.hit <= 0) { b.hit = .12; b.on?.(hard, b); } const e = Math.hypot(...v) + Math.hypot(...w) * b.r; b.still = e < .28 ? b.still + dt : 0; if (b.still > .45) b.sleep = true; }
  }
  // cars：[{x,y,z,fx,fz,hw,hl,vx,vz}]
  update(dt, cars, cam) {
    this.acc = Math.min(this.acc + dt, .05); const n = Math.floor(this.acc / H); this.acc -= n * H;
    for (let i = this.L.length - 1; i >= 0; i--) { const b = this.L[i]; b.t += dt; b.hit -= dt; const d2 = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2; if ((b.t > b.life && d2 > 900) || d2 > 420 * 420 || b.y < -6 || !Number.isFinite(b.x + b.y + b.z)) { this.drop(i); continue; }
      for (const c of cars) { const dx = b.x - c.x, dz = b.z - c.z; if (dx * dx + dz * dz > 16 || Math.abs(b.y - c.y) > 1.3 || b.t < .25) continue; const lz = -(dx * c.fx + dz * c.fz), lx = dx * -c.fz + dz * c.fx, e = Math.min(b.r, .5) * .6, pz = c.hl + e - Math.abs(lz), px = c.hw + e - Math.abs(lx); if (px <= 0 || pz <= 0) continue; let ux = 0, uz = 0, p; if (px < pz) { p = px; const s = Math.sign(lx) || 1; ux = -c.fz * s; uz = c.fx * s; } else { p = pz; const s = -(Math.sign(lz) || 1); ux = c.fx * s; uz = c.fz * s; } const vn = (b.v[0] - c.vx) * ux + (b.v[2] - c.vz) * uz; if (vn < -.3) { const k = -vn * (b.m > 90 ? .9 : 1.12); b.v[0] += ux * k; b.v[2] += uz * k; b.v[1] += Math.min(3.2, k * .16) * (b.m > 90 ? .2 : 1); b.w[0] += uz * k * .5; b.w[2] -= ux * k * .5; b.w[1] += (Math.random() - .5) * k * .3; if (k > 2.5) b.on?.(k, b); } if (p < .8) { b.x += ux * p * .6; b.z += uz * p * .6; } b.sleep = false; b.still = 0; }
      if (b.sleep) continue; for (let k = 0; k < n && !b.sleep; k++) this.step(b, H); b.mesh.position.set(b.x, b.y, b.z); b.mesh.quaternion.copy(b.q); }
  }
  clear() { while (this.L.length) this.drop(0); }
}
