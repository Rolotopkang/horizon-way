// 城市建筑：真实层高（办公 3.6-3.9m / 住宅 3.05m），立面由着色器按米制尺寸生成
import * as THREE from 'three';
import { G, hook, HASH } from '../core/shared.js';
import { HALF } from './layout.js';
import { rng } from '../core/noise.js';

export const FACADE_FS = /* glsl */`
varying vec4 vB; varying vec2 vF; varying vec3 vWP; varying vec3 vON; uniform float uNight, uWet, uSnow;
${HASH}
vec3 gEm; float gRough, gMetal; vec3 gNO;
float box( float x, float a, float b, float aa ) { return smoothstep( a - aa, a + aa, x ) * smoothstep( b + aa, b - aa, x ); }
vec3 facade() {
  float st = vB.x, sd = vB.y, tint = vB.z, top = vB.w; float u = vF.x, h = vF.y; gEm = vec3( 0. ); gRough = .85; gMetal = 0.; gNO = vec3( 0. );
  vec4 n = texture2D( uNoise, vec2( u, h ) / 37. + sd ); vec3 col=vec3(0.); float D = length( vWP - cameraPosition );
  if ( st > 6.1 ) { // 坡屋面：陶瓦 / 石板 / 金属
    vec3 rc = st < 6.9 ? vec3( .33, .35, .36 ) : st < 7.15 ? vec3( .34, .125, .065 ) : st < 7.45 ? vec3( .095, .11, .125 ) : vec3( .17, .10, .062 ); float row = fract( h / .33 ); float nr = 1. - smoothstep( 25., 90., D ); vec4 q = texture2D( uNoise, vWP.xz / 7. ); col = rc * ( .72 + .56 * q.g ) * mix( 1., .62 + .42 * smoothstep( 0., .3, row ), nr ) * mix( 1., .86 + .2 * step( .5, fract( u / .3 + .5 * mod( floor( h / .33 ), 2. ) ) ), nr * step( 6.9, st ) ); col = mix( col, vec3( .8, .84, .9 ), uSnow * smoothstep( .1, .4, q.r + .25 ) ); gRough = .8; return col * mix( 1., .65, uWet ); }
  if ( vON.y > .5 && st < 3.9 || st > 5.9 ) { // 屋面
    vec4 q = texture2D( uNoise, vWP.xz / 11. ); col = mix( vec3( .16, .155, .15 ), vec3( .27, .26, .245 ), sd ) * ( .7 + .6 * q.g ); col = mix( col, vec3( .8, .84, .9 ), uSnow * smoothstep( .2, .5, q.r + .2 ) ); gRough = .92; return col; }
  float aau = fwidth( u ) * .7, aah = fwidth( h ) * .7;
  float fh = st < .5 ? 3.9 : st < 1.5 ? 3.6 : 3.05, bw = st < .5 ? 1.5 : st < 1.5 ? 3.0 : st < 2.5 ? 3.6 : st < 3.5 ? 3.2 : 2.9; float gf = st < 3.5 ? ( st < 1.5 ? 5.2 : 4.2 ) : 0.; float hh = h - gf; vec2 c = vec2( floor( u / bw ), floor( hh / fh ) ); vec2 f = vec2( fract( u / bw ) * bw, fract( hh / fh ) * fh );
  float far = smoothstep( .25, 1.1, max( aau / bw, aah / fh ) * 2.2 ); float rnd = h21( c + sd * 91. ), rf = h11( c.y + sd * 53. ); float lit = step( rnd, .30 + .25 * rf ) * uNight; vec3 lc = mix( vec3( 1., .70, .38 ), vec3( .80, .90, 1. ), step( .62, h11( rnd * 77. + ( st < 1.5 ? .5 : 0. ) ) ) ) * ( .35 + .9 * h11( rnd * 31. ) );
  float win=0., a1=0.; vec3 wall=vec3(.2), gl = vec3( .018, .024, .03 );
  if ( st < .5 ) { // 玻璃幕墙
    vec3 tc = tint < .25 ? vec3( .020, .045, .065 ) : tint < .5 ? vec3( .035, .05, .052 ) : tint < .75 ? vec3( .015, .035, .055 ) : vec3( .06, .05, .038 ); float mu = 1. - box( f.x, .05, bw - .05, aau + .01 ), mh = 1. - box( f.y, .10, fh - .06, aah + .01 ); float sp = box( f.y, 0., .85, aah + .02 ); wall = mix( vec3( .30, .31, .32 ), vec3( .05 ), step( .5, fract( tint * 7. ) ) ); col = tc * ( .75 + .5 * h11( rnd * 9. ) ); col = mix( col, tc * 2.2 + .01, sp * .7 ); float fr = max( mu, mh ) * ( 1. - far * .8 ); col = mix( col, wall, fr * .85 ); gRough = mix( .06 + .05 * rnd, .45, fr ); gMetal = 0.; gNO.xy = ( vec2( h21( c + 5. ), h21( c + 9. ) ) - .5 ) * .022 * ( 1. - far ); win = ( 1. - fr ) * ( 1. - sp ); gEm = lc * lit * win * .5;
  } else if ( st < 1.5 ) { // 办公：横向带窗
    wall = mix( vec3( .44, .42, .385 ), vec3( .25, .255, .26 ), step( .5, tint ) ) * ( .8 + .4 * n.r ); win = box( f.y, 1.0, 3.05, aah + .02 ) * box( f.x, .14, bw - .14, aau + .02 ); win = mix( win, .5, far ); col = mix( wall, gl * 1.5, win ); gRough = mix( .85, .1, win ); gEm = lc * lit * win * .5;
  } else if ( st < 2.5 ) { // 住宅：窗 + 阳台
    vec3 w1 = tint < .3 ? vec3( .52, .46, .37 ) : tint < .6 ? vec3( .50, .49, .46 ) : tint < .8 ? vec3( .42, .30, .22 ) : vec3( .36, .38, .38 ); wall = w1 * ( .82 + .36 * n.g ); float balc = step( .5, h11( c.x + sd * 17. ) ); win = box( f.y, .95 - balc * .85, 2.45, aah + .02 ) * box( f.x, .85 - balc * .35, bw - .85 + balc * .35, aau + .02 ); win = mix( win, .3, far ); col = mix( wall, gl * 1.3, win ); float rail = balc * box( f.y, .02, 1.05, aah + .02 ) * box( f.x, .3, bw - .3, aau + .02 ) * ( 1. - far ); col = mix( col, wall * 1.12, rail * .82 ); col *= 1. - .35 * balc * box( f.y, 2.5, 2.9, aah + .05 ) * ( 1. - far ); gRough = mix( .9, .14, win * ( 1. - rail ) ); gEm = lc * lit * win * ( 1. - rail * .8 ) * .45;
  } else if ( st < 3.5 ) { // 砖墙低层
    vec3 w1 = tint < .35 ? vec3( .30, .125, .075 ) : tint < .6 ? vec3( .46, .40, .32 ) : tint < .8 ? vec3( .20, .22, .235 ) : vec3( .50, .47, .43 ); vec2 bk = vec2( u / .24 + .5 * mod( floor( h / .075 ), 2. ), h / .075 ); float mr = ( step( .06, fract( bk.x ) ) * step( .12, fract( bk.y ) ) ); wall = w1 * ( .8 + .4 * n.r ) * mix( 1., .75 + .3 * mr, ( 1. - smoothstep( 12., 45., D ) ) * step( tint, .6 ) ); win = box( f.y, .8, 2.4, aah + .02 ) * box( f.x, .75, bw - .75, aau + .02 ); win = mix( win, .25, far ); float sill = box( f.y, .62, .8, aah + .02 ) * box( f.x, .65, bw - .65, aau + .02 ) * ( 1. - far ); col = mix( wall, gl * 1.3, win ); col = mix( col, vec3( .45 ), sill ); gRough = mix( .92, .14, win ); gEm = lc * lit * win * .45;
  } else if ( st < 4.5 ) { // 民居
    vec3 w1 = tint < .3 ? vec3( .66, .62, .54 ) : tint < .55 ? vec3( .60, .50, .36 ) : tint < .75 ? vec3( .52, .56, .56 ) : vec3( .44, .22, .15 ); wall = w1 * ( .85 + .3 * n.g ); win = box( f.y, .95, 2.25, aah + .02 ) * box( f.x, .85, bw - .85, aau + .02 ) * step( .25, h11( c.x * 3.1 + c.y + sd * 7. ) ); win = mix( win, .15, far ); float fr = box( f.y, .85, 2.35, aah + .02 ) * box( f.x, .75, bw - .75, aau + .02 ) * step( .25, h11( c.x * 3.1 + c.y + sd * 7. ) ) * ( 1. - far ); col = mix( wall, vec3( .7 ), fr ); col = mix( col, gl * 1.4, win ); col *= .75 + .25 * smoothstep( 0., .9, h ); gRough = mix( .92, .14, win ); gEm = lc * lit * win * .5; 
  } else { // 仓库：波纹钢板
    vec3 w1 = tint < .35 ? vec3( .42, .44, .45 ) : tint < .65 ? vec3( .14, .22, .30 ) : vec3( .42, .16, .09 ); float cg = .5 + .5 * sin( u * 6.2831 / .28 ); wall = w1 * mix( .9, .7 + .4 * cg, 1. - smoothstep( 15., 70., D ) ) * ( .8 + .4 * n.r ); col = wall; float dr = box( mod( u, 11. ), 3., 7.2, aau + .02 ) * step( h, 4.2 ); col = mix( col, vec3( .3, .31, .32 ) * ( .8 + .3 * step( .5, fract( h / .5 ) ) ), dr ); gRough = .55; gMetal = .3; float w2 = box( h, top - 1.9, top - 1., aah + .02 ) * box( f.x, .3, bw - .3, aau + .02 ); col = mix( col, gl, w2 ); gEm = lc * lit * w2 * .4; }
  if ( gf > 0. && h < gf && st < 3.5 ) { // 临街首层
    float sw = 6.4; float su = fract( u / sw ) * sw; float si = floor( u / sw ); float g = box( su, .35, sw - .35, aau + .02 ) * box( h, .35, gf - 1.15, aah + .02 ); g = mix( g, .6, smoothstep( .3, 1., aau / sw * 3. ) ); float sr = h21( vec2( si, sd * 71. ) ); vec3 fr = mix( vec3( .08 ), vec3( .32, .30, .27 ), step( .5, sr ) ); col = mix( fr * ( .8 + .4 * n.r ), gl * 1.6, g ); gRough = mix( .7, .08, g ); float open = step( .3, sr ); vec3 sc = .5 + .5 * cos( 6.283 * ( sr * 3. + vec3( 0., .33, .67 ) ) ); float sign = box( h, gf - .95, gf - .3, aah + .02 ) * box( su, .6, sw - .6, aau + .02 ) * open; col = mix( col, sc * .55 + .05, sign * .8 ); gEm = vec3( 1., .82, .58 ) * g * open * uNight * ( .5 + .3 * n.b ) + sc * sign * ( uNight * 1.3 + .02 ); gMetal = 0.; }
  
    // Reveal window mullions, lintel shadow, blinds and weathering near the street.
    if (hh>=0. && st<4.5) {
      float nearWall = 1.-smoothstep(46.,184.,D);
      float frame = (1.-smoothstep(.026,.05+aau,abs(f.x-bw*.5)))*nearWall;
      float shade = smoothstep(.18,.35,rf)*smoothstep(.9,1.02,f.y/fh+rnd*.49);
      float louver=.75+.22*smoothstep(.25,.72,fract(f.y*7.5));
      vec3 glazing=mix(vec3(.016,.023,.031),vec3(.054,.067,.078),rnd);
      glazing=mix(glazing,vec3(.16,.139,.111)*louver,shade*.74);
      col=mix(col,glazing,clamp(win*(1.-far)*.72,0.,1.));
      col=mix(col,wall*.65,frame*win*.82);
      col*=1.-.23*(1.-smoothstep(.04,.36,f.y))*nearWall;
      gEm*=1.-frame*.93;
      gRough=mix(gRough,.42,frame);
    }
    vec4 patina=texture2D(uNoise,vec2(u*.31,h*.085)+sd);
    col*=mix(.76,1.05,patina.a+.16)*(1.-.18*(1.-smoothstep(.0,1.2,h)));
    col = mix( col, col * .72, uWet * .5 ); col *= mix( .72, 1., smoothstep( 0., 7., h ) ); return col;
}`;
export class Buildings {
  constructor(W, ground, scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    const m = this.mat = new THREE.MeshStandardMaterial({ side: THREE.FrontSide });
    hook(m, { key: 'facade', vpars: 'attribute vec4 aB; varying vec4 vB; varying vec2 vF; varying vec3 vWP; varying vec3 vON;', vertex: { begin_vertex: 'vec3 transformed = position; vB = aB; vF = uv; vWP = position; vON = normal;' }, fpars: FACADE_FS,
      fragment: { map_fragment: 'diffuseColor.rgb = facade();', roughnessmap_fragment: 'float roughnessFactor = gRough;', metalnessmap_fragment: 'float metalnessFactor = gMetal;', normal_fragment_maps: 'normal = normalize( normal + mat3( viewMatrix ) * vec3( gNO.x, gNO.y, gNO.x ) );', emissivemap_fragment: 'totalEmissiveRadiance += gEm;' } });
    const cells = new Map(); this.beacons = [];
    for (const b of W.buildings) { const k = Math.floor((b.x + HALF) / 520) + ',' + Math.floor((b.z + HALF) / 520); let c = cells.get(k); if (!c) cells.set(k, c = { P: [], N: [], U: [], B: [], I: [] }); this.make(b, c); }
    for (const b of W.blocks) { const k = Math.floor((b.x + HALF) / 520) + ',' + Math.floor((b.z + HALF) / 520); let c = cells.get(k); if (!c) cells.set(k, c = { P: [], N: [], U: [], B: [], I: [] }); (c.K ||= []).push(b); }
    const pave = this.paveMat();
    for (const c of cells.values()) {
      if (c.I.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(c.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(c.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(c.U, 2)); g.setAttribute('aB', new THREE.Float32BufferAttribute(c.B, 4)); g.setIndex(c.I); g.computeBoundingSphere(); const q = new THREE.Mesh(g, m); q.castShadow = q.receiveShadow = true; q.matrixAutoUpdate = false; this.group.add(q); }
      if (c.K) { const P = [], N = [], U = [], I = []; for (const b of c.K) { const ca = Math.cos(b.rot), sa = Math.sin(b.rot), w = b.w / 2, d = b.d / 2, y0 = b.y - .35, y1 = b.y + .15, V = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, e]) => [b.x + a * ca - e * sa, b.z + a * sa + e * ca]); let v = P.length / 3; const pk = b.park ? 10 : 0; V.forEach((p, i) => { P.push(p[0], y1, p[1]); N.push(0, 1, 0); U.push(([-w, w, w, -w][i]), ([-d, -d, d, d][i]) + (b.park ? 2000 : 0)); }); I.push(v, v + 3, v + 1, v + 1, v + 3, v + 2); for (let i = 0; i < 4; i++) { const a = V[i], e = V[(i + 1) % 4]; v = P.length / 3; const nx = e[1] - a[1], nz = -(e[0] - a[0]), l = Math.hypot(nx, nz); for (const [p, y] of [[a, y0], [e, y0], [e, y1], [a, y1]]) { P.push(p[0], y, p[1]); N.push(nx / l, 0, nz / l); U.push(9999, y); } I.push(v, v + 2, v + 1, v, v + 3, v + 2); } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeBoundingSphere(); const q = new THREE.Mesh(g, pave); q.receiveShadow = true; q.matrixAutoUpdate = false; this.group.add(q); }
    }
  }
  paveMat() {
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }); return hook(m, { key: 'pave', vpars: 'varying vec2 vF; varying vec3 vWP;', vertex: { begin_vertex: 'vec3 transformed = position; vF = uv; vWP = position;' }, fpars: `varying vec2 vF; varying vec3 vWP; uniform sampler2D uGround; uniform vec3 uGrassA; uniform float uWet, uSnow; float gRough;`,
      fragment: { map_fragment: `float D = length( vWP - cameraPosition ); vec4 n = texture2D( uNoise, vWP.xz / 23. ); vec4 g = texture2D( uGround, vWP.xz / 2.6 ); float park = step( 1000., vF.y ) * step( vF.x, 5000. ); vec2 t = fract( vF / .6 ); float gr = smoothstep( .0, .04, t.x ) * smoothstep( .0, .04, t.y ); vec3 c = mix( vec3( .30, .285, .26 ), vec3( .36, .34, .31 ), n.r ) * mix( 1., .72 + .28 * gr, 1. - smoothstep( 8., 40., D ) ) * ( .85 + .3 * g.a ); if ( vF.x > 5000. ) c = vec3( .33, .325, .31 ); vec3 gs = uGrassA * ( .75 + .7 * g.r ) * ( .8 + .4 * n.g ); c = mix( c, gs, park * step( 2., min( 1e3, abs( vF.x ) + 2. ) ) ); c = mix( c, vec3( .78, .82, .88 ), uSnow * smoothstep( .25, .55, n.b * .6 + n.r * .5 ) * .9 ); c *= mix( 1., .6, uWet ); gRough = mix( .9, .32, uWet * ( 1. - park ) ); diffuseColor.rgb = c;`, roughnessmap_fragment: 'float roughnessFactor = gRough;' } });
  }
  make(b, c) {
    const R = rng(b.seed), tint = R(), sd = R(), ca = Math.cos(b.rot), sa = Math.sin(b.rot), self = this;
    const quad = (pts, n, uv, st, top) => { const v = c.P.length / 3; for (let i = 0; i < pts.length; i++) { const [x, y, z] = pts[i]; c.P.push(b.x + x * ca - z * sa, y, b.z + x * sa + z * ca); c.N.push(n[0] * ca - n[2] * sa, n[1], n[0] * sa + n[2] * ca); c.U.push(uv[i][0], uv[i][1]); c.B.push(st, sd, tint, top); } for (let i = 1; i < pts.length - 1; i++) c.I.push(v, v + i, v + i + 1); };
    // 以多边形截面拉伸
    const prism = (poly, y0, y1, st, ox = 0, oz = 0, u0 = 0) => { let u = u0; const n = poly.length, top = y1 - b.y; for (let i = 0; i < n; i++) { const a = poly[i], e = poly[(i + 1) % n], dx = e[0] - a[0], dz = e[1] - a[1], l = Math.hypot(dx, dz); quad([[a[0] + ox, y0, a[1] + oz], [a[0] + ox, y1, a[1] + oz], [e[0] + ox, y1, e[1] + oz], [e[0] + ox, y0, e[1] + oz]], [dz / l, 0, -dx / l], [[u, y0 - b.y], [u, y1 - b.y], [u + l, y1 - b.y], [u + l, y0 - b.y]], st, top); u += Math.ceil(l / 3) * 3 + 3; } quad(poly.map((p) => [p[0] + ox, y1, p[1] + oz]).reverse(), [0, 1, 0], poly.map((p) => p).reverse(), 6, top); };
    const rect = (w, d, ch = 0) => ch ? [[-w + ch, -d], [w - ch, -d], [w, -d + ch], [w, d - ch], [w - ch, d], [-w + ch, d], [-w, d - ch], [-w, -d + ch]] : [[-w, -d], [w, -d], [w, d], [-w, d]];
    const w = b.w / 2, d = b.d / 2, y = b.y, H = b.h, st = b.style;
    const roofStuff = (rw, rd, yy, k) => { for (let i = 0; i < k; i++) { const a = 1.2 + R() * 2.2, e = 1 + R() * 1.8, hh = 1 + R() * 1.6; prism(rect(a, e), yy, yy + hh, 6, (R() - .5) * 2 * Math.max(0, rw - a - 1), (R() - .5) * 2 * Math.max(0, rd - e - 1)); } };
    const parapet = (rw, rd, yy, s) => { for (const [ox, oz, a, e] of [[0, -rd + .15, rw, .15], [0, rd - .15, rw, .15], [-rw + .15, 0, .15, rd], [rw - .15, 0, .15, rd]]) prism(rect(a, e), yy, yy + 1.1, s === 0 ? 6 : 6, ox, oz); };
    if (st <= 1 && H > 60) { // 高层：裙房 + 塔楼 + 退台
      const pod = 9 + R() * 9; prism(rect(w, d), y, y + pod, st === 0 ? 1 : st); let tw = w * (.72 + R() * .16), td = d * (.72 + R() * .16), y0 = y + pod; const tiers = H > 150 ? 2 + (R() * 2 | 0) : 1 + (R() * 1.6 | 0), ch = R() < .4 ? Math.min(tw, td) * (.12 + R() * .22) : 0;
      for (let i = 0; i < tiers; i++) { const y1 = i === tiers - 1 ? y + H : y0 + (y + H - y0) * (.45 + R() * .25); prism(rect(tw, td, ch), y0, y1, st); y0 = y1; tw *= .74 + R() * .12; td *= .74 + R() * .12; }
      prism(rect(tw * .55, td * .5), y + H, y + H + 5, 6); if (H > 130) { prism(rect(.35, .35), y + H + 5, y + H + 5 + H * .13, 6); self.beacons.push([b.x, y + H + 5 + H * .13, b.z]); } else roofStuff(tw, td, y + H, 3);
    } else if (st <= 3) { const L = R() < .3 && w > 14 && d > 14; if (L) { prism(rect(w, d * .42), y, y + H, st, 0, -d * .58); prism(rect(w * .4, d * .58), y, y + H * (.6 + R() * .4), st, w * (b.vq = R() < .5 ? -.6 : .6), d * .42); } else { prism(rect(w, d), y, y + H, st); parapet(w, d, y + H, st); roofStuff(w, d, y + H, 2 + (R() * 3 | 0)); } }
    else if (st === 5) { prism(rect(w, d), y, y + H, 5); const rh = Math.min(w, d) * .22; quad([[-w - .3, y + H, d + .3], [w + .3, y + H, d + .3], [w + .3, y + H + rh, 0], [-w - .3, y + H + rh, 0]], [0, .95, .3], [[0, 9], [9, 9], [9, 12], [0, 12]], 6.2, H); quad([[w + .3, y + H, -d - .3], [-w - .3, y + H, -d - .3], [-w - .3, y + H + rh, 0], [w + .3, y + H + rh, 0]], [0, .95, -.3], [[0, 9], [9, 9], [9, 12], [0, 12]], 6.2, H); quad([[-w, y + H, -d], [-w, y + H, d], [-w, y + H + rh, 0]], [-1, 0, 0], [[0, H], [d * 2, H], [d, H + rh]], 5, H + rh + 9); quad([[w, y + H, d], [w, y + H, -d], [w, y + H + rh, 0]], [1, 0, 0], [[0, H], [d * 2, H], [d, H + rh]], 5, H + rh + 9); }
    else { // 民居：坡屋顶 + 门廊 + 烟囱
      prism(rect(w, d), y, y + H, 4); const rh = d * (.55 + R() * .25), o = .55, k = Math.hypot(rh, d), hip = R() < .35 ? w * .3 : 0; const rf = 7 + (R() * 3 | 0) * .3;
      quad([[-w - o, y + H - o * rh / d, d + o], [w + o, y + H - o * rh / d, d + o], [w + o - hip, y + H + rh, 0], [-w - o + hip, y + H + rh, 0]], [0, d / k, rh / k], [[-w, 0], [w, 0], [w, k], [-w, k]], rf, H); quad([[w + o, y + H - o * rh / d, -d - o], [-w - o, y + H - o * rh / d, -d - o], [-w - o + hip, y + H + rh, 0], [w + o - hip, y + H + rh, 0]], [0, d / k, -rh / k], [[-w, 0], [w, 0], [w, k], [-w, k]], rf, H);
      if (hip) { const q = Math.hypot(hip, rh); quad([[-w - o, y + H - o * rh / d, -d - o], [-w - o, y + H - o * rh / d, d + o], [-w - o + hip, y + H + rh, 0]], [-rh / q, hip / q, 0], [[-d, 0], [d, 0], [0, q]], rf, H); quad([[w + o, y + H - o * rh / d, d + o], [w + o, y + H - o * rh / d, -d - o], [w + o - hip, y + H + rh, 0]], [rh / q, hip / q, 0], [[-d, 0], [d, 0], [0, q]], rf, H); }
      else { quad([[-w, y + H, -d], [-w, y + H, d], [-w, y + H + rh, 0]], [-1, 0, 0], [[0, H], [d * 2, H], [d, H + rh]], 4, H); quad([[w, y + H, d], [w, y + H, -d], [w, y + H + rh, 0]], [1, 0, 0], [[0, H], [d * 2, H], [d, H + rh]], 4, H); }
      if (R() < .6) prism(rect(.4, .4), y + H, y + H + rh + .9, 3, w * .5 * (R() - .5) * 2, d * .25); if (R() < .7) prism(rect(1.6, .9), y, y + 2.7, 4, (R() - .5) * w, -d - .9);
    }
  }
}
