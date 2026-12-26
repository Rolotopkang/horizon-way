// 可破坏街道设施的模型（真实尺寸，单位米）与近处实例化绘制
import * as THREE from 'three';
import { HALF, SIZE } from './layout.js';
import { mergeBoxes } from './roads.js';
const RC = 32, RN = Math.ceil(SIZE / RC);
const col = (g, c) => { const k = g.attributes.position.count, C = new THREE.Color(c), a = new Float32Array(k * 3); for (let i = 0; i < k; i++) a.set([C.r, C.g, C.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const B = (c, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return col(g.translate(x, y, z), c); };
const C = (c, r0, r1, h, x, y, z, n = 14, rx = 0, rz = 0) => { const g = new THREE.CylinderGeometry(r1, r0, h, n); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return col(g.translate(x, y, z), c); };
const chev = (z, s) => { const o = []; for (const y of [-1, 1]) o.push(B(0xf4f2ea, .3, .1, .012, .02 * s, 1.08 + y * .1, z, 0, 0, -y * .7 * s)); return o; };
const MODEL = {
  cone: () => [B(0x17181a, .38, .035, .38, 0, .018, 0), C(0xf0510f, .145, .025, .69, 0, .375, 0, 16), C(0xf3f3ee, .105, .082, .1, 0, .37, 0, 16), C(0xf3f3ee, .074, .056, .075, 0, .52, 0, 16)],
  barrel: () => [C(0xe8590c, .29, .28, .95, 0, .475, 0, 18), C(0xf1f1ec, .294, .29, .13, 0, .3, 0, 18), C(0xf1f1ec, .29, .287, .13, 0, .64, 0, 18), C(0x1a1b1d, .33, .31, .07, 0, .035, 0, 18)],
  barrier: () => { const o = [B(0x8b9094, .05, .92, .05, -.6, .46, 0), B(0x8b9094, .05, .92, .05, .6, .46, 0), B(0x5a5f63, .07, .05, .5, -.6, .03, 0), B(0x5a5f63, .07, .05, .5, .6, .03, 0)]; for (const y of [.8, .45]) for (let i = 0; i < 6; i++) o.push(B(i % 2 ? 0xf2f2ee : 0xd8230f, .22, .18, .03, -.55 + i * .22, y, 0)); return o; },
  bin: () => [C(0x23462f, .25, .28, .82, 0, .45, 0, 16), C(0x15181a, .3, .3, .05, 0, .87, 0, 16), C(0x15181a, .2, .12, .07, 0, .92, 0, 12), C(0x9aa0a4, .285, .285, .03, 0, .6, 0, 16)],
  bench: () => { const o = []; for (const x of [-.72, .72]) o.push(B(0x24282b, .06, .42, .44, x, .21, 0), B(0x24282b, .06, .46, .05, x, .62, -.22, -.18)); for (let i = 0; i < 4; i++) o.push(B(0x7a4e2b, 1.62, .035, .095, 0, .44, -.17 + i * .115)); for (let i = 0; i < 3; i++) o.push(B(0x7a4e2b, 1.62, .1, .03, 0, .55 + i * .125, -.2 - i * .024, -.18)); return o; },
  planter: () => { const o = [C(0x9c968b, .36, .46, .56, 0, .28, 0, 8), C(0x2d2117, .4, .4, .03, 0, .55, 0, 8)]; for (let i = 0; i < 26; i++) { const a = i * 2.4, r = .055 * Math.sqrt(i) * 1.05, h = .2 + ((i * 7) % 5) * .035 - r * .25; o.push(col(new THREE.ConeGeometry(.075, h, 5).rotateX(Math.sin(a) * r * 1.6).rotateZ(-Math.cos(a) * r * 1.6).translate(Math.cos(a) * r, .55 + h / 2, Math.sin(a) * r), [0x24421c, 0x2f5223, 0x1d3818][i % 3])); if (i % 3 === 1) o.push(col(new THREE.IcosahedronGeometry(.032, 0).translate(Math.cos(a) * r * 1.25, .57 + h, Math.sin(a) * r * 1.25), i % 2 ? 0xb8566a : 0xd9c9b0)); } return o; },
  news: () => [B(0x1f4f8f, .46, .82, .4, 0, .72, 0), B(0x16181a, .3, .34, .02, 0, .84, .2), B(0xeef0f2, .4, .12, .02, 0, 1.07, .2), B(0x33383c, .1, .32, .1, 0, .16, 0), B(0x33383c, .42, .03, .38, 0, .015, 0)],
  crate: () => { const o = [B(0x9b7443, .74, .74, .74, 0, .4, 0)]; for (const s of [-1, 1]) for (const y of [.06, .4, .74]) o.push(B(0xb68a55, .8, .1, .03, 0, y, s * .385), B(0xb68a55, .03, .1, .8, s * .385, y, 0)); return o; },
  bale: () => [C(0xc9a653, .6, .6, 1.2, 0, .6, 0, 18, 0, Math.PI / 2), C(0xb08e40, .61, .61, .03, .3, .6, 0, 18, 0, Math.PI / 2), C(0xb08e40, .61, .61, .03, -.3, .6, 0, 18, 0, Math.PI / 2)],
  sign: () => [C(0x9aa0a4, .035, .035, 2.6, 0, 1.3, 0, 8), C(0xd31f1c, .33, .33, .02, 0, 2.28, .045, 26, Math.PI / 2), C(0xf5f5f2, .26, .26, .024, 0, 2.28, .046, 26, Math.PI / 2), B(0x15171a, .05, .2, .01, -.08, 2.28, .062), B(0x15171a, .12, .035, .01, .07, 2.37, .062), B(0x15171a, .12, .035, .01, .07, 2.19, .062), B(0x15171a, .035, .2, .01, .03, 2.28, .062), B(0x15171a, .035, .2, .01, .12, 2.28, .062)],
  chevron: () => [C(0x8b9094, .03, .03, 1.35, -.2, .67, 0, 8), C(0x8b9094, .03, .03, 1.35, .2, .67, 0, 8), B(0xb3170f, .62, .62, .025, 0, 1.08, 0), ...chev(.018, 1), ...chev(-.018, 1)],
  hydrant: () => [C(0xb5171a, .13, .12, .5, 0, .3, 0, 14), C(0xb5171a, .17, .17, .05, 0, .035, 0, 14), C(0xb5171a, .15, .15, .04, 0, .55, 0, 14), col(new THREE.SphereGeometry(.13, 14, 7, 0, 6.2832, 0, 1.5708).translate(0, .57, 0), 0xc9c9c4), C(0xc9c9c4, .035, .03, .06, 0, .73, 0, 6), C(0xc9c9c4, .055, .055, .36, 0, .42, 0, 10, 0, Math.PI / 2), C(0xc9c9c4, .07, .07, .12, 0, .38, .14, 10, Math.PI / 2)],
  bollard: () => [C(0x2b3033, .075, .07, .88, 0, .44, 0, 12), col(new THREE.SphereGeometry(.078, 12, 6, 0, 6.2832, 0, 1.5708).translate(0, .88, 0), 0x2b3033), C(0xe7e9ea, .078, .077, .07, 0, .74, 0, 12)],
  fence: () => { const o = []; for (const x of [-1.15, 1.15]) o.push(B(0x6b4a2c, .1, 1.15, .1, x, .575, 0)); for (const y of [.35, .66, .97]) o.push(B(0x835c37, 2.4, .12, .035, 0, y, .05)); o.push(B(0x7a5431, 2.3, .09, .03, 0, .66, .085, 0, 0, .24)); return o; },
};
export const FAR = { cone: 150, barrel: 220, barrier: 190, bin: 130, bench: 130, planter: 170, news: 130, crate: 170, bale: 260, sign: 240, chevron: 220, hydrant: 120, bollard: 120, fence: 230 };
export class Props {
  constructor(scene, things) {
    this.T = things; this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72, metalness: .08 }); this.geo = {}; this.m = {}; this.group = new THREE.Group(); scene.add(this.group); this.lx = 1e9; this.lz = 1e9; this.ver = -1; this.q = new THREE.Quaternion(); this.M = new THREE.Matrix4(); this.up = new THREE.Vector3(0, 1, 0); this.p = new THREE.Vector3(); this.s = new THREE.Vector3();
    const n = {}; for (const p of things.props) n[p.k] = (n[p.k] || 0) + 1; for (const k of Object.keys(MODEL)) { const g = this.geo[k] = mergeBoxes(MODEL[k]()); g.computeBoundingBox(); const m = new THREE.InstancedMesh(g, this.mat, Math.max(1, Math.min(320, n[k] || 1))); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); this.m[k] = m; }
  }
  update(cam) {
    const T = this.T; if (this.ver === T.ver && Math.hypot(cam.x - this.lx, cam.z - this.lz) < 14) return; this.ver = T.ver; this.lx = cam.x; this.lz = cam.z; for (const k in this.m) this.m[k].count = 0; const R = 9, cu = Math.floor((cam.x + HALF) / RC), cv = Math.floor((cam.z + HALF) / RC);
    for (let v = cv - R; v <= cv + R; v++) for (let u = cu - R; u <= cu + R; u++) { const a = T.cells.get(v * RN + u); if (a) for (const p of a) { if (p.g !== 'p' || p.gone) continue; const d = Math.hypot(p.cx - cam.x, p.cz - cam.z), m = this.m[p.k]; if (d > FAR[p.k] || m.count >= m.instanceMatrix.count) continue; m.setMatrixAt(m.count++, this.M.compose(this.p.set(p.cx, p.y - .02, p.cz), this.q.setFromAxisAngle(this.up, p.yaw), this.s.setScalar(p.s))); } }
    for (const k in this.m) { const m = this.m[k]; m.visible = m.count > 0; if (m.count) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; } }
  }
}
