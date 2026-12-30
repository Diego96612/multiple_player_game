// 道具的 3D 造型：全部來自 Blender 建好的 models/items.bin（tools/blender/items.py），不在這裡用程式拼形狀
// 精細版與中畫質用 item-xxx，低畫質與手機用 item-xxx-low；檔案載不到時 itemSet 回傳 null，由呼叫端改畫說明圖
import { itemModelsError, sceneryKit } from './scenery-models.js';

/** 遊戲裡用到的零件（名稱對應 items.py 的 BUILDS） */
export const ITEM_PARTS = Object.freeze([
  'rocket', 'magnet', 'turtle', 'drum', 'drumsticks', 'banana', 'shield', 'coin', 'box', 'box-trim', 'star',
  'flytrap-leaves', 'flytrap-stem', 'flytrap-head', 'flytrap-top', 'flytrap-bottom', // 食人花：底葉、莖（遊戲裡沿曲線變形）、頭座、上下兩片捕蟲葉
]);

/** 說明頁與載不到模型時的替代圖（tools/shot-items.mjs --art 產生） */
export const ITEM_ART = Object.freeze(['rocket', 'magnet', 'turtle', 'drum', 'banana', 'shield', 'flytrap', 'coin', 'box', 'stun']);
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

/**
 * 道具箱的邊框與問號自己發一點光（照頂點色發光）：黃色問號、白色邊框在白天的砂岩前、夜裡的霓虹旁都跳得出來，
 * 黑色的問號外框幾乎不發光，仍然是一圈黑邊，問號才不會糊成一團。
 */
const TRIM_GLOW = 0.45;

function trimMaterial(THREE, pbr) {
  const mat = pbr ? new THREE.MeshStandardMaterial({ vertexColors: true, ...SURFACE.painted }) : new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vColor.rgb * ${TRIM_GLOW.toFixed(2)};`);
  };
  mat.customProgramCacheKey = () => `item-box-trim-${pbr}`;
  mat.name = 'item-box-trim';
  return mat;
}

/**
 * 道具箱外圍的光暈：一片永遠面向鏡頭的方形，推到箱子後面，中間被箱子擋住，只從外圍透出一圈柔和的暖光。
 * 和箱子共用同一個實例矩陣（位置、大小），只用位置和大小、不跟著轉。一個繪圖呼叫，手機也畫得起
 */
const HALO = { size: 64, back: 13.3, color: [1.6, 1.15, 0.35], opacity: 0.5 };

function haloMaterial(THREE) {
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(...HALO.color) }, uOpacity: { value: HALO.opacity } }]),
    vertexShader: `
      varying vec2 vHalo;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vHalo = position.xy * 2.0;
        mat4 world = modelMatrix * instanceMatrix;
        float size = length( world[ 0 ].xyz );
        vec4 mvPosition = viewMatrix * vec4( world[ 3 ].xyz, 1.0 );
        mvPosition.z -= size * ${HALO.back.toFixed(1)};
        mvPosition.xy += position.xy * size * ${HALO.size.toFixed(1)};
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vHalo;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float a = 1.0 - smoothstep( 0.0, 1.0, length( vHalo ) );
        gl_FragColor = vec4( uColor, a * a * uOpacity );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  mat.name = 'item-box-halo';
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
 * 道具箱的玻璃換成高透明的玻璃材質、邊框與問號會發光，另外多一組 box-halo 光暈。items.bin 沒載到就回傳 null。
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
  if (!store.has(`box-trim|${pbr}`)) store.set(`box-trim|${pbr}`, trimMaterial(THREE, pbr));
  const out = {};
  for (const part of ITEM_PARTS) {
    const kit = sceneryKit(THREE, `item-${part}${low ? '-low' : ''}`);
    if (!kit) return null;
    const own = part === 'box' ? store.get(`box-glass|${pbr}`) : part === 'box-trim' ? store.get(`box-trim|${pbr}`) : null;
    out[part] = Object.entries(kit.geometries()).map(([key, geo]) => ({ key, geo, mat: own ?? surface(THREE, key, pbr, store) }));
  }
  // 光暈不是 Blender 模型，是一片方形加上自己的著色器
  if (!store.has('box-halo')) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.userData.shared = true;
    store.set('box-halo', { key: 'halo', geo, mat: haloMaterial(THREE) });
  }
  out['box-halo'] = [store.get('box-halo')];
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
