// 四種主題各自的地標與會動的東西
import { WORLD } from './tracks.js';
import { WATER_LEVEL, groundHeight, lerp, outside, rand, scatter, smooth, trackDistance, trackInfo, waterLine } from './terrain.js';
import * as tex from './textures.js';
import * as model from './models.js';
import * as ornate from './ornate.js';
import { SWAY, animate, glowing, instances, paint, pick, ribbon, wordTexture } from './parts.js';

const TRAM = { z: 760, h: 196 };
const SIGNS = [['旋風', '#12041f', '#ff4df0'], ['夜市', '#1d0808', '#ffb13d'], ['TURBO', '#04141f', '#3df2ff'], ['拉麵', '#1f0909', '#ff5a4d'], ['電波', '#0b0626', '#a58bff']];

/** 跨在路上的大門，車子從底下穿過去 */
export function buildGates(ctx) {
  const { THREE, track, group, solid, tick } = ctx;
  const { half } = trackInfo(track);
  const deco = track.theme.deco;
  const foot = half + 20;
  track.gates.forEach((seg, at) => {
    const p = track.pts[seg];
    const gate = new THREE.Group();
    gate.name = 'gate';
    gate.position.set(p.x, p.z, p.y);
    gate.rotation.y = -p.angle;
    group.add(gate);
    const parts = [];
    const bright = [];
    const sign = (text, y, w, h, o) => {
      const map = wordTexture(THREE, 512, Math.round((512 * h) / w), text, o);
      for (const dir of [-1, 1]) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
        face.position.set(dir * 7, y, 0);
        face.rotation.y = (dir * Math.PI) / 2;
        gate.add(face);
      }
    };
    if (deco === 'water') {
      // 衝浪板柱子加上海浪拱門
      for (const z of [-foot, foot]) {
        for (const [k, color] of [[-7, 0xf2b632], [0, 0xe8503a], [7, 0x2d8fc4]]) parts.push({ geo: new THREE.SphereGeometry(1, 10, 10), scale: [2.4, 46, 8], at: [k, 40, z + k * 0.5], color });
      }
      const wave = new THREE.TorusGeometry(foot, 5, 8, 36, Math.PI);
      parts.push({ geo: wave, at: [0, 30, 0], rot: [0, Math.PI / 2, 0], scale: [1, 0.72, 1], color: 0x35b4d6 }, { geo: new THREE.TorusGeometry(foot - 9, 2.6, 6, 36, Math.PI), at: [0, 31, 0], rot: [0, Math.PI / 2, 0], scale: [1, 0.72, 1], color: 0xffffff });
      sign(at ? '燈塔海岸' : '衝浪海灘', 92, 96, 22, { back: '#0f6f9a', front: '#fff6d8' });
    } else if (deco === 'trees') {
      // 兩棵巨木交纏成的樹門
      for (const z of [-1, 1]) {
        parts.push({ geo: new THREE.CylinderGeometry(9, 17, 84, 10), at: [0, 40, z * (foot + 6)], rot: [-z * 0.06, 0, 0], color: 0x6a4a30 });
        for (let i = 0; i < 5; i++) parts.push({ geo: new THREE.ConeGeometry(6, 30, 6), at: [Math.cos(i * 1.26) * 16, 6, z * (foot + 6) + Math.sin(i * 1.26) * 13], rot: [Math.sin(i * 1.26) * 0.6, 0, -Math.cos(i * 1.26) * 0.6], color: 0x5c4028 });
      }
      parts.push({ geo: new THREE.TorusGeometry(foot + 4, 8, 8, 30, Math.PI), at: [0, 46, 0], rot: [0, Math.PI / 2, 0], scale: [1, 0.55, 1], color: 0x6a4a30 });
      const crown = [];
      for (let i = 0; i < 15; i++) {
        const a = (i / 14) * Math.PI;
        crown.push({ x: (rand(i, 801) - 0.5) * 26, y: -Math.cos(a) * (foot + 8), h: 58 + Math.sin(a) * (foot * 0.55), size: 24 + rand(i, 802) * 14, rot: i });
      }
      gate.add(instances(THREE, model.bush(THREE), new THREE.MeshLambertMaterial({ map: ctx.leafMap, vertexColors: true, side: THREE.DoubleSide }), crown, { color: (_, i) => pick([0x7f9a3c, 0xc49a35, 0xb8702c, 0x6d8c3a], rand(i, 803)) }));
      sign(at ? '紅葉小屋' : '精靈樹門', 62, 74, 17, { back: '#5a3a20', front: '#ffe2a0' });
    } else if (deco === 'neon') {
      // 會旋轉的全像光圈
      for (const z of [-foot, foot]) parts.push({ geo: new THREE.BoxGeometry(16, 96, 10), at: [0, 44, z], color: 0x34385e });
      parts.push({ geo: new THREE.BoxGeometry(14, 10, foot * 2 + 10), at: [0, 94, 0], color: 0x34385e });
      for (const [y, color] of [[88, 0x30f2ff], [100, 0xff3df5]]) bright.push({ geo: new THREE.BoxGeometry(15, 1.6, foot * 2 + 12), at: [0, y, 0], color });
      sign(['霓虹大道', '雲端高架', '夜市入口'][at % 3], 114, 104, 26, { back: '#0b0626', front: ['#4df4ff', '#ff6df8', '#ffc04d'][at % 3], glow: true });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(24, 1.5, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffa63d, toneMapped: false }));
      ring.position.y = 158;
      gate.add(ring);
      tick.push((t) => ring.rotation.set(0, t * 0.9 + at, Math.sin(t) * 0.3));
    } else {
      // 山城牌樓，屋簷下掛燈籠
      for (const z of [-foot, foot]) {
        parts.push({ geo: new THREE.CylinderGeometry(5, 5, 92, 10), at: [0, 44, z], color: 0xc8372a }, { geo: new THREE.BoxGeometry(18, 12, 18), at: [0, 4, z], color: 0x9a9286 });
      }
      for (const [y, h, color] of [[72, 7, 0xb03024], [91, 6, 0xb03024], [97, 3, 0xe8b84a]]) parts.push({ geo: new THREE.BoxGeometry(9, h, foot * 2 + 34), at: [0, y, 0], color });
      parts.push({ geo: model.sweptRoof(THREE, foot * 2 + 66, 40, 15, 14), at: [0, 99, 0], rot: [0, Math.PI / 2, 0], color: 0x2d6b5c });
      sign(['紅燈籠老街', '茶樓坡', '月見台', '天燈廣場'][at % 4], 82, 92, 14, { back: '#7a1d18', front: '#ffe2a0' });
      const hang = Array.from({ length: 9 }, (_, i) => ({ x: 0, y: lerp(-foot + 12, foot - 12, i / 8), h: 59, size: 0.9 }));
      gate.add(instances(THREE, ctx.lanternGeo, glowing(THREE), hang, { shadow: false }));
    }
    if (parts.length) {
      const m = new THREE.Mesh(model.mergeParts(THREE, parts), solid);
      m.castShadow = true;
      m.receiveShadow = true;
      gate.add(m);
    }
    if (bright.length) gate.add(new THREE.Mesh(model.mergeParts(THREE, bright), glowing(THREE)));
  });
}

/** 沿著地形往下流的瀑布 */
function waterfall({ THREE, track, clock, group, mood }, [x0, y0], [x1, y1], width) {
  const steps = 18;
  const pos = [];
  const uv = [];
  const idx = [];
  const len = Math.hypot(x1 - x0, y1 - y0);
  const nx = -(y1 - y0) / len;
  const ny = (x1 - x0) / len;
  let drop = 0;
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const x = lerp(x0, x1, k);
    const y = lerp(y0, y1, k);
    const h = Math.max(WATER_LEVEL + 0.4, groundHeight(track, x, y) + 3);
    if (prev != null) drop += Math.hypot(len / steps, h - prev);
    prev = h;
    for (const side of [-1, 1]) {
      pos.push(x + nx * side * width * (0.5 + k * 0.2), h, y + ny * side * width * (0.5 + k * 0.2));
      uv.push((side + 1) / 2, drop / 60);
    }
    if (i < steps) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const map = paint(THREE, 64, 64, (x, y) => {
    const v = 0.62 + rand(x, 811) * 0.3 + rand(x * 64 + Math.floor(y / 5), 812) * 0.16;
    return mood.night ? [150 * v, 180 * v, 230 * v] : [200 * v, 232 * v, 246 * v];
  });
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.fragmentShader = `uniform float uTime;\n${shader.fragmentShader}`.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vec2( vMapUv.x * 2.0, vMapUv.y - uTime * 0.9 ) );');
  };
  mat.customProgramCacheKey = () => 'falls';
  const m = new THREE.Mesh(geo, mat);
  m.name = 'waterfall';
  m.renderOrder = 2;
  group.add(m);
  const foam = Array.from({ length: 10 }, (_, i) => ({ x: x1 + (rand(i, 813) - 0.5) * width, y: y1 + (rand(i, 814) - 0.5) * width, h: Math.max(WATER_LEVEL, prev - 3), size: 5 + rand(i, 815) * 6, wide: 1.4 }));
  group.add(instances(THREE, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }), foam, { shadow: false }));
}

/** 避開賽道與水、彼此保持距離的建築位置 */
function plots(track, { seed, count, clear, gap, box, max, test }) {
  const out = [];
  for (const p of scatter(track, { seed, count, clear, box, test })) {
    if (out.length >= max) break;
    if (out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < gap)) continue;
    out.push(p);
  }
  return out;
}

/** 面向最近的路 */
const facing = (track, p) => {
  const q = track.pts[p.index];
  return Math.atan2(q.x - p.x, q.y - p.y);
};

export function buildBay(ctx) {
  const { THREE, track, group, put, tick } = ctx;
  const house = trackInfo(track).landmarks.find((m) => m.type === 'lighthouse');
  put(ornate.spiralLighthouse(THREE), house.x, house.y, 0, house.z - 1).name = 'lighthouse';
  const castle = trackInfo(track).landmarks.find((m) => m.type === 'palace');
  put(ornate.palace(THREE), castle.x, castle.y, castle.angle, castle.z).name = 'palace';
  const paintMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

  // 沙灘傘
  const beach = scatter(track, { seed: 600, count: 5000, clear: 30, test: (p) => p.s > -92 && p.s < -16 }).slice(0, 70)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y), rot: p.k * 6 }));
  const kinds = [[0xe8503a, 0xfdf6e8], [0x2d8fc4, 0xfdf6e8], [0xf2b632, 0xfdf6e8]];
  kinds.forEach(([a, b], i) => {
    const list = beach.filter((_, k) => k % 3 === i);
    if (list.length) group.add(instances(THREE, ornate.frillParasol(THREE, a, b), paintMat, list, { name: 'parasols' }));
  });

  // 海灘商店街
  const shops = plots(track, { seed: 630, count: 1500, clear: 34, gap: 62, max: ctx.q.crowd < 1 ? 13 : 26, test: (p) => p.y > 1040 && p.d < 170 && p.s < -40 })
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 1, rot: facing(track, p), size: 1.15 }));
  group.add(instances(THREE, ornate.shellShop(THREE), ctx.solid, shops, { color: (p) => pick([0xffd166, 0x7fd8c8, 0xff9aa2, 0x9ad0f5, 0xffffff], p.k), name: 'shops' }));

  // 帆船：潟湖裡幾艘、外海幾艘，隨波搖晃
  const boatGeo = model.sailboat(THREE);
  const boats = [[1180, 720, 0.4, 0.9], [1960, 830, 2.4, 1], [1340, 1070, 0.2, 0.8], [1660, 480, 1.4, 0.9], [620, 1840, 0.3, 1.5], [1480, 1900, 2.8, 1.7], [2280, 1860, 0.6, 1.4], [2950, 1990, 2.2, 1.7], [160, 1960, 1.0, 1.8]]
    .filter(([x, z]) => waterLine(track, x, z) > 14 && trackDistance(track, x, z, 0).d > track.width / 2 + 40)
    .map(([x, z, rot, size]) => {
      const b = put(boatGeo, x, z, rot, WATER_LEVEL - 2, paintMat);
      b.scale.setScalar(size);
      b.castShadow = false;
      b.name = 'boat';
      return b;
    });
  const ship = put(model.liner(THREE), 1500, 2720, 0.12, WATER_LEVEL - 4);
  ship.name = 'liner';
  tick.push((t) => {
    boats.forEach((b, i) => {
      b.position.y = WATER_LEVEL - 2 + Math.sin(t * 1.1 + i * 2) * 0.8;
      b.rotation.z = Math.sin(t * 0.8 + i) * 0.05;
      b.rotation.x = Math.sin(t * 0.9 + i * 1.7) * 0.04;
    });
    ship.position.x = 1500 + Math.sin(t * 0.02) * 1400;
  });

  // 海豚跳出水面
  const dolphinGeo = model.dolphin(THREE);
  const pods = [[1000, 1960, 0], [1960, 1900, 2.1], [2560, 1880, 4], [1320, 760, 1.2]].map(([x, z, at]) => {
    const m = put(dolphinGeo, x, z, 0, 0);
    m.castShadow = false;
    m.name = 'dolphin';
    return { m, x, z, at };
  });
  tick.push((t) => pods.forEach(({ m, x, z, at }) => {
    const k = ((t * 0.42 + at) % 2) - 0.5;
    m.visible = k > -0.1 && k < 1.1;
    const run = lerp(-60, 60, k);
    m.position.set(x + run, WATER_LEVEL - 6 + Math.sin(k * Math.PI) * 42, z);
    m.rotation.z = Math.cos(k * Math.PI) * 0.95;
  }));

  // 海鷗
  const gulls = Array.from({ length: 16 }, (_, i) => {
    const m = new THREE.Mesh(model.gull(THREE), paintMat);
    m.name = 'gull';
    group.add(m);
    return { m, x: 300 + rand(i, 640) * 2700, z: 400 + rand(i, 641) * 1300, r: 60 + rand(i, 642) * 120, h: 90 + rand(i, 643) * 90, w: 0.25 + rand(i, 644) * 0.25 };
  });
  tick.push((t) => gulls.forEach(({ m, x, z, r, h, w }, i) => {
    const a = t * w + i;
    m.position.set(x + Math.cos(a) * r, h + Math.sin(t * 0.7 + i) * 8, z + Math.sin(a) * r);
    m.rotation.set(0, -a - Math.PI / 2, 0.15);
    m.scale.y = 1 + Math.sin(t * 7 + i * 2) * 0.8;
  }));

  // 山坡上的小鎮
  const homes = plots(track, {
    seed: 620, count: 2600, clear: 44, gap: 72, max: ctx.q.crowd < 1 ? 52 : 130, box: [-420, -520, WORLD.w + 420, WORLD.h - 150],
    test: (p) => p.s < -110 && outside(p.x, p.y) < 430,
  }).map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 5, rot: facing(track, p), size: 0.95 + p.k * 0.5 }));
  for (const style of [0, 1, 2]) {
    const list = homes.filter((_, i) => i % 3 === style);
    group.add(instances(THREE, ornate.villa(THREE, style), ctx.solid, list, { color: (p) => pick([0xffffff, 0xfff0d2, 0xffe2cf, 0xe2f0f6, 0xffeabc], rand(Math.round(p.x), 3)), name: 'houses' }));
  }

  waterfall(ctx, [1500, 250], [1600, 250], 46);
  buildBalloons(ctx, [[0xe8503a, 0xfff3dc], [0x2d8fc4, 0xf6d34a], [0x7a5fc4, 0xffe9b8]], [[900, -500, 430, 150], [2500, -520, 420, 130], [-400, 700, 390, 130], [1500, 1130, 330, 90], [3500, 900, 420, 140]]);
}

export function buildForest(ctx) {
  const { THREE, track, group, put, tick } = ctx;
  for (const m of trackInfo(track).landmarks) {
    if (m.type === 'cabin') put(ornate.storyCabin(THREE), m.x, m.y, -m.angle, m.z).name = 'cabin';
    if (m.type === 'greattree') {
      put(ornate.greatTree(THREE, ctx.q.crowd === 1), m.x, m.y, 0, m.z).name = 'great-tree';
      put(ornate.greatTreeLights(THREE), m.x, m.y, 0, m.z, glowing(THREE)).castShadow = false;
    }
    if (m.type === 'tent') put(ornate.festivalTent(THREE, m.angle > 1 ? 0x3f86a8 : 0xe2872f), m.x, m.y, -m.angle, m.z).name = 'tent';
  }

  // 吊橋下的峽谷瀑布
  waterfall(ctx, [1975, 330], [1885, 330], 60);
  waterfall(ctx, [1690, 120], [1800, 120], 44);

  // 巨大蘑菇
  const caps = plots(track, { seed: 660, count: 700, clear: 40, gap: 90, max: ctx.q.crowd < 1 ? 16 : 34 }).map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 3, rot: p.k * 6, size: 0.5 + p.k * 0.9 }));
  [0xff6b57, 0xffa238, 0xb070ff, 0xff7aa5].forEach((color, i) => {
    group.add(instances(THREE, ornate.bellMushroom(THREE, color), ctx.solid, caps.filter((_, k) => k % 4 === i), { name: 'mushrooms' }));
  });

  // 花田
  const blooms = scatter(track, { seed: 670, count: 5200, clear: 18, test: (p) => p.d < 240 }).slice(0, ctx.q.crowd < 1 ? 500 : 1300)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 0.3, size: 3 + p.k * 3, rot: p.k * 6 }));
  const flower = model.mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(0.08, 0.08, 1.2, 3), at: [0, 0.6, 0], color: 0x5a8a3a },
    { geo: new THREE.ConeGeometry(0.75, 0.6, 6), at: [0, 1.4, 0], rot: [Math.PI, 0, 0], color: 0xffffff },
  ]);
  group.add(instances(THREE, flower, animate(new THREE.MeshLambertMaterial({ vertexColors: true }), ctx.clock, SWAY.replace('0.018', '0.12')), blooms, { color: (p) => pick([0xff7a9c, 0xffd84d, 0xb58bff, 0xffffff, 0xff9a4d], rand(p.index, 671)), shadow: false, name: 'flowers' }));

  // 山坡風車
  const mills = plots(track, { seed: 680, count: 500, clear: 60, gap: 320, max: 6, test: (p) => p.d < 260 }).map((p) => {
    const { body, sails } = ornate.petalMill(THREE);
    const h = groundHeight(track, p.x, p.y) - 3;
    const turn = facing(track, p);
    put(body, p.x, p.y, turn, h).name = 'windmill';
    const s = put(sails, p.x + Math.sin(turn) * 28, p.y + Math.cos(turn) * 28, turn, h + 74);
    s.castShadow = false;
    return s;
  });
  tick.push((t) => mills.forEach((m, i) => { m.rotation.z = t * 0.5 + i; }));

  // 螢火蟲
  const count = 240;
  const pos = new Float32Array(count * 3);
  const base = Array.from({ length: count }, (_, i) => {
    const p = track.pts[Math.floor(rand(i, 690) * track.n)];
    const off = (rand(i, 691) - 0.5) * 420;
    return [p.x + p.nx * off, p.z + 14 + rand(i, 692) * 50, p.y + p.ny * off];
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const flies = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xfff3a0, map: tex.softSpot(THREE, 32), size: 7, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flies.frustumCulled = false;
  flies.name = 'fireflies';
  group.add(flies);
  tick.push((t) => {
    base.forEach(([x, y, z], i) => pos.set([x + Math.sin(t * 0.6 + i) * 14, y + Math.sin(t * 0.9 + i * 1.7) * 7, z + Math.cos(t * 0.5 + i) * 14], i * 3));
    geo.attributes.position.needsUpdate = true;
  });

  buildBalloons(ctx, [[0xd9482f, 0xf5c542], [0x4a8f6a, 0xf4ead2], [0x3f6fb0, 0xffffff]], [[2600, -300, 520, 150], [700, -500, 520, 140], [1300, 2100, 480, 150], [3500, 1200, 500, 140]]);
}

function buildBalloons(ctx, colors, spots) {
  const { THREE, group, tick } = ctx;
  const list = spots.map(([x, z, h, size], i) => {
    const m = new THREE.Mesh(model.balloon(THREE, ...colors[i % colors.length]), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.scale.setScalar(size);
    m.name = 'balloon';
    group.add(m);
    return { m, x, z, h };
  });
  tick.push((t) => list.forEach(({ m, x, z, h }, i) => {
    m.position.set(x + Math.sin(t * 0.03 + i) * 90, h + Math.sin(t * 0.25 + i * 2) * 9, z + Math.cos(t * 0.024 + i) * 60);
    m.rotation.y = t * 0.05 + i;
  }));
}

/** 一輪一輪綻放的煙火 */
function buildFireworks({ THREE, group, tick, q }, spots) {
  const each = q.crowd < 1 ? 50 : 110;
  const dirs = Array.from({ length: each }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / each;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const colors = [0xff5ad8, 0x59f0ff, 0xffc24d, 0x9d7bff, 0x6dffa8, 0xff7a5a];
  spots.forEach(([x, z, h], k) => {
    const pos = new Float32Array(each * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: colors[k % colors.length], map: tex.softSpot(THREE, 32), size: 26, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    const burst = new THREE.Points(geo, mat);
    burst.frustumCulled = false;
    burst.name = 'fireworks';
    group.add(burst);
    tick.push((t) => {
      const life = 3.4;
      const now = t + k * 1.3;
      const round = Math.floor(now / life);
      const age = (now % life) / life;
      const open = 1 - (1 - age) ** 3;
      const R = 190 * open;
      const ox = x + (rand(round, 820 + k) - 0.5) * 420;
      const oy = h + (rand(round, 830 + k) - 0.5) * 120;
      mat.color.set(colors[(round + k) % colors.length]);
      mat.opacity = Math.max(0, 1 - age * 1.05);
      dirs.forEach(([dx, dy, dz], i) => pos.set([ox + dx * R, oy + dy * R - age * age * 90, z + dz * R], i * 3));
      geo.attributes.position.needsUpdate = true;
    });
  });
}

export function buildCity(ctx) {
  const { THREE, track, q, group, put, tick, clock } = ctx;
  const { half, landmarks } = trackInfo(track);
  const { pts } = track;
  const n = pts.length;

  // 街區大樓：離賽場越遠越高，形成天際線
  const list = [];
  let id = 0;
  for (let x = -1500; x <= WORLD.w + 1500; x += 128) {
    for (let z = -1500; z <= WORLD.h + 1500; z += 128) {
      id++;
      const bx = x + (rand(id, 701) - 0.5) * 24;
      const bz = z + (rand(id, 702) - 0.5) * 24;
      const out = outside(bx, bz);
      if (rand(id, 703) < 0.14 || (out > 700 && rand(id, 704) < 0.45)) continue;
      if (out < 92) {
        // 場內的街區：離路夠遠才蓋，而且矮一點，不會擋住視線
        if (trackDistance(track, bx, bz).d < half + 92 || landmarks.some((m) => Math.hypot(m.x - bx, m.y - bz) < m.r + 74) || Math.abs(bz - TRAM.z) < 74) continue;
        list.push({ id, x: bx, z: bz, w: 56 + rand(id, 706) * 24, d: 56 + rand(id, 707) * 24, h: 39 + Math.round(rand(id, 705) ** 1.6 * 10) * 13, color: pick([0x59608a, 0x6a5f8c, 0x4c5a78, 0x70667e], rand(id, 708)) });
        continue;
      }
      const tall = rand(id, 705) ** 2.4;
      const h = Math.round((60 + smooth(60, 900, out) * 150 + tall * lerp(110, 430, smooth(60, 800, out))) / 13) * 13;
      list.push({ id, x: bx, z: bz, w: 66 + rand(id, 706) * 34, d: 66 + rand(id, 707) * 34, h, color: pick([0x59608a, 0x6a5f8c, 0x4c5a78, 0x70667e], rand(id, 708)) });
      
    }
  }
  // 有招牌的樓用八角塔，牌子才貼得住
  const faces = list.filter((b) => outside(b.x, b.z) < 260 && b.h > 50).filter((_, i) => i % 3 === 0);
  for (const b of faces) b.sign = true;
  if (q.crowd < 1) for (const b of list) b.plain = !b.sign && outside(b.x, b.z) > 60;
  const colors = [0xff3df5, 0x30f2ff, 0xffa63d, 0x8d6bff];
  const skyline = ornate.towers(THREE, list, colors);
  const facade = tex.facade(THREE, q.small);
  const city = new THREE.Mesh(skyline.walls, new THREE.MeshLambertMaterial({ map: facade.map, emissiveMap: facade.glow, emissive: 0xffffff, emissiveIntensity: 0.95, vertexColors: true, side: THREE.DoubleSide }));
  city.name = 'city';
  group.add(city);
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  group.add(new THREE.Mesh(skyline.trims, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide })));

  // 牆面大招牌
  const ads = SIGNS.map(([text, back, front]) => wordTexture(THREE, 512, 256, text, { back, front, glow: true, size: 150 }));
  faces.forEach((b, i) => {
    const toX = WORLD.w / 2 - b.x;
    const toZ = WORLD.h / 2 - b.z;
    const alongX = Math.abs(toX / WORLD.w) > Math.abs(toZ / WORLD.h);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(46, 23), new THREE.MeshBasicMaterial({ map: ads[i % ads.length], toneMapped: false }));
    if (alongX) {
      sign.position.set(b.x + Math.sign(toX) * (b.w / 2 + 2.5), b.h * 0.36, b.z);
      sign.rotation.y = (Math.sign(toX) * Math.PI) / 2;
    } else {
      sign.position.set(b.x, b.h * 0.36, b.z + Math.sign(toZ) * (b.w / 2 + 2.5));
      sign.rotation.y = toZ > 0 ? 0 : Math.PI;
    }
    group.add(sign);
  });

  // 賽道兩側的發光護欄（高架和隧道有自己的護牆）
  const cut = (i) => pts[i].wall && pts[(i + 1) % n].wall;
  for (const [side, color] of [[-1, 0x30f2ff], [1, 0xff3df5]]) {
    const off = side * (half + 14);
    const rail = new THREE.Mesh(ribbon(THREE, track, () => [[off, 5.4], [off + side * 1.2, 6.8]], { skip: cut }), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    rail.name = 'rail';
    const wall = new THREE.Mesh(ribbon(THREE, track, () => [[off, -1], [off, 5.4]], { skip: cut }), new THREE.MeshLambertMaterial({ color: 0x33365a, side: THREE.DoubleSide }));
    // 地上的光暈只沿橫向變化，所以貼圖的 v 固定在中間
    const spillGeo = ribbon(THREE, track, () => [[off - side * 34, 0.8, 0], [off, 0.8, 0.5]], { skip: cut });
    const uv = spillGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 0.5);
    const spill = new THREE.Mesh(spillGeo, new THREE.MeshBasicMaterial({ color, map: tex.softSpot(THREE, 64, true), transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    spill.renderOrder = 2;
    group.add(rail, wall, spill);
  }

  // 路燈、地上的光圈與燈頭光暈
  const lamps = [];
  for (let i = 0, k = 0; i < n; i += 14, k++) {
    const side = k % 2 ? 1 : -1;
    const p = pts[i];
    const x = p.x + p.nx * side * (half + 24);
    const y = p.y + p.ny * side * (half + 24);
    if (p.tunnel || (!p.bridge && trackDistance(track, x, y).d < half + 18)) continue;
    const reach = p.bridge ? half + 5 : half + 24;
    lamps.push({ x: p.x + p.nx * side * reach, y: p.y + p.ny * side * reach, h: p.z, rot: -Math.atan2(-p.ny * side, -p.nx * side), tx: x - p.nx * side * 24, ty: y - p.ny * side * 24, color: k % 4 < 2 ? 0xffc98a : 0xaad8ff });
  }
  group.add(instances(THREE, ornate.scrollLamp(THREE), new THREE.MeshLambertMaterial({ vertexColors: true }), lamps, { name: 'lamps' }));
  const spot = tex.softSpot(THREE, 64);
  const pool = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const glow = { map: spot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false };
  const discs = instances(THREE, pool, new THREE.MeshBasicMaterial({ ...glow, opacity: 0.4 }), lamps.map((l) => ({ ...l, x: l.tx, y: l.ty, h: l.h + 1, size: 150 })), { color: (l) => l.color, shadow: false, name: 'pools' });
  discs.renderOrder = 2;
  group.add(discs);
  const halo = new THREE.BufferGeometry();
  halo.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.tx, l.h + 71, l.ty]), 3));
  halo.setAttribute('color', new THREE.Float32BufferAttribute(lamps.flatMap((l) => new THREE.Color(l.color).toArray()), 3));
  group.add(new THREE.Points(halo, new THREE.PointsMaterial({ ...glow, size: 40, vertexColors: true, sizeAttenuation: true })));

  // 摩天輪
  const wheelAt = landmarks.find((m) => m.type === 'wheel');
  const wheel = new THREE.Group();
  wheel.name = 'wheel';
  const R = 92;
  const ring = [];
  const cabins = [];
  for (const z of [-7, 7]) {
    ring.push({ geo: new THREE.TorusGeometry(R, 1.4, 6, 56), at: [0, 0, z], color: 0x30f2ff });
    ring.push({ geo: new THREE.TorusGeometry(R * 0.62, 0.9, 5, 44), at: [0, 0, z], color: 0xff3df5 });
    for (let i = 0; i < 16; i++) ring.push({ geo: new THREE.BoxGeometry(R * 2, 0.8, 0.8), at: [0, 0, z], rot: [0, 0, (i / 16) * Math.PI], color: i % 2 ? 0x8d6bff : 0x30f2ff, shade: () => 0.55 });
  }
  wheel.add(new THREE.Mesh(model.mergeParts(THREE, ring), lightMat));
  const cabinGeo = model.mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(6, 5, 9, 10), at: [0, -8, 0], color: 0xffffff },
    { geo: new THREE.ConeGeometry(7, 4, 10), at: [0, -1.5, 0], color: 0xffffff },
  ]);
  for (let i = 0; i < 16; i++) {
    const c = new THREE.Mesh(cabinGeo, new THREE.MeshLambertMaterial({ vertexColors: true, color: pick(colors, (i % 4) / 4), emissive: pick(colors, (i % 4) / 4), emissiveIntensity: 0.35 }));
    wheel.add(c);
    cabins.push(c);
  }
  wheel.position.set(wheelAt.x, R + 24, wheelAt.y);
  group.add(wheel);
  const legs = [];
  for (const z of [-16, 16]) for (const d of [-1, 1]) legs.push({ geo: new THREE.CylinderGeometry(2.4, 3.4, 128, 8), at: [d * 27, 58, z], rot: [0, 0, d * 0.45], color: 0x5a5f8a });
  legs.push({ geo: new THREE.CylinderGeometry(5, 5, 40, 12), at: [0, R + 24, 0], rot: [Math.PI / 2, 0, 0], color: 0x5a5f8a });
  put(model.mergeParts(THREE, legs), wheelAt.x, wheelAt.y, 0, 0);
  tick.push((t) => {
    wheel.rotation.z = t * 0.12;
    cabins.forEach((c, i) => {
      const a = (i / 16) * Math.PI * 2;
      c.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      c.rotation.z = -wheel.rotation.z;
    });
  });

  // 全像投影塔
  const towerAt = landmarks.find((m) => m.type === 'tower');
  put(model.mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(34, 44, 9, 28), at: [0, 4.5, 0], color: 0x3a3d62 },
    { geo: new THREE.CylinderGeometry(5, 9, 130, 14), at: [0, 65, 0], color: 0x55598a },
    { geo: new THREE.SphereGeometry(13, 18, 12), at: [0, 136, 0], color: 0x7a7fc0 },
  ]), towerAt.x, towerAt.y, 0, 0).name = 'tower';
  const rings = [0, 1, 2, 3].map((i) => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(24 + i * 8, 1.1, 6, 48), new THREE.MeshBasicMaterial({ color: colors[i], toneMapped: false }));
    r.position.set(towerAt.x, 136 - i * 26, towerAt.y);
    group.add(r);
    return r;
  });
  tick.push((t) => rings.forEach((r, i) => {
    r.rotation.set(Math.PI / 2 + Math.sin(t * 0.7 + i) * 0.3, Math.cos(t * 0.6 + i * 1.3) * 0.3, 0);
    r.position.y = 136 - i * 26 + Math.sin(t * 0.9 + i) * 5;
  }));

  // 蓮花劇院
  const hall = landmarks.find((m) => m.type === 'opera');
  const lotus = ornate.lotusHall(THREE);
  put(lotus.solid, hall.x, hall.y, 0, 0).name = 'lotus-hall';
  put(lotus.glow, hall.x, hall.y, 0, 0, lightMat).castShadow = false;

  // 空中電車：橫跨整座城市，來回行駛
  const beam = [{ geo: new THREE.BoxGeometry(5200, 7, 9), at: [WORLD.w / 2, TRAM.h, TRAM.z], color: 0x565b88 }, { geo: new THREE.BoxGeometry(5200, 1.4, 9.6), at: [WORLD.w / 2, TRAM.h - 4, TRAM.z], color: 0x30f2ff }];
  for (let x = -880; x < WORLD.w + 900; x += 176) {
    if (trackDistance(track, x, TRAM.z).d < half + 22) continue;
    beam.push({ geo: new THREE.CylinderGeometry(4, 6, TRAM.h, 8), at: [x, TRAM.h / 2, TRAM.z], color: 0x4a4f78 });
  }
  put(model.mergeParts(THREE, beam), 0, 0, 0, 0).name = 'tram-rail';
  const tram = new THREE.Group();
  tram.name = 'tram';
  const car = ornate.streamCar(THREE);
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(car, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a3d66 }));
    m.position.x = i * -70;
    tram.add(m);
  }
  group.add(tram);
  tick.push((t) => tram.position.set(((t * 190) % 5200) - 900, TRAM.h + 1, TRAM.z));

  buildFireworks(ctx, [[600, -260, 420], [1700, -340, 480], [2700, -240, 430], [3560, 700, 440], [-320, 900, 430], [1500, 2120, 440]]);
}

export function buildLantern(ctx) {
  const { THREE, track, q, group, put, tick, solid, lanternGeo } = ctx;
  const { half, landmarks } = trackInfo(track);
  const { pts, n } = track;
  const glow = glowing(THREE);
  const both = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); // 屋頂從底下也看得到
  for (const m of landmarks) {
    if (m.type === 'temple') {
      put(model.temple(THREE), m.x, m.y, m.angle, m.z, both).name = 'temple';
      put(ornate.templeWings(THREE), m.x, m.y, m.angle, m.z, both);
      const lights = [];
      for (let i = 0; i < 3; i++) for (const x of [-1, -0.5, 0.5, 1]) for (const z of [-1, 1]) lights.push({ x: m.x + x * (72 - i * 14), y: m.y + z * (60 - i * 10), h: m.z + 40 + i * 46 });
      group.add(instances(THREE, lanternGeo, glow, lights, { shadow: false }));
    }
    if (m.type === 'pavilion') put(ornate.lotusPavilion(THREE), m.x, m.y, 0, m.z, both).name = 'pavilion';
    if (m.type === 'pagoda') {
      put(ornate.pagoda(THREE), m.x, m.y, m.angle, m.z, both).name = 'pagoda';
      put(ornate.pagodaGlow(THREE), m.x, m.y, m.angle, m.z, glow).castShadow = false;
    }
  }

  // 沿路的茶樓
  const lots = plots(track, { seed: 850, count: 2600, clear: 46, gap: 78, max: q.crowd < 1 ? 42 : 110, box: [-120, -120, WORLD.w + 120, WORLD.h + 120], test: (p) => p.d < 240 && !pts[p.index].wall })
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 3, rot: facing(track, p), size: 0.9 + p.k * 0.35 }));
  for (const stories of [1, 2, 3]) {
    const list = lots.filter((_, i) => (i % 3) + 1 === stories);
    group.add(instances(THREE, ornate.curvedTeahouse(THREE, stories), both, list, { name: 'teahouses' }));
    group.add(instances(THREE, ornate.curvedTeahouseGlow(THREE, stories), glow, list, { shadow: false, name: 'windows' }));
  }

  // 橫跨老街的燈籠串
  const strings = [];
  const ropes = [];
  const poles = [];
  const pool = [];
  for (let i = 10; i < n; i += 11) {
    const p = pts[i];
    if (p.wall || track.gates.some((g) => Math.abs(g - i) < 5)) continue;
    const w = half + 17;
    for (const side of [-1, 1]) poles.push({ x: p.x + p.nx * side * w, y: p.y + p.ny * side * w, h: p.z - 3 });
    pool.push({ x: p.x, y: p.y, h: p.z + 1.1, rot: -p.angle, tilt: Math.atan2(pts[(i + 5) % n].z - pts[(i - 5 + n) % n].z, track.spacing * 10), size: 150 });
    for (let k = 0; k <= 8; k++) {
      const s = lerp(-1, 1, k / 8);
      const h = p.z + 62 + 14 * s * s;
      const at = [p.x + p.nx * s * w, h, p.y + p.ny * s * w];
      if (k > 0 && k < 8) strings.push({ x: at[0], y: at[2], h: h - 8, size: 0.75 });
      if (k < 8) {
        const s2 = lerp(-1, 1, (k + 1) / 8);
        const a = new THREE.Vector3(...at);
        const b = new THREE.Vector3(p.x + p.nx * s2 * w, p.z + 62 + 14 * s2 * s2, p.y + p.ny * s2 * w);
        ropes.push(a, b);
      }
    }
  }
  group.add(instances(THREE, new THREE.CylinderGeometry(1.4, 1.8, 82, 6).translate(0, 41, 0), new THREE.MeshLambertMaterial({ color: 0x7c2a22 }), poles, { name: 'poles' }));
  group.add(instances(THREE, lanternGeo, glow, strings, { shadow: false, name: 'lanterns' }));
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropes), new THREE.LineBasicMaterial({ color: 0x3a1a14 }));
  group.add(lines);
  // 燈籠照在路上的暖光
  const pools = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), color: 0xff9a4a, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
    pool, { shadow: false, name: 'pools' });
  pools.renderOrder = 2;
  group.add(pools);

  // 滿天天燈，慢慢往上飄
  const total = q.crowd < 1 ? 120 : 300;
  const sky = instances(THREE, model.skyLantern(THREE), glow, Array.from({ length: total }, () => ({ x: 0, y: 0 })), { shadow: false, name: 'sky-lanterns' });
  sky.frustumCulled = false;
  group.add(sky);
  const m4 = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const at = new THREE.Vector3();
  tick.push((t) => {
    for (let i = 0; i < total; i++) {
      const k = (rand(i, 860) + t * (0.004 + rand(i, 861) * 0.005)) % 1;
      const s = (0.7 + rand(i, 862) * 0.8) * smooth(0, 0.05, k) * smooth(1, 0.9, k);
      at.set(lerp(-900, WORLD.w + 900, rand(i, 863)) + Math.sin(t * 0.2 + i) * 26 + k * 160, 130 + k * 760, lerp(-900, WORLD.h + 900, rand(i, 864)) + Math.cos(t * 0.17 + i) * 26);
      sky.setMatrixAt(i, m4.compose(at, rot, size.setScalar(s)));
    }
    sky.instanceMatrix.needsUpdate = true;
  });

  // 石燈籠
  const stones = [];
  for (let i = 4; i < n; i += 22) {
    if (pts[i].wall) continue;
    for (const side of [-1, 1]) {
      const x = pts[i].x + pts[i].nx * side * (half + 26);
      const y = pts[i].y + pts[i].ny * side * (half + 26);
      if (trackDistance(track, x, y).d < half + 18 || waterLine(track, x, y) > -8) continue;
      stones.push({ x, y, h: groundHeight(track, x, y) - 1 });
    }
  }
  group.add(instances(THREE, model.mergeParts(THREE, [
    { geo: ornate.lathe(THREE, [[4.4, -1], [3.6, 2], [1.8, 4], [1.6, 10], [5, 13], [5, 14.4], [0, 14.4]], 6), color: 0x9a9488 },
    { geo: ornate.lathe(THREE, [[3, 0], [3.6, 3], [3, 6]], 6), at: [0, 14.4, 0], color: 0xffc56a },
    { geo: ornate.polyRoof(THREE, 6, 9, 6, 2.4, 0.12, 2), at: [0, 19.4, 0], color: 0x8d877c },
  ]), both, stones, { name: 'stone-lanterns' }));

  waterfall(ctx, [1960, 860], [1880, 760], 40);
  buildDragon(ctx, glow);
}

/** 龍燈：沿著賽道上空蜿蜒飛行 */
function buildDragon({ THREE, track, group, tick }, glow) {
  const { pts, n } = track;
  const joints = 44;
  const { body, head } = ornate.dragon(THREE);
  const scales = instances(THREE, body, glow, Array.from({ length: joints }, () => ({ x: 0, y: 0 })), { shadow: false, name: 'dragon' });
  scales.frustumCulled = false;
  const face = new THREE.Mesh(head, glow);
  face.scale.setScalar(1.5);
  face.name = 'dragon-head';
  group.add(scales, face);
  const place = (t, back, out) => {
    const at = ((((t * 13 - back) % n) + n) % n);
    const i = Math.floor(at);
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const wave = t * 1.6 - back * 0.16;
    const side = Math.sin(wave) * 34;
    return out.set(lerp(a.x, b.x, at - i) + a.nx * side, a.z + 176 + Math.sin(wave * 0.7) * 22, lerp(a.y, b.y, at - i) + a.ny * side);
  };
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3();
  const aim = () => {
    q.sub(p);
    return euler.set(0, -Math.atan2(q.z, q.x), Math.atan2(q.y, Math.hypot(q.x, q.z)), 'YXZ');
  };
  tick.push((t) => {
    for (let i = 0; i < joints; i++) {
      place(t, i * 1.5, p);
      place(t, i * 1.5 - 0.8, q);
      turn.setFromEuler(aim());
      const k = i / joints;
      scales.setMatrixAt(i, m4.compose(p, turn, size.set(1.15, 1.35 - k * 0.9, 1.35 - k * 0.9)));
    }
    scales.instanceMatrix.needsUpdate = true;
    place(t, -2, p);
    place(t, -3, q);
    face.position.copy(p);
    face.rotation.copy(aim());
  });
}

/** 每隔一段路就有一道橫跨賽道的彩飾：旗串燈柱、花藤拱門或霓虹拱 */
export function buildFestoons(ctx) {
  const { THREE, track, group } = ctx;
  const deco = track.theme.deco;
  if (deco === 'lantern') return; // 山城已經有燈籠串
  const { pts, n } = track;
  const w = trackInfo(track).half + 22;
  const busy = [...track.gates, ...track.jumps.map((j) => j.seg), 0];
  const list = [];
  for (let i = 18; i < n - 12; i += 34) {
    const p = pts[i];
    if (p.wall || busy.some((g) => Math.min(Math.abs(g - i), n - Math.abs(g - i)) < 9)) continue;
    // 頭頂有橋的地方、柱子會踩到別段路的地方都不放
    if (pts.some((o) => o.bridge && Math.hypot(o.x - p.x, o.y - p.y) < w + 70)) continue;
    if ([-1, 1].some((s) => trackDistance(track, p.x + p.nx * s * w, p.y + p.ny * s * w).d < w - 8)) continue;
    list.push({ x: p.x, y: p.y, h: p.z, rot: -p.angle });
  }
  const { solid, light } = ornate.festoon(THREE, deco, w, ctx.q.crowd === 1);
  if (solid.attributes.position.count) group.add(instances(THREE, solid, new THREE.MeshLambertMaterial({ vertexColors: true }), list, { name: 'festoons' }));
  group.add(instances(THREE, light, glowing(THREE), list, { shadow: false, name: 'festoon-lights' }));
}
