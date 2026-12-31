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

/** 風化要用物件自己的座標（房子蓋在山坡上，世界高度和離地高度不一樣），一起傳下去 */
const LOCAL_VERTEX = `
  vLocalPos = transformed;
  vLocalNor = objectNormal;`;

/** weather.attr：好幾棟合併成一個網格時（lantern-street.js），每棟自己的座標放在 weatherPos 屬性（xyz 離地的本地座標、w 離牆頂多遠） */
const ATTR_VERTEX = `
  vLocalPos = weatherPos.xyz;
  vLocalNor = objectNormal;
  vEaveGap = weatherPos.w;`;

/** 牆頂瓦簷下面的一圈陰影（weather.eave 是深淺） */
const EAVE_BLEND = `
  diffuseColor.rgb *= 1.0 - uEave * ( 1.0 - smoothstep( 0.0, 7.0, vEaveGap ) ) * ( 1.0 - smoothstep( 0.45, 0.8, abs( normalize( vLocalNor ).y ) ) );
`;

/** 風化：往下流的雨痕、牆腳髒污、色調不均，全部用程式雜訊算，不多用任何貼圖 */
const WEATHER_FRAGMENT = `
  uniform vec4 uWeather;   // x 雨痕、y 牆腳髒污、z 色調不均、w 牆腳髒污的高度
  uniform float uWeatherTop;
  varying vec3 vLocalPos;
  varying vec3 vLocalNor;
  float wHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float wNoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( wHash( i ), wHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wHash( i + vec2( 0.0, 1.0 ) ), wHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
`;
const WEATHER_BLEND = `
  {
    vec3 ln = normalize( vLocalNor );
    float along = abs( ln.x ) > abs( ln.z ) ? vLocalPos.z : vLocalPos.x;
    float side = 1.0 - smoothstep( 0.45, 0.8, abs( ln.y ) );
    float fromTop = clamp( ( uWeatherTop - vLocalPos.y ) / max( uWeatherTop, 1.0 ), 0.0, 1.0 );
    float streak = wNoise( vec2( along * 1.6, vLocalPos.y * 0.025 ) ) * wNoise( vec2( along * 0.31, 7.3 ) );
    streak = smoothstep( 0.25, 0.75, streak ) * ( 1.0 - 0.75 * fromTop ) * side;
    float dirt = ( 1.0 - smoothstep( 0.0, uWeather.w, vLocalPos.y ) ) * side * ( 0.65 + 0.35 * wNoise( vec2( along * 0.6, vLocalPos.y * 0.5 ) ) );
    float blot = wNoise( vec2( along * 0.045 + 3.0, vLocalPos.y * 0.05 ) ) + wNoise( vec2( along * 0.13, vLocalPos.y * 0.11 + 5.0 ) ) * 0.5 - 0.75;
    diffuseColor.rgb *= ( 1.0 - uWeather.x * streak ) * ( 1.0 - uWeather.y * dirt ) * ( 1.0 + uWeather.z * blot );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.95, 0.91, 0.84 ), clamp( dirt * uWeather.y * 2.0 + streak * uWeather.x, 0.0, 1.0 ) );
  }
`;

const TRIPLANAR_FRAGMENT = `
  uniform sampler2D uWallCol, uWallNrh, uFlatCol, uFlatNrh;
  uniform float uWallSize, uFlatSize, uBump, uRelief;
  uniform vec3 uTint;
  varying vec3 vWorldPos;
  varying vec3 vWorldNor;
  // 真凹凸：照高度圖把取樣位置沿著視線往表面裡推，斜看時高的地方會擋住低的地方，
  // 不是只靠法線騙眼睛。做法和 valley-scape.js 的 reliefUv 一樣
  // 取樣一律用推之前的座標算梯度（dx、dy）：推過之後相鄰像素會跳開，自動選的縮圖層級會亂跳成一粒粒的點
  vec2 reliefUv( sampler2D nrh, vec2 uv, vec2 dir, vec2 dx, vec2 dy ) {
    const int STEPS = 6;
    float layer = 1.0 / float( STEPS );
    vec2 stepUv = dir * layer;
    float cur = 1.0;
    vec2 p = uv;
    float h = textureGrad( nrh, p, dx, dy ).b;
    for ( int i = 0; i < STEPS; i++ ) {
      if ( h >= cur ) break;
      p -= stepUv;
      cur -= layer;
      h = textureGrad( nrh, p, dx, dy ).b;
    }
    vec2 prev = p + stepUv;
    float after = h - cur;
    float before = textureGrad( nrh, prev, dx, dy ).b - cur - layer;
    return mix( p, prev, clamp( after / max( after - before, 1e-4 ), 0.0, 1.0 ) );
  }
  vec3 triBump( vec3 n, float h, vec3 p ) {
    vec3 sx = dFdx( p );
    vec3 sy = dFdy( p );
    vec3 r1 = cross( sy, n );
    vec3 r2 = cross( n, sx );
    float det = dot( sx, r1 );
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    // 坡度設上限：窄邊、斜看的地方 det 很小，高度差一跳法線就會翻過去，反射出天空變成白點
    float steep = length( grad );
    grad *= min( 1.0, abs( det ) * 0.6 / max( steep, 1e-9 ) );
    // 側面看過去的窄面 det 會是 0 或溢位，normalize 零向量、Inf 都是 NaN，就退回原本的法線
    vec3 b = abs( det ) * n - grad;
    float l = dot( b, b );
    return l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n;
  }
`;
const TRIPLANAR_BLEND = `
  vec3 triN = normalize( vWorldNor );
  vec3 triW = pow( abs( triN ), vec3( 4.0 ) );
  triW /= triW.x + triW.y + triW.z;
  vec2 uzy = vWorldPos.zy / uWallSize;
  vec2 uxy = vWorldPos.xy / uWallSize;
  vec2 uxz = vWorldPos.xz / uFlatSize;
  vec2 zyX = dFdx( uzy ), zyY = dFdy( uzy ), xyX = dFdx( uxy ), xyY = dFdy( uxy ), xzX = dFdx( uxz ), xzY = dFdy( uxz );
  #ifdef PHOTO_RELIEF
    // 近處才算：遠看看不出來，而且每個像素要多跑六次取樣
    vec3 triView = normalize( cameraPosition - vWorldPos );
    float triDepth = uRelief / ( 1.0 + length( vWorldPos - cameraPosition ) * 0.012 );
    uzy = reliefUv( uWallNrh, uzy, triView.zy / clamp( abs( triView.x ), 0.4, 1.0 ) * triDepth, zyX, zyY );
    uxy = reliefUv( uWallNrh, uxy, triView.xy / clamp( abs( triView.z ), 0.4, 1.0 ) * triDepth, xyX, xyY );
    uxz = reliefUv( uFlatNrh, uxz, triView.xz / clamp( abs( triView.y ), 0.4, 1.0 ) * triDepth, xzX, xzY );
  #endif
  vec3 triCol = ( textureGrad( uWallCol, uzy, zyX, zyY ).rgb + textureGrad( uWallCol, uxy, xyX, xyY ).rgb ) * 0.5 * ( triW.x + triW.z ) + textureGrad( uFlatCol, uxz, xzX, xzY ).rgb * triW.y;
  float triH = ( textureGrad( uWallNrh, uzy, zyX, zyY ).b + textureGrad( uWallNrh, uxy, xyX, xyY ).b ) * 0.5 * ( triW.x + triW.z ) + textureGrad( uFlatNrh, uxz, xzX, xzY ).b * triW.y;
  diffuseColor.rgb *= triCol * uTint * 1.3;
  vec3 triNor = triBump( triN, triH * uBump, vWorldPos );
  // 轉過頭、背對鏡頭的法線拉回來，不然邊緣會亮成一條白線
  vec3 triEye = normalize( cameraPosition - vWorldPos );
  triNor = normalize( triNor + triEye * max( 0.0, 0.12 - dot( triNor, triEye ) ) );
  // 凹縫裡和縫的陡邊照不到天空，不反光（坡度最大 0.6，夾角餘弦約 0.86）；
  // 其餘的反光也壓到三成：木頭、磚、抹灰本來就不亮，粗木紋逐點明暗差太多會變成一粒粒黑白點
  float triCavity = 0.3 * smoothstep( 0.1, 0.55, triH ) * smoothstep( 0.8, 1.0, dot( triNor, triN ) );
`;

/**
 * 兩張照片材質依法線方向三向投影混合：往上（Y 法線）的面貼 flat，其餘的面貼 wall；
 * 只給一組材質時 wall、flat 填同一個 slot，整顆物件不分面都貼同一張（適合樹幹這種各方向差不多的物件）。
 * @param {{THREE:any,q:any}} ctx
 * @param {ReturnType<import('./photo-materials.js').photoKit>} kit
 * weather（選用，房子用）：用物件自己的座標算風化，不是世界座標，房子蓋在山坡上也對得上：
 *   streak 雨痕深淺、dirt 牆腳髒污深淺、blotch 色調不均、dirtHeight 髒污往上多高、top 牆頂大約多高（雨痕從這裡往下淡）；
 *   attr 為真時本地座標改讀 weatherPos 屬性（合併網格用），eave 是牆頂瓦簷下陰影的深淺（要配 attr）
 * @param {{wall:string, flat:string, wallSize?:number, flatSize?:number, tint?:number[], bump?:number, relief?:number,
 *   weather?:{streak?:number, dirt?:number, blotch?:number, dirtHeight?:number, top?:number, attr?:boolean, eave?:number}}} o
 */
export function photoDual(ctx, kit, { wall, flat, wallSize = 60, flatSize = 60, tint = [1, 1, 1], bump = 2.4, relief = 0.04, weather = null }) {
  const { THREE, q } = ctx;
  if (!kit || !q.pbr) return null;
  const w = kit.maps(wall);
  const f = wall === flat ? w : kit.maps(flat);
  const rough = Math.min(1, Math.max(0.4, (kit.info(wall).rough + kit.info(flat).rough) / 2));
  const uniforms = {
    uWallCol: { value: w.col }, uWallNrh: { value: w.nrh },
    uFlatCol: { value: f.col }, uFlatNrh: { value: f.nrh },
    uWallSize: { value: wallSize }, uFlatSize: { value: flatSize },
    uTint: { value: new THREE.Vector3(...tint) }, uBump: { value: bump }, uRelief: { value: relief },
  };
  if (weather) {
    const { streak = 0.18, dirt = 0.28, blotch = 0.1, dirtHeight = 8, top = 54 } = weather;
    uniforms.uWeather = { value: new THREE.Vector4(streak, dirt, blotch, dirtHeight) };
    uniforms.uWeatherTop = { value: top };
    if (weather.attr) uniforms.uEave = { value: weather.eave ?? 0 };
  }
  const attr = !!weather?.attr;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0, envMapIntensity: 0.4 });
  mat.userData.triplanar = uniforms; // 場景釋放時會一起釋放這些貼圖
  // 真凹凸只開在高畫質（looks.js 的 relief）
  const relieved = !!q.relief && relief > 0;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const local = (weather ? 'varying vec3 vLocalPos;\nvarying vec3 vLocalNor;\n' : '') + (attr ? 'varying float vEaveGap;\n' : '');
    shader.vertexShader = `varying vec3 vWorldPos;\nvarying vec3 vWorldNor;\n${local}${attr ? 'attribute vec4 weatherPos;\n' : ''}${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WORLD_VERTEX}${attr ? ATTR_VERTEX : weather ? LOCAL_VERTEX : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${relieved ? '#define PHOTO_RELIEF\n' : ''}${TRIPLANAR_FRAGMENT}${weather ? WEATHER_FRAGMENT : ''}${attr ? 'uniform float uEave;\nvarying float vEaveGap;\n' : ''}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${TRIPLANAR_BLEND}${weather ? WEATHER_BLEND : ''}${attr ? EAVE_BLEND : ''}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize( ( viewMatrix * vec4( triNor, 0.0 ) ).xyz );')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n  reflectedLight.indirectSpecular *= triCavity;\n  reflectedLight.directSpecular *= triCavity;');
  };
  mat.customProgramCacheKey = () => `photo-dual-${wall}-${flat}-${wallSize}-${flatSize}-${relieved ? 'r' : 'n'}${weather ? '-w' : ''}${attr ? 'a' : ''}`;
  return mat;
}

/**
 * 手機不貼照片（photoDual 回傳 null），但房子的頂點色是配合照片調的淺色，直接畫會整棟發白；
 * 這裡算出「照片平均色 × tint」當材質底色，乘上頂點色後和貼了照片的顏色差不多。
 * @returns {any} THREE.Color；沒有照片清單（Node、載入失敗）時回傳 null
 */
export function photoTone(THREE, kit, slot, tint = [1, 1, 1]) {
  const avg = kit?.info(slot)?.avg;
  if (!avg) return null;
  const c = new THREE.Color().setRGB(...avg.map((v) => v / 255), THREE.SRGBColorSpace);
  return c.setRGB(...[c.r, c.g, c.b].map((v, i) => Math.min(1, v * tint[i])));
}
