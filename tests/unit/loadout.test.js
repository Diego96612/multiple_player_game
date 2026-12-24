import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATS, STAT_BASE, STAT_MAX, CHARACTERS, PARTS, SLOTS, SLOT_NAMES, DEFAULT_LOADOUT, CLASSES, PER_POINT,
  optionsOf, randomLoadout, cleanLoadout, statsOf, tuneOf, cleanClass, classConfig,
} from '../../public/games/kart/loadout.js';
import { CONFIG, makeRng } from '../../public/games/kart/engine.js';

const KEYS = STATS.map((s) => s.key);

test('10 個角色、四類配備各 6 種，id 不重複', () => {
  assert.deepEqual(KEYS, ['speed', 'accel', 'weight', 'handling', 'grip', 'charge', 'glide']);
  assert.equal(CHARACTERS.length, 10);
  assert.deepEqual(Object.keys(PARTS), ['body', 'engine', 'tyre', 'glider']);
  for (const list of Object.values(PARTS)) assert.equal(list.length, 6);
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

test('預設組合七項都是 0，套用後原本的設定一個數字都不變', () => {
  assert.ok(Object.values(statsOf(DEFAULT_LOADOUT)).every((v) => v === 0));
  const tuned = tuneOf(DEFAULT_LOADOUT, CONFIG);
  for (const [key, value] of Object.entries(CONFIG)) assert.equal(tuned[key], value, key);
  const bare = tuneOf(DEFAULT_LOADOUT, { maxSpeed: 1, accel: 1, turnRate: 1, turnRateFast: 1, driftTurnRate: 1, gripNormal: 1, gripDrift: 1, offroadFactor: 0.45 });
  assert.deepEqual([bare.mass, bare.driftCharge, bare.glideFall, bare.airTurn, bare.trickBoost], [1, 1, 0.45, 0.7, 0.7]);
});

test('tuneOf 依數值增減，不改到原本的物件', () => {
  const before = { ...CONFIG };
  const loadout = { char: 'robot', body: 'shuttle', engine: 'twin', tyre: 'hard', glider: 'delta' };
  const s = statsOf(loadout);
  const t = tuneOf(loadout, CONFIG);
  assert.equal(s.speed, 6);
  assert.equal(t.maxSpeed, CONFIG.maxSpeed * (1 + 6 * PER_POINT.speed));
  assert.ok(t.accel < CONFIG.accel && t.turnRate < CONFIG.turnRate && t.gripNormal < CONFIG.gripNormal);
  assert.ok(t.offroadFactor < CONFIG.offroadFactor);
  const floaty = tuneOf({ ...DEFAULT_LOADOUT, char: 'magpie', glider: 'sail' }, CONFIG);
  assert.ok(floaty.glideFall < CONFIG.glideFall && floaty.glideFall > 0.2);
  assert.ok(floaty.airTurn > CONFIG.airTurn && floaty.trickBoost > CONFIG.trickBoost);
  assert.ok(tuneOf({ char: 'stone', body: 'ox', tyre: 'mud' }, CONFIG).mass > 1);
  assert.ok(tuneOf({ char: 'rabbit' }, CONFIG).mass < 1);
  assert.ok(tuneOf({ ...DEFAULT_LOADOUT, char: 'spark' }, CONFIG).driftCharge > 1);
  assert.deepEqual(CONFIG, before);
});

test('cleanLoadout 對任何怪輸入都回合法值', () => {
  for (const bad of [undefined, null, 0, 'x', [], {}, { char: '__proto__', body: 'constructor', engine: {}, tyre: 3, glider: ['kite'] }]) {
    assert.deepEqual(cleanLoadout(bad), { ...DEFAULT_LOADOUT });
  }
  assert.deepEqual(cleanLoadout({ char: 'owl', extra: 'no' }), { ...DEFAULT_LOADOUT, char: 'owl' });
  assert.deepEqual(statsOf('garbage'), statsOf(DEFAULT_LOADOUT));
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
  assert.equal(fast.orbTurn, CONFIG.orbTurn * 1.3);
  assert.ok(!('steerIn' in fast) && !('steerOut' in fast));
  for (const v of Object.values(fast)) assert.ok(Number.isFinite(v));
  assert.ok(!('overDecel' in classConfig(300, { ...CONFIG, overDecel: undefined })));
});
