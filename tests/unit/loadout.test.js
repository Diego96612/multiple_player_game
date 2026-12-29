import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATS, STAT_BASE, STAT_MAX, CHARACTERS, PARTS, SLOTS, SLOT_NAMES, DEFAULT_LOADOUT, CLASSES, PER_POINT,
  optionsOf, randomLoadout, cleanLoadout, statsOf, tuneOf, cleanClass, classConfig,
} from '../../public/games/kart/loadout.js';
import { CONFIG, makeRng } from '../../public/games/kart/engine.js';

const KEYS = STATS.map((s) => s.key);

test('4 個角色、5 台車身、引擎和輪胎各 6 種，id 不重複', () => {
  assert.deepEqual(KEYS, ['speed', 'accel', 'weight', 'handling', 'grip', 'charge']);
  assert.equal(CHARACTERS.length, 4);
  assert.deepEqual(Object.keys(PARTS), ['body', 'engine', 'tyre']);
  assert.deepEqual(SLOTS, ['char', 'body', 'engine', 'tyre']);
  assert.deepEqual([PARTS.body.length, PARTS.engine.length, PARTS.tyre.length], [5, 6, 6]);
  for (const slot of SLOTS) {
    assert.ok(SLOT_NAMES[slot]);
    const list = optionsOf(slot);
    assert.equal(new Set(list.map((o) => o.id)).size, list.length);
    assert.equal(new Set(list.map((o) => o.name)).size, list.length);
  }
});

test('每件數值總和 0、在範圍內，同一欄沒有任何一件全面壓過另一件', () => {
  for (const slot of SLOTS) {
    const limit = slot === 'char' ? 2 : 1;
    for (const a of optionsOf(slot)) {
      assert.ok(a.name && a.desc, a.id);
      assert.equal(KEYS.reduce((s, k) => s + a.stats[k], 0), 0, `${a.id} 總和`);
      for (const k of KEYS) assert.ok(Number.isInteger(a.stats[k]) && Math.abs(a.stats[k]) <= limit, `${a.id}.${k}`);
      for (const b of optionsOf(slot)) {
        if (a === b) continue;
        assert.ok(KEYS.some((k) => a.stats[k] < b.stats[k]), `${b.id} 全面不輸 ${a.id}`);
      }
    }
  }
});

test('任何組合都不會超出畫面的 0～12，不需要夾值', () => {
  for (const k of KEYS) {
    let lo = 0;
    let hi = 0;
    for (const slot of SLOTS) {
      const values = optionsOf(slot).map((o) => o.stats[k]);
      lo += Math.min(...values);
      hi += Math.max(...values);
    }
    assert.ok(STAT_BASE + lo >= 0 && STAT_BASE + hi <= STAT_MAX, `${k} ${lo}..${hi}`);
  }
});

test('預設組合六項都是 0，套用後原本的設定一個數字都不變', () => {
  assert.ok(Object.values(statsOf(DEFAULT_LOADOUT)).every((v) => v === 0));
  const tuned = tuneOf(DEFAULT_LOADOUT, CONFIG);
  for (const [key, value] of Object.entries(CONFIG)) assert.equal(tuned[key], value, key);
  const bare = tuneOf(DEFAULT_LOADOUT, { maxSpeed: 1, accel: 1, turnRate: 1, turnRateFast: 1, driftTurnRate: 1, gripNormal: 1, gripDrift: 1, offroadFactor: 0.45 });
  assert.deepEqual([bare.mass, bare.driftCharge], [1, 1]);
});

test('tuneOf 依數值增減，不改到原本的物件', () => {
  const before = { ...CONFIG };
  const loadout = { char: 'sand', body: 'f488', engine: 'v10', tyre: 'aero' };
  const s = statsOf(loadout);
  const t = tuneOf(loadout, CONFIG);
  assert.equal(s.speed, 2);
  assert.equal(t.maxSpeed, CONFIG.maxSpeed * (1 + 2 * PER_POINT.speed));
  assert.ok(t.accel < CONFIG.accel && t.turnRate < CONFIG.turnRate && t.gripNormal < CONFIG.gripNormal);
  assert.ok(t.offroadFactor < CONFIG.offroadFactor);
  // 跳台的飛行手感不受配備影響
  for (const key of ['airFall', 'airTurn', 'trickBoost']) assert.equal(t[key], CONFIG[key], key);
  assert.ok(tuneOf({ char: 'pig', body: 'huracan', tyre: 'rally' }, CONFIG).mass > 1);
  assert.ok(tuneOf({ char: 'monkey' }, CONFIG).mass < 1);
  assert.ok(tuneOf({ ...DEFAULT_LOADOUT, char: 'sand' }, CONFIG).driftCharge > 1);
  assert.deepEqual(CONFIG, before);
});

test('cleanLoadout 對任何怪輸入都回合法值', () => {
  for (const bad of [undefined, null, 0, 'x', [], {}, { char: '__proto__', body: 'constructor', engine: {}, tyre: 3 }]) {
    assert.deepEqual(cleanLoadout(bad), { ...DEFAULT_LOADOUT });
  }
  assert.deepEqual(cleanLoadout({ char: 'sand', extra: 'no' }), { ...DEFAULT_LOADOUT, char: 'sand' });
  assert.deepEqual(statsOf('garbage'), statsOf(DEFAULT_LOADOUT));
  // 舊版存檔：舊的車身、引擎、輪胎 id 換成預設，還認得的欄位保留，多出來的 glider 直接丟掉
  const old = cleanLoadout({ char: 'sand', body: 'shuttle', engine: 'twin', tyre: 'hard', glider: 'kite' });
  assert.deepEqual(old, { ...DEFAULT_LOADOUT, char: 'sand' });
  assert.equal('glider' in old, false);
});

test('randomLoadout 一定合法，邊界亂數也不會出界', () => {
  const rng = makeRng(3);
  for (let i = 0; i < 100; i++) {
    const l = randomLoadout(rng);
    assert.deepEqual(cleanLoadout(l), l);
  }
  for (const v of [0, 0.999999, 1, -1, NaN]) {
    const l = randomLoadout(() => v);
    assert.deepEqual(cleanLoadout(l), l);
  }
  const plain = randomLoadout(); // 不給亂數就用 Math.random
  assert.deepEqual(cleanLoadout(plain), plain);
});

test('速度等級：50、150、300', () => {
  assert.deepEqual(Object.keys(CLASSES), ['50', '150', '300']);
  assert.equal(cleanClass(50), 50);
  assert.equal(cleanClass('300'), 300);
  for (const bad of [undefined, null, 'abc', 200, 600, {}, [50], true, 'constructor']) assert.equal(cleanClass(bad), 150);
  assert.deepEqual(classConfig(150, CONFIG), {});
  assert.deepEqual(classConfig('whatever', CONFIG), {});

  const slow = classConfig(50, CONFIG);
  assert.equal(slow.maxSpeed, CONFIG.maxSpeed * 0.72);
  assert.equal(slow.accel, CONFIG.accel * 0.72);
  assert.equal(slow.turnRate, CONFIG.turnRate);
  assert.equal(slow.gravity, CONFIG.gravity * 0.72 * 0.72);
  assert.equal(slow.overDecel, CONFIG.overDecel * 0.72);

  const fast = classConfig(300, CONFIG);
  assert.equal(fast.maxSpeed, CONFIG.maxSpeed * 1.3);
  assert.equal(fast.accel, CONFIG.accel * 1.45);
  assert.equal(fast.brakeDecel, CONFIG.brakeDecel * 1.45);
  assert.equal(fast.overDecel, CONFIG.overDecel * 1.45);
  assert.equal(fast.turnRateFast, CONFIG.turnRateFast * 1.15);
  assert.equal(fast.gripDrift, CONFIG.gripDrift * 1.3);
  assert.equal(fast.boostFactor, 1.3);
  assert.ok(!('orbTurn' in fast) && !('orbSpeed' in fast), '龜殼速度跟著極速算，不用另外調');
  assert.ok(!('steerIn' in fast) && !('steerOut' in fast));
  for (const v of Object.values(fast)) assert.ok(Number.isFinite(v));
  assert.ok(!('overDecel' in classConfig(300, { ...CONFIG, overDecel: undefined })));
});
