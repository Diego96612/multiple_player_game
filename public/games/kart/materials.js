// PBR 材質：混凝土、磚、木頭、金屬、玻璃……細節貼圖全部現算
// 用法：material(ctx, 'brick', { color: 0xffffff })，顏色來自頂點色 × 實例色 × color
// 細節用「三面投影」貼上去，所以模型不需要整理 UV；手機（low）自動改用便宜的 Lambert
import { clamp01, fbm, lerp, noise2, rand, smooth } from './terrain.js';

/**
 * rough 粗糙度、metal 金屬度、size 一張圖蓋多大（世界單位，車長約 30）、bump 凹凸深度（世界單位）、env 反射強度
 */
export const SURFACES = Object.freeze({
  plaster: { rough: 0.92, metal: 0, size: 60, bump: 0.5 },
  concrete: { rough: 0.88, metal: 0, size: 90, bump: 0.6 },
  brick: { rough: 0.9, metal: 0, size: 24, bump: 0.7 },
  stone: { rough: 0.86, metal: 0, size: 40, bump: 1.2 },
  wood: { rough: 0.78, metal: 0, size: 32, bump: 0.6 },
  tile: { rough: 0.62, metal: 0, size: 22, bump: 1.1 },
  paving: { rough: 0.85, metal: 0, size: 48, bump: 0.5 },
  asphalt: { rough: 0.94, metal: 0, size: 60, bump: 0.35 },
  rock: { rough: 0.95, metal: 0, size: 110, bump: 5 },
  bark: { rough: 0.95, metal: 0, size: 14, bump: 0.9 },
  painted: { rough: 0.45, metal: 0.1, size: 70, bump: 0.05 },
  metal: { rough: 0.38, metal: 0.85, size: 50, bump: 0.12 },
  glass: { rough: 0.08, metal: 0.55, size: 120, bump: 0, env: 1.6 },
  smooth: { rough: 0.7, metal: 0, size: 100, bump: 0 },
});

const grain = (u, v, cells, seed, octaves = 4) => fbm(u * cells, v * cells, octaves, seed, cells);
/** 磚塊類圖樣：回傳 [離縫多遠 0~1, 這塊的編號] */
function courses(u, v, cols, rows, gap, shift = 0.5) {
  const y = v * rows;
  const row = Math.floor(y);
  const x = u * cols + (row % 2) * shift;
  const col = ((Math.floor(x) % cols) + cols) % cols;
  const fx = x - Math.floor(x);
  const fy = y - row;
  const edge = Math.min(Math.min(fx, 1 - fx) / cols, Math.min(fy, 1 - fy) / rows);
  return [smooth(0, gap, edge), row * cols + col, fx, fy];
}

/** 每種表面在 (u, v) 的 [明暗, 高低, 粗糙]，都是 0~1，可以無縫重複 */
const PATTERNS = {
  plaster: (u, v) => {
    const a = grain(u, v, 6, 900);
    const b = grain(u, v, 40, 901, 2);
    return [0.82 + a * 0.2 + b * 0.06, a * 0.4 + b * 0.6, 0.8 + b * 0.2];
  },
  concrete: (u, v) => {
    const a = grain(u, v, 5, 910);
    const b = grain(u, v, 36, 911, 2);
    const [k, id] = courses(u, v, 2, 3, 0.006, 0);
    return [(0.74 + a * 0.28 + rand(id, 912) * 0.06) * lerp(0.72, 1, k), k * 0.7 + b * 0.3, 0.75 + a * 0.25];
  },
  brick: (u, v) => {
    const [k, id] = courses(u, v, 4, 10, 0.012);
    const b = grain(u, v, 32, 920, 3);
    return [lerp(0.72, 0.72 + rand(id, 921) * 0.3, k) + (b - 0.5) * 0.18, k * 0.75 + b * 0.25, lerp(1, 0.82, k)];
  },
  stone: (u, v) => {
    const [k, id] = courses(u + (noise2(u * 8, v * 8, 930, 8) - 0.5) * 0.03, v + (noise2(u * 8, v * 8, 931, 8) - 0.5) * 0.03, 3, 5, 0.022);
    const b = grain(u, v, 18, 932);
    return [lerp(0.5, 0.74 + rand(id, 933) * 0.24, k) + (b - 0.5) * 0.2, k * 0.6 + b * 0.4, 0.8 + b * 0.2];
  },
  wood: (u, v) => {
    const y = v * 6;
    const row = Math.floor(y);
    const f = y - row;
    const k = smooth(0, 0.05, Math.min(f, 1 - f));
    const ring = fbm(u * 3 + rand(row, 940) * 3, v * 48, 3, 941 + row, 0);
    return [(0.7 + rand(row, 942) * 0.18 + ring * 0.2) * lerp(0.5, 1, k), k * 0.6 + ring * 0.4, 0.75 + ring * 0.25];
  },
  tile: (u, v) => {
    const [, id, fx, fy] = courses(u, v, 6, 6, 0.02);
    const round = Math.sin(fx * Math.PI);
    return [(0.72 + rand(id, 950) * 0.26) * lerp(0.6, 1, smooth(0, 0.22, fy)), round * 0.55 + (1 - fy) * 0.45, 0.75 + (1 - round) * 0.25];
  },
  paving: (u, v) => {
    const [k, id] = courses(u, v, 4, 4, 0.008);
    const b = grain(u, v, 24, 960, 3);
    return [lerp(0.6, 0.78 + rand(id, 961) * 0.16, k) + (b - 0.5) * 0.12, k * 0.8 + b * 0.2, 0.8 + b * 0.2];
  },
  asphalt: (u, v) => {
    const a = grain(u, v, 5, 970);
    const b = grain(u, v, 90, 971, 2);
    return [0.72 + a * 0.2 + (b - 0.5) * 0.32, b, 0.8 + a * 0.2];
  },
  rock: (u, v) => {
    const a = 1 - Math.abs(grain(u, v, 4, 980, 5) * 2 - 1);
    const b = 1 - Math.abs(grain(u, v, 14, 981, 4) * 2 - 1);
    return [0.55 + a * 0.3 + b * 0.18, a * 0.65 + b * 0.35, 0.85 + b * 0.15];
  },
  bark: (u, v) => {
    const a = 1 - Math.abs(fbm(u * 12, v * 3, 4, 990, 0) * 2 - 1);
    const edge = smooth(0, 0.12, Math.min(u, 1 - u, v, 1 - v));
    return [0.55 + a * 0.42 * edge, a * edge, 0.9];
  },
  painted: (u, v) => {
    const a = grain(u, v, 6, 1000);
    return [0.93 + a * 0.07, a, 0.7 + a * 0.3];
  },
  metal: (u, v) => {
    const a = grain(u, v, 5, 1010);
    const b = fbm(u * 60, v * 4, 2, 1011, 0);
    return [0.86 + a * 0.14, b, 0.6 + a * 0.4];
  },
};
PATTERNS.glass = PATTERNS.smooth = null;

/** 細節貼圖：R 明暗、G 高低、B 粗糙 */
export function detailTexture(THREE, kind, size, aniso = 4) {
  const f = PATTERNS[kind];
  if (!f) return null;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [a, h, r] = f(x / size, y / size);
      const q = (y * size + x) * 4;
      data[q] = clamp01(a) * 255;
      data[q + 1] = clamp01(h) * 255;
      data[q + 2] = clamp01(r) * 255;
      data[q + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** 螢幕導數算出來的細凹凸：把高度 h 換成歪過去的法線（路面與人行道共用） */
export const SCREEN_BUMP = `
vec3 roadBump( vec3 n, float h, float face ) {
  vec3 sx = dFdx( - vViewPosition );
  vec3 sy = dFdy( - vViewPosition );
  vec3 r1 = cross( sy, n );
  vec3 r2 = cross( n, sx );
  float det = dot( sx, r1 ) * face;
  vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
  // 側面看過去的窄面 det 會是 0 或溢位，normalize 零向量、Inf 都是 NaN，就退回原本的法線
  vec3 b = abs( det ) * n - grad;
  float l = dot( b, b );
  return l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n;
}
`;

/** 把後面的改寫接在原本的改寫之後（同一個材質可以同時有細節、風吹、近處淡出） */
export function chain(material, key, patch) {
  const before = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey;
  const had = Object.hasOwn(material, 'customProgramCacheKey');
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    patch(shader);
  };
  material.customProgramCacheKey = () => `${had ? beforeKey.call(material) : ''}|${key}`;
  return material;
}

/** 三面投影的細節：明暗乘進顏色、高低做成凹凸、粗糙乘進粗糙度 */
export function addDetail(THREE, material, map, size, bump) {
  const uniforms = { uDetail: { value: map }, uDetailSize: { value: 1 / size }, uDetailBump: { value: bump } };
  material.userData.detail = map; // scene.dispose() 會一起釋放
  return chain(material, 'detail', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vTriPos;\nvarying vec3 vTriNor;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTriPos = position;\n  vTriNor = normal;');
    const helpers = `
      uniform sampler2D uDetail;
      uniform float uDetailSize, uDetailBump;
      varying vec3 vTriPos;
      varying vec3 vTriNor;
      vec3 triDetail() {
        vec3 w = pow( abs( normalize( vTriNor ) ), vec3( 6.0 ) );
        w /= w.x + w.y + w.z;
        vec3 p = vTriPos * uDetailSize;
        return texture2D( uDetail, p.zy ).rgb * w.x + texture2D( uDetail, p.xz ).rgb * w.y + texture2D( uDetail, p.xy ).rgb * w.z;
      }
      vec3 bumpNormal( vec3 n, float h, float face ) {
        vec3 sx = dFdx( - vViewPosition );
        vec3 sy = dFdy( - vViewPosition );
        vec3 r1 = cross( sy, n );
        vec3 r2 = cross( n, sx );
        float det = dot( sx, r1 ) * face;
        vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
        // 側面看過去的窄面（雨遮、樓板邊緣）det 會是 0 或溢位，normalize 零向量、Inf 都是 NaN，就退回原本的法線
        vec3 b = abs( det ) * n - grad;
        float l = dot( b, b );
        return l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n;
      }
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${helpers}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec3 surfaceDetail = triDetail();\n  diffuseColor.rgb *= surfaceDetail.r * 1.12;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= surfaceDetail.b;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = bumpNormal( normal, surfaceDetail.g * uDetailBump, faceDirection );');
  });
}

/**
 * 取得一種表面的材質；同樣的參數共用同一個材質
 * @param {{THREE:any,q:any,materials?:Map<string,any>}} ctx
 * @param {keyof typeof SURFACES} kind
 * @param {object} [o] 其他 Three.js 材質參數（color、side、emissive、map、transparent……）；own: true 時不共用
 */
export function material(ctx, kind, { own = false, ...o } = {}) {
  const { THREE, q } = ctx;
  const s = SURFACES[kind];
  if (!s) throw new Error(`沒有這種表面：${kind}`);
  const store = (ctx.materials ??= new Map());
  const plain = Object.values(o).every((v) => typeof v !== 'object' || v === null);
  const key = `${kind}${JSON.stringify(o)}`;
  if (!own && plain && store.has(key)) return store.get(key);
  let mat;
  if (!q.pbr) {
    const { roughness: _r, metalness: _m, envMapIntensity: _e, ...rest } = o;
    mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...rest });
  } else {
    mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: s.rough, metalness: s.metal, envMapIntensity: s.env ?? 1, ...o });
    if (PATTERNS[kind]) {
      const name = `map:${kind}`;
      if (!store.has(name)) store.set(name, detailTexture(THREE, kind, q.small, q.aniso));
      addDetail(THREE, mat, store.get(name), s.size, s.bump);
    }
  }
  mat.name = kind;
  if (!own && plain) store.set(key, mat);
  return mat;
}

/** 給金屬和玻璃反射用的環境圖：天空漸層、地平線和地面（貼到 scene.environment，Three.js 會自己做模糊） */
export function environmentMap(THREE, mood, w = 64, h = 32) {
  const [zenith, horizon, ground, sun] = [mood.zenith, mood.horizon, mood.groundLight, mood.sunColor].map((c) => new THREE.Color(c));
  const dir = new THREE.Vector3(...mood.sun).normalize();
  const data = new Uint8Array(w * h * 4);
  const c = new THREE.Color();
  const d = new THREE.Vector3();
  for (let y = 0; y < h; y++) {
    const lat = ((y + 0.5) / h - 0.5) * Math.PI;
    for (let x = 0; x < w; x++) {
      const lon = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      d.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
      if (d.y >= 0) c.copy(horizon).lerp(zenith, d.y ** 0.5);
      else c.copy(horizon).lerp(ground, smooth(0, -0.12, d.y)).multiplyScalar(lerp(1, 0.55, smooth(0, -0.5, d.y)));
      c.lerp(sun, smooth(0.8, 1, d.dot(dir)) * 0.8).convertLinearToSRGB();
      data.set([clamp01(c.r) * 255, clamp01(c.g) * 255, clamp01(c.b) * 255, 255], (y * w + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
