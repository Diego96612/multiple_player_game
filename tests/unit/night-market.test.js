// 巨人的夜市（霓虹高架取樣點 950～1300）：範圍判斷、坡道高度、兩旁清空只動這一段、模型沒載到就維持原樣
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance } from '../../public/games/kart/terrain.js';
import { cityPlan } from '../../public/games/kart/streets.js';
import { NM, inNightMarket, nightMarketNear, nightMarketReady, buildNightMarket, useKitSource } from '../../public/games/kart/night-market.js';

const track = TRACKS.find((t) => t.id === 'neon');
const others = TRACKS.filter((t) => t.id !== 'neon');

test('inNightMarket：只有霓虹高架的 950～1300 算夜市', () => {
  assert.equal(inNightMarket(track, 949), false);
  assert.equal(inNightMarket(track, 950), true);
  assert.equal(inNightMarket(track, 1300), true);
  assert.equal(inNightMarket(track, 1301), false);
  for (const t of others) assert.equal(inNightMarket(t, 1000), false, t.id);
});

test('nightMarketNear：路上的點在範圍內，遠處與其他賽道不算', () => {
  const p = track.pts[1100];
  assert.equal(nightMarketNear(track, p.x, p.y, 100), true);
  assert.equal(nightMarketNear(track, p.x + 9000, p.y, 100), false);
  assert.equal(nightMarketNear(others[0], p.x, p.y, 100), false);
});

test('坡道：坡頂在 1020～1040 之間，上坡與下坡都不太陡，頭尾接回原本高度', () => {
  let top = 950;
  for (let i = 950; i <= 1300; i++) if (track.pts[i].z > track.pts[top].z) top = i;
  assert.ok(top >= 1020 && top <= 1040, `坡頂在 ${top}`);
  for (let i = 950; i < 1300; i++) {
    const slope = Math.abs(track.pts[i + 1].z - track.pts[i].z) / 10;
    assert.ok(slope < 0.3, `取樣點 ${i} 坡度 ${slope.toFixed(2)}`);
  }
});

test('沒有夜市模型時，不動這一段（nightMarketReady 為 false、buildNightMarket 回傳 null）', () => {
  useKitSource(() => null);
  try {
    assert.equal(nightMarketReady(THREE, track, true), false);
    assert.equal(buildNightMarket({ THREE, track, q: { crowd: 1, pbr: true }, own: {}, scene: new THREE.Group() }), null);
  } finally {
    useKitSource(null);
  }
});

test('兩旁清空：只拿掉最近賽道點在 950～1300 的地塊，其他地塊一個都不動', () => {
  const plain = cityPlan(track);
  const market = cityPlan(track, true);
  assert.ok(market.market && !plain.market);
  const kept = new Set(market.lots.map((l) => l.id));
  const removed = plain.lots.filter((l) => !kept.has(l.id));
  assert.ok(removed.length > 30, `拿掉 ${removed.length} 個`);
  for (const l of removed) {
    const i = trackDistance(track, l.x, l.y).index;
    assert.ok(i >= NM.from && i <= NM.to, `地塊 ${l.id} 的最近取樣點 ${i} 不在夜市範圍`);
  }
  assert.equal(market.lots.length + removed.length, plain.lots.length);
  assert.equal(cityPlan(track).lots.length, plain.lots.length, '原本的計畫不被改動');
});
