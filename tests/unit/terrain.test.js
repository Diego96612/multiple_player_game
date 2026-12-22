// 地形與地標：2D 地圖和 3D 場景共用的計算
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, WORLD } from '../../public/games/kart/tracks.js';
import {
  WATER_LEVEL, cornerStrength, crossingFlags, fbm, groundColor, groundHeight, noise2, outside, rand,
  rideHeight, scatter, smooth, trackDistance, trackInfo, waterDepthLine,
} from '../../public/games/kart/terrain.js';

const [bay, forest, neon] = TRACKS;

test('亂數和雜訊固定、在 0~1 之間、可以無縫重複', () => {
  for (let i = 0; i < 500; i++) {
    const r = rand(i, 3);
    assert.ok(r >= 0 && r < 1);
    assert.equal(r, rand(i, 3));
  }
  assert.notEqual(rand(1, 3), rand(1, 4));
  for (let i = 0; i < 50; i++) {
    const v = fbm(i * 0.37, i * 0.21, 4, 2, 8);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v - fbm(i * 0.37 + 8, i * 0.21, 4, 2, 8)) < 1e-9);
  }
  assert.ok(Math.abs(noise2(1.3, 2.7, 1, 4) - noise2(5.3, -1.3, 1, 4)) < 1e-9);
  assert.equal(smooth(0, 1, -5), 0);
  assert.equal(smooth(1, 0, 0), 1);
});

test('整條賽道的路面和路肩都是平的，不會被地形蓋住', () => {
  for (const track of TRACKS) {
    for (const p of track.pts) {
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        const off = k * (track.width / 2 + 14);
        assert.equal(Math.abs(groundHeight(track, p.x + p.nx * off, p.y + p.ny * off)), 0);
      }
    }
  }
});

test('水：海灣有湖和外海，森林有池塘，霓虹沒有水', () => {
  assert.ok(groundHeight(bay, 600, 400) < WATER_LEVEL);
  assert.ok(groundHeight(bay, 800, 1400) < WATER_LEVEL);
  assert.ok(groundHeight(bay, 800, 400) > 0, '燈塔的小島在水面上');
  assert.ok(groundHeight(forest, 415, 470) < WATER_LEVEL);
  assert.equal(groundHeight(neon, 400, 450), 0);
  assert.ok(waterDepthLine(neon, 400, 450, 100) < 0);
  assert.equal(rideHeight(bay, 600, 400), WATER_LEVEL - 2);
});

test('場外有山，場內只有小起伏', () => {
  let peak = 0;
  for (let x = -3000; x < 4600; x += 200) peak = Math.max(peak, groundHeight(forest, x, -2600));
  assert.ok(peak > 250);
  for (let x = 0; x <= WORLD.w; x += 40) {
    for (let y = 0; y <= WORLD.h; y += 40) assert.ok(groundHeight(forest, x, y) < 16);
  }
  assert.equal(outside(800, 450), 0);
  assert.equal(outside(-30, -40), 50);
});

test('彎道偵測：直線接近 0，急彎接近 1，方向相反正負號也相反', () => {
  const c = cornerStrength(bay);
  assert.ok(Math.max(...c) > 0.9);
  assert.ok(Math.min(...c) < -0.5);
  assert.ok(c.filter((v) => Math.abs(v) < 0.05).length > 30);
});

test('只有八字賽道有交叉口', () => {
  assert.ok(!crossingFlags(bay).some(Boolean));
  assert.ok(!crossingFlags(forest).some(Boolean));
  const x = crossingFlags(neon);
  assert.ok(x.some(Boolean) && !x.every(Boolean));
  x.forEach((on, i) => {
    if (on) assert.ok(Math.hypot(neon.pts[i].x - 800, neon.pts[i].y - 450) < 220);
  });
});

test('地標不會壓到賽道', () => {
  for (const track of TRACKS) {
    const { landmarks } = trackInfo(track);
    assert.equal(landmarks[0].type, 'stand');
    assert.equal(trackInfo(track), trackInfo(track), '只算一次');
    for (const m of landmarks) assert.ok(trackDistance(track, m.x, m.y).d > track.width / 2 + 25, `${track.id} ${m.type}`);
  }
});

test('散布點避開賽道、地標和水', () => {
  const list = scatter(bay, { seed: 1, count: 300, clear: 40 });
  assert.ok(list.length > 20);
  for (const p of list) {
    assert.ok(p.d >= bay.width / 2 + 40);
    assert.ok(groundHeight(bay, p.x, p.y) > WATER_LEVEL);
  }
  for (const p of scatter(bay, { seed: 1, count: 300, clear: 40, inWater: true })) assert.ok(groundHeight(bay, p.x, p.y) < WATER_LEVEL);
  assert.equal(scatter(bay, { seed: 1, count: 50, clear: 0, test: () => false }).length, 0);
});

test('地面顏色都是正常數值，高山是白的、沙灘是黃的', () => {
  for (const track of TRACKS) {
    for (let x = -200; x < 1900; x += 90) {
      for (let y = -200; y < 1200; y += 90) {
        const near = trackDistance(track, x, y);
        for (const v of groundColor(track, x, y, groundHeight(track, x, y, near.d), near, 0.2)) assert.ok(v >= 0 && v <= 255);
      }
    }
  }
  const far = { d: 2000, index: 0 };
  assert.ok(Math.min(...groundColor(forest, 800, -2000, 900, far, 0.1)) > 200);
});
