// HDRI 天空與環境光的載入器（Poly Haven，CC0）
// 圖檔由另一個工人產生在 textures/hdri/：
//   <asset>_env.png：256×128 的 RGBE 編碼 PNG，給環境光與反射用
//   <asset>_sky.jpg：2048×1024 的天空背景圖（已色調映射過的 sRGB 等距柱狀投影）
// hdri.json 記載每張地圖對應的 HDRI 資料
// 載入時機比照 scenery-models.js：大廳就下載，開賽時同步取用

/** 畫質判斷：依 looks.js 的 QUALITY */
export const HDRI_QUALITY = Object.freeze({
  high: { env: true, sky: true },   // 電腦高畫質：載入 env.png 與 sky.jpg
  mid: { env: true, sky: false },   // 中畫質：只載 env.png
  low: { env: false, sky: false },  // 手機：都不載
});

const HALF_MAX = 65504; // half float 能表示的最大值
const TARGET_MEAN = 0.55; // 環境光正規化後的平均亮度

let manifest = null;
let images = null;
let pending = null;

function assetUrl(name) {
  return new URL(`./textures/hdri/${name}`, import.meta.url);
}

async function readJson(name) {
  const url = new URL(`./textures/${name}`, import.meta.url);
  if (url.protocol === 'file:') {
    const fs = await import('node:fs');
    return JSON.parse(fs.readFileSync(url, 'utf8'));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HDRI 清單下載失敗（${res.status}）：${url.pathname}`);
  return res.json();
}

async function readImage(name) {
  if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') {
    throw new Error('這個環境沒有辦法解開圖檔，HDRI 改用程式天空');
  }
  const url = assetUrl(name);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HDRI 下載失敗（${res.status}）：${url.pathname}`);
  return createImageBitmap(await res.blob());
}

/**
 * 把 RGBE 編碼的圖解碼成 Half Float 的線性 RGB
 * RGBE 解碼：linear_rgb = rgb / 256 * pow(2, a - 128)
 * @param {ImageBitmap|HTMLImageElement|HTMLCanvasElement} image
 * @returns {{data:Uint16Array, width:number, height:number}}
 */
export function decodeRGBE(image) {
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(image.width, image.height)
    : document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  // 轉成 Half Float（Three.js 支援）
  const out = new Uint16Array(width * height * 4);
  let sum = 0;
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3];
    // RGBE 解碼：linear = rgb / 256 * 2^(a - 128)
    const scale = Math.pow(2, a - 128) / 256;
    // 一定要夾住：天空的太陽linear 值可以到好幾萬，超過 half float 上限就變成 Infinity，
    // PMREM 模糊時會把 Infinity 抹開到整張環境圖，所有 PBR 材質就會變全黑
    const r = Math.min(data[i * 4] * scale, HALF_MAX);
    const g = Math.min(data[i * 4 + 1] * scale, HALF_MAX);
    const b = Math.min(data[i * 4 + 2] * scale, HALF_MAX);
    out[i * 4] = toHalf(r);
    out[i * 4 + 1] = toHalf(g);
    out[i * 4 + 2] = toHalf(b);
    out[i * 4 + 3] = toHalf(1); // alpha 設為 1
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  // mean 是整張圖的平均亮度，給呼叫端把不同 HDRI 的絕對亮度拉到同一個基準用
  return { data: out, width, height, mean: sum / (width * height) };
}

/** 把 float 轉成 IEEE 754 半精度浮點數（16 位元） */
function toHalf(x) {
  if (x === 0) return 0;
  if (!Number.isFinite(x)) return x > 0 ? 0x7c00 : 0xfc00;

  const f32 = new Float32Array([x]);
  const u32 = new Uint32Array(f32.buffer)[0];
  const sign = (u32 >> 16) & 0x8000;
  let exp = ((u32 >> 23) & 0xff) - 127 + 15;
  let frac = (u32 >> 13) & 0x03ff;

  if (exp <= 0) {
    // 次正規數或零
    if (exp < -10) return sign;
    frac = (frac | 0x0400) >> (1 - exp);
    return sign | frac;
  }
  if (exp >= 31) {
    // 溢位變無限大
    return sign | 0x7c00;
  }
  return sign | (exp << 10) | frac;
}

/** HDRI 清單（五張地圖的資料）；載不到回傳 null */
export function hdriManifest() {
  return manifest;
}

/**
 * 下載 HDRI 資源。不會丟錯：失敗時寫一行警告並回傳 false
 * @param {'high'|'mid'|'low'} quality
 * @param {{decode?:(name:string)=>Promise<any>}} [opts] 測試用：換掉解圖的方式
 */
export function loadHdri(quality = 'high', opts = {}) {
  const q = HDRI_QUALITY[quality] ?? HDRI_QUALITY.high;
  if (!q.env && !q.sky) {
    // 手機畫質：不載
    return Promise.resolve(false);
  }
  if (pending) return pending;

  const decode = opts.decode ?? readImage;
  pending = (async () => {
    manifest ??= await readJson('hdri.json');
    if (!manifest || manifest.version !== 1) throw new Error('hdri.json 版本不對或格式錯誤');

    const got = {};
    const sets = Object.entries(manifest.sets);
    await Promise.all(sets.map(async ([deco, info]) => {
      got[deco] = { info };
      // 載入 env.png（RGBE 編碼）
      if (q.env) {
        const envImg = await decode(info.env);
        got[deco].env = envImg;
      }
      // 載入 sky.jpg（高畫質才載）
      if (q.sky) {
        const skyImg = await decode(info.sky);
        got[deco].sky = skyImg;
      }
    }));
    images = got;
    return true;
  })().catch((err) => {
    console.warn(err.message);
    // 失敗就把狀態整個清掉，不要留著上一次讀到的 manifest，
    // 否則 hdriManifest() 會回傳半套資料，呼叫端會以為載成功了
    manifest = null;
    images = null;
    pending = null;
    return false;
  });
  return pending;
}

/** 測試用：把載入狀態清空 */
export function resetHdri() {
  manifest = null;
  images = null;
  pending = null;
}

/**
 * 建立環境貼圖（PMREMGenerator 處理過，可直接設給 scene.environment）
 * @param {any} THREE
 * @param {any} renderer
 * @param {string} deco 地圖代號
 * @param {{pbr?:boolean, crowd?:number}} q 畫質設定
 * @returns {{envMap:any, skyMap:any, exposure:number, sunDir:[number,number,number]}|null}
 */
export function hdriKit(THREE, renderer, deco, q) {
  const data = images?.[deco];
  if (!data || !data.env) return null;

  // 判斷畫質：只有電腦高畫質才載 sky.jpg
  const wantSky = q.pbr && q.crowd === 1;

  // 解碼 RGBE 並建立 DataTexture
  const { data: envData, width, height, mean } = decodeRGBE(data.env);
  const envTex = new THREE.DataTexture(envData, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.minFilter = THREE.LinearFilter;
  envTex.magFilter = THREE.LinearFilter;
  envTex.needsUpdate = true;

  // 用 PMREMGenerator 產生環境圖
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(envTex).texture;
  envTex.dispose();
  pmrem.dispose();

  // 天空背景圖（高畫質才有）
  let skyMap = null;
  if (wantSky && data.sky) {
    skyMap = new THREE.Texture(data.sky);
    skyMap.mapping = THREE.EquirectangularReflectionMapping;
    // ImageBitmap 不吃 flipY（WebGL 的 UNPACK_FLIP_Y 對它無效），所以這裡明確設成 false，
    // 讓取樣的上下方向固定由 sky.js 的 sampleHdri 決定，不會隨圖片型別而變
    skyMap.flipY = false;
    skyMap.colorSpace = THREE.SRGBColorSpace;
    skyMap.minFilter = THREE.LinearFilter;
    skyMap.magFilter = THREE.LinearFilter;
    skyMap.needsUpdate = true;
  }

  // 五張 HDRI 的絕對亮度差很多（夕陽、霧天、夜景各不同），照原值打光不是爆掉就是全黑。
  // 把平均亮度正規化到同一個基準，再乘上這張圖自己的 exposure
  const exposure = data.info.exposure ?? 1;
  const intensity = Math.min(4, Math.max(0.0001, (mean > 0 ? TARGET_MEAN / mean : 1) * exposure));

  return {
    envMap,
    skyMap,
    exposure,
    intensity,
    fade: data.info.fade ?? null, // 天空照片淡入的高度 [起, 終]，沒有就用 sky.js 的預設
    sunDir: null, // 太陽方向由 HDRI 圖本身決定，之後 sky.js 會用
  };
}

/**
 * 取得某張地圖的 HDRI 資訊
 * @param {string} deco
 */
export function hdriInfo(deco) {
  return images?.[deco]?.info ?? null;
}
