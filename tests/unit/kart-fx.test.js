// 車子特效：有觸發才出現、會自己消失、數量有上限
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createKartFx } from '../../public/games/kart/kart-fx.js';

const setup = (count = 1, quality = 'high') => {
  const players = Array.from({ length: count }, (_, i) => ({ id: i + 1, color: '#ff3355' }));
  const fx = createKartFx(THREE, { quality, deco: 'water', players });
  let time = 0;
  const run = (state, seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      time += 1 / 60;
      fx.update(players.map((p) => ({ id: p.id, angle: 0, moveAngle: 0, speed: 300, drift: -1, hop: 0, connected: true, ...state })), () => ({ x: time * 300, y: 0, z: 0 }), time);
    }
    return fx.count;
  };
  const part = (name) => fx.group.children.find((c) => c.name === name);
  const trailPower = () => Math.max(...part('fx-trails').geometry.attributes.color.array.filter((_, i) => i % 4 === 3));
  return { fx, run, part, trailPower };
};

test('平穩行駛沒有粒子；甩尾、加速、壓草地、飛起來、被打到都有，結束後會消失', () => {
  for (const state of [{ drift: 0 }, { drift: 2 }, { boost: true }, { offroad: true }, { hop: 30 }, { spinAngle: 2 }, { cloak: true }, { speed: 80 }]) {
    const { run } = setup();
    assert.equal(run({}, 0.3), 0);
    assert.ok(run(state, 0.5) > 3, JSON.stringify(state));
    assert.equal(run({}, 1.5), 0, `${JSON.stringify(state)} 沒有消失`);
  }
});

test('甩尾越久火花越多；落地會揚起塵土', () => {
  const amount = (drift) => setup().run({ drift }, 0.6);
  assert.ok(amount(2) > amount(0) * 1.3);
  const { run } = setup();
  run({ hop: 1 }, 0.2);
  run({ hop: 30 }, 0.2);
  const air = run({ hop: 30 }, 0.4);
  assert.ok(run({}, 1 / 60) > air, '落地那一刻變多');
});

test('光帶只在加速、甩尾蓄力、飛行時亮起', () => {
  const { run, trailPower } = setup();
  run({}, 0.5);
  assert.ok(trailPower() < 0.01);
  run({ boost: true }, 0.5);
  assert.ok(trailPower() > 0.4);
  run({}, 3);
  assert.ok(trailPower() < 0.01);
});

test('50 台車同時放特效，手機的粒子不超過上限，座標都是正常數字', () => {
  const { fx, run, part } = setup(50, 'low');
  run({ drift: 2, boost: true, cloak: true }, 2);
  assert.ok(fx.count > 40 && fx.count <= 320, `${fx.count}`);
  const particles = part('fx-particles').geometry;
  assert.equal(particles.instanceCount, fx.count);
  assert.ok(particles.attributes.aPos.array.every(Number.isFinite));
  assert.ok(part('fx-trails').geometry.attributes.position.array.every(Number.isFinite));
  assert.equal(part('fx-glow').count, 50);
  assert.equal(fx.group.children.length, 3, '三個繪圖呼叫');
});

test('暫停、時間倒退、不認得的車都不會出錯', () => {
  const { fx } = setup();
  const k = { id: 1, angle: 0, speed: 300, drift: 2, hop: 0 };
  fx.update([k], () => ({ x: 0, y: 0, z: 0 }), 5);
  fx.update([k], () => ({ x: 0, y: 0, z: 0 }), 5);
  fx.update([k, { ...k, id: 99 }], () => ({ x: 0, y: 0, z: 0 }), 2);
  fx.update([k], () => undefined, 3);
  assert.equal(fx.count, 0);
});
