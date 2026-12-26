// 四叉树 LOD 地形 + 生态混合着色
import * as THREE from 'three';
import { G, hook, HASH } from '../core/shared.js';
import { HALF, SIZE, CELL, GN, GV } from './layout.js';
import { clamp } from '../core/noise.js';

export const TERRAIN_FN = /* glsl */`
uniform sampler2D uNormT, uBiome, uGround, uGroundN1, uGroundN2; uniform vec3 uGrassA, uGrassB, uFloor; uniform float uSnow, uSnowLine, uWet, uTime;
${HASH}
vec2 terrUV( vec2 p ) { return ( ( p + ${HALF.toFixed(1)} ) / ${CELL.toFixed(1)} + .5 ) / ${GV.toFixed(1)}; }
`;
const N = 64;
export class Terrain {
  constructor(W, scene) {
    this.W = W; this.H = W.H; this.scene = scene;
    const f = (d, type, fmt, lin) => { const t = new THREE.DataTexture(d, GV, GV, fmt, type); t.minFilter = lin ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter; t.magFilter = lin ? THREE.LinearFilter : THREE.NearestFilter; t.generateMipmaps = !!lin; t.anisotropy = lin ? 4 : 1; t.needsUpdate = true; return t; };
    G.uHeight.value = f(W.H, THREE.FloatType, THREE.RedFormat, false); G.uNormT.value = f(W.norm, THREE.UnsignedByteType, THREE.RGBAFormat, true); G.uBiome.value = f(W.biome, THREE.UnsignedByteType, THREE.RGBAFormat, true);
    this.mat = this.makeMat(false); this.farMat = this.makeMat(true);
    // 共享索引（含裙边）
    const idx = [], V = N + 1, sk = V * V;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * V + i, b = a + 1, c = a + V, d = c + 1; idx.push(a, c, b, b, c, d); }
    const edge = []; for (let i = 0; i < N; i++) edge.push(i); for (let j = 0; j < N; j++) edge.push(j * V + N); for (let i = N; i > 0; i--) edge.push(N * V + i); for (let j = N; j > 0; j--) edge.push(j * V);
    this.edge = edge; const E = edge.length; for (let k = 0; k < E; k++) { const k2 = (k + 1) % E; idx.push(edge[k], edge[k2], sk + k, edge[k2], sk + k2, sk + k); }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1); this.vcount = sk + E;
    this.cache = new Map(); this.active = new Set(); this.queue = [];
    this.group = new THREE.Group(); scene.add(this.group); this.buildFar();
    // 每个节点的高度范围，供视锥裁剪与距离估计
  }
  makeMat(far) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    return hook(m, {
      key: 'terrain' + far, vpars: `varying vec3 vWP; ${far ? 'varying vec3 vFN;' : ''} uniform sampler2D uNormT; vec2 terrUV( vec2 p ) { return ( ( p + ${HALF.toFixed(1)} ) / ${CELL.toFixed(1)} + .5 ) / ${GV.toFixed(1)}; }`,
      vertex: { beginnormal_vertex: far ? 'vec3 objectNormal = normal; vFN = normal;' : 'vec4 tn = textureLod( uNormT, terrUV( position.xz ), 0. ); vec3 objectNormal = vec3( tn.r * 2.008 - 1.004, 0., tn.g * 2.008 - 1.004 ); objectNormal.y = sqrt( max( 0., 1. - dot( objectNormal.xz, objectNormal.xz ) ) );', begin_vertex: 'vec3 transformed = position; vWP = position;' },
      fpars: `varying vec3 vWP; ${far ? 'varying vec3 vFN;' : ''}` + TERRAIN_FN + /* glsl */`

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
vec3 gAlb, gN; float gRough, gAO;
void terrainShade( vec3 wp, vec3 N, vec4 bio, float beach, float ao0, float camD ) {
  vec4 n0 = texture2D( uNoise, wp.xz / 1400. ), n1 = texture2D( uNoise, wp.xz / 210. ), n2 = texture2D( uNoise, wp.xz / 47. );
  float near = 1. - smoothstep( 25., 160., camD ), mid = 1. - smoothstep( 160., 1200., camD );
  vec4 g1 = texture2D( uGround, wp.xz / 2.6 ), g2 = texture2D( uGround, vec2( wp.x * .8 - wp.z * .6, wp.x * .6 + wp.z * .8 ) / 23. );
  vec4 na = texture2D( uGroundN1, wp.xz / 2.6 ), nb = texture2D( uGroundN2, wp.xz / 3.4 );
  float slope = 1. - N.y; vec2 dn = vec2( 0. );
  // 草地
  float gm = clamp( n0.r * .7 + n1.g * .8 - .28 + ( n2.r - .5 ) * .5, 0., 1. );
  vec3 grass = mix( uGrassA, uGrassB, gm ) * mix( 1., .5 + g1.r, near ) * mix( 1., .62 + .76 * g2.r, mid ) * ( .8 + .4 * n2.b );
  
      float tufts = smoothstep(.42,.68,n2.b*.53+n1.g*.28+g2.a*.19);
      grass *= mix(vec3(.62,.81,.64),vec3(1.17,1.,.8),tufts);
      grass *= mix(1., .59+.86*g2.r,mid);
      dn += (na.rg-.5)*.88*near+(g2.rg-.5)*.14*mid;
  vec3 dirt = vec3( .115, .082, .052 ) * ( .6 + .8 * g1.a );
  grass = mix( grass, dirt, smoothstep( .66, .82, n2.g * .6 + n1.b * .5 ) * .5 );
  vec3 col = mix( grass, mix( uFloor, dirt, .35 ) * ( .55 + .9 * mix( .5, g1.a, near ) ), bio.g * .85 );
  // 农田
  if ( bio.a > .01 ) { vec2 q = vec2( wp.x * .94 + wp.z * .34, wp.z * .94 - wp.x * .34 ); vec2 cell = floor( q / vec2( 120., 90. ) ), f = abs( fract( q / vec2( 120., 90. ) ) - .5 ) * 2.; float h = h21( cell + 3. );
    float row = h > .5 ? q.x : q.y; float st = .5 + .5 * sin( row * 6.2831 / ( h > .75 ? 3.2 : 1.6 ) ); st = mix( .5, st, 1. - smoothstep( 60., 420., camD ) );
    vec3 crop = h < .3 ? vec3( .28, .20, .065 ) : h < .55 ? vec3( .20, .165, .05 ) : h < .78 ? uGrassA * vec3( .9, 1.25, .8 ) : vec3( .13, .088, .052 ); crop *= ( .55 + .7 * st ) * ( .8 + .4 * n2.b ); crop = mix( crop, grass, smoothstep( .94, .975, max( f.x, f.y ) ) ); col = mix( col, crop, bio.a ); dn += ( st - .5 ) * .25 * bio.a * ( h > .5 ? vec2( 1., 0. ) : vec2( 0., 1. ) ); }
  float rough = .96;
  // 沙滩
  vec3 sand = vec3( .56, .46, .31 ) * ( .82 + .3 * n2.r ) * mix( 1., .84 + .3 * g1.b, near ); float wetS = smoothstep( 1.5, .35, wp.y + ( n2.r - .5 ) * .9 ); sand *= mix( 1., .5, wetS ); col = mix( col, sand, beach ); dn = mix( dn, ( nb.rg - .5 ) * .35 * near, beach ); rough = mix( rough, mix( .95, .35, wetS ), beach );
  // 岩石
  vec3 an = abs( N ); vec2 ruv = an.x > an.z ? wp.zy : wp.xy; float rfa = 1. - smoothstep( 60., 420., camD ), rfb = 1. - smoothstep( 500., 2600., camD ); vec4 r3 = texture2D( uNoise, ruv / 900. ), r4 = texture2D( uNoise, ruv / 260. + .2 ); vec4 r1 = mix( vec4( .5 ), texture2D( uGround, ruv / 8.5 ), rfa ), r2 = mix( vec4( .2 + .6 * r4.a ), texture2D( uGround, ruv / 47. + .3 ), rfb ); vec4 rn = texture2D( uGroundN1, ruv / 8.5 ), rn2 = texture2D( uGroundN1, ruv / 47. + .3 );
  float strata = texture2D( uNoise, vec2( wp.y / 58. + n1.r * .22, n0.g * .4 ) ).a; float rl = ( .35 + r1.g * .75 ) * ( .5 + r2.g );
  vec3 rock = mix( vec3( .17, .155, .135 ), vec3( .27, .25, .225 ), strata ) * rl * 1.25; float moss = smoothstep( .5, .8, n1.g + N.y * .3 ) * smoothstep( 500., 200., wp.y ); rock = mix( rock, uFloor * 1.2 * rl, moss * .45 );
  float redw = bio.r; vec3 red = mix( vec3( .40, .135, .055 ), vec3( .60, .285, .13 ), smoothstep( .3, .7, strata ) ) * rl * 1.2; red = mix( red, vec3( .30, .085, .04 ) * rl, smoothstep( .62, .7, texture2D( uNoise, vec2( wp.y / 21. + n1.r * .1, .5 ) ).a ) * .6 );
  vec3 dune = mix( vec3( .62, .385, .19 ), vec3( .70, .47, .25 ), n1.r ) * ( .86 + .28 * mix( .5, g2.b, mid ) ) * mix( 1., .86 + .28 * g1.b, near ); dune = mix( dune, vec3( .42, .19, .09 ) * ( .7 + .6 * g1.a ), smoothstep( .5, .72, n2.g * .55 + n1.b * .5 ) * .55 );
  col = mix( col, dune, redw ); dn = mix( dn, ( nb.rg - .5 ) * .5 * near + ( n2.rg - .5 ) * .12, redw );
  float rk = smoothstep( mix( .17, .085, redw ), mix( .30, .15, redw ), slope + ( n2.r - .5 ) * .12 + ( r2.g - .5 ) * .08 ); rk *= 1. - beach * .7;
  
      vec2 crag=ruv/vec2(151.,113.)+.05*r4.rb;
      float ridge=texture2D(uNoise,crag).a;
      float bands=smoothstep(.30,.69,ridge*.63+r3.a*.37);
      rock *= mix(vec3(.6,.62,.68),vec3(1.29,1.16,1.),bands);
      vec3 rc=mix(rock,red,redw); col = mix( col, rc, rk ); rough = mix( rough, .88, rk );
  vec2 rnn = ( rn.ba - .5 ) * 1.6 * rfa + ( rn2.ba - .5 ) * 1.6 * rfb + ( vec2( r3.a, r4.a ) - .5 ) * 1.5 * ( 1. - rfb ); vec3 rN = an.x > an.z ? vec3( 0., rnn.y, rnn.x ) : vec3( rnn.x, rnn.y, 0. );
  // 城市铺装 / 道路底色
  vec3 pave = vec3( .15, .148, .14 ) * ( .75 + .5 * g1.a ) * ( .85 + .3 * n2.r ); float pv = smoothstep( .3, .6, bio.b ) * ( 1. - rk ); col = mix( col, mix( pave, vec3( .075 ), step( .9, bio.b ) ), pv * mix( 1., .75, near ) ); rough = mix( rough, .9, pv );
  // 雪
  float sl = uSnowLine < 0. ? 1. : smoothstep( uSnowLine - 90., uSnowLine + 140., wp.y + ( n1.r - .5 ) * 260. + ( n2.g - .5 ) * 60. ); float sc = max( sl * step( 0., uSnowLine ), uSnow * ( .82 + .3 * n2.r ) ) * smoothstep( .52, .24, slope + ( r1.g - .5 ) * .25 + ( r4.a - .5 ) * .55 + ( r3.a - .5 ) * .35 ) * smoothstep( .3, 2.6, wp.y ); sc = clamp( sc * 1.15, 0., 1. ) * ( 1. - .75 * bio.r * uSnow );
  vec3 snow = vec3( .80, .84, .90 ) * ( .92 + .1 * g1.r ); col = mix( col, snow, sc ); rough = mix( rough, .72, sc ); dn *= 1. - sc * .7;
  float wet = uWet * ( 1. - sc ); col *= mix( 1., .62, wet ); rough = mix( rough, rough * .62, wet );
  gAlb = col; gRough = rough; gN = normalize( N + vec3( -dn.x, 0., -dn.y ) * ( 1. - rk ) - rN * rk * ( 1. - sc * .6 ) ); gAO = ao0;
}`,
      fragment: {
        map_fragment: far ? 'float tcd = length( vWP - cameraPosition ); vec3 wN0 = normalize( vFN ); float ffo = smoothstep( .35, .7, texture2D( uNoise, vWP.xz / 1900. ).r + .18 ) * ( 1. - smoothstep( 620., 900., vWP.y ) ) * smoothstep( 8., 30., vWP.y ); terrainShade( vWP, wN0, vec4( 0., ffo, 0., 0. ), 0., 1., tcd ); diffuseColor.rgb = gAlb;'
          : 'float tcd = length( vWP - cameraPosition ); vec2 tuv = terrUV( vWP.xz ); vec4 tn = texture2D( uNormT, tuv ); vec3 wN0 = vec3( tn.r * 2.008 - 1.004, 0., tn.g * 2.008 - 1.004 ); wN0.y = sqrt( max( .01, 1. - dot( wN0.xz, wN0.xz ) ) ); terrainShade( vWP, wN0, texture2D( uBiome, tuv ), tn.b, tn.a, tcd ); diffuseColor.rgb = gAlb * mix( .55, 1., gAO );',
        roughnessmap_fragment: 'float roughnessFactor = gRough;', normal_fragment_begin: 'float faceDirection = 1.; vec3 normal = normalize( mat3( viewMatrix ) * gN ); vec3 nonPerturbedNormal = normal;', normal_fragment_maps: '', opaque_fragment: 'outgoingLight *= contactLight(vWP);\n#include <opaque_fragment>',
      },
    });
  }
  buildFar() {
    const { n, size, h } = this.W.far, pos = new Float32Array(n * n * 3), idx = [], step = size / (n - 1);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) { const x = -size / 2 + i * step, z = -size / 2 + j * step; pos[k * 3] = x; pos[k * 3 + 1] = Math.max(h[k], -60) - (Math.abs(x) <= HALF + 1 && Math.abs(z) <= HALF + 1 ? 3 : 0); pos[k * 3 + 2] = z; }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const x = -size / 2 + (i + .5) * step, z = -size / 2 + (j + .5) * step; if (Math.abs(x) < HALF && Math.abs(z) < HALF) continue; const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.farMat); m.frustumCulled = false; m.receiveShadow = false; this.group.add(m); this.far = m;
  }
  height(x, z) { // 与 LOD0 三角形完全一致
    const H = this.H, u = clamp((x + HALF) / CELL, 0, GN - .001), v = clamp((z + HALF) / CELL, 0, GN - .001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * GV + i;
    return a + b <= 1 ? H[k] + (H[k + 1] - H[k]) * a + (H[k + GV] - H[k]) * b : H[k + GV + 1] + (H[k + GV] - H[k + GV + 1]) * (1 - a) + (H[k + 1] - H[k + GV + 1]) * (1 - b);
  }
  build(l, i, j) {
    const st = 1 << l, H = this.H, V = N + 1, pos = new Float32Array(this.vcount * 3), i0 = i * N * st, j0 = j * N * st, B = this.W.biome; let mn = 1e9, mx = -1e9, p = 0;
    for (let v = 0; v < V; v++) for (let u = 0; u < V; u++) {
      const gi = i0 + u * st, gj = j0 + v * st, k = gj * GV + gi; let h = H[k];
      if (l > 0) { const q = st >> 1; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const x = gi + a * q, y = gj + b * q; if (x < 0 || y < 0 || x > GN || y > GN) continue; const o = y * GV + x; if (B[o * 4 + 2] > 240 && H[o] < h) h = H[o]; } }
      pos[p++] = -HALF + gi * CELL; pos[p++] = h; pos[p++] = -HALF + gj * CELL; if (h < mn) mn = h; if (h > mx) mx = h;
    }
    const drop = 3 + st * 3; for (const e of this.edge) { pos[p++] = pos[e * 3]; pos[p++] = pos[e * 3 + 1] - drop; pos[p++] = pos[e * 3 + 2]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(this.index);
    const s = N * st * CELL, cx = -HALF + i0 * CELL + s / 2, cz = -HALF + j0 * CELL + s / 2; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (mn + mx) / 2, cz), Math.hypot(s * .7072, (mx - mn) / 2 + drop)); g.boundingBox = new THREE.Box3(new THREE.Vector3(cx - s / 2, mn, cz - s / 2), new THREE.Vector3(cx + s / 2, mx, cz + s / 2));
    const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; m.castShadow = l < 2; m.matrixAutoUpdate = false; m.visible = false; this.group.add(m); return m;
  }
  update(cam, budget = 3) {
    const want = []; const K = this.lodK || 1.7;
    const rec = (l, i, j) => { const s = N * (1 << l) * CELL, x0 = -HALF + i * s, z0 = -HALF + j * s, dx = Math.max(x0 - cam.x, 0, cam.x - x0 - s), dz = Math.max(z0 - cam.z, 0, cam.z - z0 - s), d = Math.hypot(dx, dz, Math.max(0, cam.y - 700)); if (l > 0 && d < s * K * (l === 1 ? .75 : 1)) { for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) rec(l - 1, i * 2 + a, j * 2 + b); } else want.push([l, i, j, d]); };
    rec(5, 0, 0); want.sort((a, b) => a[3] - b[3]); const next = new Set(); let missing = false;
    for (const [l, i, j] of want) { const k = l * 65536 + i * 256 + j; let e = this.cache.get(k); if (!e) { if (budget-- > 0) { e = { m: this.build(l, i, j), t: 0 }; this.cache.set(k, e); } else { missing = true; continue; } } next.add(k); e.t = performance.now(); }
    if (!missing) { for (const k of this.active) if (!next.has(k)) this.cache.get(k).m.visible = false; for (const k of next) this.cache.get(k).m.visible = true; this.active = next; }
    if (this.cache.size > 320) { const old = [...this.cache].filter(([k]) => !this.active.has(k)).sort((a, b) => a[1].t - b[1].t).slice(0, 60); for (const [k, e] of old) { this.group.remove(e.m); e.m.geometry.dispose(); this.cache.delete(k); } }
    return missing;
  }
}
