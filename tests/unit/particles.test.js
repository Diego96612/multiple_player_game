// 粒子模擬：風場、阻力、重力、浮力、地面彈跳與貼地、車子的氣流、補位刪除
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, windAt } from '../../public/games/kart/particles.js';

const base = { at: [0, 50, 0], vel: [0, 0, 0], color: [1, 1, 1], size: 1, life: 5 };

test('風場到處都是有限的數字，而且會隨時間改變（陣風）', () => {
  const out = [0, 0];
  const seen = new Set();
  for (let t = 0; t < 60; t += 3) {
    windAt(1500 + t * 10, 900, t, out);
    assert.ok(out.every(Number.isFinite));
    seen.add(out[0].toFixed(1));
  }
  assert.ok(seen.size > 10);
});

test('重力讓粒子掉落，掉到地面會彈起；沒有彈性的貼地散開', () => {
  const pool = createPool(4);
  pool.add({ ...base, grav: 300, bounce: 0.5, floor: 0 });
  pool.add({ ...base, vel: [60, 0, 0], grav: 300, floor: 0 });
  let bounced = false;
  for (let i = 0; i < 180; i++) {
    pool.step(1 / 60, i / 60, new Float32Array(0), 0);
    assert.ok(pool.y[0] >= 0 && pool.y[1] >= 0, '不會穿過地面');
    if (pool.vy[0] > 10) bounced = true;
  }
  assert.ok(bounced);
  assert.equal(pool.vy[1], 0);
  assert.ok(Math.abs(pool.vx[1]) < 10, '貼地後摩擦慢下來');
});

test('浮力讓煙往上飄，風帶著煙走，阻力讓速度趨近風速', () => {
  const pool = createPool(2);
  pool.add({ ...base, at: [0, 5, 0], buoy: 40, wind: 1, drag: 2 });
  const x0 = pool.x[0];
  for (let i = 0; i < 60; i++) pool.step(1 / 60, 0, new Float32Array(0), 0);
  assert.ok(pool.y[0] > 5 + 5, '往上飄');
  assert.ok(pool.x[0] !== x0, '被風帶走');
});

test('車子高速經過會帶動附近的煙，遠的不受影響', () => {
  const pool = createPool(2);
  pool.add({ ...base, at: [10, 20, 0], drag: 3, wind: 1 });
  pool.add({ ...base, at: [900, 20, 900], drag: 3, wind: 1 });
  const wakes = new Float32Array([0, 0, 300, 0]);
  const far = createPool(1);
  far.add({ ...base, at: [900, 20, 900], drag: 3, wind: 1 });
  for (let i = 0; i < 20; i++) {
    pool.step(1 / 60, 0, wakes, 1);
    far.step(1 / 60, 0, wakes, 0);
  }
  assert.ok(pool.vx[0] > 40, `${pool.vx[0]}`);
  assert.ok(Math.abs(pool.vx[1] - far.vx[0]) < 1e-6);
});

test('壽命到了就補位刪除，不會留下殘值，滿了就丟掉新的', () => {
  const pool = createPool(3);
  for (const life of [0.05, 1, 1]) assert.ok(pool.add({ ...base, life }));
  assert.equal(pool.add({ ...base }), false);
  pool.step(0.1, 0, new Float32Array(0), 0);
  assert.equal(pool.count, 2);
  assert.ok(pool.life[0] === 1 && pool.life[1] === 1);
});
