import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, step, CONFIG } from '../../public/games/kart/engine.js';
import { actCode, encodeSnapshot, decodeSnapshot, viewFromRace, chooseViewMode, splitLayout } from '../../public/games/kart/net.js';
import { smoothKarts } from '../../public/games/kart/phone-view.js';

const P = (n, bot = false) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#fff', bot }));

function racing(n = 3) {
  const race = createRace({ track: TRACKS[0], players: P(n), seed: 4 });
  for (let i = 0; i < CONFIG.countdown * 60 + 30; i++) step(race);
  return race;
}

test('快照編碼再解碼，位置、角度、狀態都還原得回來', () => {
  const race = racing();
  const [a, b, c] = race.karts;
  a.boostTime = 1;
  a.drifting = 1;
  a.driftTime = CONFIG.driftLevel2 + 0.1;
  b.shieldTime = 2;
  b.spinTime = 0.5;
  b.spinAngle = 3.3;
  c.finished = true;
  c.connected = false;
  race.boxes[1].active = false;
  a.z = 33.33;
  a.hop = 12.5;
  Object.assign(a, { waveTime: 0.2, magnetTime: 3.456 });
  race.coins[3].active = false;
  race.coins[5].active = false;
  race.coins[5].fly = { id: 1, x: 12.34, y: 56.78, z: 9.1 };
  race.traps.push({ kind: 'banana', x: 100.123, y: 200.456, owner: 1, age: 0 }, { kind: 'banana', x: 5, y: 6, z: 7, owner: 1, age: 0 });
  race.orbs.push({ kind: 'turtle', x: 300, y: 400, angle: 0, owner: 1, age: 0 }, { kind: 'turtle', x: 1, y: 2, z: 3 });
  b.spinTime = 0.5;

  const msg = encodeSnapshot(race);
  assert.equal(msg.kind, 'snap');
  // 網路上傳的是 JSON
  const view = decodeSnapshot(JSON.parse(JSON.stringify(msg)), race.track);
  assert.equal(view.karts.length, 3);
  const va = view.karts[0];
  assert.ok(Math.abs(va.x - a.x) <= 0.05 && Math.abs(va.y - a.y) <= 0.05);
  assert.ok(Math.abs(va.angle - a.angle) < 0.001);
  assert.equal(va.z, 33.3);
  assert.equal(va.hop, 12.5);
  assert.equal(va.boost, true);
  assert.equal(va.drift, 2);
  assert.equal(view.karts[1].shield, true);
  assert.ok(Math.abs(view.karts[1].spinAngle - 3.3) < 0.001);
  assert.equal(view.karts[2].finished, true);
  assert.equal(view.karts[2].connected, false);
  assert.equal(view.karts[0].connected, true);
  assert.equal(view.boxes.length, race.boxes.length);
  assert.equal(view.boxes[1].active, false);
  assert.equal(view.boxes[0].active, true);
  // 剛丟出的香蕉皮、龜殼多帶丟出幾秒與丟的人（手機畫出手的動畫）
  assert.deepEqual(view.traps, [{ x: 100.1, y: 200.5, z: 0, kind: 'banana', age: 0, owner: 1 }, { x: 5, y: 6, z: 7, kind: 'banana', age: 0, owner: 1 }]);
  assert.deepEqual(view.orbs, [{ x: 300, y: 400, z: 0, kind: 'turtle', age: 0, owner: 1 }, { x: 1, y: 2, z: 3, kind: 'turtle' }]);
  // 磁力繩：飛行中的晶片位置，還有剩餘時間
  assert.deepEqual(view.flyCoins, [{ x: 12.3, y: 56.8, z: 9, to: 1 }]);
  assert.equal(view.coins[5].active, false);
  assert.equal(view.karts[0].magnet, true);
  assert.equal(view.karts[0].magnetTime, 3.5);
  assert.equal(view.karts[1].magnet, false);
  assert.equal(view.karts[1].stun, true);
  // 手機解出來的特效要跟主畫面自己畫的一樣
  const own = viewFromRace(race);
  for (const key of ['wave', 'stun', 'magnet', 'shield', 'boost', 'finished']) {
    assert.deepEqual(view.karts.map((k) => k[key]), own.karts.map((k) => k[key]), key);
  }
  assert.deepEqual(view.coins.map((v) => v.active), race.coins.map((v) => v.active));
  assert.equal(own.flyCoins.length, 1);
  assert.deepEqual(view.flyCoins.map((c) => c.to), own.flyCoins.map((c) => c.to));
  assert.ok(Math.abs(view.karts[0].magnetTime - own.karts[0].magnetTime) < 0.05);
  assert.equal(view.phase, 'race');
});

test('沒甩尾的車 drift 為 -1，剛開始甩尾為 0、藍火為 1', () => {
  const race = racing(1);
  const k = race.karts[0];
  assert.equal(decodeSnapshot(encodeSnapshot(race), race.track).karts[0].drift, -1);
  k.drifting = -1;
  k.driftTime = 0.1;
  assert.equal(decodeSnapshot(encodeSnapshot(race), race.track).karts[0].drift, 0);
  k.driftTime = CONFIG.driftLevel1 + 0.01;
  assert.equal(decodeSnapshot(encodeSnapshot(race), race.track).karts[0].drift, 1);
  assert.equal(viewFromRace(race).karts[0].drift, 1);
});

test('快照帶著短暫的道具動作旗標，舊格式與其他旗標不受影響', () => {
  const race = racing(2);
  const dec = (opt) => decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(race, opt))), race.track).karts;
  assert.deepEqual(dec().map((k) => k.act), [null, null]);
  const acts = new Map([[race.karts[0].id, actCode('turtle')], [race.karts[1].id, actCode('got')]]);
  const ks = dec({ acts });
  assert.deepEqual(ks.map((k) => k.act), ['turtle', 'got']);
  assert.equal(dec({ acts: new Map([[race.karts[0].id, actCode('banana')]]) })[0].act, 'banana');
  assert.equal(actCode('不存在'), 0);
  // 旗標不吃掉火箭位，舊快照（旗標沒有第 14、15 位）解出來沒有動作
  race.karts[0].boostTime = 1;
  assert.equal(dec({ rockets: new Set([race.karts[0].id]), acts })[0].rocket, true);
  const old = JSON.parse(JSON.stringify(encodeSnapshot(race)));
  old.k[0][6] &= 0x3fff;
  assert.equal(decodeSnapshot(old, race.track).karts[0].act, null);
  assert.equal(viewFromRace(race, { acts }).karts[1].act, 'got');
});

test('空的快照也能解碼', () => {
  const v = decodeSnapshot({ kind: 'snap' }, TRACKS[1]);
  assert.deepEqual(v.karts, []);
  assert.ok(v.boxes.every((b) => b.active));
});

test('50 台車的快照大小合理（每秒送 30 次也沒問題）', () => {
  const race = createRace({ track: TRACKS[0], players: P(50), seed: 1 });
  const size = JSON.stringify(encodeSnapshot(race)).length;
  assert.ok(size < 4000, `size=${size}`);
});

test('viewFromRace 與快照格式一致', () => {
  const race = racing(2);
  race.karts[1].spinTime = 0.3;
  race.karts[1].spinAngle = 1;
  const v = viewFromRace(race);
  assert.deepEqual(Object.keys(v.karts[0]).sort(), Object.keys(decodeSnapshot(encodeSnapshot(race), race.track).karts[0]).sort());
  assert.equal(v.karts[1].spinAngle, 1);
  assert.equal(v.karts[0].spinAngle, 0);
});

test('畫面模式：4 人以內分割、超過改手機、沒真人看全場、可手動指定', () => {
  assert.equal(chooseViewMode(0), 'overview');
  assert.equal(chooseViewMode(0, 'split'), 'overview');
  assert.equal(chooseViewMode(1), 'split');
  assert.equal(chooseViewMode(4), 'split');
  assert.equal(chooseViewMode(5), 'phone');
  assert.equal(chooseViewMode(30), 'phone');
  assert.equal(chooseViewMode(2, 'phone'), 'phone');
  assert.equal(chooseViewMode(9, 'split'), 'split');
  assert.equal(chooseViewMode(3, 'weird'), 'split');
});

test('分割畫面版面', () => {
  const one = splitLayout(1, 1600, 900);
  assert.deepEqual(one.cells, [{ x: 0, y: 0, w: 1600, h: 900 }]);
  assert.equal(one.spare, null);

  const two = splitLayout(2, 1600, 900);
  assert.deepEqual(two.cells, [{ x: 0, y: 0, w: 1600, h: 450 }, { x: 0, y: 450, w: 1600, h: 450 }]);

  const three = splitLayout(3, 1600, 900);
  assert.equal(three.cells.length, 3);
  assert.deepEqual(three.spare, { x: 800, y: 450, w: 800, h: 450 });

  const four = splitLayout(4, 1600, 900);
  assert.equal(four.spare, null);
  assert.deepEqual(four.cells[3], { x: 800, y: 450, w: 800, h: 450 });

  const seven = splitLayout(7, 1200, 900);
  assert.equal(seven.cells.length, 7);
  assert.deepEqual(seven.spare, { x: 400, y: 600, w: 800, h: 300 });
  // 格子不重疊、不超出畫面
  for (const c of seven.cells) {
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1200 + 1e-9 && c.y + c.h <= 900 + 1e-9);
  }

  assert.equal(splitLayout(0, 100, 100).cells.length, 1);
});

test('手機端平滑：第一次直接貼上、之後慢慢靠近、距離太遠會瞬移', () => {
  const shown = new Map();
  const k = { id: 1, x: 100, y: 100, z: 0, hop: 0, angle: 0, moveAngle: 0, speed: 100 };
  // 收到快照 0.1 秒後，預測往前 10
  let out = smoothKarts([k], shown, 0.1, 0.5);
  assert.equal(out[0].x, 110);
  out = smoothKarts([{ ...k, x: 120 }], shown, 0, 0.5);
  assert.equal(out[0].x, 115);
  out = smoothKarts([{ ...k, x: 500, angle: 1 }], shown, 0, 0.5);
  assert.equal(out[0].x, 500);
  assert.equal(out[0].angle, 1);
  out = smoothKarts([{ ...k, x: 500, angle: 2 }], shown, 0, 0.5);
  assert.ok(Math.abs(out[0].angle - 1.5) < 1e-9);
});

test('噴射剩很久是強、快結束是弱，電視和手機看到的一樣', () => {
  const race = createRace({ track: TRACKS[0], players: [{ id: 1, name: 'A', color: '#f00' }], laps: 1 });
  for (const [left, kind] of [[race.cfg.boostBig, 'big'], [race.cfg.boostSmall * 0.5, 'mini']]) {
    race.karts[0].boostTime = left;
    assert.equal(viewFromRace(race).karts[0].boostKind, kind);
    assert.equal(decodeSnapshot(encodeSnapshot(race), TRACKS[0]).karts[0].boostKind, kind);
  }
});

test('火箭旗標：主畫面記下用火箭的車，快照帶給手機；舊格式沒有這一位就是 false；加速結束就不算', () => {
  const race = createRace({ track: TRACKS[0], players: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }], seed: 1 });
  const [a, b] = race.karts;
  a.boostTime = 1.5;
  b.boostTime = 1.5; // 加速帶
  const rockets = new Set([1]);
  const view = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(race, { rockets }))), race.track);
  assert.equal(view.karts[0].rocket, true);
  assert.equal(view.karts[1].rocket, false, '加速帶不是火箭');
  assert.equal(view.karts[1].boost, true);
  assert.equal(viewFromRace(race, { rockets }).karts[0].rocket, true);
  assert.equal(decodeSnapshot(encodeSnapshot(race), race.track).karts[0].rocket, false, '沒給就沒有火箭（舊的呼叫方式照常）');
  a.boostTime = 0;
  assert.equal(decodeSnapshot(encodeSnapshot(race, { rockets }), race.track).karts[0].rocket, false);
});

test('被震波鼓彈飛的龜殼：快照多帶第 5 格（彈飛了幾秒），舊快照沒有這格就是沒被彈飛', () => {
  const race = racing(1);
  race.orbs.push({ kind: 'turtle', x: 10, y: 20, z: 3 }, { kind: 'turtle', x: 30, y: 40, z: 50, knock: 0.25 });
  const msg = JSON.parse(JSON.stringify(encodeSnapshot(race)));
  assert.equal(msg.o[0].length, 4, '沒被彈飛的不多送');
  const view = decodeSnapshot(msg, race.track);
  assert.deepEqual(view.orbs, [{ x: 10, y: 20, z: 3, kind: 'turtle' }, { x: 30, y: 40, z: 50, kind: 'turtle', knock: 0.25 }]);
  assert.equal(viewFromRace(race).orbs[1].knock, 0.25);
  msg.o[1].length = 4; // 舊格式
  assert.equal(decodeSnapshot(msg, race.track).orbs[1].knock, undefined);
});

test('剛丟出的香蕉皮與龜殼：落地前（龜殼 0.6 秒內）多帶丟出幾秒與丟的人，之後不帶；舊快照沒有這幾格就是已經落地', () => {
  const race = racing(2);
  race.traps.push({ kind: 'banana', x: 1, y: 2, z: 3, owner: 2, age: CONFIG.trapLand / 2 }, { kind: 'banana', x: 4, y: 5, z: 6, owner: 2, age: CONFIG.trapLand + 0.1 });
  race.orbs.push({ kind: 'turtle', x: 7, y: 8, z: 9, owner: 1, age: 0.1234 }, { kind: 'turtle', x: 10, y: 11, z: 12, owner: 1, age: 2 });
  const msg = JSON.parse(JSON.stringify(encodeSnapshot(race)));
  assert.deepEqual(msg.tr.map((t) => t.length), [6, 4]);
  assert.deepEqual(msg.o.map((o) => o.length), [7, 4]);
  const view = decodeSnapshot(msg, race.track);
  assert.deepEqual([view.traps[0].age, view.traps[0].owner], [CONFIG.trapLand / 2, 2]);
  assert.equal(view.traps[1].age, undefined);
  assert.deepEqual(view.orbs[0], { x: 7, y: 8, z: 9, kind: 'turtle', age: 0.123, owner: 1 });
  assert.equal(view.orbs[0].knock, undefined, '第 5 格是 null，不是被彈飛');
  msg.tr[0].length = 4;
  msg.o[0].length = 4;
  const old = decodeSnapshot(msg, race.track);
  assert.equal(old.traps[0].age, undefined);
  assert.equal(old.orbs[0].age, undefined);
});

test('食人花：裝著的車快照多帶一格（剩幾秒、咬誰、咬了幾秒、結果），沒裝的不帶；舊快照解出來是沒裝', () => {
  const race = racing(3);
  const [a, b] = race.karts;
  a.flytrap = { left: 4.56, rest: 0, bite: null, bitAt: new Map() };
  b.flytrap = { left: 2, rest: 0, bite: { target: 3, t: 0.21234, result: 'block' }, bitAt: new Map() };
  const msg = JSON.parse(JSON.stringify(encodeSnapshot(race)));
  assert.deepEqual(msg.k.map((k) => k.length), [12, 12, 11]);
  assert.ok(JSON.stringify(msg.k[1][11]).length <= 20, '資料量要小');
  const view = decodeSnapshot(msg, race.track);
  assert.deepEqual(view.karts.map((k) => k.flytrap), [
    { left: 4.6, bite: null },
    { left: 2, bite: { target: 3, t: 0.212, result: 'block' } },
    null,
  ]);
  // 還沒咬下去的結果是 null
  b.flytrap.bite.result = null;
  assert.equal(decodeSnapshot(encodeSnapshot(race), race.track).karts[1].flytrap.bite.result, null);
  // 主畫面自己畫的和手機解出來的一樣
  const own = viewFromRace(race).karts.map((k) => k.flytrap);
  assert.deepEqual(own[0], { left: 4.56, bite: null });
  assert.deepEqual(own[1].bite, { target: 3, t: 0.21234, result: null });
  assert.equal(own[2], null);
  msg.k[1].length = 11;
  assert.equal(decodeSnapshot(msg, race.track).karts[1].flytrap, null);
});
