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
    this.final = mat(/* glsl */`varying vec2 vUv; uniform sampler2D t, b; uniform float e, blur, bloom, uT, sat, rain, fade; uniform vec2 c, res;
vec3 aces( vec3 v ) { v *= .6; mat3 a = mat3( .59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777 ), o = mat3( 1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602 ); v = a * v; v = ( v * ( v + .0245786 ) - .000090537 ) / ( v * ( .983729 * v + .4329510 ) + .238081 ); return clamp( o * v, 0., 1. ); }
float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() { vec2 uv = vUv; vec2 d = uv - c; float r = length( d * vec2( res.x / res.y, 1. ) ); vec3 col;
  float bl = blur * smoothstep( .18, .95, r ); if ( bl > .0005 ) { col = vec3( 0. ); float j = h( gl_FragCoord.xy + fract( uT ) * 61. ); for ( int i = 0; i < 9; i++ ) { float k = ( float( i ) + j ) / 9.; col += min( texture2D( t, uv - d * bl * k ).rgb, vec3( 40. ) ); } col /= 9.; } else col = texture2D( t, uv ).rgb;
  col = col * e + texture2D( b, uv ).rgb * bloom; col = aces( col * 1.7 );
  float l = dot( col, vec3( .2126, .7152, .0722 ) ); col = mix( vec3( l ), col, sat ); col = mix( col, col * col * ( 3. - 2. * col ), .16 ); col = mix( col, col * vec3( .97, 1.0, 1.045 ), ( 1. - l ) * .6 ); col = mix( col, col * vec3( 1.035, 1.01, .955 ), l * .6 );
  col *= 1. - .30 * smoothstep( .45, 1.15, r ); col = mix( col * 12.92, 1.055 * pow( max( col, 0. ), vec3( 1. / 2.4 ) ) - .055, step( .0031308, col ) ); col += ( h( gl_FragCoord.xy + fract( uT ) * 7. ) - .5 ) / 255.; gl_FragColor = vec4( col * fade, 1. ); }`, { t: { value: null }, b: { value: null }, e: { value: .2 }, blur: { value: 0 }, bloom: { value: .11 }, uT: { value: 0 }, c: { value: new THREE.Vector2(.5, .5) }, res: { value: new THREE.Vector2(1, 1) }, sat: { value: 1.12 }, rain: { value: 0 }, fade: { value: 1 } });
    this.chain = [];
  }
  resize(w, h) {
    w = Math.max(2, Math.round(w * this.scale)); h = Math.max(2, Math.round(h * this.scale)); this.w = w; this.h = h; const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }; for (const t of [this.rt, ...this.chain, ...(this.ups || [])]) t?.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true, samples: this.samples }); this.chain = []; this.ups = []; let a = w >> 1, b = h >> 1; for (let i = 0; i < 6 && a > 6 && b > 6; i++) { this.chain.push(new THREE.WebGLRenderTarget(a, b, o)); this.ups.push(new THREE.WebGLRenderTarget(a, b, o)); a >>= 1; b >>= 1; }
  }
  pass(m, rt) { this.quad.material = m; this.r.setRenderTarget(rt); this.r.render(this.qs, this.qc); }
  render(dt, expT, blur) {
    const r = this.r; this.exp = this.exp == null ? expT : this.exp + (expT - this.exp) * (1 - Math.exp(-dt * 1.6)); r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(this.rt); r.render(this.scene, this.cam);
    const C = this.chain, U = this.ups; if (this.bloomOn && C.length) { this.bright.uniforms.t.value = this.rt.texture; this.bright.uniforms.px.value.set(1 / this.w, 1 / this.h); this.bright.uniforms.e.value = this.exp; this.pass(this.bright, C[0]); for (let i = 1; i < C.length; i++) { this.down.uniforms.t.value = C[i - 1].texture; this.down.uniforms.px.value.set(1 / C[i - 1].width, 1 / C[i - 1].height); this.pass(this.down, C[i]); } let last = C[C.length - 1]; for (let i = C.length - 2; i >= 0; i--) { this.up.uniforms.t.value = last.texture; this.up.uniforms.b.value = C[i].texture; this.up.uniforms.px.value.set(.5 / last.width, .5 / last.height); this.pass(this.up, U[i]); last = U[i]; } this.final.uniforms.b.value = last.texture; this.final.uniforms.bloom.value = .085; } else this.final.uniforms.bloom.value = 0;
    const f = this.final.uniforms; f.t.value = this.rt.texture; f.e.value = this.exp; f.blur.value = blur; f.uT.value = (f.uT.value + dt) % 100; f.res.value.set(this.w, this.h); this.pass(this.final, null);
  }
}
