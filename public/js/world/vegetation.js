// 植被：46 万棵树。近处 3D 网格（真实 8~24 米高），远处为启动时烘焙的公告板；近景草地 GPU 实例化
import * as THREE from 'three';
import { G, hook, HASH } from '../core/shared.js';
import { HALF, SIZE, CELL, GV } from './layout.js';
import { rng } from '../core/noise.js';
import { mergeBoxes } from './roads.js';

const TC = 256, TN = SIZE / TC, TYPES = 4;
export const TREE = [ // 类型：高、公告板半宽、树干碰撞半径
  { h: 21, w: 4.6, r: .32 }, { h: 13, w: 6.4, r: .34 }, { h: 10.5, w: 4.4, r: .24 }, { h: 1.9, w: 1.7, r: 0 },
];
function atlas() { // 四象限：云杉枝 | 阔叶簇 | 棕榈叶 | 树皮
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S * 2; const g = c.getContext('2d'), R = rng(5); g.clearRect(0, 0, S * 2, S * 2);
  const gray = (v, a = 1) => { v = v | 0; return `rgba(${v},${v},${v},${a})`; };
  // 云杉枝：主茎 + 侧枝 + 针叶
  g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip(); g.translate(S / 2, S - 4); const twig = (x, y, a, l, w) => { const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l; g.strokeStyle = gray(70); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke(); const n = l / 2.1; for (let i = 0; i < n; i++) { const t = i / n, px = x + (ex - x) * t, py = y + (ey - y) * t; for (const s of [-1, 1]) { const b = a + s * (.75 + R() * .4), q = 15 * (1 - t * .35) * (.7 + R() * .5); g.strokeStyle = gray(105 + R() * 120); g.lineWidth = 1.5 + R(); g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * q, py + Math.sin(b) * q); g.stroke(); } } };
  twig(0, 0, -Math.PI / 2, S - 30, 7); for (let i = 0; i < 17; i++) { const t = .04 + i / 18, l = (1 - t) * S * .46 + 24; for (const s of [-1, 1]) twig(0, -t * (S - 30), -Math.PI / 2 + s * (1.02 + R() * .16), l * (.85 + R() * .2), 3.4); } g.restore();
  // 阔叶簇
  g.save(); g.beginPath(); g.rect(S, 0, S, S); g.clip(); g.translate(S * 1.5, S / 2); for (let i = 0; i < 9; i++) { const a = R() * 6.28; g.strokeStyle = gray(62); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * S * .38, Math.sin(a) * S * .38); g.stroke(); }
  for (let i = 0; i < 590; i++) { const a = R() * 6.28, d = Math.pow(R(), .7) * S * (.34 + .13 * Math.sin(a * 5 + 1)), x = Math.cos(a) * d, y = Math.sin(a) * d, v = 60 + (i / 590) * 90 + R() * 105; g.save(); g.translate(x, y); g.rotate(R() * 6.28); g.fillStyle = gray(v); const l = 8 + R() * 10; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * .62, l, 0); g.quadraticCurveTo(0, l * .62, -l, 0); g.fill(); g.strokeStyle = gray(v * .72); g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore(); } g.restore();
  // 棕榈叶
  g.save(); g.beginPath(); g.rect(0, S, S, S); g.clip(); g.translate(S / 2, S * 2 - 4); g.strokeStyle = gray(120); g.lineWidth = 8; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -S + 14); g.stroke(); for (let i = 0; i < 74; i++) { const t = i / 74, y = -t * (S - 20), l = Math.sin(Math.PI * Math.min(1, t * .86 + .14)) * S * .42 + 14; for (const s of [-1, 1]) { g.strokeStyle = gray(110 + R() * 110); g.lineWidth = 5.4 * (1 - t * .5); g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(s * l * .5, y - 26, s * l, y - 8 + R() * 16); g.stroke(); } } g.restore();
  // 树皮
  g.save(); g.translate(S, S); g.fillStyle = gray(96); g.fillRect(0, 0, S, S); for (let i = 0; i < 1500; i++) { g.fillStyle = gray(50 + R() * 110, .5); g.fillRect(R() * S, R() * S, 2 + R() * 7, 20 + R() * 70); } g.restore();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; return t;
}
// 几何：aK = (叶=1/皮=0, 卡片随机, 摆动权重)
function builder() {
  const P = [], N = [], U = [], K = [], I = []; const Q = [[0, .5], [.5, .5], [0, 0], [.5, 0]];
  const card = (o, r, u, w, h, q, n, rnd, sway, bend = 0, seg = 1) => { const b = P.length / 3; for (let j = 0; j <= seg; j++) for (const s of [-1, 1]) { const t = j / seg, p = o.clone().addScaledVector(r, s * w).addScaledVector(u, t * h); p.y -= bend * t * t; const nn = typeof n === 'function' ? n(p) : n; P.push(p.x, p.y, p.z); N.push(nn.x, nn.y, nn.z); U.push(Q[q][0] + .008 + (s * .5 + .5) * .484, Q[q][1] + .008 + t * .484); K.push(1, rnd, sway * (.4 + t * .6)); } for (let j = 0; j < seg; j++) { const a = b + j * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
  const tube = (a, b, r0, r1, sg = 6) => { const v = P.length / 3, d = b.clone().sub(a), l = d.length(); d.normalize(); const x = new THREE.Vector3(1, 0, 0); if (Math.abs(d.x) > .8) x.set(0, 0, 1); const e = x.clone().cross(d).normalize(), f = d.clone().cross(e); for (let j = 0; j < 2; j++) for (let i = 0; i <= sg; i++) { const q = i / sg * 6.2832, n = e.clone().multiplyScalar(Math.cos(q)).addScaledVector(f, Math.sin(q)), p = (j ? b : a).clone().addScaledVector(n, j ? r1 : r0); P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); U.push(.5 + i / sg * .48, .01 + Math.min(.47, j * l * .08)); K.push(0, 0, 0); } for (let i = 0; i < sg; i++) { const p = v + i, q = p + sg + 1; I.push(p, p + 1, q, p + 1, q + 1, q); } };
  const done = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 3)); g.setIndex(I); return g; };
  return { card, tube, done };
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function treeGeo(type) {
  const b = builder(), R = rng(40 + type * 7);
  if (type === 0) { b.tube(V3(0, -1, 0), V3(0, 20, 0), .3, .03, 7); const W = 17; for (let i = 0; i < W; i++) { const t = i / (W - 1), y = 1.7 + t * 18.1, len = (1 - t) * 4.5 + .55, k = i < 11 ? 7 : 5; for (let j = 0; j < k; j++) { const a = (j / k + i * .37 + R() * .08) * 6.2832, dir = V3(Math.cos(a), 0, Math.sin(a)), up = t > .93 ? .9 : -.16 - (1 - t) * .26, u = V3(dir.x, up, dir.z).normalize(), r = V3(-dir.z, .0, dir.x); const roll = (R() - .5) * .5; r.y = roll; r.normalize(); b.card(V3(0, y, 0), r, u, len * .42, len * (.88 + R() * .25), 0, (p) => V3(p.x, len * .55, p.z).normalize(), R(), .05 + t * .1, len * .07, 1); } } b.card(V3(0, 18.6, 0), V3(1, 0, 0), V3(0, 1, 0), .55, 2.4, 0, V3(0, 1, 0), .1, .15); b.card(V3(0, 18.6, 0), V3(0, 0, 1), V3(0, 1, 0), .55, 2.4, 0, V3(0, 1, 0), .1, .15); }
  else if (type === 1) { const lobes = [[0, 8.7, 0, 3.7], [2.6, 7.4, .9, 2.7], [-2.3, 7.7, 1.5, 2.8], [.5, 7.1, -2.7, 2.7], [-1.4, 6.3, -1.6, 2.4], [1.1, 10.4, .4, 2.4]]; b.tube(V3(0, -.8, 0), V3(.12, 3.6, .05), .36, .25, 7); for (const l of lobes) b.tube(V3(.1, 3.3, .04), V3(l[0] * .85, l[1] - .4, l[2] * .85), .17, .05, 5); const c = V3(0, 7.2, 0); for (const l of lobes) { const n = Math.round(l[3] * 17); for (let i = 0; i < n; i++) { const z = R() * 1.7 - .7, a = R() * 6.2832, q = Math.sqrt(Math.max(0, 1 - z * z)), d = V3(q * Math.cos(a), z, q * Math.sin(a)), p = V3(l[0], l[1], l[2]).addScaledVector(d, l[3] * (.5 + R() * .56)); const u = V3(R() - .5, R() * .8 + .1, R() - .5).normalize(), r = d.clone().cross(u).normalize(), s = .64 + R() * .56; const nn = p.clone().sub(c).normalize().lerp(d, .5).normalize(); u.crossVectors(r, d).normalize(); b.card(p.clone().addScaledVector(u, -s), r, u, s, s * 2, 1, nn, R(), .16); } } }
  else if (type === 2) { let p = V3(0, -.6, 0); for (let i = 0; i < 6; i++) { const q = V3(Math.pow((i + 1) / 6, 2) * 1.1, (i + 1) * 1.55, 0); b.tube(p, q, .2 - i * .012, .19 - i * .012, 7); p = q; } for (let i = 0; i < 17; i++) { const a = (i / 17 + R() * .03) * 6.2832 * 1.0, e = i % 3 === 0 ? .75 : i % 3 === 1 ? .25 : -.15, d = V3(Math.cos(a), e, Math.sin(a)).normalize(), r = V3(-Math.sin(a), 0, Math.cos(a)); b.card(p, r, d, .72, 3.9, 2, (v) => V3(d.x * .4, 1, d.z * .4).normalize(), R(), .5, 1.9 + (.75 - e) * .7, 4); } }
  else { for (let i = 0; i < 20; i++) { const a = R() * 6.28, z = R() * .85 + .1, q = Math.sqrt(1 - z * z), d = V3(q * Math.cos(a), z, q * Math.sin(a)), p = V3(0, .35, 0).addScaledVector(d, .62), u0 = V3(R() - .5, 1, R() - .5).normalize(), r = d.clone().cross(u0).normalize(), u = new THREE.Vector3().crossVectors(r, d).normalize(), s = .62 + R() * .3; b.card(p.addScaledVector(u, -s), r, u, s, s * 2, 1, d, R(), .08); } }
  return b.done();
}
const TINT = /* glsl */`
uniform vec3 uLeafA, uLeafB, uLeafC, uGrassA; uniform float uLeafAmt, uSnow, uSnowLine, uWet;
vec3 leafTint( float type, float r, float lum ) { vec3 c; if ( type < .5 ) c = mix( vec3( .018, .048, .018 ), vec3( .04, .075, .026 ), r ); else if ( type < 1.5 ) { c = mix( uLeafA, uLeafB, smoothstep( .2, .8, r ) ); c = mix( c, uLeafC, step( .80, r ) ); } else if ( type < 2.5 ) c = mix( vec3( .06, .11, .025 ), vec3( .11, .15, .04 ), r ); else c = mix( uGrassA * vec3( .6, .75, .6 ), uLeafA * .8, r ); return c * ( .12 + 1.9 * lum * lum + .5 * lum ); }
`;
export class Vegetation {
  constructor(W, scene, renderer) {
    this.W = W; this.scene = scene; this.group = new THREE.Group(); scene.add(this.group); this.atlas = atlas(); this.geos = [0, 1, 2, 3].map(treeGeo); this.density = 1;
    this.bake(renderer); this.near = []; this.nearMax = [2600, 1800, 260, 1500]; this.last = new THREE.Vector3(1e9, 0, 0);
    const bark = 'vec3 bark = mix( vec3( .085, .062, .045 ), vec3( .16, .135, .11 ), sampledDiffuseColor.r );';
    for (let t = 0; t < TYPES; t++) {
      const m = new THREE.MeshStandardMaterial({ map: this.atlas, alphaTest: .42, side: THREE.DoubleSide, roughness: .85 }); m.defines = { DIRECT_WRAP: '.42' }; // 叶片透光
      hook(m, { key: 'tree' + t, vpars: 'attribute vec3 aK; attribute float aR; varying vec3 vK; varying float vRn; varying float vYw; varying float vAo; uniform float uTime; uniform vec2 uWind;', fpars: TINT + 'varying vec3 vK; varying float vRn; varying float vYw; varying float vAo;' + HASH,
        vertex: { begin_vertex: 'vec3 transformed = position; vK = aK; vRn = aR; { vec3 ip = instanceMatrix[ 3 ].xyz; float ph = uTime * 1.7 + ip.x * .13 + ip.z * .17; float sw = aK.z * ( sin( ph + position.y * .4 ) * .6 + sin( ph * 2.7 + aK.y * 20. ) * .4 ); transformed.xz += uWind * sw * .55; transformed.y += sw * .12; vYw = ip.y + position.y; vAo = ' + ['1.', 'mix( .54, 1.18, smoothstep( 3.6, 10.5, position.y ) ) * mix( .6, 1., smoothstep( 1.2, 4.2, length( position.xz ) ) )', '1.', 'mix( .5, 1.1, position.y )'][t] + '; }', normal_vertex: '#include <normal_vertex>' },
        fragment: { map_fragment: `vec4 sampledDiffuseColor = texture2D( map, vMapUv ); float mipA = .5 * log2( max( dot( dFdx( vMapUv ), dFdx( vMapUv ) ), dot( dFdy( vMapUv ), dFdy( vMapUv ) ) ) * 1048576. ); float al = sampledDiffuseColor.a * ( 1. + max( 0., mipA ) * .19 ); float lum = min( .96, sampledDiffuseColor.r / max( sampledDiffuseColor.a, .41 ) ); ${bark} if ( vK.x > .5 ) { ${t === 1 || t === 3 ? 'if ( vK.y > uLeafAmt + .05 ) discard;' : ''} diffuseColor.rgb = leafTint( ${t}., vRn, lum ) * vAo; } else { diffuseColor.rgb = bark; al = 1.; } float sline = uSnowLine < 0. ? 0. : smoothstep( uSnowLine - 100., uSnowLine + 80., vYw ); float sv = max( uSnow, sline ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .75, .79, .85 ) * ( .6 + .5 * lum ), sv * smoothstep( .25, .75, fract( vK.y * 7.3 ) * .5 + lum * .45 ) * ${t === 0 ? '.75' : t === 2 ? '.2' : '.5'} ); diffuseColor.rgb *= 1. - .3 * uWet; diffuseColor.a = al;`,
          normal_fragment_begin: 'float faceDirection = 1.; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;' } });
      const g = this.geos[t].clone(), cap = this.nearMax[t], im = new THREE.InstancedMesh(g, m, cap); g.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1)); im.count = 0; im.frustumCulled = false; im.castShadow = im.receiveShadow = true; this.group.add(im); this.near.push(im);
    }
    this.bbMats = [0, 1, 2, 3].map((t) => this.bbMat(t)); this.bbDepth = [0, 1, 2, 3].map((t) => this.bbDepthMat(t));
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); this.quad = q; this.cells = new Map();
    this.buildGrass();
  }
  bake(renderer) { // 公告板烘焙：R=明度 G=叶遮罩 B=卡片随机 A=透明
    const S = 512, rt = new THREE.WebGLRenderTarget(S * 4, S * 2, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); rt.texture.anisotropy = 4;
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: this.atlas } }, side: THREE.DoubleSide, vertexShader: 'attribute vec3 aK; varying vec2 vUv; varying vec3 vK; varying vec3 vN; void main(){ vUv = uv; vK = aK; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: 'varying vec2 vUv; varying vec3 vK; varying vec3 vN; uniform sampler2D map; void main(){ vec4 t = texture2D( map, vUv ); if ( vK.x > .5 && t.a < .4 ) discard; float ao = vK.x > .5 ? .62 + .38 * clamp( vN.y * .7 + .5, 0., 1. ) : 1.; gl_FragColor = vec4( t.r / max( t.a, .4 ) * ao, vK.x, vK.y, 1. ); }' });
    const sc = new THREE.Scene(); const old = renderer.getClearAlpha(), oc = renderer.getClearColor(new THREE.Color()); renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.autoClear = false;
    for (let t = 0; t < 4; t++) { const { h, w } = TREE[t], cam = new THREE.OrthographicCamera(-w, w, h, 0, -40, 40); const o = new THREE.Mesh(this.geos[t], m); sc.add(o); rt.viewport.set(t * S, 0, S, S * 2); rt.scissor.set(t * S, 0, S, S * 2); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(sc, cam); sc.remove(o); }
    renderer.autoClear = true; renderer.setRenderTarget(null); renderer.setClearColor(oc, old); this.bb = rt.texture;
  }
  bbVert(t, sun) { const { h, w } = TREE[t]; return `vec3 bC = ${sun ? '-uSunDir * 1000.' : 'iT.xyz - uCam'}; float bD = distance( iT.xyz, uCam ); vec2 bd = normalize( bC.xz ); vec3 bR = vec3( -bd.y, 0., bd.x ); float hs = fract( sin( iT.x * 12.99 + iT.z * 78.23 ) * 43758.5 ); float mir = hs > .5 ? 1. : -1.; float vis = step( uTreeNear, bD );`; }
  bbMat(t) {
    const { h, w } = TREE[t], m = new THREE.MeshStandardMaterial({ alphaTest: .4, roughness: .9, side: THREE.DoubleSide }); m.defines = { DIRECT_WRAP: '.42' };
    return hook(m, { key: 'bb' + t, uniforms: { uBB: { value: this.bb } }, vpars: 'attribute vec4 iT; varying vec2 vQ; varying float vRn; varying float vYw; uniform vec3 uCam; uniform float uTreeNear;', fpars: TINT + 'varying vec2 vQ; varying float vRn; varying float vYw; uniform sampler2D uBB;',
      vertex: { beginnormal_vertex: this.bbVert(t) + 'vec3 bF = vec3( -bd.x, 0., -bd.y ); vec3 objectNormal = normalize( bR * position.x * .85 + bF * .75 + vec3( 0., .25 + position.y * .55, 0. ) );', begin_vertex: `vec3 transformed = iT.xyz + ( bR * position.x * ${w.toFixed(2)} + vec3( 0., position.y * ${h.toFixed(2)}, 0. ) ) * iT.w * vis; vQ = vec2( ( ${t}. + .5 + position.x * mir * .496 ) / 4., position.y ); vRn = fract( hs * 7.31 ); vYw = transformed.y;` },
      fragment: { map_fragment: `vec4 q = texture2D( uBB, vQ ); float mp = .5 * log2( max( dot( dFdx( vQ * vec2( 2048., 1024. ) ), dFdx( vQ * vec2( 2048., 1024. ) ) ), dot( dFdy( vQ * vec2( 2048., 1024. ) ), dFdy( vQ * vec2( 2048., 1024. ) ) ) ) ); vec3 c = q.rgb / max( q.a, .3 ); float al = q.a * ( 1. + max( 0., mp ) * .22 ); ${t === 1 || t === 3 ? 'al *= mix( mix( 1., .42, step( uLeafAmt + .05, c.b ) ), 1., 1. - c.g );' : ''} diffuseColor.rgb = mix( mix( vec3( .085, .062, .045 ), vec3( .16, .135, .11 ), c.r ), leafTint( ${t}., vRn, c.r ), c.g ); float sline = uSnowLine < 0. ? 0. : smoothstep( uSnowLine - 100., uSnowLine + 80., vYw ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .75, .79, .85 ) * ( .6 + .5 * c.r ), max( uSnow, sline ) * smoothstep( .25, .8, vQ.y * .4 + c.r * .6 ) * ${t === 0 ? '.75' : t === 2 ? '.2' : '.5'} ); diffuseColor.rgb *= ( 1. - .3 * uWet ) * mix( .55, 1.05, smoothstep( 0., .75, vQ.y ) ); diffuseColor.a = al;`, normal_fragment_begin: 'float faceDirection = 1.; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;' } });
  }
  bbDepthMat(t) {
    const { h, w } = TREE[t], m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, alphaTest: .4 });
    return hook(m, { key: 'bbd' + t, uniforms: { uBB: { value: this.bb } }, vpars: 'attribute vec4 iT; varying vec2 vQ; uniform vec3 uCam, uSunDir; uniform float uTreeNear;', fpars: 'varying vec2 vQ; uniform sampler2D uBB;', vertex: { begin_vertex: this.bbVert(t, true) + `vec3 transformed = iT.xyz + ( bR * position.x * ${w.toFixed(2)} + vec3( 0., position.y * ${h.toFixed(2)}, 0. ) ) * iT.w * vis; vQ = vec2( ( ${t}. + .5 + position.x * mir * .496 ) / 4., position.y );` }, fragment: { map_fragment: 'diffuseColor.a = texture2D( uBB, vQ ).a;' } });
  }
  cell(ci) { // 惰性创建公告板实例
    let c = this.cells.get(ci); if (c) return c; c = { m: [], c: new THREE.Vector3(-HALF + (ci % TN + .5) * TC, 0, -HALF + ((ci / TN | 0) + .5) * TC) }; this.cells.set(ci, c); const T = this.W.trees, X = this.W.treeIdx;
    for (let t = 0; t < TYPES; t++) { const o = X[(ci * TYPES + t) * 2], n = X[(ci * TYPES + t) * 2 + 1]; if (!n) continue; const g = new THREE.InstancedBufferGeometry(); g.index = this.quad.index; g.attributes.position = this.quad.attributes.position; g.attributes.normal = this.quad.attributes.normal; g.setAttribute('iT', new THREE.InstancedBufferAttribute(T.subarray(o * 4, (o + n) * 4), 4)); g.instanceCount = n; let mn = 1e9, mx = -1e9; for (let i = o; i < o + n; i++) { const y = T[i * 4 + 1]; if (y < mn) mn = y; if (y > mx) mx = y; } g.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.c.x, (mn + mx) / 2 + 10, c.c.z), Math.hypot(182, (mx - mn) / 2 + 14)); const m = new THREE.Mesh(g, this.bbMats[t]); m.customDepthMaterial = this.bbDepth[t]; m.matrixAutoUpdate = false; m.receiveShadow = true; m.userData = { t, n }; this.group.add(m); c.m.push(m); }
    return c;
  }

  scrub(cam, cnt, M, q, Y, p, s) {
    const { biome, H, norm } = this.W, im = this.near[3], colors = im.geometry.attributes.aR.array;
    const range = 105 + 60 * this.density, pitch = 6.8;
    const u = Math.floor(cam.x / pitch), v = Math.floor(cam.z / pitch), rad = Math.ceil(range / pitch);
    for (let j = v - rad; j <= v + rad; j++) for (let i = u - rad; i <= u + rad; i++) {
      const seed = Math.imul(i, 73856093) ^ Math.imul(j, 19349663);
      const rand = rng(seed);
      const windy = i*pitch>3300 && i*pitch<3950 && j*pitch<-2030 && j*pitch>-2580;
      if (rand() > (windy?.59:.22) * this.density) continue;
      const x0 = (i + rand()) * pitch, z0 = (j + rand()) * pitch;
      const d = Math.hypot(x0 - cam.x, z0 - cam.z);
      if (d >= range) continue;
      const size = (.36 + rand() * (windy?1.28:.77)) * Math.min(1, (range - d) / 42);
      const count = 2 + Math.floor(rand() * 3), tint = rand();
      for (let n = 0; n < count; n++) {
        if (cnt[3] >= this.nearMax[3]) return;
        const a = rand() * 6.283, r = n * (.5 + rand() * .8);
        const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
        const w = size * (1 - n * .15), h = w * (.56 + rand() * .44);
        const tx = (x + HALF) / CELL, tz = (z + HALF) / CELL;
        if (tx < 0 || tz < 0 || tx >= GV - 1 || tz >= GV - 1) continue;
        const k = Math.floor(tz) * GV + Math.floor(tx), b = k * 4;
        if (biome[b+2] + biome[b+6] + biome[b+GV*4+2] + biome[b+GV*4+6] > 60 ||
            biome[b] > 75 || biome[b+3] > 90 || norm[b+2] > 115 ||
            (norm[b]-128)**2 + (norm[b+1]-128)**2 > 4700) continue;
        const dx = tx % 1, dz = tz % 1;
        const y = dx + dz <= 1 ? H[k] * (1-dx-dz) + H[k+1]*dx + H[k+GV]*dz :
          H[k+GV+1]*(dx+dz-1) + H[k+1]*(1-dz) + H[k+GV]*(1-dx);
        if (y < 2.6 || y > 610 || (z < -1500 && x < 900 && y < 44.8)) continue;
        q.setFromAxisAngle(Y, a);
        M.compose(p.set(x, y - h*.105, z), q, s.set(w, h, w*.88));
        im.setMatrixAt(cnt[3], M);
        colors[cnt[3]++] = .84*tint + .16*rand();
      }
    }
  }
  buildGrass() {
    const R = rng(3), P = [], N = [], Y = [], I = []; 
    for (let b = 0; b < 10; b++) {
      const a = R()*6.283, dx = Math.cos(a), dz = Math.sin(a);
      const x = (R()-.5)*.39, z = (R()-.5)*.39, w = .007 + R()*.011;
      const h = .29 + R()*.42, lean = .035 + R()*.19, v = P.length / 3;
      P.push(x-dx*w, 0, z-dz*w, x+dx*w, 0, z+dz*w, x-dz*lean, h, z+dx*lean);
      Y.push(0, 0, 1);
      for (let i = 0; i < 3; i++) N.push(-dz*.22, 1, dx*.22);
      I.push(v, v+1, v+2);
    }
    const M = 190, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aY', new THREE.Float32BufferAttribute(Y, 1)); g.setIndex(I); const o = new Float32Array(M * M * 2); for (let j = 0, k = 0; j < M; j++) for (let i = 0; i < M; i++) { o[k++] = i; o[k++] = j; } g.setAttribute('iG', new THREE.InstancedBufferAttribute(o, 2)); g.instanceCount = M * M;
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1 }); m.defines = { DIRECT_WRAP: '.18' };
    hook(m, { key: 'grass', vpars: `attribute vec2 iG; attribute float aY; varying float vY; varying vec3 vGc; uniform sampler2D uHeight, uBiome, uNormT, uNoise; uniform vec3 uCam, uGrassA, uGrassB; uniform float uTime, uSnow, uSnowLine; uniform vec2 uWind; ${HASH}
float hT( vec2 p ) { vec2 g = clamp( ( p + ${HALF.toFixed(1)} ) / ${CELL.toFixed(1)}, vec2( 0. ), vec2( ${(GV - 1.01).toFixed(2)} ) ); ivec2 i = ivec2( g ); vec2 f = fract( g ); float a = texelFetch( uHeight, i, 0 ).r, b = texelFetch( uHeight, i + ivec2( 1, 0 ), 0 ).r, c = texelFetch( uHeight, i + ivec2( 0, 1 ), 0 ).r, d = texelFetch( uHeight, i + ivec2( 1, 1 ), 0 ).r; return f.x + f.y <= 1. ? a + ( b - a ) * f.x + ( c - a ) * f.y : d + ( c - d ) * ( 1. - f.x ) + ( b - d ) * ( 1. - f.y ); }`,
      vertex: { beginnormal_vertex: `const float SP = .404; vec2 cb = floor( uCam.xz / SP ); vec2 gc = iG + ( cb - mod( cb, ${M}. ) ); gc += ${M}. * floor( ( cb - gc ) / ${M}. + .5 ); vec2 gp = ( gc + vec2( h21( gc ), h21( gc + 7.7 ) ) ) * SP; float gd = distance( gp, uCam.xz ); vec2 tuv = ( ( gp + ${HALF.toFixed(1)} ) / ${CELL.toFixed(1)} + .5 ) / ${GV.toFixed(1)}; vec4 bio = textureLod( uBiome, tuv, 0. ), nt = textureLod( uNormT, tuv, 0. ); vec2 nx = nt.rg * 2.008 - 1.004; float gy = hT( gp ); float n1 = textureLod( uNoise, gp / 210., 0. ).g, n2 = textureLod( uNoise, gp / 47., 0. ).r, nb = textureLod( uNoise, gp / 9., 0. ).g;
  
  float verge = 1. - smoothstep( .012, .34, bio.b + .12 * ( .5 - nb ) );
  float slope = 1. - smoothstep( .13, .27, dot( nx, nx ) );
  float tuft = smoothstep( .19, .73, nb * .65 + n2 * .35 );
  float keep = verge * slope * ( 1. - smoothstep( .10, .32, bio.r ) )
             * ( 1. - smoothstep( .16, .44, nt.b ) ) * smoothstep( 2.1, 3.5, gy )
             * step( h21( gc + 3.3 ), mix( .96, .46, bio.g ) * ( .36 + .64 * tuft ) )
             * step( gy, uSnowLine < 0. ? 1e4 : uSnowLine - 60. );
  float gs = keep * ( 1. - smoothstep( 24., 37., gd ) )
           * ( .32 + .56 * h21( gc + 1.9 ) ) * ( .49 + .72 * tuft )
           * mix( 1., .48, uSnow ) * mix( 1., 1.4, bio.a );
  vec3 objectNormal = normalize( normal + vec3( nx.x, 0., nx.y ) );`,
        begin_vertex: `float ga = h21( gc + 5.1 ) * 6.283; mat2 gr = mat2( cos( ga ), sin( ga ), -sin( ga ), cos( ga ) ); vec3 transformed = position * vec3( 1., gs, 1. ); transformed.xz = gr * transformed.xz * smoothstep( .015, .17, gs ); transformed.y -= dot( transformed.xz, nx ) * inversesqrt( max( .62, 1. - dot( nx, nx ) ) ); float gust = sin( uTime * 2.1 + gp.x * .21 + gp.y * .16 ) * .5 + sin( uTime * 5.3 + gp.x * 1.3 ) * .2 + .4; transformed.xz += uWind * gust * aY * .096 * gs; transformed += vec3( gp.x, gy - .02, gp.y ); vY = aY; vec3 gcA = mix( uGrassA, uGrassB, clamp( n1 * .8 - .1 + ( n2 - .5 ) * .5 + h21( gc ) * .25, 0., 1. ) ) * ( .7 + .6 * h21( gc + 8. ) ); vGc = mix( gcA, vec3( .75, .79, .85 ), uSnow * .5 );` },
      fpars: 'varying float vY; varying vec3 vGc; uniform float uWet;', fragment: { lights_fragment_end: '#include <lights_fragment_end>\n reflectedLight.directSpecular *= .13; reflectedLight.indirectSpecular *= .2;', map_fragment: 'diffuseColor.rgb = vGc * mix( .43, 1.32, vY ) * ( 1. - .3 * uWet );', normal_fragment_begin: 'float faceDirection = 1.; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;' } });
    this.grass = new THREE.Mesh(g, m); this.grass.frustumCulled = false; this.grass.receiveShadow = true; this.group.add(this.grass);
  }
  update(cam, camObj) {
    const far = 3400 * this.density; const c0 = Math.floor((cam.x + HALF) / TC), r0 = Math.floor((cam.z + HALF) / TC), k = Math.ceil(far / TC); this.vis ||= new Set(); const nv = new Set(); let made = 0;
    for (let j = Math.max(0, r0 - k); j <= Math.min(TN - 1, r0 + k); j++) for (let i = Math.max(0, c0 - k); i <= Math.min(TN - 1, c0 + k); i++) { const ci = j * TN + i, dx = -HALF + (i + .5) * TC - cam.x, dz = -HALF + (j + .5) * TC - cam.z, d = Math.hypot(dx, dz); if (d > far) continue; if (!this.cells.has(ci) && made++ > (this.warm ? 6 : 1e9)) continue; const c = this.cell(ci); nv.add(ci); for (const m of c.m) { m.visible = m.userData.t < 2 || d < 1100; m.castShadow = d < 760; m.geometry.instanceCount = d > 2200 ? m.userData.n * .7 | 0 : m.userData.n; } }
    for (const ci of this.vis) if (!nv.has(ci)) for (const m of this.cells.get(ci).m) m.visible = false; this.vis = nv; this.warm = true;
    if (this.last.distanceToSquared(cam) < 100) return; this.last.copy(cam); const R = G.uTreeNear.value + 13, T = this.W.trees, X = this.W.treeIdx, M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = V3(0, 1, 0), p = V3(), s = V3(); const cnt = [0, 0, 0, 0];
    const u0 = Math.floor((cam.x - R + HALF) / TC), u1 = Math.floor((cam.x + R + HALF) / TC), v0 = Math.floor((cam.z - R + HALF) / TC), v1 = Math.floor((cam.z + R + HALF) / TC);
    for (let j = v0; j <= v1; j++) for (let i = u0; i <= u1; i++) { if (i < 0 || j < 0 || i >= TN || j >= TN) continue; const ci = j * TN + i; for (let t = 0; t < TYPES; t++) { const o = X[(ci * TYPES + t) * 2], n = X[(ci * TYPES + t) * 2 + 1], im = this.near[t], ar = im.geometry.attributes.aR.array; for (let e = o; e < o + n; e++) { const x = T[e * 4], y = T[e * 4 + 1], z = T[e * 4 + 2], d2 = (x - cam.x) ** 2 + (z - cam.z) ** 2 + (y - cam.y) ** 2; if (d2 > R * R || cnt[t] >= this.nearMax[t]) continue; const w = T[e * 4 + 3], h = Math.abs(Math.sin(x * 12.99 + z * 78.23) * 43758.5) % 1; q.setFromAxisAngle(Y, h * 6.283); M.compose(p.set(x, y, z), q, s.set(w, w, w)); im.setMatrixAt(cnt[t], M); ar[cnt[t]++] = (h * 7.31) % 1; } } }
    this.scrub(cam, cnt, M, q, Y, p, s);
    this.near.forEach((im, t) => { im.count = cnt[t]; im.instanceMatrix.needsUpdate = true; im.geometry.attributes.aR.needsUpdate = true; });
  }
  // 树被撞倒 / 重新长出：缩放置零即可同时隐藏近景网格、远景公告板与阴影
  setTree(e, t, s) {
    const T = this.W.trees, X = this.W.treeIdx, ci = Math.floor((T[e * 4 + 2] + HALF) / TC) * TN + Math.floor((T[e * 4] + HALF) / TC), o = X[(ci * TYPES + t) * 2]; T[e * 4 + 3] = s; this.last.set(1e9, 0, 0);
    const m = this.cells.get(ci)?.m.find((q) => q.userData.t === t); if (m) { const a = m.geometry.attributes.iT; a.array[(e - o) * 4 + 3] = s; a.addUpdateRange((e - o) * 4, 4); a.needsUpdate = true; }
  }
  // 正在倒下的树：每种树一个小容量实例网格，由破坏系统逐帧写入姿态
  fallers(t, cap = 10) { this.fl ||= []; if (this.fl[t]) return this.fl[t]; const g = this.geos[t].clone(); g.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(cap).fill(.4), 1)); const m = new THREE.InstancedMesh(g, this.near[t].material, cap); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.group.add(m); return this.fl[t] = m; }
  // 供物理：附近树干
  trunks(x, z, r, out) { out.length = 0; const T = this.W.trees, X = this.W.treeIdx; for (let j = Math.floor((z - r + HALF) / TC); j <= Math.floor((z + r + HALF) / TC); j++) for (let i = Math.floor((x - r + HALF) / TC); i <= Math.floor((x + r + HALF) / TC); i++) { if (i < 0 || j < 0 || i >= TN || j >= TN) continue; const ci = j * TN + i; for (let t = 0; t < 3; t++) { const o = X[(ci * TYPES + t) * 2], n = X[(ci * TYPES + t) * 2 + 1]; for (let e = o; e < o + n; e++) { const dx = T[e * 4] - x, dz = T[e * 4 + 2] - z; if (dx * dx + dz * dz < r * r) out.push(T[e * 4], T[e * 4 + 1], T[e * 4 + 2], TREE[t].r * T[e * 4 + 3]); } } } return out; }
}
