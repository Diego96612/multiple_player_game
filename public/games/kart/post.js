// 後製管線（電視 high／mid 用；手機 low 直接畫到畫布，不走這裡）
// HDR 半浮點畫面＋MSAA＋深度 → SSR（只有 high）→ 清掉壞像素（NaN、Inf）＋雲影 → God rays → 小範圍泛光 → 速度感（徑向模糊、色散、暗角）→ ACES 輸出
// 分割畫面：每一格各自走一次整條管線，最後畫到畫布上的那一格
import { chain } from './materials.js';
import { moodAt } from './daylight.js';
import { CLOUD_GLSL, useVolumeClouds } from './sky.js';

/**
 * 標記會反射畫面的表面（SSR，只有 high 的後製會用到；其他情況沒有影響）
 * 規則：畫面的 alpha 記錄「1 - 反射強度」。一般不透明材質 alpha = 1，就是不反射；
 * 半透明物件（煙、影子）用一般混合疊上去時，會照它的不透明度把下面的反射蓋掉
 * 用法：markReflective(material, 0.45)；適合朝上的光滑面（水、濕路面）
 * @param {any} material 不透明的 Three.js 材質
 * @param {number} strength 反射強度 0～1
 */
export function markReflective(material, strength) {
  const a = (1 - Math.max(0, Math.min(1, strength))).toFixed(3);
  return chain(material, `reflect${a}`, (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n  gl_FragColor.a = ${a};`);
  });
}

/**
 * fadeNear（parts.js）的最低不透明度 0.12 是照「混合發生在 sRGB 畫面上」調的；
 * HDR 畫面在線性空間混合，同樣的 0.12 在暗背景前看起來濃很多（夜景特別明顯），換成看起來差不多淡的值
 */
function linearFade(scene) {
  const seen = new Set();
  scene.traverse((o) => {
    for (const m of [o.material].flat()) {
      if (!m || seen.has(m) || !String(m.customProgramCacheKey?.()).includes('fade-near')) continue;
      seen.add(m);
      chain(m, 'fade-linear', (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('mix( 0.12, 1.0,', 'mix( 0.035, 1.0,');
      });
      m.needsUpdate = true;
    }
  });
}

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }`;

// 每個像素不同的固定雜訊（交錯梯度雜訊），用來錯開取樣、消除色階
const IGN = 'float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }';

// 壞像素（NaN、Inf）判斷。不可以只靠 x != x 或 min／clamp：Windows 的 Chrome 走 ANGLE 轉成 HLSL，
// 編譯器預設假設沒有 NaN，會把 x != x 最佳化成 false，min( NaN, 60.0 ) 也會直接回傳 60，
// 一個 NaN 就這樣變成亮度 60，再被泛光糊成一大塊白。所以直接看位元：指數 8 位全是 1 就是 NaN 或 Inf，
// 這是整數運算，不會被當成浮點數最佳化掉；isnan／isinf 一起留著當雙保險。
// 有些驅動寫進半浮點時會把 Inf 存成最大值 65504，所以大到不可能是光源的值（16384 以上）也算壞的
const SANE = `
  bool badPixel( vec4 c ) {
    uvec4 e = floatBitsToUint( c ) & 0x7f800000u;
    return any( equal( e, uvec4( 0x7f800000u ) ) ) || any( isnan( c ) ) || any( isinf( c ) ) || any( greaterThan( abs( c ), vec4( 16384.0 ) ) );
  }`;

// 從深度還原位置、法線（SSR 和雲影共用）
const DEPTH = `
  uniform sampler2D tDepth;
  uniform mat4 uProj, uProjInv, uCamWorld, uView;
  uniform vec2 uTexel;
  vec3 viewAt( vec2 uv, float d ) {
    vec4 p = uProjInv * vec4( vec3( uv, d ) * 2.0 - 1.0, 1.0 );
    return p.xyz / p.w;
  }
  vec3 viewAt( vec2 uv ) { return viewAt( uv, texture2D( tDepth, uv ).x ); }
  vec2 toUv( vec3 p ) {
    vec4 c = uProj * vec4( p, 1.0 );
    return c.xy / c.w * 0.5 + 0.5;
  }
  // 從深度算法線：左右、上下各挑深度差比較小的一邊，物體邊緣才不會算錯
  vec3 normalAt( vec2 uv, vec3 p ) {
    vec3 l = viewAt( uv - vec2( uTexel.x, 0.0 ) );
    vec3 r = viewAt( uv + vec2( uTexel.x, 0.0 ) );
    vec3 b = viewAt( uv - vec2( 0.0, uTexel.y ) );
    vec3 t = viewAt( uv + vec2( 0.0, uTexel.y ) );
    vec3 dx = abs( p.z - l.z ) < abs( r.z - p.z ) ? p - l : r - p;
    vec3 dy = abs( p.z - b.z ) < abs( t.z - p.z ) ? p - b : t - p;
    return normalize( cross( dx, dy ) );
  }`;

// SSR（半解析度）：輸出「反射色 × 混合量」和混合量，之後垂直模糊成濕路面那種直條倒影
const SSR = `
  uniform sampler2D tColor;
  uniform float uTime, uSteps;
  uniform vec3 uZenith, uHorizon;
  varying vec2 vUv;
  ${DEPTH}
  ${IGN}
  ${SANE}
  // 在畫面上沿反射方向走，找到被擋住的地方；回傳 rgb 顏色、a 可信度（0 = 沒找到）
  vec4 trace( vec3 p, vec3 r ) {
    float len = max( 1.5, - p.z * 0.012 );
    vec3 q = p + r * len * ( 0.5 + ign( gl_FragCoord.xy ) );
    for ( int i = 0; i < 64; i++ ) {
      if ( float( i ) >= uSteps ) break;
      vec3 prev = q;
      q += r * len;
      len *= 1.09;
      vec2 uv = toUv( q );
      if ( uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || q.z > - 3.0 ) break;
      float gap = viewAt( uv ).z - q.z;
      // 只接受薄薄一層的交點：從物體後面穿過去不算，反射才不會拉出一條條假影子
      if ( gap > 0.0 && gap < clamp( len * 1.5, 2.0, 14.0 ) ) {
        // 二分法把交點找準一點
        vec3 a = prev;
        vec3 b = q;
        for ( int j = 0; j < 5; j++ ) {
          vec3 m = ( a + b ) * 0.5;
          if ( viewAt( toUv( m ) ).z - m.z > 0.0 ) b = m;
          else a = m;
        }
        uv = toUv( b );
        float edge = smoothstep( 0.0, 0.1, min( min( uv.x, 1.0 - uv.x ), min( uv.y, 1.0 - uv.y ) ) );
        vec3 col = texture2D( tColor, uv ).rgb;
        // 取到無效的像素（NaN、負值，例如某個材質算壞的點）就當作沒找到，
        // 不然垂直模糊會把它拉成一整排黑色直條
        if ( badPixel( vec4( col, 1.0 ) ) ) return vec4( 0.0 );
        if ( !( col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0 && col.r < 65000.0 && col.g < 65000.0 && col.b < 65000.0 ) ) return vec4( 0.0 );
        return vec4( col, edge * ( 1.0 - float( i ) / uSteps * 0.5 ) );
      }
    }
    return vec4( 0.0 );
  }
  void main() {
    vec4 c = texture2D( tColor, vUv );
    float d = texture2D( tDepth, vUv ).x;
    gl_FragColor = vec4( 0.0 );
    if ( badPixel( c ) ) return;
    float refl = clamp( 1.0 - c.a, 0.0, 1.0 );
    if ( d >= 1.0 || refl <= 0.02 ) return;
    vec3 p = viewAt( vUv, d );
    vec3 world = ( uCamWorld * vec4( p, 1.0 ) ).xyz;
    vec3 nw = ( uCamWorld * vec4( normalAt( vUv, p ), 0.0 ) ).xyz;
    // 細小的波紋，反射才不會像鏡子一樣死板
    nw.xz += vec2( sin( world.x * 0.09 + uTime * 1.7 ) + sin( world.z * 0.13 - uTime * 1.3 ), cos( world.z * 0.08 + uTime * 1.1 ) + sin( world.x * 0.15 - uTime * 1.9 ) ) * 0.012;
    vec3 n = normalize( ( uView * vec4( normalize( nw ), 0.0 ) ).xyz );
    vec3 v = normalize( p );
    vec3 r = reflect( v, n );
    float fresnel = 0.04 + 0.96 * pow( 1.0 - max( dot( - v, n ), 0.0 ), 5.0 );
    vec4 hit = r.z < 0.2 ? trace( p, r ) : vec4( 0.0 );
    hit.a *= smoothstep( 0.2, - 0.05, r.z );
    // 找不到就退回天空的顏色
    vec3 rw = ( uCamWorld * vec4( r, 0.0 ) ).xyz;
    vec3 sky = mix( uHorizon, uZenith, sqrt( max( rw.y, 0.0 ) ) );
    float amount = refl * ( 0.25 + 0.75 * fresnel );
    gl_FragColor = vec4( mix( sky, hit.rgb, hit.a ) * amount, amount );
  }`;

// 全解析度：先把壞像素清掉，再疊上 SSR、角落陰影、乘上雲影。
// 這一步每一格都會跑，後面的泛光、光束、最後合成都只讀它的結果，所以壞像素在這裡擋一次就好
// （SSR 在它前面，讀場景時自己也會擋）
const GRADE = `
  uniform sampler2D tColor, tSsr;
  uniform vec2 uFog;
  uniform float uTime, uSsr, uShade;
  uniform vec3 uSun, uAo;
  varying vec2 vUv;
  ${CLOUD_GLSL}
  ${DEPTH}
  ${SANE}
  // 合理的亮度上限：比這更亮的，泛光和 ACES 之後看起來都一樣
  const float HDR_MAX = 60.0;
  // 壞像素用上下左右正常像素的平均補，四個都壞就當成黑色；一般像素只多一次位元檢查
  vec4 cleanAt( ivec2 p ) {
    vec4 c = texelFetch( tColor, p, 0 );
    if ( badPixel( c ) ) {
      ivec2 last = textureSize( tColor, 0 ) - 1;
      vec4 sum = vec4( 0.0 );
      float n = 0.0;
      for ( int i = 0; i < 4; i++ ) {
        ivec2 o = i == 0 ? ivec2( 1, 0 ) : i == 1 ? ivec2( - 1, 0 ) : i == 2 ? ivec2( 0, 1 ) : ivec2( 0, - 1 );
        vec4 s = texelFetch( tColor, clamp( p + o, ivec2( 0 ), last ), 0 );
        if ( !badPixel( s ) ) {
          sum += s;
          n += 1.0;
        }
      }
      c = n > 0.0 ? sum / n : vec4( 0.0, 0.0, 0.0, 1.0 );
    }
    return vec4( clamp( c.rgb, 0.0, HDR_MAX ), clamp( c.a, 0.0, 1.0 ) );
  }
  #ifdef POST_AO
  float aoHash( vec2 p ) {
    return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  }
  // 角落陰影：在這一點的半球裡灑幾個取樣點，投影回畫面比對深度，
  // 看有沒有被旁邊的東西擋住。牆角、石頭和地面的交界、車底這些地方會壓暗，
  // 畫面才不會像貼紙一樣平。uAo 是 x 強度、y 半徑（視空間單位）、z 判定門檻
  float ssao( vec2 uv, vec3 p, vec3 n ) {
    const int AO_STEPS = 10;
    float ang = aoHash( uv * 311.7 ) * 6.2831853;
    float occ = 0.0;
    for ( int i = 0; i < AO_STEPS; i++ ) {
      float k = ( float( i ) + 0.5 ) / float( AO_STEPS );
      float a = ang + k * 6.2831853 * 2.4;
      vec3 dir = normalize( vec3( cos( a ), sin( a ), 0.55 ) );
      if ( dot( dir, n ) < 0.0 ) dir = -dir;
      vec3 sp = p + dir * uAo.y * sqrt( k );
      vec2 suv = toUv( sp );
      if ( suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0 ) continue;
      float sd = texture2D( tDepth, suv ).x;
      if ( sd >= 1.0 ) continue;
      vec3 sv = viewAt( suv, sd );
      // 視空間的 z 在鏡頭前面是負的，所以差是正的就代表那裡的東西比取樣點更靠近鏡頭
      if ( sv.z - sp.z > uAo.z ) {
        // 離太遠的東西不算遮擋，不然遠處的物體會在近處的表面上烙一塊暗影
        occ += smoothstep( 0.0, 1.0, uAo.y / max( abs( p.z - sv.z ), 1e-3 ) );
      }
    }
    return clamp( 1.0 - occ / float( AO_STEPS ) * uAo.x, 0.0, 1.0 );
  }
  #endif
  void main() {
    vec4 c = cleanAt( ivec2( gl_FragCoord.xy ) );
    float d = texture2D( tDepth, vUv ).x;
    vec3 col = c.rgb;
    if ( d < 1.0 ) {
      if ( uSsr > 0.5 ) {
        // 只疊在有標記反射的像素上，模糊時才不會滲到車子身上
        vec4 s = texture2D( tSsr, vUv ) * smoothstep( 0.0, 0.05, 1.0 - c.a );
        col = col * ( 1.0 - s.a ) + s.rgb;
      }
      #ifdef POST_AO
        if ( uAo.x > 0.0 ) {
          vec3 ap = viewAt( vUv, d );
          col *= ssao( vUv, ap, normalAt( vUv, ap ) );
        }
      #endif
      if ( uShade > 0.0 ) {
        // 雲影：從這一點沿著太陽方向往上，看雲層中間有沒有雲（和天上的體積雲用同一個密度函式）
        vec3 p = viewAt( vUv, d );
        vec3 world = ( uCamWorld * vec4( p, 1.0 ) ).xyz;
        vec3 at = world + uSun * ( ( CLOUD_LOW + CLOUD_HIGH ) * 0.5 - world.y ) / max( uSun.y, 0.15 );
        float cover = cloudShape( at, 0.35, 2.5 );
        col *= 1.0 - uShade * smoothstep( 0.0, 0.75, cover ) * ( 1.0 - smoothstep( uFog.x, uFog.y, length( p ) ) );
      }
    }
    // SSR、角落陰影、雲影自己算壞了，就退回清過的原色
    if ( badPixel( vec4( col, 1.0 ) ) ) col = c.rgb;
    gl_FragColor = vec4( clamp( col, 0.0, HDR_MAX ), 1.0 );
  }`;

// 半解析度：rgb = 泛光要用的亮部，a = 光束的來源（天空上靠近太陽的亮處）
const BRIGHT = `
  uniform sampler2D tColor, tDepth;
  uniform vec2 uTexel, uSunUv;
  uniform float uThreshold, uAspect;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D( tColor, vUv + uTexel * vec2( - 1.0, - 1.0 ) ).rgb + texture2D( tColor, vUv + uTexel * vec2( 1.0, - 1.0 ) ).rgb
      + texture2D( tColor, vUv + uTexel * vec2( - 1.0, 1.0 ) ).rgb + texture2D( tColor, vUv + uTexel ).rgb;
    c *= 0.25;
    float l = max( c.r, max( c.g, c.b ) );
    float knee = uThreshold * 0.5;
    float soft = clamp( l - uThreshold + knee, 0.0, 2.0 * knee );
    soft = soft * soft / ( 4.0 * knee + 1e-4 );
    vec3 bloom = c * max( soft, l - uThreshold ) / max( l, 1e-4 );
    float sky = step( 0.999999, texture2D( tDepth, vUv ).x );
    vec2 v = ( vUv - uSunUv ) * vec2( uAspect, 1.0 );
    float glow = sky * exp( - dot( v, v ) * 5.0 ) * clamp( dot( c, vec3( 0.3, 0.5, 0.2 ) ) - 0.45, 0.0, 6.0 );
    gl_FragColor = vec4( bloom, glow );
  }`;

// 四分之一解析度：從每個像素往太陽方向收集光源，形成放射狀的光束
const RAYS = `
  uniform sampler2D tBright;
  uniform vec2 uSunUv;
  uniform float uSamples;
  varying vec2 vUv;
  ${IGN}
  void main() {
    vec2 delta = ( uSunUv - vUv ) * 0.9 / uSamples;
    vec2 uv = vUv + delta * ign( gl_FragCoord.xy );
    float decay = 1.0;
    float fall = pow( 0.93, 48.0 / uSamples );
    float sum = 0.0;
    for ( int i = 0; i < 64; i++ ) {
      if ( float( i ) >= uSamples ) break;
      sum += texture2D( tBright, clamp( uv, 0.0, 1.0 ) ).a * decay;
      decay *= fall;
      uv += delta;
    }
    gl_FragColor = vec4( vec3( sum * 6.0 / uSamples ), 1.0 );
  }`;

// 9 格高斯模糊（利用線性取樣只要 5 次）
const BLUR = `
  uniform sampler2D tInput;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D( tInput, vUv ) * 0.227027;
    c += ( texture2D( tInput, vUv + uStep * 1.384615 ) + texture2D( tInput, vUv - uStep * 1.384615 ) ) * 0.316216;
    c += ( texture2D( tInput, vUv + uStep * 3.230769 ) + texture2D( tInput, vUv - uStep * 3.230769 ) ) * 0.070270;
    gl_FragColor = c;
  }`;

// 最後一步：速度感（外圍徑向模糊＋色散）、泛光、光束、暗角，ACES 色調映射後輸出到畫布
const FINAL = `
  uniform sampler2D tColor, tBloomA, tBloomB, tRays;
  uniform float uSpeed, uBloom, uRays, uAspect;
  uniform vec3 uRayColor, uGrade;
  varying vec2 vUv;
  ${IGN}
  void main() {
    vec2 c = vUv - 0.5;
    // 0 = 中央、1 = 角落；中央和自己的車保持清楚
    float r = length( c * vec2( uAspect, 1.0 ) ) / length( vec2( uAspect, 1.0 ) * 0.5 );
    float edge = smoothstep( 0.42, 1.0, r ) * uSpeed;
    vec3 col;
    if ( edge > 0.002 ) {
      vec3 sum = vec3( 0.0 );
      float j = ign( gl_FragCoord.xy );
      for ( int i = 0; i < 10; i++ ) {
        vec2 uv = vUv - c * ( ( float( i ) + j ) * 0.1 * edge * 0.085 );
        sum.r += texture2D( tColor, uv - c * edge * 0.007 ).r;
        sum.g += texture2D( tColor, uv ).g;
        sum.b += texture2D( tColor, uv + c * edge * 0.007 ).b;
      }
      col = sum * 0.1;
    } else {
      col = texture2D( tColor, vUv ).rgb;
    }
    col += ( texture2D( tBloomA, vUv ).rgb * 0.55 + texture2D( tBloomB, vUv ).rgb ) * uBloom;
    col += uRayColor * texture2D( tRays, vUv ).r * uRays;
    col *= 1.0 - ( 0.16 + 0.34 * uSpeed ) * smoothstep( 0.5, 1.2, r );
    // 調色：在 ACES 之前對線性值動手，亮部才不會先被壓平。
    // uGrade 是 x 對比、y 對比的支點（中灰）、z 飽和度。
    // 用支點做次方而不是直接拉曲線，HDR 超過 1 的值才不會爆掉
    col = max( col, 0.0 );
    col = uGrade.y * pow( col / uGrade.y, vec3( uGrade.x ) );
    col = mix( vec3( dot( col, vec3( 0.2126, 0.7152, 0.0722 ) ) ), col, uGrade.z );
    gl_FragColor = vec4( max( col, 0.0 ), 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb += ( ign( gl_FragCoord.xy + 17.0 ) - 0.5 ) / 255.0;
  }`;

/**
 * 建立後製管線
 * @param {any} THREE
 * @param {any} renderer WebGLRenderer（toneMapping 由 setupRenderer 設成 ACES）
 * @param {object} o
 * @param {'high'|'mid'} [o.quality] high 才有 SSR
 * @param {any} o.track
 * @param {any} o.scene 要畫的場景
 * @param {any} o.sky 場景裡的天空（createKartScene 回傳的 sky），會改成體積雲
 * @returns {{enabled:boolean, render:(scene:any, camera:any, cell?:{x?:number,y?:number,w?:number,h?:number,speed?:number})=>void, setLevel:(fx:{ssr?:boolean,rays?:number,clouds?:number,msaa?:number})=>void, setSize:()=>void, dispose:()=>void}}
 */
export function createPost(THREE, renderer, { quality = 'high', track, scene: world, sky }) {
  const high = quality === 'high';
  const deco = track.theme.deco;
  // 需要能畫到半浮點貼圖；不支援、或畫質是 low，就直接畫到畫布
  const enabled = !!renderer.capabilities?.isWebGL2 && !!renderer.extensions?.has?.('EXT_color_buffer_float') && quality !== 'low';
  const cloudSteps = high ? 40 : 26;
  const level = { ssr: high, rays: 1, clouds: 1, msaa: 1 };
  const size = new THREE.Vector2();
  if (enabled) {
    useVolumeClouds(THREE, sky, cloudSteps);
    sky.userData.hdr = true;
  }

  const sharedCloud = { uTime: sky.material.uniforms.uTime, uVolume: sky.material.uniforms.uVolume, uCover: sky.material.uniforms.uCover };
  const make = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  // 從深度還原位置要用的矩陣（SSR 和雲影共用同一組）
  const depth = {
    tDepth: { value: null }, uProj: { value: null }, uProjInv: { value: null }, uCamWorld: { value: null }, uView: { value: null },
    uTexel: { value: new THREE.Vector2() },
  };
  const ssrPass = make(SSR, {
    ...depth, tColor: { value: null }, uTime: sharedCloud.uTime, uSteps: { value: 40 },
    uZenith: sky.material.uniforms.uZenith, uHorizon: sky.material.uniforms.uHorizon,
  });
  // 角落陰影只開在高畫質：一個像素要多跑十次深度取樣
  const grade = make(high ? `#define POST_AO\n${GRADE}` : GRADE, {
    ...sharedCloud, ...depth,
    tColor: { value: null }, tSsr: { value: null }, uFog: { value: new THREE.Vector2() },
    uSsr: { value: 0 }, uShade: { value: 0 }, uSun: sky.material.uniforms.uSun,
    // x 強度、y 半徑（視空間單位，大約是一台車的長度）、z 判定門檻
    uAo: { value: new THREE.Vector3(0, 30, 0.6) },
  });
  const bright = make(BRIGHT, {
    tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uSunUv: { value: new THREE.Vector2() },
    uThreshold: { value: 1 }, uAspect: { value: 1 },
  });
  const rays = make(RAYS, { tBright: { value: null }, uSunUv: bright.uniforms.uSunUv, uSamples: { value: 48 } });
  const blur = make(BLUR, { tInput: { value: null }, uStep: { value: new THREE.Vector2() } });
  const final = make(FINAL, {
    tColor: { value: null }, tBloomA: { value: null }, tBloomB: { value: null }, tRays: { value: null },
    uSpeed: { value: 0 }, uBloom: { value: 0.5 }, uRays: { value: 0 }, uAspect: { value: 1 }, uRayColor: { value: new THREE.Color() },
    // 調色：x 對比、y 支點（中灰）、z 飽和度。數字放輕一點，照片材質本身的顏色不要被蓋掉
    uGrade: { value: new THREE.Vector3(1.07, 0.18, 1.08) },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), final);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (mat, target) => {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };
  const blurTo = (from, to, dx, dy) => {
    blur.uniforms.tInput.value = from.texture;
    blur.uniforms.uStep.value.set(dx / from.width, dy / from.height);
    pass(blur, to);
  };

  // 每種格子大小一組畫面緩衝；解析度變了就換新的，最多留三組
  const sets = new Map();
  let frame = 0;
  function targets(w, h) {
    const key = `${w}x${h}`;
    let t = sets.get(key);
    if (!t) {
      const opt = { type: THREE.HalfFloatType, depthBuffer: false };
      const rt = (k) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k)), opt);
      t = {
        // 高畫質用 8 倍 MSAA，招牌邊緣、欄杆、電線這種細長的東西鋸齒差很多；中畫質維持 4 倍。跑不順時自動調節會減半
        scene: new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: (high ? 8 : 4) * level.msaa, depthTexture: new THREE.DepthTexture(w, h) }),
        grade: rt(1), halfA: rt(2), halfB: rt(2), quarterA: rt(4), quarterB: rt(4), rays: rt(4), ssrA: rt(2), ssrB: rt(2),
      };
      sets.set(key, t);
      if (sets.size > 3) {
        const [oldKey, old] = [...sets].sort((a, b) => a[1].used - b[1].used)[0];
        free(old);
        sets.delete(oldKey);
      }
    }
    t.used = frame;
    return t;
  }
  const free = (t) => {
    for (const v of Object.values(t)) {
      if (!v?.isRenderTarget) continue;
      v.depthTexture?.dispose();
      v.dispose();
    }
  };

  // 道具箱、金幣第一次 update 才加進場景，所以等第一次畫的時候再處理
  let faded = !world;
  const sunAt = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const ndc = new THREE.Vector3();

  return {
    enabled,
    /**
     * 畫一格：x、y、w、h 是畫布上的 CSS 像素（左上角為原點），speed 0～1 是速度感
     */
    render(scene, camera, { x = 0, y = 0, w, h, speed = 0 } = {}) {
      renderer.getSize(size);
      w ??= size.x;
      h ??= size.y;
      const glY = size.y - y - h;
      if (!enabled) {
        renderer.setRenderTarget(null);
        renderer.setViewport(x, glY, w, h);
        renderer.setScissor(x, glY, w, h);
        renderer.render(scene, camera);
        return;
      }
      frame++;
      if (!faded) {
        linearFade(world);
        faded = true;
      }
      const pr = renderer.getPixelRatio();
      const W = Math.max(1, Math.round(w * pr));
      const H = Math.max(1, Math.round(h * pr));
      const t = targets(W, H);
      const mood = sky.userData.mood ?? moodAt(deco, 0);
      const autoClear = renderer.autoClear;
      const scissor = renderer.getScissorTest();

      renderer.autoClear = true;
      renderer.setRenderTarget(t.scene);
      renderer.render(scene, camera);
      renderer.autoClear = false;

      // 清壞像素、SSR、角落陰影與雲影：清壞像素一定要做，所以這一步每格都跑
      const shade = mood.shade;
      const ssr = high && level.ssr;
      // 角落陰影和 SSR 共用同一個開關：跑不順時自動調節會先關掉這一層
      const ao = high && level.ssr;
      depth.tDepth.value = t.scene.depthTexture;
      depth.uProj.value = camera.projectionMatrix;
      depth.uProjInv.value = camera.projectionMatrixInverse;
      depth.uCamWorld.value = camera.matrixWorld;
      depth.uView.value = camera.matrixWorldInverse;
      depth.uTexel.value.set(1 / W, 1 / H);
      if (ssr) {
        ssrPass.uniforms.tColor.value = t.scene.texture;
        pass(ssrPass, t.ssrA);
        blurTo(t.ssrA, t.ssrB, 0, 1.5);
        blurTo(t.ssrB, t.ssrA, 0, 3);
      }
      const g = grade.uniforms;
      g.tColor.value = t.scene.texture;
      g.tSsr.value = t.ssrA.texture;
      g.uFog.value.set(scene.fog?.near ?? 1e5, scene.fog?.far ?? 2e5);
      g.uSsr.value = ssr ? 1 : 0;
      g.uAo.value.x = ao ? 0.55 : 0;
      g.uShade.value = shade > 0.001 ? shade : 0;
      pass(grade, t.grade);
      const src = t.grade.texture;

      // 太陽在畫面上的位置；在背後或離畫面太遠就淡出
      const sun = sky.material.uniforms.uSun.value;
      sunAt.copy(camera.position).addScaledVector(sun, 5000);
      ndc.copy(sunAt).project(camera);
      camera.getWorldDirection(ahead);
      const facing = ahead.dot(sun);
      const off = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
      const fade = smooth(0.05, 0.45, facing) * (1 - smooth(1.05, 1.7, off)) * smooth(-0.03, 0.05, sun.y);
      const rayPower = mood.rays * fade;
      const b = bright.uniforms;
      b.tColor.value = src;
      b.tDepth.value = t.scene.depthTexture;
      b.uTexel.value.set(1 / W, 1 / H);
      b.uSunUv.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
      b.uThreshold.value = mood.bloom;
      b.uAspect.value = w / h;
      pass(bright, t.halfA);
      if (rayPower > 0.01) {
        rays.uniforms.tBright.value = t.halfA.texture;
        rays.uniforms.uSamples.value = Math.round(48 * level.rays);
        pass(rays, t.rays);
      }

      // 泛光：半解析度小範圍＋四分之一解析度大一點
      blurTo(t.halfA, t.halfB, 1, 0);
      blurTo(t.halfB, t.halfA, 0, 1);
      blurTo(t.halfA, t.quarterA, 2, 0);
      blurTo(t.quarterA, t.quarterB, 0, 2);

      const f = final.uniforms;
      f.tColor.value = src;
      f.tBloomA.value = t.halfA.texture;
      f.tBloomB.value = t.quarterB.texture;
      f.tRays.value = t.rays.texture;
      f.uRays.value = rayPower > 0.01 ? rayPower : 0;
      f.uRayColor.value.copy(sky.material.uniforms.uSunColor.value).multiplyScalar(0.6);
      f.uBloom.value = 0.35 + mood.night * 0.45;
      f.uSpeed.value = Math.max(0, Math.min(1, speed));
      f.uAspect.value = w / h;
      renderer.setRenderTarget(null);
      renderer.setViewport(x, glY, w, h);
      renderer.setScissor(x, glY, w, h);
      renderer.setScissorTest(true);
      quad.material = final;
      renderer.render(quadScene, quadCam);
      renderer.setScissorTest(scissor);
      renderer.autoClear = autoClear;
    },
    /** 自動降級用：ssr 開關、rays 光束取樣比例、clouds 雲步數比例、msaa 反鋸齒倍數比例（變了要重建畫面緩衝） */
    setLevel(fx) {
      const msaa = level.msaa;
      Object.assign(level, fx);
      if (enabled) useVolumeClouds(THREE, sky, cloudSteps * level.clouds);
      if (level.msaa !== msaa) this.setSize();
    },
    /** 畫布大小或解析度變了：舊的緩衝下次用到時重建 */
    setSize() {
      for (const t of sets.values()) free(t);
      sets.clear();
    },
    dispose() {
      this.setSize();
      for (const m of [ssrPass, grade, bright, rays, blur, final]) m.dispose();
      quad.geometry.dispose();
    },
  };
}

function smooth(a, b, x) {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}
