// 建好的模型（tools/blender 產生的 models/*.bin）：載入、解碼成 three.js 幾何，以及材質編號表
// 瀏覽器用 fetch、Node（測試）用 fs；載過就不再載。buildKart 是同步的，所以畫面開始前要先 await loadForged(quality)

/** 材質編號：鑄造工具寫進每個頂點，著色器依編號決定顏色、粗糙度、金屬度、自發光 */
export const MAT = Object.freeze({
  paint: 0, // 金屬烤漆（玩家顏色）
  brushed: 1, // 髮絲紋鋼：側裙、框架、車門踏板
  cast: 2, // 鑄鐵：引擎室、底盤、輪拱內襯
  polished: 3, // 拋光鋼：排氣、後視鏡支架、鍍鉻
  titanium: 4, // 燒藍鈦
  rubber: 5,
  carbon: 6,
  leather: 7,
  lamp: 8, // 頭燈（冷白發光）
  tail: 9, // 尾燈（紅色發光）
  amber: 10, // 方向燈
  trim: 11, // 霧黑鋼（飾條、柱子、格柵框）
  gap: 12, // 鈑件縫的槽底
  plate: 13, // 車牌底板
  cavity: 14, // 進氣口、網孔的內部（很暗）
  shell: 15, // 尾燈燈殼（深紅）
  glass: 16, // 玻璃（另一個透明網格）
  wrinkle: 17, // 縐紋烤漆（引擎氣門蓋、渦輪蝸殼，顏色跟著引擎代表色）
});

/** 每個材質：[顏色, 粗糙度, 金屬度, 自發光]；paint 和 wrinkle 的顏色由材質本身的顏色（玩家色、引擎代表色）決定 */
export const FORGE_MATERIALS = [
  [0xffffff, 0.3, 0.95, 0],
  [0x9a9fa6, 0.32, 1, 0],
  [0x2c2d30, 0.6, 0.85, 0],
  [0xe2e6ea, 0.08, 1, 0],
  [0x4a5c9a, 0.25, 1, 0],
  [0x0d0d0f, 0.9, 0, 0],
  [0x1c1f25, 0.25, 0.4, 0],
  [0x2a1d18, 0.7, 0, 0],
  [0xe6f0ff, 0.15, 0, 1.2],
  [0xff0505, 0.2, 0, 0.6],
  [0xff8a10, 0.2, 0, 0.6],
  [0x1a1b1e, 0.42, 0.9, 0],
  [0x050506, 0.8, 0.5, 0],
  [0xe4e4de, 0.5, 0.2, 0],
  [0x020203, 0.9, 0.3, 0],
  [0x3a0303, 0.15, 0.3, 0.05],
  [0x0e141b, 0.03, 0.85, 0],
  [0xffffff, 0.62, 0.25, 0],
];

/** 檔名：精細版（high、mid）與手機版分開，手機只下載小的那個 */
export const FORGE_FILES = Object.freeze({ high: 'cars.bin', low: 'cars-low.bin' });
const MAGIC = 0x4752464b; // 'KFRG'

const loaded = { high: null, low: null };
const pending = { high: null, low: null };
const tierOf = (quality) => (quality === 'low' ? 'low' : 'high');

/**
 * 解析二進位檔：'KFRG'、版本、JSON 長度、JSON（每個網格的欄位位移）、資料
 * 位置 int16（依外框量化）、法線 int8×4、材質＋AO＋磨損＋保留 uint8×4、索引 uint16／uint32
 * @param {ArrayBuffer} buf
 */
export function parseForged(buf) {
  const head = new DataView(buf, 0, 12);
  if (head.getUint32(0, true) !== MAGIC) throw new Error('車子模型檔格式不對（不是 KFRG）');
  const len = head.getUint32(8, true);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, len)));
  const base = 12 + len + ((4 - (len % 4)) % 4);
  const out = {};
  for (const [name, m] of Object.entries(info.meshes)) {
    const q = new Int16Array(buf, base + m.pos, m.count * 3);
    const pos = new Float32Array(m.count * 3);
    for (let i = 0; i < pos.length; i++) {
      const a = i % 3;
      pos[i] = m.min[a] + ((q[i] + 32767) / 65534) * (m.max[a] - m.min[a]);
    }
    const n8 = new Int8Array(buf, base + m.nor, m.count * 4);
    const nor = new Float32Array(m.count * 3);
    for (let i = 0; i < m.count; i++) for (let a = 0; a < 3; a++) nor[i * 3 + a] = n8[i * 4 + a] / 127;
    const surf = new Uint8Array(buf.slice(base + m.surf, base + m.surf + m.count * 4));
    const index = m.idx32 ? new Uint32Array(buf.slice(base + m.idx, base + m.idx + m.indexCount * 4)) : new Uint16Array(buf.slice(base + m.idx, base + m.idx + m.indexCount * 2));
    out[name] = { pos, nor, surf, index, count: m.count };
  }
  return out;
}

/** 檔案位置（跟這支程式同一層的 models/） */
const fileUrl = (tier) => new URL(`./models/${FORGE_FILES[tier]}`, import.meta.url);

/**
 * 載入車身模型（同一種畫質只載一次）
 * @param {'high'|'mid'|'low'} quality
 */
export function loadForged(quality = 'high') {
  const tier = tierOf(quality);
  if (loaded[tier]) return Promise.resolve(loaded[tier]);
  pending[tier] ??= (async () => {
    const url = fileUrl(tier);
    let buf;
    if (url.protocol === 'file:') {
      const fs = await import('node:fs');
      const b = fs.readFileSync(url);
      buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`車子模型下載失敗（${res.status}）：${url.pathname}`);
      buf = await res.arrayBuffer();
    }
    loaded[tier] = parseForged(buf);
    return loaded[tier];
  })().catch((e) => {
    pending[tier] = null;
    throw e;
  });
  return pending[tier];
}

/**
 * 已經載好的網格（buildKart 用，同步）；沒載就丟出清楚的錯誤
 * @param {'high'|'mid'|'low'} quality
 * @param {string} name 例如 'f458' 或 'f458-glass'
 */
export function forgedMesh(quality, name) {
  const all = loaded[tierOf(quality)];
  if (!all) throw new Error(`車子模型（${FORGE_FILES[tierOf(quality)]}）還沒載入：畫面開始前要先 await loadForged('${quality}')`);
  const m = all[name];
  if (!m) throw new Error(`車子模型檔裡沒有 ${name}，請執行 npm run forge 重新產生`);
  return m;
}

// Node（測試、工具）直接同步讀檔，不用每個測試自己等
if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
  await Promise.all([loadForged('high'), loadForged('low')]).catch(() => {});
}

const geoCache = new Map();
/**
 * 網格變成 three.js 幾何（同一個名稱與畫質共用）：position、normal、surf（材質編號／AO／磨損，0～1）
 * @param {any} THREE
 * @param {'high'|'mid'|'low'} quality
 * @param {string} name
 */
export function forgedGeometry(THREE, quality, name) {
  const key = `${tierOf(quality)}|${name}`;
  let g = geoCache.get(key);
  if (g) return g;
  const m = forgedMesh(quality, name);
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
  g.setAttribute('surf', new THREE.BufferAttribute(m.surf, 4, true));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  geoCache.set(key, g);
  return g;
}
