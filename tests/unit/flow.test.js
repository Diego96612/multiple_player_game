// 開賽前的步驟
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, STEP_NAMES, allReady, leaderNext, moveStep } from '../../public/flow.js';

test('步驟依序前進和後退，頭尾不會超出去', () => {
  // 加入 → 速度 → 地圖 → 道具 → 角色與配備
  assert.deepEqual(STEPS, ['join', 'speed', 'track', 'items', 'gear']);
  assert.ok(STEPS.every((s) => STEP_NAMES[s]));
  assert.equal(STEP_NAMES.items, '道具');
  STEPS.forEach((s, i) => {
    assert.equal(moveStep(s, 1), STEPS[Math.min(i + 1, STEPS.length - 1)]);
    assert.equal(moveStep(s, -1), STEPS[Math.max(i - 1, 0)]);
  });
  assert.equal(moveStep('track', 1), 'items');
  assert.equal(moveStep('items', 1), 'gear');
  assert.equal(moveStep('gear', -1), 'items');
  assert.equal(STEPS.at(-1), 'gear', '最後一步還是角色與配備，大家準備好才開賽');
});

test('連點兩下不會跳過一步，亂傳的值沒有作用', () => {
  assert.equal(moveStep('speed', 1, 'join'), 'speed');
  assert.equal(moveStep('speed', 1, 'speed'), 'track');
  for (const bad of [0, 2, '1', null, undefined, NaN]) assert.equal(moveStep('speed', bad), 'speed');
  assert.equal(moveStep('nope', 1), 'nope');
});

test('在場的人都準備好才算好', () => {
  const players = [{ id: 1 }, { id: 2 }];
  assert.equal(allReady(players, new Set([1])), false);
  assert.equal(allReady(players, new Set([1, 2, 9])), true);
  assert.equal(allReady([], new Set()), false);
});

test('隊長的「下一步」：頒獎中是略過，名次表是再來一場；帶頒獎標記的略過晚到名次表時忽略', () => {
  assert.equal(leaderNext('podium', { t: 'next' }), 'skip');
  assert.equal(leaderNext('podium', { t: 'next', at: 'podium' }), 'skip');
  assert.equal(leaderNext('results', { t: 'next' }), 'again', '名次表的「再來一場」');
  assert.equal(leaderNext('results', { t: 'next', at: 'podium' }), null, '頒獎剛播完才按到的略過，不可以變成再來一場');
  assert.equal(leaderNext('race', { t: 'next' }), null);
  assert.equal(leaderNext('lobby', { t: 'next' }), null);
  assert.equal(leaderNext('results', { t: 'ctl' }), null);
  assert.equal(leaderNext('results', null), null);
});
