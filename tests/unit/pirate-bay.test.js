// 海灣整圈卡通風「熱鬧的海盜港」（pirate-bay.js）：五個底色區域、擺放不擋路不重疊不浮空、招牌視線、繪圖呼叫上限、坡度、模型沒齊時維持原樣
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { WATER_LEVEL, barriers, groundHeight, trackInfo, waterDepth, waterLine } from '../../public/games/kart/terrain.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { useKitSource } from '../../public/games/kart/night-market.js';
import { nearestTrackDistance } from '../../public/games/kart/neon-town.js';
import { ARCH_SAMPLES, PB, PIRATE_COLOR, PIRATE_PARTS, PIRATE_ZONES, RADIUS, buildPirateBay, buoySites, dockSites, pirateReady, pirateSites, pirateZoneOf } from '../../public/games/kart/pirate-bay.js';
import { MOOD, usePirateBay } from '../../public/games/kart/looks.js';

const track = TRACKS.find((t) => t.id === 'bay');
const { half } = trackInfo(track);

/** 測試用的模型來源（只在測試裡，正式比賽不會呼叫）：每個零件一塊方塊 */
const box = (T) => ({
  geometries: () => ({
    paint: mergeParts(T, [{ geo: new T.BoxGeometry(100, 100, 100), at: [0, 50, 0], color: PIRATE_COLOR.wood }]),
    glow: mergeParts(T, [{ geo: new T.BoxGeometry(40, 40, 4), at: [0, 50, 52], color: PIRATE_COLOR.yellow }]),
  }),
});
const withKits = (fn) => {
  useKitSource((T) => box(T));
  try { return fn(); } finally { useKitSource(null); }
};
const build = (crowd = 1) => {
  const group = new THREE.Group();
  const tick = [];
  const built = buildPirateBay({ THREE, track, group, tick, q: { crowd, pbr: crowd === 1 } });
  return { group, tick, built };
};
const wrap = (d) => Math.min(Math.abs(d), track.n - Math.abs(d));

test('五個底色區域：頭尾相接蓋滿整圈、底色各不相同、顏色都在調色盤裡', () => {
  let at = 0;
  for (const z of PIRATE_ZONES) {
    assert.equal(z.from, at);
    at = z.to;
  }
  assert.equal(at, track.n);
  assert.equal(PIRATE_ZONES.length, 5);
  assert.equal(new Set(PIRATE_ZONES.map((z) => z.road)).size, 5);
  assert.deepEqual(PIRATE_ZONES.map((z) => z.id), ['beach', 'town', 'bridge', 'harbor', 'treasure']);
  assert.equal(pirateZoneOf(track, 100).id, 'beach');
  assert.equal(pirateZoneOf(track, 700).id, 'town');
  assert.equal(pirateZoneOf(track, 1000).id, 'bridge');
  assert.equal(pirateZoneOf(track, 1500).id, 'harbor');
  assert.equal(pirateZoneOf(track, track.n + 5).id, 'beach');
  assert.equal(pirateZoneOf(track, 2300).id, 'treasure');
  // 路面底色要鮮明：每區的最大色差（飽和度）都夠高
  for (const z of PIRATE_ZONES) {
    const ch = [16, 8, 0].map((sh) => (z.road >> sh) & 255);
    assert.ok(Math.max(...ch) - Math.min(...ch) > 110, `${z.id} 底色太灰`);
  }
  assert.equal(Object.values(PIRATE_COLOR).length, 10);
});

test('模型沒齊時 pirateReady 為 false、buildPirateBay 不蓋東西（整張維持原本的海灣）', () => {
  useKitSource(() => null);
  try {
    assert.equal(pirateReady(THREE, track, true), false);
    assert.equal(buildPirateBay({ THREE, track, group: new THREE.Group(), tick: [], q: { crowd: 1, pbr: true } }), null);
  } finally {
    useKitSource(null);
  }
  // 少一個零件也不行
  useKitSource((T, fine, name) => (name === 'pr-fish' ? null : box(T)));
  try {
    assert.equal(pirateReady(THREE, track, true), false);
  } finally {
    useKitSource(null);
  }
  withKits(() => assert.equal(pirateReady(THREE, track, true), true));
  // 其他賽道不受影響
  withKits(() => assert.equal(pirateReady(THREE, TRACKS.find((t) => t.id === 'neon'), true), false));
  assert.equal(PIRATE_PARTS.length, 18);
});

test('天色：模型齊了才換成明亮的卡通白天，沒齊維持原本的海灣', () => {
  const real = MOOD.water;
  usePirateBay(true);
  assert.notEqual(MOOD.water, real);
  assert.equal(MOOD.water.night, 0);
  assert.equal(MOOD.water.rays, 0);
  usePirateBay(false);
  assert.equal(MOOD.water, real);
});

test('擺放：不擋路、不浮空、不重疊、不擋招牌，海上的在夠深的水裡', () => {
  const sites = pirateSites(track);
  assert.ok(sites.length > 60);
  for (const s of sites) {
    const gap = nearestTrackDistance(track, s.x, s.y);
    assert.ok(gap >= half + (s.name === 'pr-lamp' ? 16 : s.r + 40) - 0.5, `${s.name}@${s.i} 離路只有 ${Math.round(gap)}`);
    if (s.kind === 'land') {
      assert.ok(groundHeight(track, s.x, s.y) >= 1 && waterLine(track, s.x, s.y) < -6, `${s.name}@${s.i} 不在陸地上`);
      assert.ok(Math.abs(s.h - (groundHeight(track, s.x, s.y) - (s.name === 'pr-lamp' ? 1 : 2))) < 0.01, `${s.name}@${s.i} 浮空`);
    } else {
      assert.ok(waterDepth(track, s.x, s.y) >= 28, `${s.name}@${s.i} 水太淺`);
      assert.equal(s.h, WATER_LEVEL);
    }
    // 招牌前後 80 個取樣點內，陸上的東西一律不放；海上的船離路至少 565，在招牌柱子（離中心 340）外面很遠，不擋視線
    assert.ok(s.kind === 'sea' || wrap(s.i - PB.crest) >= 80, `${s.name}@${s.i} 擋在招牌前面`);
  }
  // 兩兩不重疊（大小用擺放半徑）
  for (let a = 0; a < sites.length; a++) {
    for (let b = a + 1; b < sites.length; b++) {
      const d = Math.hypot(sites[a].x - sites[b].x, sites[a].y - sites[b].y);
      assert.ok(d >= sites[a].r + sites[b].r - 0.5, `${sites[a].name}@${sites[a].i} 和 ${sites[b].name}@${sites[b].i} 重疊 ${Math.round(d)}`);
    }
  }
  const count = (name) => sites.filter((s) => s.name === name).length;
  assert.ok(count('pr-ship') >= 5 && count('pr-ship') <= 6, `海盜船 ${count('pr-ship')} 艘`);
  for (const name of ['pr-house-a', 'pr-house-b', 'pr-house-c', 'pr-tower', 'pr-crane', 'pr-barrels', 'pr-chest', 'pr-palm', 'pr-bush', 'pr-lamp', 'pr-boat']) assert.ok(count(name) > 0, `缺 ${name}`);
  // 海盜鎮最密，其他區稀疏
  const houses = (id) => sites.filter((s) => s.name.startsWith('pr-house') && s.zone === id).length;
  for (const id of ['beach', 'bridge', 'harbor', 'treasure']) assert.ok(houses('town') > houses(id) * 2, `海盜鎮的小屋要比 ${id} 密`);
  assert.ok(RADIUS['pr-ship'] > 200);
});

test('碼頭、浮標：不壓到路、不重疊物件；船舵拱門 3～4 座，不在橋上與隧道裡、跟招牌和跳台錯開', () => {
  const sites = pirateSites(track);
  for (const d of dockSites(track)) {
    assert.ok(nearestTrackDistance(track, d.x, d.y) >= half + 14);
    assert.ok(sites.every((s) => Math.hypot(s.x - d.x, s.y - d.y) >= s.r + 50 - 0.5), '碼頭壓到別的東西');
  }
  for (const b of buoySites(track)) assert.ok(waterDepth(track, b.x, b.y) >= 8 && nearestTrackDistance(track, b.x, b.y) >= half + 40);
  assert.ok(ARCH_SAMPLES.length >= 3 && ARCH_SAMPLES.length <= 4);
  for (const i of ARCH_SAMPLES) {
    assert.ok(!track.pts[i].wall, `拱門 ${i} 在橋或隧道上`);
    assert.ok(wrap(i - PB.crest) > 120);
    for (const j of track.jumps) assert.ok(wrap(i - j.seg) > 60, `拱門 ${i} 太靠近跳台`);
    assert.ok(wrap(i - 0) > 60, '拱門不蓋住起點');
  }
  assert.ok(ARCH_SAMPLES.every((i) => track.gates.every((g) => wrap(i - g) > 20)), '和原本大門的位置錯開');
});

test('繪圖呼叫：同種模型一個 InstancedMesh，整張地圖的網格數有上限（電腦 ≤ 50、手機 ≤ 45）', () => {
  withKits(() => {
    for (const [crowd, max] of [[1, 50], [0.5, 45]]) {
      const { group } = build(crowd);
      const meshes = [];
      group.traverse((o) => o.isMesh && meshes.push(o));
      assert.ok(meshes.length > 20, `網格 ${meshes.length}`);
      assert.ok(meshes.length <= max, `crowd ${crowd}：${meshes.length} 個網格，上限 ${max}`);
      const names = meshes.filter((m) => m.name.startsWith('pr-')).map((m) => m.name);
      // 同一個零件只有一個網格（海底的藏寶箱另外用 pr-chest-sea）
      assert.equal(new Set(names).size, names.length, '有重複的網格名稱');
      for (const m of meshes) {
        if (m.isInstancedMesh) assert.ok(m.count > 0);
      }
    }
  });
});

test('手機（low）也走新場景，不加任何貼圖', () => {
  withKits(() => {
    const { group, built } = build(0.5);
    assert.ok(built);
    group.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'aoMap', 'emissiveMap']) assert.ok(!m[key], `${o.name} 有貼圖 ${key}`);
    });
  });
});

test('路面與護欄：五區底色都在頂點色裡，護欄是繩子加白木樁，隧道有發光圓環', () => {
  withKits(() => {
    const { group } = build();
    const body = group.getObjectByName('pr-body');
    const col = body.geometry.attributes.color;
    const colors = new Set();
    for (let i = 0; i < col.count; i += 3) colors.add(new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString());
    for (const z of PIRATE_ZONES) assert.ok(colors.has(new THREE.Color(z.road).getHexString()), `${z.id} 路面底色`);
    assert.ok(group.getObjectByName('pr-posts').count > 100);
    assert.ok(group.getObjectByName('pr-ribs').count > 15);
    assert.ok(group.getObjectByName('pr-tunnel'));
    // 護欄位置照 barriers()：繩子的橫向位置離中心線至少是護欄位置
    const wall = barriers(track);
    assert.ok(wall[0][100] >= half + 4);
  });
});

test('坡度：吊橋改成坡頂後往下衝，每一步都不陡過上限，隧道與其他路段不受影響', () => {
  const { pts, n, spacing } = track;
  pts.forEach((p, i) => assert.ok(Math.abs(pts[(i + 1) % n].z - p.z) / spacing < 0.26, `第 ${i} 點太陡`));
  const crest = pts.slice(900, 1100).reduce((best, p, k) => (p.z > best.z ? { z: p.z, i: 900 + k } : best), { z: -1e9, i: 0 });
  assert.ok(Math.abs(crest.i - PB.crest) <= 12, `坡頂在 ${crest.i}`);
  assert.ok(crest.z - pts[crest.i - 90].z > 20, '坡頂前要先爬上去');
  assert.ok(crest.z - pts[crest.i + 60].z > 60, '坡頂後要往下衝');
  assert.ok(track.bridges[0].from < PB.crest && PB.crest < track.bridges[0].to, '坡頂在吊橋上');
  // 海底隧道的深度、橋的範圍沒動
  assert.ok(Math.min(...pts.map((p) => p.z)) < -105);
  assert.deepEqual([track.bridges[0].from, track.bridges[0].to, track.tunnels[0].from, track.tunnels[0].to], [879, 1026, 1433, 1680]);
  assert.equal(track.n, 2398);
});
