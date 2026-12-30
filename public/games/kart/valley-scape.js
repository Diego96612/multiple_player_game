// 裂谷峭壁的岩景（照需求方的大峽谷照片做）：遠景一層層的平頂台地、沿路重複的崖壁段、路邊的橘黃岩柱。
// 模型來自 tools/blender/canyon.py（models/canyon.bin），材質用照片材質（岩壁、岩階、碎石）。
// 位置一律由賽道取樣點和離路距離算出來，沒有寫死的世界座標，地圖放大時會自己跟著變。
import { SHOULDER, groundHeight, lerp, naturalHeight, outside, rand, trackDistance, trackInfo, waterLine } from './terrain.js';
import { photoKit } from './photo-materials.js';
import { material } from './materials.js';
import { sceneryKit } from './scenery-models.js';
import { valleyKeepOut } from './valley.js';

/** 一組 Blender 模型的幾何；少一個就整組不用，呼叫端自己跳過（海灣的 bay-scape.js 也用這幾個工具） */
export function shapes(THREE, names) {
  const out = {};
  for (const name of names) {
    const kit = sceneryKit(THREE, name);
    if (!kit) return null;
    out[name] = kit.geometries();
  }
  return out;
}

/** 大量複製：每個 {x, y, h, rot, scale:[x,y,z], tint} */
export function clones(THREE, geo, mat, list, name, shadow) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3();
  const c = new THREE.Color();
  list.forEach((p, i) => {
    euler.set(0, p.rot ?? 0, 0, 'YXZ');
    m.compose(pos.set(p.x, p.h, p.y), quat.setFromEuler(euler), size.set(...p.scale));
    mesh.setMatrixAt(i, m);
    if (p.tint !== undefined) mesh.setColorAt(i, c.set(p.tint));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  mesh.name = name;
  return mesh;
}

/** 三向投影的頂點輸出：把世界座標與世界法線帶進片段著色器（有實例矩陣時一併乘上去） */
const WORLD_VERTEX = `
  #ifdef USE_INSTANCING
    vec4 vsWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
    vWorldNor = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * objectNormal );
  #else
    vec4 vsWorld = modelMatrix * vec4( transformed, 1.0 );
    vWorldNor = normalize( mat3( modelMatrix ) * objectNormal );
  #endif
  vWorldPos = vsWorld.xyz;`;

const ROCK_FRAGMENT = `
  uniform sampler2D uWallCol, uWallNrh, uFlatCol, uFlatNrh;
  uniform float uWallSize, uFlatSize, uGain, uBump, uRelief;
  uniform vec3 uTint, uLow, uHigh;
  uniform vec2 uStrata;
  varying vec3 vWorldPos;
  varying vec3 vWorldNor;
  // 真凹凸：照高度圖把取樣位置沿著視線往岩面裡推，斜看時高的地方會擋住低的地方，
  // 岩層的邊緣會互相錯開，不是只靠法線騙眼睛。一步一步往下找到第一個
  // 「高度高過目前深度」的位置，再往回插一次，不然會一階一階很明顯。
  vec2 reliefUv( sampler2D nrh, vec2 uv, vec2 dir ) {
    const int STEPS = 6;
    float layer = 1.0 / float( STEPS );
    vec2 stepUv = dir * layer;
    float cur = 1.0;
    vec2 p = uv;
    float h = texture2D( nrh, p ).b;
    for ( int i = 0; i < STEPS; i++ ) {
      if ( h >= cur ) break;
      p -= stepUv;
      cur -= layer;
      h = texture2D( nrh, p ).b;
    }
    vec2 prev = p + stepUv;
    float after = h - cur;
    float before = texture2D( nrh, prev ).b - cur - layer;
    return mix( p, prev, clamp( after / max( after - before, 1e-4 ), 0.0, 1.0 ) );
  }
  vec3 rockBump( vec3 n, float h, vec3 p ) {
    vec3 sx = dFdx( p );
    vec3 sy = dFdy( p );
    vec3 r1 = cross( sy, n );
    vec3 r2 = cross( n, sx );
    float det = dot( sx, r1 );
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    // 側面看過去的窄面 det 會是 0 或溢位，normalize 零向量、Inf 都是 NaN，就退回原本的法線
    vec3 b = abs( det ) * n - grad;
    float l = dot( b, b );
    return l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n;
  }
`;
const ROCK_BLEND = `
  vec3 rn = normalize( vWorldNor );
  vec3 rw = pow( abs( rn ), vec3( 4.0 ) );
  rw /= rw.x + rw.y + rw.z;
  vec2 uzy = vWorldPos.zy / uWallSize;
  vec2 uxy = vWorldPos.xy / uWallSize;
  vec2 uxz = vWorldPos.xz / uFlatSize;
  // 近處才算凹凸：遠看看不出來，而且每個像素要多跑六次取樣
  float rockNear = 1.0 / ( 1.0 + length( vWorldPos - cameraPosition ) * 0.006 );
  #ifdef ROCK_RELIEF
    // 視線在每個投影面上的方向。除以該軸的分量就是「往裡推一單位深度要在平面上走多遠」，
    // 正對著看幾乎不用推，越斜推得越多。夾住避免掠角時推到天邊去
    vec3 rockView = normalize( cameraPosition - vWorldPos );
    float rd = uRelief * rockNear;
    uzy = reliefUv( uWallNrh, uzy, rockView.zy / clamp( abs( rockView.x ), 0.4, 1.0 ) * rd );
    uxy = reliefUv( uWallNrh, uxy, rockView.xy / clamp( abs( rockView.z ), 0.4, 1.0 ) * rd );
    uxz = reliefUv( uFlatNrh, uxz, rockView.xz / clamp( abs( rockView.y ), 0.4, 1.0 ) * rd );
  #endif
  // 同一張圖再用一個大尺度疊上去，整面岩壁才看不出重複
  vec2 wzy = vWorldPos.zy / ( uWallSize * 3.1 ) + 0.27;
  vec3 wallCol = mix( texture2D( uWallCol, uzy ).rgb * rw.x + texture2D( uWallCol, uxy ).rgb * rw.z,
                      texture2D( uWallCol, wzy ).rgb * ( rw.x + rw.z ), 0.32 );
  vec3 rockCol = wallCol + texture2D( uFlatCol, uxz ).rgb * rw.y;
  float rockH = texture2D( uWallNrh, uzy ).b * rw.x + texture2D( uWallNrh, uxy ).b * rw.z + texture2D( uFlatNrh, uxz ).b * rw.y;
  // 砂岩的層色：低處黃褐、高處紅褐
  rockCol *= mix( uLow, uHigh, smoothstep( uStrata.x, uStrata.y, vWorldPos.y ) ) * uTint;
  diffuseColor.rgb *= rockCol * uGain;
  vec3 rockNor = rockBump( rn, rockH * uBump * rockNear, vWorldPos );
`;

/**
 * 岩體（或混凝土構造）的照片材質：垂直面貼岩壁、水平面貼岩階（或碎石），再乘上砂岩的層色。
 * vertex 為 false 時不吃頂點色（給沒有 color 屬性的網格用，例如霓虹高架的橋）。
 * 沒有照片材質時回傳 null，呼叫端改用程式算的岩石材質
 */
export function photoRock(ctx, kit, { wall, flat, wallSize, flatSize, tint, low, high, bump = 2.6, vertex = true, gain = 1.3, relief = 0.04 }) {
  const { THREE } = ctx;
  if (!kit || !ctx.q.pbr) return null;
  const w = kit.maps(wall);
  const f = kit.maps(flat);
  const vec3 = ([r, g, b]) => new THREE.Vector3(r, g, b);
  const rough = Math.min(1, Math.max(0.4, kit.info(wall).rough));
  const uniforms = {
    uWallCol: { value: w.col }, uWallNrh: { value: w.nrh },
    uFlatCol: { value: f.col }, uFlatNrh: { value: f.nrh },
    uWallSize: { value: wallSize }, uFlatSize: { value: flatSize },
    uTint: { value: vec3(tint) }, uLow: { value: vec3(low) }, uHigh: { value: vec3(high) },
    uStrata: { value: new THREE.Vector2(20, 420) },
    uGain: { value: gain }, uBump: { value: bump }, uRelief: { value: relief },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: vertex, roughness: rough, metalness: 0, envMapIntensity: 0.4 });
  mat.uniforms = uniforms; // 場景釋放時會一起釋放這些貼圖
  // 真凹凸只開在高畫質（looks.js 的 relief）：一個像素要多跑六次取樣
  const relieved = !!ctx.q.relief && relief > 0;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vWorldPos;\nvarying vec3 vWorldNor;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${relieved ? '#define ROCK_RELIEF\n' : ''}${ROCK_FRAGMENT}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ROCK_BLEND}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize( ( viewMatrix * vec4( rockNor, 0.0 ) ).xyz );');
  };
  mat.customProgramCacheKey = () => `valley-rock-${wall}-${flat}-${wallSize}-${vertex}-${relieved ? 'r' : 'n'}`;
  return mat;
}

/** 崖壁三段各自的材質：斷崖、岩階、碎石坡；沒有照片材質時一律用程式算的岩石 */
function rockMaterials(ctx) {
  const kit = photoKit(ctx.THREE, ctx.q);
  const made = {
    rock: photoRock(ctx, kit, { wall: 'rockwall', flat: 'rockstep', wallSize: 120, flatSize: 96, tint: [1.0, 0.95, 0.9], low: [1.12, 1.0, 0.82], high: [1.0, 0.78, 0.64] }),
    // 岩階的照片貼得比岩壁小一號：一階只有十幾二十單位高，貼圖太大就只剩一片平塗，看不出岩階的紋理
    ledge: photoRock(ctx, kit, { wall: 'rockstep', flat: 'rockstep', wallSize: 46, flatSize: 58, tint: [1.2, 1.02, 0.78], low: [1.1, 1.04, 0.88], high: [1.04, 0.92, 0.78], bump: 2.8 }),
    scree: photoRock(ctx, kit, { wall: 'scree', flat: 'scree', wallSize: 54, flatSize: 52, tint: [1.52, 1.28, 0.8], low: [1.08, 1.06, 0.94], high: [1.04, 0.96, 0.84], bump: 3.2 }),
  };
  const plain = () => material(ctx, 'rock');
  return { rock: made.rock ?? plain(), ledge: made.ledge ?? plain(), scree: made.scree ?? plain(), photo: !!made.rock };
}

// --- 遠景的平頂台地 ---------------------------------------------------------

/** 賽道的外接圓（中心與半徑）：地圖放大時跟著放大 */
export function trackBounds(track) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of track.pts) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 };
}

/** 一層層的遠景台地：越遠的一層越矮、越藍、越淡（再配合霧） */
const MESA_LAYERS = [
  { ring: 2.20, count: 24, high: 0.20, tint: 0x8a6b55 },
  { ring: 2.85, count: 28, high: 0.175, tint: 0x7c7478 },
  { ring: 3.70, count: 32, high: 0.155, tint: 0x6b7c9c },
  { ring: 4.90, count: 36, high: 0.135, tint: 0x8092b2 },
];

/** 遠景台地的岩層色：原模型只烘了遮蔽，這裡依高度把一層層的砂岩色乘上去（幾何複製一份，不動共用的原件） */
function stratify(THREE, geo) {
  const out = geo.clone();
  const pos = out.attributes.position;
  const col = out.attributes.color.clone();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / 100));
    const band = 0.72 + 0.34 * (0.5 + 0.5 * Math.sin(t * 21 + Math.sin(t * 6.3) * 1.7));
    col.setXYZ(i, col.getX(i) * band * lerp(1.08, 1.0, t), col.getY(i) * band * lerp(1.0, 0.86, t), col.getZ(i) * band * lerp(0.86, 0.76, t));
  }
  out.setAttribute('color', col);
  return out;
}

function buildMesas(ctx) {
  const { THREE, track, q, group } = ctx;
  const geos = shapes(THREE, ['mesa-a', 'mesa-b', 'mesa-c', 'mesa-d']);
  if (!geos) return;
  const names = Object.keys(geos);
  const { cx, cy, r } = trackBounds(track);
  const layers = MESA_LAYERS.slice(0, q.crowd === 1 ? 4 : 3);
  const lists = new Map(names.map((n) => [n, []]));
  layers.forEach((layer, L) => {
    for (let i = 0; i < layer.count; i++) {
      const a = ((i + rand(i, 950 + L) * 0.75) / layer.count) * Math.PI * 2;
      const away = r * layer.ring * (0.86 + rand(i, 960 + L) * 0.3);
      const x = cx + Math.cos(a) * away;
      const y = cy + Math.sin(a) * away;
      if (outside(x, y) < 450) continue; // 離場邊太近的不放，免得擋到路上的視線
      const name = names[Math.floor(rand(i, 970 + L) * names.length) % names.length];
      const height = r * layer.high * (0.72 + rand(i, 980 + L) * 0.56);
      // 名目模型的底半徑約是高的 1.2 倍，再乘上這個係數，台地的寬高比落在 2～3.5 之間
      const wide = (1.0 + rand(i, 990 + L) * 0.8) * height / 100;
      lists.get(name).push({
        x, y, h: Math.min(naturalHeight(track, x, y), 160) - 110, rot: rand(i, 996 + L) * Math.PI * 2,
        scale: [wide, height / 100, wide], tint: layer.tint,
      });
    }
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = 'mesa';
  for (const [name, list] of lists) {
    if (list.length) group.add(clones(THREE, stratify(THREE, geos[name].rock), mat, list, 'mesas', false));
  }
}

// --- 沿路的崖壁段 -----------------------------------------------------------

const CLIFF_LEN = 150;   // 模型的名目長度
const CLIFF_HIGH = 200;  // 模型的名目高度
const CLIFF_STEP = 18;   // 每隔幾個取樣點放一段
const APRON = 30;        // 模型裡碎石坡趾部凸出原點多遠（朝路的那一側，取三種崖壁段裡最大的）

/** 從路邊往外找岩壁：回傳 [崖腳離路多遠, 崖腳高度, 壁頂高度]，找不到回傳 null */
function wallProbe(track, p, side, half) {
  const at = (d) => [p.x + p.nx * d * side, p.y + p.ny * d * side];
  let foot = null;
  for (let d = half + 96; d <= half + 380; d += 16) {
    const [x, y] = at(d);
    if (waterLine(track, x, y) > -20) return null;
    const h = naturalHeight(track, x, y);
    if (foot === null && h > p.z + 30) foot = { d, x, y, h };
    if (foot && h > p.z + 150) {
      let top = h;
      for (let k = d; k <= d + 180; k += 30) {
        const [tx, ty] = at(k);
        top = Math.max(top, naturalHeight(track, tx, ty));
      }
      return { ...foot, top };
    }
  }
  return null;
}

function buildCliffs(ctx) {
  const { THREE, track, q, group } = ctx;
  if (q.crowd !== 1) return;
  const geos = shapes(THREE, ['cliff-a', 'cliff-b', 'cliff-c']);
  if (!geos) return;
  const names = Object.keys(geos);
  const { half, landmarks } = trackInfo(track);
  const { pts, n } = track;
  const lists = new Map(names.map((name) => [name, []]));
  for (let i = 0; i < n; i += CLIFF_STEP) {
    const p = pts[i];
    if (p.wall || p.bridge || p.tunnel) continue;
    for (const side of [-1, 1]) {
      const found = wallProbe(track, p, side, half);
      if (!found) continue;
      if (valleyKeepOut(track, found.x, found.y)) continue;
      if (landmarks.some((m) => Math.hypot(m.x - found.x, m.y - found.y) < m.r + 70)) continue;
      const ground = groundHeight(track, found.x, found.y);
      const height = Math.min(270, Math.max(120, found.top - ground + 30));
      const tall = height / CLIFF_HIGH;
      // 碎石坡往路的方向鋪出去，不可以蓋到護欄外緣
      const deep = Math.min(tall * 0.82, (found.d - half - SHOULDER - 26) / APRON);
      if (deep < 0.5) continue;
      const name = names[Math.floor(rand(i + (side > 0 ? 7000 : 0), 921) * names.length) % names.length];
      const long = (track.spacing * CLIFF_STEP * 1.26) / CLIFF_LEN;
      lists.get(name).push({
        x: found.x, y: found.y, h: ground - 14,
        rot: side > 0 ? Math.PI - p.angle : -p.angle,
        scale: [long, tall, deep],
      });
    }
  }
  const mats = rockMaterials(ctx);
  for (const [name, list] of lists) {
    if (!list.length) continue;
    for (const key of ['rock', 'ledge', 'scree']) {
      if (geos[name][key]) group.add(clones(THREE, geos[name][key], mats[key], list, 'cliff-wall', true));
    }
  }
  return mats;
}

// --- 路邊的橘黃岩柱 ---------------------------------------------------------

function buildPillars(ctx, mats) {
  const { THREE, track, q, group } = ctx;
  const geos = shapes(THREE, ['pillar-a', 'pillar-b', 'pillar-c']);
  if (!geos) return;
  const names = Object.keys(geos);
  const { half, landmarks } = trackInfo(track);
  const { pts, n } = track;
  const lists = new Map(names.map((name) => [name, []]));
  const want = Math.round(16 * q.crowd);
  for (let k = 0; k < 220 && [...lists.values()].reduce((s, l) => s + l.length, 0) < want; k++) {
    const i = Math.floor(rand(k, 931) * n);
    const p = pts[i];
    if (p.wall || p.bridge || p.tunnel) continue;
    const side = rand(k, 932) < 0.5 ? -1 : 1;
    const off = half + SHOULDER + 44 + rand(k, 933) * 150;
    const x = p.x + p.nx * off * side;
    const y = p.y + p.ny * off * side;
    const near = trackDistance(track, x, y);
    if (near.d < half + SHOULDER + 40) continue;
    if (waterLine(track, x, y) > -40 || valleyKeepOut(track, x, y)) continue;
    if (landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + 50)) continue;
    // 太陡的地方站不住，挑比較平的落腳點
    const slope = Math.hypot(naturalHeight(track, x + 10, y) - naturalHeight(track, x - 10, y), naturalHeight(track, x, y + 10) - naturalHeight(track, x, y - 10));
    if (slope > 11) continue;
    const name = names[Math.floor(rand(k, 934) * names.length) % names.length];
    const height = lerp(55, 135, rand(k, 935));
    lists.get(name).push({
      x, y, h: groundHeight(track, x, y) - 4, rot: rand(k, 936) * Math.PI * 2,
      scale: [(0.8 + rand(k, 937) * 0.5) * height / 100, height / 100, (0.8 + rand(k, 938) * 0.5) * height / 100],
    });
  }
  const use = mats ?? rockMaterials(ctx);
  for (const [name, list] of lists) {
    if (!list.length) continue;
    for (const key of ['rock', 'scree']) {
      if (geos[name][key]) group.add(clones(THREE, geos[name][key], use[key], list, 'rock-pillar', true));
    }
  }
}

/** 峽谷的岩景總入口（由 valley.js 的 buildValley 呼叫） */
export function buildValleyScape(ctx) {
  buildMesas(ctx);
  buildPillars(ctx, buildCliffs(ctx));
}
