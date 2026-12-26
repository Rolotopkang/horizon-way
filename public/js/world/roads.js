// 道路网格与沥青/标线着色、护栏、桥梁、路灯
import * as THREE from 'three';
import { G, hook, HASH } from '../core/shared.js';
import { HALF } from './layout.js';
import { clamp } from '../core/noise.js';

const KIND = { highway: 0, avenue: 1, road: 2, mountain: 2, street: 3, dirt: 4 };
const ROAD_FS = /* glsl */`
varying vec3 vR; varying vec3 vWP; 
uniform vec3 uFocus;
uniform vec4 uFootprint;
float contactLight(vec3 world) {
  vec3 delta=world-uFocus;
  if(dot(delta,delta)>16.)return 1.;
  vec2 f=uFootprint.xy;
  vec2 uv=abs(vec2(dot(delta.xz,vec2(f.y,-f.x)),dot(delta.xz,f)));
  vec2 q=uv/uFootprint.zw;
  vec2 edge=max((q-vec2(.77,.71))*vec2(1.,1.7),vec2(0.));
  float fade=1.-smoothstep(.28,1.75,abs(delta.y));
  float bowl=exp(-dot(edge,edge)*3.55);
  vec2 wheel=(uv-uFootprint.zw*vec2(.88,.629))*vec2(4.4,2.7);
  float tire=exp(-dot(wheel,wheel));
  float core=1.-smoothstep(.93,1.6,max(q.x,q.y));
  return mix(1.,(1.-.84*bowl)*(1.-.94*tire)*(1.-.92*core),fade);
}
uniform float uHW; uniform float uKind; uniform sampler2D uAsphalt, uGround, uGroundN2; uniform float uWet, uSnow, uSnowLine; uniform vec3 uGrassA;
${HASH}
vec3 gN; float gRough;
float ln( float x, float c, float w, float aa ) { float a = max( aa, .012 ); return smoothstep( w + a, w - a, abs( x - c ) ) * min( 1., w * 2.2 / a ); }
float dash( float s, float on, float per, float aa ) { float f = mod( s, per ); float a = clamp( aa, .05, per * .5 ); float d = smoothstep( 0., a, f ) * smoothstep( on + a, on, f ); return mix( d, on / per, smoothstep( per * .25, per * .6, aa ) ); }
vec3 roadShade() {
  float lat = vR.x, s = vR.y, nd = vR.z, al = abs( lat ), D = length( vWP - cameraPosition ); float aa = fwidth( lat ), as = fwidth( s ), near = 1. - smoothstep( 20., 110., D );
  vec4 n1 = texture2D( uNoise, vWP.xz / 61. ), n2 = texture2D( uNoise, vWP.xz / 13. ), a1 = texture2D( uAsphalt, vWP.xz / 1.7 ), a2 = texture2D( uAsphalt, vWP.xz / 23. );
  vec2 dn = ( a1.ba - .5 ) * .5 * near; vec3 col; gRough = .9;
  if ( uKind > 3.5 ) {
    vec4 g = texture2D( uGround, vWP.xz / 3.1 ); vec4 gn = texture2D( uGroundN2, vWP.xz / 3.1 ); float tr = smoothstep( .75, .2, abs( al - 1.45 ) ); vec3 base = mix( vec3( .20, .135, .078 ), vec3( .33, .20, .11 ), n1.r ); base = mix( base, vec3( .44, .25, .13 ), smoothstep( .45, .65, n1.g ) * .5 );
    col = base * ( .62 + .7 * g.a * near + .3 * ( 1. - near ) ) * ( 1. - tr * .22 ); col = mix( col, uGrassA * .9, ( 1. - tr ) * smoothstep( .55, .75, n2.g ) * .35 * step( al, .8 ) ); dn = ( gn.ba - .5 ) * ( 1.4 - tr ) * near; gRough = .97;
    float e = smoothstep( uHW - 1.1 + ( n2.r - .5 ) * 1.6, uHW + .4, al ); if ( e > .5 + ( g.r - .5 ) * .6 ) discard;
  } else {

    float lane = uKind < .5 ? 3.75 : uKind < 1.5 ? 3.5 : uKind < 2.5 ? uHW - .6 : 3.5;
    float median = uKind < .5 ? 1. : 0.;
    float paved = median + ( uKind < 1.5 ? 2. : 1. ) * lane;
    float laneX = al - median;
    float laneMask = smoothstep( 0., .24, laneX ) *
                     ( 1. - smoothstep( paved - .3, paved + .15, al ) ) *
                     smoothstep( 1., 9., nd );

    // Stretched noise in road space. Twin paths of polished aggregate
    // meander with the traffic flow and taper off at junctions.
    vec4 streak = texture2D( uNoise, vec2( lat * .18, s * .0103 ) );
    float centre = mod( laneX, lane ) - lane * .5;
    float track = abs( abs( centre + ( n1.g - .5 ) * .43 ) - .79 );
    float polish = ( 1. - smoothstep( .055, .54, track ) ) * laneMask;
    float rubber = ( 1. - smoothstep( .055, .125 + aa, track ) ) *
                   smoothstep( .53, .77, n1.a ) * laneMask * near;
    float tar = smoothstep( .41, .76, streak.g * .54 + n2.a * .46 );

    // Add a second aggregate scale, rotated away from the first lattice.
    mat2 turn = mat2( .8, .6, -.6, .8 );
    vec4 chips = texture2D( uAsphalt, turn * vWP.xz / 4.73 );
    float grit = ( a1.r - .5 ) * .81 + ( chips.r - .5 ) * .43;
    float tone = uKind < .5 ? .068 : uKind > 2.5 ? .081 : .075;
    col = tone * vec3( 1.055, 1., .96 ) * max( .28, 1. + grit * 1.23 * near );
    col *= .97 + .52 * ( n1.r - .5 ) + .34 * ( streak.b - .5 ) + .28 * ( n2.g - .5 );
    col *= 1. - .21 * polish - .31 * rubber - .12 * tar;

    // Irregular resurfaced sections, fractured edges and fine tar seals.
    float section = s + h21( vec2( floor( laneX / lane ), sign( lat ) ) ) * 31.;
    float joint = min( lane * .5 - abs( centre ), 9. - abs( mod( section, 18. ) - 9. ) );
    float fill = step( .91, h21( floor( vec2( section / 18., laneX / lane ) ) ) );
    float patchMask = fill * smoothstep( .07, .15 + aa, joint + ( n2.b - .5 ) * .17 ) * laneMask;
    float cracks = max( a2.g, chips.g * smoothstep( .49, .7, n2.r ) ) * near;
    col *= ( 1. - .25 * patchMask ) * ( 1. - .58 * cracks );

    // The native GGX lobe catches grazing sunlight and headlamps. Keep
    // puddles and snow separate, and damp high-frequency normals at range.
    gRough = clamp( .756 - .116 * polish - .112 * tar - .058 * patchMask
                    + .14 * cracks + .16 * ( streak.b - .5 ) + grit * .22, .48, .93 );
    dn = ( ( .5 - a1.ba ) * .34 + transpose( turn ) * ( .5 - chips.ba ) * .15 )
         * near * ( 1. - .33 * polish );
    dn += ( n2.rg - .5 ) * .028;
    // 标线
    float m = smoothstep( .3, 3., nd ), w = 0., y = 0.;
    if ( uKind < .5 ) { y = max( ln( al, .28, .075, aa ), 0. ); w = ln( al, 1. + 3.75, .075, aa ) * dash( s, 6., 15., as ) + ln( al, 1. + 7.5, .10, aa ) + ln( al, .85, .06, aa ); }
    else if ( uKind < 1.5 ) { y = ln( al, .14, .06, aa ); w = ln( al, 3.6, .06, aa ) * dash( s, 4., 10., as ) + ln( al, 7.15, .075, aa ); }
    else if ( uKind < 2.5 ) { float curve = step( .5, fract( vR.y / 640. ) ); y = ln( lat, 0., .06, aa ) * dash( s, 4., 10., as ); w = ln( al, uHW - .55, .075, aa ); }
    else { y = ln( lat, 0., .06, aa ) * ( nd < 28. ? 1. : dash( s, 4., 10., as ) ); w = ln( al, uHW - 2.3, .06, aa ) * dash( s, 6., 7., as ); }
    if ( uKind > .5 && ( uKind < 1.5 || uKind > 2.5 ) && nd > .6 && nd < 9. ) { float zb = smoothstep( 1., 1.25, nd ) * smoothstep( 4.6, 4.35, nd ); float st = smoothstep( .5 - aa * 1.5, .5 + aa * 1.5, abs( fract( lat / 1.1 ) - .5 ) * 2. ); w = max( w * step( 6.2, nd ), zb * st * step( al, uHW - .6 ) ); y *= step( 6.2, nd ); w = max( w, smoothstep( 5.6, 5.7, nd ) * smoothstep( 6.05, 5.95, nd ) * step( al, uHW - .5 ) ); m = 1.; }

    float paint = smoothstep( .18, .58, .43 * n2.b + .37 * a1.r + .2 * chips.r );
    float pm = m * mix( 1., .54 + .46 * paint, near ) * ( 1. - .57 * cracks );
    float stripe = clamp( w + y, 0., 1. ) * pm;
    col = mix( col, vec3( .71, .702, .645 ), clamp( w, 0., 1. ) * pm );
    col = mix( col, vec3( .84, .478, .044 ), clamp( y, 0., 1. ) * pm );
    gRough = mix( gRough, .564, stripe );
    dn *= 1. - .32 * stripe;

    // Recessed road studs in the gaps of the dashed centre markings.
    float period = uKind < .5 ? 15. : 10.;
    float gap = mod( s, period ) - ( uKind < .5 ? 10.5 : 7. );
    float axis = al - ( uKind < .5 ? 4.75 : uKind < 1.5 ? 3.6 : 0. );
    float stud = ln( axis, 0., .066, aa ) * ln( gap, 0., .051, as )
                 * smoothstep( 8., 14., nd ) * near * ( 1. - step( 2.5, uKind ) );
    col = mix( col, vec3( .084, .082, .079 ), stud );
    float lens = stud * ln( axis, 0., .044, aa ) * ln( gap, 0., .03, as );
    col = mix( col, vec3( .81, .78, .675 ), lens );
    gRough = mix( gRough, .265, lens );
    // 路肩：碎石过渡

    vec4 g = texture2D( uGround, vWP.xz / 2.2 );
    float rim = al - uHW + ( n2.r - .5 ) * .47 + ( g.a - .5 ) * .17;
    float dust = smoothstep( -.82, .22, rim ) * ( .28 + .72 * streak.b );
    float gravel = smoothstep( -.105, .15, rim );
    vec3 stone = mix( vec3( .135, .114, .092 ), vec3( .275, .234, .174 ), n1.r );
    col = mix( col, stone, dust * .46 );
    col = mix( col, stone * ( .4 + 1.17 * g.a ), gravel );
    gRough = mix( gRough, .976, max( gravel, dust ) );
    if ( al > uHW + .75 + ( n2.g - .5 ) * 1.6 + g.a * .5 ) discard;
  }
  // 雪
  float line = uSnowLine < 0. ? 1. : smoothstep( uSnowLine - 40., uSnowLine + 120., vWP.y ); float sv = max( uSnow, line * step( 0., uSnowLine ) ); float tk = uKind > 3.5 ? .4 : smoothstep( .3, .75, abs( abs( al - uHW * .42 ) - .8 ) ); float sc = sv * clamp( smoothstep( .25, .7, n2.r * .7 + n1.g * .4 + tk * .32 ) * .72 + smoothstep( uHW - 1.4, uHW - .2, al ), 0., 1. ); col = mix( col, vec3( .74, .78, .84 ) * ( .85 + .2 * a1.r ), sc ); gRough = mix( gRough, .75, sc );
  // 湿润与积水
  float wet = uWet * ( 1. - sc ); float pud = wet * smoothstep( .54, .66, n1.g * .7 + n2.r * .35 + .02 * uKind ) * step( al, uHW ); col *= mix( 1., uKind > 3.5 ? .55 : .5, wet ); gRough = mix( gRough, uKind > 3.5 ? .5 : .3, wet ); gRough = mix( gRough, .035, pud ); dn *= 1. - pud * .97; col *= 1. - pud * .35;
  gN = normalize( vec3( -dn.x, 1., -dn.y ) ); return col;
}`;
export class Roads {
  constructor(W, ground, scene) {
    this.W = W; this.ground = ground; this.group = new THREE.Group(); scene.add(this.group); this.lampPos = [];
    const mats = new Map();
    const matFor = (r) => {
      const sub = r.grid ? (r.id.includes('-u') ? 1 : 0) + (r.type === 'avenue' ? 2 : 0) : 4 + Math.round((r.pri % 1) * 100) % 5, k = r.type + sub; if (mats.has(k)) return mats.get(k);
      const m = new THREE.MeshStandardMaterial({ roughness: .9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 - Math.floor(r.pri) * 14 - sub * 2 });
      hook(m, {
        key: 'road', uniforms: { uHW: { value: r.hw }, uKind: { value: KIND[r.type] } }, vpars: 'attribute vec3 aR; varying vec3 vR; varying vec3 vWP;', vertex: { begin_vertex: 'vec3 transformed = position; vR = aR; vWP = position;' }, fpars: ROAD_FS,
        fragment: { map_fragment: 'diffuseColor.rgb = roadShade();', roughnessmap_fragment: 'float roughnessFactor = gRough;', normal_fragment_begin: 'float faceDirection = 1.; vec3 gn0 = normalize( vNormal ); vec3 normal = normalize( gn0 + mat3( viewMatrix ) * vec3( gN.x, 0., gN.z ) ); vec3 nonPerturbedNormal = gn0;', normal_fragment_maps: '', opaque_fragment: 'outgoingLight *= contactLight(vWP);\n#include <opaque_fragment>' },
      });
      m.userData.ro = Math.floor(r.pri) * 10 + sub; mats.set(k, m); return m;
    };
    this.mats = mats;
    const buckets = new Map(); // 按 1km 网格 + 材质合批
    for (const r of W.roads) {
      const m = matFor(r), n = r.n, tot = r.closed ? n : n - 1, step = Math.max(16, Math.round(400 / r.ds));
      for (let i0 = 0; i0 < tot; i0 += step) {
        const i1 = Math.min(tot, i0 + step), mid = ((i0 + i1) >> 1) % n, key = m.uuid + (Math.floor((r.p[mid * 3] + HALF) / 900)) + ',' + Math.floor((r.p[mid * 3 + 2] + HALF) / 900);
        let b = buckets.get(key); if (!b) buckets.set(key, b = { m, pos: [], nor: [], ar: [], idx: [] }); this.strip(r, i0, i1, b);
      }
    }
    for (const b of buckets.values()) this.addMesh(b, b.m);
    this.rails(); this.bridges(); this.lamps();
  }
  frame(r, i) { const n = r.n, a = r.closed ? (i + n - 1) % n : Math.max(0, i - 1), b = r.closed ? (i + 1) % n : Math.min(n - 1, i + 1), tx = r.p[b * 3] - r.p[a * 3], tz = r.p[b * 3 + 2] - r.p[a * 3 + 2], l = Math.hypot(tx, tz) || 1; return { x: r.p[i * 3], y: r.p[i * 3 + 1], z: r.p[i * 3 + 2], tx: tx / l, tz: tz / l, nx: -tz / l, nz: tx / l, g: (r.p[b * 3 + 1] - r.p[a * 3 + 1]) / l }; }
  addMesh(b, mat, cast = false, recv = true) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); if (b.nor.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3)); if (b.ar) g.setAttribute('aR', new THREE.Float32BufferAttribute(b.ar, 3)); g.setIndex(b.idx); if (!b.nor.length) g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = recv; m.castShadow = cast; m.matrixAutoUpdate = false; m.renderOrder = mat.userData.ro ? -100 + mat.userData.ro : 0; this.group.add(m); return m;
  }
  strip(r, i0, i1, b) {
    const base = b.pos.length / 3, cols = [-(r.hw + 1.6), -r.hw, -r.hw * .5, 0, r.hw * .5, r.hw, r.hw + 1.6], C = cols.length, G0 = this.ground;
    for (let i = i0; i <= i1; i++) {
      const k = i % r.n, f = this.frame(r, k), nb = r.nd[k] < 34; const q = 1 / Math.sqrt(1 + f.g * f.g);
      for (const c of cols) {
        const x = f.x + f.nx * c, z = f.z + f.nz * c; let y = f.y, e = Math.abs(c) > r.hw;
        if (nb || r.grid === 0) { const s = G0.road(x, z, f.y + 1.2); if (s.road && Math.abs(s.h - f.y) < 3) y = s.h; }
        if (e) y -= .45; b.pos.push(x, y, z); b.nor.push(-f.g * f.tx * q, q, -f.g * f.tz * q); b.ar.push(c, i * r.ds, Math.min(60, r.nd[k]));
      }
    }
    for (let i = 0; i < i1 - i0; i++) for (let c = 0; c < C - 1; c++) { const a = base + i * C + c, d = a + C; b.idx.push(a, a + 1, d, a + 1, d + 1, d); }
  }
  rails() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, metalness: .75, roughness: .42, side: THREE.DoubleSide }), posts = [];
    const buckets = new Map(), PF = this.PF = [[0, .42], [.045, .5], [0, .58], [.045, .66], [0, .74]], RL = this.ground.rails; this.railRef = new Map(); this.postAt = new Map(); this.railMat = metal; this.patch = new Map(); // W 型波形梁
    const seg = (b, r, sd, i) => this.railRef.set(RL.key(r.ri, sd, i), { b, at: b.idx.length });
    for (const r of this.W.roads) if (!r.grid) for (const sd of [1, 2]) {
      const s = sd === 1 ? -1 : 1, n = r.n; let run = null;
      for (let i = 0; i <= n; i++) {
        const on = i < n && r.rail[i] & sd; if (!on) { run = null; continue; }
        const f = this.frame(r, i), off = r.hw + .55, x = f.x + f.nx * off * s, z = f.z + f.nz * off * s, y = f.y - (r.bridge[i] ? 0 : .12), key = Math.floor((x + HALF) / 700) + ',' + Math.floor((z + HALF) / 700) + r.id + sd;
        let b = buckets.get(key); if (!b) buckets.set(key, b = { pos: [], nor: [], idx: [] }); const v0 = b.pos.length / 3; for (const [o, h] of PF) b.pos.push(x - f.nx * s * o, y + h, z - f.nz * s * o);
        if (run) seg(b, r, sd, i - 1); if (run && run.b === b) for (let c = 0; c < PF.length - 1; c++) { const a = run.v + c, d = v0 + c; b.idx.push(a, d, a + 1, a + 1, d, d + 1); } else if (run) { const v1 = b.pos.length / 3; b.pos.push(...run.pts); for (let c = 0; c < PF.length - 1; c++) { const a = v1 + c, d = v0 + c; b.idx.push(a, d, a + 1, a + 1, d, d + 1); } }
        run = { b, v: v0, pts: b.pos.slice(v0 * 3, (v0 + PF.length) * 3) }; this.postAt.set(RL.key(r.ri, sd, i), posts.length / 4); posts.push(x + f.nx * s * .07, y - .5, z + f.nz * s * .07, Math.atan2(f.tx, f.tz));
      }
    }
    for (const b of buckets.values()) if (b.idx.length) b.mesh = this.addMesh(b, metal, true);
    this.postPos = posts; this.postRef = this.scatter(new THREE.BoxGeometry(.11, 1.25, .13).translate(0, .62, 0), new THREE.MeshStandardMaterial({ color: 0x84898c, metalness: .7, roughness: .5 }), posts, 4, 260);
  }
  // 把被撞过的护栏段换成细分网格；修复后还原
  syncRails() {
    const RL = this.ground.rails; if (!RL.dirty.size) return; const M = this._m ||= new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
    for (const s of RL.dirty) {
      const r = this.W.roads[s.ri], ref = this.railRef.get(s.k), sg = s.sd === 1 ? -1 : 1, i1 = (s.i + 1) % r.n; if (ref?.b.mesh) { const ix = ref.b.mesh.geometry.index; if (s.gone) { if (ref.keep) ix.array.set(ref.keep, ref.at); ref.keep = null; } else if (!ref.keep) { ref.keep = ix.array.slice(ref.at, ref.at + 24); ix.array.fill(ix.array[ref.at], ref.at, ref.at + 24); } ix.addUpdateRange(ref.at, 24); ix.needsUpdate = true; }
      this.patch.get(s.k)?.removeFromParent(); this.patch.get(s.k)?.geometry.dispose(); this.patch.delete(s.k);
      const a = this.frame(r, s.i), c = this.frame(r, i1), off = r.hw + .55, N = s.d.length - 1, C = this.PF.length; if (!s.gone) {
        const b = { pos: [], nor: [], idx: [] }; for (let e = 0; e <= N; e++) { const t = e / N, torn = s.d[e] > 8, d = torn ? 1.05 : s.d[e], L = (k) => a[k] + (c[k] - a[k]) * t, w = Math.sin((s.i * 8 + e) * 2.4) * .06 * Math.min(1, Math.abs(d) * 2), o0 = (off + d) * sg, x = L('x') + L('nx') * o0, z = L('z') + L('nz') * o0, y = L('y') - (r.bridge[s.i] ? 0 : .12) - Math.abs(d) * .16; this.PF.forEach(([o, h], k) => { const f = (o + w * (k - 2) * .5) * sg, sag = torn ? (k - 2) * .05 : 0; b.pos.push(x - L('nx') * (f + sag), y + .58 + (h - .58) * (1 - Math.min(.35, Math.abs(d) * .35)), z - L('nz') * (f + sag)); }); if (e && !(torn && s.d[e - 1] > 8)) for (let k = 0; k < C - 1; k++) { const p = (e - 1) * C + k, n = e * C + k; b.idx.push(p, n, p + 1, p + 1, n, n + 1); } }
        if (b.idx.length) this.patch.set(s.k, this.addMesh(b, this.railMat, true)); }
      for (const [i, e, j] of [[s.i, 0, s.i - 1], [i1, N, i1]]) { const k = this.postAt.get(RL.key(s.ri, s.sd, i)); if (k === undefined) continue; const nb = RL.m.get(RL.key(s.ri, s.sd, j)), d = [s.gone ? 0 : s.d[e], nb ? nb.d[e ? 0 : N] : 0].reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x)), [m, u] = this.postRef[k], P = this.postPos, f = this.frame(r, i), ang = d > 8 ? 1.42 : clamp(Math.atan2(d, .6), -1.2, 1.2); q.setFromAxisAngle(ax.set(f.tx, 0, f.tz), sg * ang); q2.setFromAxisAngle(ax.set(0, 1, 0), P[k * 4 + 3]); m.setMatrixAt(u, M.compose(pv.set(P[k * 4], P[k * 4 + 1] + (Math.abs(ang) > 1.3 ? .42 : 0), P[k * 4 + 2]), q.multiply(q2), one)); m.instanceMatrix.needsUpdate = true; }
    }
    RL.dirty.clear();
  }
  // 路灯：隐藏 / 恢复灯杆、灯头与地面光斑
  setLamp(k, on) { const M = this._m ||= new THREE.Matrix4(), A = this.lampPos; for (const [ref, n] of this.lampRef) { const [m, j] = ref[k]; if (!on) M.makeScale(0, 0, 0); else if (n) M.makeRotationY(A[k * 5 + 3]).scale(new THREE.Vector3().setScalar(A[k * 5 + 4])).setPosition(A[k * 5], A[k * 5 + 1], A[k * 5 + 2]); else M.makeTranslation(this.poolPos[k * 3], this.poolPos[k * 3 + 1], this.poolPos[k * 3 + 2]); m.setMatrixAt(j, M); m.instanceMatrix.needsUpdate = true; } }
  // 静态小物件：按格子分批 InstancedMesh，带距离裁剪
  scatter(geo, mat, arr, st, dist, cast = false, cell = 400) {
    const by = new Map(); for (let i = 0; i < arr.length; i += st) { const k = Math.floor((arr[i] + HALF) / cell) + ',' + Math.floor((arr[i + 2] + HALF) / cell); let c = by.get(k); if (!c) by.set(k, c = []); c.push(i); }
    this.props ||= []; const ref = []; const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    for (const l of by.values()) { const m = new THREE.InstancedMesh(geo, mat, l.length); l.forEach((i, j) => { q.setFromAxisAngle(Y, arr[i + 3] || 0); const s = st > 4 ? arr[i + 4] : 1; ref[i / st] = [m, j]; m.setMatrixAt(j, M.compose(p.set(arr[i], arr[i + 1], arr[i + 2]), q, sc.setScalar(s))); }); m.computeBoundingSphere(); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); this.props.push({ m, c: m.boundingSphere.center, d: dist + m.boundingSphere.radius }); }
    return ref;
  }
  bridges() {
    const conc = new THREE.MeshStandardMaterial({ color: 0x8f8c85, roughness: .9 }), b = { pos: [], nor: [], idx: [] }, box = [];
    const add = (x, y, z, w, h, d, rot) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rot); g.translate(x, y, z); box.push(g); };
    for (const r of this.W.roads) if (!r.grid) {
      let runS = -1, L = 0;
      for (let i = 0; i < r.n; i++) {
        if (!r.bridge[i]) { runS = -1; continue; } if (runS < 0) runS = i; const f = this.frame(r, i), v0 = b.pos.length / 3, w = r.hw + .85;
        for (const [o, h] of [[-w, .22], [-w, -1.5], [-w * .62, -2.1], [w * .62, -2.1], [w, -1.5], [w, .22]]) b.pos.push(f.x + f.nx * o, f.y + h, f.z + f.nz * o);
        if (i > runS) for (let c = 0; c < 5; c++) { const a = v0 - 6 + c, d = v0 + c; b.idx.push(a, a + 1, d, a + 1, d + 1, d); }
        const gap = r.type === 'highway' ? 12 : 9; if ((i - runS) % gap === (gap >> 1)) { const T = this.ground.terrain(f.x, f.z), bot = Math.max(T, -30) - 3, h = f.y - 2 - bot; if (h > 3) { const rot = Math.atan2(f.tx, f.tz); add(f.x, f.y - 2.6, f.z, r.w * .9, 1.5, 2.2, rot); if (r.type === 'highway') { for (const s of [-1, 1]) add(f.x + f.nx * s * r.hw * .55, bot + h / 2, f.z + f.nz * s * r.hw * .55, 2, h, 2, rot); } else add(f.x, bot + h / 2, f.z, 2.6, h, 1.8, rot); } }
      }
    }
    if (b.idx.length) this.addMesh(b, conc, true); const merge = mergeBoxes(box); if (merge) { const m = new THREE.Mesh(merge, conc); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); }
    // 奔海大桥：双塔斜拉
    const r = this.W.roads.find((q) => q.id === 'east'), idx = []; for (let i = 0; i < r.n; i++) if (r.bridge[i]) idx.push(i); if (!idx.length) return; const i0 = idx[0], n = idx.length, tw = []; const cable = [], cg = [];
    const white = new THREE.MeshStandardMaterial({ color: 0xd9dcde, roughness: .55 });
    for (const t of [.24, .76]) {
      const i = i0 + Math.round(n * t), f = this.frame(r, i), rot = Math.atan2(f.tx, f.tz), H = 92, bot = -34; const bx = (ox, y, w, h, d, tilt = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (tilt) g.rotateZ(tilt); g.translate(ox, y, 0); g.rotateY(rot); g.translate(f.x, 0, f.z); tw.push(g); };
      for (const s of [-1, 1]) { bx(s * (r.hw + 3.2), (f.y - bot) / 2 + bot, 4.4, f.y - bot, 5.4); bx(s * (r.hw + 3.2) * .62, f.y + H * .5, 3.4, H * 1.015, 4.4, s * .125); } bx(0, f.y - 3.4, r.w + 11, 3.4, 5); bx(0, f.y + H * .66, r.w * .5, 3, 3.6); bx(0, f.y + H + 1, 7, 6, 4.4);
      for (let k = 1; k <= 14; k++) for (const e of [-1, 1]) for (const s of [-1, 1]) { const j = i + e * Math.round(k * 12.5 / r.ds); if (j < i0 - 14 || j >= i0 + n + 14 || !r.p[j * 3]) continue; const q = this.frame(r, j), a = new THREE.Vector3(q.x + q.nx * s * (r.hw + .9), q.y + .2, q.z + q.nz * s * (r.hw + .9)), c = new THREE.Vector3(f.x + f.nx * s * 1.8, f.y + H - 2 - (14 - k) * 2.3, f.z + f.nz * s * 1.8), d = c.clone().sub(a), l = d.length(), g = new THREE.CylinderGeometry(.11, .11, l, 5, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2); cg.push(g); }
      this.beacons ||= []; this.beacons.push([f.x, f.y + H + 5, f.z]);
    }
    for (const [l, m] of [[tw, white], [cg, new THREE.MeshStandardMaterial({ color: 0xe6e8ea, roughness: .5, metalness: .3 })]]) { const q = new THREE.Mesh(mergeBoxes(l), m); q.castShadow = l === tw; q.receiveShadow = true; q.matrixAutoUpdate = false; this.group.add(q); }
  }
  lamps() { // 路灯：高 9m（干道）/ 7m（街道），间距 32m
    const A = [], pool = [], D = this.ground;
    const put = (r, i, s) => { const f = this.frame(r, i), o = r.hw + 1.1, x = f.x + f.nx * s * o, z = f.z + f.nz * s * o, h = r.type === 'highway' || r.type === 'avenue' ? 1 : .8; const q = D.road(x, z, f.y + 1.5); if ((q.road && q.d < .3) || (r.id==="windy" && i/r.n>.689 && i/r.n<.79)) return; A.push(x, f.y, z, Math.atan2(-f.nx * s, -f.nz * s), h); pool.push(f.x + f.nx * s * (o - 3 * h), f.y + .05, f.z + f.nz * s * (o - 3 * h)); };
    for (const r of this.W.roads) {
      if (r.type === 'dirt' || r.type === 'mountain') continue; const st = Math.round((r.type === 'street' ? 40 : 34) / r.ds); const town = r.grid || r.type === 'highway' || r.type === 'avenue' || ['tide', 'fallsin', 'beach', 'fallsrd'].includes(r.id); if (!town && r.id !== 'windy' && r.id !== 'lakes') continue;
      for (let i = st >> 1, k = 0; i < r.n - 2; i += st, k++) { if (r.nd[i] < 5) continue; if (r.type === 'highway' || r.type === 'avenue') { put(r, i, 1); put(r, i, -1); } else put(r, i, k & 1 ? 1 : -1); }
    }
    const g = [new THREE.CylinderGeometry(.06, .11, 9, 7).translate(0, 4.5, 0), new THREE.CylinderGeometry(.045, .055, 2.7, 6).rotateX(Math.PI / 2 - .12).translate(0, 9.1, 1.3)]; const pole = mergeBoxes(g), head = new THREE.BoxGeometry(.28, .1, .8).translate(0, 9.25, 2.75);
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x5b6166, metalness: .6, roughness: .5 }); this.lampGeo = [pole, head]; const R0 = this.scatter(pole, this.poleMat, A, 5, 520, false);
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x33363a, emissive: 0xffd9a0, emissiveIntensity: 0 }); const R1 = this.scatter(head, this.lampMat, A, 5, 1500);
    // 夜间地面光斑（叠加贴花）
    this.poolMat = new THREE.ShaderMaterial({ uniforms: { ...G }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -140, vertexShader: 'varying vec2 vUv; varying float vD; void main(){ vUv = uv * 2. - 1.; vec4 p = modelViewMatrix * instanceMatrix * vec4( position, 1. ); vD = -p.z; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec2 vUv; varying float vD; uniform float uNight, uWet; void main(){ float r = length( vUv ); float a = pow( max( 0., 1. - r ), 1.7 ) * uNight * exp( -vD * .0011 ); gl_FragColor = vec4( vec3( 1., .74, .42 ) * a * .2 * ( 1. + uWet * .5 ), 1. ); }' });
    const pa = []; for (let i = 0; i < pool.length; i += 3) pa.push(pool[i], pool[i + 1], pool[i + 2], 0); const n0 = this.props.length; this.poolPos = pool; const R2 = this.scatter(new THREE.PlaneGeometry(25, 25).rotateX(-Math.PI / 2), this.poolMat, pa, 4, 900); this.pools = this.props.slice(n0); for (const p of this.pools) { p.m.renderOrder = 1; p.m.receiveShadow = false; }
    this.lampPos = A; this.lampRef = [[R0, 1], [R1, 1], [R2, 0]];
  }
  update(cam, night) { this.syncRails(); for (const p of this.props) p.m.visible = Math.hypot(p.c.x - cam.x, p.c.z - cam.z) < p.d; if (night < .02) for (const p of this.pools) p.m.visible = false; this.lampMat.emissiveIntensity = night * 7; }
}
export function mergeBoxes(list) { // 合并 BufferGeometry（position/normal/uv）
  if (!list.length) return null; let n = 0, m = 0; for (const g of list) { n += g.attributes.position.count; m += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), I = new Uint32Array(m), hasC = list.some((g) => g.attributes.color), C = hasC ? new Float32Array(n * 3).fill(1) : null; let v = 0, q = 0;
  for (const g of list) { P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, v * 2); if (g.attributes.color) C.set(g.attributes.color.array, v * 3); const c = g.attributes.position.count; if (g.index) for (let i = 0; i < g.index.count; i++) I[q++] = g.index.array[i] + v; else for (let i = 0; i < c; i++) I[q++] = i + v; v += c; g.dispose(); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.BufferAttribute(U, 2)); if (hasC) o.setAttribute('color', new THREE.BufferAttribute(C, 3)); o.setIndex(new THREE.BufferAttribute(I, 1)); o.computeBoundingSphere(); return o;
}
