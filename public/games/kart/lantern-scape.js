// 天燈山城的地景（照石巷＋山坡霧氣的參考照片做）：老街房屋牆面與瓦頂改貼照片材質、環繞半山腰的雲霧帶、
// 山坡茶園梯田的矮灌木列。紅燈籠、廟宇牌樓、天燈、櫻花樹等原創識別元素維持原樣，不照參考照片改。
// 位置一律由賽道取樣點、離路距離與地形高度算出來，沒有寫死的世界座標，地圖放大時會自己跟著變。
import { WORLD } from './tracks.js';
import { groundHeight, lerp, naturalHeight, outside, rand, scatter, trackDistance, trackInfo, waterLine } from './terrain.js';
import { photoKit } from './photo-materials.js';
import { photoDual, photoTone } from './photo-triplanar.js';
import { material } from './materials.js';
import { instances, pick } from './parts.js';
import * as tex from './textures.js';
import * as plant from './plants.js';
import { mergeParts } from './models.js';

/** 照實景圖重做的老街範圍：第一座牌樓往回、往前多遠（沿路的世界單位）；兩側是白牆黑瓦的老屋和石欄杆 */
const OLD_STREET = { back: 420, ahead: 1250 };

/** 這個取樣點在不在老街範圍裡 */
export function inOldStreet(track, seg) {
  if (track.theme.deco !== 'lantern') return false;
  const d = (seg - track.gates[0]) * track.spacing;
  return d >= -OLD_STREET.back && d <= OLD_STREET.ahead;
}

/** 老街的房子款式：w 沿街的寬、d 進深（tools/blender/lantern.py 的 street_* 模型本身的大小，擺的時候再乘 HOUSE_SCALE；原點在量體中心的地面，正面朝 +z） */
export const STREET_HOUSES = Object.freeze({
  streethouse: { w: 52, d: 38 }, // 白灰牆黑瓦兩層屋（含出簷）
  horsehouse: { w: 48, d: 52 },  // 馬頭牆山牆朝路（含座頭）
  teahouse: { w: 64, d: 54 },    // 綠瓦紅柱的開放茶亭（含翹角）
});
/** 模型放大的倍率：和路寬、燈柱、櫻花比起來才不像模型屋（屋頂到燈柱一半以上），門窗跟著等比例放大 */
export const HOUSE_SCALE = 1.35;
const HOUSE_FRONT = 89; // 房子正面離路緣多遠（路寬加倍後照路緣算，原本路寬 232 時離中心線 205）
const GATE_CLEAR = 60;   // 牌樓前後這麼遠以內不放房子
const PLINTH = 10;       // 腳下高低差的上限：模型的石台基往地下做 8（放大後約 10.8），低的那一邊露出台基
const houseCache = new WeakMap();

/** 沿著賽道 u（從第一座牌樓起算的路程）、往 side 側離中心線 off 的世界座標 */
export function streetPoint(track, u, side, off) {
  const { pts, n } = track;
  const k = track.gates[0] + u / track.spacing;
  const i = Math.floor(k);
  const a = pts[((i % n) + n) % n];
  const b = pts[(((i + 1) % n) + n) % n];
  const f = k - i;
  const nx = lerp(a.nx, b.nx, f);
  const ny = lerp(a.ny, b.ny, f);
  return { x: lerp(a.x, b.x, f) + nx * side * off, y: lerp(a.y, b.y, f) + ny * side * off, z: lerp(a.z, b.z, f), nx, ny };
}

/**
 * 老街兩側的房子（蓋房子的 lantern-street.js 和種樹的人共用，樹要避開這些範圍）：
 * 沿路一棟接一棟、正面朝路、正面大致對齊在離路緣 89，棟距 20～60（中間由矮圍牆接起來），牌樓前後 60 以內不放，
 * 腳下高低差太大（會浮空或插進山坡）的空地跳過。牌樓過後右手邊第一棟是茶亭。
 * @returns {{x:number, y:number, r:number, rot:number, h:number, size:number, kind:string, side:number, u:number, w:number}[]}
 *   x、y 世界平面座標，r 佔地半徑（含屋簷），rot 模型的轉角（+z 朝路），h 地面高度，u 沿街路程，w 沿街寬（含縮放）
 */
export function oldStreetHouses(track) {
  if (track.theme.deco !== 'lantern') return [];
  if (houseCache.has(track)) return houseCache.get(track);
  const { half } = trackInfo(track);
  const out = [];
  for (const side of [1, -1]) {
    let u = -OLD_STREET.back + 20;
    let tea = side > 0;
    for (let k = 0; u < OLD_STREET.ahead - 20; k++) {
      const seed = k * 2 + (side > 0 ? 1 : 0);
      const size = (0.94 + rand(seed, 2101) * 0.12) * HOUSE_SCALE;
      const kind = u > GATE_CLEAR && tea ? 'teahouse' : rand(seed, 2102) < 0.52 ? 'streethouse' : 'horsehouse';
      const { w: w0, d: d0 } = STREET_HOUSES[kind];
      const [w, d] = [w0 * size, d0 * size];
      // 牌樓前後空出來：整棟跨進去的話直接跳到牌樓後面
      if (u + w > -GATE_CLEAR && u < GATE_CLEAR) { u = GATE_CLEAR + 4; continue; }
      if (u + w > OLD_STREET.ahead - 20) break;
      const front = half + HOUSE_FRONT + rand(seed, 2103) * 5;
      const c = streetPoint(track, u + w / 2, side, front + d / 2);
      const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 0]].map(([a, b]) => {
        const p = streetPoint(track, u + w / 2 + (a * w) / 2, side, front + d / 2 + (b * d) / 2);
        return { ...p, g: groundHeight(track, p.x, p.y) };
      });
      const lows = corners.map((p) => p.g);
      const ok = Math.max(...lows) - Math.min(...lows) < PLINTH
        && corners.every((p) => trackDistance(track, p.x, p.y).d > half + 80 && waterLine(track, p.x, p.y) < -8);
      // 放不下就往前挪一小段再試，棟距才不會因為一塊斜坡空出一大截
      if (!ok) { u += 10; continue; }
      // 地面高度取最高的角：低的那一邊露出石砌台基（台基往地下做了 PLINTH 那麼深），不會浮空，也不會整棟插進山坡
      out.push({ x: c.x, y: c.y, r: Math.hypot(w, d) / 2 + 4, rot: Math.atan2(-c.nx * side, -c.ny * side), h: Math.max(...lows) - 1.5, size, kind, side, u: u + w / 2, w });
      if (kind === 'teahouse') tea = false;
      u += w + 20 + rand(seed, 2104) * 40;
    }
  }
  houseCache.set(track, out);
  return out;
}

// --- 圓燈籠（燈籠串、廟前的燈籠） -------------------------------------------

/**
 * 天燈山城的紅燈籠：和 models.js 的 lantern() 一樣大（半徑 5.9、高約 10.4），但燈身改成 24 段，
 * 每隔一段往外鼓一點做出 12 根縱向的竹骨稜線，上下木蓋、金圈也是 24 段，近看不會是多邊形。
 * 手機（fine 為 false）沿用面數少的版本
 * @param {any} THREE
 * @param {boolean} [fine]
 */
export function roundLantern(THREE, fine = true) {
  const seg = fine ? 24 : 10;
  const line = fine
    ? [[0.6, -5.2], [2.4, -5.05], [3.9, -4.4], [5.0, -3.3], [5.65, -1.8], [5.9, 0], [5.65, 1.8], [5.0, 3.3], [3.9, 4.4], [2.4, 5.05], [0.6, 5.2]]
    : [[0.6, -5.2], [4.6, -3.4], [5.9, 0], [4.6, 3.4], [0.6, 5.2]];
  const pos = [];
  const index = [];
  for (const [r, y] of line) {
    const bulge = 1 - Math.abs(y) / 5.4;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const rib = fine ? 1 + 0.04 * bulge * (i % 2 === 0 ? 1 : -0.4) : 1;
      pos.push(Math.cos(a) * r * rib, y, Math.sin(a) * r * rib);
    }
  }
  for (let j = 0; j < line.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * seg + i;
      const b = j * seg + ((i + 1) % seg);
      index.push(a, b + seg, a + seg, a, b, b + seg);
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setIndex(index);
  body.computeVertexNormals();
  const parts = [
    { geo: body, color: 0xff4a2a, shade: (_x, y) => 1.08 - Math.abs(y) * 0.05 },
    { geo: new THREE.CylinderGeometry(3.2, 3.6, 1.8, seg), at: [0, 5.6, 0], color: 0x2a1a12 },
    { geo: new THREE.CylinderGeometry(3.6, 3.2, 1.8, seg), at: [0, -5.6, 0], color: 0x2a1a12 },
    { geo: new THREE.CylinderGeometry(3.7, 3.7, 0.4, seg), at: [0, 4.6, 0], color: 0xe6b84a },
    { geo: new THREE.CylinderGeometry(3.7, 3.7, 0.4, seg), at: [0, -4.6, 0], color: 0xe6b84a },
    { geo: new THREE.CylinderGeometry(0.35, 0.35, 2.2, 6), at: [0, 7.4, 0], color: 0x2a1a12 },
    { geo: new THREE.CylinderGeometry(0.2, 0.5, 4.6, fine ? 8 : 4), at: [0, -9.2, 0], color: 0xd8301e },
  ];
  if (fine) parts.push({ geo: new THREE.CylinderGeometry(0.9, 0.9, 0.9, 8), at: [0, -6.4, 0], color: 0xe6b84a });
  return mergeParts(THREE, parts);
}

/**
 * 紅燈籠老街與牌樓梁下的布面燈籠（和 roundLantern 一樣大，掛的位置不用改）：12 根直向竹骨鼓起、骨上顏色深一點，
 * 燈身像裡面點著燈透光，中段偏橘亮、往上下兩端漸暗成深紅（不是一整顆飽和的純紅）；上下各一個小的暗金車削蓋（有厚度、一道唇），
 * 下面一顆金色結和一小束黃穗。發光材質不吃光，明暗全靠頂點色。手機（fine 為 false）段數少
 * @param {any} THREE
 * @param {boolean} [fine]
 */
export function clothLantern(THREE, fine = true) {
  const seg = fine ? 24 : 10;
  const rings = fine ? 10 : 4;
  const pos = [];
  const col = [];
  const index = [];
  const c = new THREE.Color();
  const [mid, body, end] = [new THREE.Color(0xe8642c), new THREE.Color(0xc8321e), new THREE.Color(0x6e140e)];
  for (let j = 0; j <= rings; j++) {
    const y = -4.9 + (9.8 * j) / rings;
    const t = Math.abs(y) / 4.9;
    const r = 0.9 + 5.0 * Math.sqrt(Math.max(0, 1 - t * t)) ** 1.15;
    // 中段到兩端：亮橘 → 紅 → 深紅
    c.copy(mid).lerp(body, Math.min(1, t * 1.6)).lerp(end, Math.max(0, t - 0.55) / 0.45);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const bone = fine && i % 2 === 0; // 竹骨：鼓出來、顏色深
      const k = bone ? 1 + 0.06 * (1 - t) : 1;
      pos.push(Math.cos(a) * r * k, y, Math.sin(a) * r * k);
      const d = bone ? 0.72 : 1;
      col.push(c.r * d, c.g * d, c.b * d);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * seg + i;
      const b = j * seg + ((i + 1) % seg);
      index.push(a, b + seg, a + seg, a, b, b + seg);
    }
  }
  const skin = new THREE.BufferGeometry();
  skin.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  skin.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  skin.setIndex(index);
  skin.computeVertexNormals();
  const n = fine ? 16 : 8;
  // 暗金蓋：車削一圈唇邊，上下對稱
  const cap = (flip) => {
    if (!fine) return new THREE.CylinderGeometry(flip ? 2.8 : 2.0, flip ? 2.0 : 2.8, 1.4, n).translate(0, flip ? -0.7 : 0.7, 0);
    const line = [[0.4, 0], [2.7, 0], [2.9, 0.25], [2.8, 0.7], [2.2, 0.9], [2.0, 1.4], [0.5, 1.5]].map(([r, y]) => new THREE.Vector2(r, flip ? -y : y));
    return new THREE.LatheGeometry(flip ? line.reverse() : line, n);
  };
  const parts = [
    { geo: skin },
    { geo: cap(false), at: [0, 4.75, 0], color: 0x8a6420 },
    { geo: cap(true), at: [0, -4.75, 0], color: 0x8a6420 },
    { geo: new THREE.CylinderGeometry(0.3, 0.3, 2.2, 6), at: [0, 7.3, 0], color: 0x2a1a12 },
    { geo: new THREE.CylinderGeometry(0.75, 0.55, 1.0, n), at: [0, -6.8, 0], color: 0xb08a2a },
    { geo: new THREE.CylinderGeometry(0.35, 0.8, 3.8, fine ? 10 : 5), at: [0, -9.2, 0], color: 0xe0a830 },
  ];
  return mergeParts(THREE, parts);
}

// --- 老街房屋的牆面與瓦頂照片材質 -------------------------------------------

/**
 * 天燈山城專用的牆面／瓦頂材質：stone（房屋牆基、台階、擋土牆）→ 粗石砌牆、
 * brick（磚造民宅）→ 紅磚牆、plaster（灰泥牆、廟宇紅牆）→ 洗石子牆面、
 * oldtile（老街房屋的素瓦屋頂，見 buildings.js 的 oldHouseKit 樣式 0）→ 風化陶瓦。
 * 廟宇、寶塔、涼亭的琉璃瓦（kit.js 的 'tile' 原樣，不是 'oldtile'）刻意不換，維持原創的紅綠琉璃色；
 * 沒有照片材質（手機、Node、載入失敗）時每一種都退回原本程式算的材質，比賽照常能開
 */
function lanternWallMaterials(ctx) {
  if (ctx.lanternWalls) return ctx.lanternWalls;
  const kit = photoKit(ctx.THREE, ctx.q);
  const made = {
    stone: photoDual(ctx, kit, { wall: 'stonewall', flat: 'stonewall', wallSize: 34, flatSize: 34, tint: [1.02, 0.98, 0.92], bump: 2.0 }),
    brick: photoDual(ctx, kit, { wall: 'redbrick', flat: 'redbrick', wallSize: 22, flatSize: 22, bump: 1.6 }),
    plaster: photoDual(ctx, kit, { wall: 'washstone', flat: 'washstone', wallSize: 50, flatSize: 50, bump: 1.2 }),
    // 陶瓦照片本身已經是紅褐色，tint 補綠補藍拉回曬過的橘褐陶土色（和海灣的 roof 一樣），頂點色只給中性淺色，紅色不會乘兩次
    oldtile: photoDual(ctx, kit, { wall: 'rooftile', flat: 'rooftile', wallSize: 20, flatSize: 20, tint: [2.0, 2.7, 4.6], bump: 1.6 }),
  };
  // 手機不貼照片，底色改用照片的平均色，不然配合照片調的淺色頂點色會整棟發白
  const plain = (kind, slot, tint) => {
    const color = photoTone(ctx.THREE, kit, slot, tint);
    return material(ctx, kind, { own: true, ...(color ? { color } : {}) });
  };
  const mats = {
    stone: made.stone ?? plain('stone', 'stonewall', [1.02, 0.98, 0.92]),
    brick: made.brick ?? plain('brick', 'redbrick'),
    plaster: made.plaster ?? plain('plaster', 'washstone'),
    oldtile: made.oldtile ?? plain('tile', 'rooftile', [2.0, 2.7, 4.6]),
  };
  return (ctx.lanternWalls = mats);
}

/** 掛上 ctx.photoWall（kit.js 用來換材質的鉤子）；只有天燈山城的 ctx 會呼叫這個函式，
 * 其他地圖沒有這個鉤子，kit.js 照舊用程式算的材質，不受影響 */
export function installLanternWalls(ctx) {
  const mats = lanternWallMaterials(ctx);
  ctx.photoWall = (kind) => mats[kind];
}

// --- 環繞半山腰的雲霧帶 ------------------------------------------------------

/** 場地外緣往外 d 的等距線上取點：直線段＋四個圓角，跟 terrain.js 的 outside() 量的是同一條等距線，
 * 山城的遠山顏色分層（terrain.js 的 LANTERN_RIDGE）就是照這個距離分層，霧帶貼著同一圈才會對得上 */
function worldRing(d, perSide = 26, perCorner = 12) {
  const { w, h } = WORLD;
  const pts = [];
  const edge = (x0, y0, x1, y1) => {
    for (let i = 0; i < perSide; i++) pts.push([lerp(x0, x1, i / perSide), lerp(y0, y1, i / perSide)]);
  };
  const corner = (cx, cy, from, to) => {
    for (let i = 0; i < perCorner; i++) {
      const a = lerp(from, to, i / perCorner);
      pts.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d]);
    }
  };
  const HALF = Math.PI / 2;
  edge(0, -d, w, -d);
  corner(w, 0, -HALF, 0);
  edge(w + d, 0, w + d, h);
  corner(w, h, 0, HALF);
  edge(w, h + d, 0, h + d);
  corner(0, h, HALF, Math.PI);
  edge(-d, h, -d, 0);
  corner(0, 0, Math.PI, Math.PI + HALF);
  return pts;
}

const MIST_DIST = 1350; // 離場地多遠（跟遠山中層藍灰色開始的距離差不多，見 terrain.js 的 LANTERN_RIDGE）
const MIST_LOW = 70;    // 霧帶底部高度
const MIST_HIGH = 440;  // 霧帶頂部高度（半透明貼圖本身上下邊緣已經柔化，山頭不會被霧蓋住）

/** 把環繞山腰的霧帶做成一圈朝內的直立薄帶，貼 mistBand 貼圖（上下邊緣柔化、橫向有濃淡起伏） */
function buildMist(ctx) {
  const { THREE, group } = ctx;
  const ring = worldRing(MIST_DIST).map(([x, y], i) => [x + (rand(i, 1870) - 0.5) * 220, y + (rand(i, 1871) - 0.5) * 220]);
  const n = ring.length;
  const pos = [];
  const uv = [];
  const idx = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = ring[i];
    const u = along / 420; // 每 420 世界單位重複一次霧帶貼圖的橫向花紋
    pos.push(x, MIST_LOW, y, x, MIST_HIGH, y);
    uv.push(u, 0, u, 1);
    const [nx, ny] = ring[(i + 1) % n];
    along += Math.hypot(nx - x, ny - y);
    const b = ((i + 1) % n) * 2;
    idx.push(i * 2, i * 2 + 1, b, i * 2 + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 不是發光體，跟著場景一起做色調對應，才會跟周圍天色、遠山融在一起，不會像貼上去的一片白牆
  const mat = new THREE.MeshBasicMaterial({
    map: tex.mistBand(THREE, ctx.q.small), color: 0xecf1f9, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
  });
  mat.name = 'lantern-mist';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mist-band';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  group.add(mesh);
}

// --- 茶園梯田的矮灌木列 ------------------------------------------------------

const TEA_TANGENT_E = 60; // 量測等高線切線方向的取樣半徑（比地形雜訊的尺度大，量到的是整片坡地的走向）
const TEA_FLAT_E = 8;     // 判斷腳下是不是平台的取樣半徑
const TEA_FLAT_SLOPE = 0.16; // 坡度在這個門檻以內才算「平台」，適合種一排茶樹
const TEA_ROW_GAP = 2.6;  // 同一排茶樹叢的間距
const TEA_ROW_LEN = 9;    // 一排最多幾叢

/** 這一點附近的坡度（跟 terrain.js 的 steepness 同一招，但取樣半徑配合茶園的尺度） */
function teaSlope(track, x, y) {
  const dx = naturalHeight(track, x + TEA_FLAT_E, y) - naturalHeight(track, x - TEA_FLAT_E, y);
  const dy = naturalHeight(track, x, y + TEA_FLAT_E) - naturalHeight(track, x, y - TEA_FLAT_E);
  return Math.hypot(dx, dy) / (2 * TEA_FLAT_E);
}

/** 等高線切線方向（垂直於坡度方向），取樣半徑比較大，量到的是整片坡地大致的走向，不會被局部的平台雜訊帶偏 */
function teaTangent(track, x, y) {
  const dx = naturalHeight(track, x + TEA_TANGENT_E, y) - naturalHeight(track, x - TEA_TANGENT_E, y);
  const dy = naturalHeight(track, x, y + TEA_TANGENT_E) - naturalHeight(track, x, y - TEA_TANGENT_E);
  const len = Math.hypot(dx, dy) || 1;
  return [-dy / len, dx / len];
}

/**
 * 從一個起點沿著等高線走出一排茶樹叢的位置：每一步都重新量切線方向，坡地有彎就跟著彎，
 * 形成弧形的茶樹列；一離開平台（踩到梯田的坎）就提早結束這一排，不會種到陡坡上
 */
function teaRow(track, x0, y0, seed) {
  const pts = [];
  let x = x0;
  let y = y0;
  let [tx, ty] = teaTangent(track, x, y);
  if (rand(seed, 1951) < 0.5) { tx = -tx; ty = -ty; }
  for (let i = 0; i < TEA_ROW_LEN; i++) {
    const h = naturalHeight(track, x, y);
    if (h < 24 || teaSlope(track, x, y) > TEA_FLAT_SLOPE) break;
    pts.push({ x, y });
    const [ntx, nty] = teaTangent(track, x, y);
    const same = ntx * tx + nty * ty >= 0; // 跟上一步同方向的那一側，前進方向才不會忽然反過來
    tx = same ? ntx : -ntx;
    ty = same ? nty : -nty;
    x += tx * TEA_ROW_GAP;
    y += ty * TEA_ROW_GAP;
  }
  return pts;
}

/** 山坡上整排整排的茶樹叢：離路有一段距離（避開老街房屋與路面）、长在地勢較高又平緩的梯田面上 */
function buildTeaTerraces(ctx) {
  const { THREE, track, q, group } = ctx;
  if (q.crowd !== 1) return; // 手機畫質的三角形預算很緊，這層是額外的裝飾，跳過不影響比賽
  const { half, landmarks } = trackInfo(track);
  const anchors = scatter(track, {
    seed: 1900, count: 2600, clear: 260, box: [-200, -200, WORLD.w + 200, WORLD.h + 200],
    test: (p) => p.d < half + 907 && p.s < -40 && !landmarks.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < m.r + 70),
  });
  const rows = [];
  for (const a of anchors) {
    if (rows.length > 95) break;
    const row = teaRow(track, a.x, a.y, a.i);
    if (row.length >= 4) rows.push(row);
  }
  const list = rows.flatMap((row, r) => row.map((p, i) => ({
    x: p.x, y: p.y, h: groundHeight(track, p.x, p.y) - 0.6,
    rot: rand(r * 97 + i, 1960) * 6.28, size: (0.6 + rand(r * 97 + i, 1961) * 0.3),
    wide: 0.85 + rand(r * 97 + i, 1962) * 0.3, tilt: 0, tiltX: 0, i: r * 97 + i,
  })));
  if (!list.length) return;
  const tier = q.detail >= 2 ? 2 : 1;
  const leafMat = (ctx.teaLeaf ??= new THREE.MeshLambertMaterial({ map: tex.needles(THREE, q.small), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }));
  const barkMat = material(ctx, 'bark');
  const TEA_GREEN = [0x33502a, 0x3c5c30, 0x2b4524, 0x435f36];
  const groups = new Map([0, 1, 2].map((v) => [v, []]));
  for (const p of list) groups.get(Math.floor(rand(p.i, 1963) * 3) % 3).push(p);
  for (const [variant, items] of groups) {
    if (!items.length) continue;
    const { wood, leaf } = plant.tree(THREE, 'scrub', variant, 1, tier);
    if (wood) group.add(instances(THREE, wood, barkMat, items, { name: 'tea-bush-wood', color: () => 0x6a4b38 }));
    if (leaf) group.add(instances(THREE, leaf, leafMat, items, { name: 'tea-bush-leaf', color: (_p, i) => pick(TEA_GREEN, rand(i, 1964 + variant)) }));
  }
}

/**
 * 天燈山城的地景總入口（由 themes.js 的 buildLantern 呼叫）：加霧帶和茶園。
 * 牆面材質的鉤子（installLanternWalls）要在蓋房子之前先掛上去，所以 buildLantern 自己在最前面呼叫，
 * 這裡不重複叫一次
 */
export function buildLanternScape(ctx) {
  buildMist(ctx);
  buildTeaTerraces(ctx);
}
