// 車子特效：有觸發才出現、會自己消失、數量有上限
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createKartFx, LIMITS } from '../../public/games/kart/kart-fx.js';

const setup = (count = 1, quality = 'high') => {
  const players = Array.from({ length: count }, (_, i) => ({ id: i + 1, color: '#ff3355' }));
  const fx = createKartFx(THREE, { quality, deco: 'water', players });
  let time = 0;
  const run = (state, seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      time += 1 / 60;
      fx.update(players.map((p) => ({ id: p.id, angle: 0, moveAngle: 0, speed: 200, drift: -1, hop: 0, connected: true, ...state })), () => ({ x: time * 300, y: 0, z: 0 }), time);
    }
    return fx.count;
  };
  const part = (name) => fx.group.children.find((c) => c.name === name);
  const trailPower = () => Math.max(...part('fx-trails').geometry.attributes.color.array.filter((_, i) => i % 4 === 3));
  return { fx, run, part, trailPower };
};

test('平穩行駛沒有粒子；甩尾、加速、壓草地、飛起來、被打到都有，結束後會消失', () => {
  for (const state of [{ drift: 0 }, { drift: 2 }, { boost: true }, { offroad: true }, { hop: 30 }, { spinAngle: 2 }, { cloak: true }, { speed: 80 }, { speed: 300 }, { boost: true, boostKind: 'mini' }, { draft: 1, speed: 260 }]) {
    const { run } = setup();
    assert.equal(run({}, 0.3), 0);
    assert.ok(run(state, 0.5) > 3, JSON.stringify(state));
    assert.equal(run({}, 2.6), 0, `${JSON.stringify(state)} 沒有消失`);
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
  assert.ok(fx.count > 40 && fx.count <= LIMITS.low, `${fx.count}`);
  const [smoke, sparks] = [part('fx-smoke').geometry, part('fx-particles').geometry];
  assert.equal(smoke.instanceCount + sparks.instanceCount, fx.count);
  for (const g of [smoke, sparks]) assert.ok(g.attributes.aPos.array.every(Number.isFinite));
  assert.ok(part('fx-trails').geometry.attributes.position.array.every(Number.isFinite));
  assert.equal(part('fx-glow').count, 50);
  assert.equal(fx.group.children.length, 4, '四個繪圖呼叫');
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

test('煙會演變：越老越大、越淡；中心不會陷進地面', () => {
  const { run, part } = setup();
  run({ drift: 2 }, 1.5);
  const geo = part('fx-smoke').geometry;
  const { aInfo, aPos, aColor } = geo.attributes;
  const stats = Array.from({ length: geo.instanceCount }, (_, i) => ({ size: aInfo.array[i * 4], f: aInfo.array[i * 4 + 1], a: aColor.array[i * 4 + 3], y: aPos.array[i * 3 + 1] }));
  const at = (lo, hi) => stats.filter((p) => p.f >= lo && p.f < hi);
  const [young, mid, old] = [at(0.1, 0.3), at(0.3, 0.6), at(0.7, 1)];
  assert.ok(young.length && mid.length && old.length, '各個年齡都有');
  const mean = (list, key) => list.reduce((sum, p) => sum + p[key], 0) / list.length;
  assert.ok(mean(old, 'size') > mean(young, 'size') * 1.5, '煙會膨脹');
  assert.ok(mean(old, 'a') < mean(young, 'a') * 0.5, '老的比較淡');
  assert.ok(stats.every((p) => p.y > 0), '不會陷進地面');
});

test('噴射強弱：300cc 的粒子比迷你加速多', () => {
  const amount = (boostKind) => setup().run({ boost: true, boostKind }, 0.5);
  assert.ok(amount('big') > amount('mini') * 1.2);
});

test('速度快才有空氣流線，尾流會多出渦流線', () => {
  const calm = setup().run({ speed: 200 }, 0.5);
  const fast = setup().run({ speed: 300 }, 0.5);
  const draft = setup().run({ speed: 300, draft: 1 }, 0.5);
  assert.equal(calm, 0);
  assert.ok(fast > 3);
  assert.ok(draft > fast);
});

test('排序：畫過之後，煙面片依鏡頭由遠到近', () => {
  const { run, part } = setup();
  run({ drift: 2 }, 0.5);
  const smoke = part('fx-smoke');
  const camera = new THREE.PerspectiveCamera(60, 1, 1, 5000);
  camera.position.set(0, 60, 400);
  camera.lookAt(300, 0, 0);
  camera.updateMatrixWorld();
  smoke.onBeforeRender(null, null, camera);
  run({ drift: 2 }, 1 / 60);
  const p = smoke.geometry.attributes.aPos.array;
  const depth = (i) => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).applyMatrix4(camera.matrixWorldInverse).z;
  for (let i = 1; i < smoke.geometry.instanceCount; i++) assert.ok(depth(i) >= depth(i - 1) - 1e-3);
});
