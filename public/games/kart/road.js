// 道路本體與跨在路上的構造物：路面、路緣、護欄、橋、隧道、加速帶、跳台（電腦用 PBR，手機用 Lambert）
import { WATER_LEVEL, barriers, fbm, groundDistance, groundHeight, lerp, naturalHeight, rand, smooth, strataColor, trackDistance, trackInfo } from './terrain.js';
import { PAD, RAMP } from './tracks.js';
import * as tex from './textures.js';
import { mergeParts } from './models.js';
import { fadeNear, glowing, instances, paint, pick, ribbon } from './parts.js';
import { SCREEN_BUMP, chain, material } from './materials.js';
import { place } from './kit.js';
import { sceneryKit } from './scenery-models.js';
import { photoKit, roadRecipe } from './photo-materials.js';
import { photoRock } from './valley-scape.js';
import { buildStreetWalk } from './street-walk.js';
import { inOldStreet } from './lantern-scape.js';
import { oldStreetReady } from './lantern-street.js';
import { buildNightMarket, inNightMarket, neonTownReady, nightMarketReady, zoneOf } from './night-market.js';
import { buildNeonTown } from './neon-town.js';
import { buildPirateBay } from './pirate-bay.js';
import { buildFairyForest } from './fairy-forest.js';
import { buildMineValley } from './mine-valley.js';
import { buildLanternFestival } from './lantern-festival.js';

const LINES = {
  water: { edge: [244, 244, 240], center: [244, 244, 240], tint: [1, 1.01, 1.05] },
  trees: { edge: [238, 234, 222], center: [240, 196, 70], tint: [1.02, 1, 0.97] },
  neon: { edge: [236, 238, 242], center: [240, 196, 70], glow: [6, 40, 48], tint: [0.62, 0.63, 0.7] },
  lantern: { edge: [238, 236, 228], center: [240, 190, 72], tint: [0.86, 0.8, 0.8] },
  valley: { edge: [238, 232, 218], center: [236, 190, 84], tint: [1.04, 0.99, 0.95] },
};
const KERBS = {
  water: [[206, 52, 44], [244, 242, 236]], trees: [[236, 176, 52], [240, 238, 230]],
  neon: [[150, 152, 160], [210, 212, 218]], lantern: [[196, 44, 36], [236, 214, 166]], valley: [[188, 66, 44], [238, 232, 222]],
};

const sRGB = (THREE, [r, g, b]) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

/** 照片柏油模式下，程式畫的路面貼圖用這個中灰當底色，著色器再除掉它，只留修補、胎痕、油漬的明暗 */
const ROAD_BASE = 108;
/** 路面貼圖沿著前進方向一張蓋多長（世界單位）；橫向蓋滿整個路寬，標線、裂縫、修補塊的大小照這個長度算，路再寬也不會被拉大 */
const ROAD_TILE = 190;
const TAU = Math.PI * 2;

/**
 * 照片柏油的路面材質：照片當底，程式畫的貼圖只當明暗調變，標線（data 的 B 通道）原樣蓋上去
 * 近看有照片的顆粒與法線細節，遠看靠 mipmap 與各向異性，淡掉凹凸才不會閃爍
 */
function photoRoadMaterial(THREE, kit, deco, maps, track, extra, relief = 0) {
  const recipe = roadRecipe(deco);
  const photo = kit.maps(recipe.slot);
  const base = new THREE.Color().setRGB(ROAD_BASE / 255, ROAD_BASE / 255, ROAD_BASE / 255, THREE.SRGBColorSpace).r;
  const wet = recipe.wet ?? null;
  const uniforms = {
    uRoadCol: { value: photo.col },
    uRoadNrh: { value: photo.nrh },
    uRoadScale: { value: new THREE.Vector2(track.width / recipe.size, ROAD_TILE / recipe.size) },
    uRoadTint: { value: new THREE.Vector3(...recipe.tint) },
    uRoadBase: { value: base },
    uRoadRough: { value: recipe.rough ?? 1 },
    // 細凹凸的強度
    uRoadBump: { value: recipe.bump ?? 1.6 },
    // 顆粒的對比倍數（只有配方寫了 grain 才會開）
    uRoadGrain: { value: recipe.grain ?? 1 },
    // 真凹凸的深度，世界單位；0 代表不開
    uRoadRelief: { value: relief * (recipe.relief ?? 1) },
  };
  if (wet) Object.assign(uniforms, {
    // x 大尺度雜訊沿路走多快 y 橫向取樣的尺度 z、w 這層雜訊的 [開始積水, 全是水] 門檻
    uWetShape: { value: new THREE.Vector4(wet.scale, wet.across, wet.cover[0], wet.cover[1]) },
    // x 水裡的粗糙度 y 水裡的金屬度（反射強度）z 水面壓暗多少 w 霓虹倒影有多亮
    uWetLook: { value: new THREE.Vector4(wet.rough, wet.metal, wet.dark, wet.glow) },
    // 倒影的霓虹色：沿賽道一段一段環狀內插這三色（青、洋紅、暖黃）
    uWetC: { value: wet.colors.map((c) => new THREE.Vector3(...c)) },
    uWetEvery: { value: wet.every },
  });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 1, metalness: 0, ...extra });
  Object.assign(mat, { map: maps.color, roughnessMap: maps.data, bumpMap: maps.data });
  mat.uniforms = uniforms; // 場景釋放時會一起釋放這些貼圖
  if (wet) mat.userData.wetRoad = true; // 反射強度自己逐像素決定，scene3d.js 不要再蓋一次固定值
  // 真凹凸只開在高畫質（looks.js 的 relief）
  const relieved = relief * (recipe.relief ?? 1) > 0;
  const grained = Boolean(recipe.grain);
  chain(mat, `road-photo${wet ? '-wet' : ''}${relieved ? '-relief' : ''}${grained ? '-grain' : ''}`, (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vRoadWorld;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRoadWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRoadCol, uRoadNrh;
        uniform vec2 uRoadScale;
        uniform float uRoadBase, uRoadRough, uRoadRelief, uRoadBump, uRoadGrain;
        uniform vec3 uRoadTint;
        varying vec3 vRoadWorld;
        float roadPool;
        vec3 roadWetGlow;
        ${wet ? `
        uniform vec4 uWetShape, uWetLook;
        uniform vec3 uWetC[ 3 ];
        uniform float uWetEvery;` : ''}
        ${relieved ? `
        // 真凹凸：照高度圖把取樣位置沿著視線往路面裡推，掠角時柏油的顆粒、
        // 修補塊的落差會互相錯開，不是只靠法線騙眼睛
        vec2 roadRelief( vec2 uv, vec2 dir ) {
          const int STEPS = 6;
          float layer = 1.0 / float( STEPS );
          vec2 stepUv = dir * layer;
          float cur = 1.0;
          vec2 p = uv;
          float h = texture2D( uRoadNrh, p ).b;
          for ( int i = 0; i < STEPS; i++ ) {
            if ( h >= cur ) break;
            p -= stepUv;
            cur -= layer;
            h = texture2D( uRoadNrh, p ).b;
          }
          vec2 prev = p + stepUv;
          float after = h - cur;
          float before = texture2D( uRoadNrh, prev ).b - cur - layer;
          return mix( p, prev, clamp( after / max( after - before, 1e-4 ), 0.0, 1.0 ) );
        }` : ''}
        ${SCREEN_BUMP}`)
      .replace('#include <map_fragment>', `
        vec2 roadUv = vMapUv * uRoadScale;
        ${relieved ? `
        // 路面的 UV 是路面網格自己的，不是世界座標，所以不能照抄岩石那一套。
        // 先用螢幕導數求出「uv 走一單位，世界座標走多遠」的兩個切線向量，
        // 再把視線拆到這個切線座標系上，才知道要往哪個 uv 方向推。
        // 導數一定要在分支外面算，不然同一個 warp 裡的像素會走不同的路
        vec2 dUx = dFdx( roadUv );
        vec2 dUy = dFdy( roadUv );
        vec3 dPx = dFdx( vRoadWorld );
        vec3 dPy = dFdy( vRoadWorld );
        float roadDet = dUx.x * dUy.y - dUy.x * dUx.y;
        if ( abs( roadDet ) > 1e-12 ) {
          vec3 rt = ( dUy.y * dPx - dUx.y * dPy ) / roadDet;
          vec3 rb = ( dUx.x * dPy - dUy.x * dPx ) / roadDet;
          float lt = max( length( rt ), 1e-5 );
          float lb = max( length( rb ), 1e-5 );
          vec3 tn = rt / lt;
          vec3 bn = rb / lb;
          vec3 rc = cross( tn, bn );
          float rcl = dot( rc, rc );
          // 側面看過去的窄條 tn、bn 會平行，或上面除以很小的 roadDet 溢位成 NaN，法線算不出來就不推
          // （比較式遇到 NaN 一定是 false）
          if ( rcl > 1e-6 && rcl < 1.01 ) {
            vec3 rnor = rc * inversesqrt( rcl );
            vec3 rv = normalize( cameraPosition - vRoadWorld );
            // 順著賽道看出去時分母會很小，要夾住不然會推到天邊、路面整個糊掉
            float rvn = max( abs( dot( rv, rnor ) ), 0.35 );
            // 近處才算：遠處看不出來，而且每個像素要多跑六次取樣
            float rdepth = uRoadRelief / ( 1.0 + length( vRoadWorld - cameraPosition ) * 0.02 );
            roadUv = roadRelief( roadUv, vec2( dot( rv, tn ) / lt, dot( rv, bn ) / lb ) / rvn * rdepth );
          }
        }` : ''}
        vec3 roadPhoto = mix( texture2D( uRoadCol, roadUv ).rgb, texture2D( uRoadCol, roadUv.yx * 0.37 + 0.19 ).rgb, 0.42 ) * uRoadTint;
        ${grained ? `
        // 顆粒加強：照片本身對比很低，拿很糊的縮圖層當平均，把差距放大，近看才有細碎石的質感，遠看仍是平順的灰
        vec3 roadMean = mix( texture2D( uRoadCol, roadUv, 8.0 ).rgb, texture2D( uRoadCol, roadUv.yx * 0.37 + 0.19, 8.0 ).rgb, 0.42 ) * uRoadTint;
        roadPhoto = max( roadMean + ( roadPhoto - roadMean ) * uRoadGrain, 0.0 );` : ''}
        vec4 roadProc = texture2D( map, vMapUv );
        float roadLine = texture2D( bumpMap, vMapUv ).b;
        // 柏油＝照片 × 程式貼圖的相對明暗（修補、胎痕、油漬、接縫）；標線原樣蓋上去
        diffuseColor.rgb *= mix( roadPhoto * ( roadProc.rgb / uRoadBase ), roadProc.rgb, roadLine );
        float roadHeight = texture2D( uRoadNrh, roadUv ).b;
        roadPool = 0.0;
        roadWetGlow = vec3( 0.0 );
        ${wet ? `
        // 雨後的積水：遮罩畫在程式貼圖的 A 通道（沿前進方向拉長的水窪），
        // 再乘上一層走得很慢的大尺度雜訊，整條路才不會每隔一個貼圖長度就出現同一組水窪
        float wetBig = texture2D( uRoadNrh, vec2( vMapUv.y * uWetShape.x, vMapUv.x * uWetShape.y ) + 0.41 ).b;
        roadPool = texture2D( bumpMap, vMapUv ).a * smoothstep( uWetShape.z, uWetShape.w, wetBig ) * smoothstep( 0.86, 0.4, roadHeight );
        // 水面比乾柏油暗，而且映著附近的霓虹燈：顏色沿賽道一段一段換（青、洋紅、暖黃）
        diffuseColor.rgb *= mix( 1.0, uWetLook.z, roadPool );
        vec3 roadEye = normalize( cameraPosition - vRoadWorld );
        float graze = pow( 1.0 - clamp( roadEye.y, 0.0, 1.0 ), 4.5 );
        // 三個霓虹色環狀內插：走完 uWetEvery 個貼圖長度剛好換完一輪
        vec3 ring = abs( fract( vMapUv.y / uWetEvery - vec3( 0.0, 0.3333, 0.6667 ) + 0.5 ) - 0.5 ) * 3.0;
        vec3 wsum = max( 1.0 - ring, 0.0 );
        wsum /= max( 0.001, wsum.x + wsum.y + wsum.z );
        vec3 hue = uWetC[ 0 ] * wsum.x + uWetC[ 1 ] * wsum.y + uWetC[ 2 ] * wsum.z;
        roadWetGlow = hue * roadPool * graze * uWetLook.w;` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor *= uRoadRough;${wet ? `
        roughnessFactor = mix( roughnessFactor, uWetLook.x, roadPool );` : ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>${wet ? `
        metalnessFactor = mix( metalnessFactor, uWetLook.y, roadPool );` : ''}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += roadWetGlow;')
      // 畫面反射（post.js 的 markReflective）：畫面 alpha 記錄「1 - 反射強度」，積水處反射最強
      .replace('#include <opaque_fragment>', wet
        ? '#include <opaque_fragment>\n        gl_FragColor.a = mix( 0.72, 0.16, roadPool );'
        : '#include <opaque_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float roadNear = 1.0 / ( 1.0 + length( vViewPosition ) * 0.006 );
        normal = roadBump( normal, roadHeight * uRoadBump * roadNear * ( 1.0 - roadLine ) * ( 1.0 - roadPool * 0.92 ), faceDirection );`);
  });
  return mat;
}

/**
 * three 內建的凹凸（bumpMap 的 perturbNormalArb）先把螢幕導數 normalize，側面看過去的窄條導數是 0，
 * 法線變成 NaN，泛光會把它放大成白塊。套完內建凹凸馬上檢查，壞了就退回沒有凹凸的法線。
 * 用位元判斷（指數全是 1 就是 NaN／Inf）：D3D 的編譯器會把 x != x 這類比較最佳化掉，整數運算不會
 */
function safeBump(mat) {
  return chain(mat, 'safe-bump', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if ( any( equal( floatBitsToUint( normal ) & 0x7f800000u, uvec3( 0x7f800000u ) ) ) ) normal = nonPerturbedNormal;`);
  });
}

function dataTexture(THREE, data, size, aniso, srgb) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/**
 * 老街路面的裂縫遮罩（0～1，頭尾接得起來）：幾條沿著路走的主裂縫，邊走邊微微偏向，偶爾岔出短短的分支，
 * 沿途時粗時細、有些地方斷掉。畫在貼圖像素上，x 橫過路面、y 沿著路
 */
function crackMask(size, span) {
  const mask = new Float32Array(size * size);
  const across = (span * ROAD_TILE) / size; // 一個像素橫向、縱向各多少世界單位
  const along = ROAD_TILE / size;
  const walk = (x0, y0, dir, steps, wide, seed, drift) => {
    let x = x0;
    let y = y0;
    let heading = (rand(seed, 601) - 0.5) * 0.5;
    for (let i = 0; i < steps; i++) {
      heading = Math.max(-0.9, Math.min(0.9, heading + (rand(seed + i, 602) - 0.5) * drift));
      x += (heading * 0.35) / across;
      y += (dir * 0.35) / along;
      // 時粗時細，有些地方裂縫太細看不到
      const power = smooth(0.3, 0.6, fbm(i * 0.05, seed * 0.13, 2, 603, 0)) * wide;
      const px = Math.round(x);
      // 一個像素寬的細線，旁邊四格只淡淡帶到一點
      for (const [dx, dy, k] of [[0, 0, 1], [1, 0, 0.25], [-1, 0, 0.25], [0, 1, 0.25], [0, -1, 0.25]]) {
        const q = (((Math.round(y) + dy) % size) + size) % size * size + (((px + dx) % size) + size) % size;
        mask[q] = Math.max(mask[q], power * k);
      }
      if (wide > 0.8 && rand(seed + i, 604) < 0.005) walk(x, y, dir, 20 + Math.floor(rand(seed + i, 605) * 50), 0.55, seed * 7 + i, 0.5);
    }
  };
  for (let k = 0; k < 3; k++) walk(size * (0.12 + rand(k, 606) * 0.76), rand(k, 607) * size, rand(k, 608) < 0.5 ? 1 : -1, 500 + Math.floor(rand(k, 609) * 800), 1, 610 + k * 13, 0.18);
  return mask;
}

/**
 * 路面貼圖：u 橫跨整條路、v 沿著前進方向，一張圖橫向蓋一個路寬、縱向蓋 ROAD_TILE。
 * span 是路寬除以 ROAD_TILE：橫向的寬度、距離都乘上它換成和縱向一樣的單位，花紋才不會被橫向拉寬。
 * 柏油顆粒、細裂縫、裂縫封填線、小塊的修補、常走的兩條線、油漬、煞車胎痕、磨損的標線。
 * color 是顏色；data（只有 PBR 才做）的 R 是高低、G 是粗糙度、B 是標線遮罩
 * photo 為真時底色改成平的中灰，顏色圖只剩「相對明暗」，照片柏油才不會被乘兩次顆粒
 * wet 為真時 data 的 A 通道再畫一張「雨後積水」的遮罩
 * fine 為真（老街）：大尺度深淺、幾條細長裂縫與較深的補塊，沒有路中央的施工縫，中線是短虛線、邊線細
 */
function roadMaps(THREE, size, aniso, span, { edge, center, tint, glow = null }, pbr, photo = false, wet = false, fine = false) {
  const col = new Uint8Array(size * size * 4);
  const dat = pbr ? new Uint8Array(size * size * 4) : null;
  // 修補塊：挖補一小塊壞掉的路面而已，所以數量少、面積小，中心落在車道上
  const patches = Array.from({ length: fine ? 4 : 2 }, (_, k) => ({
    u: 0.2 + rand(k, 501) * 0.6,
    v: rand(k, 503),
    hw: 0.028 + rand(k, 502) * 0.03,   // 半寬：約 ROAD_TILE 的 6%～12%
    hl: 0.03 + rand(k, 504) * 0.028,   // 半長
    seed: 541 + k * 17,
  }));
  // 裂縫封填線：舊裂縫被灌上瀝青膠的那幾條細線。等值線天生就是連續又彎曲的，
  // u 方向的頻率調高，線才會順著前進方向長長地延伸，而不是橫過整條路
  const seals = [
    { f: 4, wide: 3.2, w: 0.0040, seed: 69, k: 1.0 },
    { f: 9, wide: 2.4, w: 0.0026, seed: 77, k: 0.75 },
  ];
  const cracks = fine ? crackMask(size, span) : null;
  const oils = [0, 1, 2, 3, 4, 5].map((k) => ({ u: pick([0.3, 0.5, 0.7], rand(k, 511)) + (rand(k, 512) - 0.5) * 0.06, v: rand(k, 513), r: 0.012 + rand(k, 514) * 0.03 }));
  const skids = [0, 1].map((k) => ({ u: 0.25 + rand(k, 521) * 0.5, bend: (rand(k, 522) - 0.5) * 0.25, v0: rand(k, 523), len: 0.3 + rand(k, 524) * 0.4 }));
  const wrap = (d) => d - Math.round(d);
  for (let y = 0; y < size; y++) {
    // 施工縫只跟前進方向有關，每一列算一次
    const seam = 0.5 + (fbm(((y + 0.5) / size) * 8, 1.3, 3, 75, 8) - 0.5) * 0.07;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const w = u * span; // 橫向換成和 v 一樣的單位
      const old = fbm(w * 6, v * 6, 4, 60, 6);
      const grit = rand(y * size + x, 65);
      // 大尺度的深淺：像曬過、鋪過不同批的柏油，打散貼圖重複的感覺
      const macro = fine ? 0.78 + fbm(w * 3, v * 3, 3, 91, 3) * 0.44 : 1;
      let t = (photo ? ROAD_BASE : 72 + old * 30 + (grit - 0.5) * 30) * macro;
      let hgt = 0.5 + (grit - 0.5) * 0.45;
      let rough = 0.92 + (grit - 0.5) * 0.08;
      if (grit > 0.982 && !photo) {
        // 露出來的亮色碎石
        t += 38;
        hgt += 0.25;
        rough -= 0.2;
      }
      // 修補塊：挖掉一塊壞路面重鋪，新的瀝青只比舊路面深一點點、表面平一點，
      // 邊界是機具切出來又被雜訊啃過的歪斜輪廓（不是方正的矩形），外圍一圈細細的灌膠接縫
      for (const p of patches) {
        const a = (Math.abs(u - p.u) * span) / p.hw;
        const b = Math.abs(wrap(v - p.v)) / p.hl;
        const s = Math.max(a, b) * 0.74 + Math.hypot(a, b) * 0.26;  // 近似圓角矩形
        if (s > 1.4) continue;
        const bound = 1 + (fbm(w * 34, v * 34, 3, p.seed, 34) - 0.5) * 0.52;
        const inside = smooth(0, 0.08, bound - s);
        t = lerp(t, t * (fine ? 0.87 : 0.88) + 3, inside);
        hgt = lerp(hgt, 0.5 + (hgt - 0.5) * 0.62, inside);
        rough -= 0.04 * inside;
        const seamK = smooth(0.014, 0, Math.abs(bound - s));
        t -= 9 * seamK;
        hgt -= 0.22 * seamK;
        rough -= 0.3 * seamK;
      }
      // 裂縫封填線：又細又長、歪歪扭扭的灌膠，微微鼓起、比柏油光滑
      for (const s of fine ? [] : seals) {
        const d = Math.abs(fbm(w * s.f * s.wide, v * s.f, 4, s.seed, s.f) - 0.5);
        if (d > s.w) continue;
        const k = smooth(s.w, s.w * 0.35, d) * s.k * (0.55 + old * 0.9);
        t -= 11 * k;
        // 濕路面本來就夠亮，封填線再壓低粗糙度會變成一條條反光的白線，所以濕的時候只留一點點
        hgt += (wet ? 0.045 : 0.1) * k;
        rough -= (wet ? 0.06 : 0.28) * k;
      }
      // 老街：幾條又細又長、沿著路彎來彎去的裂縫
      if (cracks) {
        const c = cracks[y * size + x];
        t -= 28 * c;
        hgt -= 0.3 * c;
        rough = lerp(rough, 1, c * 0.5);
      }
      // 舊路面上沒封起來的細裂縫
      if (old > 0.5 && !photo && Math.abs(fbm(w * 5, v * 5, 4, 69, 5) - 0.5) < 0.0045) {
        t -= 26;
        hgt -= 0.45;
      }
      // 路中央的施工縫，灌了亮亮的黑膠
      if (!fine && Math.abs(u - seam) * span < 0.0042) {
        t -= 16;
        rough -= 0.4;
        hgt += 0.08;
      }
      // 常走的兩條線顏色比較深、被輪胎磨得比較光滑
      const rim = Math.min(u, 1 - u) * span;
      const lane = Math.min(Math.abs(u - 0.3), Math.abs(u - 0.7)) * span;
      const wear = lane < 0.11 || rim < 0.2 ? fbm(w * 40, v * 4, 2, 71, 4) : 0.5;
      const k = smooth(0.11, 0, lane);
      t -= k * (9 + wear * 16);
      rough -= k * 0.16;
      for (const o of oils) {
        const r = Math.hypot((u - o.u) * span, wrap(v - o.v)) / o.r;
        if (r > 1.6) continue;
        const k = smooth(1.2, 0.2, r + (fbm(w * 40, v * 40, 2, 515, 40) - 0.5) * 0.9) * (fine ? 0.2 : 0.6);
        t -= k * 30;
        rough -= k * 0.6;
      }
      for (const s of skids) {
        const dv = (v - s.v0 + 1) % 1;
        if (dv > s.len) continue;
        const along = dv / s.len;
        const cu = s.u + s.bend * along * along;
        for (const off of [-0.034, 0.034]) {
          const k = smooth(0.007, 0.001, Math.abs((u - cu) * span - off)) * Math.sin(along * Math.PI) * 0.75;
          t -= k * 26;
          rough -= k * 0.2;
        }
      }
      let r = t * tint[0];
      let g = t * tint[1];
      let b = t * tint[2];
      if (!glow) {
        const dirt = smooth(0.13, 0, rim + (wear - 0.5) * 0.07) * (fine ? 0.3 : 0.55);
        r = lerp(r, 128, dirt);
        g = lerp(g, 112, dirt);
        b = lerp(b, 84, dirt);
      } else {
        const shine = smooth(0.24, 0, rim) ** 2 * 0.75;
        r += glow[0] * shine;
        g += glow[1] * shine;
        b += glow[2] * shine;
      }
      // 標線：磨損的地方露出底下的柏油
      // 老街：邊線約 2.3 寬，中線每張貼圖四段短虛線（約 21 長、間隔 26）
      const edgeLine = fine ? rim > 0.03 && rim < 0.042 : rim > 0.022 && rim < 0.045;
      const centerLine = fine ? Math.abs(u - 0.5) * span < 0.0075 && (v * 4) % 1 < 0.46 : Math.abs(u - 0.5) * span < 0.0095 && v < 0.42;
      const line = (edgeLine ? 1 : 0) || (centerLine ? 0.92 : 0);
      let lineMask = 0;
      if (line) {
        const k = line * (fine ? 0.3 + smooth(0.28, 0.58, fbm(w * 70, v * 70, 3, 73, 70)) * 0.66 : 0.62 + smooth(0.3, 0.55, fbm(w * 60, v * 60, 2, 73, 60)) * 0.34);
        lineMask = k;
        const c = rim < 0.05 ? edge : center;
        r = lerp(r, c[0], k);
        g = lerp(g, c[1], k);
        b = lerp(b, c[2], k);
        hgt += 0.12 * k;
        rough = lerp(rough, 0.6, k);
      }
      // 雨後的積水：沿前進方向拉長的一塊塊水窪。v 用整數頻率的波疊起來，貼圖頭尾才接得上；
      // u 方向用雜訊把波打彎，窪的形狀才不會變成一條條直紋。路緣與標線上不積水
      let pool = 0;
      if (wet) {
        const bendA = fbm(w * 9, 0.31, 3, 83, 9);
        const bendB = fbm(w * 4.2, 0.77, 3, 84, 4);
        const wave = 0.5 * Math.sin(TAU * (v + bendA * 1.7))
          + 0.3 * Math.sin(TAU * (v * 2 + bendB * 2.2 + 0.37))
          + 0.2 * Math.sin(TAU * (v * 3 + bendA * 2.9 + 0.73));
        pool = smooth(0.26, 0.72, wave) * smooth(0.016, 0.055, rim) * (1 - lineMask);
      }
      const q = (y * size + x) * 4;
      col[q] = Math.max(0, Math.min(255, r));
      col[q + 1] = Math.max(0, Math.min(255, g));
      col[q + 2] = Math.max(0, Math.min(255, b));
      col[q + 3] = 255;
      if (dat) {
        dat[q] = Math.max(0, Math.min(1, hgt)) * 255;
        dat[q + 1] = Math.max(0.05, Math.min(1, rough)) * 255;
        dat[q + 2] = Math.max(0, Math.min(1, lineMask)) * 255;
        dat[q + 3] = Math.max(0, Math.min(1, pool)) * 255;
      }
    }
  }
  return { color: dataTexture(THREE, col, size, aniso, true), data: dat && dataTexture(THREE, dat, size, aniso, false) };
}

function buildSurface(ctx) {
  // 整圈卡通風（neon-town.js）有自己的路面與護牆，原本的柏油、路緣、起跑線都不畫（起跑線就是青、桃紅方格的區域交界）
  if (ctx.townOn || ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn) return; // 海盜港（pirate-bay.js）、蘑菇精靈村（fairy-forest.js）、礦車遊樂園（mine-valley.js）也有自己的路面
  const { THREE, track, q, group } = ctx;
  const { half, corner } = trackInfo(track);
  const deco = track.theme.deco;
  const neon = deco === 'neon';
  const n = track.pts.length;
  const lay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const flat = () => [-1, -0.5, 0, 0.5, 1].map((k) => [k * half, 0.35, (k + 1) / 2]);
  const kit = photoKit(THREE, q);
  const usePhoto = Boolean(kit) && q.pbr;
  // 照片模式下底色改成平的中灰、不加程式顆粒，著色器再把照片乘上來
  const lines = usePhoto ? { ...LINES[deco], tint: [1, 1, 1] } : LINES[deco];
  const maps = roadMaps(THREE, q.tex, q.aniso, track.width / ROAD_TILE, lines, q.pbr, usePhoto, usePhoto && Boolean(roadRecipe(deco).wet), deco === 'lantern');
  // 霓虹路面像剛下過雨：粗糙度低、反射強
  // 貼圖在建好材質以後才指定（material() 會把參數轉成字串當快取的鍵）
  // 霓虹的路面是夜雨後的濕柏油：乾的地方只有一點點潤澤感（粗糙度由配方的 rough 再壓一次），
  // 真正的鏡面反光集中在積水處（photoRoadMaterial 的 wet 配方）
  // 環境反射（天空）壓低，積水才不會整片反出淡紫灰的天色、像路上鋪了一層霧；
  // 真正看得到的霓虹倒影是後製的畫面反射（post.js）畫出來的
  const lan = deco === 'lantern';
  const shine = { bumpScale: neon ? 0.7 : lan ? 0.8 : 2.2, roughness: neon ? 0.92 : 1, envMapIntensity: neon ? 0.85 : lan ? 0.4 : 0.8, ...lay };
  const asphalt = usePhoto
    // 路面的凹凸很淺（柏油顆粒、修補塊的落差），深度抓零點幾個世界單位就夠
    ? photoRoadMaterial(THREE, kit, deco, maps, track, shine, q.relief ? 0.6 : 0)
    : q.pbr
      ? Object.assign(material(ctx, 'asphalt', { own: true, vertexColors: false, ...shine }), { map: maps.color, roughnessMap: maps.data, bumpMap: maps.data })
      : new THREE.MeshLambertMaterial({ map: maps.color, ...lay });
  if (asphalt.bumpMap) safeBump(asphalt);
  // 夜市那一段（night-market.js）有自己的紫色路面，原本的柏油在這一段不畫
  const nm = (i) => ctx.nmOn && inNightMarket(track, i) && inNightMarket(track, i + 1);
  const road = new THREE.Mesh(ribbon(THREE, track, flat, { repeat: Math.round(track.length / ROAD_TILE), skip: nm }), asphalt);
  road.name = 'asphalt';
  group.add(road);

  // 彎道路緣：微微隆起的兩色水泥
  const stripes = tex.kerbStripes(THREE, ...KERBS[deco], q.aniso);
  const kerbMat = q.pbr ? Object.assign(material(ctx, 'painted', { own: true, vertexColors: false, roughness: 0.66 }), { map: stripes }) : new THREE.MeshLambertMaterial({ map: stripes });
  // 老街有自己的石板路緣（street-walk.js），不畫彎道的紅白路緣
  const grow = corner.map((c, i) => (track.pts[i].wall || inOldStreet(track, i) ? 0 : smooth(0.12, 0.45, Math.abs(c))));
  for (const side of [-1, 1]) {
    const geo = ribbon(THREE, track, (i) => {
      const k = grow[i];
      return [[side * (half - 2), 0.42, 0], [side * (half - 2 + 7 * k), 0.42 + 1.5 * k, 0.5], [side * (half - 2 + 13 * k), 0.2 * k, 1]];
    }, { skip: (i) => grow[i] < 0.03 && grow[(i + 1) % n] < 0.03, repeat: Math.round(n / 3) });
    group.add(new THREE.Mesh(geo, kerbMat));
  }

  // 起跑線：兩排格子，每格約 24 見方，路再寬格子也不會變大
  const s = track.pts[0];
  const rows = Math.round(track.width / 24);
  const start = new THREE.Mesh(new THREE.PlaneGeometry((track.width / rows) * 2, track.width), new THREE.MeshLambertMaterial({ map: tex.checker(THREE, 2, rows), ...lay, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  start.rotation.set(-Math.PI / 2, 0, -s.angle);
  start.position.set(s.x, s.z + 0.6, s.y);
  group.add(start);
}

const slopeAt = (track, i) => {
  const { pts, spacing } = track;
  const n = pts.length;
  return Math.atan2(pts[(i + 2) % n].z - pts[(i - 2 + n) % n].z, spacing * 4);
};

/** 點到線段的距離 */
function segmentDistance(px, py, ax, ay, bx, by) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** 加速板貼圖的大小與箭頭週期（像素）：邊長 128，兩個箭頭，頭尾相接沒有接縫 */
const PAD_MAP = { size: 128, period: 64, apex: 22, arm: 42, reach: 46, thick: 12, edge: 5 };

/**
 * 加速板貼圖上，貼圖座標 (x, y) 這一點落在哪裡：'arrow'（粗圓角的 V 形大箭頭，尖端朝 -x）、'edge'（上下兩道邊線）或 'base'。
 * 箭頭是兩條粗線加上圓頭圓角，用距離算出來，所以邊緣是平滑的圓弧，沒有鋸齒
 */
export function padPixel(x, y) {
  const { size, period, apex, arm, reach, thick, edge } = PAD_MAP;
  if (y < edge || y > size - edge) return 'edge';
  const mid = size / 2;
  const k = Math.round((x - apex) / period);
  for (const m of [k - 1, k, k + 1]) {
    const ax = apex + m * period;
    if (segmentDistance(x, y, ax, mid, ax + arm, mid - reach) < thick || segmentDistance(x, y, ax, mid, ax + arm, mid + reach) < thick) return 'arrow';
  }
  return 'base';
}

function buildPads({ THREE, track, clock, group, neon }) {
  if (!track.pads.length) return;
  // 往前流動的箭頭：128×128 的貼圖，每個像素取 4×4 個子樣本平均，圓弧的邊緣是平滑的
  // 夜景的加速板滾邊不能用純白：遠一點時整張貼圖被縮到只剩兩三個像素，
  // 上下兩道白邊會併成一條不受色調映射的白槓，看起來就是路面上浮著一塊發亮的白方塊
  const colors = { arrow: neon ? [120, 248, 238] : [255, 236, 110], base: neon ? [150, 26, 186] : [240, 96, 30], edge: neon ? [236, 110, 224] : [255, 255, 255] };
  const SUB = 4;
  const map = paint(THREE, PAD_MAP.size, PAD_MAP.size, (x, y) => {
    const sum = [0, 0, 0];
    for (let j = 0; j < SUB; j++) {
      for (let i = 0; i < SUB; i++) {
        const c = colors[padPixel(x + (i + 0.5) / SUB, y + (j + 0.5) / SUB)];
        for (let k = 0; k < 3; k++) sum[k] += c[k];
      }
    }
    return sum.map((v) => Math.round(v / (SUB * SUB)));
  });
  const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.fragmentShader = `uniform float uTime;\n${shader.fragmentShader}`.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vec2( vMapUv.x + uTime * 1.6, vMapUv.y ) );');
  };
  mat.customProgramCacheKey = () => 'pads';
  const list = track.pads.map(({ seg, lane }) => {
    const p = track.pts[seg];
    return { x: p.x + p.nx * lane, y: p.y + p.ny * lane, h: p.z + 0.9, rot: -p.angle, tilt: slopeAt(track, seg) };
  });
  const geo = new THREE.PlaneGeometry(PAD.length, PAD.width).rotateX(-Math.PI / 2);
  // 貼圖的箭頭尖端朝 -u，轉成朝車子前進的 +x
  geo.attributes.uv.array.forEach((v, k, a) => { if (k % 2 === 0) a[k] = 1 - v; });
  group.add(instances(THREE, geo, mat, list, { shadow: false, name: 'pads' }));
}

function buildJumps(ctx) {
  const { THREE, track, group, neon } = ctx;
  const stripes = ctx.lanternOn ? [0xffc533, 0x1f3a7a] : ctx.mineOn ? [0xffcf2e, 0x20386e] : ctx.fairyOn ? [0xffe66b, 0x8a5cf0] : ctx.pirateOn ? [0xffd23a, 0xff5a4d] : ctx.townOn ? [0xffd21f, 0xff3fa4] : neon ? [0xff3df5, 0x1c1e3a] : [0xffcf3a, 0x2b2b30];
  for (const { seg } of track.jumps) {
    const p = track.pts[seg];
    const w = track.width * 0.92;
    const wedge = new THREE.Shape();
    wedge.moveTo(-RAMP.length, 0);
    wedge.lineTo(0, 0);
    wedge.lineTo(0, RAMP.height);
    const parts = [];
    const cols = 12;
    for (let i = 0; i < cols; i++) {
      parts.push({ geo: new THREE.ExtrudeGeometry(wedge, { depth: w / cols, bevelEnabled: false }), at: [0, 0, -w / 2 + (i * w) / cols], color: stripes[i % 2] });
    }
    const m = new THREE.Mesh(mergeParts(THREE, parts), neon ? glowing(THREE) : material(ctx, 'painted'));
    m.position.set(p.x, p.z + 0.4, p.y);
    m.rotation.set(0, -p.angle, slopeAt(track, seg), 'YXZ');
    m.name = 'jump';
    m.receiveShadow = true;
    group.add(m);
  }
}

/** 一般道路用鍍鋅的 W 形鋼板護欄 [往外多少, 離地多高]；霓虹高架用紐澤西型混凝土護牆 */
const W_BEAM = [[0, 3.4], [1, 4.1], [1, 4.9], [0.35, 5.5], [1, 6.1], [1, 6.9], [0, 7.6]];
const W_BEAM_LOW = [[0, 3.4], [1, 4.5], [0.35, 5.5], [1, 6.5], [0, 7.6]];
const JERSEY = [[0, -2], [0, 0.8], [1.5, 2.6], [2.4, 8.6], [3.8, 8.6], [4.8, 2.6], [6.2, 0.8], [6.2, -2]];

/** 整圈兩側的護欄（橋和隧道有自己的欄杆），位置和引擎的碰撞共用 barriers() */
function buildBarriers(ctx) {
  // 整圈卡通風的護牆由 neon-town.js 與 night-market.js 畫（位置一樣照 barriers()）
  if (ctx.townOn || ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn) return;
  const { THREE, track, q, group } = ctx;
  const { pts, n } = track;
  const neon = track.theme.deco === 'neon';
  const fine = q.crowd === 1;
  const shape = neon ? JERSEY : fine ? W_BEAM : W_BEAM_LOW;
  const step = fine ? 1 : 2;
  const pos = [];
  const idx = [];
  const glowPos = [];
  const glowIdx = [];
  const glowCol = [];
  const hue = new THREE.Color();
  const posts = [];
  // 天燈山城的紅燈籠老街換成石欄杆（lantern-street.js 蓋），這段的鋼板與立柱跳過；碰撞位置不變
  const stone = oldStreetReady(THREE, track, fine) ? (i) => inOldStreet(track, i % n) : () => false;
  // 夜市那一段的護牆由 night-market.js 畫（位置一樣照 barriers()）
  const market = ctx.townOn ? () => true : ctx.nmOn ? (i) => inNightMarket(track, i % n) : () => false;
  const hidden = (i) => stone(i) || market(i);
  barriers(track).forEach((wall, at) => {
    const side = at ? 1 : -1;
    const spot = (i, out) => {
      const p = pts[i % n];
      const off = side * (wall[i % n] + out);
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      return { x, y, h: Math.max(p.z, Math.min(p.z + 6, groundHeight(track, x, y))) };
    };
    // 一條沿著護欄的帶子：每個取樣點一排頂點，相鄰兩排之間接成四邊形
    const strip = (profile, list, faces, hues) => {
      const base = list.length / 3;
      const rows = [];
      for (let i = 0; i <= n; i += step) {
        rows.push(i);
        for (const [o, y] of profile) {
          const s = spot(i, o);
          list.push(s.x, s.h + y, s.y);
          // 燈帶顏色沿路一段一段換（青、洋紅、暖黃），不是整條橋同一種青色
          if (hues) hues.push(...stripColor(THREE, i, hue).toArray());
        }
      }
      const w = profile.length;
      for (let r = 0; r + 1 < rows.length; r++) {
        const [a, b] = [pts[rows[r] % n], pts[rows[r + 1] % n]];
        if ((a.wall && b.wall) || (hidden(rows[r]) && hidden(rows[r + 1]))) continue;
        for (let k = 0; k + 1 < w; k++) {
          const v = base + r * w + k;
          faces.push(v, v + w, v + 1, v + 1, v + w, v + w + 1);
        }
      }
    };
    strip(shape, pos, idx);
    if (neon) strip([[2.1, 6.9], [2.16, 7.3]], glowPos, glowIdx, glowCol);
    const every = neon ? 8 : fine ? 2 : 6;
    for (let i = 0; i < n; i += every) {
      if (pts[i].wall || hidden(i)) continue;
      posts.push({ ...spot(i, neon ? 3.1 : 2), rot: -pts[i].angle + (side > 0 ? 0 : Math.PI) });
    }
  });
  const mesh = (p, f, mat, name, colors) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    if (colors?.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(f);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = name === 'barrier';
    m.receiveShadow = true;
    group.add(m);
  };
  const steel = { color: 0xc4c9ce, side: THREE.DoubleSide, vertexColors: false, roughness: 0.42, metalness: 0.7 };
  mesh(pos, idx, neon ? material(ctx, 'concrete', { color: 0x9a9cb0, side: THREE.DoubleSide, vertexColors: false }) : material(ctx, 'metal', steel), 'barrier');
  if (glowPos.length) mesh(glowPos, glowIdx, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }), 'barrier-glow', glowCol);
  // 立柱：H 型鋼加上隔離塊（霓虹是護牆頂上的反光標）
  const post = neon
    ? mergeParts(THREE, [{ geo: new THREE.BoxGeometry(1.6, 3, 1.2), at: [0, 9.8, 0], color: 0xffb13d }])
    : mergeParts(THREE, [
      { geo: new THREE.BoxGeometry(1.1, 11, 1.7), at: [0, 1.9, 0], color: 0xffffff },
      ...(fine ? [{ geo: new THREE.BoxGeometry(1.6, 2.6, 1.1), at: [0, 5.5, -1.3], color: 0xe8ebee }] : []),
    ]);
  group.add(instances(THREE, post, neon ? glowing(THREE) : material(ctx, 'metal', { roughness: 0.5, metalness: 0.7 }), posts, { name: 'barrier-posts', shadow: !neon }));
}

const BRIDGES = {
  water: { kind: 'suspension', deck: 0xd8d3c8, rail: 0xc8ccd0, tower: 0xb8432f, cable: 0xb8432f },
  trees: { kind: 'suspension', deck: 0xb7b0a2, rail: 0x9ca2a6, tower: 0xa49d90, cable: 0x55595e, towerModel: 'bridgetower-trees' },
  neon: { kind: 'viaduct', deck: 0x6a6c82, rail: 0x5c5e74, cap: 0x30f2ff, pier: 0x72748c, every: 14 },
  lantern: { kind: 'girder', deck: 0x9c9086, rail: 0xb03a2a, pier: 0x9c9086, every: 9 },
  valley: { kind: 'stone' },
};

/** 霓虹高架的燈帶顏色：照參考照片，整條橋不是同一種青色，而是一段青、一段洋紅、一段暖黃 */
const NEON_STRIP = [[0x30f2ff, 0xff46d2, 0xffb13d], 64];

/** 第 i 個取樣點該用哪個燈帶顏色（交界處淡入淡出，接起來不會有硬邊） */
function stripColor(THREE, i, out = new THREE.Color()) {
  const [list, every] = NEON_STRIP;
  const t = i / every;
  const k = Math.floor(t);
  const f = t - k;
  const blend = Math.min(1, Math.max(0, (f - 0.82) / 0.18));
  return out.set(list[((k % list.length) + list.length) % list.length])
    .lerp(new THREE.Color(list[((k + 1) % list.length + list.length) % list.length]), blend * blend * (3 - 2 * blend));
}

/** 高架橋混凝土的照片材質（三向投影的清水混凝土）；沒有照片材質時回傳 null */
function viaductConcrete(ctx) {
  const kit = photoKit(ctx.THREE, ctx.q);
  return photoRock(ctx, kit, {
    // 夜裡的高架只有月光和橋下的街燈照得到，亮度（gain）要壓得比白天的岩壁低很多，
    // 不然整條橋會變成畫面裡最亮的一道淺灰帶
    wall: 'cityconcrete', flat: 'cityconcrete', wallSize: 90, flatSize: 76,
    tint: [0.5, 0.52, 0.62], low: [1, 1, 1], high: [1, 1, 1], bump: 1.5, vertex: false, gain: 0.78,
  });
}

/**
 * 高架橋墩：基礎墩座、往上收的柱身、頂上外伸的帽梁與支承墊。
 * 比例照實景高架道路的單柱式橋墩抓，圓柱都用 24 面，近看才不會看到稜角
 */
function viaductPier(THREE, pt, x, y, base, tall, half, color, across = false) {
  const top = base + tall;
  const angle = pt.angle;
  // 帽梁原本的長邊是順著路走的（只有坡度很陡時才看得出來：梁頭會戳出橋面）；夜市那一段改成橫跨路面
  const cap = across ? -angle + Math.PI / 2 : -angle;
  const parts = [
    // 基礎：埋在地面的承台與一圈倒角
    { geo: new THREE.BoxGeometry(34, 7, 34), at: [x, base + 3.5, y], rot: [0, -angle, 0], color },
    { geo: new THREE.CylinderGeometry(13.5, 16.5, 6, 24), at: [x, base + 9, y], color },
    // 柱身：下粗上細，接近帽梁處再放大成喇叭口
    { geo: new THREE.CylinderGeometry(10.5, 13.5, tall - 24, 24), at: [x, base + 12 + (tall - 24) / 2, y], color },
    { geo: new THREE.CylinderGeometry(13.5, 10.5, 7, 24), at: [x, top - 8.5, y], color },
    // 帽梁：中間厚、兩端薄的外伸梁，下緣再收一階
    { geo: new THREE.BoxGeometry(half * 1.72, 7.5, 26), at: [x, top - 1.2, y], rot: [0, cap, 0], color },
    { geo: new THREE.BoxGeometry(half * 1.24, 5, 26), at: [x, top - 7.4, y], rot: [0, cap, 0], color },
  ];
  // 支承墊：帽梁上四塊，橋面就落在上面（橫向沿路面法線、縱向沿前進方向），另外合併成深色的一組
  const pads = [];
  for (const u of [-0.72, -0.26, 0.26, 0.72]) {
    for (const v of [-7.5, 7.5]) {
      const ax = pt.nx * u * half - pt.ny * v;
      const az = pt.ny * u * half + pt.nx * v;
      pads.push({ geo: new THREE.BoxGeometry(9, 3.4, 9), at: [x + ax, top + 3.9, y + az], rot: [0, -angle, 0], color: 0x3a3c44 });
    }
  }
  return { parts, pads };
}

/** 把幾條帶子（ribbon 做出來的索引幾何，欄位一樣）接成一個 */
function mergeRibbons(THREE, list) {
  const out = new THREE.BufferGeometry();
  const names = Object.keys(list[0].attributes);
  for (const name of names) {
    const size = list[0].attributes[name].itemSize;
    const data = new Float32Array(list.reduce((sum, g) => sum + g.attributes[name].array.length, 0));
    let at = 0;
    for (const g of list) {
      data.set(g.attributes[name].array, at);
      at += g.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index = [];
  let base = 0;
  for (const g of list) {
    for (const i of g.index.array) index.push(base + i);
    base += g.attributes.position.count;
  }
  out.setIndex(index);
  return out;
}

function buildBridges(ctx) {
  if (ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn) return; // 海盜港、蘑菇精靈村的吊橋、礦車遊樂園的木桁架橋由 pirate-bay.js、fairy-forest.js、mine-valley.js 畫
  const { THREE, track, group } = ctx;
  const { half } = trackInfo(track);
  const look = BRIDGES[track.theme.deco];
  const add = (geo, mat, name) => {
    const m = geo.isInstancedMesh ? geo : new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = name;
    group.add(m);
    return m;
  };
  for (const range of track.bridges) {
    if (look.kind === 'stone') {
      stoneBridge(ctx, range, add);
      continue;
    }
    let concrete = null;
    const railMat = ctx.townOn ? null : material(ctx, 'painted', { color: look.rail, side: THREE.DoubleSide, vertexColors: false });
    // 整圈卡通風：橋面、護牆與燈帶由 neon-town.js 畫，這裡只留橋墩
    if (!ctx.townOn) {
      const e = half + 9;
      // 高架橋用照片的清水混凝土（三向投影），載不到照片材質時退回程式算的混凝土
      const photoDeck = look.kind === 'viaduct' ? (ctx.viaductMat ??= viaductConcrete(ctx)) : null;
      concrete = photoDeck ?? material(ctx, 'concrete', { color: look.deck, side: THREE.DoubleSide, vertexColors: false });
      // 夜市那一段的橋面、護牆與燈帶由 night-market.js 畫（深紫、青光帶），這裡跳過
      const nm = (i) => ctx.townOn || (ctx.nmOn && inNightMarket(track, i) && inNightMarket(track, i + 1));
      // 高架道路的橋面、兩側護牆同一種材質，燈帶都是同一種不受光的材質：各併成一個網格（繪圖呼叫從九次變兩次）
      const solid = [ribbon(THREE, track, () => [[-half + 2, 0.1], [-e, 0.1], [-e, -13], [-e * 0.6, -17], [e * 0.6, -17], [e, -13], [e, 0.1], [half - 2, 0.1]], { range, skip: nm })];
      const lights = [];
      if (look.kind !== 'viaduct') add(solid.pop(), concrete, 'bridge');
      const stripMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
      const stripHue = (i) => stripColor(THREE, i);
      for (const side of [-1, 1]) {
        const x = side * (half + 4);
        if (look.kind === 'viaduct') {
          // 高架道路：實心護牆，頂上一條燈帶；燈帶顏色沿橋一段一段換（青、洋紅、暖黃）
          solid.push(ribbon(THREE, track, () => [[x, 0], [x, 11]], { range, skip: nm }));
          lights.push(ribbon(THREE, track, () => [[x - 1.6, 11], [x + 1.6, 12.4]], { range, color: stripHue, skip: nm }));
          // 橋底的燈帶：外緣腹板下方一條，另一條藏在斜底板的折線上，從橋下抬頭就看得到
          const out = side * (e + 0.3);
          lights.push(ribbon(THREE, track, () => [[out, -4.2], [out, -6.4]], { range, color: stripHue, skip: nm }));
          lights.push(ribbon(THREE, track, () => [[side * (e - 1.2), -13.4], [side * (e - 3.4), -14.8]], { range, color: stripHue, skip: nm }));
        } else {
          // 看得到風景的橋：矮矮的混凝土緣石加上兩道鋼管扶手
          add(ribbon(THREE, track, () => [[x - side * 1.5, 0], [x - side * 1.5, 3], [x + side * 1.5, 3], [x + side * 1.5, 0]], { range }), concrete, 'rail');
          for (const y of [6.6, 10]) add(ribbon(THREE, track, () => [[x, y], [x, y + 0.9]], { range }), railMat, 'rail');
        }
      }
      if (look.kind === 'viaduct') {
        add(mergeRibbons(THREE, solid), concrete, 'bridge');
        // 燈帶原本分叫 rail 與 bridge-glow，併起來統一叫 rail（測試與截圖工具認這個名字）
        add(mergeRibbons(THREE, lights), stripMat(), 'rail');
      }
    }
    const posts = [];
    const piers = [];
    const nmPiers = [];
    const townPiers = [];
    const pads = [];
    for (let i = range.from; i <= range.to; i++) {
      const p = track.pts[i % track.n];
      if (look.kind !== 'viaduct') for (const side of [-1, 1]) posts.push({ x: p.x + p.nx * side * (half + 4), y: p.y + p.ny * side * (half + 4), h: p.z + 3, rot: -p.angle });
      if (!look.every || (i - range.from) % look.every !== Math.floor(look.every / 2)) continue;
      for (const side of look.kind === 'viaduct' ? [0] : [-0.7, 0.7]) {
        const x = p.x + p.nx * side * half;
        const y = p.y + p.ny * side * half;
        const base = groundHeight(track, x, y) - 6;
        const tall = p.z - 14 - base;
        // 橋墩不能落在底下的路上
        if (tall < 14 || groundDistance(track, x, y).d < half + 38) continue;
        if (look.kind === 'viaduct') {
          const inMarket = ctx.nmOn && inNightMarket(track, i);
          // 整圈卡通風：橋墩是各區的底色，不放支承墊；夜市那一段維持深紫
          const color = ctx.townOn ? zoneOf(track, i).road : inMarket ? 0x4a22a0 : look.pier;
          const built = viaductPier(THREE, p, x, y, base, tall, half, color, inMarket || ctx.townOn);
          (inMarket ? nmPiers : ctx.townOn ? townPiers : piers).push(...built.parts);
          if (!ctx.townOn) pads.push(...built.pads);
        } else piers.push({ geo: new THREE.CylinderGeometry(6, 8, tall, 12), at: [x, base + tall / 2, y], color: look.pier });
      }
    }
    if (posts.length) add(instances(THREE, new THREE.BoxGeometry(0.9, 8, 0.9).translate(0, 4, 0), railMat, posts), null, 'posts');
    if (piers.length) add(mergeParts(THREE, piers), look.kind === 'viaduct' ? concrete : material(ctx, 'concrete'), 'piers');
    // 夜市那一段的橋墩（深紫）交給 night-market.js 併進它的網格，少一次繪圖呼叫
    ctx.nmPiers = nmPiers;
    ctx.townPiers = townPiers;
    if (pads.length) add(mergeParts(THREE, pads), material(ctx, 'metal', { roughness: 0.6, metalness: 0.4 }), 'pier-pads');
    if (look.kind === 'suspension') suspension(ctx, range, half, look);
  }
}

/**
 * 峽谷的石拱橋：三個半圓拱跨過河谷，砂岩砌的拱肩牆一路接到矮護牆，橋墩前後有分水尖
 */
function stoneBridge(ctx, range, add) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const e = half + 10;
  const span = range.to - range.from;
  const arches = 3;
  const spring = WATER_LEVEL - 3;
  const low = Math.min(...pts.slice(range.from, range.to + 1).map((p) => p.z));
  const rise = low - 9 - spring;
  const intrados = (i) => {
    const t = ((i - range.from) / span) * arches;
    const f = t - Math.floor(t);
    return spring + rise * Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2));
  };
  const bottom = (i, side) => {
    const p = pts[i % n];
    const g = groundHeight(track, p.x + p.nx * side * e, p.y + p.ny * side * e);
    return Math.max(intrados(i), Math.min(p.z - 4, g - 4)) - p.z;
  };
  const tone = (i, k) => sRGB(THREE, strataColor(pts[i].x, pts[i].y, k * 7 + i * 0.3)).multiplyScalar(0.85 + rand(i * 9 + k, 561) * 0.2);
  const stone = material(ctx, 'stone', { side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    // 由路緣往外：矮護牆的內面、頂上的壓頂石、外面一路往下的拱肩牆
    const o = (v) => side * v;
    add(ribbon(THREE, track, (i) => [[o(half + 2), 0], [o(half + 2), 9], [o(half + 1.2), 9.4], [o(half + 1.2), 10.6], [o(e + 0.8), 10.6], [o(e + 0.8), 9.4], [o(e), 9], [o(e), bottom(i, side)]], { range, color: tone }), stone, 'bridge');
  }
  add(ribbon(THREE, track, (i) => [[-e, bottom(i, -1)], [0, (bottom(i, -1) + bottom(i, 1)) / 2 - 0.5], [e, bottom(i, 1)]], { range, color: tone }), stone, 'bridge-soffit');
  add(ribbon(THREE, track, () => [[-half - 2, 0.1], [half + 2, 0.1]], { range, color: () => 0x8c7e70 }), stone, 'bridge-deck');
  // 橋墩：兩拱之間，從河底到拱腳，上下游各有一個分水尖
  const piers = [];
  for (let k = 1; k < arches; k++) {
    const i = Math.round(range.from + (span * k) / arches);
    const p = pts[i % n];
    const bed = groundHeight(track, p.x, p.y) - 6;
    const top = spring + rise * 0.42;
    const tall = top - bed;
    if (tall < 4) continue;
    const turn = [0, -p.angle, 0];
    piers.push({ geo: new THREE.BoxGeometry(12, tall, e * 2), at: [p.x, bed + tall / 2, p.y], rot: turn, color: 0xa86a48 });
    for (const s of [-1, 1]) {
      piers.push({ geo: new THREE.CylinderGeometry(0.01, 8.5, tall, 4, 1).rotateY(Math.PI / 4).scale(0.85, 1, 1.25), at: [p.x + p.nx * s * e, bed + tall / 2, p.y + p.ny * s * e], rot: turn, color: 0x9c6040 });
    }
  }
  if (piers.length) add(mergeParts(THREE, piers), material(ctx, 'stone'), 'piers');
}

/** 吊橋的塔：兩根往上收的塔柱，上方兩道橫樑、橋面下一道 */
function pylon(THREE, reach, high, deep, color) {
  const parts = [];
  for (const s of [-1, 1]) {
    parts.push({ geo: new THREE.CylinderGeometry(4.2, 6.8, high + deep, 4).rotateY(Math.PI / 4), at: [0, (high - deep) / 2, s * reach], scale: [1, 1, 1.3], color });
    parts.push({ geo: new THREE.BoxGeometry(8, 3, 10), at: [0, high + 1.5, s * reach], color });
  }
  for (const [y, h] of [[high * 0.84, 6], [high - 4, 5], [-12, 7]]) parts.push({ geo: new THREE.BoxGeometry(5.5, h, reach * 2), at: [0, y, 0], color });
  return parts;
}

/** 用模型當塔時，橋面以下仍由程式產生：墩柱從地基立到橋面上方一點，加橋面下的橫樑 */
function pylonFoot(THREE, reach, deep, color) {
  const parts = [];
  for (const s of [-1, 1]) parts.push({ geo: new THREE.CylinderGeometry(6.2, 7.6, deep + 8, 4).rotateY(Math.PI / 4), at: [0, (8 - deep) / 2, s * reach], scale: [1, 1, 1.3], color });
  parts.push({ geo: new THREE.BoxGeometry(5.5, 7, reach * 2), at: [0, -12, 0], color });
  return parts;
}

/** 吊橋：兩端立塔，主纜用拋物線垂下來 */
function suspension(ctx, range, half, look) {
  const { THREE, track, group } = ctx;
  const parts = [];
  const span = range.to - range.from;
  const towers = [0.2, 0.8].map((k) => Math.round(range.from + span * k));
  const high = 104;
  const tower = look.towerModel && ctx.q?.crowd === 1 && sceneryKit(THREE, look.towerModel);
  const modelTowers = [];
  for (const i of towers) {
    const p = track.pts[i % track.n];
    const base = Math.min(...[-1, 1].map((side) => Math.min(p.z - 20, groundHeight(track, p.x + p.nx * side * (half + 14), p.y + p.ny * side * (half + 14)) - 5)));
    if (tower) {
      // Blender 的塔：橋面以上整座換成模型，橋面下只留墩柱與下橫樑（高度跟著地形）
      parts.push({ geo: mergeParts(THREE, pylonFoot(THREE, half + 14, p.z - base, look.tower)), at: [p.x, p.z, p.y], rot: [0, -p.angle, 0] });
      modelTowers.push({ x: p.x, y: p.y, h: p.z, rot: -p.angle });
    } else {
      parts.push({ geo: mergeParts(THREE, pylon(THREE, half + 14, high, p.z - base, look.tower)), at: [p.x, p.z, p.y], rot: [0, -p.angle, 0] });
    }
  }
  const sag = (i) => {
    const k = (i - towers[0]) / (towers[1] - towers[0]);
    if (k >= 0 && k <= 1) return 18 + (high - 22) * (2 * k - 1) ** 2;
    const out = k < 0 ? (i - range.from) / Math.max(1, towers[0] - range.from) : (range.to - i) / Math.max(1, range.to - towers[1]);
    return lerp(6, high - 4, Math.max(0, out));
  };
  for (const side of [-1, 1]) {
    const at = (i) => {
      const p = track.pts[i % track.n];
      return new THREE.Vector3(p.x + p.nx * side * (half + 14), p.z + sag(i), p.y + p.ny * side * (half + 14));
    };
    for (let i = range.from; i < range.to; i++) {
      const a = at(i);
      const b = at(i + 1);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dir = b.clone().sub(a);
      const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
      parts.push({ geo: new THREE.CylinderGeometry(1.4, 1.4, dir.length() + 0.6, 6), at: mid.toArray(), rot: [turn.x, turn.y, turn.z], color: look.cable });
      const p = track.pts[i % track.n];
      const h = a.y - p.z - 4;
      if (h > 3) parts.push({ geo: new THREE.CylinderGeometry(0.35, 0.35, h, 4), at: [a.x, p.z + 4 + h / 2, a.z], color: 0x3a3d40 });
    }
  }
  // 塔頂的橫樑跨在路上，太靠近鏡頭時變透明
  if (modelTowers.length) place(ctx, tower, modelTowers, { name: 'bridge-tower', fade: true });
  const m = new THREE.Mesh(mergeParts(THREE, parts), fadeNear(material(ctx, 'painted', { own: true })));
  m.castShadow = true;
  m.name = 'suspension';
  group.add(m);
}

/** 拱形橫切面 */
function arch(w, wall, top, segs = 12) {
  const out = [[-w, -1]];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    out.push([-Math.cos(a) * w, wall + Math.sin(a) * (top - wall)]);
  }
  out.push([w, -1]);
  return out;
}

const HEIGHT = 84;
/** 拱頂在某個橫向位置的高度 */
const archTop = (w, x) => 28 + Math.sqrt(Math.max(0, 1 - (x / w) ** 2)) * (HEIGHT - 28);

function hoop(THREE, w, r) {
  const curve = new THREE.CatmullRomCurve3(arch(w, 28, HEIGHT - 2).map(([z, y]) => new THREE.Vector3(0, y, z)));
  return new THREE.TubeGeometry(curve, 26, r, 5);
}

/**
 * 山洞的洞口：一片凹凸不平的岩壁，從洞口往外隆起，中間挖出拱形的洞
 * dir 是往洞外的方向（入口 -1、出口 +1）
 */
function caveMouth(THREE, track, i, { w, wide, hill, dir, rock }) {
  const p = track.pts[i];
  const cols = 30;
  const rows = 20;
  const hole = w + 2;
  const pos = [];
  const col = [];
  const inside = [];
  const c = new THREE.Color();
  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  for (let r = 0; r <= rows; r++) {
    for (let k = 0; k <= cols; k++) {
      const o = -wide + (k / cols) * wide * 2;
      let y = lerp(-30, hill(i, o), r / rows);
      const open = Math.abs(o) < hole && y < archTop(hole, o);
      if (open) y = archTop(hole, o);
      // 離洞口越遠越往外凸，洞口邊緣剛好接上洞裡的岩壁
      const edge = Math.abs(o) < hole ? y - archTop(hole, o) : Math.abs(o) - hole;
      const bulge = (0.25 + fbm(o / 46, y / 46, 3, 97 + i)) * 26 * smooth(0, 40, edge);
      const x = p.x + p.nx * o + cos * bulge * dir;
      const z = p.y + p.ny * o + sin * bulge * dir;
      pos.push(x, p.z + y, z);
      c.copy(rock(x, z, p.z + y)).multiplyScalar(0.8 + rand(r * 41 + k, 98 + i) * 0.3);
      col.push(c.r, c.g, c.b);
      inside.push(open);
    }
  }
  const idx = [];
  const w1 = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const a = r * w1 + k;
      for (const tri of [[a, a + 1, a + w1], [a + 1, a + w1 + 1, a + w1]]) if (!tri.every((v) => inside[v])) idx.push(...tri);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** 洞口周圍堆著的岩塊 */
function portalRocks(THREE, track, i, { w, wide, hill, cave, rock }) {
  const p = track.pts[i];
  const parts = [];
  for (let k = 0; k < (cave ? 90 : 60); k++) {
    const x = (rand(k, 111 + i) - 0.5) * 2 * (wide - 20);
    const y = rand(k, 112 + i) ** 1.6 * hill(i, x);
    if (Math.abs(x) < w + 16 && y < 28 + Math.sqrt(Math.max(0, 1 - (x / (w + 16)) ** 2)) * (HEIGHT - 12)) continue;
    const size = 6 + rand(k, 113) * 14;
    const wx = p.x + p.nx * x;
    const wz = p.y + p.ny * x;
    parts.push({ geo: new THREE.DodecahedronGeometry(size, 0), rot: [k, k * 2, k * 3], scale: [1.2, 0.8, 1], at: [wx, p.z + y, wz], color: rock(wx, wz, p.z + y).getHex() });
  }
  return parts;
}

/** 六角晶柱：柱身加上尖頭，底部在原點 */
function crystal(THREE, r, len) {
  const body = new THREE.CylinderGeometry(r, r * 0.9, len * 0.7, 6).translate(0, len * 0.35, 0);
  const tip = new THREE.ConeGeometry(r, len * 0.3, 6).translate(0, len * 0.85, 0);
  return mergeParts(THREE, [{ geo: body }, { geo: tip }]);
}

/** 依每個面朝向給不同亮度（發光材質沒有光影，靠這個看出晶體的面） */
function facets(THREE, geo) {
  const n = geo.attributes.normal;
  const col = [];
  for (let i = 0; i < n.count; i += 3) {
    const k = 0.55 + 0.45 * Math.abs(n.getX(i) * 0.6 + n.getY(i) * 0.7 + n.getZ(i) * 0.4);
    for (let j = 0; j < 3; j++) col.push(k, k, k);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** 長山洞裡的鐘乳石、發光礦石、從洞頂裂縫灑下來的光柱 */
function caveInterior(ctx, range, w, add) {
  const { THREE, track, group } = ctx;
  const { half } = trackInfo(track);
  const { pts } = track;
  const inner = w + 4;
  // 鐘乳石：尖端都在鏡頭高度（56）以上，不會擋路
  const drips = [];
  for (let i = range.from + 3; i < range.to - 3; i++) {
    for (let k = 0; k < 5; k++) {
      const x = (rand(i * 5 + k, 571) - 0.5) * 2 * (inner - 6);
      const roof = archTop(inner, x);
      const len = Math.min(5 + rand(i * 5 + k, 572) ** 2 * 26, roof - 72);
      if (len < 4) continue;
      const p = pts[i];
      drips.push({ x: p.x + p.nx * x, y: p.y + p.ny * x, h: p.z + roof + 2, rot: rand(i, 573) * 6, size: len / 10, wide: 0.6 + rand(i * 5 + k, 574) * 0.5 });
    }
  }
  // ConeGeometry 尖端朝上，翻過來以後尖端朝下、底部在 y = 0
  const cone = mergeParts(THREE, [[0, 0, 1.7, 10], [2.4, 0.8, 1, 6], [-1.8, -1, 0.8, 4.5], [0.6, -2.2, 0.6, 3]].map(([x, z, r, len]) => (
    { geo: new THREE.ConeGeometry(r, len, 6, 2).translate(0, -len / 2, 0).rotateX(Math.PI), at: [x, -len, z], color: 0x7a5440, shade: (_, y) => 0.75 + Math.max(0, y + 10) * 0.025 }
  )));
  add(instances(THREE, cone, material(ctx, 'rock'), drips, { name: 'stalactites', shadow: false, color: (d, i) => pick([0xffffff, 0xe8d8c8, 0xd8c0a8], rand(i, 575)) }), null, 'stalactites');

  // 牆上的發光礦脈
  // 一小簇從岩縫長出來的六角晶柱，每個面亮度不同才看得出立體
  const ore = mergeParts(THREE, [0, 1, 2, 3, 4].map((k) => ({
    geo: facets(THREE, crystal(THREE, 1.3 - k * 0.15, 5.5 - k * 0.6)), at: [Math.cos(k * 2.4) * 1.8, 0, Math.sin(k * 2.4) * 1], rot: [Math.sin(k * 1.9) * 0.55, 0, Math.cos(k * 1.9) * 0.55],
  })));
  const veins = [];
  const glows = [];
  for (let i = range.from + 2; i < range.to - 2; i += 2) {
    for (const side of [-1, 1]) {
      const k = rand(i * 2 + (side > 0 ? 1 : 0), 581);
      if (k > 0.55) continue;
      const p = pts[i];
      // 直立的牆腳或拱頂的弧面上
      const y = 10 + rand(i, 582 + side) * 30;
      const off = side * inner * (y > 28 ? Math.sqrt(1 - ((y - 28) / (HEIGHT + 4 - 28)) ** 2) : 1);
      const tone = rand(i, 583);
      veins.push({ x: p.x + p.nx * off, y: p.y + p.ny * off, h: p.z + y, rot: -p.angle, tiltX: -side * 1.1, size: 0.8 + k * 0.8, k: tone });
      glows.push({ x: p.x + p.nx * side * (half - 4), y: p.y + p.ny * side * (half - 4), h: p.z + 1.2, size: 46, k: tone });
    }
  }
  const glowTone = (g) => pick([0xffb347, 0x4fe3c1, 0xffd27a, 0x6fd6ff], g.k);
  add(instances(THREE, ore, glowing(THREE), veins, { color: glowTone, shadow: false }), null, 'ore');
  const spill = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), glows, { color: glowTone, shadow: false });
  spill.renderOrder = 2;
  spill.name = 'ore-glow';
  group.add(spill);

  // 洞頂的裂縫和灑下來的光柱（往太陽的反方向斜）
  const sun = ctx.mood.sun;
  const shafts = [];
  for (let i = range.from + 9; i < range.to - 6; i += 11) {
    const p = pts[i];
    const x = (rand(i, 591) - 0.5) * half * 0.9;
    shafts.push({ x: p.x + p.nx * x, y: p.y + p.ny * x, h: p.z + archTop(inner, x) + 4, rot: Math.atan2(sun[0], sun[2]), tiltX: -0.22, size: 1, wide: 0.8 + rand(i, 592) * 0.5 });
  }
  const tall = HEIGHT + 4;
  const beam = new THREE.CylinderGeometry(5, 19, tall, 14, 1, true).translate(0, -tall / 2, 0);
  const shade = [];
  const bp = beam.attributes.position;
  for (let k = 0; k < bp.count; k++) {
    const t = smooth(-tall, 0, bp.getY(k));
    shade.push(t, t * 0.93, t * 0.8);
  }
  beam.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  const beamMat = fadeNear(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  // 光柱的側邊慢慢變淡，看起來才像光而不是一根管子
  chain(beamMat, 'soft-beam', (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vEdge;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec3 side = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * vec3(normal.x, 0.0, normal.z));
        vEdge = pow(abs(dot(side, normalize(vec3(mvPosition.x, 0.0, mvPosition.z)))), 2.5);`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vEdge;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vEdge;');
  });
  const rays = add(instances(THREE, beam, beamMat, shafts, { shadow: false }), null, 'light-shafts');
  rays.renderOrder = 3;
  // 洞頂透光的小破口
  const crack = mergeParts(THREE, [{ geo: new THREE.DodecahedronGeometry(4, 0), at: [0, -4, 0], scale: [1.6, 0.25, 0.8], color: 0xffe9c0 }]);
  add(instances(THREE, crack, glowing(THREE), shafts, { shadow: false }), null, 'roof-cracks');
  // 光斑跟著路面的坡度傾斜，才不會一半埋進柏油
  const pools = shafts.map((s) => {
    const { index } = trackDistance(track, s.x, s.y);
    const [a, b] = [pts[index - 2], pts[index + 2]];
    return { ...s, h: groundOf(track, s) + 1, rot: -pts[index].angle, tiltX: 0, tilt: Math.atan2(b.z - a.z, Math.hypot(b.x - a.x, b.y - a.y)), size: 44, wide: 1 };
  });
  const pool = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), color: 0xffe2b0, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), pools, { shadow: false });
  pool.renderOrder = 2;
  pool.name = 'light-pools';
  group.add(pool);
}

/** 洞裡某個位置的路面高度 */
const groundOf = (track, s) => trackDistance(track, s.x, s.y).z;

function buildTunnels(ctx) {
  const { THREE, track, group, tick } = ctx;
  const { half } = trackInfo(track);
  const valley = track.theme.deco === 'valley';
  const w = half + 7;
  const longest = Math.max(...track.tunnels.map((t) => t.to - t.from));
  for (const range of track.tunnels) {
    const { kind } = range;
    const along = (every, from = 0) => {
      const list = [];
      for (let i = range.from + from; i <= range.to; i += every) {
        const p = track.pts[i];
        list.push({ x: p.x, y: p.y, h: p.z, rot: -p.angle, id: i });
      }
      return list;
    };
    const add = (geo, mat, name, shadow = false) => {
      const m = geo.isInstancedMesh ? geo : new THREE.Mesh(geo, mat);
      m.name = name;
      if (shadow) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      group.add(m);
      return m;
    };
    if (kind === 'light') {
      const colors = [0xff3df5, 0x30f2ff, 0xffa63d, 0x8d6bff];
      add(instances(THREE, hoop(THREE, w, 2.1), new THREE.MeshBasicMaterial({ toneMapped: false }), along(4), { color: (p, i) => colors[i % 4], shadow: false }), null, 'tunnel');
      add(ribbon(THREE, track, () => arch(w + 3, 28, HEIGHT), { range }), new THREE.MeshLambertMaterial({ color: 0x1d2046, side: THREE.DoubleSide, transparent: true, opacity: 0.72 }), 'tunnel-roof');
      continue;
    }
    if (kind === 'glass') {
      add(ribbon(THREE, track, () => arch(w, 28, HEIGHT), { range }), new THREE.MeshLambertMaterial({ color: 0xa8ecff, emissive: 0x1a6f8c, side: THREE.DoubleSide, transparent: true, opacity: 0.2, depthWrite: false }), 'tunnel').renderOrder = 4;
      add(instances(THREE, hoop(THREE, w, 1.8), material(ctx, 'metal', { color: 0xe8eef2, emissive: 0x2a4a58 }), along(6), { shadow: false }), null, 'tunnel-ribs');
      continue;
    }
    // 山洞與石砌隧道：內壁、上面的山、兩端的洞口
    const cave = kind === 'cave';
    const grey = [0x6d6a80, 0x5c5a72, 0x7a7590].map((c) => new THREE.Color(c));
    const dusk = new THREE.Color(0x2a221c);
    /** 岩石的顏色：峽谷是一層層的砂岩，森林是灰紫色的岩洞 */
    const rock = (x, y, h) => (valley ? sRGB(THREE, strataColor(x, y, h)) : pick(grey, rand(Math.round(x * 3 + y * 7 + h), 92)).clone());
    // 洞壁凹凸：連續的雜訊，看起來像被水侵蝕過的岩面
    const bumps = (i, k) => (cave ? (fbm(i / 3.2, k / 1.4, 3, 91) - 0.5) * 22 : 0);
    const shape = arch(w + 4, 28, HEIGHT + 4, 14);
    const inner = ribbon(THREE, track, (i) => shape.map(([x, y], k) => [x + (y > 0 ? bumps(i, k) : 0), y + (y > 30 ? bumps(i, k + 50) : 0)]), {
      range,
      color: (i, k) => {
        const p = track.pts[i];
        if (!cave) return (i + k) % 2 ? 0x9a8a7c : 0x8a7a6c;
        return valley ? rock(p.x, p.y, p.z + shape[k][1]).lerp(dusk, 0.35).multiplyScalar(0.5 + rand(i * 17 + k, 92) * 0.12) : rock(p.x, p.y, p.z);
      },
    });
    add(inner, material(ctx, cave ? 'rock' : 'stone', { side: THREE.DoubleSide, flatShading: cave && !valley, emissive: cave ? (valley ? 0x100806 : 0x15152a) : 0x1a1410 }), 'tunnel', true);
    const wide = half + 150;
    const roof = [];
    for (let k = 0; k <= 14; k++) roof.push(-wide + (k / 14) * wide * 2);
    const hill = (i, off) => {
      const p = track.pts[i];
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      // 峽谷的山洞上面就是完整的山壁
      const crest = Math.max(p.z + HEIGHT + 16 + fbm(x / 60, y / 60, 3, 93) * 26, valley ? naturalHeight(track, x, y) - 2 : -Infinity);
      return lerp(crest, naturalHeight(track, x, y) - 2, smooth(half + 24, wide, Math.abs(off))) - p.z;
    };
    const grass = [0x5d7a3a, 0x6f8a44, 0x7d7b75].map((c) => new THREE.Color(c));
    const hillTone = (i, k) => {
      const p = track.pts[i];
      const o = roof[k];
      return valley ? rock(p.x + p.nx * o, p.y + p.ny * o, p.z + hill(i, o)) : cave ? pick(grass, rand(i * 7 + k, 94)) : pick([0x4d7a45, 0x5f8a4c, 0x7a7a58], rand(i * 7 + k, 94));
    };
    add(ribbon(THREE, track, (i) => roof.map((o) => [o, hill(i, o)]), { range, color: hillTone }), material(ctx, 'rock', { side: THREE.DoubleSide }), 'tunnel-hill', true);
    for (const [i, dir] of [[range.from, -1], [range.to, 1]]) {
      const p = track.pts[i];
      if (cave) {
        add(caveMouth(THREE, track, i, { w, wide, hill, dir, rock }), material(ctx, 'rock', { side: THREE.DoubleSide }), 'portal', true);
        continue;
      }
      // 石砌的洞門：整面石牆加上一圈拱石
      const face = new THREE.Shape();
      face.moveTo(-wide, -40);
      roof.forEach((o) => face.lineTo(o, hill(i, o)));
      face.lineTo(wide, -40);
      face.closePath();
      const hole = new THREE.Path();
      arch(w + 2, 28, HEIGHT + 2).forEach(([x, y], k) => (k ? hole.lineTo(x, y) : hole.moveTo(x, y)));
      hole.closePath();
      face.holes.push(hole);
      const ring = new THREE.Shape();
      arch(w + 14, 28, HEIGHT + 14).forEach(([x, y], k) => (k ? ring.lineTo(x, y) : ring.moveTo(x, y)));
      ring.holes.push(hole);
      const wallMesh = add(new THREE.ShapeGeometry(face).rotateY(-Math.PI / 2), material(ctx, 'stone', { color: 0x9a8676, side: THREE.DoubleSide, vertexColors: false }), 'portal', true);
      const rim = add(new THREE.ExtrudeGeometry(ring, { depth: 8, bevelEnabled: false }).translate(0, 0, -4).rotateY(-Math.PI / 2), material(ctx, 'stone', { color: 0xc8b8a0, vertexColors: false }), 'portal-rim', true);
      for (const m of [wallMesh, rim]) {
        m.position.set(p.x, p.z, p.y);
        m.rotation.y = -p.angle;
      }
    }
    add(mergeParts(THREE, [range.from, range.to].flatMap((i) => portalRocks(THREE, track, i, { w, wide, hill, cave, rock }))), material(ctx, 'rock'), 'portal-trim', true);
    if (cave && valley && range.to - range.from === longest) caveInterior(ctx, range, w, add);
    else if (cave && !valley) {
      // 發光水晶
      const gem = mergeParts(THREE, [0, 1, 2, 3].map((k) => ({
        geo: new THREE.CylinderGeometry(0, 2.6 - k * 0.3, 20 - k * 3, 5), at: [(k - 1.5) * 3.4, 8 - k, (k % 2) * 3], rot: [k % 2 ? 0.3 : -0.2, 0, (1.5 - k) * 0.32], color: 0xffffff, shade: (x, y) => 0.55 + Math.max(0, y) / 28,
      })));
      const gems = along(3).flatMap((g) => [-1, 1].map((side) => {
        const p = track.pts[g.id];
        const k = rand(g.id * 2 + (side > 0 ? 1 : 0), 95);
        return { ...g, x: p.x + p.nx * side * (half + 3), y: p.y + p.ny * side * (half + 3), h: p.z - 1 + (k > 0.6 ? 20 : 0), rot: k * 6, tiltX: 0, size: 0.8 + k * 0.9, k };
      }));
      add(instances(THREE, gem, glowing(THREE), gems, { color: (g) => pick([0x59e0ff, 0xb48bff, 0x7dffc4, 0xff8be0], g.k), shadow: false }), null, 'crystals');
      const lights = gems.map((g) => ({ ...g, h: track.pts[g.id].z + 1.4, size: 70 }));
      const spill = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), lights, { color: (g) => pick([0x59e0ff, 0xb48bff, 0x7dffc4, 0xff8be0], g.k), shadow: false });
      spill.renderOrder = 2;
      group.add(spill);
    } else if (!cave) {
      const lamps = along(4).flatMap((g) => [-1, 1].map((side) => {
        const p = track.pts[g.id];
        return { x: p.x + p.nx * side * (half + 1), y: p.y + p.ny * side * (half + 1), h: p.z + 40, size: 0.8 };
      }));
      add(instances(THREE, ctx.lanternGeo, glowing(THREE), lamps, { shadow: false }), null, 'tunnel-lanterns');
    }
  }
  if (track.tunnels.some((t) => t.kind === 'glass')) buildUndersea(ctx, tick);
}

/** 海底隧道：引道擋水牆、水裡的藍色背景、珊瑚和魚群 */
function buildUndersea(ctx, tick) {
  const { THREE, track, q, group } = ctx;
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const wet = pts.map((p) => !p.bridge && p.z < -1.5);
  const deep = (i) => pts[i].z < -98;
  const wallMat = material(ctx, 'concrete', { color: 0xdcd8cc, side: THREE.DoubleSide, vertexColors: false });
  for (const side of [-1, 1]) {
    const geo = ribbon(THREE, track, (i) => [[side * (half + 9), -3], [side * (half + 9), 6 - pts[i].z], [side * (half + 17), 6 - pts[i].z], [side * (half + 17), -10]], { skip: (i) => !wet[i] || deep(i) });
    const m = new THREE.Mesh(geo, wallMat);
    m.name = 'seawall';
    m.receiveShadow = true;
    group.add(m);
  }
  const first = pts.findIndex((_, i) => deep(i));
  let last = first;
  while (deep(last + 1)) last++;
  const shell = arch(half + 190, 6, 100, 14).map(([x, y]) => [x, Math.min(y, 100)]);
  const low = new THREE.Color(0x0a4f7a);
  const high = new THREE.Color(0x4fc4dc);
  const dome = new THREE.Mesh(
    ribbon(THREE, track, () => shell, { range: { from: first, to: last }, color: (i, k) => low.clone().lerp(high, smooth(0, 100, shell[k][1])) }),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }),
  );
  dome.name = 'undersea';
  group.add(dome);

  const spots = [];
  const count = q.crowd < 1 ? 60 : 130;
  for (let i = 0; i < count; i++) {
    const at = first + Math.floor(rand(i, 96) * (last - first));
    const p = pts[at % n];
    const side = i % 2 ? 1 : -1;
    const off = side * (half + 18 + rand(i, 97) * 90);
    const x = p.x + p.nx * off;
    const y = p.y + p.ny * off;
    if (trackDistance(track, x, y, -100).d < half + 14) continue;
    const bottom = groundHeight(track, x, y);
    if (bottom > -52) continue; // 太淺的地方珊瑚會冒出水面
    spots.push({ x, y, h: bottom - 1, rot: rand(i, 98) * 6, size: 0.7 + rand(i, 99) * 1.3, k: rand(i, 100) });
  }
  const coral = mergeParts(THREE, [0, 1, 2, 3, 4].map((k) => ({
    geo: new THREE.CylinderGeometry(1, 2, 14 + (k % 3) * 6, 5), at: [Math.cos(k * 1.3) * 4, 7 + (k % 3) * 2, Math.sin(k * 1.3) * 4], rot: [Math.sin(k * 1.3) * 0.45, 0, -Math.cos(k * 1.3) * 0.45], color: 0xffffff,
  })));
  const reef = instances(THREE, coral, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x223344 }), spots, { color: (p) => pick([0xff7a8c, 0xffa94d, 0xc77dff, 0xffe066, 0x5de0c0], p.k), shadow: false, name: 'coral' });
  group.add(reef);

  const body = mergeParts(THREE, [
    { geo: new THREE.SphereGeometry(4, 8, 6), scale: [1.5, 0.9, 0.5], color: 0xffffff },
    { geo: new THREE.ConeGeometry(3.4, 5, 4), at: [-7.5, 0, 0], rot: [0, 0, -Math.PI / 2], scale: [1, 1, 0.25], color: 0xe8e8e8 },
  ]);
  const total = q.crowd < 1 ? 36 : 90;
  const fish = instances(THREE, body, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x334455 }), Array.from({ length: total }, (_, i) => ({ x: 0, y: 0, id: i })), {
    color: (p) => pick([0xffb03a, 0x4fd6ff, 0xff6f91, 0xfff07a], (p.id % 9) / 9), shadow: false, name: 'fish',
  });
  fish.frustumCulled = false;
  group.add(fish);
  const m = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const at = new THREE.Vector3();
  const length = last - first;
  tick.push((t) => {
    for (let i = 0; i < total; i++) {
      const school = Math.floor(i / 9);
      const dir = school % 2 ? 1 : -1;
      const pos = (((rand(school, 101) + dir * t * (0.012 + rand(school, 102) * 0.014)) % 1) + 1) % 1;
      const p = pts[(first + Math.floor(pos * length)) % n];
      const side = school % 3 === 0 ? -1 : 1;
      const off = side * (half + 26 + rand(school, 103) * 60 + (i % 3) * 9);
      const back = ((i % 9) - 4) * 11;
      at.set(p.x + p.nx * off + Math.cos(p.angle) * back, p.z + 24 + rand(school, 104) * 40 + Math.sin(t * 1.3 + i) * 4, p.y + p.ny * off + Math.sin(p.angle) * back);
      rot.setFromAxisAngle(up, -p.angle + (dir > 0 ? 0 : Math.PI) + Math.sin(t * 5 + i) * 0.12);
      fish.setMatrixAt(i, m.compose(at, rot, one));
    }
    fish.instanceMatrix.needsUpdate = true;
  });
}

/** 整條道路 */
export function buildRoad(ctx) {
  const { THREE } = ctx;
  const group = new THREE.Group();
  group.name = 'road';
  const own = { ...ctx, group };
  // 夜市模型沒載到就整段維持原本的樣子（night-market.js）
  own.nmOn = nightMarketReady(THREE, ctx.track, ctx.q.crowd === 1);
  // 整圈改成同一套卡通風（neon-town.js）：夜市加上新的零件都齊了才開，不然只有夜市那一段是新的
  own.townOn = neonTownReady(THREE, ctx.track, ctx.q.crowd === 1);
  ctx.townOn = own.townOn;
  own.pirateOn = Boolean(ctx.pirateOn);
  own.fairyOn = Boolean(ctx.fairyOn);
  own.mineOn = Boolean(ctx.mineOn);
  own.lanternOn = Boolean(ctx.lanternOn);
  buildSurface(own);
  if (!own.townOn && !own.lanternOn) buildStreetWalk(own);
  group.traverse((o) => { o.receiveShadow = true; });
  buildPads(own);
  buildJumps(own);
  buildBridges(own);
  buildBarriers(own);
  if (!own.townOn && !own.pirateOn && !own.fairyOn && !own.mineOn && !own.lanternOn) buildTunnels(own);
  if (own.nmOn) buildNightMarket(own);
  if (own.townOn) buildNeonTown(own);
  if (own.pirateOn) buildPirateBay(own);
  if (own.fairyOn) buildFairyForest(own);
  if (own.mineOn) buildMineValley(own);
  if (own.lanternOn) buildLanternFestival(own);
  ctx.group.add(group);
}
