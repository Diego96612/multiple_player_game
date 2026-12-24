// 開賽前的步驟
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, STEP_NAMES, allReady, moveStep } from '../../public/flow.js';

test('步驟依序前進和後退，頭尾不會超出去', () => {
  assert.deepEqual(STEPS, ['join', 'speed', 'track', 'gear']);
  assert.ok(STEPS.every((s) => STEP_NAMES[s]));
  assert.equal(moveStep('join', 1), 'speed');
  assert.equal(moveStep('track', 1), 'gear');
  assert.equal(moveStep('gear', 1), 'gear');
  assert.equal(moveStep('join', -1), 'join');
  assert.equal(moveStep('gear', -1), 'track');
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
