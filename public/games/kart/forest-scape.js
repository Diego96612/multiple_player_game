// 森林S彎的地被（照參考照片加的）：林緣灌木與蕨類、倒木、長苔石頭、溪邊墊腳石。
// 倒木、苔石、墊腳石、蕨類的幾何來自 tools/blender/grove.py（models/grove.bin，vertex color 低面數物件，
// 這幾樣本來就是渾圓的石頭/木頭，低面數不會露餡）；灌木改用跟遊戲裡其他地圖同一套卡片式植物（plants.js
// 的 scrub），避免又做出一塊塊有稜角的疙瘩。沒有模型（手機、低畫質、載入失敗）就整段不畫，不影響原本的
// 地面與樹，比賽照常能開。位置一律由賽道取樣點、離路距離與 waterLine（離水多近）算出來，沒有寫死的世界座標，
// 地圖放大時會自己跟著變。
//
// 苔石、墊腳石、倒木上的苔蘚改貼 Poly Haven 的照片材質（三向投影，見 photo-triplanar.js）：
// 石頭本體用溪床卵石（mossrock）＋苔蘚（mossgreen）依法線方向混合，往上的面苔蘚多、側面卵石多；
// 沒有照片材質時退回程式算的 rock／smooth 材質，比賽照常能開。
import { WORLD } from './tracks.js';
import { groundHeight, lerp, rand, scatter, trackInfo, waterLine } from './terrain.js';
import { sceneryKit } from './scenery-models.js';
import { material } from './materials.js';
import { instances, pick } from './parts.js';
import { blockedByBuilding, forestSites } from './sites.js';
import { photoKit } from './photo-materials.js';
import { photoDual } from './photo-triplanar.js';
import * as tex from './textures.js';
import * as plant from './plants.js';

/** 一組模型的幾何；缺一個就整組不用，呼叫端退回不畫 */
function shapes(THREE, names) {
  const out = {};
  for (const name of names) {
    const kit = sceneryKit(THREE, name);
    if (!kit) return null;
    out[name] = kit.geometries();
  }
  return out;
}

/** 散布點配上地形高度、朝向、大小；size 用公尺等級的世界單位換算成模型（名目高 100）的縮放倍率 */
function spots(track, { seed, count, clear, box, test, size, wide = 0.3, tilt = 0.1 }) {
  return scatter(track, { seed, count, clear, box, test }).map((p, i) => ({
    x: p.x,
    y: p.y,
    h: groundHeight(track, p.x, p.y) - 1,
    rot: rand(i, seed + 90) * 6.28,
    size: lerp(size[0], size[1], rand(i, seed + 91)) / 100,
    wide: 1 - wide / 2 + rand(i, seed + 92) * wide,
    tilt: (rand(i, seed + 93) - 0.5) * tilt,
    tiltX: (rand(i, seed + 94) - 0.5) * tilt,
    i,
  }));
}

/** 隨機分配模型名稱，分組後各自 instances() 一次（同一組幾何合併成一個 InstancedMesh）；
 * 顏色已經烘在模型的頂點色裡（苔蘚、樹皮、石頭各自有好幾種色調輪流），這裡不用再疊一次實例色 */
function placeModels(ctx, geos, names, list, mats, namePrefix) {
  const { THREE, group } = ctx;
  const groups = new Map(names.map((n) => [n, []]));
  for (const p of list) groups.get(names[Math.floor(rand(p.i, 1200) * names.length) % names.length]).push(p);
  for (const [name, items] of groups) {
    if (!items.length) continue;
    for (const [key, mat] of Object.entries(mats)) {
      if (geos[name][key]) group.add(instances(THREE, geos[name][key], mat, items, { name: `${namePrefix}-${key}` }));
    }
  }
}

const BOX = (margin) => [-margin, -margin, WORLD.w + margin, WORLD.h + margin];

/** 苔石、倒木共用的照片材質：石頭本體（mossrock）往上的面混苔蘚（mossgreen），樹幹（bark／pinebark）
 * 整顆都是同一張，三者都沒有照片材質時各自退回程式算的材質，比賽照常能開 */
function forestMats(ctx) {
  if (ctx.forestMats) return ctx.forestMats;
  const kit = photoKit(ctx.THREE, ctx.q);
  const rock = photoDual(ctx, kit, { wall: 'mossrock', flat: 'mossgreen', wallSize: 34, flatSize: 30 }) ?? material(ctx, 'rock');
  const moss = photoDual(ctx, kit, { wall: 'mossgreen', flat: 'mossgreen', wallSize: 24, flatSize: 24 }) ?? material(ctx, 'smooth');
  const barkBroad = photoDual(ctx, kit, { wall: 'bark', flat: 'bark', wallSize: 58, flatSize: 58 }) ?? material(ctx, 'bark');
  const barkPine = photoDual(ctx, kit, { wall: 'pinebark', flat: 'pinebark', wallSize: 46, flatSize: 46 }) ?? material(ctx, 'bark');
  return (ctx.forestMats = { rock, moss, barkBroad, barkPine });
}

/** 森林S彎的樹幹照片材質（闊葉用 bark、針葉用 pinebark），給 foliage.js 的近景樹用；
 * 沒有照片材質（手機、Node、載入失敗）時回傳 null，呼叫端退回程式算的 bark 材質 */
export function forestBarkMaterial(ctx, species) {
  const kit = photoKit(ctx.THREE, ctx.q);
  return species === 'pine'
    ? (photoDual(ctx, kit, { wall: 'pinebark', flat: 'pinebark', wallSize: 46, flatSize: 46 }))
    : (photoDual(ctx, kit, { wall: 'bark', flat: 'bark', wallSize: 58, flatSize: 58 }));
}

/** 灌木：改用跟峽谷矮松同一套卡片式植物（plants.js 的 scrub），不是 Blender 的疙瘩塊；
 * 樹幹貼闊葉樹皮照片材質，針葉用 Canvas 畫的剪影卡片貼圖（跟遊戲裡所有針葉樹共用同一張） */
function buildShrubs(ctx, list) {
  const { THREE, group, q } = ctx;
  if (!list.length) return;
  const mats = forestMats(ctx);
  const leafMat = (ctx.shrubLeaf ??= new THREE.MeshLambertMaterial({ map: tex.needles(THREE, q.small), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }));
  const tier = q.detail >= 2 ? 2 : q.detail >= 1 ? 1 : 0;
  const groups = new Map([0, 1, 2].map((v) => [v, []]));
  for (const p of list) groups.get(Math.floor(rand(p.i, 1209) * 3) % 3).push(p);
  for (const [variant, items] of groups) {
    if (!items.length) continue;
    // 灌木是小型林緣點綴、數量又多，用簡化版（lod 1）就夠，近看也看不太出來，但三角形省很多
    const { wood, leaf } = plant.tree(THREE, 'scrub', variant, 1, tier);
    if (wood) group.add(instances(THREE, wood, mats.barkBroad, items, { name: 'shrub-bark', color: (_p, i) => pick([0xffffff, 0xe8e2da, 0xf2ece4], rand(i, 1281 + variant)) }));
    if (leaf) group.add(instances(THREE, leaf, leafMat, items, { name: 'shrub-leaf', color: (_p, i) => pick([0x3d5a30, 0x34502a, 0x466538], rand(i, 1291 + variant)) }));
  }
}

/** 林緣層次：灌木、蕨類鋪在路邊，倒木、長苔石頭散在林下（離路 260 以內，不會長進建築） */
function buildUnderstory(ctx) {
  const { THREE, track, q } = ctx;
  const geos = shapes(THREE, ['fern', 'deadlog-a', 'deadlog-b', 'mossrock-a', 'mossrock-b']);
  if (!geos) return;
  const sites = forestSites(track);
  const clearOf = (p) => !sites.length || !blockedByBuilding(sites, { x: p.x, y: p.y, r: 10 });
  const mats = forestMats(ctx);
  const smooth = material(ctx, 'smooth');
  const density = q.crowd;
  const { half } = trackInfo(track);

  const shrubs = spots(track, { seed: 1210, count: Math.round(2200 * density), clear: 20, box: BOX(200), size: [3, 7], wide: 0.4, test: (p) => p.d < half + 132 && p.s < -16 })
    .filter(clearOf);
  buildShrubs(ctx, shrubs);

  const ferns = spots(track, { seed: 1240, count: Math.round(1800 * density), clear: 18, box: BOX(200), size: [2.4, 5.5], wide: 0.3, test: (p) => p.d < half + 92 && p.s < -20 })
    .filter(clearOf);
  placeModels(ctx, geos, ['fern'], ferns, { smooth }, 'fern');

  const logs = spots(track, { seed: 1270, count: Math.round(260 * density), clear: 50, box: BOX(300), size: [32, 68], wide: 0.25, tilt: 0.18, test: (p) => p.d < half + 212 && p.s < -24 })
    .filter(clearOf);
  placeModels(ctx, geos, ['deadlog-a', 'deadlog-b'], logs, { bark: mats.barkBroad, smooth: mats.moss }, 'deadlog');

  const rocks = spots(track, { seed: 1300, count: Math.round(520 * density), clear: 40, box: BOX(260), size: [7, 18], wide: 0.35, test: (p) => p.d < half + 172 && p.s < -10 })
    .filter(clearOf);
  placeModels(ctx, geos, ['mossrock-a', 'mossrock-b'], rocks, { rock: mats.rock, smooth: mats.moss }, 'mossrock');
}

const PROBE_FROM = 14;  // 從路肩外多少公尺開始探水邊
const PROBE_TO = 340;   // 探索距離上限（離路，和其他林下散布一致）
const PROBE_STEP = 8;   // 探索間距

/** 從賽道取樣點往外（側邊 side 是 -1 或 1）探水邊：waterLine 不是單一條線，貼著水的河床、岸邊
 * 本身就有一小段寬度，所以沿著探索線把落在 [lo, hi] 範圍內的位置整段收集起來，
 * 不是只取第一個碰到的點——這樣墊腳石才會一整排沿著溪床排開，不是稀稀落落一顆顆 */
function waterBand(track, p, side, half, lo, hi) {
  const out = [];
  for (let d = half + PROBE_FROM; d <= PROBE_TO; d += PROBE_STEP) {
    const x = p.x + p.nx * d * side;
    const y = p.y + p.ny * d * side;
    const s = waterLine(track, x, y);
    if (s > lo && s < hi) out.push({ x, y });
  }
  return out;
}

/** 收集到的水邊位置配上地形高度、朝向、大小、傾斜（寫法比照 spots()，只是來源是 waterBand 不是 scatter） */
function finalizeBand(track, list, seed, size) {
  return list.map((p, idx) => ({
    x: p.x,
    y: p.y,
    h: groundHeight(track, p.x, p.y) - 1,
    rot: rand(idx, seed + 90) * 6.28,
    size: lerp(size[0], size[1], rand(idx, seed + 91)) / 100,
    wide: 0.85 + rand(idx, seed + 92) * 0.3,
    tilt: (rand(idx, seed + 93) - 0.5) * 0.12,
    tiltX: (rand(idx, seed + 94) - 0.5) * 0.12,
    i: idx,
  }));
}

/**
 * 溪邊墊腳石與長苔岩石：沿著賽道兩側一路探水邊（池塘、溪流、水潭都算），waterLine 落在
 * 範圍內才放——河道經過的路段自然會冒出一排墊腳石，離水很遠的路段自然沒有，不用猜哪裡有水。
 * 畫質較低時探索間距拉大，數量跟著變少（跟其他林下散布的 density 邏輯一致）
 */
function buildStreamBed(ctx) {
  const { THREE, track, q } = ctx;
  const geos = shapes(THREE, ['stone-a', 'stone-b', 'mossrock-a', 'mossrock-b']);
  if (!geos) return;
  const sites = forestSites(track);
  const clearOf = (p) => !sites.length || !blockedByBuilding(sites, { x: p.x, y: p.y, r: 10 });
  const mats = forestMats(ctx);
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const step = Math.round(4 / q.crowd);
  const stoneRaw = [];
  const bankRaw = [];
  for (let i = 0; i < n; i += step) {
    const p = pts[i];
    if (p.wall || p.bridge || p.tunnel) continue;
    for (const side of [-1, 1]) {
      for (const spot of waterBand(track, p, side, half, -14, 26)) if (clearOf(spot)) stoneRaw.push(spot);
      for (const spot of waterBand(track, p, side, half, -46, -8)) if (clearOf(spot)) bankRaw.push(spot);
    }
  }
  placeModels(ctx, geos, ['stone-a', 'stone-b'], finalizeBand(track, stoneRaw, 1340, [10, 20]), { rock: mats.rock, smooth: mats.moss }, 'steppingstone');
  placeModels(ctx, geos, ['mossrock-a', 'mossrock-b'], finalizeBand(track, bankRaw, 1370, [8, 16]), { rock: mats.rock, smooth: mats.moss }, 'bankrock');
}

/** 森林S彎的地被總入口（由 themes.js 的 buildForest 呼叫）；沒有模型就整段跳過。
 * 手機畫質（q.crowd < 1）三角形預算很緊，這一整層地被是額外加的裝飾，不像地面和樹本身不能省，
 * 所以手機版維持原本沒有這層的樣子，其餘畫質才加上去 */
export function buildForestScape(ctx) {
  if (ctx.q.crowd !== 1) return;
  buildUnderstory(ctx);
  buildStreamBed(ctx);
}
