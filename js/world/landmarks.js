// 地标：旧石城堡、天文台、灯塔、古堡遗迹、风语岛风机、港口、摩天轮、热气球、帆船
import * as THREE from 'three';
import { G, hook } from '../core/shared.js';
import { P, LANDMARKS, COAST, LAKE_Y } from './layout.js';
import { mergeBoxes } from './roads.js';
import { rng, fbm, smooth } from '../core/noise.js';

class Kit { // 顶点色几何收集器
  constructor() { this.l = []; this.M = new THREE.Matrix4(); }
  at(x, y, z, rot = 0, s = 1) { this.M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(s, s, s)); return this; }
  add(g, c) { if (g.index === null) { /* ok */ } const n = g.attributes.position.count, a = new Float32Array(n * 3), k = new THREE.Color(c); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.applyMatrix4(this.M); this.l.push(g); return this; }
  box(x, y, z, w, h, d, c, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y + h / 2, z); return this.add(g, c); }
  cyl(x, y, z, r0, r1, h, c, sg = 16) { const g = new THREE.CylinderGeometry(r1, r0, h, sg); g.translate(x, y + h / 2, z); return this.add(g, c); }
  beam(a, b, r, c) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, 6); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return this.add(g, c); }
  battl(x, y, z, r, c, n = 12, s = 1.1) { for (let i = 0; i < n; i++) { const a = i / n * 6.2832; this.box(x + Math.cos(a) * r, y, z + Math.sin(a) * r, s, 1.3, s * .8, c, -a); } return this; }
  mesh(mat) { const m = new THREE.Mesh(mergeBoxes(this.l), mat); m.castShadow = m.receiveShadow = true; return m; }
}
const stoneFx = { vpars: 'varying vec3 vWP;', vertex: { begin_vertex: 'vec3 transformed = position; vWP = ( modelMatrix * vec4( position, 1. ) ).xyz;' }, fpars: 'varying vec3 vWP; uniform float uWet, uSnow;', fragment: { map_fragment: 'vec4 n = texture2D( uNoise, ( vWP.xz + vWP.y ) / 13. ), n2 = texture2D( uNoise, vec2( vWP.x + vWP.z, vWP.y ) / 4. ); float row = fract( vWP.y / .55 ); float col = fract( ( vWP.x + vWP.z ) / 1.1 + .5 * mod( floor( vWP.y / .55 ), 2. ) ); float D = length( vWP - cameraPosition ); diffuseColor.rgb *= ( .7 + .6 * n.r ) * ( .8 + .4 * n2.g ) * mix( 1., .72 + .28 * smoothstep( 0., .1, row ) * smoothstep( 0., .06, col ), 1. - smoothstep( 30., 140., D ) ); diffuseColor.rgb *= 1. - .3 * uWet;' } };
const LM = Object.fromEntries(LANDMARKS.map((l) => [l.id, l.p]));

export class Landmarks {
  constructor(W, ground, scene) {
    this.scene = scene; this.anim = []; const R = rng(404), T = (x, z) => ground.terrain(x, z); this.beacons = [];
    const std = this.std = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, metalness: .05 }), stone = hook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), { key: 'stone', ...stoneFx }), metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .4, metalness: .6 });
    this.lit = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, emissive: 0xffffff, emissiveIntensity: 0 }); hook(this.lit, { key: 'lit', fragment: { emissivemap_fragment: 'totalEmissiveRadiance *= diffuseColor.rgb;' } });
    const add = (k, m) => { const q = k.mesh(m); q.matrixAutoUpdate = false; scene.add(q); return q; };
    headlands(scene,stone,std);
    // ---- 旧石城堡 ----
    { const k = new Kit(), cx = LM.castle[0] + 14, cz = LM.castle[1] - 14, base = Math.min(...[[-40, -40], [40, -40], [40, 40], [-40, 40], [0, 0]].map(([a, b]) => T(cx + a, cz + b))) - 1, y = T(cx, cz) - .3, C = 0x9b8d78, C2 = 0x8a7c69, RF = 0x4a4f58; k.at(cx, 0, cz, .35);
      const N = 6, rad = 43, pt = Array.from({ length: N }, (_, i) => [Math.cos(i / N * 6.2832) * rad, Math.sin(i / N * 6.2832) * rad]);
      pt.forEach((p, i) => { const q = pt[(i + 1) % N], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), a = Math.atan2(dz, dx); k.cyl(p[0], base - 4, p[1], 5.6, 5, y - base + 21, C); k.cyl(p[0], y + 17, p[1], 5.7, 5.7, 1.2, C2); k.battl(p[0], y + 18.2, p[1], 5.2, C); if (i % 2) k.add(new THREE.ConeGeometry(5.2, 8, 16).translate(p[0], y + 22.5, p[1]), RF);
        const seg = (t0, t1, h0, h1) => { const m = (t0 + t1) / 2; k.box(p[0] + dx * m, h0, p[1] + dz * m, l * (t1 - t0), h1 - h0, 2.6, C, -a); }; if (i === 1) { seg(0, .41, base - 3, y + 11); seg(.59, 1, base - 3, y + 11); seg(.41, .59, y + 6, y + 14); k.box(p[0] + dx * .38, base - 3, p[1] + dz * .38, 5, y - base + 18, 6, C2, -a); k.box(p[0] + dx * .62, base - 3, p[1] + dz * .62, 5, y - base + 18, 6, C2, -a); } else seg(0, 1, base - 3, y + 11);
        for (let s = .1; s < .92; s += 2.6 / l) if (!(i === 1 && s > .33 && s < .67)) k.box(p[0] + dx * s, y + 11, p[1] + dz * s, 1.3, 1.2, .7, C, -a); });
      k.box(0, base, -4, 24, y - base + 26, 19, C); for (const [a, b] of [[-12, -13.5], [12, -13.5], [12, 5.5], [-12, 5.5]]) { k.cyl(a, base, b, 3.4, 3.2, y - base + 33, C2, 14); k.cyl(a, y + 32, b, 3.9, 3.9, 1, C); k.add(new THREE.ConeGeometry(4, 9, 14).translate(a, y + 37.4, b), RF); } for (let a = -10; a <= 10; a += 2.5) { k.box(a, y + 26, -13.2, 1.2, 1.2, .7, C); k.box(a, y + 26, 5.2, 1.2, 1.2, .7, C); } k.box(19, y - 1, 6, 11, 9, 16, C2); k.box(-20, y - 1, 4, 9, 7.5, 18, C); k.cyl(4, y + 26, -4, 2.8, 2.6, 16, C2); k.add(new THREE.ConeGeometry(3.3, 7.5, 14).translate(4, y + 45.6, -4), RF);
      for (let j = 0; j < 3; j++) for (let a = -8; a <= 8; a += 4) { k.box(a, y + 7 + j * 6.5, 5.55, 1.1, 2.4, .2, 0x14161a); k.box(a, y + 7 + j * 6.5, -13.55, 1.1, 2.4, .2, 0x14161a); } add(k, stone);
      const ca = Math.cos(-.35), sa = Math.sin(-.35); const w = (a, b) => [cx + a * ca - b * sa, cz + a * sa + b * ca]; pt.forEach((p, i) => { const q = pt[(i + 1) % N], c = w(p[0], p[1]); ground.addBox(c[0], c[1], 9, 9, 0, y - 6, 26); const f = (t0, t1) => { const m = (t0 + t1) / 2, e = w(p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m), g = w(q[0], q[1]); ground.addBox(e[0], e[1], rad * (t1 - t0), 3, Math.atan2(g[1] - c[1], g[0] - c[0]), y - 6, 18); }; if (i === 1) { f(0, .41); f(.59, 1); } else f(0, 1); }); const kp = w(0, -4); ground.addBox(kp[0], kp[1], 28, 24, -.35, y - 5, 32); }
    // ---- 古堡遗迹 ----
    { const k = new Kit(), [cx, cz] = LM.ruin; const C = 0x877a68; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.2832, r = 26, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = T(x, z) - 1.5, h = 3 + R() * 11; k.at(x, y, z, -a + 1.57); if (i % 3 === 0) { k.cyl(0, 0, 0, 4.4, 4, h + 8, C, 14); for (let q = 0; q < 6; q++) if (R() < .6) { const b = q / 6 * 6.28; k.box(Math.cos(b) * 3.4, h + 8, Math.sin(b) * 3.4, 1.4, 1 + R() * 2.4, 1.1, C, -b); } ground.addBox(x, z, 7.6, 7.6, 0, y, h + 8); } else { let ox = -8; while (ox < 8) { const w = 2 + R() * 3; k.box(ox + w / 2, 0, 0, w, h * (.35 + R() * .75), 1.9, C); ox += w; } ground.addBox(x, z, 16, 2.4, a - 1.57, y, 5); } } for (let i = 0; i < 26; i++) { const a = R() * 6.28, r = R() * 36, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; k.at(x, T(x, z) - .4, z, R() * 6); k.box(0, 0, 0, .8 + R() * 1.6, .5 + R() * 1.1, .7 + R(), C); } add(k, stone); }
    // ---- 天文台 ----
    { const k = new Kit(), [cx, cz] = LM.obs, y = T(cx, cz) - .5, W0 = 0xe6e8ea; k.at(cx, y, cz, .5); k.cyl(0, -3, 0, 12.5, 12.5, 14, W0, 36); k.cyl(0, 11, 0, 13, 13, .8, 0x7c858c, 36); k.box(-21, -3, 4, 26, 11, 13, 0xd6d3cb); k.box(-21, 8, 4, 27, .6, 14, 0x70777d); k.cyl(-33, -3, 4, 6, 6, 14.5, W0, 24); k.cyl(18, -3, -12, 5, 5, 11, W0, 24); k.box(-21, 2, 10.6, 22, 3, .2, 0x182028); k.cyl(0, -2.6, 0, 20, 20, 2.5, 0xb9b4a8, 40); add(k, std);
      const d = new Kit(); d.at(cx, y, cz, .5); const dome = (x, yy, z, r) => { d.add(new THREE.SphereGeometry(r, 36, 14, .22, 6.2832 - .44, 0, Math.PI / 2).translate(x, yy, z), 0xf2f4f6); d.add(new THREE.SphereGeometry(r * .97, 12, 14, -.22, .44, 0, Math.PI / 2).translate(x, yy, z), 0x0d1116); }; dome(0, 11.8, 0, 12.2); dome(-33, 11.5, 4, 5.9); dome(18, 8, -12, 4.9); const m = add(d, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .28, metalness: .35, side: THREE.DoubleSide })); ground.addBox(cx, cz, 25, 25, 0, y - 3, 20); const c = Math.cos(-.5), s = Math.sin(-.5); ground.addBox(cx - 21 * c - 4 * s, cz - 21 * s + 4 * c, 30, 13, -.5, y - 3, 12); }
    // ---- 灯塔 ×2 ----
    for (const [x, z, h, s] of [[LM.light[0] + 6, LM.light[1] + 6, 34, 0], [LM.windy[0] + 210, LM.windy[1] + 160, 24, 1]]) { const k = new Kit(), y = T(x, z) - 1; k.at(x, y, z); const n = 6; for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; k.cyl(0, t0 * h, 0, 4.4 - 1.7 * t0, 4.4 - 1.7 * t1, h / n + .01, i % 2 ? 0xc8362c : 0xf0eee8, 24); } k.cyl(0, h, 0, 3.9, 3.9, .5, 0x3b4046, 24); k.cyl(0, h + 3.3, 0, 2.4, .2, 2.4, 0xb52f27, 20); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; k.box(Math.cos(a) * 2.05, h + .5, Math.sin(a) * 2.05, .12, 2.9, .12, 0x30343a); k.box(Math.cos(a) * 3.7, h + .5, Math.sin(a) * 3.7, .07, 1.1, .07, 0x30343a); } k.box(10, 0, 3, 9, 4.6, 7, 0xe9e4d8); k.box(10, 4.6, 3, 10, .7, 8, 0x8f3a2c); add(k, std); ground.addBox(x, z, 8, 8, 0, y, h); const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.4, 14), new THREE.MeshBasicMaterial({ color: 0xffe9b0 })); lamp.position.set(x, y + h + 1.9, z); scene.add(lamp); const bg = new THREE.ConeGeometry(26, 420, 24, 1, true).translate(0, -210, 0).rotateZ(Math.PI / 2); const beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: { ...G }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float vX; void main(){ vX = length( position ) / 420.; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: 'varying float vX; uniform float uNight; void main(){ gl_FragColor = vec4( vec3( 1., .9, .65 ) * .09 * uNight * pow( 1. - vX, 2. ), 1. ); }' })); beam.position.copy(lamp.position); scene.add(beam); this.anim.push((t, n) => { beam.rotation.y = t * .55 + s * 2; beam.visible = n > .05; lamp.material.color.setRGB(1.2 + n * 14, 1.1 + n * 12, .8 + n * 8); }); }
    // ---- 风力发电机：轮毂 80m，叶片 44m ----
    { const pts = [[LM.windy[0] - 20, LM.windy[1] - 60], [LM.windy[0] + 80, LM.windy[1] + 40], [LM.windy[0] - 60, LM.windy[1] + 60], ...[[1470, 400], [1520, 412], [1430, 422], [1550, 386]].map(([a, b]) => P(a, b))]; const k = new Kit(); const bl = new THREE.BufferGeometry(); { const kk = new Kit(); for (let i = 0; i < 3; i++) { const g = new THREE.BoxGeometry(2.6, 43, .4, 1, 6); const p = g.attributes.position; for (let v = 0; v < p.count; v++) { const t = (p.getY(v) + 21.5) / 43; p.setX(v, p.getX(v) * (t < .08 ? .5 : 1.15 - t) + t * .4); p.setZ(v, p.getZ(v) * (1.2 - t)); } g.translate(0, 23, 0); g.rotateZ(i / 3 * 6.2832); kk.add(g, 0xf0f2f3); } kk.add(new THREE.SphereGeometry(1.9, 14, 10), 0xe2e5e7); this.bladeGeo = mergeBoxes(kk.l); } for (const [x, z] of pts) { const y = T(x, z); if (y < 4) continue; k.at(x, y - 1, z); k.cyl(0, 0, 0, 2.2, 1.35, 80, 0xeef0f1, 20); k.box(0, 79, -1.5, 3.4, 3.4, 9, 0xe4e7e9); ground.addBox(x, z, 4, 4, 0, y - 2, 60); const b = new THREE.Mesh(this.bladeGeo, std); b.position.set(x, y + 79.6, z + 4.4); b.castShadow = true; scene.add(b); const sp = .9 + R() * .5, o = R() * 6; this.anim.push((t) => { b.rotation.z = t * sp + o; }); this.beacons.push([x, y + 82.5, z]); } add(k, std); }
    // ---- 港口：龙门吊、集装箱、栈桥、游艇 ----
    { const k = new Kit(), cs = [0xb5442e, 0x2f5f93, 0x3e7c4f, 0xc98a2b, 0x7e8488, 0x5b3f7a]; const Y = 3.75; const near = (x, z, m) => { const q = ground.road(x, z); return q.road && q.d < m; };
      for (const [px, py, rot] of [[1066, 963, 0], [1094, 968, 0], [1000, 925, 1.2]]) { const [x, z] = P(px, py); if (near(x, z, 14)) continue; k.at(x, T(x, z), z, rot); const c = 0xd9642b; for (const a of [-9, 9]) for (const b of [-13, 13]) k.box(a, 0, b, 1.3, 36, 1.3, c); k.box(0, 34, 0, 20, 2, 2, c); for (const a of [-9, 9]) k.box(a, 36, 6, 1.6, 2.4, 62, c); k.box(0, 38, -8, 9, 5, 8, 0xe9eaec); k.beam([-9, 36, 13], [0, 56, -2], .35, c); k.beam([9, 36, 13], [0, 56, -2], .35, c); k.beam([0, 56, -2], [0, 38, 34], .22, c); for (const a of [-9, 9]) for (const b of [-13, 13]) ground.addBox(x + a * Math.cos(-rot) - b * Math.sin(-rot), z + a * Math.sin(-rot) + b * Math.cos(-rot), 1.6, 1.6, 0, 0, 40); }
      for (let i = 0; i < 90; i++) { const [x, z] = P(985 + R() * 140, 915 + R() * 60); if (T(x, z) < 3.4 || near(x, z, 9) || (ground.boxesNear(x, z) || []).some((b) => Math.hypot(b.x - x, b.z - z) < b.r + 8)) continue; const rot = .12, y = T(x, z), n = 1 + (R() * 3 | 0); k.at(x, y, z, rot); for (let q = 0; q < n; q++) k.box(0, q * 2.62, 0, 12.19, 2.59, 2.44, cs[R() * 6 | 0]); ground.addBox(x, z, 12.2, 2.5, -rot, y, n * 2.6); }
      // 木栈桥（沿港湾内侧）
      this.boats = []; for (let i = 0; i < 9; i++) { const [x, z] = P(1035 + i * 26, 850 + Math.max(0, i - 2) * 4.6); k.at(x, 0, z + 8, 0); k.box(0, 2.6, 26, 3.4, .35, 62, 0x7b6148); for (let q = -2; q < 56; q += 8) for (const s of [-1.5, 1.5]) k.cyl(s, -8, q, .2, .2, 11, 0x5a4634, 6); for (let q = 0; q < 6; q++) for (const s of [-1, 1]) if (R() < .72) this.boats.push([x + s * (6 + R() * 1.5), z + 14 + q * 9, s > 0 ? 1.57 : -1.57, 0]); }
      add(k, std); }
    this.makeBoats(R, ground);
    // ---- 摩天轮（高 62m）----
    { const [x, z] = P(715, 918), y = T(x, z), r = 28, hub = y + 33; const k = new Kit(); k.at(x, y - 1, z, .2); for (const s of [-1, 1]) { k.beam([-13, 0, s * 4.5], [0, 34, s * 2], .55, 0xe9ecef); k.beam([13, 0, s * 4.5], [0, 34, s * 2], .55, 0xe9ecef); } k.box(0, 0, 0, 34, 1.4, 14, 0x9a948a); add(k, std); const w = new Kit(); for (const s of [-1.5, 1.5]) for (let i = 0; i < 28; i++) { const a = i / 28 * 6.2832, b = (i + 1) / 28 * 6.2832; w.beam([Math.cos(a) * r, Math.sin(a) * r, s], [Math.cos(b) * r, Math.sin(b) * r, s], .16, 0xffffff); if (i % 2 === 0) w.beam([0, 0, s * .7], [Math.cos(a) * r, Math.sin(a) * r, s], .07, 0xdfe6ec); } const wm = w.mesh(this.lit); wm.position.set(x, hub, z); wm.rotation.y = .2; scene.add(wm); const cab = new Kit(); cab.box(0, -2.9, 0, 2, 2.3, 1.9, 0xff7a3c); cab.box(0, -2.2, 0, 2.05, 1.1, 1.95, 0x1b2733); const cg = mergeBoxes(cab.l), ci = new THREE.InstancedMesh(cg, std, 28); ci.frustumCulled = false; scene.add(ci); const M = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .2), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(); this.anim.push((t, n, cam) => { if (Math.hypot(cam.x - x, cam.z - z) > 3500) return; const o = t * .05; wm.rotation.z = o; for (let i = 0; i < 28; i++) { const a = i / 28 * 6.2832 + o; p.set(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(q).add(wm.position); ci.setMatrixAt(i, M.compose(p, q, one)); } ci.instanceMatrix.needsUpdate = true; }); ground.addBox(x, z, 34, 14, -.2, y - 2, 6); }
    // ---- 热气球 ----
    { const pal = [[0xff6b35, 0xffd23f], [0x2ec4b6, 0xffffff], [0xe63946, 0xf1faee], [0x7b2cbf, 0xffb703], [0x0077b6, 0x90e0ef], [0xf72585, 0x3a0ca3]]; for (let i = 0; i < 11; i++) { const c = pal[i % 6], [x, z] = P(520 + R() * 800, 250 + R() * 600), y = 190 + R() * 330; const pts = []; for (let j = 0; j <= 18; j++) { const t = j / 18, a = t * 2.55; pts.push(new THREE.Vector2(Math.max(.02, j === 18 ? 1.6 : Math.sin(a) * 8.6 * (a > 1.57 ? 1 - (a - 1.57) * .1 : 1)), Math.cos(a) * 9.4 - (t > .8 ? (t - .8) * 7 : 0))); } const g = new THREE.LatheGeometry(pts, 24); const col = new Float32Array(g.attributes.position.count * 3), a = new THREE.Color(c[0]), b = new THREE.Color(c[1]); for (let v = 0; v < g.attributes.position.count; v++) { const s = Math.floor(v / 19), k = (Math.floor(s / 2) + (Math.floor((v % 19) / 6))) % 2 ? a : b; col[v * 3] = k.r; col[v * 3 + 1] = k.g; col[v * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); const m = new THREE.Mesh(g, this.bal ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: THREE.DoubleSide, emissive: 0xff7a30, emissiveIntensity: 0 })); const bk = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.5).translate(0, -13.5, 0), new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: .9 })); m.add(bk); scene.add(m); const ph = R() * 6; this.anim.push((t) => { m.position.set(x + Math.sin(t * .011 + ph) * 160, y + Math.sin(t * .05 + ph) * 14, z + Math.cos(t * .009 + ph) * 160); }); } }
    // ---- 航空障碍灯 ----
    this.std = std;
  }
  addBeacons(list) { const all = [...this.beacons, ...list], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(all.flat(), 3)); const m = new THREE.ShaderMaterial({ uniforms: { ...G }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'uniform float uNight, uTime; varying float vA; void main(){ vec4 p = modelViewMatrix * vec4( position, 1. ); vA = uNight * ( .25 + .75 * smoothstep( .2, .9, sin( uTime * 2.4 + position.x ) ) ); gl_Position = projectionMatrix * p; gl_PointSize = clamp( 2600. / -p.z, 3., 26. ); }', fragmentShader: 'varying float vA; void main(){ float r = length( gl_PointCoord - .5 ) * 2.; gl_FragColor = vec4( vec3( 1.6, .08, .04 ) * vA * pow( max( 0., 1. - r ), 2. ), 1. ); }' }); this.bp = new THREE.Points(g, m); this.bp.frustumCulled = false; this.scene.add(this.bp); }
  makeBoats(R, ground) {
    const hull = (L, B, H, c, cab) => { const k = new Kit(), g = new THREE.BoxGeometry(B, H, L, 4, 2, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getZ(i) / L + .5, y = p.getY(i) / H + .5; const w = t > .45 ? Math.cos((t - .45) / .55 * 1.45) : .92 + t * .18; p.setX(i, p.getX(i) * w * (.62 + .38 * y)); p.setY(i, p.getY(i) + (t > .6 ? (t - .6) * H * .7 : 0)); p.setZ(i, p.getZ(i) + (y - .5) * (t > .5 ? .6 : 0)); } g.computeVertexNormals(); g.translate(0, H * .22, 0); k.at(0, 0, 0); k.add(g, c); if (cab) { k.box(0, H * .7, -L * .06, B * .62, H * .8, L * .36, 0xf4f5f6); k.box(0, H * .95, -L * .06, B * .64, H * .35, L * .37, 0x10161d); } return k; };
    const y = hull(11, 3.4, 1.9, 0xf7f8f9, 1), s = hull(12, 3.3, 1.7, 0xf2f3f4, 0); s.cyl(0, 1, .8, .09, .06, 15.5, 0xd8dcdf, 8); s.box(0, 2.3, -2, .12, .12, 5.6, 0xd8dcdf); s.box(0, 1.2, -1, 1.7, .55, 4, 0xe2ded4); const tri = (a, b, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2)); g.computeVertexNormals(); return g; }; const sail = new Kit(); sail.l = s.l.map((g) => g.clone()); sail.add(tri([.1, 2.6, .5], [.1, 16, .7], [.9, 2.7, -4.6]), 0xfafafa); sail.add(tri([.1, 1.8, 6.2], [.1, 14.5, 1], [.8, 2.2, 1]), 0xf6f0e6);
    const gm = mergeBoxes(y.l), gs = mergeBoxes(s.l), gl = mergeBoxes(sail.l); const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35 }); const A = [], B = [], C = []; for (const b of this.boats) (R() < .55 ? A : B).push(b); for (const [px, py] of [[1500, 530], [1450, 515], [1390, 520], [1540, 820], [1580, 760], [700, 1040], [640, 1060], [820, 1050], [900, 1060], [1240, 1000], [1300, 1020], [820, 280], [900, 270], [960, 295], [780, 300], [1480, 200], [1600, 480], [1220, 930], [1180, 905]]) { const [x, z] = P(px, py); if (ground.water(x, z) < -100) continue; C.push([x, z, R() * 6.28, ground.water(x, z)]); }
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1); const mk = (g, l) => { const m = new THREE.InstancedMesh(g, mat, l.length); m.castShadow = true; m.frustumCulled = false; this.scene.add(m); return m; }; const ms = [[mk(gm, A), A, 0], [mk(gs, B), B, 0], [mk(gl, C), C, 1]]; this.anim.push((t) => { for (const [m, l, mv] of ms) { l.forEach((b, i) => { const a = mv ? b[2] + t * .006 : b[2], ph = b[0]; const x = mv ? b[0] + Math.sin(a) * 110 : b[0], z = mv ? b[1] + Math.cos(a) * 110 : b[1]; e.set(Math.sin(t * .7 + ph) * .025, mv ? a + 1.57 : a, Math.sin(t * .9 + ph * 2) * .04 + (mv ? .1 : 0)); M.compose(p.set(x, b[3] + .15 + Math.sin(t * .8 + ph) * .12, z), q.setFromEuler(e), one); m.setMatrixAt(i, M); }); m.instanceMatrix.needsUpdate = true; } });
  }
  update(t, night, cam) { for (const f of this.anim) f(t, night, cam); this.lit.emissiveIntensity = night * 1.4; if (this.bal) this.bal.emissiveIntensity = night * .55; if (this.bp) this.bp.visible = night > .05; }
}

function headlands(scene,stone,std) {
  const random=rng(1728), tau=2*Math.PI;
  const rockMat=hook(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.93}),{
    key:'seaCliff',
    vpars:'varying vec3 vCliff;',
    vertex:{begin_vertex:'vec3 transformed = position; vCliff = position;'},
    fpars:'varying vec3 vCliff; uniform float uWet, uSnow;',
    fragment:{map_fragment:`
      vec3 p=vCliff;
      vec2 f=vec2(p.x+p.z*.39,p.y+p.x*.22-p.z*.11);
      vec4 vein=texture2D(uNoise,f/68.);
      vec4 grain=texture2D(uNoise,f/16.);
      float stepRock=(.62+.6*vein.g)*(.56+.84*grain.a);
      float layer=texture2D(uNoise,vec2(f.y/28.+vein.r*.16,f.x/175.)).r;
      diffuseColor.rgb*=stepRock*(.59+.83*layer)*mix(.31,1.,smoothstep(1.,8.,p.y))*(1.-uWet*.29);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.75,.79,.87),uSnow*step(.5,vein.r)*.68);
    `},
  });
  const forest=[], shades=[];
  function island(cx,cz,rx,rz,height,seed,steps,bare) {
    const geo=new THREE.BufferGeometry(), verts=[], cols=[], faces=[], slope=new THREE.Color();
    function heightAt(u,v) {
      const q=fbm(u*2+seed, v*2,5), detail=fbm(u*7,v*6+seed,4);
      const r=Math.hypot(u+.10*q,v+.13*detail);
      let h=.79-.85*Math.pow(r,1.4)+.39*q+.19*detail;
      if(!bare)h=.74-.81*r+.47*q+.27*detail;
      if(seed===2)h+=(.972-h)*(1-smooth(.14,.58,r));
      return height*h;
    }
    for(let j=0;j<=steps;j++)for(let i=0;i<=steps;i++){
      const u=i*3.4/steps-1.7,v=j*3.4/steps-1.7;
      const x=cx+rx*u, z=cz+rz*v, h=heightAt(u,v);
      verts.push(x,h,z);
      const grad=Math.hypot((heightAt(u+.02,v)-h)/(.02*rx),(heightAt(u,v+.02)-h)/(.02*rz));
      const lush=smooth(.92,.36,grad)*smooth(3,12,h);
      slope.setHex(bare?0x78675a:0x665950).lerp(new THREE.Color(0x4d542e),lush*.93);
      slope.multiplyScalar(.61+.54*random());
      cols.push(slope.r,slope.g,slope.b);
      if(j&&i){
        const d=j*(steps+1)+i, c=d-1,b=d-steps-1,a=b-1;
        if(Math.max(verts[a*3+1],verts[b*3+1],verts[c*3+1],h)>-4)faces.push(a,c,b,c,d,b);
      }
    }
    // Irregular conifer silhouettes on the distant promontories.
    const next=rng(447+seed);
    for(let i=0;i<(rx>300?4200:1100);i++){
      const u=next()*2.22-1.11,v=next()*2.22-1.11,y=heightAt(u,v);
      if(y<8||y>205||fbm(u*4,v*4,2)<-.115) continue;
      if (seed===2 && Math.hypot(u,v)<.21) continue;
      const x=cx+rx*u,z=cz+rz*v, h=(.43+next()*.82)*(rx>300?19:8),w=h*(.14+.12*next());
      const hue=.038+next()*.059;
      for(let j=0;j<2;j++){
        const dx=j?0:w,dz=j?w:0;
        forest.push(x-dx,y-h*.32,z-dz,x+dx,y-h*.32,z+dz,x,y+h,z);
        for(let n=0;n<3;n++)shades.push(hue*.59,hue,hue*.48);
      }
    }
    geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));
    geo.setIndex(faces); geo.computeVertexNormals();
    const out=new THREE.Mesh(geo,rockMat);out.receiveShadow=true;scene.add(out);
    return (u,v)=>heightAt(u,v);
  }
  island(2500,-5040,948,670,299,17,110,false);
  island(2810,-4280,410,505,94,23,64,true);
  island(4830,-5330,1330,770,415,7,77,false);
  island(4410,-3760,476,420,140,4,70,false);
  island(4060,-3590,251,243,89,5,64,true);
  const X=3780,Z=-3032;
  const elev=island(X,Z,148,102,75,2,86,true);
  island(X-168,Z+43,63,45,22,8,36,true);
  island(X+136,Z+26,97,62,26,18,44,true);
  const crowns=new THREE.BufferGeometry();
  crowns.setAttribute('position',new THREE.Float32BufferAttribute(forest,3));
  crowns.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
  crowns.computeVertexNormals();
  scene.add(new THREE.Mesh(crowns,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide})));
  const k=new Kit(),rocks=new Kit(),beacon=new Kit(), plants=new Kit();
  for(let i=0;i<125;i++){
    const a=random()*tau,l=.65+random()*.64,u=Math.sin(a)*l,v=Math.cos(a)*l;
    const x=X+148*u,z=Z+102*v,y=Math.max(-2,elev(u,v));
    const r=2+random()**3*15;
    rocks.add(new THREE.DodecahedronGeometry(1,1).rotateZ(random()*1.7)
      .scale(r*1.27,r*(.42+random()*.66),r*.78).translate(x,y,z),random()<.5?0x564b47:0x766357);
  }
  // Stunted windbreak pines dotted across the sea stack.
  for(let i=0;i<192;i++){
    const u=random()*1.58-.79,v=random()*1.4-.7,h=elev(u,v);
    if(h<17||Math.hypot(u*148,v*102)<22||u+v*.5>.64)continue;
    const x=X+148*u,z=Z+102*v,l=2+random()*7;
    plants.cyl(x,h-2,z,.33,.12,2+l*.71,0x423223,5);
    for(let t=0;t<3;t++)plants.cyl(x,h+l*(.13+t*.2),z,l*(.28-t*.04),.06,l*.55,random()>.5?0x33402a:0x232f23,6);
  }
  // Gallery, railings, storm lantern and keeper's cottage.
  const base=72, ivory=0xffefd3, red=0xc33723, iron=0x24232b;
  k.at(X,base,Z,.37);
  k.cyl(0,-5,0,13.2,12.6,7,0x827266,30);
  k.cyl(0,2,0,10.4,9.6,2,0xcabc9c,30);
  for(let i=0;i<5;i++){
    const radius=9.1-.64*i;
    k.cyl(0,4+i*10,0,radius,radius-.64,10,i%2?red:ivory,36);
    for(let t=0;t<4;t++){
      const a=Math.PI*.5*t;
      k.box((radius-.27)*Math.sin(a),7+i*10,(radius-.27)*Math.cos(a),1.45,3,.45,iron,a);
    }
  }
  k.cyl(0,54,0,6,8.2,2.3,ivory,36);k.cyl(0,56.3,0,8.75,8.75,.93,iron,36);
  k.cyl(0,57,0,5,5,1.9,red,28);
  beacon.at(X,base,Z).cyl(0,59,0,4.48,4.48,7,0xffdda3,20);
  k.cyl(0,66,0,5.93,5.93,.85,iron,24);k.cyl(0,66.85,0,5.74,.68,4.3,red,24);
  k.cyl(0,71,0,.39,.15,4.9,iron,10);
  for(let i=0;i<24;i++){
    const a=i*tau/24,b=(i+1)*tau/24,s=Math.sin(a),c=Math.cos(a);
    k.cyl(8.15*s,57,8.15*c,.13,.13,2,iron,5);
    k.beam([8.15*s,59,8.15*c],[8.15*Math.sin(b),59,8.15*Math.cos(b)],.14,iron);
    if(!(i%2))k.cyl(4.55*s,58.8,4.55*c,.32,.32,7.5,iron,6);
  }
  k.box(15,-7,3,15,15,13,ivory);
  for(const s of [-1,1])k.add(new THREE.BoxGeometry(17,.8,8).rotateX(.43*s).translate(15,9.5,3+s*3.5),red);
  for(let j=0;j<3;j++)k.box(10+j*5,3.9,9.54,2.1,2.6,.1,iron);
  scene.add(k.mesh(stone),plants.mesh(std),rocks.mesh(rockMat),
    beacon.mesh(new THREE.MeshStandardMaterial({color:0xffe5aa,emissive:0xffbd60,emissiveIntensity:5})));
}
