// Blender 建好的場景模型（models/*.bin，由 tools/blender 產生）：包成和 kit.js 的零件庫一樣的介面
// 名稱是「模型|材質鍵」；載不到就回傳 null，呼叫端改用程式拼的版本，比賽照常能開
import { parseForged } from './forged.js';

/** 模型檔名（models/<名稱>.bin，對應 tools/blender/<名稱>.py） */
export const SCENES = Object.freeze(['bay', 'coast', 'signs', 'lantern', 'valley', 'canyon', 'trees', 'grove', 'citysigns', 'neon', 'cityfront']);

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

export function loadSceneryModels() {
  pending ??= Promise.allSettled(SCENES.map(fetchScene)).then((list) => {
    meshes = Object.assign({}, ...list.map((r) => r.value));
    for (const r of list) {
      if (r.status === 'rejected') {
        console.warn(r.reason.message);
        pending = null;
      }
    }
  });
  return pending;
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
