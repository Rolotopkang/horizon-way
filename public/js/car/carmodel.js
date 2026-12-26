// 参数化车身：按真实长宽高/轴距/轮胎规格放样生成，1 单位 = 1 米
import * as THREE from 'three';
import { hook, HASH } from '../core/shared.js';
import { tyreR } from './specs.js';
import { clamp, lerp, sat, smooth } from '../core/noise.js';
import { mergeBoxes } from '../world/roads.js';
import { CarDamage } from './damage.js';

function mono(keys) { // 单调三次插值
  const n = keys.length, x = keys.map((k) => k[0]), y = keys.map((k) => k[1]), d = [], m = new Array(n); for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i])); m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  return (t) => { if (t <= x[0]) return y[0]; if (t >= x[n - 1]) return y[n - 1]; let i = 0; while (t > x[i + 1]) i++; const h = x[i + 1] - x[i], u = (t - x[i]) / h, a = u * u, b = a * u; return (2 * b - 3 * a + 1) * y[i] + (b - 2 * a + u) * h * m[i] + (-2 * b + 3 * a) * y[i + 1] + (b - a) * h * m[i + 1]; };
}
class Body {
  constructor(spec) {
    this.s = spec; const S = this.S = spec.shape, L = spec.L; this.hw = spec.W / 2; this.af = S.fo; this.ar = S.fo + spec.wb; this.z0 = S.fo + spec.wb / 2; const T = S.top; this.cowl = T[2][0]; this.roofF = T[3][0]; this.roofR = T[5][0]; this.deck = T[6][0]; this.top = mono(T); this.hoodT = T[2][1]; this.roof = spec.H; this.deckT = T[6][1]; if (S.box) { this.cowl = T[2][0]; this.roofF = T[3][0]; this.roofR = T[5][0]; this.deck = L; }
    this.rf = tyreR(spec.tyreF || spec.tyre); this.rr = tyreR(spec.tyre); const gap = S.box ? .085 : .042; this.Rf = this.rf + gap; this.Rr = this.rr + gap;
  }
  side(d) { const S = this.S, L = this.s.L, gf = Math.exp(-(((d - this.af) / .46) ** 2)), gr = Math.exp(-(((d - this.ar) / .56) ** 2)), t = sat((d - this.af) / (this.ar - this.af)); const mid = Math.exp(-(((d - (this.af + this.ar) / 2) / .7) ** 2)); let w = this.hw - lerp(S.hf, S.hr, t) * (1 - Math.min(1, gf + gr)) - S.waist * mid * .6; w *= lerp(S.box ? .97 : .92, 1, smooth(-.05, this.af * .9, d)) * lerp(1, S.box ? .985 : .93, smooth(this.ar + .15, L + .05, d)); return w; }
  belt(d) { const S = this.S, t = (d - this.cowl) / (this.deck - this.cowl); let b = t < 0 ? S.belt[0] + t * .13 : lerp(S.belt[0], S.belt[1], Math.min(1.1, t)); const T = this.top(d); b = Math.min(b, T - .035); if (S.fend) b = Math.max(b, Math.min(T + S.fend * .8, b + S.fend * Math.exp(-(((d - this.af) / .4) ** 2)) * 1.6)); return b; }
  sill(d) { const L = this.s.L, S = this.S; return S.sill - smooth(.5, .1, d) * (S.box ? -.12 : .035) + smooth(L - .75, L, d) * (S.box ? .12 : .09); }
  ring(d) { // 半截面：[x,y,v]
    const S = this.S, T = this.top(d), w = this.side(d), b = this.belt(d), s = this.sill(d), h = b - s; const g = d < (this.roofF + this.roofR) / 2 ? sat((T - this.hoodT) / (this.roof - this.hoodT)) : sat((T - this.deckT) / (this.roof - this.deckT)); const P = [], add = (x, y, v) => P.push([x, y, v]); for (let i = 0; i < 3; i++) add(w * .93 * i / 3, s, i / 3);
    const c = [[w * .93, s], [w * (S.box ? .99 : .984), s + h * .28], [w, s + h * .64], [w * (S.box ? .985 : .957), b]]; const C = [[c[0][0] * 2 - c[1][0] - .05, s - .02], ...c, [c[3][0] - .1, b + .03]]; for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { const t = i / 6, q = t * t, u = q * t, [p0, p1, p2, p3] = [C[k], C[k + 1], C[k + 2], C[k + 3]], f = (a) => .5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * q + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * u); add(f(0), f(1), 1 + k + t); }
    const x5 = lerp(w * S.hood, this.hw * S.rw * (S.box ? 1.08 : 1), g), y5 = T - lerp(S.fend ? .03 : .014, S.box ? .05 : .078, g), x4 = c[3][0]; for (let i = 0; i < 8; i++) { const t = i / 8, bul = Math.sin(Math.PI * t) * (.012 + .03 * g); add(lerp(x4, x5, t) + bul, lerp(b, y5, t) + (1 - g) * Math.sin(Math.PI * t) * .012, 4 + t); }
    for (let i = 0; i <= 9; i++) { const t = i / 9, x = x5 * (1 - t); add(x, T - (T - y5) * Math.pow(1 - t, S.box ? 5 : 2.3), 5 + t); }
    for (let q = 0; q < 2; q++) { const o = P.map((p) => p.slice()); for (let i = 1; i < P.length - 1; i++) { const v = o[i][2], k = Math.max(0, 1 - Math.abs(v - 1) / .35, .8 * (1 - Math.abs(v - 4) / .2), 1 - Math.abs(v - 5) / .25); if (k <= 0) continue; P[i][0] = lerp(o[i][0], (o[i - 1][0] + o[i + 1][0]) / 2, k * .8); P[i][1] = lerp(o[i][1], (o[i - 1][1] + o[i + 1][1]) / 2, k * .8); } }
    P.sill = s; P.T = T; P.w = w; return P;
  }
  bend(x, y, d) { const S = this.S, L = this.s.L, u = Math.min(1.05, Math.abs(x) / this.hw); let z = d - this.z0; const ff = 1 - smooth(0, Math.min(.85, S.fo - .05), d), fr = 1 - smooth(0, Math.min(.75, L - this.ar - .05), L - d); z += S.kf * Math.pow(u, 2.5) * ff; z -= S.kr * Math.pow(u, 2.8) * fr; const e = 1 - smooth(0, .34, d), Tn = this.top(0); z += e * (S.box ? .02 : .13) * Math.pow(Math.max(0, (y - Tn * .62) / (Tn * .42)), 2); z += e * .05 * Math.pow(Math.max(0, (Tn * .42 - y) / (Tn * .3)), 2); const er = 1 - smooth(0, .3, L - d), Tr = this.top(L); z -= er * (S.box ? .0 : .10) * Math.pow(Math.max(0, (Tr * .66 - y) / (Tr * .5)), 2); 
    if (S.wing === 1 && er > .001) {
      const gate = (y - this.sill(L)) / (this.top(L - .05) - this.sill(L));
      z += er * (.013 * Math.exp(-(((gate-.86)/.055)**2)) - .021 * Math.exp(-(((gate-.58)/.062)**2))
        + .031 * Math.exp(-(((gate-.34)/.115)**2)) * smooth(.25,.48,u));
    }
    return z; }
  pt(p, d, out) { const L = this.s.L, r0 = this.S.box ? .07 : .13, P = this._r; let [x, y] = p; for (const t of [d / r0, (L - d) / (r0 * .7)]) if (t < 1) { const e = r0 * .5 * (1 - Math.sqrt(Math.max(0, 1 - (1 - t) ** 2))); x -= e * (x / P.w); y += e * lerp(.8, -.55, (y - P.sill) / (P.T - P.sill)); } 
    if (p[2] >= 5 && d < this.cowl && !this.S.box) {
      const v = d / this.cowl, dx = (x / this.hw - (.34 + v*.21)) / .101;
      y += .016 * Math.exp(-dx*dx) * smooth(.10,.36,v) * smooth(1.,.79,v);
    }
    if (p[2] > 1.5 && p[2] < 4. && !this.S.box) {
      const dy = (p[2] - 3.55) / .17;
      x += .007 * Math.exp(-dy*dy) * smooth(.28,1.,d) * smooth(L-.2,L-.77,d);
    }
    out[0] = x; out[1] = y; out[2] = this.bend(x, y, d); return out; }
  sideX(d, y) { const P = this.ring(d); let best = this.hw * .9; for (let i = 3; i < P.length - 1; i++) { if (P[i][2] > 4.6) break; if ((P[i][1] <= y && P[i + 1][1] >= y)) { const t = (y - P[i][1]) / (P[i + 1][1] - P[i][1] || 1); return lerp(P[i][0], P[i + 1][0], t); } } return y < P.sill ? P[3][0] : best; }
  build(step = 1) {
    const L = this.s.L, r0 = this.S.box ? .07 : .13, D = []; for (let i = 0; i <= 5; i++) D.push(r0 * (1 - Math.cos(i / 5 * Math.PI / 2))); const n = Math.round((step === 1 ? 84 : 62) / step); for (let i = 1; i < n; i++) D.push(r0 + (L - r0 * 1.7) * i / n); for (const k of [this.cowl, this.roofF, this.roofR, this.deck]) for (const o of [-.03, .03]) if (k + o < L - r0) D.push(k + o); const r1 = r0 * .7; for (let i = 5; i >= 0; i--) D.push(L - r1 * (1 - Math.cos(i / 5 * Math.PI / 2))); D.sort((a, b) => a - b); const S = D.filter((v, i) => i === 0 || v - D[i - 1] > .004);
    const pos = [], q = [], idx = [], o = [0, 0, 0]; let C = 0; for (const sg of [1, -1]) { const base = pos.length / 3; S.forEach((d) => { const P = this._r = this.ring(d); C = P.length; for (const p of P) { this.pt(p, d, o); pos.push(o[0] * sg, o[1], o[2]); q.push(d, p[2]); } }); for (let i = 0; i < S.length - 1; i++) for (let c = 0; c < C - 1; c++) { const a = base + i * C + c, b = a + 1, e = a + C, f = e + 1; sg > 0 ? idx.push(a, b, e, b, f, e) : idx.push(a, e, b, b, e, f); }
      // 前后端面：向中心收拢的曲面
      for (const end of [0, 1]) { const d = end ? S[S.length - 1] : S[0], P = this._r = this.ring(d), i0 = 3, i1 = P.findIndex((p) => p[2] >= 5), M = 9, b0 = pos.length / 3; const topY = (x) => { for (let i = i1; i < P.length - 1; i++) if (P[i][0] >= x && P[i + 1][0] <= x) { const t = (P[i][0] - x) / (P[i][0] - P[i + 1][0] || 1); return lerp(P[i][1], P[i + 1][1], t); } return P[P.length - 1][1]; }; for (let j = i0; j <= i1; j++) for (let k = 0; k <= M; k++) { const t = 1 - k / M, f = (j - i0) / (i1 - i0), x = P[j][0] * t, y = P[j][1] + (topY(P[i1][0] * t) - P[i1][1]) * f; this.pt([x, y, 0], d, o); pos.push(o[0] * sg, o[1], o[2]); q.push(d, P[j][2]); } for (let j = 0; j < i1 - i0; j++) for (let k = 0; k < M; k++) { const a = b0 + j * (M + 1) + k, b = a + 1, e = a + M + 1, f = e + 1; (sg > 0) === !end ? idx.push(a, b, e, b, f, e) : idx.push(a, e, b, b, e, f); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 2)); g.setIndex(idx); this.weld(g); return g;
  }
  weld(g) { // 按位置合并法线，避免接缝
    g.computeVertexNormals(); const p = g.attributes.position.array, n = g.attributes.normal.array, m = new Map(); for (let i = 0; i < p.length; i += 3) { const k = Math.round(p[i] * 2000) + ',' + Math.round(p[i + 1] * 2000) + ',' + Math.round(p[i + 2] * 2000); let a = m.get(k); if (!a) m.set(k, a = [0, 0, 0, []]); a[0] += n[i]; a[1] += n[i + 1]; a[2] += n[i + 2]; a[3].push(i); } for (const a of m.values()) { const l = Math.hypot(a[0], a[1], a[2]) || 1; for (const i of a[3]) { n[i] = a[0] / l; n[i + 1] = a[1] / l; n[i + 2] = a[2] / l; } }
  }
}
import { HALF, SIZE } from '../world/layout.js';
import { TREE } from '../world/vegetation.js';
function makeHorizon() {
  const n = 384, tau = 2 * Math.PI, bytes = new Uint8Array(n * 4);
  const tex = new THREE.DataTexture(bytes, n, 1);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  const cos = Float32Array.from({ length: n }, (_, i) => Math.cos(i * tau / n));
  const sin = Float32Array.from({ length: n }, (_, i) => Math.sin(i * tau / n));
  const elevation = (h, d) => Math.round(255 * Math.max(h, 0) / Math.sqrt(h * h + d * d));
  const seen = new Set();
  let px = Infinity, py = 0, pz = 0, ground;
  function update(x, y, z) {
    if (!ground || (x - px)**2 + (y - py)**2 + (z - pz)**2 < .09) return;
    px = x; py = y; pz = z;
    bytes.fill(0);
    // R = ridgeline, G = nearby roofs, BA = top and base of tree crowns.
    for (let i = 0; i < n; i += 4) {
      let slope = 0;
      for (let d = 20; d < 5000; d *= 1.56) {
        slope = Math.max(slope, (ground.terrain(x + d * cos[i], z + d * sin[i]) - y) / d);
      }
      bytes[i * 4] = elevation(slope, 1);
    }
    for (let i = 0; i < n; i += 4) {
      for (let k = 1; k < 4; ++k) bytes[(i + k) * 4] = lerp(bytes[i * 4], bytes[((i + 4) % n) * 4], k / 4);
    }
    seen.clear();
    for (let a = -64; a <= 64; a += 32) for (let b = -64; b <= 64; b += 32) {
      const list = ground.boxesNear(x + a, z + b);
      if (!list) continue;
      for (const box of list) {
        if (box.y1 < y + 1 || box.y0 > y + 2 || seen.has(box)) continue;
        seen.add(box);
        const dx = box.x - x, dz = box.z - z, dist = Math.hypot(dx, dz);
        if (dist > 64 + box.r) continue;
        const u = dx * box.ca + dz * box.sa, v = dz * box.ca - dx * box.sa;
        const mid = Math.atan2(dz, dx) * n / tau;
        const angle = dist <= box.r ? n / 2 : Math.asin(box.r / dist) * n / tau;
        for (let k = Math.ceil(mid - angle); k <= mid + angle; k++) {
          const i = (n + k) % n;
          const du = cos[i] * box.ca + sin[i] * box.sa || 1e-7;
          const dv = sin[i] * box.ca - cos[i] * box.sa || 1e-7;
          const near = Math.max(.5, u / du - box.hw / Math.abs(du), v / dv - box.hd / Math.abs(dv));
          if (near > Math.min(u / du + box.hw / Math.abs(du), v / dv + box.hd / Math.abs(dv))) continue;
          bytes[i * 4 + 1] = Math.max(bytes[i * 4 + 1], elevation(box.y1 - y, near));
        }
      }
    }
    const { trees, treeIdx } = ground.W;
    if (trees && treeIdx) {
      // Same 256 m spatial grid and species order as Vegetation.cell().
      const count = SIZE / 256;
      for (let j = Math.floor((z + HALF - 64) / 256); j <= Math.floor((z + HALF + 64) / 256); ++j)
        for (let i = Math.floor((x + HALF - 64) / 256); i <= Math.floor((x + HALF + 64) / 256); ++i) {
          if (i < 0 || j < 0 || i >= count || j >= count) continue;
          for (let t = 0; t < 3; ++t) {
            const base = ((j * count + i) * 4 + t) * 2;
            for (let p = treeIdx[base] * 4, end = p + treeIdx[base + 1] * 4; p < end; p += 4) {
              const dx = trees[p] - x, dz = trees[p + 2] - z, d2 = dx * dx + dz * dz;
              if (d2 > 4096 || d2 < .04) continue;
              const d = Math.sqrt(d2), a = Math.atan2(dz, dx) * n / tau;
              const h = TREE[t].h * trees[p + 3], by = trees[p + 1] - y;
              const width = Math.atan2(TREE[t].w * .71 * trees[p + 3], d) * n / tau;
              for (let k = Math.ceil(a - width); k <= a + width; ++k) {
                const f = Math.sqrt(Math.max(0, 1 - ((k - a) / width) ** 2));
                const hi = elevation(by + h * (.57 + .43 * f), d), id = ((k + n) % n) * 4;
                if (hi <= bytes[id + 2]) continue;
                bytes[id + 2] = hi;
                bytes[id + 3] = elevation(by + h * (.57 - .32 * f), d);
              }
            }
          }
        }
    }
    tex.needsUpdate = true;
  }
  return { uniform: { value: tex }, terrain(g) { ground = g; }, update };
}
const horizon = makeHorizon();
const profileGLSL = "\nuniform sampler2D uProfile;\nvec3 scenery(vec3 r) {\n  float az = atan(r.z, r.x) * .15915494;\n  vec4 h = textureLod(uProfile, vec2(az + .5 / 384., .5), 0.);\n  float blur = clamp(fwidth(r.y), .008, .075);\n  float ridge = smoothstep(h.r - blur, h.r + blur, r.y);\n  float roof = (1. - smoothstep(h.g - blur, h.g + blur, r.y)) * smoothstep(0., .04, h.g);\n  vec2 n = textureLod(uNoise, vec2(az * 4., r.y * .65), .8).rg;\n  float leaf = r.y + (n.y - .5) * .076;\n  float canopy = smoothstep(h.a - blur, h.a + blur, leaf)\n    * (1. - smoothstep(h.b - blur, h.b + blur, leaf)) * smoothstep(.0,.02,h.b);\n  float floorLight = smoothstep(-.5, -.01, r.y);\n  vec3 light = mix(vec3(.47,.49,.52), vec3(1.28,1.28,1.32), ridge);\n  light = mix(light, vec3(.18,.195,.22) + .31 * n.r, roof);\n  light = mix(light, vec3(.07,.12,.105) + .15 * n.g, canopy * smoothstep(.06,.42,n.r));\n  return mix(vec3(.68,.68,.72), light, floorLight);\n}\n";
const localLight = "\n#include <lights_fragment_maps>\n#if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)\n  vec3 ray = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);\n  vec3 bounce = scenery(ray);\n  radiance *= mix(bounce, vec3(1.), smoothstep(.16,.55,material.roughness));\n  #ifdef USE_CLEARCOAT\n    clearcoatRadiance *= bounce;\n  #endif\n#endif\n";
const REGION = /* glsl */`
varying vec3 vP; varying vec2 vQ; varying vec3 vN0; varying float vW; uniform vec4 uBk, uLt; uniform vec4 uGH, uSG, uFYR; uniform vec4 uAxF, uAxR; uniform float uHW, uBPil, uLen, uZF, uZR, uBox;
float sdP( vec2 p, vec2 v[ 6 ] ) { float d = dot( p - v[ 0 ], p - v[ 0 ] ), s = 1.; for ( int i = 0, j = 5; i < 6; j = i, i++ ) { vec2 e = v[ j ] - v[ i ], w = p - v[ i ]; float ee = dot( e, e ); if ( ee < 1e-8 ) continue; vec2 b = w - e * clamp( dot( w, e ) / ee, 0., 1. ); d = min( d, dot( b, b ) ); bvec3 c = bvec3( p.y >= v[ i ].y, p.y < v[ j ].y, e.x * w.y > e.y * w.x ); if ( all( c ) || all( not( c ) ) ) s *= -1.; } return s * sqrt( d ); }
// 0 车漆 1 玻璃 2 黑边；返回 (区域, 距边)
vec2 glassR() { float d = vQ.x, v = vQ.y; 
  if ( v > 5.0 ) { float e = min( v - 5.11, 9. ); float a = min( d - uGH.x - .035, uGH.y - .02 - d ), b = min( d - uGH.z - .05, uGH.w - .05 - d ); if ( uBox > .5 ) b = min( d - uGH.z - .03, .16 - ( d - uGH.z - .03 ) ); float m = max( a, b ); float k = min( m, e * .6 ); return vec2( k > 0. ? 1. : ( min( m + .035, ( v - 5.03 ) * .6 ) > 0. ? 2. : 0. ), k ); }
  if ( v > 4.0 ) { float t = v - 4.; float e = min( t - .13, .86 - t ) * .42; float a = min( d - uSG.x - .06 * t, mix( uSG.y, uSG.z, t ) - d ); float k = min( e, a ); float bp = abs( d - uBPil - .07 * t ) - .045; k = min( k, bp ); if ( uSG.w > .5 ) k = min( k, abs( d - uSG.w - .25 * t ) - .02 ); return vec2( k > 0. ? 1. : ( min( e + .034, a + .03 ) > 0. ? 2. : 0. ), k ); }
  return vec2( 0., -1. ); }
`;
// aP0 / aN0 为未变形的坐标与法线：车漆、缝线、车灯都按它着色，变形后图案仍贴在原处；aW 为刮擦强度
const VPARS = 'attribute vec2 aQ; attribute vec3 aP0, aN0; attribute float aW; varying vec3 vP; varying vec2 vQ; varying vec3 vN0; varying float vW;', VBEGIN = 'vec3 transformed = position; vP = aP0; vQ = aQ; vN0 = aN0; vW = aW;';
const BODY_FS = REGION + HASH + /* glsl */`
uniform vec2 uHL[ 6 ], uGR[ 6 ], uLO[ 6 ], uSI[ 6 ], uTL[ 6 ]; uniform vec3 uC, uC2; uniform float uFin, uLiv, uHead, uBrake, uRev, uWet, uDirt, uIn; uniform vec4 uDoor; uniform float uHatch; uniform sampler2D uNum; uniform float uTime;
vec3 gEm; float gR, gM, gCoat; vec3 gBump;
float ln1( float x, float w ) { float a = fwidth( x ) + .0012; return smoothstep( w + a, w, abs( x ) ); }
vec3 bodyShade() {
  vec3 p = vP; float d = vQ.x, v = vQ.y, ax = abs( p.x ), D = length( vViewPosition ); gEm = vec3( 0. ); gBump = vec3( 0. ); gCoat = 1.; vec3 N = normalize( vN0 );
  if ( ax > uHW * .52 && v < 4.6 ) { if ( length( p.zy - uAxF.xy ) < uAxF.z || length( p.zy - uAxR.xy ) < uAxR.z ) discard; }
  vec2 g = glassR(); if ( g.x > .5 && g.x < 1.5 ) discard;
  if ( ! gl_FrontFacing ) { gR = .95; gM = 0.; gCoat = 0.; 
    float edge = smoothstep(-.055,-.005,g.y);
    float stitch = (1.-smoothstep(.001,.0028,abs(g.y+.021))) * step(.35,fract((vQ.x+vP.y)*75.));
    gEm = uIn * (.39+.61*abs(N.x)) * (vec3(.042,.045,.051)*(1.+edge*1.4) + vec3(.068,.045,.025)*stitch);
   return vec3( .012 ); }
  // 车漆
  vec3 c = uC; bool cap = d < .02 || d > uLen - .02; float X = ax / uHW;
  if ( uLiv > .5 && uLiv < 1.5 ) { float s = smoothstep( .068, .072, ax ) * smoothstep( .262, .258, ax ); if ( v > 4.9 || N.z * sign( p.z ) > .6 ) c = mix( c, uC2, s ); }
  else if ( uLiv > 1.5 && uLiv < 2.5 ) { float yy = p.y - .30 - .05 * ( p.z / uLen ); float s = smoothstep( .0, .004, yy ) * smoothstep( .13, .126, yy ) + smoothstep( .15, .154, yy ) * smoothstep( .175, .171, yy ); if ( abs( N.x ) > .5 ) c = mix( c, uC2, s ); }
  else if ( uLiv > 2.5 && uLiv < 3.5 ) { if ( v > 4.02 && d > uGH.x + .02 && d < uGH.w - .02 ) c = uC2; }
  else if ( uLiv > 3.5 && uLiv < 4.5 ) { vec2 q = vec2( ( d - ( uDoor.x + uDoor.y ) * .5 ) * -sign( p.x ), p.y - .62 ) / .23; float r = length( q ); if ( abs( N.x ) > .45 ) { c = mix( c, vec3( .85 ), smoothstep( 1., .985, r ) ); if ( r < 1. ) c = mix( c, vec3( .02 ), texture2D( uNum, q * .5 + .5 ).r ); } if ( v > 5. && d < uGH.x || v > 5. && d > uGH.y && d < uGH.z ) { float s = smoothstep( .26, .264, ax ) * smoothstep( .33, .326, ax ); c = mix( c, uC2, s ); } }
  else if ( uLiv > 4.5 ) { float w = d * .9 + p.y * 1.7 - 1.6; float s = abs( N.x ) > .4 ? 1. : 0.; float a = smoothstep( .0, .006, fract( w * .55 ) - .72 ) * smoothstep( .5, 2.6, d ); c = mix( c, uC2, a * s * step( v, 4. ) ); float t = ln1( fract( w * .55 ) - .68, .012 ) * smoothstep( .5, 2.6, d ) * s * step( v, 4. ); c = mix( c, vec3( .1, .9, .95 ), t ); gEm += vec3( .05, .8, .9 ) * t * .35; }
  
  gR = .31; gM = .37; vec3 V = normalize(vViewPosition);
  float facing = clamp(abs(dot(normalize(vNormal), V)), 0., 1.);
  if (uFin > .5 && uFin < 1.5) { gM = .72; gR = .27; }
  else if (uFin > 1.5 && uFin < 2.5) { gM = .1; gR = .62; gCoat = .0; }
  else if (uFin > 2.5) { gM = .55; gR = .24; c = mix(c, c.brg * .8 + .12, pow(1.-facing,1.5) * .75); }
  // Curvature, ground occlusion and metallic flakes locked to the body.
  float flake = h21(floor((p.yz + p.x * vec2(.59,-.86)) * 490.)) - .5;
  c *= 1. + flake * (.13 + .26 * step(.7,gM)) * (1. - smoothstep(1.3,5.5,D));
  c *= mix(.58, 1., smoothstep(uFYR.x, uFYR.x + .55, p.y));
  c *= mix(.72, 1., sqrt(facing));
  gR = mix(gR,.17,uWet * .72);
  // 分缝线
  float y = p.y; float gap = 0.; float lo = uFYR.x + .09;
  if ( v < 4.02 && v > 1.25 && abs( N.x ) > .35 ) { float in1 = step( lo, y ); gap = max( gap, ln1( d - uDoor.x - .04 * sin( ( v - 1.3 ) * 1.1 ), .0028 ) * in1 ); gap = max( gap, ln1( d - uDoor.y - .02 * ( v - 2. ), .0028 ) * in1 ); if ( uDoor.z > .5 ) { float rz = length( p.zy - uAxR.xy ) - uAxR.z - .05; float xx = max( d - uDoor.z, -rz ); gap = max( gap, ln1( xx, .0028 ) * in1 * step( uDoor.y, d ) ); } float dEnd = uDoor.z > .5 ? uDoor.z : uDoor.y; gap = max( gap, ln1( y - lo, .0028 ) * step( uDoor.x, d ) * step( d, dEnd ) );
    // 门把手凹坑
    float hx = min( abs( d - uDoor.y + .16 ), uDoor.z > .5 ? abs( d - uDoor.z + .15 ) : 9. ); vec2 hq = vec2( hx / .095, ( v - 3.62 ) / .09 ); float hr = length( max( abs( hq ) - vec2( .6, .4 ), 0. ) ); c *= 1. - .55 * smoothstep( .62, .3, hr ) * step( .2, uDoor.w ); }
  if ( v > 4.0 && d < uGH.x + .02 ) { gap = max( gap, ln1( ( v - 4.78 ) * .3, .0028 ) * step( .30, d ) ); gap = max( gap, ln1( d - .30 - .1 * X * X, .0028 ) * step( 4.78, v ) ); gap = max( gap, ln1( d - uGH.x + .02, .010 ) ); }
  if ( v > 4.0 && d > uGH.w - .02 && uBox < .5 ) { gap = max( gap, ln1( ( v - 4.7 ) * .3, .0028 ) ); }
  c = mix( c, vec3( .004 ), gap * .92 ); gCoat *= 1. - gap;
  if ( g.x > 1.5 ) { c = vec3( .008 ); gR = .12; gM = 0.; }
  // 下部黑色饰板
  float trim = smoothstep( uFYR.x + .055, uFYR.x + .05, y + ( d > uAxF.w + .4 && d < uAxR.w - .4 ? 0. : -.02 ) ); if ( uBox > .5 ) trim = max( trim, smoothstep( .56, .555, y ) ); if ( v < 1.05 ) trim = 1.; c = mix( c, vec3( .018 ), trim ); gR = mix( gR, .7, trim ); gM = mix( gM, 0., trim ); gCoat *= 1. - trim;
  // 前脸
  if ( N.z < -.12 && p.z < uZF + .85 && v < 5.02 || N.z < -.45 && p.z < uZF + .4 ) {
    vec2 q = vec2( X, ( y - uFYR.x ) / ( uFYR.y - uFYR.x ) ); float a = fwidth( q.y ) * .8 + .002; float gr = sdP( q, uGR ), lo2 = sdP( q, uLO ), si = sdP( q, uSI ), hl = sdP( q, uHL ); vec2 mq = p.xy * vec2( 46., 53. ); float hx = smoothstep( .1, .34, abs( fract( mq.x + .5 * mod( floor( mq.y ), 2. ) ) - .5 ) ) * smoothstep( .08, .3, abs( fract( mq.y ) - .5 ) ); hx = mix( .55, hx, smoothstep( 14., 4., D ) );
    float im = min( gr, min( lo2, si ) ); float im2 = smoothstep( a, -a, im ); c = mix( c, vec3( .006 ) + .03 * hx, im2 ); gR = mix( gR, .45, im2 ); gM = mix( gM, .1, im2 ); gCoat *= 1. - im2; float ed = smoothstep( .016 + a, .012, abs( gr + .004 ) ); c = mix( c, vec3( .55 ), ed * .85 * step( uBox, .5 ) ); gM = mix( gM, .9, ed ); gR = mix( gR, .2, ed ); if ( gr < .0 ) { float bar = smoothstep( .3, .36, abs( fract( q.y * 11. ) - .5 ) ); c = mix( c, vec3( .05 ), bar * .5 ); }
    float h1 = smoothstep( a, -a, hl ); if ( h1 > 0. ) { vec3 hc = vec3( .012, .013, .015 ); vec2 ce = ( uHL[ 0 ] + uHL[ 1 ] + uHL[ 2 ] + uHL[ 3 ] ) * .25; float asp = ( uFYR.y - uFYR.x ) / uHW; vec2 e1 = ( q - ce - vec2( .095, .01 ) ) * vec2( 1., asp ), e2 = ( q - ce + vec2( .06, -.0 ) ) * vec2( 1., asp ); float rr = min( length( e1 ), length( e2 ) ); float R0 = uBox > .5 ? .13 : .046; if ( uBox > .5 ) rr = length( ( q - ce ) * vec2( 1., asp ) ); hc = mix( hc, vec3( .45 ), smoothstep( R0, R0 - .012, rr ) ); hc = mix( hc, vec3( .75, .8, .85 ), smoothstep( R0 * .62, R0 * .5, rr ) ); 
    hc = mix(hc, vec3(.14,.18,.23), .52 * (1.-smoothstep(.005,.011,abs(rr-R0*1.4))));
    hc *= .83 + .17 * smoothstep(.18,.64,fract(q.x * 61.));
    float drl = (1. - smoothstep(.011, .024 + a, abs(hl + .039))) * step( hl, -.01 ); if ( uBox < .5 ) drl *= smoothstep( .02, -.02, q.y - ce.y - .035 ) * .9 + .1; vec3 le = vec3( .95, 1., 1.1 ); float bk = p.x < 0. ? uLt.x : uLt.y; gEm += ( bk > .5 ? 0. : 1. ) * h1 * ( le * drl * ( 2.25 + 6.2 * uHead ) + le * smoothstep( R0 * .75, R0 * .25, rr ) * ( .1 + 34. * uHead ) ); c = mix( c, hc, h1 ); gR = mix( gR, .12, h1 ); gM = mix( gM, .2, h1 ); if ( bk > .5 ) { float sh = h21( floor( p.xy * 34. ) ); c = mix( c, vec3( .012 ) + vec3( .3, .32, .35 ) * step( .78, sh ), h1 ); gR = mix( gR, .75, h1 * step( sh, .78 ) ); } }
    c = mix( c, vec3( .004 ), smoothstep( .014 + a, .006, abs( hl - .004 ) ) * .8 );
  }
  // 车尾
  if ( N.z > .1 && p.z > uZR - .8 && ( v < 5.02 || N.z > .5 ) ) {
    vec2 q = vec2( X, ( y - uFYR.z ) / ( uFYR.w - uFYR.z ) ); float a = fwidth( q.y ) * .8 + .002; float tl = sdP( q, uTL ); 
  float t1 = 1. - smoothstep(-a,a,tl);
  float ring = 1. - smoothstep(.012, .022 + a, abs(tl + .036));
  float optic = 1. - smoothstep(.23,.42, abs(fract(q.x * 54.) - .5));
  float dark = 1. - smoothstep(.0, .014 + a, tl);
  c = mix(c, vec3(.007,.006,.011), dark);
  c = mix(c, vec3(.085,.002,.007) + vec3(.17,.003,.001)*ring, t1);
  gR = mix(gR,.105,dark); gM = mix(gM,.06,dark);
  float running = (1.14 + 1.85*uHead) * (.83 + .17*optic) * ring;
  float bt = p.x < 0. ? uLt.z : uLt.w; if ( bt > .5 ) { float sh = h21( floor( p.xy * 38. ) ); c = mix( c, vec3( .02, .006, .007 ) + vec3( .22, .02, .02 ) * step( .72, sh ), t1 ); gR = mix( gR, .7, t1 ); } gEm += ( bt > .5 ? 0. : 1. ) * vec3(1.,.018,.012) * t1 * (running + (ring*.75 + .52*optic)*uBrake*9.);
  // A recessed, high-mounted brake strip.
  float stopLine = (1. - smoothstep(.005,.012+a,abs(q.y-.93))) * (1. - smoothstep(.19,.21,X));
  c = mix(c, vec3(.028,.004,.006),stopLine);
  gEm += vec3(7.,.18,.11) * stopLine * uBrake;
  if (uHatch > .5) {
    float center = 1. - smoothstep(.565,.63,X);
    float brow = center * (1. - smoothstep(.101,.112+a,abs(q.y - .748 - .018*X)));
    float garnish = brow * (1. - dark);
    c = mix(c,vec3(.014,.016,.022),garnish);
    gR = mix(gR,.19,garnish); gM = mix(gM,.5,garnish);
    float lens = 1. - smoothstep(.005,.013+a,abs(q.y-.802-.042*X));
    gEm += vec3(1.,.008,.005)*lens*center*smoothstep(.076,.093,X)*(.66+uHead*.7+uBrake*3.);
    float crest = abs(abs(q.y - .75) + .92*X - .052);
    float chrome = 1. - smoothstep(.004,.009+a,crest);
    c = mix(c, vec3(.65,.69,.72), chrome);
    gEm += vec3(.21,.235,.265) * chrome;
    float crease = abs(q.y - .61 - .055*X);
    c *= .48 + .52*smoothstep(.004,.012+a,crease);
    float socket = length(max(abs(vec2(X*1.2, q.y-.424)) - vec2(.317,.108),0.));
    c *= .27 + .73*smoothstep(.005,.041,socket);
    float vent = (1.-smoothstep(.09,.105,abs(X-.722))) * (1.-smoothstep(.061,.074,abs(q.y-.36-.11*(X-.72))));
    c = mix(c, vec3(.012,.014,.017) * (.5+.62*step(.43,fract(q.y*19.))), vent);
    gR = mix(gR,.56,vent); gCoat *= 1.-vent;
    gEm += vec3(.29,.005,.003)*vent*(1.-smoothstep(.005,.022+a,abs(q.y-.405-.11*(X-.72))));
  }
  float rv = t1 * smoothstep( .05, .04, abs( q.x - .72 ) ) * smoothstep( .05, .02, abs( tl + .07 ) ); gEm += vec3( 1. ) * rv * uRev * 5.;
    float df = smoothstep( .27, .26, q.y ) * smoothstep( .9, .88, q.x ); c = mix( c, vec3( .014 ) * ( .6 + .8 * step( .5, fract( p.x * 5.5 ) ) ), df ); 
    if (df > .0 && D < 12.) {
      vec2 weave = fract(vec2(p.x+p.y, p.x-p.y) * 84.);
      c *= 1. + .15 * df * (step(.5,weave.x) - step(.5,weave.y)) * (1. - smoothstep(4.,12.,D));
    }
    gR = mix(gR,.42,df); gM = mix( gM, 0., df ); gCoat *= 1. - df; c = mix( c, vec3( .004 ), smoothstep( .012 + a, .005, abs( tl - .003 ) ) * .8 );
    float hb = smoothstep( .02, .015, abs( q.y - 1.0 ) ) * smoothstep( .22, .2, X ); }
  if ( vW > .012 ) { // 刮痕：先露底漆，再露金属
    float n1 = texture2D( uNoise, vec2( p.z * .16 + p.x * .2, p.y * 6.3 + p.x * .4 ) ).r, n2 = texture2D( uNoise, vec2( p.z * 1.9 + p.x * 1.6, p.y * 2.4 + .4 ) ).g, n3 = texture2D( uNoise, p.zy * .55 + p.x * .3 ).r, k = n1 * .5 + n2 * .22 + n3 * .28, w = min( vW, 1. );
    float a2 = smoothstep( .70 - .27 * w, .75 - .25 * w, k ), b2 = smoothstep( .76 - .25 * w, .81 - .24 * w, k ); c = mix( c, c * .3 + vec3( .045 ), a2 * .8 ); gCoat *= 1. - a2; gR = mix( gR, .66, a2 ); c = mix( c, vec3( .15, .155, .165 ), b2 * .85 ); gR = mix( gR, .5, b2 ); gM = mix( gM, .55, b2 ); }
  float dirt = uDirt * smoothstep( .75, .2, y ) * ( .55 + .5 * h21( floor( p.yz * 40. ) ) ); c = mix( c, vec3( .16, .12, .08 ), dirt * .7 ); gR = mix( gR, .9, dirt * .8 ); gCoat *= 1. - dirt * .85; return c;
}`;
const CRACK = /* glsl */`
uniform float uIn; uniform vec2 uWs;
float cell( vec2 p ) { vec2 i = floor( p ), f = fract( p ); float a = 8., b = 8.; for ( int y = -1; y < 2; y++ ) for ( int x = -1; x < 2; x++ ) { vec2 g = vec2( x, y ), o = vec2( h21( i + g ), h21( i + g + 17.3 ) ); float d = length( g + o - f ); if ( d < a ) { b = a; a = d; } else b = min( b, d ); } return b - a; }
float web( vec2 p, vec2 c ) { vec2 d = p - c; float r = length( d ), a = atan( d.y, d.x ) * 2.86479, ai = floor( a ), w = fwidth( p.x ) + fwidth( p.y ), f = abs( fract( a ) - .5 - ( h21( vec2( ai, 3. ) ) - .5 ) * .5 - .07 * sin( r * 17. + ai * 2. ) ), l = 1. - smoothstep( .002, .004 + w * .8, f * r * .35 ), q = r * 7. + .5 * h21( vec2( ai, 7. ) ), g = abs( fract( q ) - .5 ) / 7.; l = max( l, ( 1. - smoothstep( .0015, .0035 + w * .8, g ) ) * .75 * step( .35, h21( vec2( ai, floor( q ) ) ) ) ); return l * exp( -r * 1.15 ) + .8 * smoothstep( .055, .02, r ); }
float cracks( vec2 p ) { float w = fwidth( p.x ) + fwidth( p.y ); float a = 1. - smoothstep( .012, .03 + w * 4., cell( p * 4.3 ) ), b = 1. - smoothstep( .015, .04 + w * 9., cell( p * 11. + 3.1 ) ); return clamp( a * .8 + b * .4 * step( .45, h21( floor( p * 1.7 ) ) ), 0., 1. ) * exp( -w * 6. ) + .05; }
`;
const numTex = (() => { let t; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff'; g.font = '900 88px Arial Black,Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('07', 64, 70); return t = new THREE.CanvasTexture(c); }; })();
const plateTex = new Map();
function plate(txt) { if (plateTex.has(txt)) return plateTex.get(txt); const c = document.createElement('canvas'); c.width = 440; c.height = 140; const g = c.getContext('2d'); const l = g.createLinearGradient(0, 0, 0, 140); l.addColorStop(0, '#1552c4'); l.addColorStop(1, '#0b3a98'); g.fillStyle = l; g.beginPath(); g.roundRect(0, 0, 440, 140, 14); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.roundRect(9, 9, 422, 122, 10); g.stroke(); g.fillStyle = '#fff'; g.font = '700 86px "Microsoft YaHei","PingFang SC",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 220, 75, 390); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; plateTex.set(txt, t); return t; }

const cache = new Map();
function geos(spec) {
  if (cache.has(spec.id)) return cache.get(spec.id); const B = new Body(spec), S = spec.shape, L = spec.L, hw = B.hw, out = { B }; out.body = B.build(); out.low = B.build(2.2); for (const q of [out.body, out.low]) { q.setAttribute('aP0', q.attributes.position); q.setAttribute('aN0', q.attributes.normal); } const zf = B.af - B.z0, zr = B.ar - B.z0; const plastic = [], paint = [], chrome = [];
  const strip = (rows, list, flip) => { const p = [], id = [], C = rows[0].length; for (const r of rows) for (const v of r) p.push(...v); for (let i = 0; i < rows.length - 1; i++) for (let c = 0; c < C - 1; c++) { const a = i * C + c, b = a + 1, e = a + C, f = e + 1; flip ? id.push(a, e, b, b, e, f) : id.push(a, b, e, b, f, e); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); list.push(g); };
  // 轮拱唇边与内衬
  for (const [dc, R, r] of [[B.af, B.Rf, B.rf], [B.ar, B.Rr, B.rr]]) for (const sg of [1, -1]) { const lip = [], well = []; const a0 = Math.asin(clamp((B.sill(dc) + .012 - r) / R, -1, 1)); for (let i = 0; i <= 30; i++) { const a = a0 + (Math.PI - 2 * a0) * i / 30, z = Math.cos(a), y = Math.sin(a), at = (rr, ox) => { const d = dc + z * rr, yy = r + y * rr, x = B.sideX(d, yy) + ox; return [x * sg, yy, B.bend(x, yy, d)]; }; const w = S.box ? .075 : .03; const fe = smooth(0, 5, Math.min(i, 30 - i)); lip.push([at(R + w * fe, -.004), at(R + w * .6 * fe, (S.box ? .022 : .009) * fe - .002), at(R - .004, (S.box ? .024 : .009) * fe - .002), at(R - .012, -.03)]); const e = at(R - .012, -.03); well.push([e, [sg * (hw * .5), e[1], e[2]]]); } strip(lip, S.box ? plastic : paint, sg < 0); strip(well, plastic, sg < 0); const disc = new THREE.CircleGeometry(R, 24); disc.rotateY(sg > 0 ? Math.PI / 2 : -Math.PI / 2); disc.translate(sg * hw * .5, r, dc - B.z0); plastic.push(disc); }
  const box = (l, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); l.push(g); };
  const ell = (l, x, y, z, a, b, c) => { const g = new THREE.SphereGeometry(1, 16, 12); g.scale(a, b, c); g.translate(x, y, z); l.push(g); };
  // 后视镜
  const md = B.cowl + (S.box ? .28 : .42), my = B.belt(md) + .075, mx = B.sideX(md, B.belt(md) - .01); out.mir = [mx, my, md - B.z0]; for (const sg of [1, -1]) { const k = S.box ? 1.35 : 1; 
    const mount = (geo) => {
      geo.rotateX(-.121); geo.rotateY(sg < 0 ? .307 : -.489);
      geo.translate(sg * (mx + .10), my + .02*k, md - B.z0 + .052);
      return geo;
    };
    const cover = new THREE.SphereGeometry(1,32,10,0,2*Math.PI,0,Math.PI * .495);
    cover.rotateX(-Math.PI/2); cover.scale(.101,.061*k,.113); paint.push(mount(cover));
    box(plastic, sg*(mx+.02), my-.045, md-B.z0+.01, .13,.022,.05,0,0,sg*.35);
    const seal = new THREE.TorusGeometry(1,.092,6,36);
    seal.scale(.093,.054*k,.098); plastic.push(mount(seal));
    const m = new THREE.SphereGeometry(1,32,6,0,Math.PI*2,0,.22);
    m.rotateX(Math.PI/2); m.scale(.408,.233*k,.29);
    m.translate(0,0,-.280); mount(m); chrome.push(m); }
  // 前唇 / 侧裙 / 扩散器
  if (!S.box) { const rows = [], sy = B.sill(.1); for (let i = 0; i <= 20; i++) { const x = (i / 10 - 1) * hw * .93, z = B.bend(x, sy, 0) + .015, o = spec.cl > .4 ? .07 : .03; rows.push([[x, sy + .03, z + .12], [x, sy + .012, z - o], [x, sy - .012, z - o], [x, sy - .012, z + .3]]); } strip(rows, plastic, false); for (const sg of [1, -1]) box(plastic, sg * (B.side((B.af + B.ar) / 2) * .955), B.sill(2) + .012, 0, .07, .05, spec.wb - B.Rf - B.Rr - .06); if (spec.cl > .15) for (let i = -2; i <= 2; i++) box(plastic, i * hw * .23, B.sill(L) + .02, L - B.z0 - .2, .012, .13, .34, -.22); }
  // 排气
  const ex = spec.cyl ? S.mid ? [[-.13, .42], [.13, .42]] : S.wing === 4 ? [[-.07, .2], [.07, .2]] : spec.cyl >= 6 ? [[-.62, .115], [-.52, .115], [.52, .115], [.62, .115]] : [[-.55, .115], [.55, .115]] : []; out.ex = ex.map(([x, y]) => { const yy = B.sill(L) + y + .02, z = L - B.z0 - .02; const g = new THREE.CylinderGeometry(.045, .043, .14, 18, 1, true); g.rotateX(Math.PI / 2); g.translate(x, yy, z - .02); chrome.push(g); const c = new THREE.CircleGeometry(.041, 16); c.translate(x, yy, z - .01); plastic.push(c); return [x, yy, z + .06]; });
  // 尾翼
  const tY = B.top(L - .12), tz = L - B.z0; out.wingAt = [tY, tz]; if (S.wing === 1) { const d0 = B.roofR + (S.box ? 0 : .02), y = B.top(d0); const rows = []; for (let i = 0; i <= 12; i++) { const x = (i / 6 - 1) * hw * .60, c = Math.abs(x / hw); rows.push([[x, y - .012 - c * c * .05, d0 - B.z0 - .1], [x, y + .03 - c * c * .06, d0 - B.z0 + .12], [x, y + .022 - c * c * .06, d0 - B.z0 + .26], [x, y - .012 - c * c * .06, d0 - B.z0 + .25], [x, y - .05 - c * c * .05, d0 - B.z0 + .06]]); } 
    strip(rows, plastic, true);
    // Lower diffuser and recessed exhaust outlets on the two hatchbacks.
    const lip = [];
    for (let i = -16; i <= 16; ++i) {
      const x = hw * .88 * i/16, y = B.sill(L), z = B.bend(x,y,L);
      lip.push([[x,y+.088,z-.012], [x,y+.018,z+.034], [x,y-.012,z+.031], [x,y-.011,z-.17]]);
    }
    strip(lip,plastic,true);
    for (const x of [-.37,-.16,.16,.37]) box(plastic,x,B.sill(L)+.012,tz-.085,.013,.117,.278,-.18);
    for (const [x,y,z] of out.ex) {
      const tip = new THREE.TorusGeometry(.046,.005,6,32);
      tip.translate(x,y,z-.01); chrome.push(tip);
      const pipe = new THREE.CircleGeometry(.042,24);
      pipe.translate(x,y,z-.017); plastic.push(pipe);
    }
  }
  if (S.wing === 2) { const rows = []; for (let i = 0; i <= 16; i++) { const x = (i / 8 - 1) * hw * .80, c = Math.pow(Math.abs(x / hw), 2.6), z = B.bend(x, tY, L) - c * .02; rows.push([[x, tY - .03 - c * .05, z - .22], [x, tY + .035 - c * .05, z - .05], [x, tY + .034 - c * .05, z - .035], [x, tY - .03 - c * .05, z - .04]]); } strip(rows, S.mid ? plastic : paint, true); }
  if (S.wing >= 3) { const h = S.wing === 4 ? .33 : .24, wy = tY + h, wz = tz - (S.wing === 4 ? .16 : .24), ww = hw * (S.wing === 4 ? .97 : .88), chord = S.wing === 4 ? .30 : .26, tgt = S.wing === 4 ? plastic : paint; const rows = []; for (let i = 0; i <= 14; i++) { const x = (i / 7 - 1) * ww, prof = [[-.5, 0], [-.3, .032], [.1, .034], [.5, .055], [.5, .046], [.1, -.004], [-.3, -.016], [-.5, 0]]; rows.push(prof.map(([a, b]) => [x, wy + b, wz + a * chord])); } strip(rows, tgt, true); for (const sg of [1, -1]) { box(tgt, sg * ww, wy + .005, wz, .014, .13, chord * 1.12); const g = S.wing === 4 ? .42 : .72; box(plastic, sg * hw * g, (tY + wy) / 2 - .02, wz + .01, .022, h + .06, .13, .15); } }
  if (S.box) { // 备胎、行李架、防撞杠
    const g = new THREE.CylinderGeometry(B.rr * .95, B.rr * .95, .25, 28); g.rotateX(Math.PI / 2); g.translate(.05, 1.02, L - B.z0 + .11); plastic.push(g); for (const sg of [1, -1]) { box(plastic, sg * hw * .74, spec.H + .045, (B.roofF + B.roofR) / 2 - B.z0, .035, .035, B.roofR - B.roofF - .5); for (let i = 0; i < 4; i++) box(plastic, sg * hw * .74, spec.H + .015, B.roofF + .4 + i * .65 - B.z0, .03, .06, .05); box(plastic, sg * (hw - .04), .36, 0, .13, .035, spec.wb - B.Rf - B.Rr - .1); } box(plastic, 0, .58, -B.z0 - .03, hw * 1.72, .2, .14); box(plastic, 0, .56, L - B.z0 + .02, hw * 1.72, .18, .12); }
  else { ell(plastic, 0, B.top(B.roofR - .15) + .028, B.roofR - .15 - B.z0, .02, .04, .09); }
  // 内饰
  const inn = [], c0 = B.cowl - B.z0, by = B.belt(B.cowl + .3), fl = S.sill + .1, sy = Math.max(fl + .16, spec.H - 1.17); box(inn, 0, by - .10, c0 + .33, hw * 1.62, .17, .5); box(inn, 0, by - .3, c0 + .36, hw * 1.6, .4, .34); box(inn, 0, sy + .05, c0 + .95, .22, .25, .95); box(inn, 0, fl, c0 + 1.2, hw * 1.7, .05, 2.2); const rowsN = S.doors === 4 ? 2 : 1; for (let r = 0; r < rowsN; r++) for (const sg of [1, -1]) { const x = sg * .37 * (hw / .93), z = c0 + 1.12 + r * .88; if (z > B.deck - B.z0 - .4) continue; const av = B.top(z + .42 + B.z0) - .13 - sy, q = Math.min(1, av / .85); if (q < .6 && r) continue; const st = (l, yy, zz, w, h, d, rx) => { const g = new THREE.BoxGeometry(w, h, d, 3, 3, 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 - .16 * Math.pow(Math.abs(p.getY(i) / (h / 2)), 3) * (h > .3 ? 1 : 0); p.setX(i, p.getX(i) * k); } g.rotateX(rx); g.computeVertexNormals(); g.translate(x, yy, zz); l.push(g); }; st(inn, sy, z, .5, .15, .5, .1); st(inn, sy + .36 * q, z + .30, .48, .64 * q, .13, .26); box(inn, x, sy + .76 * q, z + .40, .25, .17 * q, .09, .2); }
  const wy = by - .035, wz = c0 + .62, ex0 = -.37 * (hw / .93); out.wheelPos = [ex0, wy, wz]; out.eye = [ex0, Math.min(spec.H - .165, by + .246), c0 + 1.10]; const sw = []; { const t = new THREE.TorusGeometry(.175, .020, 14, 64); sw.push(t); for (const a of [0, Math.PI, -Math.PI / 2]) { const g = new THREE.BoxGeometry(.15, .039, .018); g.translate(.095, 0, 0); g.rotateZ(a); sw.push(g); } const h = new THREE.CylinderGeometry(.061, .054, .038, 32); h.rotateX(Math.PI / 2); sw.push(h); } out.steer = mergeBoxes(sw);
  const dr = []; ell(dr, ex0, out.eye[1] + .03, c0 + 1.17, .125, .145, .145); { const g = new THREE.CapsuleGeometry(.17, .3, 5, 12); g.scale(1.15, 1, .72); g.rotateX(.2); g.translate(ex0, sy + .36, c0 + 1.24); dr.push(g); for (const sg of [1, -1]) { const a = new THREE.CapsuleGeometry(.045, .42, 4, 8); a.rotateX(1.25); a.rotateY(sg * .1); a.translate(ex0 + sg * .19, sy + .42, c0 + .93); dr.push(a); } } out.driver = mergeBoxes(dr); out.plastic = mergeBoxes(plastic); out.paint = mergeBoxes(paint); out.chrome = mergeBoxes(chrome); 
    box(inn,ex0,by+.01,c0+.50,.385,.187,.10,-.26);
    box(inn,ex0,by+.111,c0+.51,.394,.017,.097,-.18);
    for(const x of [0,hw*.64]) {
      const length = x===0 ? .235 : .175;
      box(inn,x,by-.06,c0+.585,length+.03,.104,.017);
      for(let j=0;j<6;j++) box(inn,x,by-.098+j*.015,c0+.601,length,.005,.02,-.22);
    }
    out.inner = mergeBoxes(inn); out.dash = [ex0, by - .055, c0 + .585]; out.zf = zf; out.zr = zr; out.plateF = [0, B.sill(0) + (S.box ? .24 : .17), B.bend(0, B.sill(0) + .17, 0) - .022]; out.plateR = [0, lerp(B.sill(L), B.top(L), S.box ? .32 : S.mid || S.wing === 4 ? .47 : .44), 0]; out.plateR[2] = B.bend(0, out.plateR[1], L) + .012; if (S.box) out.plateR[0] = -.5; cache.set(spec.id, out); return out;
}
// ---- 车轮 ----
const wheelCache = new Map();
function wheelGeo(t, style, side) {
  const k = t.join() + style; if (wheelCache.has(k)) return wheelCache.get(k); const w = t[0] / 1000, R = tyreR(t), rr = t[2] * .0127 + .006, h = w / 2; const pr = [[rr - .012, -h * .80], [rr + .006, -h * .86], [rr + (R - rr) * .45, -h * 1.0], [R - .022, -h * .95], [R - .004, -h * .80], [R, -h * .55]]; const g1 = [-.36, -.12, .12, .36]; let last = -.55; for (const g of g1) { pr.push([R, (g - .035) * h * 1.0]); pr.push([R - .008, (g - .025) * h]); pr.push([R - .008, (g + .025) * h]); pr.push([R, (g + .035) * h]); } for (const p of pr.slice(0, 6).reverse()) pr.push([p[0], -p[1]]);
  const tyre = new THREE.LatheGeometry(pr.map((p) => new THREE.Vector2(p[0], p[1])), 44); tyre.rotateZ(Math.PI / 2); // 轴沿 x
  const L = []; const off = h * .62; const barrel = new THREE.LatheGeometry([[rr, -h * .84], [rr - .014, -h * .8], [rr - .03, -h * .3], [rr - .036, h * .35], [rr - .016, h * .78], [rr + .002, h * .84], [rr + .004, h * .88], [rr - .006, h * .87], [rr - .02, h * .74]].map((p) => new THREE.Vector2(p[0], p[1])), 44); barrel.rotateZ(-Math.PI / 2); L.push(barrel);
  const spoke = (a, r0, r1, w0, w1, x0, x1, th, tw = 0) => { const p = [], id = [], M = 7; for (let i = 0; i <= M; i++) { const u = i / M, r = lerp(r0, r1, u), ww = lerp(w0, w1, u) / 2, x = lerp(x0, x1, Math.pow(u, 1.6)), aa = a + tw * u, c = Math.cos(aa), s = Math.sin(aa); for (const [e, f] of [[-1, -th], [-.8, 0], [.8, 0], [1, -th]]) p.push(x + f, r * c - e * ww * s, r * s + e * ww * c); } for (let i = 0; i < M; i++) for (let c = 0; c < 3; c++) { const q = i * 4 + c; id.push(q, q + 4, q + 1, q + 1, q + 4, q + 5); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); const n = g.toNonIndexed(); n.computeVertexNormals(); n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); L.push(n); };
  const re = rr - .015, T2 = Math.PI * 2; if (style === 0) for (let i = 0; i < 5; i++) for (const s of [-1, 1]) spoke(i / 5 * T2 + s * .085, .05, re, .034, .036, off - .012, off, .035, s * .1); else if (style === 1) for (let i = 0; i < 10; i++) spoke(i / 10 * T2, .05, re, .03, .027, off - .02, off + .004, .034); else if (style === 2) for (let i = 0; i < 14; i++) for (const s of [-1, 1]) spoke(i / 14 * T2, .055, re, .014, .014, off - .02, off, .022, s * .42); else if (style === 3) for (let i = 0; i < 6; i++) spoke(i / 6 * T2, .045, re, .058, .075, off - .015, off + .006, .045); else if (style === 4) for (let i = 0; i < 22; i++) spoke(i / 22 * T2, .07, re, .013, .034, off - .01, off, .02, .22); else { const g = new THREE.LatheGeometry([[0, h * .3], [.07, h * .34], [.1, h * .2], [re * .75, h * .42], [re, h * .3]].map((p) => new THREE.Vector2(p[0], p[1])), 32); g.rotateZ(-Math.PI / 2); L.push(g); }
  const hub = new THREE.CylinderGeometry(.052, .064, .045, 20); hub.rotateZ(-Math.PI / 2); hub.translate(off - .015, 0, 0); L.push(hub); 
    const lip = new THREE.TorusGeometry(rr-.007,.004,6,44);
    lip.rotateY(Math.PI/2); lip.translate(h*.887,0,0); L.push(lip);
    for (let j = 0; j < 5; ++j) {
      const angle = j * T2 / 5;
      const stud = new THREE.CylinderGeometry(.008,.009,.01,6);
      stud.rotateZ(-Math.PI/2); stud.translate(off+.013,.036*Math.cos(angle),.036*Math.sin(angle)); L.push(stud);
    }
    const rim = mergeBoxes(L); const D = []; const rot = new THREE.CylinderGeometry(rr * .74, rr * .74, .028, 36); rot.rotateZ(Math.PI / 2); rot.translate(h * .02, 0, 0); D.push(rot); const disc = mergeBoxes(D); const cal = new THREE.CylinderGeometry(rr * .79, rr * .79, .075, 8, 1, false, -.36, .72); cal.rotateZ(Math.PI / 2); cal.translate(h * .02, 0, 0); const o = { tyre, rim, disc, cal }; wheelCache.set(k, o); return o;
}
const M = {}; const mats = () => { if (M.tyre) return M; M.tyre = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: .88 }); M.plastic = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: .62, side: THREE.DoubleSide }); 
    M.chrome = hook(new THREE.MeshStandardMaterial({color:0xc1c7d0, roughness:.085, metalness:.97, side:THREE.DoubleSide}), {
      key: 'mirrorMetal', uniforms: { uProfile: horizon.uniform },
      fpars:profileGLSL, fragment:{ lights_fragment_maps:localLight }
    }); M.inner = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: .85 }); M.disc = new THREE.MeshStandardMaterial({ color: 0x4c4f52, roughness: .42, metalness: .9 }); M.driver = new THREE.MeshStandardMaterial({ color: 0x20242b, roughness: .6 }); return M; };
const RIMC = [0xb9bec2, 0x17191b, 0x8a7440, 0xe9ecee, 0x55595d, 0x9aa0a4], CALC = [0xc4161c, 0xe3b505, 0x1d5fd0, 0x9ea3a8];
const pad = (a) => { const o = a.map((p) => new THREE.Vector2(p[0], p[1])); while (o.length < 6) o.push(o[o.length - 1].clone()); return o; };

export class CarModel {
  constructor(spec, cfg = {}, { cockpit = false } = {}) {
    const g = geos(spec), B = g.B, m = mats(), S = spec.shape, L = spec.L; this.spec = spec; this.g = g; this.group = new THREE.Group(); this.group.rotation.order = 'YXZ'; const mid = (B.cowl + .06), dB = S.doors === 4 ? lerp(B.cowl, B.ar, .52) : lerp(B.cowl, B.ar, .74);
    this.u = { uWs: { value: new THREE.Vector2(.3, B.cowl * .5 + B.roofF * .5 - B.z0) }, uBk: { value: new THREE.Vector4(0, 0, 0, 0) }, uLt: { value: new THREE.Vector4(0, 0, 0, 0) }, uHatch: { value: S.wing === 1 ? 1 : 0 }, uProfile: horizon.uniform, uGH: { value: new THREE.Vector4(B.cowl, B.roofF, B.roofR, S.box ? 99 : B.deck) }, uSG: { value: new THREE.Vector4(B.cowl + (S.box ? .12 : .2), S.box ? L - .22 : lerp(B.roofR, B.deck, S.doors === 4 ? .55 : .30) + (S.mid ? -.35 : 0), S.box ? L - .24 : B.roofR + (S.mid ? -.25 : .02), S.box ? B.ar + .02 : 0) }, uFYR: { value: new THREE.Vector4(B.sill(0) + .02, B.top(.06), B.sill(L), B.top(L - .05)) }, uAxF: { value: new THREE.Vector4(g.zf, B.rf, B.Rf, B.af) }, uAxR: { value: new THREE.Vector4(g.zr, B.rr, B.Rr, B.ar) }, uHW: { value: B.hw }, uBPil: { value: dB }, uLen: { value: L }, uZF: { value: -B.z0 }, uZR: { value: L - B.z0 }, uBox: { value: S.box ? 1 : 0 }, uDoor: { value: new THREE.Vector4(mid, dB, S.doors === 4 ? B.ar - .04 + (S.box ? -.1 : 0) : 0, 1) },
      uHL: { value: pad(spec.face.hl) }, uGR: { value: pad(spec.face.gr) }, uLO: { value: pad(spec.face.lo) }, uSI: { value: pad(spec.face.si) }, uTL: { value: pad(spec.face.tl) }, uC: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uFin: { value: 0 }, uLiv: { value: 0 }, uHead: { value: 0 }, uBrake: { value: 0 }, uRev: { value: 0 }, uDirt: { value: 0 }, uNum: { value: numTex() }, uIn: { value: 0 } };
    this.matBody = hook(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: .078, side: THREE.DoubleSide }), { key: 'carbody', uniforms: this.u, vpars: VPARS, vertex: { begin_vertex: VBEGIN }, fpars: BODY_FS + profileGLSL, fragment: { lights_fragment_maps: localLight, map_fragment: 'diffuseColor.rgb = bodyShade();', roughnessmap_fragment: 'float roughnessFactor = gR;', metalnessmap_fragment: 'float metalnessFactor = gM;', emissivemap_fragment: 'totalEmissiveRadiance += gEm;', lights_physical_fragment: '#include <lights_physical_fragment>\n material.clearcoat *= gCoat;' } });
    this.matGlass = hook(new THREE.MeshPhysicalMaterial({ color: 0x091017, ior: 1.62, roughness: .069, metalness: .045, transparent: true, opacity: .74, depthWrite: false, envMapIntensity: 1.2 }), { key: 'carglass', uniforms: this.u, vpars: VPARS, vertex: { begin_vertex: VBEGIN }, fpars: REGION + HASH + CRACK + profileGLSL, fragment: { lights_fragment_maps: localLight, map_fragment: "\n  vec2 gg = glassR(); if (gg.x < .5 || gg.x > 1.5) discard;\n  float pane = vQ.y > 5. ? ( vQ.x < uGH.y + .1 ? uBk.x : uBk.y ) : ( vP.x < 0. ? uBk.z : uBk.w ); float crk = 0.;\n  if ( pane > .5 ) { vec2 cp = vQ.y > 5. ? vP.xz : vP.zy; if ( pane > 1.5 && gg.y > .02 + .075 * h21( floor( cp * 13. ) ) ) discard; crk = vQ.y > 5. && vQ.x < uGH.y + .1 ? max( web( cp, uWs ), web( cp, uWs * vec2( -1.35, 1. ) + vec2( 0., .22 ) ) * .8 ) : cracks( cp ); }\n  float fr = pow(1. - clamp(abs(dot(normalize(vViewPosition), normalize(vNormal))),0.,1.), 3.);\n  bool windscreen = vQ.y > 5. && vQ.x < uGH.y;\n  float frit = 1. - smoothstep(.003, .018, gg.y);\n  diffuseColor.a = mix(windscreen ? .66 : .87, .99, max(fr, frit));\n  diffuseColor.rgb *= 1. - .79 * frit;\n  if (vQ.y > 5. && !windscreen) {\n    float wire = abs(fract(vQ.x * 26.) - .5);\n    float vis = (1. - smoothstep(.005,.021,fwidth(vQ.x))) * (1. - smoothstep(.012,.042,wire));\n    diffuseColor.rgb += vec3(.05,.018,.006) * vis;\n  }\n  diffuseColor.rgb += crk * .55; diffuseColor.a = uIn > .001 ? crk * .7 : max( diffuseColor.a, crk * .95 );\n", emissivemap_fragment: 'if ( uIn > .001 ) { totalEmissiveRadiance += crk * uIn * vec3( .3, .33, .36 ); diffuseColor.rgb *= .2; }', roughnessmap_fragment: 'float roughnessFactor = uIn > .001 ? 1. : roughness;' } });
    this.matPaint = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: .04, side: THREE.DoubleSide }); const add = (geo, mat, cast = true) => { const o = new THREE.Mesh(geo, mat); o.castShadow = cast; o.receiveShadow = true; this.shell.add(o); return o; }; this.shell = new THREE.Group(); this.group.add(this.shell); 
    this.body = add(g.body, this.matBody);
    this.body.onBeforeRender = () => {
      if (this.dc || this.inShowroom) {
        const p = this.group.position;
        horizon.update(p.x, p.y+1.1, p.z);
      }
    }; this.trimP = add(g.paint, this.matPaint); this.plastic = add(g.plastic, m.plastic); this.chrome = add(g.chrome, m.chrome, false); this.inner = add(g.inner, m.inner, false); this.driver = add(g.driver, m.driver, false); const mi = cockpit ? hook(new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: .8 }), { key: 'carinner', uniforms: { uIn: this.u.uIn, uWheelX:{ value:g.dash[0] }, uDashTop:{ value:g.dash[1]+.055 } }, 
    vpars: 'varying vec3 vCabin;',
    vertex: { begin_vertex: 'vec3 transformed = position; vCabin = position;' },
    fpars: HASH + 'uniform float uIn, uDashTop, uWheelX; varying vec3 vCabin;',
    fragment: { map_fragment: "\n  vec3 p = vCabin;\n  float grain = h21(floor((p.xz + p.y * vec2(.39, .91)) * 980.));\n  diffuseColor.rgb *= .77 + .40 * grain;\n  if (p.y < .21) {\n    float r = length(p.xy);\n    if (r > .148) {\n      if (p.y > .148 && abs(p.x) < .009) diffuseColor.rgb = vec3(.74,.22,.042);\n      float seam = 1. - smoothstep(.001,.002,abs(r-.159));\n      diffuseColor.rgb += vec3(.145,.045,.012)*seam*step(.23, fract(atan(p.x,p.y)*167.));\n    } else if (r > .055) {\n      diffuseColor.rgb *= vec3(3.5,3.8,4.1);\n      if (abs(p.x) > .065 && abs(p.x) < .126 && abs(p.y) < .012)\n        diffuseColor.rgb *= .19 + .47 * step(.87,fract(p.x * 48.));\n    } else {\n      diffuseColor.rgb += vec3(.23) * (1. - smoothstep(.001,.002, abs(r-.043)));\n      if (abs(p.x) < .022 && abs(p.y + abs(p.x)*.65 - .006) < .003)\n        diffuseColor.rgb = vec3(.41,.48,.55);\n    }\n  } else {\n    float edge = abs(p.y - uDashTop + .042);\n    float piping = (1. - smoothstep(.001,.003,edge)) * step(.212,abs(p.x-uWheelX));\n    float stitch = (1.-smoothstep(.0004,.0013,abs(edge-.008))) * step(.36,fract(p.x*105.));\n    diffuseColor.rgb += vec3(.13,.15,.17)*piping + vec3(.13,.054,.016)*stitch;\n    float twill = sin((p.x + p.y*.55)*1420.) * sin((p.y-p.x*.55)*1420.);\n    diffuseColor.rgb *= 1. + .2*twill*(1. - smoothstep(.04,.05,edge));\n    diffuseColor.rgb *= mix(.54,1.,smoothstep(uDashTop-.12,uDashTop,p.y));\n  }\n", emissivemap_fragment: 'totalEmissiveRadiance += uIn * diffuseColor.rgb * vec3( .95, 1., 1.08 ) * ( .5 + 1.3 * max( 0., inverseTransformDirection( normal, viewMatrix ).y ) );' } }) : m.inner; if (cockpit) this.inner.material = mi; this.sw = add(g.steer, mi, false); this.sw.position.set(...g.wheelPos); this.sw.rotation.x = -.42; this.sw.rotation.order = 'XZY'; this.glass = add(g.body, this.matGlass, false); this.glass.renderOrder = 6; this.glass.receiveShadow = false;
    const pg = new THREE.PlaneGeometry(.44, .14); this.pm = new THREE.MeshStandardMaterial({ roughness: .4 }); this.pf = add(pg, this.pm, false); this.pf.position.set(...g.plateF); this.pf.rotation.y = Math.PI; this.pr = add(pg, this.pm, false); this.pr.position.set(...g.plateR); if (S.mid || spec.id === 'r') { this.pf.visible = false; this.noPlate = true; }
    this.wheels = []; 
    this.rimMat = hook(new THREE.MeshStandardMaterial({ metalness: .79, roughness: .217, side: THREE.DoubleSide }), {
      key: 'machinedRim', vpars:'varying vec3 vRim; varying vec3 vAxle;',
      vertex: { begin_vertex:'vec3 transformed = position; vRim = position; vAxle = normal;' },
      fpars: 'varying vec3 vRim; varying vec3 vAxle;' + profileGLSL, uniforms: { uProfile: horizon.uniform },
      fragment: { lights_fragment_maps: localLight, map_fragment: `
        float r = length(vRim.yz);
        float face = smoothstep(.43,.91,abs(normalize(vAxle).x)) * step(.025,vRim.x);
        diffuseColor.rgb *= mix(.085,.93,face);
        if (r < .026) diffuseColor.rgb = vec3(.024,.030,.035);
        if (r > .21) diffuseColor.rgb += vec3(.08) * face;
      ` }
    }); this.calMat = new THREE.MeshStandardMaterial({ roughness: .4 }); this.apply(cfg);
    const tr = spec.W / 2 - spec.tyre[0] / 2000 - .035, tf = spec.W / 2 - (spec.tyreF || spec.tyre)[0] / 2000 - .035; this.wx = [-tf, tf, -tr, tr]; this.wz = [g.zf, g.zf, g.zr, g.zr]; this.rest = [B.rf, B.rf, B.rr, B.rr];
    for (let i = 0; i < 4; i++) { const w = new THREE.Group(), sp = new THREE.Group(), t = i < 2 ? spec.tyreF || spec.tyre : spec.tyre, wg = wheelGeo(t, cfg.rim | 0); const mk = (ge, ma, p) => { const o = new THREE.Mesh(ge, ma); o.castShadow = ma !== m.disc; o.receiveShadow = true; p.add(o); return o; }; const ty = mk(wg.tyre, m.tyre, sp), ri = mk(wg.rim, this.rimMat, sp); mk(wg.disc, m.disc, sp); const ca = mk(wg.cal, this.calMat, w); ca.rotation.x = i < 2 ? .5 : -.5 + Math.PI * 0; if (i % 2 === 0) { sp.scale.x = -1; ca.scale.x = -1; } w.add(sp); w.position.set(this.wx[i], this.rest[i], this.wz[i]); this.group.add(w); this.wheels.push({ w, sp, ri, ty, x0: this.wx[i], z0: this.wz[i] }); }
    if (cockpit) this.dash();
  }
  apply(cfg) {
    this.cfg = { c: this.spec.col, c2: 0x101215, f: 0, rim: 0, livery: 0, ...cfg }; const c = this.cfg; this.u.uC.value.set(c.c); this.u.uC2.value.set(c.c2); this.u.uFin.value = c.f; this.u.uLiv.value = c.livery; const p = this.matPaint; p.color.set(c.c); p.metalness = [.37, .72, .1, .55][c.f] ?? .3; p.roughness = [.31, .27, .62, .24][c.f] ?? .4; p.clearcoat = c.f === 2 ? 0 : 1; this.rimMat.color.set(RIMC[c.rim] ?? RIMC[0]); this.calMat.color.set(CALC[(c.c >> 4) % 4]); const t = plate(c.plate || '地平·HW88'); this.pm.map = t; this.pm.needsUpdate = true;
    if (this.wheels.length) for (let i = 0; i < 4; i++) { const t2 = i < 2 ? this.spec.tyreF || this.spec.tyre : this.spec.tyre; this.wheels[i].ri.geometry = wheelGeo(t2, c.rim | 0).rim; }
  }
  dash() { const c = this.dc = document.createElement('canvas'); c.width = 768; c.height = 256; this.dt = new THREE.CanvasTexture(c); this.dt.colorSpace = THREE.SRGBColorSpace; this.dt.generateMipmaps = false; this.dt.minFilter = THREE.LinearFilter; const m = new THREE.Mesh(new THREE.PlaneGeometry(.327, .109), new THREE.MeshBasicMaterial({ map: this.dt })); m.position.set(this.g.dash[0], this.g.dash[1] + .087, this.g.dash[2] - .028); m.rotation.x = -.25; this.shell.add(m); this.dashM = m; m.visible = false; }
  drawDash(kmh, gear, rpm, max, lum = 3) {
  if (!this.dc) return;
  this.dashM.material.color.setScalar(lum);
  const stamp = performance.now();
  if (stamp - this.lastDash < 33) return;
  this.lastDash = stamp;
  const c = this.dc.getContext('2d'), speed = Math.max(0, Math.round(kmh));
  const ratio = Math.max(0, Math.min(1, rpm / max));
  const lamp = ratio > .9 ? '#ff3432' : '#ff9842';
  c.save();
  c.scale(2,2);
  const bg = c.createLinearGradient(0,0,0,128);
  bg.addColorStop(0,'#202a37'); bg.addColorStop(.69,'#080e16'); bg.addColorStop(1,'#171f27');
  c.fillStyle = bg; c.fillRect(0,0,384,128);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  function gauge(cx, f, accent) {
    const a0 = .78*Math.PI, arc = 1.44*Math.PI;
    function ring(r,w,a,b,color) {
      c.beginPath(); c.arc(cx,65,r*.82,a0+a*arc,a0+b*arc); c.lineWidth=w; c.strokeStyle=color; c.stroke();
    }
    ring(55,1.4,0,1,'#748999');
    ring(48,5,0,1,'#344451');
    if (f > .001) ring(48,5,0,f,accent);
    if (cx < 190) ring(55,3,.87,1,'#ff4130');
    for (let i=0;i<=32;i++) ring(41,i%4===0 ? 8 : 3,i/32,i/32+.005,'#f7fbff');
  }
  gauge(91,ratio,lamp);
  gauge(293,Math.min(speed/330,1),'#53ebdf');
  c.fillStyle='#fff'; c.font='italic 700 58px Arial'; c.fillText(speed,188,60);
  c.font='700 39px Arial'; c.fillText(gear,91,65);
  c.font='700 19px Arial'; c.fillText(Math.round(rpm/10)*10,293,65);
  c.fillStyle='#b7d6e9'; c.font='700 14px Arial'; c.fillText('KM/H',192,102); c.fillText('RPM',293,90); c.fillText('GEAR',91,101);
  c.restore(); this.dt.needsUpdate = true;
}
  setCockpit(on) { this.cock = on; this.driver.visible = !on; if (this.dashM) this.dashM.visible = on; this.matGlass.opacity = on ? .12 : .74; this.pane(); }
  // 驾驶舱内平时不画玻璃；风挡开裂后从里侧画裂纹
  pane() { const ck = this.cock && this.u.uBk.value.x === 1, sd = ck ? THREE.BackSide : THREE.FrontSide; this.glass.visible = !this.cock || ck; if (this.matGlass.side !== sd) { this.matGlass.side = sd; this.matGlass.needsUpdate = true; } }
  // 同步车损外观；crush.ver 变化才重建，且每 50 ms 至多一次
  hurt(c, dt) { let d = this.dmg; if (!d) { if (!c.ver || !c.any) return; d = this.dmg = new CarDamage(this, c); d.wait = 0; } d.wait -= dt; if (c.ver === d.at || d.wait > 0) return; d.at = c.ver; d.wait = .05; if (c.any) d.rebuild(); else d.heal(); this.pane(); }
  shift() { if (this.dmg?.on) this.wheels.forEach((w, i) => { const o = this.dmg.wh[i]; w.w.position.x = w.x0 + o[0]; w.w.position.z = w.z0 + o[1]; w.w.rotation.z = o[2]; }); }
  // o: 组局部姿态数据：wheel[i]={hy(轮心车身系y, 相对 CG),steer,rot}，cgh
  pose(sim) { if (this.dc) horizon.terrain(sim.ground); const c = sim.cgh; for (let i = 0; i < 4; i++) { const h = sim.wh[i], w = this.wheels[i]; w.w.position.y = h.hy + c; w.w.rotation.y = -h.steer; w.sp.rotation.x = -h.rot; } this.sw.rotation.z = -(sim.st || 0) * 9; this.shift(); }
  poseNet(steer, dist, dt) { for (let i = 0; i < 4; i++) { const w = this.wheels[i]; w.w.rotation.y = i < 2 ? -steer : 0; w.sp.rotation.x -= dist / this.rest[i]; w.w.position.y = this.rest[i]; } this.sw.rotation.z = -steer * 9; this.shift(); }
  lights(head, brake, rev) { this.u.uHead.value = head; this.u.uBrake.value += (brake - this.u.uBrake.value) * .4; this.u.uRev.value = rev; }
  lod(d) { this.inShowroom = d === 1 || d === 5; const g = this.dmg?.on ? this.dmg.geo : d > 90 ? this.g.low : this.g.body; if (this.body.geometry !== g) { this.body.geometry = this.glass.geometry = g; } const n = d < 60; this.chrome.visible = this.inner.visible = this.sw.visible = n; if (!this.cock) this.driver.visible = n; }
  dispose() { this.dmg?.dispose(); this.group.removeFromParent(); this.matBody.dispose(); this.matGlass.dispose(); this.matPaint.dispose(); this.rimMat.dispose(); this.calMat.dispose(); this.pm.dispose();
    this.pf.geometry.dispose();
    if (this.dashM) {
      this.dashM.geometry.dispose(); this.dashM.material.dispose();
      this.dt.dispose(); this.inner.material.dispose();
    } }
}
// ---- 车流：同一套车身几何的实例化简版（每车型 2 次绘制） ----
export class TrafficMesh {
  constructor(spec, n) {
    const g = geos(spec), B = g.B, src = new CarModel(spec, { c: 0xffffff, f: 0 }); this.u = { ...src.u, uHead: { value: 0 }, uBrake: { value: 0 }, uOp: { value: 1 } }; this.n = n; this.spec = spec; this.g = g;
    const fs = BODY_FS.replace('if ( g.x > .5 && g.x < 1.5 ) discard;', 'bool isGl = g.x > .5 && g.x < 1.5;').replace("vec3 c = uC;", 'vec3 c = uC;\n#ifdef USE_INSTANCING_COLOR\n c = vColor;\n#endif\n').replace('if ( g.x > 1.5 ) {', 'if ( isGl ) { gap = 0.; gCoat = 0.; c = vec3( .012, .015, .018 ); gR = .06; gM = 0.; return c; }\n  if ( g.x > 1.5 ) {');
    this.mat = hook(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: .05 }), { key: 'cartraffic', uniforms: this.u, vpars: VPARS, vertex: { begin_vertex: VBEGIN }, fpars: fs, fragment: { map_fragment: 'diffuseColor.rgb = bodyShade();', color_fragment: '', roughnessmap_fragment: 'float roughnessFactor = gR;', metalnessmap_fragment: 'float metalnessFactor = gM;', emissivemap_fragment: 'totalEmissiveRadiance += gEm;', lights_physical_fragment: '#include <lights_physical_fragment>\n material.clearcoat *= gCoat;' } });
    const parts = [], tint = (geo, c, mt) => { const q = geo.clone(), k = q.attributes.position.count, a = new Float32Array(k * 3), C = new THREE.Color(c); for (let i = 0; i < k; i++) a.set([C.r, C.g, C.b], i * 3); q.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (mt) q.applyMatrix4(mt); for (const nm of Object.keys(q.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(nm)) q.deleteAttribute(nm); return q; }; parts.push(tint(g.plastic, 0x0c0d0e)); for (let i = 0; i < 4; i++) { const t = i < 2 ? spec.tyreF || spec.tyre : spec.tyre, w = wheelGeo(t, 1), m = new THREE.Matrix4().compose(new THREE.Vector3(src.wx[i], src.rest[i], src.wz[i]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i % 2 === 0 ? Math.PI : 0), new THREE.Vector3(1, 1, 1)); parts.push(tint(w.tyre, 0x121212, m), tint(w.rim, 0x9aa0a4, m), tint(w.disc, 0x333333, m)); }
    const pg = mergeBoxes(parts); const fp = [tint(g.plastic, 0x0c0d0e)]; for (let i = 0; i < 4; i++) { const t = i < 2 ? spec.tyreF || spec.tyre : spec.tyre, r = src.rest[i], w = t[0] / 1000, at = new THREE.Matrix4().makeTranslation(src.wx[i], r, src.wz[i]); fp.push(tint(new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2), 0x121212, at), tint(new THREE.CylinderGeometry(r * .7, r * .7, .02, 14).rotateZ(Math.PI / 2).translate(Math.sign(src.wx[i]) * w * .5, 0, 0), 0x7d8286, at)); } /* 远处用简化车轮 */ this.body = new THREE.InstancedMesh(g.low, this.mat, n); this.parts = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .1, side: THREE.DoubleSide }), n); this.body.setColorAt(0, new THREE.Color(1, 1, 1)); this.far = new THREE.InstancedMesh(mergeBoxes(fp), this.parts.material, n); this.meshes = [this.body, this.parts, this.far]; for (const m of this.meshes) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = m !== this.parts; m.receiveShadow = true; m.count = 0; } src.dispose();
  }
}
