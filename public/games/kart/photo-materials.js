// 照片材質（Poly Haven，CC0）的載入器與每張地圖的配方
// 圖檔由 tools/textures/fetch.mjs 下載並打包，放在 textures/：
//   <槽位>_col_<尺寸>.jpg  顏色（已含 AO）
//   <槽位>_nrh_<尺寸>.jpg  R、G 是法線的 X、Y，B 是高度圖
// 載入時機比照 scenery-models.js：大廳就先下載，開賽時同步取用；載不到就回傳 null，
// 呼叫端（ground.js、road.js）改用原本程式算出來的貼圖，比賽照常能開。

/** 畫質對應的貼圖尺寸；低畫質（手機）用 512，載不到就退回程式貼圖 */
export const PHOTO_SIZES = Object.freeze({ high: 1024, mid: 512, low: 512 });

let manifest = null;
let images = null;
const pending = new Map();

function assetUrl(name) {
  return new URL(`./textures/${name}`, import.meta.url);
}

async function readJson(name) {
  const url = assetUrl(name);
  if (url.protocol === 'file:') {
    const fs = await import('node:fs');
    return JSON.parse(fs.readFileSync(url, 'utf8'));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`照片材質清單下載失敗（${res.status}）：${url.pathname}`);
  return res.json();
}

async function readImage(name) {
  if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') {
    throw new Error('這個環境沒有辦法解開 jpg，照片材質改用程式貼圖');
  }
  const url = assetUrl(name);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`照片材質下載失敗（${res.status}）：${url.pathname}`);
  return createImageBitmap(await res.blob());
}

/** 材質清單（名稱、作者、網址、授權、粗糙度統計）；載不到回傳 null */
/**
 * 挑一組檔案。每一組材質有哪幾種尺寸不一定一樣：路面、崖壁、岩階、碎石坡這幾組
 * 電腦版是 2048，其他是 1024，手機和分割畫面一律 512（見 tools/textures/recipe.js）。
 * 規則是「不小於想要的尺寸裡最小的那一個」，沒有更大的就退而取最大的。
 * 所以高畫質要 1024 時，那幾組會自動拿到 2048，手機要 512 時仍然拿 512。
 * @param {Record<string, {col:string, nrh:string}>} files 清單裡這一組的 files
 * @param {number} want 想要的尺寸
 */
export function pickSize(files, want) {
  if (files?.[want]) return files[want];
  const sizes = Object.keys(files ?? {}).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
  if (!sizes.length) return null;
  return files[sizes.find((n) => n >= want) ?? sizes[sizes.length - 1]];
}

export function photoManifest() {
  return manifest;
}

/**
 * 下載某個尺寸的全部照片材質。不會丟錯：失敗時寫一行警告並回傳 false，呼叫端照常往下走
 * @param {'high'|'mid'|'low'|number} quality
 * @param {{decode?:(name:string)=>Promise<any>}} [opts] 測試用：換掉解圖的方式
 */
export function loadPhotoTextures(quality = 'high', opts = {}) {
  const size = typeof quality === 'number' ? quality : PHOTO_SIZES[quality] ?? PHOTO_SIZES.high;
  if (pending.has(size)) return pending.get(size);
  const decode = opts.decode ?? readImage;
  const job = (async () => {
    manifest ??= await readJson('textures.json');
    const slots = Object.keys(manifest.materials);
    const got = {};
    await Promise.all(slots.map(async (slot) => {
      const files = pickSize(manifest.materials[slot].files, size);
      if (!files) throw new Error(`照片材質 ${slot} 沒有 ${size} 的尺寸`);
      const [col, nrh] = await Promise.all([decode(files.col), decode(files.nrh)]);
      got[slot] = { col, nrh };
    }));
    (images ??= {})[size] = got;
    return true;
  })().catch((err) => {
    console.warn(err.message);
    pending.delete(size);
    return false;
  });
  pending.set(size, job);
  return job;
}

/** 測試用：把載入狀態清空 */
export function resetPhotoTextures() {
  manifest = null;
  images = null;
  pending.clear();
}

/**
 * 取某個尺寸的零件庫；每次呼叫給新的 Three.js 貼圖（場景釋放時會被 dispose），底下的圖檔共用。
 * 還沒載好或載失敗就回傳 null
 * @param {any} THREE
 * @param {{photo?:number, aniso?:number}} q 畫質設定
 */
export function photoKit(THREE, q) {
  const want = q.photo ?? PHOTO_SIZES.high;
  // 大廳只會下載一種尺寸，剛好沒有就用已經載好的最大一組（畫質設定仍然照 aniso 走）
  const sizes = Object.keys(images ?? {}).map(Number).sort((a, b) => b - a);
  const size = sizes.includes(want) ? want : sizes[0];
  const have = images?.[size];
  if (!have || !manifest) return null;
  const made = new Map();
  const texture = (image, srgb) => {
    const t = new THREE.Texture(image);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = q.aniso ?? 4;
    t.needsUpdate = true;
    return t;
  };
  return {
    size,
    /** 一組材質的兩張貼圖；同一個零件庫裡重複取會拿到同一張 */
    maps(slot) {
      if (!have[slot]) throw new Error(`沒有這組照片材質：${slot}`);
      if (!made.has(slot)) made.set(slot, { col: texture(have[slot].col, true), nrh: texture(have[slot].nrh, false) });
      return made.get(slot);
    },
    /** 來源與統計（粗糙度平均、平均顏色、真實世界尺寸） */
    info(slot) {
      return manifest.materials[slot];
    },
  };
}

// --- 每張地圖的配方 ---------------------------------------------------------
//
// 地面分五層：
//   a 主地面、b 次地面、c 水邊，這三層依「離河多遠、多高、離路多遠」分配權重，再用高度圖做邊界
//   rock 陡坡的岩壁（三向投影的兩個垂直面）、ledge 緩坡的裸岩與岩階（水平面）
// 另外可以加第六層 wet（選用，只有海灣有）：水面上一條還濕著的沙帶，蓋在 a/b/c 混出來的顏色上，
//   span 是 [多高還算全乾, 多高開始全濕]（和水面比），rough 是濕的地方的粗糙度（比較平滑、會反光）
// size 是一張圖蓋多大（世界單位，車長約 30）、tint 乘在顏色上、angle 是第一層尺度的旋轉角（弧度）
// b、c 的權重算法：
//   { by: 'shore', near, far, high } 離水面這麼近、而且比 high 低的地方
//   { by: 'dry', scale, at, max }    低頻雜訊超過 at 的乾燥地帶
//   roadDust 路邊被壓過的範圍（離路緣多遠開始算），併進 b

const shore = (near, far, high) => ({ by: 'shore', near, far, high });
const dry = (scale, at, max) => ({ by: 'dry', scale, at, max });

export const GROUND_RECIPES = Object.freeze({
  // 裂谷峭壁：紅褐斷崖、黃褐岩階、黃綠碎石坡、河邊一圈鮮綠、水邊黃沙洲
  valley: {
    a: { slot: 'scree', size: 52, tint: [1.16, 1.08, 0.82], angle: 0.0 },
    b: { slot: 'grass', size: 40, tint: [0.92, 1.04, 0.74], angle: 1.1, weight: shore(-420, -56, 54) },
    c: { slot: 'riversand', size: 44, tint: [1.12, 1.02, 0.84], angle: 2.3, weight: shore(-192, -6, 30) },
    rock: { slot: 'rockwall', size: 120, tint: [0.96, 0.93, 0.9], angle: 0.4 },
    ledge: { slot: 'rockstep', size: 96, tint: [1.24, 1.02, 0.76], angle: 0.9 },
    roadDust: null,
    slope: [0.52, 1.0],
    // 砂岩的層色：低處黃褐、高處紅褐，乘在岩壁的照片上（照片本身已經是橘紅，所以乘得很輕）
    strata: { low: [1.1, 1.0, 0.84], high: [1.0, 0.8, 0.66], from: 20, to: 420, bands: 0.05 },
    streak: 0.14,
    gain: 1.3,
  },
  // 海灣環道：照實景照片調——乾沙灘偏灰褐（不是卡通亮黃沙）、水邊一條顏色更深的濕沙帶、
  // 海岬與礁石是深褐色的海岸岩、坡地是壓低飽和度的乾草與沙地濱草
  water: {
    a: { slot: 'drygrass', size: 42, tint: [0.9, 0.96, 0.82], angle: 0.0 },
    b: { slot: 'coastgrass', size: 32, tint: [1.0, 1.02, 0.9], angle: 1.4, weight: dry(240, 0.56, 0.62) },
    c: { slot: 'beachsand', size: 36, tint: [0.78, 0.84, 0.94], angle: 2.6, weight: shore(-300, -2, 34) },
    // 濕沙帶：潮水剛退的那一條，span 是「水面上多高還算濕」，照片的乾濕分色約是 #6a6866／#4c4e3e
    wet: { slot: 'riversand', size: 24, tint: [0.64, 0.69, 0.66], angle: 0.8, span: [-12, -0.4], rough: 0.45 },
    rock: { slot: 'coastrock', size: 76, tint: [0.96, 0.94, 0.9], angle: 0.7 },
    ledge: { slot: 'coastrock', size: 52, tint: [1.04, 1.0, 0.94], angle: 2.1 },
    roadDust: 44,
    slope: [0.5, 0.95],
    strata: null,
    streak: 0.1,
  },
  // 森林S彎照參考照片（苔蘚森林的步道＋溪流）重做：林下幾乎看不到裸土，
  // 主色是濕潤腐植土加落葉，路肩是窄幅碎石泥土帶，溪床鋪滿長苔卵石
  trees: {
    a: { slot: 'forestfloor', size: 46, tint: [0.9, 1.0, 0.92], angle: 0.4 },
    b: { slot: 'shoulder', size: 30, tint: [0.76, 0.94, 0.98], angle: 1.6, weight: dry(220, 0.64, 0.42) },
    c: { slot: 'mossrock', size: 28, tint: [0.92, 1.06, 1.08], angle: 2.3, weight: shore(-120, -4, 26) },
    rock: { slot: 'rockwall', size: 104, tint: [0.66, 0.76, 0.68], angle: 1.2 },
    ledge: { slot: 'rockstep', size: 82, tint: [0.7, 0.8, 0.72], angle: 0.6 },
    roadDust: 40,
    slope: [0.5, 0.95],
    strata: null,
    streak: 0.12,
  },
  // 天燈山城：照石巷參考照片——老街與廟埕一帶鋪不規則石板（roadDust 加大蓋住整段老街），
  // 陡坎（梯田擋土牆、房屋牆基）貼粗石砌牆，緩坡裸露處是裸土，草地維持原本偏乾偏暖的色調
  lantern: {
    a: { slot: 'grass', size: 36, tint: [0.9, 0.94, 0.76], angle: 0.9 },
    b: { slot: 'cobblestone', size: 26, tint: [0.98, 0.95, 0.88], angle: 2.4, weight: dry(300, 0.72, 0.35) },
    c: { slot: 'riversand', size: 42, tint: [1.0, 0.94, 0.82], angle: 1.5, weight: shore(-100, -2, 24) },
    rock: { slot: 'stonewall', size: 68, tint: [0.92, 0.88, 0.8], angle: 0.3 },
    ledge: { slot: 'soil', size: 56, tint: [1.08, 0.9, 0.74], angle: 1.7 },
    roadDust: 210,
    slope: [0.42, 0.9],
    strata: null,
    streak: 0.2,
  },
  // 霓虹高架：照實景夜景照片調——地面幾乎都是鋪面，人行道是混凝土鋪面磚、
  // 車道與空地是深色柏油、路基與擋土牆是清水混凝土，顏色一律壓暗偏冷（夜裡只有燈光照得到的地方才亮）
  neon: {
    a: { slot: 'citywalk', size: 30, tint: [0.56, 0.58, 0.68], angle: 0.0 },
    b: { slot: 'cityasphalt', size: 38, tint: [0.5, 0.52, 0.62], angle: 1.3, weight: dry(220, 0.68, 0.45) },
    c: { slot: 'cityasphalt', size: 44, tint: [0.54, 0.56, 0.66], angle: 2.0, weight: shore(-80, -2, 18) },
    rock: { slot: 'cityconcrete', size: 86, tint: [0.5, 0.52, 0.62], angle: 0.8 },
    ledge: { slot: 'cityconcrete', size: 64, tint: [0.54, 0.56, 0.64], angle: 2.2 },
    roadDust: 50,
    slope: [0.55, 1.0],
    strata: null,
    streak: 0.1,
  },
});

/**
 * 路面的照片材質配方：一張圖蓋多大（沿路寬算）、染色、額外壓一次粗糙度（rough，預設 1）、
 * 細凹凸的強度（bump，預設 1.6）、真凹凸深度的倍率（relief，預設 1）、顆粒對比倍數（grain，沒寫就不加強）
 * wet 是選用的「雨後積水」（只有霓虹有）：
 *   scale  大尺度乾濕帶沿路走多快（數字越小，一段濕路越長）
 *   across 大尺度乾濕帶橫越路面的變化（很小＝整條路一起乾、一起濕）
 *   cover  [開始積水, 全是水] 的雜訊門檻
 *   rough / metal  水面的粗糙度與金屬度（反射強度）
 *   dark   水面把柏油壓暗到幾成
 *   glow   霓虹倒影的亮度（只在視線貼著路面時才看得到，像真的倒影）
 *   colors 倒影的三個霓虹色（青、洋紅、暖黃），沿賽道一段一段環狀內插
 *   every  走多少張貼圖換完一輪顏色
 */
export const ROAD_RECIPES = Object.freeze({
  valley: { slot: 'asphalt', size: 42, tint: [1.06, 1.0, 0.94] },
  water: { slot: 'asphalt', size: 42, tint: [1.08, 1.04, 0.96] }, // 海岸公路：曬過的暖灰柏油
  // 林蔭下常年潮濕：比其他地圖更暗更冷的灰，看起來帶一點濕氣
  trees: { slot: 'asphalt', size: 42, tint: [0.9, 0.95, 1.02] },
  // 老街的柏油：深灰細粒（城市柏油那張），近看細碎、遠看平順；凹凸壓低、不油亮，裂縫與補塊由程式貼圖畫
  lantern: { slot: 'cityasphalt', size: 20, tint: [2.2, 2.2, 2.25], bump: 0.7, relief: 0.3, grain: 2.6 },
  // 霓虹高架：照片裡是雨後的深色濕柏油（約 #2F3136），亮的只有積水映出來的霓虹色
  neon: {
    slot: 'cityasphalt',
    size: 36,
    tint: [0.62, 0.64, 0.74],
    rough: 0.82,
    wet: {
      scale: 0.0006, across: 0.004, cover: [0.34, 0.62], rough: 0.055, metal: 0.3, dark: 0.46, glow: 0.22,
      colors: [[0.10, 0.78, 0.86], [0.86, 0.16, 0.68], [0.92, 0.58, 0.14]], every: 34,
    },
  },
});

/** 取某張地圖的地面配方，沒有就用海灣的 */
export function groundRecipe(deco) {
  return GROUND_RECIPES[deco] ?? GROUND_RECIPES.water;
}

/** 取某張地圖的路面配方 */
export function roadRecipe(deco) {
  return ROAD_RECIPES[deco] ?? ROAD_RECIPES.water;
}
