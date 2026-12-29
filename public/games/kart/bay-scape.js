// 海灣環道的海岸地景（照需求方的海灘日出照片做）：長滿樹的海岬、遠處越遠越淡藍的小島、
// 沙灘上的礁石與漂流木。岩岸本體來自 tools/blender/coast.py（models/coast.bin），岩面貼海岸岩石的照片材質。
// 樹冠（灌木、棕櫚）改用跟森林S彎同一套卡片式植物（plants.js），種在岩岸本體的土坡上，不是 Blender
// 疊出來的多面體：近處海岬（buildHeadlands）用完整的卡片樹叢，遠處小島（buildFarIsles）用卡片數更少的
// 十字面片低細節版，跟其他地圖的遠景樹是同一招。位置一律由賽道取樣點和離路距離算出來，
// 沒有寫死的世界座標，地圖放大時會自己跟著變。
import { SHOULDER, bayIsles, groundHeight, lerp, outside, rand, trackDistance, trackInfo, waterLine } from './terrain.js';
import { photoKit } from './photo-materials.js';
import { material } from './materials.js';
import { clones, photoRock, shapes, trackBounds } from './valley-scape.js';
import { plantKit } from './foliage.js';
import { instances, pick } from './parts.js';
import * as plant from './plants.js';

/** 海岬與小島的名目尺寸：半徑 100、水面以上高 100（coast.py 裡的 MOUND_PROFILE） */
const ISLE_R = 100;
const ISLE_H = 100;

/** 土坡的半徑比例（跟 coast.py 的 MOUND_PROFILE 對齊，只取岩岸以上「長草的土坡」那一段），
 * 用來在海岬／小島的坡面上找樹冠的落點：給一個高度比例 t（0 岩岸頂、1 丘頂），內插出半徑比例 */
const SLOPE_PROFILE = [[0.1, 0.97], [0.3, 0.88], [0.52, 0.74], [0.72, 0.56], [0.88, 0.36], [1, 0]];
function slopeRadius(t) {
  for (let i = 1; i < SLOPE_PROFILE.length; i++) {
    const [t0, r0] = SLOPE_PROFILE[i - 1];
    const [t1, r1] = SLOPE_PROFILE[i];
    if (t <= t1 || i === SLOPE_PROFILE.length - 1) return r0 + (r1 - r0) * ((t - t0) / (t1 - t0 || 1));
  }
  return 0;
}

/** 累積「面積」表：越往下（t 越小）半徑越大，同一個高度區間裡的實際面積也越大，
 * 樹叢落點如果只是均勻取 t，丘頂附近（半徑小）反而會被種得太密、山腳（半徑大）太疏——
 * 這裡依半徑（約等於環帶的周長）當權重算累積分布，取亂數時用反函數找回 t，疏密才會跟著
 * 實際地表面積走，整片坡才看得出來是鋪滿的，不是只有稜線附近有樹 */
const SLOPE_AREA = (() => {
  const steps = 48;
  const rows = [{ t: 0, cum: 0 }];
  let cum = 0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const r0 = slopeRadius((i - 1) / steps);
    const r1 = slopeRadius(t);
    cum += ((r0 + r1) / 2) * (1 / steps);
    rows.push({ t, cum });
  }
  return rows;
})();
function areaAt(t) {
  for (let i = 1; i < SLOPE_AREA.length; i++) {
    if (t <= SLOPE_AREA[i].t) {
      const a = SLOPE_AREA[i - 1];
      const b = SLOPE_AREA[i];
      return a.cum + (b.cum - a.cum) * ((t - a.t) / (b.t - a.t));
    }
  }
  return SLOPE_AREA[SLOPE_AREA.length - 1].cum;
}
/** 面積累積值（areaAt() 算出來的那種單位，不是 0～1 的比例）反查回高度比例 t */
function areaWeightedT(target) {
  for (let i = 1; i < SLOPE_AREA.length; i++) {
    if (target <= SLOPE_AREA[i].cum) {
      const a = SLOPE_AREA[i - 1];
      const b = SLOPE_AREA[i];
      return a.t + (b.t - a.t) * ((target - a.cum) / (b.cum - a.cum || 1));
    }
  }
  return 1;
}

/** 植物的品種與顏色：跟路邊的海岸植物共用同一套色調（foliage.js 的 LOOK.water），
 * 島上的樹冠和岸邊的路樹看起來才是同一片植被，不是兩套不搭的美術。h 比路邊版本大很多——
 * 海岬、小島是整座上百公尺的地形，單棵路邊樹的尺寸種上去會變成稀疏的小點，蓋不滿一座山丘；
 * 這裡的每一叢代表「一叢灌木／一小片林冠」而不是單一棵樹，放大尺寸幾乎不用多花三角形
 * （同一份幾何，縮放是免費的），用這個辦法把坡面鋪滿，比狂加數量省面得多 */
const CANOPY_LOOK = {
  leaf: { species: 'broad', tones: [0x6b8442, 0x5e7a3c, 0x7a9150, 0x55703a], h: 14 },
  scrub: { species: 'scrub', tones: [0x72854e, 0x647a44, 0x808f5a, 0x5a6f3e], h: 8.5 },
  palm: { species: 'palm', tones: [0x6f8f44, 0x7d9a4c, 0x63853e], h: 6 },
};

/**
 * 在一座海岬／小島的土坡上找 n 個落點：局部座標的角度與高度比例先用亂數決定，
 * 半徑照 slopeRadius() 算，再用這座島實際的位置、半徑、露出水面的高度、轉向換算成世界座標——
 * 跟 Blender 的土丘本體共用同一份 bayIsles()，地圖放大、海岬變大變小時樹冠會自己跟著變。
 * @param {{x:number,y:number,r:number,h:number,rot:number}} m 一座海岬／小島（bayIsles() 的一筆）
 * @param {number} seed 這一批落點的亂數種子（每座島、每個樹種要給不同的，落點才不會重複）
 * @param {number} n 落點數
 * @param {{from?:number, to?:number}} o from／to 是高度比例範圍（0 岩岸頂、1 丘頂）
 */
function slopeSpots(m, seed, n, { from = 0.16, to = 0.94 } = {}) {
  const out = [];
  const aFrom = areaAt(from);
  const aTo = areaAt(to);
  for (let j = 0; j < n; j++) {
    const a = rand(j, seed) * Math.PI * 2 + m.rot;
    // 面積均勻取樣：山腳（半徑大、面積多）取到的機會跟著變多，不會都擠在丘頂附近
    const t = areaWeightedT(lerp(aFrom, aTo, rand(j, seed + 1)));
    const localR = slopeRadius(t) * m.r;
    out.push({
      x: m.x + Math.cos(a) * localR,
      y: m.y + Math.sin(a) * localR,
      h: -m.r * 0.1 + t * m.h,
      rot: rand(j, seed + 2) * 6.28,
      k: rand(j, seed + 3),
      tilt: (rand(j, seed + 4) - 0.5) * 0.14,
      tiltX: (rand(j, seed + 5) - 0.5) * 0.14,
    });
  }
  return out;
}

/** 岩面的材質：有照片材質就用海岸岩石三向投影，沒有就退回程式算的岩石 */
function coastRock(ctx) {
  const kit = photoKit(ctx.THREE, ctx.q);
  // 海岸岩石是潮水打出來的深褐色岩面，沒有砂岩那種層色，所以上下兩段的色偏都接近 1
  const made = photoRock(ctx, kit, {
    wall: 'coastrock', flat: 'coastrock', wallSize: 76, flatSize: 52,
    tint: [1.0, 0.98, 0.94], low: [0.94, 0.96, 0.98], high: [1.04, 1.02, 0.96], bump: 2.2,
  });
  return made ?? material(ctx, 'rock');
}

/** 樹冠與漂流木：頂點色，實例色負責遠近的染藍 */
function plainMaterial(THREE, name) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = name;
  return mat;
}

/** 把一批 {x, y, h, rot, scale, tint} 依材質鍵分別掛上去 */
function addAll(ctx, geos, name, list, mats, shadow) {
  if (!list.length) return;
  for (const [key, mat] of Object.entries(mats)) {
    if (geos[name][key]) ctx.group.add(clones(ctx.THREE, geos[name][key], mat, list, name, shadow));
  }
}

// --- 海岬與近處的島 ---------------------------------------------------------

function buildHeadlands(ctx, rock) {
  const { THREE, track, q, group } = ctx;
  // 只有電視單人畫質用精緻的海岬，分割畫面與手機改用面數只有三分之一的小島模型
  // （名目尺寸一樣，剪影差不多，省很多面）；精緻版才種棕櫚，跟原本只有海岬（不是小島替身）有棕櫚一致
  const fine = q.detail > 1;
  const geos = shapes(THREE, fine ? ['headland-a', 'headland-b', 'headland-c'] : ['islet-a', 'islet-b', 'islet-c']);
  if (!geos) return;
  const names = Object.keys(geos);
  const lists = new Map(names.map((n) => [n, []]));
  const isles = bayIsles(track);
  for (const [i, m] of isles.entries()) {
    const name = names[Math.floor(m.k * names.length) % names.length];
    lists.get(name).push({
      x: m.x, y: m.y, h: -m.r * 0.1, rot: m.rot,
      scale: [m.r / ISLE_R, m.h / ISLE_H, m.r / ISLE_R],
      tint: i % 2 ? 0xf2f6f4 : 0xffffff,
    });
  }
  const mats = { rock, canopy: plainMaterial(THREE, 'headland-canopy') };
  for (const [name, list] of lists) addAll({ ...ctx, group }, geos, name, list, mats, false);
  buildIslandCanopy(ctx, isles, fine);
}

/** 海岬／小島土坡上的樹冠：闊葉樹叢＋矮灌叢鋪滿坡面，精緻版（海岬）再加幾棵棕櫚；
 * 跟森林S彎一樣改用 plants.js 的卡片式植物，不是 Blender 的多面體。模型快取鍵跟 foliage.js
 * 的路邊樹用同一套格式（species|variant|lod），同一張地圖的島上樹冠與路邊樹種、變化相同時
 * 會共用同一份幾何，不用重建 */
function buildIslandCanopy(ctx, isles, fine) {
  const { THREE, group, q } = ctx;
  if (!isles.length) return;
  const k = plantKit(ctx);
  const tier = k.tier;
  // 海岬／小島離路最近也有 400 以上，近似「遠一點的路邊樹」那一段，一律用簡化版（lod 1）：
  // 省下大量三角形，近看仍是真的葉子剪影，不是疙瘩
  const lod = 1;
  const leafMat = (species) => (species === 'palm'
    ? k.leaf('frond', k.map('frond', q.small), { trans: 0.3, amp: 1.6 })
    : species === 'scrub'
      ? k.leaf('needles', k.map('needles', q.small), { trans: 0.35 })
      : k.leaf('leaves', k.map('leaves'), { trans: 0.5 }));
  // 依樹種收集所有島的落點（{..., size}），最後才按變化分組、一次 instances()
  const bucket = { leaf: [], scrub: [], palm: [] };
  const addSpots = (kind, spots, hRange) => {
    const spec = CANOPY_LOOK[kind];
    for (const p of spots) bucket[kind].push({ ...p, size: (spec.h * lerp(hRange[0], hRange[1], p.k)) / 100 });
  };
  isles.forEach((m, i) => {
    const area = Math.max(0.35, m.r / 130); // 島越大、樹叢越多
    addSpots('leaf', slopeSpots(m, 2010 + i * 97, Math.round((fine ? 140 : 52) * area * q.crowd), { from: 0.14, to: 0.96 }), [0.75, 1.35]);
    addSpots('scrub', slopeSpots(m, 2040 + i * 97, Math.round((fine ? 90 : 34) * area * q.crowd), { from: 0.1, to: 0.7 }), [0.75, 1.35]);
    if (fine) {
      const palmN = Math.max(2, Math.min(6, Math.round(4 * area)));
      addSpots('palm', slopeSpots(m, 2070 + i * 97, palmN, { from: 0.1, to: 0.5 }), [0.85, 1.25]);
    }
  });
  for (const [kind, list] of Object.entries(bucket)) {
    if (!list.length) continue;
    const spec = CANOPY_LOOK[kind];
    for (let v = 0; v < 3; v++) {
      const part = list.filter((_, idx) => idx % 3 === v);
      if (!part.length) continue;
      const model = k.geo(`${spec.species}|${v}|${lod}`, () => plant.tree(THREE, spec.species, v, lod, tier));
      const tone = (p) => pick(spec.tones, p.k);
      if (model.wood) group.add(instances(THREE, model.wood, k.bark(spec.species), part, { name: 'island-trunks', color: () => 0xffffff }));
      if (model.leaf) group.add(instances(THREE, model.leaf, leafMat(spec.species), part, { color: tone, name: 'island-canopy' }));
    }
  }
}

// --- 遠處的小島（越遠越淡藍） -----------------------------------------------

/** 一層層往外排的小島：半徑與高度都照賽道外接圓算，越遠的一層越小、越偏藍 */
const ISLE_LAYERS = [
  { ring: 1.55, count: 14, size: 0.075, tint: 0xc4d2d2 },
  { ring: 2.10, count: 16, size: 0.062, tint: 0xa8bccc },
  { ring: 2.95, count: 18, size: 0.05, tint: 0x93aec6 },
  { ring: 4.10, count: 20, size: 0.04, tint: 0x8aa6c0 },
];

function buildFarIsles(ctx) {
  const { THREE, track, q, group } = ctx;
  const geos = shapes(THREE, ['islet-a', 'islet-b', 'islet-c']);
  if (!geos) return;
  const names = Object.keys(geos);
  const { cx, cy, r } = trackBounds(track);
  const layers = ISLE_LAYERS.slice(0, q.detail > 1 ? 4 : q.crowd === 1 ? 3 : 2);
  const lists = new Map(names.map((n) => [n, []]));
  const canopyAt = []; // 每座島的 {x,y,r,h,rot,tint}，給 buildFarCanopy 種低細節的樹冠billboard
  layers.forEach((layer, L) => {
    const count = Math.max(6, Math.round(layer.count * q.crowd));
    for (let i = 0; i < count; i++) {
      const a = ((i + rand(i, 870 + L) * 0.8) / count) * Math.PI * 2;
      const away = r * layer.ring * (0.88 + rand(i, 880 + L) * 0.26);
      const x = cx + Math.cos(a) * away;
      const y = cy + Math.sin(a) * away;
      // 只放在海上，而且要離場邊夠遠，才不會擋到路上的視線
      if (outside(x, y) < 420 || waterLine(track, x, y) < 320) continue;
      const name = names[Math.floor(rand(i, 890 + L) * names.length) % names.length];
      const wide = r * layer.size * (0.7 + rand(i, 900 + L) * 0.7);
      const rot = rand(i, 910 + L) * Math.PI * 2;
      const height = wide * (0.3 + rand(i, 920 + L) * 0.22);
      lists.get(name).push({
        x, y, h: -wide * 0.12, rot,
        scale: [wide / ISLE_R, height / ISLE_H, wide / ISLE_R],
        tint: layer.tint,
      });
      canopyAt.push({ x, y, r: wide, h: height, rot, tint: layer.tint });
    }
  });
  // 遠景不吃照片材質，一律用頂點色的 Lambert，省貼圖也省面
  const mats = { rock: plainMaterial(THREE, 'far-isle-rock'), canopy: plainMaterial(THREE, 'far-isle') };
  for (const [name, list] of lists) addAll({ ...ctx, group }, geos, name, list, mats, false);
  buildFarCanopy(ctx, canopyAt);
}

/** 把樹冠的綠色跟這一層小島的大氣染色（越遠越偏藍白）混一點，太接近染色本身（幾乎是白的）
 * 會讓樹冠看起來像一朵雲，不像樹，所以只混一部分 */
const mixHex = (leaf, tint, t) => {
  const lr = (leaf >> 16) & 255; const lg = (leaf >> 8) & 255; const lb = leaf & 255;
  const tr = (tint >> 16) & 255; const tg = (tint >> 8) & 255; const tb = tint & 255;
  const mix = (a, b) => Math.round(a + (b - a) * t);
  return (mix(lr, tr) << 16) | (mix(lg, tg) << 8) | mix(lb, tb);
};

/** 遠處小島的樹冠：卡片數少的低細節版——每座島只種幾張十字面片billboard（跟遊戲裡其他
 * 遠景樹同一招，plant.farTree()，不是完整的卡片樹），面數幾乎可以忽略 */
function buildFarCanopy(ctx, islands) {
  const { THREE, group, q } = ctx;
  if (!islands.length) return;
  const k = plantKit(ctx);
  const mat = k.leaf('far', k.map('treeShapes', q.small), { trans: 0.2, amp: 0.8 });
  const geo = k.geo('far|false', () => plant.farTree(THREE, 'broad'));
  const list = [];
  islands.forEach((m, idx) => {
    // 卡片數少的低細節版：billboard 很便宜（一張才 4 個三角形），用量多一點也不心疼，
    // 才不會變成光禿禿的綠色土堆
    const n = Math.max(4, Math.round(8 + m.r / 30));
    for (const p of slopeSpots(m, 2500 + idx * 53, n, { from: 0.08, to: 0.92 })) {
      const leaf = pick(CANOPY_LOOK.leaf.tones, p.k);
      list.push({ ...p, size: (m.r * 0.3) / 100, tint: mixHex(leaf, m.tint, 0.4) });
    }
  });
  if (list.length) group.add(instances(THREE, geo, mat, list, { color: (p) => p.tint, shadow: false, name: 'far-isle-canopy' }));
}

// --- 沙灘上的礁石與漂流木 ---------------------------------------------------

/**
 * 沿著水線找落點：離路夠遠、離水線在 [近, 遠] 這個範圍內（負數是在岸上）
 * @returns [{x, y, i}]
 */
function shoreSpots(track, { seed, want, from, to, clear, gap }) {
  const { half, landmarks } = trackInfo(track);
  const { pts, n } = track;
  const out = [];
  for (let k = 0; k < want * 28 && out.length < want; k++) {
    const p = pts[Math.floor(rand(k, seed) * n)];
    if (p.bridge || p.tunnel) continue;
    const side = rand(k, seed + 1) < 0.5 ? -1 : 1;
    const off = half + SHOULDER + clear + rand(k, seed + 2) ** 1.4 * 520;
    const x = p.x + p.nx * off * side;
    const y = p.y + p.ny * off * side;
    const s = waterLine(track, x, y);
    if (s < from || s > to) continue;
    if (trackDistance(track, x, y).d < half + SHOULDER + clear) continue;
    if (landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + 20)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < gap)) continue;
    out.push({ x, y, i: k });
  }
  return out;
}

function buildReefs(ctx, rock) {
  const { THREE, track, q, group } = ctx;
  const geos = shapes(THREE, ['reef-a', 'reef-b', 'reef-c']);
  if (!geos) return;
  const names = Object.keys(geos);
  const lists = new Map(names.map((n) => [n, []]));
  // 礁石群聚在水線上下：一半泡在水裡、一半露在濕沙上
  const spots = shoreSpots(track, { seed: 940, want: Math.round(46 * q.crowd ** 2), from: -70, to: 46, clear: 26, gap: 76 });
  for (const p of spots) {
    const name = names[Math.floor(rand(p.i, 944) * names.length) % names.length];
    const size = 0.7 + rand(p.i, 945) ** 1.6 * 1.5;
    lists.get(name).push({
      x: p.x, y: p.y, h: groundHeight(track, p.x, p.y) + 1.5 * size, rot: rand(p.i, 946) * Math.PI * 2,
      scale: [size * (0.9 + rand(p.i, 947) * 0.4), size * (0.7 + rand(p.i, 948) * 0.5), size],
    });
  }
  const mats = { rock };
  for (const [name, list] of lists) addAll({ ...ctx, group }, geos, name, list, mats, true);
}

function buildDriftwood(ctx) {
  const { THREE, track, q, group } = ctx;
  const geos = shapes(THREE, ['driftwood-a', 'driftwood-b']);
  if (!geos) return;
  const names = Object.keys(geos);
  const lists = new Map(names.map((n) => [n, []]));
  // 漂流木躺在最高潮線上，也就是乾沙與濕沙的交界再往上一點
  const spots = shoreSpots(track, { seed: 960, want: Math.round(22 * q.crowd ** 2), from: -150, to: -16, clear: 22, gap: 150 });
  for (const p of spots) {
    const name = names[Math.floor(rand(p.i, 964) * names.length) % names.length];
    const size = 0.8 + rand(p.i, 965) * 0.7;
    lists.get(name).push({
      x: p.x, y: p.y, h: groundHeight(track, p.x, p.y) - 0.6, rot: rand(p.i, 966) * Math.PI * 2,
      scale: [size, size, size],
      tint: [0xffffff, 0xeee7d8, 0xd8d2c4][Math.floor(rand(p.i, 967) * 3)],
    });
  }
  const mats = { wood: plainMaterial(THREE, 'driftwood') };
  for (const [name, list] of lists) addAll({ ...ctx, group }, geos, name, list, mats, true);
}

/** 海灣的海岸地景總入口（由 themes.js 的 buildBay 呼叫） */
export function buildBayScape(ctx) {
  const rock = coastRock(ctx);
  buildFarIsles(ctx);
  buildHeadlands(ctx, rock);
  buildReefs(ctx, rock);
  buildDriftwood(ctx);
}
