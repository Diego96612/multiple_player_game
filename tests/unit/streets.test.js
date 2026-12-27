// 城市街廓產生器：決定性、地塊不重疊、不壓到賽道與路面
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance } from '../../public/games/kart/terrain.js';
import { cityPlan, corners } from '../../public/games/kart/streets.js';

const track = TRACKS.find((t) => t.id === 'neon');
const half = track.width / 2;

test('同一條賽道每次切出一樣的城市', () => {
  const a = JSON.stringify(cityPlan(track));
  const b = JSON.stringify(cityPlan({ ...track }));
  assert.equal(a, b);
  const plan = cityPlan(track);
  assert.ok(plan.lots.length > 200 && plan.segments.length > 150 && plan.crossings.length > 80);
  assert.ok(new Set(plan.lots.map((l) => l.kind)).size >= 8, '至少 8 種地塊');
});

test('地塊彼此不重疊，也不壓到馬路', () => {
  const { lots, segments } = cityPlan(track);
  const overlap = (a, b) => a.u0 < b.u1 - 0.5 && b.u0 < a.u1 - 0.5 && a.v0 < b.v1 - 0.5 && b.v0 < a.v1 - 0.5;
  for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) assert.ok(!overlap(lots[i], lots[j]), `地塊 ${lots[i].id} 與 ${lots[j].id} 重疊`);
  for (const s of segments) {
    const box = s.axis === 'u' ? { u0: s.at - s.hw, u1: s.at + s.hw, v0: s.from, v1: s.to } : { u0: s.from, u1: s.to, v0: s.at - s.hw, v1: s.at + s.hw };
    for (const l of lots) assert.ok(!overlap(box, l), `地塊 ${l.id} 壓到路`);
  }
});

test('建築、車道都在賽道護欄外', () => {
  const { lots, segments } = cityPlan(track);
  for (const l of lots) {
    if (l.kind === 'plaza') continue;
    for (const [x, y] of corners(l.u0, l.u1, l.v0, l.v1)) assert.ok(trackDistance(track, x, y).d > half + 26, `地塊 ${l.id} 太靠近賽道`);
  }
  for (const s of segments) {
    if (s.type !== 'road') continue;
    for (const t of [0, 0.5, 1]) {
      const along = s.from + (s.to - s.from) * t;
      const [u, v] = s.axis === 'u' ? [s.at, along] : [along, s.at];
      const [x, y] = corners(u, u, v, v)[0];
      const near = trackDistance(track, x, y);
      if (!track.pts[near.index].bridge) assert.ok(near.d > half + 26, `路段 ${s.id} 壓到賽道`);
    }
  }
});
