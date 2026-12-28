// 海灣環道的海岸地景（照需求方的海灘日出照片做）：長滿樹的海岬、遠處越遠越淡藍的小島、
// 沙灘上的礁石與漂流木。模型來自 tools/blender/coast.py（models/coast.bin），岩面貼海岸岩石的照片材質。
// 位置一律由賽道取樣點和離路距離算出來，沒有寫死的世界座標，地圖放大時會自己跟著變。
import { SHOULDER, bayIsles, groundHeight, outside, rand, trackDistance, trackInfo, waterLine } from './terrain.js';
import { photoKit } from './photo-materials.js';
import { material } from './materials.js';
import { clones, photoRock, shapes, trackBounds } from './valley-scape.js';

/** 海岬與小島的名目尺寸：半徑 100、水面以上高 100（coast.py 裡的 MOUND_PROFILE） */
const ISLE_R = 100;
const ISLE_H = 100;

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
  // （名目尺寸一樣，剪影差不多，省很多面）
  const geos = shapes(THREE, q.detail > 1 ? ['headland-a', 'headland-b', 'headland-c'] : ['islet-a', 'islet-b', 'islet-c']);
  if (!geos) return;
  const names = Object.keys(geos);
  const lists = new Map(names.map((n) => [n, []]));
  for (const [i, m] of bayIsles(track).entries()) {
    const name = names[Math.floor(m.k * names.length) % names.length];
    lists.get(name).push({
      x: m.x, y: m.y, h: -m.r * 0.1, rot: m.rot,
      scale: [m.r / ISLE_R, m.h / ISLE_H, m.r / ISLE_R],
      tint: i % 2 ? 0xf2f6f4 : 0xffffff,
    });
  }
  const mats = { rock, canopy: plainMaterial(THREE, 'headland-canopy'), wood: plainMaterial(THREE, 'headland-palm') };
  for (const [name, list] of lists) addAll({ ...ctx, group }, geos, name, list, mats, false);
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
      lists.get(name).push({
        x, y, h: -wide * 0.12, rot: rand(i, 910 + L) * Math.PI * 2,
        scale: [wide / ISLE_R, (wide * (0.3 + rand(i, 920 + L) * 0.22)) / ISLE_H, wide / ISLE_R],
        tint: layer.tint,
      });
    }
  });
  // 遠景不吃照片材質，一律用頂點色的 Lambert，省貼圖也省面
  const mats = { rock: plainMaterial(THREE, 'far-isle-rock'), canopy: plainMaterial(THREE, 'far-isle') };
  for (const [name, list] of lists) addAll({ ...ctx, group }, geos, name, list, mats, false);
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
