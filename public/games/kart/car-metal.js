// 鑄造車身的金屬材質：依頂點的材質編號決定烤漆、髮絲紋鋼、鑄鐵、拋光鋼、碳纖維…，細節用三平面程式雜訊
// 精細版是物理材質＋清漆，另外疊一張程式算的「攝影棚」反射（地平線、亮暗條），金屬才有對比；手機是 Lambert 加假反光
import { FORGE_MATERIALS, MAT } from './forged.js';

const COUNT = FORGE_MATERIALS.length;

/** 共用的 GLSL：材質表、雜訊、攝影棚反射 */
const COMMON = `
uniform vec3 uMatColor[${COUNT}];
uniform vec4 uMatProp[${COUNT}];
varying vec4 vSurf;
varying vec3 vObj;
varying vec3 vObjN;
float fHash( vec3 p ) { return fract( sin( dot( p, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }
float fNoise( vec3 p ) {
  vec3 i = floor( p ); vec3 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( fHash( i ), fHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( fHash( i + vec3( 0, 1, 0 ) ), fHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( fHash( i + vec3( 0, 0, 1 ) ), fHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( fHash( i + vec3( 0, 1, 1 ) ), fHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// 攝影棚反射：亮天空、地平線一條亮線、兩條柔光燈箱、暗地面（r 是世界座標的反射方向）
vec3 fStudio( vec3 r ) {
  float y = r.y;
  float sky = smoothstep( -0.03, 0.03, y );
  vec3 c = mix( vec3( 0.05, 0.05, 0.055 ), vec3( 0.55, 0.62, 0.72 ) * ( 1.0 - y * 0.5 ), sky );
  c += vec3( 1.6 ) * exp( -pow( ( y - 0.03 ) / 0.035, 2.0 ) );
  c += vec3( 2.4 ) * exp( -pow( ( y - 0.42 ) / 0.07, 2.0 ) ) * smoothstep( 0.2, 0.6, abs( r.x ) );
  c += vec3( 1.8 ) * exp( -pow( ( y - 0.85 ) / 0.08, 2.0 ) );
  return c;
}
`;

const VERTEX_HEAD = `#include <common>
attribute vec4 surf;
varying vec4 vSurf;
varying vec3 vObj;
varying vec3 vObjN;`;
const VERTEX_BODY = `#include <begin_vertex>
vSurf = surf;
vObj = position;
vObjN = normal;`;

/** 每個片段的材質：id、顏色（烤漆用 diffuse）、AO、磨損露出底下的鋼 */
const PICK = `
int fId = int( vSurf.x * 255.0 + 0.5 );
vec4 fProp = uMatProp[ 0 ];
vec3 fPaint = diffuseColor.rgb;
vec3 fCol = fPaint;
for ( int i = 1; i < ${COUNT}; i ++ ) if ( i == fId ) { fProp = uMatProp[ i ]; fCol = uMatColor[ i ]; }
vec3 fN = abs( normalize( vObjN ) );
float fGrain = fNoise( vObj * 7.0 );
float fWear = 0.0;
// 磨亮只在近看時出現：離車三公尺（約 37 單位）以外幾乎看不到
float fNear = 1.0 - 0.85 * smoothstep( 22.0, 48.0, length( vViewPosition ) );
if ( fId == ${MAT.paint} ) {
  // 只有最銳利的凸稜、進氣口和側裙下緣（建模時寫進 vSurf.z）有細細一道磨亮，不是白粉
  fWear = smoothstep( 0.55, 1.0, vSurf.z ) * ( 0.55 + 0.45 * fNoise( vObj * 3.1 ) ) * fNear;
  fCol = mix( fCol, vec3( 0.66, 0.67, 0.69 ), fWear * 0.32 );
  // 金屬漆的細顆粒：極淡的亮暗
  fCol *= 0.985 + 0.03 * fHash( floor( vObj * 55.0 ) );
} else if ( fId == ${MAT.wrinkle} ) {
  // 縐紋烤漆：顏色跟著引擎代表色，細碎的明暗起伏；只有銳利的稜線磨出一點點鋁色
  fCol = fPaint * ( 0.82 + 0.22 * fNoise( vObj * 16.0 ) );
  fWear = smoothstep( 0.7, 1.0, vSurf.z ) * fNear * 0.5;
  fCol = mix( fCol, vec3( 0.6, 0.61, 0.62 ), fWear * 0.45 );
} else if ( fId == ${MAT.cast} ) {
  fCol *= 0.75 + 0.5 * fGrain;
} else if ( fId == ${MAT.brushed} ) {
  // 沿車身方向（x）的細刷紋
  fCol *= 0.85 + 0.25 * fNoise( vec3( vObj.x * 0.6, vObj.y * 60.0, vObj.z * 60.0 ) );
} else if ( fId == ${MAT.carbon} ) {
  vec3 q = floor( vObj * 3.0 );
  fCol *= 0.8 + 0.4 * mod( q.x + q.y + q.z, 2.0 );
}
float fAo = mix( 0.25, 1.0, vSurf.y );
diffuseColor.rgb = fCol * fAo;
`;

/**
 * 精細版：每台車一個（玩家顏色），斷線時整台變半透明
 * @param {any} THREE
 * @param {THREE.Color|string|number} color 玩家顏色
 */
export function metalMaterial(THREE, color) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.95, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3 });
  const uniforms = {
    uMatColor: { value: FORGE_MATERIALS.map(([c]) => new THREE.Color(c)) },
    uMatProp: { value: FORGE_MATERIALS.map(([, r, mt, e]) => new THREE.Vector4(r, mt, e, 0)) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_HEAD).replace('#include <begin_vertex>', VERTEX_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PICK}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = fProp.x;
  if ( fId == ${MAT.brushed} ) roughnessFactor *= 0.7 + 0.6 * fNoise( vec3( vObj.x * 0.8, vObj.y * 40.0, vObj.z * 40.0 ) );
  if ( fId == ${MAT.cast} ) roughnessFactor = 0.5 + 0.25 * fGrain;
  if ( fId == ${MAT.paint} ) roughnessFactor = mix( roughnessFactor, 0.16, fWear );
  if ( fId == ${MAT.wrinkle} ) roughnessFactor = mix( 0.5 + 0.2 * fNoise( vObj * 23.0 ), 0.3, fWear );`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = fProp.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  // 烤漆：金屬片閃光；髮絲紋：法線沿刷紋方向抖一點
  if ( fId == ${MAT.paint} ) {
    float h = fHash( floor( vObj * 55.0 ) );
    normal = normalize( normal + ( vec3( fract( h * 13.1 ), fract( h * 71.7 ), fract( h * 37.3 ) ) - 0.5 ) * 0.014 );
  } else if ( fId == ${MAT.wrinkle} ) {
    vec3 q = vObj * 21.0;
    normal = normalize( normal + ( vec3( fNoise( q ), fNoise( q + 7.3 ), fNoise( q + 3.1 ) ) - 0.5 ) * 0.35 );
  } else if ( fId == ${MAT.brushed} ) {
    normal = normalize( normal + vec3( 0.0, fNoise( vec3( vObj.x * 0.5, vObj.y * 80.0, vObj.z * 80.0 ) ) - 0.5, 0.0 ) * 0.08 );
  }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += fCol * fProp.z;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  material.clearcoat = fId == ${MAT.paint} ? 1.0 - fWear * 0.6 : 0.0;`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
  {
    // 攝影棚反射疊在場景環境圖上，亮度跟著場景的環境光走（夜晚自然變暗）
    vec3 fR = inverseTransformDirection( reflect( -geometryViewDir, normal ), viewMatrix );
    float fLevel = 0.08 + 0.5 * dot( irradiance, vec3( 0.3, 0.59, 0.11 ) );
    radiance += fStudio( fR ) * fLevel * 0.55 * fAo;
    #ifdef USE_CLEARCOAT
      clearcoatRadiance += fStudio( inverseTransformDirection( reflect( -geometryViewDir, geometryClearcoatNormal ), viewMatrix ) ) * fLevel * 0.35 * fAo;
    #endif
  }`);
  };
  m.customProgramCacheKey = () => 'kart-forged-metal';
  return m;
}

/**
 * 手機：Lambert＋依視角的假反光（地平線亮線、天空），金屬材質才有
 * @param {any} THREE
 * @param {THREE.Color|string|number} color
 */
export function metalLowMaterial(THREE, color) {
  const m = new THREE.MeshLambertMaterial({ color });
  const uniforms = {
    uMatColor: { value: FORGE_MATERIALS.map(([c]) => new THREE.Color(c)) },
    uMatProp: { value: FORGE_MATERIALS.map(([, r, mt, e]) => new THREE.Vector4(r, mt, e, 0)) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_HEAD).replace('#include <begin_vertex>', VERTEX_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PICK}\nvec3 fBase = diffuseColor.rgb;\ndiffuseColor.rgb *= 1.0 - fProp.y * 0.55;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += fCol * fProp.z;')
      .replace('#include <opaque_fragment>', `{
    vec3 fV = normalize( vViewPosition );
    vec3 fNv = normal;
    vec3 fR = inverseTransformDirection( reflect( fV, fNv ), viewMatrix );
    float fFres = 0.35 + 0.65 * pow( 1.0 - abs( dot( fNv, -fV ) ), 3.0 );
    float fLevel = 0.15 + dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3( 0.3, 0.59, 0.11 ) ) / max( 0.05, dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
    outgoingLight += fStudio( fR ) * mix( vec3( 1.0 ), fBase, 0.6 ) * fProp.y * ( 1.0 - fProp.x * 0.6 ) * fFres * fLevel * 0.3 * fAo;
  }
  #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'kart-forged-low';
  return m;
}
