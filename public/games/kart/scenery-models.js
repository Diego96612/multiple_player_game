// Blender 建好的場景模型（models/*.bin，由 tools/blender 產生）：包成和 kit.js 的零件庫一樣的介面
// 名稱是「模型|材質鍵」；載不到就回傳 null，呼叫端改用程式拼的版本，比賽照常能開
import { parseForged } from './forged.js';
import { loadGateRelief } from './gate-look.js';

/** 模型檔名（models/<名稱>.bin，對應 tools/blender/<名稱>.py） */
export const SCENES = Object.freeze(['bay', 'coast', 'signs', 'lantern', 'valley', 'canyon', 'trees', 'grove', 'citysigns', 'neon', 'cityfront', 'items', 'pilots', 'podium', 'nightmarket', 'pirate', 'fairy', 'mine', 'festival']);

/**
 * 房子的低面數版（Blender 做的 `<名稱>-low`，tools/blender/house_kit.py）：遠處與手機用。
 * 每張地圖一個檔 models/<場景>-low.bin（forge.js --scene=<場景> 自動輸出），鍵是賽道的 theme.deco。
 * 新地圖接上時在這裡加一行，例如 trees: 'trees-low'
 */
export const HOMES_LOW = Object.freeze({ water: 'bay-low', trees: 'trees-low', valley: 'valley-low', lantern: 'lantern-low', neon: 'cityfront-low' });

/**
 * 房子以外、手機也要的 -low 檔（每張地圖可以有好幾個）：鍵是賽道的 theme.deco。
 * 巨人的夜市（tools/blender/nightmarket.py）的 nm-*-low 都在 models/nightmarket-low.bin，主檔 nightmarket.bin 只放精細版；
 * 熱鬧的海盜港（tools/blender/pirate.py）的 pr-*-low 都在 models/pirate-low.bin，主檔 pirate.bin 只放精細版；
 * 會發光的蘑菇精靈村（tools/blender/fairy.py）的 fv-*-low 都在 models/fairy-low.bin，主檔 fairy.bin 只放精細版；
 * 礦車遊樂園（tools/blender/mine.py）的 mn-*-low 都在 models/mine-low.bin，主檔 mine.bin 只放精細版；
 * 元宵燈會（tools/blender/festival.py）的 lf-*-low 都在 models/festival-low.bin，主檔 festival.bin 只放精細版；
 * 電腦版 loadSceneryModels 也會一起下載，低畫質才找得到 -low
 */
export const SCENE_LOW = Object.freeze({ neon: Object.freeze(['nightmarket-low']), water: Object.freeze(['pirate-low']), trees: Object.freeze(['fairy-low']), valley: Object.freeze(['mine-low']), lantern: Object.freeze(['festival-low']) });

/** 一張地圖（不給就是全部）手機要下載的低面數檔 */
export function lowFiles(deco) {
  const decos = deco === undefined ? [...new Set([...Object.keys(HOMES_LOW), ...Object.keys(SCENE_LOW)])] : [deco];
  return [...new Set(decos.flatMap((d) => [HOMES_LOW[d], ...(SCENE_LOW[d] ?? [])].filter(Boolean)))];
}

let meshes = null;
let pending = null;

/** 檔案用 gzip 壓過（招牌的立體字很多，壓完只剩三分之一），解開再解析 */
async function unpack(buffer) {
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return parseForged(await new Response(stream).arrayBuffer());
}

async function fetchScene(name) {
  const url = new URL(`./models/${name}.bin`, import.meta.url);
  if (url.protocol === 'file:') {
    const fs = await import('node:fs');
    return unpack(fs.readFileSync(url));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`場景模型下載失敗（${res.status}）：${url.pathname}`);
  return unpack(await res.arrayBuffer());
}

/** 每個檔案各自記住下載的 Promise；成功的併進 meshes，失敗的下次呼叫會重新下載 */
const loading = new Map();
const failed = new Map();

function loadScenes(names) {
  return Promise.all(names.map((name) => {
    if (!loading.has(name)) {
      loading.set(name, fetchScene(name).then((list) => {
        meshes = Object.assign(meshes ?? {}, list);
        failed.delete(name);
      }, (err) => {
        console.warn(err.message);
        failed.set(name, err.message);
        loading.delete(name);
      }));
    }
    return loading.get(name);
  }));
}

export function loadSceneryModels() {
  // 天燈牌樓的浮雕圖集跟著電腦版的場景模型一起下載（手機只呼叫 loadHomeModels，不會載到）
  return Promise.all([loadScenes([...SCENES, ...lowFiles()]), loadGateRelief()]);
}

/**
 * 只下載房子與場景物件的低面數版（HOMES_LOW 加 SCENE_LOW）：手機畫場景時用。給 deco（賽道的 theme.deco）就只下載那張地圖的檔；
 * 不給（還不知道是哪張地圖）就全部下載。每個檔各自成功或失敗，一個檔載不到不影響其他檔，
 * 載不到的那張地圖退回程式拼的房子
 * @param {string} [deco]
 */
export function loadHomeModels(deco) {
  return loadScenes(lowFiles(deco));
}

/** 只下載道具模型（models/items.bin）：手機不畫場景模型，只要這一個檔 */
export function loadItemModels() {
  return loadScenes(['items']);
}

/** 只下載賽車手模型（models/pilots.bin，tools/blender/pilots.py 產生）：選角畫面與手機只要這一個檔 */
export function loadPilotModels() {
  return loadScenes(['pilots']);
}

/** 賽車手模型有沒有載到；沒載到時回傳失敗原因 */
export function pilotModelsError() {
  if (meshes && Object.keys(meshes).some((k) => k.startsWith('pilot-'))) return null;
  return failed.get('pilots') ?? '賽車手模型還沒下載';
}

/** 道具模型有沒有載到；沒載到時回傳失敗原因 */
export function itemModelsError() {
  if (meshes && Object.keys(meshes).some((k) => k.startsWith('item-'))) return null;
  return failed.get('items') ?? '道具模型還沒下載';
}

if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) await loadSceneryModels();

const shapes = new Map();

/** 一個模型的零件庫；幾何共用，外層每次給新的（kit.js 會把材質快取記在上面，每個場景要分開）；沒載到回傳 null */
export function sceneryKit(THREE, name) {
  if (!meshes) return null;
  if (shapes.has(name)) return { geometries: () => shapes.get(name) };
  const color = new THREE.Color();
  const out = {};
  for (const [full, m] of Object.entries(meshes)) {
    const [model, key] = full.split('|');
    if (model !== name) continue;
    const col = new Float32Array(m.count * 3);
    for (let i = 0; i < m.count; i++) {
      color.setRGB(m.surf[i * 4] / 255, m.surf[i * 4 + 1] / 255, m.surf[i * 4 + 2] / 255, THREE.SRGBColorSpace);
      col.set([color.r, color.g, color.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.count * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    out[key] = g;
  }
  if (!Object.keys(out).length) return null;
  shapes.set(name, out);
  return { geometries: () => out };
}

/** 大門與龍門架的 Blender 模型是照舊路寬做的，這張表是各主題當時的路寬；themes.js、scenery.js 用它算整座要放大幾倍 */
export const MODEL_BUILT_WIDTH = Object.freeze({ water: 255, trees: 220, neon: 240, lantern: 232, valley: 238 });
