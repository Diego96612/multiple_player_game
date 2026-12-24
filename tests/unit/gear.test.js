// 選角色和配備的規則
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LAST_PAGE, applyGear } from '../../public/gear.js';
import { CHARACTERS, DEFAULT_LOADOUT, PARTS, SLOTS, cleanLoadout, effectText } from '../../public/games/kart/loadout.js';

const start = (extra = {}) => ({ at: 0, loadout: { ...DEFAULT_LOADOUT }, ready: false, reuse: false, ...extra });

test('左右切換會循環，只改正在選的那一種', () => {
  const first = CHARACTERS[0].id;
  const last = CHARACTERS.at(-1).id;
  const back = applyGear(start(), { act: 'prev' });
  assert.equal(back.loadout.char, last);
  assert.equal(applyGear(back, { act: 'next' }).loadout.char, first);
  const body = applyGear(start({ at: 1 }), { act: 'next' });
  assert.deepEqual(body.loadout, { ...DEFAULT_LOADOUT, body: PARTS.body[1].id });
});

test('一定要走過角色、車身、引擎、輪胎、滑翔翼，最後才準備好', () => {
  let now = start();
  for (let i = 0; i < SLOTS.length; i++) {
    assert.equal(now.ready, false);
    assert.equal(now.at, i);
    now = applyGear(now, { act: 'ok', at: i });
  }
  assert.equal(now.ready, true);
  assert.equal(now.at, LAST_PAGE);
});

test('連點確定不會跳過一項', () => {
  const one = applyGear(start(), { act: 'ok', at: 0 });
  assert.equal(applyGear(one, { act: 'ok', at: 0 }), one);
});

test('上一項、隨機、直接點選', () => {
  assert.equal(applyGear(start({ at: 2 }), { act: 'back' }).at, 1);
  const top = start();
  assert.equal(applyGear(top, { act: 'back' }), top);
  const lucky = applyGear(start(), { act: 'random' }, () => 0.99);
  assert.deepEqual(lucky.loadout, cleanLoadout(lucky.loadout));
  assert.equal(lucky.loadout.char, CHARACTERS.at(-1).id);
  assert.equal(applyGear(start(), { act: 'set', id: 'owl' }).loadout.char, 'owl');
  assert.equal(applyGear(top, { act: 'set', id: 'ox' }), top, '車身不能塞進角色');
});

test('沿用上次：有上次的搭配才能用，改過就不再出現', () => {
  const none = start();
  assert.equal(applyGear(none, { act: 'reuse' }), none);
  assert.equal(applyGear(start({ reuse: true }), { act: 'reuse' }).ready, true);
  for (const act of ['next', 'prev', 'random']) assert.equal(applyGear(start({ reuse: true }), { act }).reuse, false);
});

test('準備好之後要先按再改一下；亂傳的值沒有作用', () => {
  const done = start({ at: LAST_PAGE, ready: true });
  for (const act of ['next', 'ok', 'back', 'random']) assert.equal(applyGear(done, { act }), done);
  const again = applyGear(done, { act: 'edit' });
  assert.deepEqual([again.ready, again.at], [false, 0]);
  const now = start();
  for (const act of [undefined, null, 'constructor', 7, {}]) assert.equal(applyGear(now, { act }), now);
  assert.equal(applyGear(now, { act: 'next', at: 'x' }), now);
});

test('加減寫成文字', () => {
  assert.equal(effectText(PARTS.engine[0].stats), '各項持平');
  assert.equal(effectText(PARTS.body[0].stats), '操控+1 滑翔-1');
});
