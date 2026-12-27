// Blender 建好的場景模型（models/bay.bin，由 tools/blender/bay.py 產生）：包成和 kit.js 的零件庫一樣的介面
// 名稱是「模型|材質鍵」；載不到就回傳 null，呼叫端改用程式拼的版本，比賽照常能開
import { parseForged } from './forged.js';

let meshes = null;
let pending = null;

export function loadSceneryModels() {
  pending ??= (async () => {
    const url = new URL('./models/bay.bin', import.meta.url);
    let buf;
    if (url.protocol === 'file:') {
      const fs = await import('node:fs');
      const b = fs.readFileSync(url);
      buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`場景模型下載失敗（${res.status}）：${url.pathname}`);
      buf = await res.arrayBuffer();
    }
    meshes = parseForged(buf);
  })().catch((e) => {
    console.warn(e.message);
    pending = null;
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
