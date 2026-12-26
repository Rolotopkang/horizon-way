// 海洋 / 湖泊 / 瀑布
import * as THREE from 'three';
import { G, SKY_UV } from '../core/shared.js';
import { HALF, CELL, GV, LAKE, LAKE_Y, POND, POND_Y, FALLS } from './layout.js';

const VS = /* glsl */`
varying vec3 vW; uniform float uTime, uLevel, uSea;
void main() { vec4 w = modelMatrix * vec4( position, 1. ); float d = length( w.xz - cameraPosition.xz ); float f = uSea * ( 1. - smoothstep( 80., 500., d ) );
  w.y += f * ( sin( w.x * .09 + uTime * 1.1 ) * .16 + sin( w.z * .13 - w.x * .05 + uTime * 1.4 ) * .11 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FS = /* glsl */`
precision highp float; varying vec3 vW; ${SKY_UV}
uniform sampler2D uWaves, uNoise, uHeight; uniform vec3 uSunDir, uSunCol, uFogTint; uniform float uTime, uLevel, uSea, uFogD, uFogFall, uFogGray, uCloud, uNight, uSnow, uWet; uniform vec2 uCloudOff;
float hAt( vec2 p ) { vec2 g = ( p + ${HALF.toFixed(1)} ) / ${CELL.toFixed(1)}; if ( g.x < 0. || g.y < 0. || g.x >= ${(GV - 1).toFixed(1)} || g.y >= ${(GV - 1).toFixed(1)} ) return -60.; ivec2 i = ivec2( g ); vec2 f = fract( g ); float a = texelFetch( uHeight, i, 0 ).r, b = texelFetch( uHeight, i + ivec2( 1, 0 ), 0 ).r, c = texelFetch( uHeight, i + ivec2( 0, 1 ), 0 ).r, d = texelFetch( uHeight, i + ivec2( 1, 1 ), 0 ).r; return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y ); }
void main() {
  vec3 V = cameraPosition - vW; float dist = length( V ); V /= dist; float depth = uLevel - hAt( vW.xz ); if ( depth < -.6 ) discard;
  float t = uTime; vec2 p = vW.xz;
  vec2 n = ( texture2D( uWaves, p / 7.3 + t * vec2( .031, .017 ) ).ba - .5 ) * .5 * exp( -dist / 90. );
  n += ( texture2D( uWaves, p / 23. - t * vec2( .013, .021 ) ).rg - .5 ) * .7 * exp( -dist / 420. ); n += ( texture2D( uWaves, p / 97. + t * vec2( .006, -.004 ) ).rg - .5 ) * .55 * exp( -dist / 2200. ); n += ( texture2D( uWaves, p / 610. + t * .0016 ).rg - .5 ) * .34;
  n *= mix( .42, 1., uSea ) * ( 1. + uWet * .5 ); vec3 N = normalize( vec3( -n.x, 1., -n.y ) );
  float nv = max( dot( N, V ), .02 ); float F = .02 + .98 * pow( 1. - nv, 5. ); F *= 1. - .35 * smoothstep( 300., 5000., dist );
  vec3 R = reflect( -V, N ); R.y = abs( R.y ) + .015; R = normalize( R ); vec3 sky = skyLUT( R );
  { vec2 q = R.xz / max( R.y, .06 ) * 1700. / 9000. + ( vW.xz ) / 9000. + uCloudOff; float cn = textureLod( uNoise, q, 1.5 ).r * .65 + textureLod( uNoise, q * 2.7, 1.5 ).g * .35; float cd = smoothstep( .63 - uCloud * .26, .85 - uCloud * .26, cn ) * smoothstep( .02, .2, R.y ); sky = mix( sky, skyLUT( normalize( vec3( R.x, .1, R.z ) ) ) * .8 + uSunCol * .022, cd * .75 ); }
  vec3 dayL = skyLUT( vec3( 0., 1., 0. ) ) * 1.9 + uSunCol * max( uSunDir.y, 0. ) * .20;
  float dd = max( depth, 0. ); vec3 ab = uSea > .5 ? vec3( .42, .085, .06 ) : vec3( .5, .13, .12 ); vec3 bed = vec3( .55, .5, .38 ) * exp( -dd * 1.4 * ab ); vec3 scat = uSea > .5 ? vec3( .003, .070, .103 ) : vec3( .008, .045, .05 );
  vec3 body = ( bed * exp( -dd * ab ) + scat * ( 1. - exp( -dd * .32 ) ) * 1.15 ) * dayL;
  vec3 H = normalize( uSunDir + V ); float nh = max( dot( N, H ), 0. ), a = mix( .0016, .012, smoothstep( 50., 3000., dist ) ), dn = nh * nh * ( a - 1. ) + 1.; float spec = a / ( 3.1416 * dn * dn ) * .25 * F; float cs = 1. - smoothstep( .75, 1., uCloud );
  vec3 col = body * ( 1. - F ) + sky * F + uSunCol * min( spec, 60. ) * cs * smoothstep( 0., .03, uSunDir.y );
  
  float skim=(1.-smoothstep(.0,.48,V.y))*(1.-uFogGray);
  float ripple=texture2D(uWaves,p*vec2(.031,.091)+vec2(.0,t*.01)).b;
  float sweep=pow(max(0.,dot(normalize(R.xz),normalize(uSunDir.xz))),120.);
  col+=uSunCol*skim*sweep*(.014+.083*smoothstep(.47,.62,ripple))*smoothstep(.015,.09,uSunDir.y);
  col=mix(col,vec3(.016,.14,.21)*dayL,(1.-sweep)*skim*.25*smoothstep(1.,10.,depth));
  // Low-angle silhouette reflected in the bay. The wave normal ripples the reflected outline.
  vec2 island=vec2(3780.,-3032.)-p;
  float travel=dot(island,R.xz);
  if(travel>0. && travel<2000.) {
    vec2 projected=vec2(abs(island.x*R.z-island.y*R.x),R.y*travel);
    float coast=1.-smoothstep(.70,1.,length(projected/vec2(157.,87.)));
    float tower=(1.-smoothstep(7.,11.,projected.x))*(1.-smoothstep(138.,148.,projected.y));
    col=mix(col,col*.54+vec3(.015,.015,.017),max(coast,tower)*.80);
  }
  float fm = texture2D( uNoise, p / 9. + t * .02 ).b * .6 + texture2D( uNoise, p / 31. - t * .012 ).g * .6; float band = uSea * ( smoothstep( 1.1, .05, depth ) * ( .55 + .6 * sin( depth * 4.6 + t * .9 + fm * 5. ) ) + smoothstep( .35, .0, depth ) ); band += ( 1. - uSea ) * smoothstep( .3, .0, depth ) * .4; float foam = clamp( band * smoothstep( .42, .72, fm + band * .25 ), 0., 1. ) * exp( -dist / 1800. );
  foam += uSea * smoothstep( .80, .93, texture2D( uNoise, p / 160. + t * .004 ).r * .5 + fm * .5 ) * .35 * exp( -dist / 700. ) * step( 4., depth );
  col = mix( col, vec3( .82 ) * dayL * .62, foam * .8 );
  float al = clamp( smoothstep( -.05, .5, depth ) * .55 + dd * .22 + F + foam, 0., 1. );
  vec3 w = -V * dist; float tt = -V.y * uFogFall * dist; float amt = uFogD * exp( -max( cameraPosition.y, 0. ) * uFogFall ) * dist * ( abs( tt ) < 1e-3 ? 1. : ( 1. - exp( -tt ) ) / tt ); vec3 ext = exp( -amt * mix( vec3( .62, .88, 1.42 ), vec3( 1. ), uFogGray ) ); vec3 fc = skyLUT( normalize( vec3( -V.x, .035, -V.z ) ) ) * uFogTint; col = col * ext + fc * ( 1. - ext );
  gl_FragColor = vec4( col, al );
}`;
export class Water {
  constructor(scene, terrain) {
    const mk = (level, sea) => new THREE.ShaderMaterial({ uniforms: { ...G, uLevel: { value: level }, uSea: { value: sea } }, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: true, side: THREE.DoubleSide });
    // 海面：以相机为中心的放射网格
    const rings = 72, seg = 96, pos = [0, 0, 0], idx = []; for (let i = 1; i <= rings; i++) { const r = 4 * Math.pow(1.137, i) - 4 + i * 2; for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
    for (let k = 0; k < seg; k++) idx.push(0, 1 + (k + 1) % seg, 1 + k); for (let i = 0; i < rings - 1; i++) for (let k = 0; k < seg; k++) { const a = 1 + i * seg + k, b = 1 + i * seg + (k + 1) % seg, c = a + seg, d = b + seg; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.sea = new THREE.Mesh(g, mk(0, 1)); this.sea.frustumCulled = false; this.sea.renderOrder = 2; scene.add(this.sea);
    const poly = (pts, y) => { const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], -p[1]))), q = new THREE.ShapeGeometry(s); q.rotateX(-Math.PI / 2); const m = new THREE.Mesh(q, mk(y, 0)); m.position.y = y; m.renderOrder = 2; scene.add(m); return m; };
    let cx = 0, cz = 0; for (const p of LAKE) { cx += p[0] / LAKE.length; cz += p[1] / LAKE.length; }
    this.lake = poly(LAKE.map((p, i) => { const a = LAKE[(i + LAKE.length - 1) % LAKE.length], b = LAKE[(i + 1) % LAKE.length], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz); return [p[0] + tz / l * 52, p[1] - tx / l * 52]; }), LAKE_Y);
    this.pond = poly(Array.from({ length: 28 }, (_, i) => { const a = i / 28 * Math.PI * 2; return [POND.c[0] + Math.cos(a) * 112, POND.c[1] + Math.sin(a) * 112]; }), POND_Y);
    this.buildFalls(scene, terrain);
  }
  buildFalls(scene, terrain) {
    // 三股水幕，沿真实崖面高度贴合
    const pos = [], uv = [], idx = [], [fx, fz] = FALLS.c;
    for (const [ox, w] of [[-34, 15], [0, 26], [33, 13]]) {
      const x0 = fx + ox, nu = 8; let z0 = fz - 6; for (let z = fz - 8; z < fz + 110; z += 2) if (terrain.height(x0, z) < FALLS.top - 7) { z0 = z - 3; break; }
      const y0 = terrain.height(x0, z0 - 6) + .5, H = y0 - POND_Y, base = pos.length / 3, nv = 26;
      for (let j = 0; j <= nv; j++) { const t = j / nv, fall = Math.max(0, t - .1) / .9, y = y0 - H * Math.pow(fall, 1.25), z = z0 - 10 + Math.min(t / .1, 1) * 9 + 8 * Math.sqrt(fall) ; for (let i = 0; i <= nu; i++) { const u = i / nu - .5; const xx = x0 + u * w * (1 + t * .35), zz = Math.max(z, 0 * z) + Math.cos(u * 3) * 1.6; pos.push(xx, Math.max(y, POND_Y - .2), zz); uv.push(u * w, t * H + ox); } }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.ShaderMaterial({ uniforms: { ...G }, transparent: true, side: THREE.DoubleSide, depthWrite: false, vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: `precision highp float; varying vec2 vUv; varying vec3 vW; ${SKY_UV} uniform sampler2D uNoise; uniform vec3 uSunDir, uSunCol; uniform float uTime; void main(){ float a = texture2D( uNoise, vec2( vUv.x / 11., vUv.y / 70. - uTime * .24 ) ).b, b = texture2D( uNoise, vec2( vUv.x / 4., vUv.y / 38. - uTime * .37 ) ).g, c = texture2D( uNoise, vec2( vUv.x / 30., vUv.y / 120. - uTime * .13 ) ).r; float d = a * .5 + b * .35 + c * .35; vec3 L = skyLUT( vec3( 0., 1., 0. ) ) * 2.2 + skyLUT( normalize( vec3( 0., .1, 1. ) ) ) * .7 + uSunCol * .2 * smoothstep( -.02, .2, uSunDir.y ); gl_FragColor = vec4( L * mix( vec3( .45, .62, .68 ), vec3( .97 ), smoothstep( .4, .75, d ) ), smoothstep( .3, .58, d ) * .93 ); }` });
    this.falls = new THREE.Mesh(g, m); this.falls.renderOrder = 3; scene.add(this.falls);
    // 水雾
    const n = 46, sp = new Float32Array(n * 3), sd = new Float32Array(n); for (let i = 0; i < n; i++) { sp[i * 3] = fx + (Math.random() - .5) * 105; sp[i * 3 + 1] = POND_Y + 1 + Math.random() * 7; sp[i * 3 + 2] = fz + 66 + Math.random() * 26; sd[i] = Math.random(); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); mg.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
    const mm = new THREE.ShaderMaterial({ uniforms: { ...G }, transparent: true, depthWrite: false, vertexShader: 'attribute float seed; varying float vS; uniform float uTime; void main(){ float t = fract( uTime * .1 + seed ); vS = sin( t * 3.1416 ); vec4 p = modelViewMatrix * vec4( position + vec3( sin( seed * 40. ) * 8. * t, t * 13., t * 16. ), 1. ); gl_Position = projectionMatrix * p; gl_PointSize = min( ( 8. + 16. * t ) * 620. / -p.z, 420. ); }', fragmentShader: `precision highp float; varying float vS; ${SKY_UV} uniform vec3 uSunCol; void main(){ float r = length( gl_PointCoord - .5 ) * 2.; vec3 L = skyLUT( vec3( 0., 1., 0. ) ) * 2.4 + uSunCol * .16; gl_FragColor = vec4( L, smoothstep( 1., 0., r ) * .16 * vS ); }` });
    this.mist = new THREE.Points(mg, mm); this.mist.renderOrder = 4; this.mist.frustumCulled = false; scene.add(this.mist);
  }
  update(cam) { this.sea.position.set(Math.round(cam.x / 4) * 4, 0, Math.round(cam.z / 4) * 4); this.mist.visible = Math.hypot(cam.x - FALLS.c[0], cam.z - FALLS.c[1]) < 900; }
}
