import { G } from './shared.js';
// 后期：HDR → 泛光 → 径向动态模糊 → 色调映射 / 调色 / 暗角
import * as THREE from 'three';
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
const mat = (fs, u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false });
export class Post {
  constructor(r, scene, cam) {
    this.r = r; this.scene = scene; this.cam = cam; this.exp = null; this.samples = 4; this.scale = 1; this.bloomOn = true;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera(); const px = { value: new THREE.Vector2() };
    this.bright = mat('varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float e; void main(){ vec3 c = vec3( 0. ); float w = 0.; for ( int i = 0; i < 4; i++ ) { vec2 o = vec2( i & 1, i >> 1 ) * 2. - 1.; vec3 s = min( texture2D( t, vUv + o * px ).rgb * e, vec3( 60. ) ); float k = 1. / ( 1. + max( s.r, max( s.g, s.b ) ) ); c += s * k; w += k; } c /= w; float l = max( c.r, max( c.g, c.b ) ); gl_FragColor = vec4( c * smoothstep( 1.3, 3.2, l ), 1. ); }', { t: { value: null }, px: { value: new THREE.Vector2() }, e: { value: 1 } });
    this.down = mat('varying vec2 vUv; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = texture2D( t, vUv ).rgb * 4.; c += texture2D( t, vUv + px ).rgb + texture2D( t, vUv - px ).rgb + texture2D( t, vUv + vec2( px.x, -px.y ) ).rgb + texture2D( t, vUv - vec2( px.x, -px.y ) ).rgb; gl_FragColor = vec4( c / 8., 1. ); }', { t: { value: null }, px: { value: new THREE.Vector2() } });
    this.up = mat('varying vec2 vUv; uniform sampler2D t, b; uniform vec2 px; uniform float k; void main(){ vec3 c = vec3( 0. ); c += texture2D( t, vUv + vec2( -px.x * 2., 0. ) ).rgb + texture2D( t, vUv + vec2( px.x * 2., 0. ) ).rgb + texture2D( t, vUv + vec2( 0., px.y * 2. ) ).rgb + texture2D( t, vUv - vec2( 0., px.y * 2. ) ).rgb; c += 2. * ( texture2D( t, vUv + px ).rgb + texture2D( t, vUv - px ).rgb + texture2D( t, vUv + vec2( px.x, -px.y ) ).rgb + texture2D( t, vUv - vec2( px.x, -px.y ) ).rgb ); gl_FragColor = vec4( c / 12. * k + texture2D( b, vUv ).rgb, 1. ); }', { t: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, k: { value: .9 } });
    this.final = mat(/* glsl */`varying vec2 vUv; uniform sampler2D t, b; uniform float e, blur, bloom, uT, sat, rain, fade; uniform vec2 c, res; uniform sampler2D meter; uniform vec4 solar;
vec3 aces( vec3 v ) { v *= .6; mat3 a = mat3( .59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777 ), o = mat3( 1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602 ); v = a * v; v = ( v * ( v + .0245786 ) - .000090537 ) / ( v * ( .983729 * v + .4329510 ) + .238081 ); return clamp( o * v, 0., 1. ); }
float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() { vec2 uv = vUv; vec2 d = uv - c; float r = length( d * vec2( res.x / res.y, 1. ) ); vec3 col;
  float bl = blur * smoothstep( .18, .95, r ); if ( bl > .0005 ) { col = vec3( 0. ); float j = h( gl_FragCoord.xy + fract( uT ) * 61. ); for ( int i = 0; i < 9; i++ ) { float k = ( float( i ) + j ) / 9.; col += min( texture2D( t, uv - d * bl * k ).rgb, vec3( 40. ) ); } col /= 9.; } else col = texture2D( t, uv ).rgb;

  // Bounded local contrast before tone mapping keeps road aggregate visible.
  vec2 px=vec2(1.)/res;
  if(bl<.002) {
    vec3 surround=.25*(texture2D(t,uv+vec2(px.x,.0)).rgb+texture2D(t,uv-vec2(px.x,.0)).rgb+
        texture2D(t,uv+vec2(.0,px.y)).rgb+texture2D(t,uv-vec2(.0,px.y)).rgb);
    vec3 lim=.16*col+vec3(.002);
    col+=clamp((col-surround)*.29,-lim,lim);
  }
  col=col*e + texture2D(b,uv).rgb*bloom;
  if(solar.z>0.){
    vec2 aspect=vec2(res.x/res.y,1.);
    vec2 axis=(solar.xy-.5)*aspect;
    vec2 toSun=d*aspect-axis;
    float len=length(toSun),visible=solar.z*texture2D(meter,vec2(.5)).r;
    float ray=pow(abs(cos(atan(toSun.y,toSun.x)*6.+.13)),46.);
    float star=ray*exp(-len*19.)*.33+.14*exp(-len*8.);
    float blueGhost=length(d*aspect+axis*.64);
    float edge=length(d*aspect+axis*1.53);
    float secondary=length(d*aspect+axis*.83);
    col+=visible*(vec3(1.,.59,.25)*star+vec3(.15,.59,.62)*.031*(1.-smoothstep(.022,.033,blueGhost))+
           vec3(.92,.38,.18)*(.041*(1.-smoothstep(.01,.015,secondary))+.017*exp(-abs(edge-.105)*88.)));
  }
  float gold=solar.w;
  col*=mix(vec3(1.,1.004,1.02),vec3(1.058,.962,.9),gold);
  col=aces(max(col,vec3(0.))*mix(1.71,1.59,gold));
  float l=dot(col,vec3(.2126,.7152,.0722));
  col=mix(vec3(l),col,1.085);
  col=mix(col,col*col*(3.-2.*col),.235);
  col=col*mix(vec3(.94,.99,1.055),vec3(1.04,1.017,.935),smoothstep(.0,.56,l))
        +vec3(.0032,.004,.006)*pow(1.-min(1.,l),3.);
  col *= 1. - .30 * smoothstep( .45, 1.15, r ); col = mix( col * 12.92, 1.055 * pow( max( col, 0. ), vec3( 1. / 2.4 ) ) - .055, step( .0031308, col ) ); col += ( h( gl_FragCoord.xy + fract( uT ) * 7. ) - .5 ) / 255.; gl_FragColor = vec4( col * fade, 1. ); }`, { t: { value: null }, b: { value: null }, e: { value: .2 }, blur: { value: 0 }, bloom: { value: .11 }, uT: { value: 0 }, c: { value: new THREE.Vector2(.5, .5) }, res: { value: new THREE.Vector2(1, 1) }, sat: { value: 1.12 }, rain: { value: 0 }, fade: { value: 1 } });
    
    this.flare=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
    this.sunPos=new THREE.Vector3();
    this.measure=mat(`
      uniform sampler2D screen;
      uniform vec2 center,extent;
      void main(){
        float sum=0.;
        for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
          vec2 uv=center+vec2(float(i),float(j))*extent;
          sum+=smoothstep(28.,125.,texture2D(screen,uv).r);
        }
        gl_FragColor=vec4(sum/25.,0.,0.,1.);
      }
    `,{screen:{value:null},center:{value:new THREE.Vector2()},extent:{value:new THREE.Vector2()}});
    this.final.uniforms.meter={value:this.flare.texture};
    this.final.uniforms.solar={value:new THREE.Vector4()};
    this.chain = [];
  }
  resize(w, h) {
    w = Math.max(2, Math.round(w * this.scale)); h = Math.max(2, Math.round(h * this.scale)); this.w = w; this.h = h; const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }; for (const t of [this.rt, ...this.chain, ...(this.ups || [])]) t?.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true, samples: this.samples }); this.chain = []; this.ups = []; let a = w >> 1, b = h >> 1; for (let i = 0; i < 6 && a > 6 && b > 6; i++) { this.chain.push(new THREE.WebGLRenderTarget(a, b, o)); this.ups.push(new THREE.WebGLRenderTarget(a, b, o)); a >>= 1; b >>= 1; }
  }
  pass(m, rt) { this.quad.material = m; this.r.setRenderTarget(rt); this.r.render(this.qs, this.qc); }
  render(dt, expT, blur) {
    const r = this.r; this.exp = this.exp == null ? expT : this.exp + (expT - this.exp) * (1 - Math.exp(-dt * 1.6)); r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(this.rt); r.render(this.scene, this.cam);
    const C = this.chain, U = this.ups; if (this.bloomOn && C.length) { this.bright.uniforms.t.value = this.rt.texture; this.bright.uniforms.px.value.set(1 / this.w, 1 / this.h); this.bright.uniforms.e.value = this.exp; this.pass(this.bright, C[0]); for (let i = 1; i < C.length; i++) { this.down.uniforms.t.value = C[i - 1].texture; this.down.uniforms.px.value.set(1 / C[i - 1].width, 1 / C[i - 1].height); this.pass(this.down, C[i]); } let last = C[C.length - 1]; for (let i = C.length - 2; i >= 0; i--) { this.up.uniforms.t.value = last.texture; this.up.uniforms.b.value = C[i].texture; this.up.uniforms.px.value.set(.5 / last.width, .5 / last.height); this.pass(this.up, U[i]); last = U[i]; } this.final.uniforms.b.value = last.texture; this.final.uniforms.bloom.value = .061; } else this.final.uniforms.bloom.value = 0;
    
    const solar=this.final.uniforms.solar.value, m=this.measure.uniforms;
    const v=this.sunPos.copy(G.uSunDir.value).transformDirection(this.cam.matrixWorldInverse);
    const amber=(1-THREE.MathUtils.smoothstep(G.uSunDir.value.y,.10,.34))*(1.-G.uNight.value);
    solar.set(0.,0.,0.,amber);
    if(v.z<-.05 && G.uSunDir.value.y>0.) {
      v.applyMatrix4(this.cam.projectionMatrix);
      const edge=Math.max(Math.abs(v.x),Math.abs(v.y));
      if(edge<1.){
        m.center.value.set(v.x*.5+.5,v.y*.5+.5);
        const mat=this.cam.projectionMatrix.elements;
        m.extent.value.set(.0021*mat[0],.0021*mat[5]);
        m.screen.value=this.rt.texture;
        solar.set(m.center.value.x,m.center.value.y,1.-THREE.MathUtils.smoothstep(edge,.92,1.),amber);
        this.pass(this.measure,this.flare);
      }
    }
    const f = this.final.uniforms; f.t.value = this.rt.texture; f.e.value = this.exp; f.blur.value = blur; f.uT.value = (f.uT.value + dt) % 100; f.res.value.set(this.w, this.h); this.pass(this.final, null);
  }
}
