// 裂谷整圈卡通風「礦車遊樂園」（mine-valley.js）：五個底色區域、擺放不擋路不重疊不浮空、招牌視線與朝向、高架軌道的淨空與支撐、繪圖呼叫上限、坡度、岩壁、模型沒齊時維持原樣
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { groundHeight, naturalHeight, setFlats, trackInfo, waterLine } from '../../public/games/kart/terrain.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { useKitSource } from '../../public/games/kart/night-market.js';
import { nearestTrackDistance } from '../../public/games/kart/neon-town.js';
import { MINE_LOOK, MOOD, useMineValley } from '../../public/games/kart/looks.js';
import {
  ARCH_SAMPLES, BALLOONS, MESA_HALF, lowestGround, COASTER, HUB, MINE_COLOR, MINE_PARTS, MINE_ZONES, MV, RADIUS, SIGN_CLEAR, buildMineValley, coasterAt, coasterClearance, coasterPath, mineReady, mineSites, mineZoneOf, placeMineFlats, rockBand,
} from '../../public/games/kart/mine-valley.js';

const track = TRACKS.find((t) => t.id === 'valley');
const { half } = trackInfo(track);
const wrap = (d) => Math.min(Math.abs(d), track.n - Math.abs(d));

/** 測試用的模型來源（只在測試裡，正式比賽不會呼叫）：每個零件一塊方塊 */
const box = (T) => ({
  geometries: () => ({
    paint: mergeParts(T, [{ geo: new T.BoxGeometry(100, 100, 100), at: [0, 50, 0], color: MINE_COLOR.wood }]),
    glow: mergeParts(T, [{ geo: new T.BoxGeometry(40, 40, 4), at: [0, 50, 52], color: MINE_COLOR.yellow }]),
  }),
});
const withKits = (fn, bucket = false) => {
  useKitSource((T, fine, name) => (name === 'mn-wheel-bucket' && !bucket ? null : box(T)));
  useMineValley(true);
  try { return fn(); } finally { useKitSource(null); useMineValley(false); setFlats(track, null); }
};
const build = (crowd = 1) => {
  const group = new THREE.Group();
  const tick = [];
  const built = buildMineValley({ THREE, track, group, tick, q: { crowd, pbr: crowd === 1 } });
  return { group, tick, built };
};
after(() => { useKitSource(null); useMineValley(false); setFlats(track, null); });

test('五個底色區域：頭尾相接蓋滿整圈、位置照工作單、路面不是岩橘岩紅、顏色鮮明', () => {
  let at = 0;
  for (const z of MINE_ZONES) {
    assert.equal(z.from, at);
    at = z.to;
  }
  assert.equal(at, track.n);
  assert.deepEqual(MINE_ZONES.map((z) => z.id), ['gate', 'bridge', 'station', 'coaster', 'plaza']);
  assert.deepEqual(MINE_ZONES.map((z) => z.from), [0, 480, 760, 1000, 1320]);
  assert.equal(mineZoneOf(track, 100).id, 'gate');
  assert.equal(mineZoneOf(track, 600).id, 'bridge');
  assert.equal(mineZoneOf(track, 900).id, 'station');
  assert.equal(mineZoneOf(track, 1200).id, 'coaster');
  assert.equal(mineZoneOf(track, 1600).id, 'plaza');
  assert.equal(mineZoneOf(track, track.n + 5).id, 'gate');
  assert.equal(new Set(MINE_ZONES.map((z) => z.road)).size, 5);
  const rgb = (c) => [16, 8, 0].map((sh) => (c >> sh) & 255);
  const dist = (a, b) => Math.hypot(...rgb(a).map((v, k) => v - rgb(b)[k]));
  for (const z of MINE_ZONES) {
    const ch = rgb(z.road);
    assert.ok(Math.max(...ch) - Math.min(...ch) > 80, `${z.id} 底色太灰`);
    assert.ok(dist(z.road, MINE_COLOR.orange) > 60 && dist(z.road, MINE_COLOR.red) > 100, `${z.id} 路面太接近岩橘或岩紅`);
  }
  assert.equal(Object.values(MINE_COLOR).length, 13);
  // 山頂車站是沙黃（邊線青藍），礦車大下坡是寶石紫
  assert.equal(MINE_ZONES[2].edge, MINE_COLOR.navy);
  assert.equal(MINE_ZONES[2].road, 0xffc533);
  assert.equal(MINE_ZONES[3].road, MINE_COLOR.violet);
});

test('模型沒齊時 mineReady 為 false、buildMineValley 不蓋東西（整張維持原本的裂谷）；礦斗晚到，不列為必要', () => {
  useKitSource(() => null);
  try {
    assert.equal(mineReady(THREE, track, true), false);
    assert.equal(buildMineValley({ THREE, track, group: new THREE.Group(), tick: [], q: { crowd: 1, pbr: true } }), null);
  } finally {
    useKitSource(null);
  }
  useKitSource((T, fine, name) => (name === 'mn-mesa' ? null : box(T)));
  try {
    assert.equal(mineReady(THREE, track, true), false);
  } finally {
    useKitSource(null);
  }
  // 沒有礦斗也齊（礦斗有了才畫）
  withKits(() => assert.equal(mineReady(THREE, track, true), true));
  withKits(() => assert.equal(mineReady(THREE, TRACKS.find((t) => t.id === 'neon'), true), false));
  assert.equal(MINE_PARTS.length, 24);
  assert.ok(!MINE_PARTS.includes('mn-wheel-bucket'));
  // 舊裂谷：沒換模型來源、也沒載模型時維持原本的天色與地形
  assert.equal(MINE_LOOK.toon, false);
});

test('天色與地形：模型齊了才換成青藍的天、大塊圓潤的岩壁，沒齊維持原本的裂谷', () => {
  const real = MOOD.valley;
  const before = naturalHeight(track, 3400, 700);
  useMineValley(true);
  try {
    assert.notEqual(MOOD.valley, real);
    assert.equal(MOOD.valley.rays, 0);
    assert.equal(MOOD.valley.night, 0);
    assert.equal(MINE_LOOK.toon, true);
    // 山壁：離路 230 以內的谷底開闊，往外才升高；有高牆也有開闊處（看得到藍天）
    let walls = 0;
    let open = 0;
    let total = 0;
    for (let i = 0; i < track.n; i += 12) {
      const p = track.pts[i];
      if (p.wall) continue;
      for (const side of [-1, 1]) {
        const lat = side * (half + 120);
        const near = naturalHeight(track, p.x + p.nx * lat, p.y + p.ny * lat) - p.z;
        assert.ok(near < 120, `取樣點 ${i} 離路緣 120 處就升到 ${Math.round(near)}，路旁大物件放不下`);
        const far = naturalHeight(track, p.x + p.nx * side * (half + 700), p.y + p.ny * side * (half + 700)) - p.z;
        total++;
        if (far > 200) walls++;
        if (far < 80) open++;
      }
    }
    assert.ok(walls / total > 0.15, `高牆只佔 ${(walls / total).toFixed(2)}`);
    assert.ok(open / total > 0.15, `開闊處只佔 ${(open / total).toFixed(2)}`);
  } finally {
    useMineValley(false);
  }
  assert.equal(MOOD.valley, real);
  assert.equal(MINE_LOOK.toon, false);
  assert.equal(naturalHeight(track, 3400, 700), before);
});

test('岩壁的水平大色帶：每一條都是岩橘、淺橘或岩紅，色帶之間漸層很窄', () => {
  const seen = new Set();
  for (let h = 0; h < 500; h += 3) seen.add(rockBand(h));
  const solid = [...seen].filter((c) => [0xf08a4b, 0xd9583b].includes(c));
  assert.equal(solid.length, 2);
  // 每 62 一階：階中間的顏色一定是純色帶
  assert.equal(rockBand(31), rockBand(31 + 62 * 4));
  assert.notEqual(rockBand(31), rockBand(31 + 62));
});

test('擺放：不擋路、不浮空、不重疊、不擋招牌，不在水裡，不壓到高架軌道的柱子', () => withKits(() => {
  const sites = mineSites(track);
  placeMineFlats(track);
  assert.ok(sites.length > 100, `只有 ${sites.length} 個`);
  const land = sites.filter((s) => s.kind === 'land');
  for (const s of land) {
    const gap = nearestTrackDistance(track, s.x, s.y);
    assert.ok(gap >= half + (s.name === 'mn-lamp' ? 18 : s.r + 40) - 0.5, `${s.name}@${s.i} 離路只有 ${Math.round(gap)}`);
    assert.ok(waterLine(track, s.x, s.y) < -6, `${s.name}@${s.i} 在水裡`);
    // 腳下的地：登記過整平圓之後，物件的底就貼在地面上（埋進去 1），四周離地不超過容許值
    const ground = groundHeight(track, s.x, s.y);
    assert.ok(Math.abs(s.h - (ground - 1)) < 0.01, `${s.name}@${s.i} 浮空或埋進地裡`);
    if (s.r >= 36) {
      const reach = s.r * 0.7;
      const low = Math.min(...[[reach, 0], [-reach, 0], [0, reach], [0, -reach]].map(([dx, dy]) => groundHeight(track, s.x + dx, s.y + dy)));
      assert.ok(ground - low <= 6, `${s.name}@${s.i} 腳下不平 ${Math.round(ground - low)}`);
    }
    const d = (((s.i - MV.crest) % track.n) + track.n) % track.n;
    assert.ok(d >= SIGN_CLEAR.after && d <= track.n - SIGN_CLEAR.before, `${s.name}@${s.i} 擋在招牌前面`);
  }
  // 洞穴裡的寶石與礦燈：貼著洞壁，路面中央空著
  const caves = sites.filter((s) => s.kind === 'cave');
  assert.ok(caves.length >= 6 && caves.length <= 14, `洞穴裡有 ${caves.length} 個，不要太密`);
  for (const s of caves) {
    const p = track.pts[s.i];
    assert.ok(Math.abs((s.x - p.x) * p.nx + (s.y - p.y) * p.ny) >= half + 8, `${s.name}@${s.i} 洞裡的東西太靠路中央`);
  }
  // 兩兩不重疊
  for (let a = 0; a < land.length; a++) {
    for (let b = a + 1; b < land.length; b++) {
      const d = Math.hypot(land[a].x - land[b].x, land[a].y - land[b].y);
      assert.ok(d >= land[a].r + land[b].r - 0.5, `${land[a].name}@${land[a].i} 和 ${land[b].name}@${land[b].i} 重疊 ${Math.round(d)}`);
    }
  }
  // 不壓到高架軌道的柱子
  const { knots, supports } = coasterPath(track);
  for (const s of land) for (const i of supports) assert.ok(Math.hypot(s.x - knots[i].x, s.y - knots[i].y) >= s.r + 40, `${s.name}@${s.i} 壓到軌道的柱子`);
  const count = (name) => sites.filter((s) => s.name === name).length;
  for (const name of ['mn-station', 'mn-wheel', 'mn-tower', 'mn-shop-a', 'mn-shop-b', 'mn-gem-a', 'mn-gem-b', 'mn-gem-c', 'mn-rock-a', 'mn-rock-b', 'mn-rock-c', 'mn-cactus-a', 'mn-cactus-b', 'mn-crate', 'mn-lamp', 'mn-mesa']) assert.ok(count(name) > 0, `缺 ${name}`);
  assert.ok(count('mn-lamp') <= 30, '路燈要稀疏');
  assert.ok(RADIUS['mn-wheel'] >= 180 && RADIUS['mn-mesa'] >= 300);
}));

test('平頂山與大岩石都落地：底部低於底面範圍內所有地面', () => withKits(() => {
  placeMineFlats(track);
  const mesas = mineSites(track).filter((s) => s.kind === 'mesa');
  assert.ok(mesas.length >= 6);
  for (const s of mesas) {
    const low = lowestGround(track, s, s.rot, MESA_HALF[0] * s.scale, MESA_HALF[1] * s.scale);
    assert.ok(s.h < low - 20, `${s.name}@${s.i} 底部 ${Math.round(s.h)} 沒有低於地面 ${Math.round(low)}`);
    for (const [fx, fz] of [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0], [1, 0], [-1, 0]]) {
      const [lx, lz] = [fx * MESA_HALF[0] * s.scale, fz * MESA_HALF[1] * s.scale];
      const ground = groundHeight(track, s.x + lx * Math.cos(s.rot) + lz * Math.sin(s.rot), s.y - lx * Math.sin(s.rot) + lz * Math.cos(s.rot));
      assert.ok(s.h < ground, `${s.name}@${s.i} 底面角落懸空`);
    }
  }
}));

test('招牌前面不擋視線：來車從後面 70 個取樣點看招牌，視線附近沒有任何物件', () => withKits(() => {
  const sites = mineSites(track);
  const sign = track.pts[MV.crest];
  for (let back = 6; back <= 70; back += 8) {
    const eye = track.pts[(MV.crest - back + track.n) % track.n];
    for (const s of sites) {
      if (s.kind !== 'land') continue;
      // 眼睛到招牌中心的線段（平面上）離物件圓心夠遠
      const [dx, dy] = [sign.x - eye.x, sign.y - eye.y];
      const t = Math.max(0, Math.min(1, ((s.x - eye.x) * dx + (s.y - eye.y) * dy) / (dx * dx + dy * dy)));
      assert.ok(Math.hypot(s.x - (eye.x + dx * t), s.y - (eye.y + dy * t)) > s.r * 0.5 + 20, `${s.name}@${s.i} 擋住取樣點 ${MV.crest - back} 看招牌的視線`);
    }
  }
}));

test('過了招牌往下的近處（離路緣 60～250）有摩天輪、車站、井架、大寶石與商店，兩側都有', () => withKits(() => {
  const sites = mineSites(track).filter((s) => s.i >= 960 && s.i <= 1130 && s.kind === 'land');
  const edge = (s) => nearestTrackDistance(track, s.x, s.y) - half;
  const near = (name) => sites.filter((s) => s.name === name && edge(s) >= 60 && edge(s) <= (name === 'mn-wheel' ? 480 : name === 'mn-tower' ? 330 : 250));
  for (const name of ['mn-wheel', 'mn-station', 'mn-tower', 'mn-gem-a']) assert.ok(near(name).length >= 1, `缺近處的 ${name}`);
  assert.ok(sites.filter((s) => /mn-shop/.test(s.name) && edge(s) <= 250).length >= 1, '缺近處的商店');
  for (const side of [-1, 1]) assert.ok(sites.filter((s) => s.side === side && ['mn-wheel', 'mn-station', 'mn-tower', 'mn-gem-a', 'mn-shop-a', 'mn-shop-b'].includes(s.name)).length >= 2, `${side} 側的大物件太少`);
}));

test('坡頂立「礦車樂園」招牌（930～960）、朝向穩定；坡度不超過上限，洞穴、橋與跳台沒動', () => {
  const { pts, n, spacing } = track;
  pts.forEach((p, i) => assert.ok(Math.abs(pts[(i + 1) % n].z - p.z) / spacing < 0.26, `第 ${i} 點太陡`));
  const crest = pts.slice(880, 1040).reduce((best, p, k) => (p.z > best.z ? { z: p.z, i: 880 + k } : best), { z: -1e9, i: 0 });
  assert.ok(Math.abs(crest.i - MV.crest) <= 12, `坡頂在 ${crest.i}`);
  assert.ok(MV.crest >= 930 && MV.crest <= 960, '招牌在 930～960');
  // 招牌附近朝向穩定：前後各 30 個取樣點轉不到 0.25 弧度
  const turn = Math.abs(Math.atan2(Math.sin(pts[MV.crest + 30].angle - pts[MV.crest - 30].angle), Math.cos(pts[MV.crest + 30].angle - pts[MV.crest - 30].angle)));
  assert.ok(turn < 0.5, `招牌附近彎了 ${turn.toFixed(2)}`);
  assert.ok(crest.z - pts[crest.i - 90].z > 20, '坡頂前要先爬上去');
  assert.ok(crest.z - pts[crest.i + 60].z > 60, '坡頂後要往下衝得有感');
  assert.ok(crest.z >= 175, `坡頂只有 ${Math.round(crest.z)}`);
  assert.deepEqual([track.bridges[0].from, track.bridges[0].to, track.tunnels[0].from, track.tunnels[0].to, track.tunnels[1].from, track.tunnels[1].to], [512, 563, 586, 693, 787, 834]);
  assert.equal(track.n, 1608);
  assert.deepEqual(track.jumps.map((j) => j.seg), [222, 726, 1029, 1429]);
  for (const [a, b] of [[500, 700], [780, 850]]) for (let i = a; i < b; i++) assert.ok(Math.abs(pts[i + 1].z - pts[i].z) < 1.5, `${i} 路面不連續`);
  // 第二個洞穴與橋的高度和改前一樣
  assert.ok(Math.abs(pts[800].z - 143) < 0.6 && Math.abs(pts[520].z - 20) < 3);
  // 拱門 3～4 座，不在橋與洞穴上，和招牌、跳台、起點、軌道的跨路處錯開
  assert.ok(ARCH_SAMPLES.length >= 3 && ARCH_SAMPLES.length <= 4);
  for (const i of ARCH_SAMPLES) {
    assert.ok(!pts[i].wall, `拱門 ${i} 在橋或洞穴上`);
    assert.ok(wrap(i - MV.crest) > 120);
    for (const j of track.jumps) assert.ok(wrap(i - j.seg) > 60, `拱門 ${i} 太靠近跳台`);
    assert.ok(wrap(i - 0) > 60, '拱門不蓋住起點');
    assert.ok(wrap(i - COASTER.from) > 30 && wrap(i - COASTER.to) > 30, '拱門和軌道跨路處錯開');
  }
  assert.ok(ARCH_SAMPLES.every((i) => track.gates.every((g) => wrap(i - g) > 20)), '和原本大門的位置錯開');
});

test('高架礦車軌道：兩次從路面上方跨過去（淨高 ≥ 190）、柱子不在路上、一圈平順相接沒有斷開、每段都有支撐', () => withKits(() => {
  const { knots, length, supports } = coasterPath(track);
  assert.ok(length > 3000);
  // 平順：相鄰節點不超過 70，轉向不超過 0.4 弧度，高度差不超過 45
  knots.forEach((k, i) => {
    const [a, b, c] = [knots[(i + knots.length - 1) % knots.length], k, knots[(i + 1) % knots.length]];
    assert.ok(Math.hypot(c.x - b.x, c.y - b.y) <= 70, `節點 ${i} 斷開`);
    assert.ok(Math.abs(c.z - b.z) < 45, `節點 ${i} 高度跳太大`);
    const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)), Math.cos(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x))));
    assert.ok(turn < 0.4, `節點 ${i} 轉太急 ${turn.toFixed(2)}`);
  });
  // 兩次跨路：側向 v 從一邊換到另一邊兩次，跨路時淨高夠
  let crossings = 0;
  knots.forEach((k, i) => { if ((k.v < 0) !== (knots[(i + 1) % knots.length].v < 0)) crossings++; });
  assert.equal(crossings, 2);
  assert.ok(coasterClearance(track) >= 190, `淨高只有 ${Math.round(coasterClearance(track))}`);
  // 柱子都在路外（柱子寬 70，內側離中心線至少 274），沒有在水裡，離地有東西可以疊
  for (const i of supports) {
    const k = knots[i];
    assert.ok(nearestTrackDistance(track, k.x, k.y) >= 274 + 35, `柱子 ${i} 太靠路`);
    assert.ok(waterLine(track, k.x, k.y) < -5, `柱子 ${i} 在水裡`);
    assert.ok(k.z - 14 > groundHeight(track, k.x, k.y), `柱子 ${i} 在地面下`);
  }
  // 每個節點離最近的柱子不超過 130（沿軌道），只有跨路的那段（兩端都有柱子）可以更長
  const sup = supports.map((i) => knots[i].s).sort((a, b) => a - b);
  for (let i = 0; i < sup.length; i++) {
    const gap = (sup[(i + 1) % sup.length] - sup[i] + length) % length;
    const [a, b] = [knots.find((k) => k.s === sup[i]), knots.find((k) => k.s === sup[(i + 1) % sup.length])];
    if (gap > 130) assert.ok(Math.abs(a.v) >= COASTER.supportMin && Math.abs(b.v) >= COASTER.supportMin && Math.sign(a.v) !== Math.sign(b.v), `柱子之間空了 ${Math.round(gap)} 卻不是跨路`);
  }
  // 載具沿軌道走一圈會回到原點
  const [p0, p1] = [coasterAt(track, 0), coasterAt(track, length)];
  assert.ok(Math.hypot(p0.x - p1.x, p0.y - p1.y, p0.h - p1.h) < 0.01);
}));

test('軌道的零件：mn-rail 一段一個、mn-trestle 往下疊到地面、2～3 列礦車每列 3～4 台會動', () => withKits(() => {
  const { group, tick } = build();
  const { knots, supports } = coasterPath(track);
  assert.equal(group.getObjectByName('mn-rail').count, knots.length);
  assert.ok(group.getObjectByName('mn-trestle').count >= supports.length);
  const carts = group.getObjectByName('mn-cart');
  assert.ok(carts.count >= 6 && carts.count <= 12, `礦車 ${carts.count} 台`);
  const before = Array.from(carts.instanceMatrix.array.slice(0, 16));
  tick.forEach((f) => f(5));
  assert.notDeepEqual(Array.from(carts.instanceMatrix.array.slice(0, 16)), before);
  // 礦車每一台都貼在軌道上（離軌道上最近的節點不超過 61）
  const m = new THREE.Matrix4();
  for (let i = 0; i < carts.count; i++) {
    carts.getMatrixAt(i, m);
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    assert.ok(knots.some((k) => Math.hypot(k.x - pos.x, k.y - pos.z) < 61), `礦車 ${i} 離開軌道`);
  }
}));

test('繪圖呼叫：同種模型一個 InstancedMesh，整張地圖的網格數有上限（電腦 ≤ 50、手機 ≤ 46）', () => withKits(() => {
  for (const [crowd, max] of [[1, 50], [0.5, 46]]) {
    const { group } = build(crowd);
    const meshes = [];
    group.traverse((o) => (o.isMesh || o.isPoints) && meshes.push(o));
    assert.ok(meshes.length > 20, `網格 ${meshes.length}`);
    assert.ok(meshes.length <= max, `crowd ${crowd}：${meshes.length} 個網格，上限 ${max}`);
    const names = meshes.map((m) => m.name);
    assert.equal(new Set(names).size, names.length, '有重複的網格名稱');
    for (const m of meshes) if (m.isInstancedMesh) assert.ok(m.count > 0, `${m.name} 沒有實例`);
  }
}));

test('手機（low）也走新場景，不加任何貼圖', () => withKits(() => {
  const { group, built } = build(0.5);
  assert.ok(built);
  group.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'aoMap', 'emissiveMap']) assert.ok(!m[key], `${o.name} 有貼圖 ${key}`);
  });
}));

test('路面、護欄、橋、洞穴：五區底色都在頂點色裡，護欄是粗木樁加橫桿與斜撐，洞穴有木支撐框與寶石，轉輪會轉、礦斗朝下', () => withKits(() => {
  const { group, tick } = build();
  const body = group.getObjectByName('mn-body');
  const col = body.geometry.attributes.color;
  const colors = new Set();
  for (let i = 0; i < col.count; i += 3) colors.add(new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString());
  for (const z of MINE_ZONES) assert.ok(colors.has(new THREE.Color(z.road).getHexString()), `${z.id} 路面底色`);
  assert.ok(group.getObjectByName('mn-posts').count > 100);
  assert.ok(group.getObjectByName('mn-cave-frames').count >= 10);
  assert.ok(group.getObjectByName('mn-gem-b') && group.getObjectByName('mn-gem-c'));
  const tower = group.getObjectByName('mn-tower-wheel');
  const wheel = group.getObjectByName('mn-wheel-ring');
  assert.ok(tower.count >= 1 && wheel.count >= 1);
  for (const mesh of [tower, wheel]) {
    tick.forEach((f) => f(1));
    const was = Array.from(mesh.instanceMatrix.array.slice(0, 16));
    tick.forEach((f) => f(9));
    assert.notDeepEqual(Array.from(mesh.instanceMatrix.array.slice(0, 16)), was, `${mesh.name} 不會轉`);
  }
  // 熱氣球 2～4 顆慢慢飄
  const balloons = group.getObjectByName('mn-balloon');
  assert.ok(balloons.count >= 2 && balloons.count <= 4 && BALLOONS.length === balloons.count);
  assert.equal(group.getObjectByName('mn-wheel-bucket'), undefined, '礦斗模型沒有就不畫');
}));

test('礦斗有了才畫：每個輪子 8 個、顏色各不相同、轉的時候始終朝下', () => withKits(() => {
  const { group, tick } = build();
  const buckets = group.getObjectByName('mn-wheel-bucket');
  const wheel = group.getObjectByName('mn-wheel-ring');
  assert.equal(buckets.count, wheel.count * 8);
  const colors = new Set();
  const c = new THREE.Color();
  for (let i = 0; i < 8; i++) { buckets.getColorAt(i, c); colors.add(c.getHex()); }
  assert.equal(colors.size, 8);
  for (const t of [0, 7, 31]) {
    tick.forEach((f) => f(t));
    const m = new THREE.Matrix4();
    for (let i = 0; i < buckets.count; i++) {
      buckets.getMatrixAt(i, m);
      assert.ok(new THREE.Vector3(0, 1, 0).transformDirection(m).y > 0.999, `礦斗 ${i} 沒有朝下`);
    }
  }
}, true));

test('轉軸中心的高度和 tools/blender/mine.py 的 TOWER_HUB、WHEEL_HUB 一致', () => {
  const py = fs.readFileSync(new URL('../../tools/blender/mine.py', import.meta.url), 'utf8');
  const hub = (name) => Number(new RegExp(`${name}\\s*=\\s*\\(\\s*[-\\d.]+\\s*,\\s*([-\\d.]+)`).exec(py)?.[1]);
  assert.equal(hub('TOWER_HUB'), HUB.tower);
  assert.equal(hub('WHEEL_HUB'), HUB.wheel);
});

test('坡頂招牌：字面（本地 +z）朝向來車，也就是朝著賽道行進的反方向', () => withKits(() => {
  const { group } = build();
  const sign = group.getObjectByName('mn-sign');
  assert.ok(sign, '找不到招牌');
  const m = new THREE.Matrix4();
  sign.getMatrixAt(0, m);
  const face = new THREE.Vector3(0, 0, 1).transformDirection(m);
  const p = track.pts[MV.crest];
  const q = track.pts[(MV.crest + 1) % track.n];
  const run = new THREE.Vector3(q.x - p.x, 0, q.y - p.y).normalize();
  assert.ok(face.dot(run) < -0.95, `字面應迎著來車，點積 ${face.dot(run).toFixed(2)}`);
}));
