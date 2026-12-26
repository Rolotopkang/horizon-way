// 车损画面：按溃缩数据逐顶点变形车身，拆出松脱 / 掉落的零件，替换玻璃与车灯状态
// 变形在 CPU 上做并写回几何体，阴影、反射、驾驶舱视角都自然跟着变；只有受损的车才会复制几何体
import * as THREE from 'three';
import { clamp, lerp, sat, smooth } from '../core/noise.js';
import { PART } from './crush.js';
import { mergeBoxes } from '../world/roads.js';

const tri = (t) => { t -= Math.floor(t); return t < .5 ? 4 * t - 1 : 3 - 4 * t; };
// 折痕噪声：三组斜向三角波互相扰动，得到钣金揉皱后的棱线
function crease(x, y, z, o, k) {
  const a = tri(x * 1.5 + z * 1.3 + y * .8 + .35 * tri(z * 1.1 - x * .7)), b = tri(z * 2.3 - x * 1.1 + y * 1.7 + .3 * tri(x * 1.3)), c = tri(y * 2.6 + z * 1.7 + x * 2.1), d = tri(z * 4.3 + x * 3.4 - y * 2.6);
  o[k] = a * .5 + c * .42 + d * .08; o[k + 1] = b * .82 + d * .18; o[k + 2] = a * .4 - b * .38 + c * .22;
}
const cache = new Map();
// 每款车只算一次：噪声、焊接分组、三角形所属零件、合并网格中各顶点所属零件
function prep(spec, g, u) {
  if (cache.has(spec.id)) return cache.get(spec.id); const B = g.B, S = spec.shape, L = spec.L, geo = g.body, P = geo.attributes.position.array, Q = geo.attributes.aQ.array, I = geo.index.array, n = P.length / 3, o = {};
  const nz = o.noise = new Float32Array(n * 3), map = new Map(); for (let i = 0; i < n; i++) { crease(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], nz, i * 3); const k = Math.round(P[i * 3] * 2000) + ',' + Math.round(P[i * 3 + 1] * 2000) + ',' + Math.round(P[i * 3 + 2] * 2000), a = map.get(k); if (a) a.push(i); else map.set(k, [i]); } o.weld = [...map.values()].filter((a) => a.length > 1).map((a) => Uint32Array.from(a));
  const D = u.uDoor.value, bf = Math.min(.66, B.af - B.Rf + .03), br = L - Math.min(.64, L - B.ar - B.Rr + .03), lists = Array.from({ length: 10 }, () => []);
  for (let i = 0; i < I.length; i += 3) { const a = I[i], b = I[i + 1], c = I[i + 2], d = (Q[a * 2] + Q[b * 2] + Q[c * 2]) / 3, v = (Q[a * 2 + 1] + Q[b * 2 + 1] + Q[c * 2 + 1]) / 3, x = P[a * 3] + P[b * 3] + P[c * 3], y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3; let k = 9;
    if (v < 3.3 && (d < bf && v < 3 || d < B.af - B.Rf * .45 && y < B.rf + B.Rf * .85)) k = PART.fb; else if (v < 3.3 && (d > br && v < 3 || d > B.ar + B.Rr * .45 && y < B.rr + B.Rr * .85)) k = PART.rb; else if (v > 4.75 && d > .29 && d < B.cowl - .015) k = PART.hood; else if (!S.box && v > 4.75 && d > B.deck + .01 && d < L - .035) k = PART.trunk; else if (v > 1.17 && v < 4 && d > D.x + .01 && d < D.y - .01) k = x < 0 ? PART.dl : PART.dr; lists[k].push(a, b, c); }
  o.idx = lists.map((l) => Uint32Array.from(l)); const [mx, my, mz] = g.mir, [tY, tz] = g.wingAt;
  o.own = (geom) => { const p = geom.attributes.position.array, r = new Uint8Array(p.length / 3).fill(255); for (let i = 0; i < r.length; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], d = z + B.z0; if (Math.abs(x) > mx - .035 && Math.abs(z - mz) < .2 && y > my - .1) r[i] = x < 0 ? PART.ml : PART.mr; else if (S.wing >= 3 && y > tY + .015 && z > tz - .62) r[i] = PART.wing; else if (y < .72 && d < (S.box ? .1 : .4) || d < B.af - B.Rf * .4 && y < B.rf + B.Rf * .9) r[i] = PART.fb; else if (y < (S.box ? .72 : .42) && d > L - .42 || d > B.ar + B.Rr * .4 && y < B.rr + B.Rr * .9) r[i] = PART.rb; } return r; };
  // 车壳里的骨架：防撞梁、散热器、发动机 / 电池、避震塔，零件掉落后才看得见
  const box = [], add = (c, x, y, z, w, h, d, rx = 0) => { const q = new THREE.BoxGeometry(w, h, d); if (rx) q.rotateX(rx); q.translate(x, y, z); const k = q.attributes.position.count, C = new THREE.Color(c), a = new Float32Array(k * 3); for (let i = 0; i < k; i++) a.set([C.r, C.g, C.b], i * 3); q.setAttribute('color', new THREE.BufferAttribute(a, 3)); box.push(q); }, hw = B.hw, Z = -B.z0, y0 = B.sill(.3), hy = B.top(.5), zr = L - B.z0;
  add(0x6f7478, 0, lerp(y0, hy, .52), Z + .2, hw * 1.5, .11, .07); add(0x55595d, 0, lerp(y0, hy, .2), Z + .22, hw * 1.35, .07, .06); for (const s of [1, -1]) { add(0x4b4f53, s * hw * .5, lerp(y0, hy, .5), Z + .5, .09, .13, .6); add(0x3a3d40, s * hw * .62, hy - .12, Z + B.af, .24, .16, .3); add(0x4b4f53, s * hw * .5, lerp(y0, hy, .5), zr - .34, .09, .12, .5); }
  add(0x23272a, 0, lerp(y0, hy, .42), Z + .32, hw * 1.05, (hy - y0) * .62, .045); const front = spec.cyl && !S.mid && spec.id !== 'r', ez = front ? Z + B.af - .05 : Z + .62; if (front) { const v8 = spec.cyl >= 8; add(0x3b3f43, 0, hy - .30, ez, v8 ? .62 : .46, .3, .56); add(0x7d1a16, v8 ? -.18 : 0, hy - .135, ez, v8 ? .2 : .3, .06, .5); if (v8) add(0x7d1a16, .18, hy - .135, ez, .2, .06, .5); add(0x17191b, -.45 * hw, hy - .2, ez + .1, .3, .2, .34); add(0x8d9296, .5 * hw, hy - .22, ez - .1, .16, .18, .26); add(0x202326, 0, hy - .16, ez - .38, .5, .05, .1); } else { add(0x1b1e21, 0, hy - .26, ez, hw * 1.05, .2, .62); add(spec.cyl ? 0x2a2d30 : 0xd9760a, .2, hy - .15, ez + .12, .34, .05, .22); }
  add(0x6f7478, 0, lerp(B.sill(L), B.top(L), .5), zr - .16, hw * 1.45, .11, .07); add(0x5b5f63, 0, B.sill(L) + .13, zr - .4, hw * .9, .16, .26); add(0x141618, 0, y0 + .03, Z + B.af * .55, hw * 1.5, .03, B.af * .9); add(0x141618, 0, B.sill(L) + .02, zr - (L - B.ar) * .55, hw * 1.4, .03, (L - B.ar) * .8);
  o.under = mergeBoxes(box); o.bf = bf; o.br = br; cache.set(spec.id, o); return o;
}
const UM = () => UM.m ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .45, side: THREE.DoubleSide });

export class CarDamage {
  constructor(model, crush) {
    this.m = model; this.c = crush; const g = model.g, src = g.body, G = this.geo = new THREE.BufferGeometry(); this.p = prep(model.spec, g, model.u); const n = src.attributes.position.count; G.setAttribute('position', new THREE.BufferAttribute(src.attributes.position.array.slice(), 3).setUsage(THREE.DynamicDrawUsage)); G.setAttribute('normal', new THREE.BufferAttribute(src.attributes.normal.array.slice(), 3).setUsage(THREE.DynamicDrawUsage)); for (const k of ['aQ', 'aP0', 'aN0']) G.setAttribute(k, src.attributes[k]); G.setAttribute('aW', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage)); G.boundingSphere = src.boundingSphere?.clone() || new THREE.Sphere(new THREE.Vector3(0, .7, 0), 3.4);
    // 其余合并网格各自复制一份
    this.sub = [['trimP', 1], ['plastic', 1], ['chrome', 1], ['inner', 0]].map(([k, own]) => { const o = model[k], q = o.geometry, h = q.clone(); h.attributes.position.setUsage(THREE.DynamicDrawUsage); const e = { k, o, src: q, geo: h, own: null }; if (own && q.index) { const w = this.p.own(q), I = q.index.array; e.own = new Uint8Array(I.length / 3); for (let i = 0; i < I.length; i += 3) { const a = w[I[i]]; e.own[i / 3] = a === w[I[i + 1]] && a === w[I[i + 2]] ? a : 255; } } return e; }); this.under = new THREE.Mesh(this.p.under.clone(), UM()); this.under.castShadow = false; this.under.receiveShadow = true; this.under.visible = false; model.shell.add(this.under); this.loose = []; this.st = new Uint8Array(9); this.key = ''; this.at = -1; this.on = false; this.off = [0, 0, 0]; this.wh = Array.from({ length: 4 }, () => [0, 0, 0]); this.plate = [model.pf.position.clone(), model.pr.position.clone()];
  }
  attach() { const m = this.m; if (this.on) return; this.on = true; m.body.geometry = m.glass.geometry = this.geo; for (const s of this.sub) s.o.geometry = s.geo; }
  // 重建形变；返回耗时级别的工作量由调用方节流
  rebuild() {
    this.attach(); const c = this.c, m = this.m, B = m.g.B, z0 = B.z0, G = this.geo, S = m.g.body.attributes.position.array, P = G.attributes.position.array, W = G.attributes.aW.array, N = this.p.noise, o = this.off;
    for (let i = 0, k = 0; k < S.length; i++, k += 3) { c.field(S[k], S[k + 1], S[k + 2] + z0, o, N[k], N[k + 1], N[k + 2]); P[k] = S[k] + o[0]; P[k + 1] = Math.max(.05, S[k + 1] + o[1]); P[k + 2] = S[k + 2] + o[2]; W[i] = o[3]; }
    const ix = G.index; G.index = m.g.body.index; G.computeVertexNormals(); G.index = ix; /* 法线始终按完整车身计算：首次重建时还没有索引，松脱件也不在主索引里 */ const nr = G.attributes.normal.array; for (const a of this.p.weld) { let x = 0, y = 0, z = 0; for (let j = 0; j < a.length; j++) { const q = a[j] * 3; x += nr[q]; y += nr[q + 1]; z += nr[q + 2]; } const l = Math.hypot(x, y, z) || 1; for (let j = 0; j < a.length; j++) { const q = a[j] * 3; nr[q] = x / l; nr[q + 1] = y / l; nr[q + 2] = z / l; } } for (const k of ['position', 'normal', 'aW']) G.attributes[k].needsUpdate = true;
    for (const s of this.sub) { const a = s.src.attributes.position.array, b = s.geo.attributes.position.array; for (let k = 0; k < a.length; k += 3) { c.field(a[k], a[k + 1], a[k + 2] + z0, o); b[k] = a[k] + o[0]; b[k + 1] = a[k + 1] + o[1]; b[k + 2] = a[k + 2] + o[2]; } s.geo.attributes.position.needsUpdate = true; }
    { const a = this.p.under.attributes.position.array, q = this.under.geometry.attributes.position, b = q.array; for (let k = 0; k < a.length; k += 3) { c.field(a[k], a[k + 1], a[k + 2] + z0, o); b[k] = a[k] + o[0]; b[k + 1] = a[k + 1]; b[k + 2] = a[k + 2] + o[2] * .96; } q.needsUpdate = true; }
    [m.pf, m.pr].forEach((q, i) => { const p = this.plate[i]; c.field(p.x, p.y, p.z + z0, o); q.position.set(p.x + o[0], p.y + o[1], p.z + o[2] + (i ? .012 : -.012)); q.visible = !c.part[i] && !(i === 0 && m.noPlate); });
    for (let i = 0; i < 4; i++) { const w = this.wh[i]; c.field(m.wx[i], .34, m.wz[i] + z0, o); w[0] = clamp(o[0] * .8, -.22, .22); w[1] = clamp(o[2] * .95, -.34, .34); w[2] = c.wd[i] * (i % 2 ? -1 : 1) * .2; }
    const u = m.u; u.uBk.value.set(c.glass[0], c.glass[1], c.glass[2], c.glass[3]); u.uLt.value.set(c.glass[4], c.glass[5], c.glass[6], c.glass[7]); this.parts(); m.wheels.forEach((w, i) => { w.ty.visible = w.ri.visible = !c.off[i]; });
  }
  // 按零件状态重分配索引；松脱件用独立网格（共享顶点）以便绕铰链摆动
  parts() {
    const c = this.c, key = c.part.join(''); if (key === this.key) return; this.key = key; const I = this.p.idx, keep = [I[9]]; for (let k = 0; k < 6; k++) if (!c.part[k]) keep.push(I[k]); let n = 0; for (const a of keep) n += a.length; const out = new Uint32Array(n); n = 0; for (const a of keep) { out.set(a, n); n += a.length; } this.geo.setIndex(new THREE.BufferAttribute(out, 1));
    for (const s of this.sub) if (s.own) { const I2 = s.src.index.array, o = []; for (let i = 0; i < s.own.length; i++) if (!(s.own[i] < 9 && c.part[s.own[i]] === 2)) o.push(I2[i * 3], I2[i * 3 + 1], I2[i * 3 + 2]); s.geo.setIndex(o); }
    for (let k = 0; k < 6; k++) { let L = this.loose[k]; if (c.part[k] === 1 && !L && I[k].length) { const q = new THREE.BufferGeometry(); for (const [a, v] of Object.entries(this.geo.attributes)) q.setAttribute(a, v); q.setIndex(new THREE.BufferAttribute(I[k], 1)); q.boundingSphere = this.geo.boundingSphere; const o = new THREE.Mesh(q, this.m.matBody), h = new THREE.Group(), p = this.hinge(k); o.castShadow = o.receiveShadow = true; o.position.set(-p[0], -p[1], -p[2]); h.position.set(...p); h.add(o); this.m.shell.add(h); this.loose[k] = { h, a: 0, w: 0, q, k }; } else if (c.part[k] !== 1 && L) { L.h.removeFromParent(); L.q.dispose(); this.loose[k] = null; } }
    this.under.visible = c.part[0] + c.part[1] + c.part[2] + c.part[3] > 0;
  }
  hinge(k) { const B = this.m.g.B, D = this.m.u.uDoor.value, z0 = B.z0; if (k === PART.hood) return [0, B.hoodT - .02, B.cowl - z0]; if (k === PART.trunk) return [0, B.deckT, B.deck - z0]; if (k === PART.dl) return [-B.hw * .96, .6, D.x - z0]; if (k === PART.dr) return [B.hw * .96, .6, D.x - z0]; if (k === PART.fb) return [-B.hw * .8, .45, .3 - z0]; return [B.hw * .8, .45, this.m.spec.L - .3 - z0]; }
  // 松脱件摆动：v 车速，ax/az 车身系加速度
  swing(dt, v, ax, az, t) {
    for (const L of this.loose) { if (!L) continue; const k = L.k, h = L.h.rotation, fl = Math.sin(t * 23 + k) * Math.sin(t * 9.1) * Math.min(1, v / 22); let goal = 0;
      if (k === PART.hood) { goal = .1 + Math.min(.95, v * v / 1500) + fl * .07; L.a += (goal - L.a) * Math.min(1, dt * 7); h.x = L.a; } else if (k === PART.trunk) { goal = .22 + fl * .1 + clamp(-az * .02, 0, .5); L.a += (goal - L.a) * Math.min(1, dt * 6); h.x = -L.a; }
      else if (k === PART.dl || k === PART.dr) { const s = k === PART.dl ? -1 : 1; L.w += ((.2 - L.a) * 14 + (-ax * s) * .9 - az * .5 - v * .25 * L.a - L.w * 3) * dt; L.a = clamp(L.a + L.w * dt, .03, 1.15); if (L.a <= .031 || L.a >= 1.149) L.w *= -.35; h.y = L.a * s; } else { const s = k === PART.fb ? 1 : -1; goal = .13 + fl * .05; L.a += (goal - L.a) * Math.min(1, dt * 9); h.z = -L.a * s; h.y = .05 * s + fl * .02; } }
  }
  // 把零件从车上取下，生成可独立运动的网格（局部坐标以自身中心为原点）
  shed(k) {
    const V = [], N = [], Q = [], P0 = [], N0 = [], W = [], src = [], G = this.geo, body = k < 6; const out = new THREE.BufferGeometry(); let mat = this.m.matBody;
    if (body) { const I = this.p.idx[k]; if (!I.length) return null; const mp = new Map(), idx = []; const A = G.attributes, get = (a, i, s, o) => { for (let j = 0; j < s; j++) o.push(a.array[i * s + j]); }; for (const i of I) { let j = mp.get(i); if (j === undefined) { j = mp.size; mp.set(i, j); get(A.position, i, 3, V); get(A.normal, i, 3, N); get(A.aQ, i, 2, Q); get(A.aP0, i, 3, P0); get(A.aN0, i, 3, N0); get(A.aW, i, 1, W); } idx.push(j); } out.setIndex(idx); out.setAttribute('aQ', new THREE.Float32BufferAttribute(Q, 2)); out.setAttribute('aP0', new THREE.Float32BufferAttribute(P0, 3)); out.setAttribute('aN0', new THREE.Float32BufferAttribute(N0, 3)); out.setAttribute('aW', new THREE.Float32BufferAttribute(W, 1)); }
    else { const s = this.sub.find((q) => q.k !== 'chrome' && q.own?.includes(k)); if (!s) return null; const a = s.src.attributes, I = s.src.index.array, mp = new Map(), idx = []; for (let i = 0; i < I.length; i += 3) { if (s.own[i / 3] !== k) continue; for (let e = 0; e < 3; e++) { const v = I[i + e]; let j = mp.get(v); if (j === undefined) { j = mp.size; mp.set(v, j); for (let q = 0; q < 3; q++) { V.push(a.position.array[v * 3 + q]); N.push(a.normal.array[v * 3 + q]); } } idx.push(j); } } if (!idx.length) return null; out.setIndex(idx); mat = s.o.material; }
    const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < V.length; i++) { const j = i % 3; if (V[i] < lo[j]) lo[j] = V[i]; if (V[i] > hi[j]) hi[j] = V[i]; } const c = lo.map((v, i) => (v + hi[i]) / 2); for (let i = 0; i < V.length; i++) V[i] -= c[i % 3]; out.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); out.computeBoundingSphere(); return { geo: out, mat, c, h: lo.map((v, i) => Math.max(.02, (hi[i] - v) / 2)) };
  }
  // 恢复原样
  heal() { if (!this.on) return; const m = this.m; this.on = false; this.key = ''; m.lodG = null; m.body.geometry = m.glass.geometry = m.g.body; for (const s of this.sub) s.o.geometry = s.src; this.under.visible = false; this.loose.forEach((L) => { L?.h.removeFromParent(); L?.q.dispose(); }); this.loose = []; [m.pf, m.pr].forEach((q, i) => { q.position.copy(this.plate[i]); q.visible = !(i === 0 && m.noPlate); }); this.wh.forEach((w) => w.fill(0)); m.u.uBk.value.set(0, 0, 0, 0); m.u.uLt.value.set(0, 0, 0, 0); m.wheels.forEach((w) => { w.ty.visible = w.ri.visible = true; w.w.position.x = w.x0; w.w.position.z = w.z0; w.w.rotation.z = 0; }); }
  dispose() { this.geo.dispose(); for (const s of this.sub) s.geo.dispose(); this.under.geometry.dispose(); this.loose.forEach((L) => L?.q.dispose()); }
}
