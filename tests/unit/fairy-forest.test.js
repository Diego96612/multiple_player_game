// 森林整圈卡通風「會發光的蘑菇精靈村」（fairy-forest.js）：五個底色區域、擺放不擋路不重疊不浮空、招牌視線、繪圖呼叫上限、坡度、模型沒齊時維持原樣
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { barriers, groundHeight, trackInfo, waterLine } from '../../public/games/kart/terrain.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { useKitSource } from '../../public/games/kart/night-market.js';
import { nearestTrackDistance } from '../../public/games/kart/neon-town.js';
import { ARCH_SAMPLES, FAIRY_COLOR, FAIRY_PARTS, FAIRY_ZONES, FV, RADIUS, SIGN_CLEAR, buildFairyForest, fairyReady, fairySites, fairyZoneOf } from '../../public/games/kart/fairy-forest.js';
import { FOREST_LOOK, MOOD, useFairyForest } from '../../public/games/kart/looks.js';

const track = TRACKS.find((t) => t.id === 'forest');
const { half } = trackInfo(track);

/** 測試用的模型來源（只在測試裡，正式比賽不會呼叫）：每個零件一塊方塊 */
const box = (T) => ({
  geometries: () => ({
    paint: mergeParts(T, [{ geo: new T.BoxGeometry(100, 100, 100), at: [0, 50, 0], color: FAIRY_COLOR.wood }]),
    glow: mergeParts(T, [{ geo: new T.BoxGeometry(40, 40, 4), at: [0, 50, 52], color: FAIRY_COLOR.glowYellow }]),
  }),
});
const withKits = (fn) => {
  useKitSource((T) => box(T));
  try { return fn(); } finally { useKitSource(null); }
};
const build = (crowd = 1) => {
  const group = new THREE.Group();
  const tick = [];
  const built = buildFairyForest({ THREE, track, group, tick, q: { crowd, pbr: crowd === 1 } });
  return { group, tick, built };
};
const wrap = (d) => Math.min(Math.abs(d), track.n - Math.abs(d));

test('五個底色區域：頭尾相接蓋滿整圈、底色各不相同、顏色鮮明，分區位置照工作單', () => {
  let at = 0;
  for (const z of FAIRY_ZONES) {
    assert.equal(z.from, at);
    at = z.to;
  }
  assert.equal(at, track.n);
  assert.deepEqual(FAIRY_ZONES.map((z) => z.id), ['gate', 'cave', 'canopy', 'shroom', 'village']);
  assert.deepEqual(FAIRY_ZONES.map((z) => z.from), [0, 480, 760, 1080, 1440]);
  assert.equal(new Set(FAIRY_ZONES.map((z) => z.road)).size, 5);
  assert.equal(fairyZoneOf(track, 100).id, 'gate');
  assert.equal(fairyZoneOf(track, 600).id, 'cave');
  assert.equal(fairyZoneOf(track, 900).id, 'canopy');
  assert.equal(fairyZoneOf(track, 1200).id, 'shroom');
  assert.equal(fairyZoneOf(track, 1600).id, 'village');
  assert.equal(fairyZoneOf(track, track.n + 5).id, 'gate');
  for (const z of FAIRY_ZONES) {
    for (const color of [z.road, z.road2 ?? z.road]) {
      const ch = [16, 8, 0].map((sh) => (color >> sh) & 255);
      assert.ok(Math.max(...ch) - Math.min(...ch) > 90, `${z.id} 底色太灰`);
    }
  }
  assert.equal(Object.values(FAIRY_COLOR).length, 11);
  // 蘑菇大 S 從奶油黃漸變到橘
  assert.ok(FAIRY_ZONES[3].road2);
});

test('模型沒齊時 fairyReady 為 false、buildFairyForest 不蓋東西（整張維持原本的森林）', () => {
  useKitSource(() => null);
  try {
    assert.equal(fairyReady(THREE, track, true), false);
    assert.equal(buildFairyForest({ THREE, track, group: new THREE.Group(), tick: [], q: { crowd: 1, pbr: true } }), null);
  } finally {
    useKitSource(null);
  }
  // 少一個零件也不行
  useKitSource((T, fine, name) => (name === 'fv-hill' ? null : box(T)));
  try {
    assert.equal(fairyReady(THREE, track, true), false);
  } finally {
    useKitSource(null);
  }
  withKits(() => assert.equal(fairyReady(THREE, track, true), true));
  // 其他賽道不受影響
  withKits(() => assert.equal(fairyReady(THREE, TRACKS.find((t) => t.id === 'neon'), true), false));
  assert.equal(FAIRY_PARTS.length, 21);
});

test('天色：模型齊了才換成黃昏的紫藍到暖粉，沒齊維持原本的森林', () => {
  const real = MOOD.trees;
  useFairyForest(true);
  assert.notEqual(MOOD.trees, real);
  assert.equal(MOOD.trees.night, 0);
  assert.equal(MOOD.trees.rays, 0);
  assert.equal(FOREST_LOOK.toon, true);
  useFairyForest(false);
  assert.equal(MOOD.trees, real);
  assert.equal(FOREST_LOOK.toon, false);
});

test('擺放：不擋路、不浮空、不重疊、不擋招牌，不在水裡', () => {
  const sites = fairySites(track);
  assert.ok(sites.length > 120, `只有 ${sites.length} 個`);
  for (const s of sites) {
    if (s.kind === 'cave') continue;
    const gap = nearestTrackDistance(track, s.x, s.y);
    assert.ok(gap >= half + (s.name === 'fv-lamp' ? 16 : s.r + 40) - 0.5, `${s.name}@${s.i} 離路只有 ${Math.round(gap)}`);
    assert.ok(waterLine(track, s.x, s.y) < -6, `${s.name}@${s.i} 在水裡`);
    // 腳下的地：高度取自地面，下坡側離地不超過容許值（房子的底座埋進地裡一點）
    const ground = groundHeight(track, s.x, s.y);
    assert.ok(Math.abs(s.h - (ground - (s.name === 'fv-lamp' ? 1 : s.kind === 'hill' ? 24 : 2))) < 0.01, `${s.name}@${s.i} 浮空`);
    const reach = s.r * 0.7;
    const low = Math.min(...[[reach, 0], [-reach, 0], [0, reach], [0, -reach]].map(([dx, dy]) => groundHeight(track, s.x + dx, s.y + dy)));
    assert.ok(ground - low <= (s.kind === 'hill' ? 140 : 30) + 0.5, `${s.name}@${s.i} 腳下太陡 ${Math.round(ground - low)}`);
    // 招牌前 70 個取樣點到後 8 個取樣點之間不放東西，不擋來車看大招牌的視線
    const d = (((s.i - FV.crest) % track.n) + track.n) % track.n;
    assert.ok(d >= SIGN_CLEAR.after && d <= track.n - SIGN_CLEAR.before, `${s.name}@${s.i} 擋在招牌前面`);
  }
  // 洞穴裡的小蘑菇：貼著洞壁，不在路面中央
  for (const s of sites.filter((x) => x.kind === 'cave')) {
    const p = track.pts[s.i];
    const lat = Math.abs((s.x - p.x) * p.nx + (s.y - p.y) * p.ny);
    assert.ok(lat >= half + 8, `${s.name}@${s.i} 洞裡的蘑菇太靠路中央 ${Math.round(lat)}`);
  }
  // 兩兩不重疊（大小用擺放半徑；洞穴裡的小蘑菇另外算）
  const land = sites.filter((s) => s.kind !== 'cave');
  for (let a = 0; a < land.length; a++) {
    for (let b = a + 1; b < land.length; b++) {
      const d = Math.hypot(land[a].x - land[b].x, land[a].y - land[b].y);
      assert.ok(d >= land[a].r + land[b].r - 0.5, `${land[a].name}@${land[a].i} 和 ${land[b].name}@${land[b].i} 重疊 ${Math.round(d)}`);
    }
  }
  const count = (name) => sites.filter((s) => s.name === name).length;
  for (const name of ['fv-house-a', 'fv-house-b', 'fv-house-c', 'fv-tree-house', 'fv-mill', 'fv-shroom-a', 'fv-shroom-b', 'fv-shroom-c', 'fv-shroom-group', 'fv-tree-a', 'fv-tree-b', 'fv-pine', 'fv-flower', 'fv-bush', 'fv-stump', 'fv-lamp', 'fv-hill']) assert.ok(count(name) > 0, `缺 ${name}`);
  assert.ok(RADIUS['fv-tree-house'] >= 130 && RADIUS['fv-hill'] >= 250);
});

test('精靈村（1440～1820）的小屋最密；過了招牌往下的近處（離路緣 60～250）有樹屋、大蘑菇與小屋', () => {
  const sites = fairySites(track);
  const houses = (id) => sites.filter((s) => s.name.startsWith('fv-house') && s.zone === id).length;
  for (const id of ['gate', 'cave', 'canopy', 'shroom']) assert.ok(houses('village') > houses(id) * 2 - 1, `精靈村的小屋要比 ${id} 密`);
  // 吊橋後的大下坡：兩側各有大物件，離路緣（中心線 + half）60～250
  const down = sites.filter((s) => s.i >= 900 && s.i <= 1100 && s.kind === 'land');
  const edge = (s) => nearestTrackDistance(track, s.x, s.y) - half;
  const near = (name) => down.filter((s) => s.name === name && edge(s) >= 60 && edge(s) <= 250);
  assert.ok(near('fv-tree-house').length >= 1, '缺近處的樹屋');
  assert.ok(near('fv-shroom-a').length >= 1, '缺近處的大蘑菇');
  assert.ok(down.filter((s) => s.name.startsWith('fv-house') && edge(s) <= 250).length >= 1, '缺近處的小屋');
  // 左右兩側都有大物件
  const side = (sgn) => down.filter((s) => s.side === sgn && ['fv-tree-house', 'fv-shroom-a', 'fv-house-a', 'fv-house-b', 'fv-house-c'].includes(s.name)).length;
  assert.ok(side(1) >= 1 && side(-1) >= 1, '兩側都要有大物件');
});

test('吊橋前的最高點立「精靈村」招牌，過了招牌往下衝；坡度不超過上限，隧道、橋與跳台沒動', () => {
  const { pts, n, spacing } = track;
  pts.forEach((p, i) => assert.ok(Math.abs(pts[(i + 1) % n].z - p.z) / spacing < 0.26, `第 ${i} 點太陡`));
  const crest = pts.slice(780, 1000).reduce((best, p, k) => (p.z > best.z ? { z: p.z, i: 780 + k } : best), { z: -1e9, i: 0 });
  assert.ok(Math.abs(crest.i - FV.crest) <= 12, `坡頂在 ${crest.i}`);
  assert.ok(FV.crest >= 850 && FV.crest <= 900 && FV.crest < track.bridges[0].from, '招牌在吊橋前');
  assert.ok(crest.z - pts[crest.i - 90].z > 15, '坡頂前要先爬上去');
  assert.ok(crest.z - pts[crest.i + 150].z > 70, '坡頂後要往下衝');
  assert.deepEqual([track.bridges[0].from, track.bridges[0].to, track.tunnels[0].from, track.tunnels[0].to], [892, 963, 554, 634]);
  assert.equal(track.n, 1820);
  // 橋上與隧道的路面照樣連續（沒有被改出落差）
  for (let i = 540; i < 650; i++) assert.ok(Math.abs(pts[i + 1].z - pts[i].z) < 1.5);
  // 吊橋塔柱在橋上、拱門 3～4 座不在橋上與洞穴裡、跟招牌和跳台錯開
  assert.ok(FV.towers.every((i) => i > track.bridges[0].from && i < track.bridges[0].to));
  assert.ok(ARCH_SAMPLES.length >= 3 && ARCH_SAMPLES.length <= 4);
  for (const i of ARCH_SAMPLES) {
    assert.ok(!track.pts[i].wall, `拱門 ${i} 在橋或洞穴上`);
    assert.ok(wrap(i - FV.crest) > 120);
    for (const j of track.jumps) assert.ok(wrap(i - j.seg) > 60, `拱門 ${i} 太靠近跳台`);
    assert.ok(wrap(i - 0) > 60, '拱門不蓋住起點');
  }
  assert.ok(ARCH_SAMPLES.every((i) => track.gates.every((g) => wrap(i - g) > 20)), '和原本大門的位置錯開');
});

test('繪圖呼叫：同種模型一個 InstancedMesh，整張地圖的網格數有上限（電腦 ≤ 45、手機 ≤ 40）', () => {
  withKits(() => {
    for (const [crowd, max] of [[1, 45], [0.5, 40]]) {
      const { group } = build(crowd);
      const meshes = [];
      group.traverse((o) => (o.isMesh || o.isPoints) && meshes.push(o));
      assert.ok(meshes.length > 20, `網格 ${meshes.length}`);
      assert.ok(meshes.length <= max, `crowd ${crowd}：${meshes.length} 個網格，上限 ${max}`);
      const names = meshes.filter((m) => m.name.startsWith('fv-')).map((m) => m.name);
      assert.equal(new Set(names).size, names.length, '有重複的網格名稱');
      for (const m of meshes) if (m.isInstancedMesh) assert.ok(m.count > 0);
      assert.ok(group.getObjectByName('fv-fireflies'), '螢火蟲是一次繪圖');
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

test('路面、護欄、洞穴：五區底色都在頂點色裡，護欄是木樁加藤蔓網格，洞穴有發亮的水晶與圓環，磨坊葉片會轉', () => {
  withKits(() => {
    const { group, tick } = build();
    const body = group.getObjectByName('fv-body');
    const col = body.geometry.attributes.color;
    const colors = new Set();
    for (let i = 0; i < col.count; i += 3) colors.add(new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString());
    for (const z of FAIRY_ZONES) assert.ok(colors.has(new THREE.Color(z.road).getHexString()), `${z.id} 路面底色`);
    assert.ok(group.getObjectByName('fv-posts').count > 100);
    assert.ok(group.getObjectByName('fv-crystals').count >= 6 && group.getObjectByName('fv-crystals').count <= 14, '水晶不要太密');
    assert.ok(group.getObjectByName('fv-cave-rings').count >= 4);
    const wall = barriers(track);
    assert.ok(wall[0][100] >= half + 4);
    // 葉片轉動：呼叫 tick 之後矩陣會變
    const blades = group.getObjectByName('fv-mill-blades');
    assert.ok(blades && blades.count >= 1);
    const before = blades.instanceMatrix.array.slice(0, 16);
    tick.forEach((f) => f(5));
    assert.notDeepEqual(Array.from(blades.instanceMatrix.array.slice(0, 16)), Array.from(before));
  });
});

test('坡頂招牌：字面（本地 +z）朝向來車，也就是朝著賽道行進的反方向', () => withKits(() => {
  const { group } = build();
  let sign = null;
  group.traverse((o) => { if (o.name === 'fv-sign') sign = o; });
  assert.ok(sign, '找不到招牌');
  const m = new THREE.Matrix4();
  sign.getMatrixAt(0, m);
  const face = new THREE.Vector3(0, 0, 1).transformDirection(m);
  const p = track.pts[FV.crest];
  const q = track.pts[(FV.crest + 1) % track.n];
  const run = new THREE.Vector3(q.x - p.x, 0, q.y - p.y).normalize();
  assert.ok(face.dot(run) < -0.95, `字面應迎著來車，點積 ${face.dot(run).toFixed(2)}`);
  assert.ok(FV.crest >= 850 && FV.crest <= 900, '招牌放在 850～900 的坡頂');
}));
