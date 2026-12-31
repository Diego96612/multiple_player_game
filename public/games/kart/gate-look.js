// 天燈山城牌樓（Blender 的 gate-lantern）專用的材質與金色浮雕貼片：
// - 材質鍵 oldpaint（舊朱漆柱身）、carved（石雕柱座）、bronze（古銅金），由 kit.js 的 ctx.surfaceHook 換上；
// - 紅枋的捲草與卷雲、匾額底的滿版捲草、回紋邊條、雀替透雕，是貼在薄面上的浮雕圖集（tools/textures/relief.mjs 產生）。
// 只有載入 Blender 場景模型（電腦版）才會用到；手機走程式版牌樓，不下載圖集。照片材質或圖集沒有時退回一般材質、不貼花紋。
import { material } from './materials.js';
import { fadeNear } from './parts.js';
import { photoKit } from './photo-materials.js';
import { photoDual } from './photo-triplanar.js';

/** 圖集大小與每一塊的位置（像素，左上角為原點）；要和 tools/textures/relief.mjs 的 RELIEF 一樣（單元測試會比對） */
export const RELIEF_SIZE = Object.freeze([2048, 1024]);
export const RELIEF = Object.freeze({
  vine: { x: 0, y: 0, w: 2048, h: 224 },
  cloud: { x: 0, y: 224, w: 2048, h: 192 },
  fret: { x: 0, y: 416, w: 2048, h: 64 },
  plaque: { x: 0, y: 480, w: 1536, h: 512 },
  queti: { x: 1536, y: 480, w: 512, h: 416 },
});

/** 遠處換省面版的距離（世界單位） */
export const GATE_FAR = 900;

let images = null;
let pending = null;

/** 下載浮雕圖集（三張 PNG）；Node 與沒有 createImageBitmap 的環境直接略過。失敗時不貼花紋、比賽照常 */
export function loadGateRelief() {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return Promise.resolve();
  pending ??= Promise.all(['col', 'nrm', 'orm'].map(async (kind) => {
    const res = await fetch(new URL(`./textures/relief_${kind}.png`, import.meta.url));
    if (!res.ok) throw new Error(`浮雕圖集下載失敗（${res.status}）`);
    return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  })).then(([col, nrm, orm]) => { images = { col, nrm, orm }; }, (err) => {
    console.warn(err.message);
    pending = null;
  });
  return pending;
}

/** 用照片的平均亮度把照片「拉平」：平均下來乘 1，只留明暗、凹凸和一點點照片本身的色偏，顏色交給頂點色 */
function flatten(kit, slot, gain) {
  const [r, g, b] = (kit.info(slot)?.avg ?? [128, 128, 128]).map((v) => (v / 255) ** 2.2);
  const k = gain / (1.3 * Math.max(0.02, 0.2126 * r + 0.7152 * g + 0.0722 * b));
  return [k, k, k];
}

/** 舊朱漆：直向刷痕、少數細長裂紋、柔和的光澤，柱腳積灰褪色 */
function oldPaint(ctx, kit) {
  const mat = photoDual(ctx, kit, { wall: 'bark', flat: 'bark', wallSize: 14, flatSize: 14, tint: flatten(kit, 'bark', 1), bump: 0.04, relief: 0 });
  if (!mat) return null;
  mat.envMapIntensity = 0.3;
  const uniforms = { uFoot: { value: ctx.gateFoot } };
  mat.onBeforeCompile = ((before) => (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vGateP;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGateP = transformed;');
    shader.fragmentShader = `uniform float uFoot;\nvarying vec3 vGateP;\n${shader.fragmentShader}`.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // 繞柱子一圈的方向用 cos、sin 取雜訊，沒有接縫；y 拉長成直向的刷痕
    float ga = atan( vGateP.x, vGateP.z - sign( vGateP.z ) * uFoot );
    vec2 gc = vec2( cos( ga ), sin( ga ) );
    float broad = wNoiseG( vec2( gc.x * 5.0 + 11.0, vGateP.y * 0.03 ) ) * 0.5 + wNoiseG( vec2( gc.y * 5.0 + 4.0, vGateP.y * 0.02 ) ) * 0.5;
    float brush = wNoiseG( vec2( gc.x * 34.0 + 7.0, vGateP.y * 0.07 ) ) * 0.5 + wNoiseG( vec2( gc.y * 34.0 + 3.0, vGateP.y * 0.05 ) ) * 0.5;
    // 照片只拿來做細微的明暗，顏色是鮮一點的朱紅
    vec3 photoK = max( triCol * uTint * 1.3, vec3( 0.05 ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), photoK, 0.06 ) / photoK * vec3( 1.25, 0.6, 0.95 );
    diffuseColor.rgb *= 0.74 + 0.3 * broad + 0.26 * brush;
    // 少數幾條細長的裂紋；柱腳積灰、褪色
    float crack = smoothstep( 0.07, 0.0, abs( brush - 0.5 ) ) * smoothstep( 0.58, 0.72, wNoiseG( vec2( gc.x * 9.0 + gc.y * 6.0 + 20.0, vGateP.y * 0.06 ) ) );
    diffuseColor.rgb *= 1.0 - 0.45 * crack;
    float dust = smoothstep( 46.0, 22.0, vGateP.y ) * ( 0.25 + 0.5 * brush );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.20, 0.10, 0.07 ), dust * 0.55 );
    roughnessFactor = 0.58 + 0.2 * brush + 0.15 * dust;
  }`).replace('void main() {', `float wHashG( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float wNoiseG( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wHashG( i ), wHashG( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wHashG( i + vec2( 0.0, 1.0 ) ), wHashG( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
void main() {`);
  })(mat.onBeforeCompile);
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => `${key()}|gate-oldpaint`;
  return mat;
}

/** 各材質鍵的材質（每座牌樓共用，都會靠近鏡頭淡出）；沒有照片材質時退回程式材質 */
function surfaces(ctx) {
  const kit = photoKit(ctx.THREE, ctx.q);
  const have = kit && ctx.q.pbr;
  const carved = have ? photoDual(ctx, kit, { wall: 'washstone', flat: 'washstone', wallSize: 16, flatSize: 16, tint: flatten(kit, 'washstone', 1), bump: 1.6, relief: 0 }) : null;
  if (carved) carved.roughness = 0.9;
  const paint = (have && oldPaint(ctx, kit)) || material(ctx, 'painted', { own: true, roughness: 0.8 });
  const bronze = ctx.q.pbr
    ? new ctx.THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.8, envMapIntensity: 0.9 })
    : material(ctx, 'metal', { own: true });
  // 彩繪的枋、字牌的墨字：消光，夕陽斜照時才不會泛白看不清楚字
  const matte = material(ctx, 'painted', { own: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.25 });
  return { painted: fadeNear(matte), oldpaint: fadeNear(paint), carved: fadeNear(carved || material(ctx, 'stone', { own: true })), bronze: fadeNear(bronze) };
}

/**
 * 掛上 kit.js 的 ctx.surfaceHook：牌樓用的材質鍵換成這裡的材質（牌樓只用淡出版）
 * @param {{THREE:any, q:any}} ctx
 * @param {number} foot 柱子中心離路中心多遠
 */
export function installGateLook(ctx, foot) {
  ctx.gateFoot = foot;
  const mats = (ctx.gateMats ??= surfaces(ctx));
  const before = ctx.surfaceHook;
  ctx.surfaceHook = (kind, fade) => (fade && mats[kind]) || before?.(kind, fade);
}

/**
 * 浮雕貼片的幾何：一片片薄面，位置對齊 tools/blender/signs.py 的 gate_lantern（見該函式的說明）。
 * 每片 {x 面的位置, z0, z1, y0, y1, 圖集區塊, 這片佔區塊的 u 範圍, 明暗}；正反兩面各一片。
 */
export function reliefQuads(foot) {
  const zp = foot - 8.4;
  const out = [];
  /** 一條可以接縫的長條：沿 z 切成整數段，每段剛好是區塊的一個週期 */
  const strip = (x, z0, z1, y0, y1, region, shade = 1) => {
    const r = RELIEF[region];
    const period = ((y1 - y0) * r.w) / r.h;
    const n = Math.max(1, Math.round((z1 - z0) / period));
    for (let i = 0; i < n; i++) {
      for (const s of [-1, 1]) out.push({ x: s * x, z0: z0 + ((z1 - z0) * i) / n, z1: z0 + ((z1 - z0) * (i + 1)) / n, y0, y1, region, u0: 0, u1: 1, shade });
    }
  };
  strip(6.03, -foot - 10, foot + 10, 120.4, 126.6, 'vine'); // 上額枋
  strip(5.53, -foot - 10, foot + 10, 96.3, 101.7, 'cloud'); // 下額枋
  strip(4.43, -65.5, 65.5, 103, 119, 'plaque', 0.5); // 匾額底：壓暗一點，字才跳得出來
  strip(4.53, -zp, zp, 94.85, 96.05, 'fret'); // 額枋下墊板
  strip(5.53, -70, 70, 129.6, 132.4, 'fret'); // 上墊板
  // 雀替：一層層疊密的透雕（側面看是連續的厚度），外兩層原色、裡面幾層暗一點像雕刻的側壁；u=1 那一邊貼著柱子
  for (const s of [-1, 1]) {
    for (let k = 0; k < 15; k++) {
      const x = -2.4 + k * 0.343;
      out.push({ x, z0: s * (zp - 19), z1: s * (zp + 0.5), y0: 81, y1: 96, region: 'queti', u0: 0, u1: 1, shade: k === 0 || k === 14 ? 1 : 0.42 });
    }
  }
  return out;
}

/** 浮雕貼片的網格（一個繪圖呼叫）；圖集還沒載到就回傳 null */
export function reliefMesh(ctx, foot) {
  if (!images) return null;
  const { THREE, q } = ctx;
  const [W, H] = RELIEF_SIZE;
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const index = [];
  for (const p of reliefQuads(foot)) {
    const r = RELIEF[p.region];
    const nx = p.x >= 0 ? 1 : -1;
    const u = (k) => (r.x + 0.5 + (r.w - 1) * k) / W;
    const v = (k) => (r.y + 0.5 + (r.h - 1) * k) / H; // 貼圖不翻轉：v 和影像列同方向，0 在上面
    const corners = [[p.z0, p.y1, p.u0, 0], [p.z1, p.y1, p.u1, 0], [p.z1, p.y0, p.u1, 1], [p.z0, p.y0, p.u0, 1]];
    const base = pos.length / 3;
    for (const [z, y, uu, vv] of corners) {
      pos.push(p.x, y, z);
      nor.push(nx, 0, 0);
      uv.push(u(uu), v(vv));
      col.push(p.shade, p.shade, p.shade);
    }
    // 從法線那一側看要是逆時針（從 +x 看過去，+z 在左手邊）
    const flip = (nx > 0) !== (p.z1 > p.z0);
    index.push(...(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((i) => base + i));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  const texture = (img, srgb) => {
    const t = new THREE.Texture(img);
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = q.aniso ?? 4;
    t.needsUpdate = true;
    return t;
  };
  const maps = (ctx.reliefMaps ??= { map: texture(images.col, true), normalMap: texture(images.nrm, false), orm: texture(images.orm, false) });
  const mat = q.pbr
    ? new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.orm, metalnessMap: maps.orm, roughness: 1, metalness: 1, envMapIntensity: 0.8, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide })
    : new THREE.MeshLambertMaterial({ map: maps.map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, fadeNear(mat));
  mesh.name = 'gate-relief';
  return mesh;
}
