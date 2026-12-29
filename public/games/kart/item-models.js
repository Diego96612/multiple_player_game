// 道具的 3D 造型：全部來自 Blender 建好的 models/items.bin（tools/blender/items.py），不在這裡用程式拼形狀
// 精細版與中畫質用 item-xxx，低畫質與手機用 item-xxx-low；檔案載不到時 itemSet 回傳 null，由呼叫端改畫說明圖
import { itemModelsError, sceneryKit } from './scenery-models.js';

/** 遊戲裡用到的零件（名稱對應 items.py 的 BUILDS） */
export const ITEM_PARTS = Object.freeze(['rocket', 'magnet', 'turtle', 'drum', 'drumsticks', 'banana', 'shield', 'coin', 'box', 'box-trim', 'star']);

/** 說明頁與載不到模型時的替代圖（tools/shot-items.mjs --art 產生） */
export const ITEM_ART = Object.freeze(['rocket', 'magnet', 'turtle', 'drum', 'banana', 'shield', 'coin', 'box', 'stun']);
export const artUrl = (name) => new URL(`./item-art/${name}.png`, import.meta.url).href;

/** 每種材質鍵的質感：粗糙度、金屬度 */
const SURFACE = {
  painted: { roughness: 0.42, metalness: 0.05 },
  metal: { roughness: 0.28, metalness: 0.7 },
  smooth: { roughness: 0.6, metalness: 0 },
  wood: { roughness: 0.72, metalness: 0 },
  glass: { roughness: 0.06, metalness: 0 },
};

/**
 * 玻璃：高透明、邊緣反光（視線越斜越亮、越不透明），不寫深度，畫在不透明物體之後。
 * 只畫正面，問號從玻璃後面看過去不會被同一個箱子的背面再蓋一次，排序不會閃。
 */
export function glassMaterial(THREE, pbr, opacity = 0.18, rim = 0xdff4ff, { clear = true } = {}) {
  const mat = pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, ...SURFACE.glass, envMapIntensity: clear ? 0.9 : 1.6 })
    : new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false });
  // 道具箱：本體壓暗，太陽一照才不會變成一塊白霧，後面的路看得清楚；只留細細的亮邊
  if (clear) mat.color.setHex(0x5f7f8c);
  const [edge, glow, solid] = clear ? ['4.0', '0.5', '0.45'] : ['2.2', '1.1', '0.9'];
  const tint = new THREE.Color(rim);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: tint };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nvoid main() {')
      .replace('#include <opaque_fragment>', `float rimK = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), ${edge} );
  outgoingLight += rimColor * rimK * ${glow};
  diffuseColor.a = mix( diffuseColor.a, ${solid}, rimK );
  #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `item-glass-${pbr}-${clear}`;
  mat.userData.glass = true;
  return mat;
}

const cache = new WeakMap();

/** 一種材質鍵的材質；同一畫質共用，整場只建一次 */
function surface(THREE, key, pbr, store) {
  const id = `${key}|${pbr}`;
  if (!store.has(id)) {
    let mat;
    if (key === 'glow') mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    else if (key === 'glass') mat = glassMaterial(THREE, pbr, 0.5, 0xffffff, { clear: false });
    else if (pbr) mat = new THREE.MeshStandardMaterial({ vertexColors: true, ...(SURFACE[key] ?? SURFACE.painted) });
    else mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.name = `item-${key}`;
    store.set(id, mat);
  }
  return store.get(id);
}

/**
 * 全部道具零件：{ 名稱: [{ key, geo, mat }] }，每個材質鍵一組（InstancedMesh 一組一個繪圖呼叫）。
 * 道具箱的玻璃換成高透明的玻璃材質。items.bin 沒載到就回傳 null。
 * @param {'high'|'mid'|'low'} quality low 用 -low 模型與 Lambert 材質
 */
export function itemSet(THREE, quality = 'high') {
  if (itemModelsError()) return null;
  const low = quality === 'low';
  if (!cache.has(THREE)) cache.set(THREE, new Map());
  const store = cache.get(THREE);
  const id = `set|${quality}`;
  if (store.has(id)) return store.get(id);
  const pbr = !low;
  if (!store.has(`box-glass|${pbr}`)) store.set(`box-glass|${pbr}`, glassMaterial(THREE, pbr));
  const out = {};
  for (const part of ITEM_PARTS) {
    const kit = sceneryKit(THREE, `item-${part}${low ? '-low' : ''}`);
    if (!kit) return null;
    out[part] = Object.entries(kit.geometries()).map(([key, geo]) => ({
      key,
      geo,
      mat: part === 'box' ? store.get(`box-glass|${pbr}`) : surface(THREE, key, pbr, store),
    }));
  }
  store.set(id, out);
  return out;
}

/** 一個零件做成一般的群組（拿在手上的道具，一台車一份），名稱方便測試與除錯 */
export function itemMesh(THREE, parts, name) {
  const g = new THREE.Group();
  g.name = name;
  for (const { geo, mat } of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = !mat.transparent;
    if (mat.userData.glass) m.renderOrder = 2;
    g.add(m);
  }
  return g;
}
