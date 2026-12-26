// 全局着色器补丁：大气雾、三级级联阴影、云影；所有材质共享同一组 uniform
import * as THREE from 'three';

export const G = {
  uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uSky: { value: null }, uNoise: { value: null },
  uFogD: { value: 1.2e-4 }, uFogFall: { value: 1 / 700 }, uFogGray: { value: 0 }, uFogTint: { value: new THREE.Color(1, 1, 1) },
  uWet: { value: 0 }, uSnow: { value: 0 }, uSnowLine: { value: 640 }, uNight: { value: 0 }, uCloud: { value: .35 }, uCloudOff: { value: new THREE.Vector2() },
  uHeight: { value: null }, uNormT: { value: null }, uBiome: { value: null }, uGround: { value: null }, uGroundN1: { value: null }, uGroundN2: { value: null }, uAsphalt: { value: null }, uWaves: { value: null },
  uGrassA: { value: new THREE.Color() }, uGrassB: { value: new THREE.Color() }, uFloor: { value: new THREE.Color() }, uLeafA: { value: new THREE.Color() }, uLeafB: { value: new THREE.Color() }, uLeafC: { value: new THREE.Color() }, uLeafAmt: { value: 1 },
  uWind: { value: new THREE.Vector2(1, .3) }, uCam: { value: new THREE.Vector3() }, uFootprint: {value:new THREE.Vector4(0,1,1,2)}, uFocus: { value: new THREE.Vector3() }, uTreeNear: { value: 140 }, uHeadPos: { value: new THREE.Vector4() },
};

export const SKY_UV = /* glsl */`
uniform sampler2D uSky;
vec2 skyUV( vec3 d ) { float el = asin( clamp( d.y, -1., 1. ) ) / 1.5707963; return vec2( atan( d.z, d.x ) * .15915494 + .5, .5 + .5 * sign( el ) * sqrt( abs( el ) ) ); }
vec3 skyLUT( vec3 d ) { vec2 uv = skyUV( d ); return textureLod( uSky, uv, 0. ).rgb; }
`;
const FOG_PARS = /* glsl */`
#ifdef USE_FOG
varying vec3 vFogW; uniform float uFogD, uFogFall, uFogGray; uniform vec3 uFogTint, uSunDir;
${SKY_UV}
vec3 applyFog( vec3 col, vec3 w ) {
  float dist = length( w ); vec3 dir = w / max( dist, 1e-3 );
  float t = dir.y * uFogFall * dist;
  float amt = uFogD * exp( -max( cameraPosition.y, 0. ) * uFogFall ) * dist * ( abs( t ) < 1e-3 ? 1. : ( 1. - exp( -t ) ) / t );
  vec3 ext = exp( -amt * mix( vec3( .62, .88, 1.42 ), vec3( 1. ), uFogGray ) );
  vec3 d2 = normalize( vec3( dir.x, max( dir.y, .0 ) * .6 + .035, dir.z ) );
  vec3 fc = skyLUT( d2 ) * uFogTint;
  
  float axial = pow(max(0.,dot(dir,uSunDir)),7.);
  float mist = (1.-smoothstep(.08,.38,uSunDir.y))*smoothstep(-.06,.07,uSunDir.y)*(1.-uFogGray);
  // Add a short-range layer of illuminated sea mist, concentrated near the water.
  float localHaze = (1.-exp(-dist*.0017))*exp(-max(0.,cameraPosition.y+w.y)*.004);
  float k = mist*localHaze*(.085+.24*axial);
  vec3 ambient = mix(vec3(.43,.51,.67), vec3(1.85,.88,.44), axial);
  return mix(col * ext + fc*(1.-ext), ambient, k);
}
#endif
`;
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogW = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = FOG_PARS;
THREE.ShaderChunk.fog_fragment = '#ifdef USE_FOG\n #ifdef FOG_ADD\n { float fd = length( vFogW ); gl_FragColor.rgb *= exp( -fd * uFogD ); }\n #else\n gl_FragColor.rgb = applyFog( gl_FragColor.rgb, vFogW );\n #endif\n#endif';

// 三级级联：方向光 0/1/2 只有 0 号真正照明，1、2 仅提供更大范围的阴影图
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace('vec2 cubeToUV(', /* glsl */`
#if NUM_DIR_LIGHT_SHADOWS > 2
float csmEdge( vec3 c ) { vec2 a = abs( c.xy - .5 ) * 2.; return smoothstep( .8, .98, max( a.x, a.y ) ); }
float csmShadow() {
  vec3 c0 = vDirectionalShadowCoord[ 0 ].xyz, c1 = vDirectionalShadowCoord[ 1 ].xyz, c2 = vDirectionalShadowCoord[ 2 ].xyz;
  float e0 = csmEdge( c0 ), e1 = csmEdge( c1 ), e2 = csmEdge( c2 ); float s = 1.;
  #define SH( i ) getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] )
  if ( e0 < 1. ) { s = SH( 0 ); if ( e0 > 0. ) s = mix( s, SH( 1 ), e0 ); }
  else if ( e1 < 1. ) { s = SH( 1 ); if ( e1 > 0. ) s = mix( s, SH( 2 ), e1 ); }
  else if ( e2 < 1. ) { s = mix( SH( 2 ), 1., e2 ); }
  return s;
}
#endif
vec2 cubeToUV(`);
{
  const c = THREE.ShaderChunk.lights_fragment_begin, a = c.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), b = c.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  THREE.ShaderChunk.lights_fragment_begin = c.slice(0, a) + /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  DirectionalLight directionalLight = directionalLights[ 0 ];
  getDirectionalLightInfo( directionalLight, directLight );
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 2
    if ( receiveShadow ) directLight.color *= csmShadow();
  #endif
  #ifdef USE_FOG
  { vec3 wpC = vFogW + cameraPosition; vec2 cuv = ( wpC.xz + uSunDir.xz / max( uSunDir.y, .12 ) * ( 1500. - wpC.y ) ) / 9000. + uCloudOff; float cn = texture2D( uNoise, cuv ).r * .5 + texture2D( uNoise, cuv * 2.7 + .31 ).g * .25 + .125;
    directLight.color *= 1. - .7 * smoothstep( .63 - uCloud * .26, .83 - uCloud * .26, cn ) * ( 1. - smoothstep( .75, 1., uCloud ) ); }
  #endif
  #ifdef DIRECT_WRAP
    { float wr = .5 + .5 * dot( geometryNormal, directLight.direction ); reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * RECIPROCAL_PI * wr * wr * DIRECT_WRAP; }
  #endif
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
` + c.slice(b);
}
THREE.ShaderChunk.lights_pars_begin = 'uniform sampler2D uNoise; uniform float uCloud; uniform vec2 uCloudOff;\n' + THREE.ShaderChunk.lights_pars_begin;

let hookId = 0;
// 给任意内置材质注入共享 uniform 与自定义片段
export function hook(mat, { uniforms = {}, vpars = '', fpars = '', vertex = {}, fragment = {}, key } = {}) {
  const id = key ?? `h${hookId++}`;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, uniforms);
    const rep = (src, map) => { for (const [k, v] of Object.entries(map)) { const inc = `#include <${k}>`; if (!src.includes(inc)) { if (!src.includes(k)) console.warn('shader hook 未命中', k); src = src.replace(k, v); } else src = src.replace(inc, v); } return src; };
    s.vertexShader = rep(s.vertexShader, vertex).replace('void main() {', vpars + '\nvoid main() {');
    s.fragmentShader = rep(s.fragmentShader, fragment).replace('void main() {', fpars + '\nvoid main() {');
  };
  mat.customProgramCacheKey = () => id;
  return mat;
}
const base = function (s) { Object.assign(s.uniforms, G); };
THREE.Material.prototype.onBeforeCompile = base;

export const HASH = /* glsl */`
float h11( float p ) { p = fract( p * .1031 ); p *= p + 33.33; p *= p + p; return fract( p ); }
float h21( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
`;
