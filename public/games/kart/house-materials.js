// 房子的材質：Blender 用 tools/blender/house_kit.py 做的房子（材質鍵見那支檔頭），在遊戲裡換成照片材質與會反射的玻璃。
// 海灣先用，其他地圖的房子重畫時照同一個方式掛上：installHouseMaterials(ctx, HOUSE_LOOKS.<地圖>)。
//
// 為什麼用新的材質鍵（wall、ashlar、roof、timber……）而不是 plaster、stone、tile、wood：
// ctx.photoWall 這個鉤子對整張地圖生效，用新鍵才不會把同一張地圖上燈塔、修道院、碼頭這些舊模型的材質一起換掉。
//
// 貼圖單元：照片材質每個最多 4 張（兩組顏色＋法線高度），加上陰影與環境貼圖，遠低於 16 的上限；
// 玻璃、室內、布、葉子都不用貼圖。風化（雨痕、牆腳髒污、色調不均）在著色器裡用雜訊算，不多佔貼圖。
import { photoKit } from './photo-materials.js';
import { photoDual, photoTone } from './photo-triplanar.js';
import { material } from './materials.js';

/** house_kit 的材質鍵 → 沒有照片材質時退回的程式材質種類（materials.js 的 SURFACES）；
 * pane 是精緻版看得穿的玻璃，glaze 是 -low 版不透明的深色玻璃（後面沒有室內，透明反而會透出牆色） */
export const HOUSE_KINDS = Object.freeze({
  wall: 'plaster', ashlar: 'stone', roof: 'tile', timber: 'wood', log: 'bark', paint: 'painted', iron: 'painted',
  pane: 'glass', glaze: 'glass', room: 'smooth', roomlit: 'smooth', cloth: 'smooth', leaf: 'smooth', bloom: 'smooth',
});

/** 各地圖的房子用哪幾組照片材質（槽位見 tools/textures/recipe.js）；size 是一張圖蓋多大（世界單位） */
export const HOUSE_LOOKS = Object.freeze({
  bay: {
    // 米白抹灰：顆粒感的白灰牆，加上雨痕、牆腳髒污、色調不均
    wall: { slot: 'washstone', size: 44, tint: [1.06, 1.04, 1.0], bump: 0.9, weather: { streak: 0.16, dirt: 0.3, blotch: 0.1, dirtHeight: 8, top: 54 } },
    // 窗台、欄杆、托座、壓頂：同一張抹灰圖縮小、偏暖一點，看起來像細石作
    ashlar: { slot: 'washstone', size: 22, tint: [1.02, 0.99, 0.94], bump: 0.6 },
    // 陶瓦：照片本身已經是紅褐色（平均 125, 69, 37），頂點色是中性淺暖色加逐片色差（house_kit 的 TILE_NEUTRAL），
    // tint 補綠補藍，把飽和的紅拉回曬過的橘褐陶土色；-low 版用同一個材質，顏色一致
    roof: { slot: 'rooftile', size: 24, tint: [2.0, 2.7, 4.6], bump: 1.6 },
    timber: { slot: 'woodplank', size: 26, tint: [1.0, 0.96, 0.9], bump: 1.2 },
  },
  // 霓虹高架路邊的台灣街屋（tools/blender/cityfront.py 的 street0～3）
  neon: {
    // phone：手機沒有環境光反射與後製，夜裡會比電腦暗很多，底色再乘這個倍數補回來
    // 外牆小磁磚：照片本身很暗（平均 46, 47, 51），tint 拉成米灰色的磁磚，每戶的顏色差異交給實例的主色；
    // 雨痕從約 15 公尺高的屋頂往下，牆腳髒污比海灣重一點（騎樓柱腳、店面下緣）
    wall: { slot: 'facadetile', size: 3, tint: [3.15, 3.0, 2.65], phone: 2.6, bump: 0.3, weather: { streak: 0.4, dirt: 0.38, blotch: 0.18, dirtHeight: 7, top: 150 } },
    // 洗石子（老屋立面、騎樓柱、窗台、樓板線、壓頂）：白抹灰照片壓到中灰米色（夜裡被路燈照到才不會一片奶白），
    // 雨痕、水漬、色調不均都加重
    ashlar: { slot: 'washstone', size: 18, tint: [0.42, 0.4, 0.37], phone: 1.6, bump: 1.0, weather: { streak: 0.45, dirt: 0.36, blotch: 0.2, dirtHeight: 6, top: 120 } },
    // 浪板鐵皮（頂樓加蓋、雨遮、外推鐵窗的頂板）：照片是深灰綠（平均 79, 78, 72），拉亮成褪色的鍍鋅灰
    roof: { slot: 'corrugated', size: 20, tint: [1.85, 1.95, 2.1], bump: 1.4 },
  },
  lantern: {
    // 老街茶樓、街屋、寺廟的白灰牆（廟的紅牆是頂點色）：雨痕、牆腳髒污比海灣重一點，山城比較潮濕
    wall: { slot: 'washstone', size: 40, tint: [1.02, 1.0, 0.97], bump: 1.0, weather: { streak: 0.3, dirt: 0.42, blotch: 0.14, dirtHeight: 10, top: 60 } },
    // 花崗石：窗框、柱珠、台階、石獅、龍柱（同一張洗石子圖縮小，偏灰）
    ashlar: { slot: 'washstone', size: 16, tint: [0.92, 0.92, 0.9], bump: 1.4 },
    // 灰瓦：照片本身是偏暗的灰色筒瓦，tint 提亮到雨後的青灰色；頂點色給中性淺灰加逐片色差與一點苔綠
    roof: { slot: 'greytile', size: 22, tint: [1.45, 1.45, 1.42], bump: 1.4 },
    // 舊木：凹凸壓低，簷下、柱子近看才不會一粒粒白點
    timber: { slot: 'woodplank', size: 30, tint: [1.02, 0.95, 0.86], bump: 0.7 },
  },
  // 裂谷礦場與營地（tools/blender/valley.py）：材質鍵借用現有的幾個，不另外加新種類：
  // paint＝原木樹皮、timber＝鋸過的灰化舊木、roof＝波浪鐵皮、iron＝生鏽鐵件、ashlar＝毛石與碎石；
  // 頂點色都是接近中性的淺色加色差，顏色由照片決定，tint 只做整體微調
  valley: {
    paint: { slot: 'pinebark', size: 20, tint: [2.5, 2.2, 1.85], bump: 1.4 },
    timber: { slot: 'woodplank', size: 28, tint: [1.3, 1.17, 1.0], bump: 1.4 },
    roof: { slot: 'corrugated', size: 30, tint: [1.9, 1.85, 1.75], bump: 1.0 },
    iron: { slot: 'rustmetal', size: 20, tint: [0.78, 0.66, 0.58], bump: 1.2 },
    ashlar: { slot: 'stonewall', size: 24, tint: [1.15, 1.12, 1.08], bump: 1.6 },
  },
  // 森林：頂點色是接近中性的淺色加色差，顏色由照片決定
  trees: {
    // 圓木與梁柱：風化木板的木紋沿著長度走（三向投影，橫放的圓木紋路也是橫的），偏暖褐
    timber: { slot: 'woodplank', size: 20, tint: [1.7, 1.36, 1.0], bump: 1.4 },
    // 圓木與樹屋的圓柱（`log`）：針葉樹皮，鱗片狀沒有方向性、沒有木板接縫，整根連續；woodplank 的板縫貼在圓木上會變成一圈圈橫線
    log: { slot: 'pinebark', size: 18, tint: [2.8, 2.35, 1.8], bump: 1.6 },
    // 填縫的泥灰牆心、磨坊二樓的抹灰牆：米灰的顆粒抹灰，帶雨痕與牆腳髒污
    wall: { slot: 'washstone', size: 30, tint: [0.98, 0.95, 0.9], bump: 0.9, weather: { streak: 0.2, dirt: 0.3, blotch: 0.12, dirtHeight: 7, top: 60 } },
    // 石砌煙囪、基座：粗石砌牆
    ashlar: { slot: 'stonewall', size: 24, tint: [1.3, 1.28, 1.2], bump: 1.4 },
    // 木片瓦：針葉樹皮的鱗片紋理，偏深褐
    roof: { slot: 'pinebark', size: 12, tint: [1.9, 1.75, 1.7], bump: 1.6 },
    // 鐵件（鉸鏈、鐵箍、鐵板、螺栓）：鏽鐵板，頂點色用中灰
    iron: { slot: 'rustmetal', size: 14, tint: [0.62, 0.6, 0.62], bump: 1.0 },
  },
});

/**
 * 玻璃：反射天空（環境貼圖）、斜看比較亮、正看看得到後面的窗簾和室內。
 * 做法是自訂混色：玻璃本身的光（主要是反射）整個加上去，後面的東西乘上 (1 - 不透明度)；
 * 不透明度隨視角變（菲涅耳），正看 0.32、貼著牆斜看接近 0.9。
 */
export function glassMaterial(THREE, { pbr = true } = {}) {
  if (!pbr) {
    return new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false });
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0, envMapIntensity: 1.8, transparent: true, depthWrite: false });
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
  {
    float facing = clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
    float fres = pow( 1.0 - facing, 3.0 );
    gl_FragColor.a = mix( 0.32, 0.9, fres );
    gl_FragColor.rgb *= mix( 0.85, 1.6, fres );
  }`);
  };
  mat.customProgramCacheKey = () => 'house-glass';
  mat.name = 'house-glass';
  return mat;
}

/** 室內、布、葉子：不用貼圖的簡單材質；lit 的室內在夜裡（night > 0）會亮 */
function plainMaterial(ctx, kind, night) {
  const { THREE, q } = ctx;
  const Mat = q.pbr ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
  const pbr = (o) => (q.pbr ? o : {});
  if (kind === 'room') return new Mat({ vertexColors: true, ...pbr({ roughness: 1, metalness: 0, envMapIntensity: 0 }) });
  if (kind === 'roomlit') {
    return new Mat({ vertexColors: true, emissive: 0xffb860, emissiveIntensity: 1.6 * night, ...pbr({ roughness: 1, metalness: 0, envMapIntensity: 0 }) });
  }
  if (kind === 'cloth') return new Mat({ vertexColors: true, side: THREE.DoubleSide, ...pbr({ roughness: 0.92, metalness: 0, envMapIntensity: 0.5 }) });
  if (kind === 'leaf' || kind === 'bloom') return new Mat({ vertexColors: true, side: THREE.DoubleSide, ...pbr({ roughness: 0.75, metalness: 0, envMapIntensity: 0.6 }) });
  return null;
}

/**
 * 做好一張地圖的房子材質：{ 材質鍵: 材質 }。照片材質載不到（手機、Node、載入失敗）時退回程式材質，比賽照常能開。
 * @param {{THREE:any, q:any, mood?:{night?:number}}} ctx
 * @param {typeof HOUSE_LOOKS.bay} look
 */
export function houseMaterials(ctx, look = HOUSE_LOOKS.bay) {
  const kit = photoKit(ctx.THREE, ctx.q);
  const night = ctx.mood?.night ?? 0;
  const out = {};
  for (const [kind, fallback] of Object.entries(HOUSE_KINDS)) {
    const photo = look[kind];
    let mat = null;
    if (photo && kit && kit.info(photo.slot)) {
      mat = photoDual(ctx, kit, { wall: photo.slot, flat: photo.slot, wallSize: photo.size, flatSize: photo.size, tint: photo.tint, bump: photo.bump, weather: photo.weather ?? null });
    }
    if (!mat && kind === 'pane') mat = glassMaterial(ctx.THREE, ctx.q);
    if (!mat) mat = plainMaterial(ctx, kind, night);
    if (!mat) {
      const color = photo && photoTone(ctx.THREE, kit, photo.slot, photo.tint?.map((v) => v * (photo.phone ?? 1)));
      mat = material(ctx, fallback, { own: true, ...(color ? { color } : {}), ...(kind === 'iron' ? { roughness: 0.55, metalness: 0.3 } : {}) });
    }
    mat.name ||= `house-${kind}`;
    out[kind] = mat;
  }
  return out;
}

/**
 * 掛上 ctx.photoWall（kit.js 用來換材質的鉤子）：house_kit 的材質鍵換成這裡的材質，其他鍵交給原本的鉤子（沒有就照舊）。
 * 同一個 ctx 只做一次材質。
 */
export function installHouseMaterials(ctx, look = HOUSE_LOOKS.bay) {
  const mats = (ctx.houseMats ??= houseMaterials(ctx, look));
  const before = ctx.photoWall;
  ctx.photoWall = (kind) => mats[kind] ?? before?.(kind);
  return mats;
}
