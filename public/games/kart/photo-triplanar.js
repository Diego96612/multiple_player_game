// 共用的三向投影照片材質：世界座標＋世界法線決定怎麼貼，模型完全不用處理 UV（跟 valley-scape.js
// 的岩壁材質同一招，這裡抽出來給森林S彎的樹幹、苔石共用，兩邊都不用重複寫一次）。
// 沒有照片材質（手機、Node、載入失敗）或非 PBR 畫質時回傳 null，呼叫端自己退回程式算的材質。

/** 把世界座標與世界法線傳到 fragment shader（有實例矩陣時一併乘上去） */
const WORLD_VERTEX = `
  #ifdef USE_INSTANCING
    vec4 vsWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
    vWorldNor = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * objectNormal );
  #else
    vec4 vsWorld = modelMatrix * vec4( transformed, 1.0 );
    vWorldNor = normalize( mat3( modelMatrix ) * objectNormal );
  #endif
  vWorldPos = vsWorld.xyz;`;

const TRIPLANAR_FRAGMENT = `
  uniform sampler2D uWallCol, uWallNrh, uFlatCol, uFlatNrh;
  uniform float uWallSize, uFlatSize, uBump;
  uniform vec3 uTint;
  varying vec3 vWorldPos;
  varying vec3 vWorldNor;
  vec3 triBump( vec3 n, float h, vec3 p ) {
    vec3 sx = dFdx( p );
    vec3 sy = dFdy( p );
    vec3 r1 = cross( sy, n );
    vec3 r2 = cross( n, sx );
    float det = dot( sx, r1 );
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    return normalize( abs( det ) * n - grad );
  }
`;
const TRIPLANAR_BLEND = `
  vec3 triN = normalize( vWorldNor );
  vec3 triW = pow( abs( triN ), vec3( 4.0 ) );
  triW /= triW.x + triW.y + triW.z;
  vec2 uzy = vWorldPos.zy / uWallSize;
  vec2 uxy = vWorldPos.xy / uWallSize;
  vec2 uxz = vWorldPos.xz / uFlatSize;
  vec3 triCol = ( texture2D( uWallCol, uzy ).rgb + texture2D( uWallCol, uxy ).rgb ) * 0.5 * ( triW.x + triW.z ) + texture2D( uFlatCol, uxz ).rgb * triW.y;
  float triH = ( texture2D( uWallNrh, uzy ).b + texture2D( uWallNrh, uxy ).b ) * 0.5 * ( triW.x + triW.z ) + texture2D( uFlatNrh, uxz ).b * triW.y;
  diffuseColor.rgb *= triCol * uTint * 1.3;
  vec3 triNor = triBump( triN, triH * uBump, vWorldPos );
`;

/**
 * 兩張照片材質依法線方向三向投影混合：往上（Y 法線）的面貼 flat，其餘的面貼 wall；
 * 只給一組材質時 wall、flat 填同一個 slot，整顆物件不分面都貼同一張（適合樹幹這種各方向差不多的物件）。
 * @param {{THREE:any,q:any}} ctx
 * @param {ReturnType<import('./photo-materials.js').photoKit>} kit
 * @param {{wall:string, flat:string, wallSize?:number, flatSize?:number, tint?:number[], bump?:number}} o
 */
export function photoDual(ctx, kit, { wall, flat, wallSize = 60, flatSize = 60, tint = [1, 1, 1], bump = 2.4 }) {
  const { THREE, q } = ctx;
  if (!kit || !q.pbr) return null;
  const w = kit.maps(wall);
  const f = wall === flat ? w : kit.maps(flat);
  const rough = Math.min(1, Math.max(0.4, (kit.info(wall).rough + kit.info(flat).rough) / 2));
  const uniforms = {
    uWallCol: { value: w.col }, uWallNrh: { value: w.nrh },
    uFlatCol: { value: f.col }, uFlatNrh: { value: f.nrh },
    uWallSize: { value: wallSize }, uFlatSize: { value: flatSize },
    uTint: { value: new THREE.Vector3(...tint) }, uBump: { value: bump },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0, envMapIntensity: 0.4 });
  mat.userData.triplanar = uniforms; // 場景釋放時會一起釋放這些貼圖
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vWorldPos;\nvarying vec3 vWorldNor;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${TRIPLANAR_FRAGMENT}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${TRIPLANAR_BLEND}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize( ( viewMatrix * vec4( triNor, 0.0 ) ).xyz );');
  };
  mat.customProgramCacheKey = () => `photo-dual-${wall}-${flat}-${wallSize}-${flatSize}`;
  return mat;
}
