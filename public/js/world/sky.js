// 物理大气散射天空、云层、昼夜与天气、环境光照
import * as THREE from 'three';
import { G, SKY_UV, HASH } from '../core/shared.js';
import { clamp, lerp, smooth, sat } from '../core/noise.js';

const SUN_E = 20;
const LUT_FS = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec3 uS; uniform float uE; uniform float uHaze; uniform vec3 uMoonAmb;
const float PI = 3.14159265; const float Rg = 6360e3, Ra = 6440e3; const vec3 bR = vec3( 5.802e-6, 13.558e-6, 33.1e-6 ); const vec3 bO = vec3( .65e-6, 1.881e-6, .085e-6 );
vec2 rs( vec3 o, vec3 d, float r ) { float b = dot( o, d ), c = dot( o, o ) - r * r, h = b * b - c; if ( h < 0. ) return vec2( 1e9, -1e9 ); h = sqrt( h ); return vec2( -b - h, -b + h ); }
vec3 dens( float h ) { return vec3( exp( -h / 8000. ), exp( -h / 1200. ), max( 0., 1. - abs( h - 25000. ) / 15000. ) ); }
void main() {
  float az = ( vUv.x - .5 ) * 2. * PI, e = vUv.y * 2. - 1.; float el = sign( e ) * e * e * PI * .5; float el0 = el; el = max( el, -.02 );
  vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) ), o = vec3( 0., Rg + 200., 0. );
  float bM = 3.996e-6 * uHaze; vec2 g = rs( o, d, Rg ), a = rs( o, d, Ra ); float tm = a.y; if ( g.x > 0. ) tm = min( tm, g.x );
  const int N = 28; float ds = tm / float( N ); vec3 od = vec3( 0. ), L = vec3( 0. ), M = vec3( 0. ), ms = vec3( 0. );
  for ( int i = 0; i < N; i++ ) {
    float f0 = float( i ) / float( N ), f1 = float( i + 1 ) / float( N ); float t0 = f0 * f0 * tm, t1 = f1 * f1 * tm; float st = t1 - t0; vec3 p = o + d * ( t0 + t1 ) * .5; float h = length( p ) - Rg; vec3 dn = dens( h ) * st; od += dn;
    vec3 up = normalize( p ); vec2 sh = rs( p, uS, Rg - 2000. ); vec3 so = vec3( 0. ); float sl = rs( p, uS, Ra ).y / 8.;
    for ( int j = 0; j < 8; j++ ) so += dens( max( 0., length( p + uS * sl * ( float( j ) + .5 ) ) - Rg ) ) * sl;
    vec3 T = exp( -( bR * ( od.x + so.x ) + bM * 1.1 * ( od.y + so.y ) + bO * ( od.z + so.z ) ) ); if ( sh.x > 0. && sh.x < 1e8 ) T *= 0.;
    vec3 Tv = exp( -( bR * od.x + bM * 1.1 * od.y + bO * od.z ) );
    L += T * dn.x; M += T * dn.y; float mu = dot( up, uS ); ms += Tv * ( bR * dn.x + bM * dn.y ) * smoothstep( -.18, .5, mu ) * vec3( .9, 1., 1.12 ) * .085;
  }
  float mu = dot( d, uS ), k = .8; float pR = 3. / ( 16. * PI ) * ( 1. + mu * mu ), pM = 3. / ( 8. * PI ) * ( 1. - k * k ) * ( 1. + mu * mu ) / ( ( 2. + k * k ) * pow( max( 1. + k * k - 2. * k * mu, 1e-4 ), 1.5 ) );
  vec3 c = uE * ( L * bR * pR + M * bM * min( pM, 2.5 ) + ms ); c += uMoonAmb * ( .35 + .65 * exp( -max( el, 0. ) * 3. ) );
  
  // Warmer multiple scattering close to the horizon, blue scattering higher up.
  float dusk = (1.-smoothstep(.10,.38,uS.y))*smoothstep(-.115,.06,uS.y);
  float horizon = exp(-max(el,0.)*7.);
  float forwardLobe = pow(max(mu,0.),6.);
  c *= mix(vec3(.77,.95,1.13),vec3(1.0),horizon);
  c *= 1. - vec3(.52,.61,.66) * dusk * forwardLobe;
  c += dusk * (vec3(.78,.285,.115)*horizon*(.22+.94*forwardLobe)
       + vec3(.35,.115,.105)*exp(-abs(el-.16)*8.)*(.22 + .78*forwardLobe));
  if ( el0 < -.02 ) c *= mix( 1., .55, clamp( ( -.02 - el0 ) * 3., 0., 1. ) );
  gl_FragColor = vec4( c, 1. );
}`;
const DOME_FS = /* glsl */`
precision highp float; varying vec3 vD; ${SKY_UV} ${HASH}
uniform vec3 uSunDir, uSunCol, uFogTint; uniform float uTime, uCloud, uNight, uEnv, uFogGray; uniform sampler2D uNoise; uniform vec2 uCloudOff; uniform vec3 uGroundC; uniform vec3 uMoon; uniform float uStorm;

// The noise channels have different tile frequencies. Offset slices with altitude
// so the lit edges and darker cloud bases separate in perspective.
float bank(vec2 p, float h, float lod){
  vec2 curl=textureLod(uNoise,p*.77-.12,lod).ga-.5;
  p+=curl*.017+h*vec2(.004,-.003);
  float a=textureLod(uNoise,p,lod).r;
  float b=textureLod(uNoise,p*1.9+.4,lod).a;
  float c=textureLod(uNoise,p*4.12-h*.008,lod+1.12).g;
  float e=textureLod(uNoise,p*8.73+h*.019,lod+1.72).a;
  return .54*a+.24*b+.15*c+.07*e;
}
void main() {
  vec3 d = normalize( vD ); vec3 c = skyLUT( d );
  if ( d.y < 0. && uEnv > .5 ) { c = mix( skyLUT( normalize( vec3( d.x, .02, d.z ) ) ), uGroundC, (1.-smoothstep( -.12, 0., d.y )) ); gl_FragColor = vec4( c, 1. ); return; }
  float sd = dot( d, uSunDir );
  if ( uNight > .01 && d.y > 0. ) { vec3 g = d * 190.; vec3 id = floor( g ); float s = h21( id.xy + id.z * 37.7 ); vec3 f = fract( g ) - .5; float st = step( .9925, s ) * smoothstep( .32, .0, length( f ) ) * ( .5 + .5 * sin( uTime * ( 2. + s * 5. ) + s * 900. ) * .5 + .3 ); c += st * uNight * ( .06 + 1.6 * fract( s * 913. ) * fract( s * 913. ) ) * mix( vec3( .8, .88, 1. ), vec3( 1., .85, .65 ), fract( s * 77. ) ) * smoothstep( 0., .25, d.y );
    float md = dot( d, uMoon ); vec3 mt = normalize( cross( uMoon, vec3( 0., 1., 0. ) ) ), mb = cross( mt, uMoon ); vec2 mp = vec2( dot( d, mt ), dot( d, mb ) ) / .011; float mr = length( mp ); if ( md > 0. && mr < 1.2 ) { float crater = texture2D( uNoise, mp * .11 + .3 ).r; c += smoothstep( 1.02, .96, mr ) * vec3( .95, .95, .88 ) * ( .4 + 1.0 * crater ) * 1.2 * uNight; } c += pow( max( md, 0. ), 380. ) * .05 * uNight * vec3( .7, .8, 1. ); }
  float disc = smoothstep( .999918, .999953, sd ); vec3 sun = uSunCol * ( disc * ( uEnv > .5 ? 2. : 110. ) + pow( max( sd, 0. ), 900. ) * .55 + pow( max( sd, 0. ), 90. ) * .02 );
  
  float daylight=smoothstep(-.08,.08,uSunDir.y);
  float dusk=daylight*(1.-smoothstep(.12,.40,uSunDir.y));
  float mu=max(sd,0.);
  float cloudiness=smoothstep(.6,1.,uCloud);
  if(d.y>.006) {
    vec3 hz=skyLUT(normalize(vec3(d.x,.035,d.z)));
    vec3 blue=skyLUT(normalize(vec3(d.x*.3,.85,d.z*.3)));
    float rayY=max(.012,d.y+.019);
    vec2 wind=uCloudOff;
    // Feathered high cirrus, with a different velocity from the cloud banks.
    vec2 high=d.xz*.126/(d.y+.095)+wind*.39;
    high=mat2(.8,-.5,.6,2.9)*high;
    high+=.035*(textureLod(uNoise,high*.55,.2).rg-.5);
    float silk=textureLod(uNoise,high,.0).a*.61+textureLod(uNoise,high*2.7,.6).g*.39;
    float veil=smoothstep(.48,.79,silk)*smoothstep(.015,.20,d.y)*.32;
    c=mix(c,blue*1.22+hz*.26+uSunCol*(.048+pow(mu,5.)*.12),veil);
    // Integrate a shallow moving slab from bottom to top. Use texture LOD at grazing angles.
    vec2 base=d.xz*.092/rayY;
    vec2 sunStep=uSunDir.xz*.006/max(uSunDir.y,.22);
    float lod=clamp(log2(.08/rayY),0.,3.);
    float stepAlpha=clamp(.26/rayY,.7,2.8);
    float cut=.634-.28*uCloud;
    float facing=pow(mu,9.);
    float nearSun=pow(mu,48.);
    vec3 shaded=(blue*1.08+hz*.136)*vec3(.92,.98,1.08)*(1.-uStorm*.36)
      +vec3(.87,.74,.58)*smoothstep(.10,.52,uSunDir.y)*(1.-uStorm);
    vec3 bounce=vec3(1.,.35,.17)*dusk*(.16+.36*facing);
    float al=0.;vec3 cc=vec3(0.);
    const int slices=14;
    float jitter=.5+.19*(h21(floor(gl_FragCoord.xy))-.5);
    for(int i=0;i<slices;i++) {
      float h=(float(i)+jitter)/float(slices);
      vec2 p=base*(1.+.165*h)+wind+vec2(.422,.241);
      float n=bank(p,h,lod);
      float contour=abs(2.*h-1.);
      float k=n-cut-.098*contour*contour;
      if(k>.0) {
        float thick=smoothstep(.0,.135,k);
        float alt=bank(p+sunStep*.48,h+.12,lod);
        float farN=bank(p+sunStep*1.6,h+.29,lod+.6);
        float transmission=exp(-max(0.,alt-cut-.01)*18. - max(0.,farN-cut-.04)*8.);
        float direct=transmission*(.63+.37*h)+.045;
        float rim=(1.-thick)*(.32+.68*transmission);
        vec3 L = shaded*(.66+.38*h-.20*thick) + bounce*(1.-.4*thick);
        L+=uSunCol*(.094+.17*facing+.24*nearSun+.074*smoothstep(.15,.52,uSunDir.y))*
            (direct + rim*(.12+.62*nearSun))*(1.-.63*cloudiness);
        float alpha=1.-exp(-thick*stepAlpha*.91);
        cc+=(1.-al)*alpha*L;
        al+=(1.-al)*alpha;
        if(al>.987)break;
      }
    }
    float see=smoothstep(.012,.16,d.y);
    cc=mix(hz*.91*al,cc,.34+.66*see);
    // Thinner cloud near the solar disk preserves a visible silver lining.
    float opacity=smoothstep(.007,.057,d.y)*(1.-.69*pow(mu,140.)*(1.-cloudiness));
    c=c*(1.-al*opacity)+cc*opacity;
    c+=sun*pow(max(.0,1.-al*opacity),2.)*smoothstep(.002,.024,d.y);
    c+=vec3(.92,.34,.09)*dusk*(1.35*pow(mu,86.)+.34*pow(mu,14.))*(1.-uStorm);
  }
c = mix( c, skyLUT( normalize( vec3( d.x, .06, d.z ) ) ) * uFogTint, clamp( uFogGray * exp( -max( d.y, 0. ) * 3.2 ) + ( 1. - smoothstep( -.02, .03, d.y ) ) * .0, 0., 1. ) );
  gl_FragColor = vec4( max( c, 0. ), 1. );
}`;

export const WEATHER = {
  clear: { name: '晴朗', cloud: .3, haze: 1, fog: 1.0e-4, gray: 0, wet: 0, rain: 0, sun: 1, storm: 0 },
  cloudy: { name: '多云', cloud: .66, haze: 1.6, fog: 1.35e-4, gray: .12, wet: 0, rain: 0, sun: .82, storm: 0 },
  rain: { name: '小雨', cloud: .92, haze: 3, fog: 3.2e-4, gray: .55, wet: .85, rain: .55, sun: .28, storm: .6 },
  storm: { name: '暴雨', cloud: 1, haze: 4, fog: 5.5e-4, gray: .75, wet: 1, rain: 1, sun: .14, storm: 1 },
  fog: { name: '浓雾', cloud: .72, haze: 5, fog: 2.6e-3, gray: .95, wet: .25, rain: 0, sun: .4, storm: .1 },
};
const S = (a, b, f, la, lb, lc, amt, snow, line) => ({ a, b, f, la, lb, lc, amt, snow, line });
export const SEASON = {
  spring: { name: '春', sub: '万物复苏', ...S([.085, .135, .028], [.13, .17, .045], [.05, .06, .024], [.075, .125, .03], [.115, .16, .042], [.50, .27, .33], 1, 0, 560) },
  summer: { name: '夏', sub: '热浪海岸', ...S([.062, .088, .026], [.135, .13, .05], [.045, .046, .02], [.034, .062, .018], [.055, .085, .025], [.08, .10, .03], 1, 0, 680) },
  autumn: { name: '秋', sub: '金叶山道', ...S([.14, .125, .04], [.20, .15, .055], [.13, .065, .022], [.42, .11, .018], [.5, .24, .025], [.30, .055, .015], .92, 0, 520) },
  winter: { name: '冬', sub: '冰雪挑战', ...S([.12, .11, .06], [.16, .135, .08], [.07, .055, .04], [.13, .095, .06], [.15, .11, .07], [.12, .09, .06], .12, 1, -50) },
};

export class Sky {
  constructor(renderer, scene) {
    this.r = renderer; this.scene = scene; this.tod = 9.5; this.w = { ...WEATHER.clear }; this.target = WEATHER.clear; this.season = 'summer'; this.moon = new THREE.Vector3(.4, .6, -.5).normalize(); this.envT = 0; this.first = true;
    this.lut = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.lutMat = new THREE.ShaderMaterial({ uniforms: { uS: G.uSunDir, uE: { value: SUN_E }, uHaze: { value: 1 }, uMoonAmb: { value: new THREE.Vector3() } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }', fragmentShader: LUT_FS, depthTest: false, depthWrite: false });
    this.lutScene = new THREE.Scene(); this.lutScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lutMat)); this.lutCam = new THREE.Camera(); G.uSky.value = this.lut.texture;
    const mk = (env) => new THREE.ShaderMaterial({ uniforms: { ...G, uEnv: { value: env }, uGroundC: { value: new THREE.Color(.1, .1, .08) }, uMoon: { value: this.moon }, uStorm: { value: 0 } }, vertexShader: 'varying vec3 vD; void main(){ vD = ( modelMatrix * vec4( position, 0. ) ).xyz; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1. ); gl_Position = p.xyww; }', fragmentShader: DOME_FS, side: THREE.BackSide, depthWrite: false, fog: false });
    const geo = new THREE.SphereGeometry(1, 48, 32);
    this.dome = new THREE.Mesh(geo, mk(0)); this.dome.frustumCulled = false; this.dome.renderOrder = 1000; scene.add(this.dome);
    this.envScene = new THREE.Scene(); this.envDome = new THREE.Mesh(geo, mk(1)); this.envDome.scale.setScalar(50); this.envDome.frustumCulled = false; this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // 级联阴影
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.lights = [this.sun, new THREE.DirectionalLight(0, 0), new THREE.DirectionalLight(0, 0)];
    this.ranges = [26, 120, 620];
    this.lights.forEach((l, i) => { l.castShadow = true; scene.add(l); scene.add(l.target); const c = l.shadow.camera, R = this.ranges[i]; c.left = c.bottom = -R; c.right = c.top = R; c.near = 1; c.far = 3200; l.shadow.mapSize.setScalar(2048); l.shadow.bias = [-.000018, -.000092, -.00051][i]; l.shadow.normalBias = [.011, .066, .46][i]; l.shadow.radius = [1.6, 1.3, 1][i]; });
    this.frame = 0;
  }
  setWeather(w) { this.target = WEATHER[w] || WEATHER.clear; this.wname = w; if (this.first) this.w = { ...this.target }; }
  setSeason(s) { this.season = s; const q = SEASON[s]; const set = (u, a) => u.value.setRGB(...a); set(G.uGrassA, q.a); set(G.uGrassB, q.b); set(G.uFloor, q.f); set(G.uLeafA, q.la); set(G.uLeafB, q.lb); set(G.uLeafC, q.lc); G.uLeafAmt.value = q.amt; G.uSnowLine.value = q.line; this.snowT = q.snow; if (this.first) G.uSnow.value = q.snow; }
  update(dt, cam, focus) {
    const w = this.w, t = this.target, k = this.first ? 1 : 1 - Math.exp(-dt / 6); for (const q in t) if (typeof t[q] === 'number') w[q] = lerp(w[q], t[q], k);
    G.uTime.value = (G.uTime.value + dt) % 3600;
    G.uSnow.value = lerp(G.uSnow.value, this.snowT || 0, k); const snowing = G.uSnow.value > .5; this.snowing = snowing;
    const wetT = snowing ? 0 : w.wet; G.uWet.value += (wetT - G.uWet.value) * (this.first ? 1 : 1 - Math.exp(-dt / (wetT > G.uWet.value ? 8 : 30)));
    // 太阳轨迹（约北纬 38°）
    const ha = (this.tod - 12) / 12 * Math.PI, lat = .66, dec = { spring: .1, summer: .38, autumn: -.08, winter: -.36 }[this.season] ?? .2;
    const sy = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha), sx = Math.cos(dec) * Math.sin(-ha), sz = Math.cos(dec) * Math.sin(lat) * Math.cos(ha) - Math.sin(dec) * Math.cos(lat); // 东 +x，南 +z
    
    const sd = G.uSunDir.value.set(sx, sy, sz).normalize();
    // Lock only the renderer for photo presets. Weather, tyres and network clocks stay live.
    if(this.grade==='sunset')sd.set(-.297,.101,-.946).normalize();
    if(this.grade==='coast')sd.set(-.73,.49,-.454).normalize();
    
    this.elev = sd.y; const night = smooth(.04, -.12, sd.y); G.uNight.value = night;
    G.uCloud.value = Math.min(1,w.cloud + .162*(1-w.cloud)); G.uCloudOff.value.x += dt * .00042; G.uCloudOff.value.y += dt * .00014;
    G.uFogD.value = w.fog * (1 + .6 * smooth(.4,.08,sd.y) * (1-w.gray)) * (snowing && w.rain > .2 ? 1.8 : 1); G.uFogGray.value = w.gray; const g = lerp(1, .8, w.storm); G.uFogTint.value.setRGB(g, g, g);
    this.lutMat.uniforms.uHaze.value = w.haze; this.lutMat.uniforms.uMoonAmb.value.set(.049, .069, .102).multiplyScalar(night * (1 - .6 * w.storm));
    this.dome.material.uniforms.uStorm.value = this.envDome.material.uniforms.uStorm.value = w.storm;
    // 直射光颜色：大气透过率
    const el = Math.max(sd.y, -.05), am = 1 / (el + .15 * Math.pow(93.885 - Math.acos(clamp(el, -1, 1)) * 57.2958, -1.253) || 1), airmass = clamp(am, 1, 38), hz = w.haze;
    const tr = [.0464, .1085, .2648].map((b, i) => Math.exp(-airmass * (b + .0048 * 1.1 * hz * 1.4 + [.016, .046, .002][i] * .6))); const vis = smooth(-.03, .045, sd.y);
    const day = tr.map((v) => v * SUN_E * vis * w.sun); const moonI = night * .72 * (1 - .8 * w.storm);
    
    const amber = smooth(.38,.105,sd.y)*smooth(-.07,.07,sd.y);
    day[0]*=1+.16*amber; day[1]*=1+.27*amber; day[2]*=1+.61*amber;
    G.uSunCol.value.setRGB(...day);
    const useSun = vis > .02, dir = (this.lightDir ||= new THREE.Vector3()).copy(useSun ? sd : this.moon); if (useSun) { dir.y = Math.max(dir.y, .035); dir.normalize(); }
    if (useSun) { const m = Math.max(...day, 1e-4); this.sun.color.setRGB(day[0] / m, day[1] / m, day[2] / m); this.sun.intensity = m; } else { this.sun.color.setRGB(.6, .74, 1); this.sun.intensity = moonI; }
    this.r.setRenderTarget(this.lut); this.r.render(this.lutScene, this.lutCam); this.r.setRenderTarget(null);
    this.envT -= dt; if (this.envT <= 0 || this.first) {
      this.envT = 3.2; const a = SEASON[this.season].a, e = (this.sun.intensity * Math.max(dir.y, 0) + 3 * sat(sd.y * 3 + .2)) / 3.14, sn = G.uSnow.value * .5; this.envE = e; this.envDome.material.uniforms.uGroundC.value.setRGB((a[0] * .8 + .03 + sn) * e, (a[1] * .8 + .03 + sn) * e, (a[2] * .8 + .03 + sn) * e);
      const rt = this.pmrem.fromScene(this.envScene, 0, .1, 100); const old = this.env; this.env = rt; this.scene.environment = rt.texture; if (old) old.dispose();
    }
    this.dome.position.set(0, 0, 0);
    // 阴影相机：按纹素对齐避免闪烁
    this.frame++; const L = this.lights, up = Math.abs(dir.y) > .95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), rt = new THREE.Vector3().crossVectors(up, dir).normalize(), u2 = new THREE.Vector3().crossVectors(dir, rt);
    const fwd = cam.getWorldDirection(new THREE.Vector3()); fwd.y = 0; fwd.normalize();
    for (let i = 0; i < 3; i++) {
      const l = L[i], upd = i < 1 || this.first || (i === 1 ? this.frame % 2 === 0 : this.frame % 9 === 0); l.shadow.autoUpdate = false; if (!upd) continue; l.shadow.needsUpdate = true;
      const R = this.ranges[i], c = (i ? cam.position : focus || cam.position).clone().addScaledVector(fwd, i ? R * .72 : 4), tx = 2 * R / l.shadow.mapSize.x;
      const a = Math.round(c.dot(rt) / tx) * tx, b = Math.round(c.dot(u2) / tx) * tx, d = c.dot(dir); c.set(0, 0, 0).addScaledVector(rt, a).addScaledVector(u2, b).addScaledVector(dir, d);
      l.target.position.copy(c); l.position.copy(c).addScaledVector(dir, 1500); l.target.updateMatrixWorld(); l.updateMatrixWorld();
    }
    this.first = false;
  }
  // 自动曝光目标
  exposure() { const e = this.elev, w = this.w; return lerp(3.44, lerp(.95, .345, Math.pow(smooth(-.02, .42, e), .8)), smooth(-.14, .03, e)) * lerp(1, 1.85, w.storm * smooth(-.1, .1, e)) * lerp(1, .72, G.uSnow.value * smooth(0, .2, e)); }
}
