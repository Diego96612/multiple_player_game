// 霓虹高架整圈卡通風（neon-town.js）：底色區域、擺放不擋路不穿橋、每區顏色、繪圖呼叫數、模型沒齊時維持原樣
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackInfo } from '../../public/games/kart/terrain.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { NEON_ZONES, NM_COLOR, TOWN_PARTS, neonTownReady, useKitSource, zoneOf } from '../../public/games/kart/night-market.js';
import { TOWN, archSamples, buildNeonTown, gridSegments, lampSamples, nearestTrackDistance, townSites } from '../../public/games/kart/neon-town.js';
import { padPixel } from '../../public/games/kart/road.js';

const track = TRACKS.find((t) => t.id === 'neon');
const { half } = trackInfo(track);

/** 測試用的模型來源（只在測試裡，正式比賽不會呼叫）：每個零件一塊方塊，paint 與 glow 各一個幾何 */
const box = (T) => ({
  geometries: () => ({
    paint: mergeParts(T, [{ geo: new T.BoxGeometry(100, 100, 100), at: [0, 50, 0], color: NM_COLOR.violet }]),
    glow: mergeParts(T, [{ geo: new T.BoxGeometry(40, 40, 4), at: [0, 50, 52], color: NM_COLOR.cyan }]),
  }),
});
const withKits = (fn) => {
  useKitSource((T) => box(T));
  try { return fn(); } finally { useKitSource(null); }
};
const build = (crowd = 1) => {
  const group = new THREE.Group();
  const built = buildNeonTown({ THREE, track, group, tick: [], q: { crowd, pbr: crowd === 1 }, townPiers: [] });
  return { group, built };
};

test('底色區域：頭尾相接蓋滿整圈，每區一個底色，夜市維持深紫', () => {
  let at = 0;
  for (const z of NEON_ZONES) {
    assert.equal(z.from, at);
    at = z.to;
  }
  assert.equal(at, track.n);
  assert.equal(new Set(NEON_ZONES.map((z) => z.road)).size, NEON_ZONES.length, '四區的底色各不相同');
  assert.equal(zoneOf(track, 1100).id, 'violet');
  assert.equal(zoneOf(track, 1100).road, NM_COLOR.violet);
  assert.equal(zoneOf(track, 0).id, 'blue');
  assert.equal(zoneOf(track, track.n + 600).id, 'magenta');
});

test('模型沒齊時 neonTownReady 為 false、buildNeonTown 不蓋東西（整圈維持原本的城市）', () => {
  useKitSource(() => null);
  try {
    assert.equal(neonTownReady(THREE, track, true), false);
  } finally {
    useKitSource(null);
  }
  // 夜市的零件有、新零件缺：只有夜市那一段是新的
  useKitSource((T, fine, name) => (TOWN_PARTS.includes(name) ? null : box(T)));
  try {
    assert.equal(neonTownReady(THREE, track, true), false);
  } finally {
    useKitSource(null);
  }
  withKits(() => assert.equal(neonTownReady(THREE, track, true), true));
});

test('建築：全圖約 12～18 棟，離任何路段（含橋）至少 half 加半徑，不出界，每區的主角是自己那一種', () => {
  const sites = townSites(track);
  assert.ok(sites.length >= 12 && sites.length <= 18, `${sites.length} 棟`);
  for (const s of sites) {
    assert.ok(nearestTrackDistance(track, s.x, s.y) >= half + s.r + 50 - 1, `${s.name} 離路 ${nearestTrackDistance(track, s.x, s.y).toFixed(0)}`);
    assert.ok(s.x > 0 && s.y > 0 && s.x < 6400 && s.y < 3600);
  }
  const heroes = sites.filter((s) => /steamer|gacha|nm-tv/.test(s.name));
  for (const z of NEON_ZONES.filter((x) => x.hero)) {
    const mine = heroes.filter((s) => s.zone === z.id);
    assert.ok(mine.length >= 2, `${z.id} 主角 ${mine.length}`);
    assert.ok(mine.every((s) => s.name === z.hero), `${z.id} 只放 ${z.hero}`);
  }
  assert.ok(sites.some((s) => /shop/.test(s.name)));
  assert.ok(!sites.some((s) => s.zone === 'violet'), '夜市那一區不放新建築');
});

test('路燈與拱門：拱門只在隧道裡、路燈不在隧道與夜市、也不在交叉的路段上', () => {
  const arches = archSamples(track);
  assert.ok(arches.length >= 8);
  for (const i of arches) assert.ok(track.pts[i].tunnel, `拱門 ${i}`);
  const lamps = lampSamples(track);
  assert.ok(lamps.length > 40);
  for (const { i, side } of lamps) {
    assert.ok(!track.pts[i].tunnel && (i < 946 || i > 1304), `路燈 ${i}`);
    // 坡頂招牌前（840 到坡頂）右側不放路燈
    if (i >= 840 && i <= 1032) assert.equal(side, -1, `路燈 ${i} 擋到招牌視線`);
  }
});

test('地面光線格：只畫在平地，離路夠遠', () => {
  const segs = gridSegments(track);
  assert.ok(segs.length > 100 && segs.length < 1200, `${segs.length} 段`);
  for (const [x0, y0, x1, y1] of segs) assert.ok(nearestTrackDistance(track, (x0 + x1) / 2, (y0 + y1) / 2) > half + 100);
});

test('整圈的網格顏色：每區只有底色（與同色相暗色）加黃、桃紅、青、白，繪圖呼叫數少', () => {
  withKits(() => {
    const { group, built } = build();
    const allowed = new Set([NM_COLOR.violet, NM_COLOR.deep, NM_COLOR.yellow, NM_COLOR.pink, NM_COLOR.cyan, NM_COLOR.white, ...NEON_ZONES.flatMap((z) => [z.road, z.deep])]
      .map((hex) => new THREE.Color(hex).getHexString()));
    for (const mesh of [built.body, built.glow]) {
      const c = mesh.geometry.attributes.color;
      const seen = new Set();
      const col = new THREE.Color();
      for (let i = 0; i < c.count; i++) seen.add(col.setRGB(c.getX(i), c.getY(i), c.getZ(i)).getHexString());
      for (const hex of seen) assert.ok(allowed.has(hex), `${mesh.name} 出現不在調色盤的顏色 ${hex}`);
    }
    // 三個新區的底色都有畫到
    const colors = new Set();
    const c = built.body.geometry.attributes.color;
    const col = new THREE.Color();
    for (let i = 0; i < c.count; i++) colors.add(col.setRGB(c.getX(i), c.getY(i), c.getZ(i)).getHexString());
    for (const z of NEON_ZONES.filter((x) => x.id !== 'violet')) assert.ok(colors.has(new THREE.Color(z.road).getHexString()), `${z.id} 路面底色`);
    // 繪圖呼叫：網格 2 個、拱門 1、路燈 1、天際線 3、建築最多 6 種
    assert.ok(group.children.length <= 16, `${group.children.length} 個網格`);
  });
});

test('擺放不擋路：拱門與路燈的位置都在路的外側或正好在路中央的拱上', () => {
  withKits(() => {
    const { group } = build();
    const lamps = group.getObjectByName('nm-lamps');
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (let i = 0; i < lamps.count; i++) {
      lamps.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      const near = Math.min(...track.pts.filter((_, j) => j % 1 === 0 && Math.abs(track.pts[j].z - p.y) < 40).map((q) => Math.hypot(q.x - p.x, q.y - p.z)));
      assert.ok(near >= half, `路燈 ${i} 離中心線 ${near.toFixed(0)}`);
    }
    assert.equal(group.getObjectByName('nm-arches').count, archSamples(track).length);
  });
});

test('手機（low）也走新場景：同樣能蓋出來，不加貼圖', () => {
  withKits(() => {
    const { built } = build(0.5);
    assert.ok(built.body.geometry.attributes.position.count > 1000);
    assert.equal(built.body.material.map ?? null, null);
  });
});

test('加速板箭頭：平滑圓角的 V 形，有箭頭、邊線與底色三種像素', () => {
  const kinds = new Set();
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) kinds.add(padPixel(x, y));
  assert.deepEqual([...kinds].sort(), ['arrow', 'base', 'edge']);
  // 箭頭的尖端（apex 22、中線 64）是圓頭：尖端前面 11 以內有箭頭、12 以外沒有
  assert.equal(padPixel(22, 64), 'arrow');
  assert.equal(padPixel(22 - 11, 64), 'arrow');
  assert.equal(padPixel(22 - 14, 64), 'base');
  // 左右頭尾相接：x 與 x + 64 的結果一樣
  for (let x = 0; x < 64; x += 5) assert.equal(padPixel(x, 40), padPixel(x + 64, 40));
  assert.equal(TOWN.arrowEvery > 28, true);
});
