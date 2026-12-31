// 天燈山城整圈卡通風「元宵燈會」（lantern-festival.js）：五個底色區域、擺放不擋路不重疊不懸空、招牌朝向、燈籠串淨高、繪圖呼叫上限、坡度、模型沒齊時維持原樣
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { groundHeight, trackInfo } from '../../public/games/kart/terrain.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { useKitSource } from '../../public/games/kart/night-market.js';
import { nearestTrackDistance } from '../../public/games/kart/neon-town.js';
import { ARCH_SAMPLES, FESTIVAL_PARTS, FESTIVAL_ZONES, LF, RADIUS, SPAN, SKY, TUNNEL_STRING, buildLanternFestival, festivalReady, festivalSites, festivalZoneOf, skyPlan, tunnelStrings } from '../../public/games/kart/lantern-festival.js';
import { useLanternFestival } from '../../public/games/kart/looks.js';

const track = TRACKS.find((t) => t.id === 'lantern');
const { half } = trackInfo(track);
const box = (T) => ({
  geometries: () => ({
    paint: mergeParts(T, [{ geo: new T.BoxGeometry(100, 100, 100), at: [0, 50, 0], color: 0xe23b3b }]),
    glow: mergeParts(T, [{ geo: new T.BoxGeometry(40, 40, 4), at: [0, 50, 52], color: 0xffc533 }]),
  }),
});
const withKits = (fn) => {
  useKitSource((T) => box(T));
  useLanternFestival(true);
  try { return fn(); } finally { useKitSource(null); useLanternFestival(false); }
};
const wrap = (d) => Math.min(Math.abs(d), track.n - Math.abs(d));

test('五個底色區域：頭尾相接、底色各不相同、鮮明，分區位置照工作單', () => {
  let at = 0;
  for (const z of FESTIVAL_ZONES) { assert.equal(z.from, at); at = z.to; }
  assert.equal(at, track.n);
  assert.deepEqual(FESTIVAL_ZONES.map((z) => z.from), [0, 360, 640, 860, 1200]);
  assert.equal(new Set(FESTIVAL_ZONES.map((z) => z.road)).size, 5);
  assert.equal(festivalZoneOf(track, 900).id, 'slope');
  assert.equal(festivalZoneOf(track, track.n + 5).id, 'street');
  for (const z of FESTIVAL_ZONES) {
    const ch = [16, 8, 0].map((sh) => (z.road >> sh) & 255);
    assert.ok(Math.max(...ch) - Math.min(...ch) > 90, `${z.id} 底色太灰`);
  }
});

test('模型沒齊時 festivalReady 為 false、buildLanternFestival 不蓋東西', () => {
  useKitSource(() => null);
  try {
    assert.equal(festivalReady(THREE, track, true), false);
    assert.equal(buildLanternFestival({ THREE, track, group: new THREE.Group(), tick: [], q: { crowd: 1, pbr: true } }), null);
  } finally { useKitSource(null); }
  useKitSource((T, fine, name) => (name === 'lf-hill' ? null : box(T)));
  try { assert.equal(festivalReady(THREE, track, true), false); } finally { useKitSource(null); }
  withKits(() => assert.equal(festivalReady(THREE, track, true), true));
  assert.equal(FESTIVAL_PARTS.length, 22);
});

test('擺放：不擋路、不重疊、落地物件底部在地面以下，動物花燈各最多 2 座，大下坡近處有大物件', () => withKits(() => {
  const sites = festivalSites(track);
  assert.ok(sites.length > 100);
  const land = sites.filter((s) => s.kind === 'land');
  for (const s of land) {
    assert.ok(nearestTrackDistance(track, s.x, s.y) >= half + Math.min(s.r, RADIUS[s.name] * s.scale) - 1, `${s.name} 擋路`);
    const low = Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => groundHeight(track, s.x + dx * s.r * 0.5, s.y + dy * s.r * 0.5)));
    assert.ok(s.h <= low + 0.01, `${s.name} 底部懸空 ${(s.h - low).toFixed(1)}`);
  }
  for (let a = 0; a < land.length; a++) for (let b = a + 1; b < land.length; b++) {
    const [p, q] = [land[a], land[b]];
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= (p.r + q.r) * 0.5, `${p.name} 與 ${q.name} 重疊`);
  }
  for (const name of ['lf-beast-rabbit', 'lf-beast-fish', 'lf-beast-dragon']) assert.ok(sites.filter((s) => s.name === name).length <= 2, `${name} 太多`);
  const near = sites.filter((s) => s.zone === 'slope' && s.kind === 'land' && Math.hypot(s.x - track.pts[s.i].x, s.y - track.pts[s.i].y) - half <= 250);
  for (const side of [-1, 1]) assert.ok(near.filter((s) => s.side === side).length >= 2, `${side} 側近處太空`);
  assert.ok(near.some((s) => s.name === 'lf-beast-dragon'), '大下坡近處要有龍');
}));

test('坡頂招牌（850～865）朝向穩定；坡度不超過上限，橋、隧道與跳台沒動；拱門 3～4 座彼此離得遠', () => {
  const { pts, n, spacing } = track;
  pts.forEach((p, i) => assert.ok(Math.abs(pts[(i + 1) % n].z - p.z) / spacing < 0.26, `第 ${i} 點太陡`));
  assert.ok(LF.crest >= 850 && LF.crest <= 865);
  const turn = Math.abs(Math.atan2(Math.sin(pts[LF.crest + 30].angle - pts[LF.crest - 30].angle), Math.cos(pts[LF.crest + 30].angle - pts[LF.crest - 30].angle)));
  assert.ok(turn < 0.5, `招牌附近彎了 ${turn.toFixed(2)}`);
  assert.ok(pts[LF.crest - 20].z - pts[LF.crest + 150].z > 60, '坡頂後要往下衝得有感');
  assert.deepEqual(track.tunnels.map((t) => [t.from, t.to]), [[698, 769]]);
  assert.ok(Math.abs(pts[735].z - 142) < 3);
  assert.ok(ARCH_SAMPLES.length >= 3 && ARCH_SAMPLES.length <= 4);
  ARCH_SAMPLES.forEach((i, k) => {
    assert.ok(!pts[i].wall, `拱門 ${i} 在橋或隧道上`);
    assert.ok(wrap(i - LF.crest) > 100);
    for (const j of track.jumps) assert.ok(wrap(i - j.seg) > 50, `拱門 ${i} 太靠近跳台`);
    for (const o of ARCH_SAMPLES.slice(k + 1)) assert.ok(wrap(i - o) > 250, '兩座拱門太近');
  });
});

test('跨路燈籠串：燈柱內側離路中心至少 268、串的最低點離路面至少 190；隧道裡的串貼兩側牆邊', () => withKits(() => {
  assert.ok(SPAN.reach - 8 >= 268);
  assert.ok(SPAN.hang - 24 - 50 >= 190, '燈籠串太低');
  for (const i of SPAN.samples) assert.ok(!track.pts[i].wall && wrap(i - LF.crest) > 100);
  for (const s of tunnelStrings(track)) assert.ok(Math.abs(TUNNEL_STRING.rows[s.row][0]) >= 200);
}));

test('滿天天燈：路的正上方永遠不低於 200；繪圖呼叫與三角形在上限內', () => withKits(() => {
  for (const s of skyPlan(track, SKY.high)) {
    const near = track.pts.reduce((b, p) => (Math.hypot(p.x - s.x, p.y - s.y) < b.d ? { d: Math.hypot(p.x - s.x, p.y - s.y), z: p.z } : b), { d: 1e9, z: 0 });
    if (near.d < half + 120) assert.ok(s.base - near.z >= SKY.clearance, '天燈壓在路上');
  }
  const group = new THREE.Group();
  const built = buildLanternFestival({ THREE, track, group, tick: [], q: { crowd: 1, pbr: true } });
  assert.ok(built);
  let calls = 0;
  group.traverse((o) => { if (o.isMesh) calls++; });
  assert.ok(calls <= 90, `網格 ${calls}`);
}));
