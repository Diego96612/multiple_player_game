import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barriers } from '../../public/games/kart/terrain.js';
import { TRACKS, TRACK_DEFS, getTrack, nearestOnTrack, buildTrack, SAMPLE_SPACING, WORLD } from '../../public/games/kart/tracks.js';
import {
  CONFIG, ITEMS, makeRng, angleDiff, pickItem, gridSlot, createRace, step, setInput, useItem,
  setConnected, standings, results, getKart, addLateKart, finishRace, botThink,
} from '../../public/games/kart/engine.js';

const P = (n, bot = false) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#fff', bot }));

function runSteps(race, n) {
  const events = [];
  for (let i = 0; i < n && !race.ended; i++) events.push(...step(race));
  return events;
}

function skipCountdown(race) {
  return runSteps(race, Math.ceil(CONFIG.countdown * 60) + 2);
}

test('五條賽道都在畫面內、取樣間距接近 10px', () => {
  assert.equal(TRACKS.length, 5);
  for (const t of TRACKS) {
    assert.ok(t.n > 200);
    assert.ok(Math.abs(t.spacing - SAMPLE_SPACING) < 0.5);
    for (const p of t.pts) {
      assert.ok(p.x > t.width / 2 - 10 && p.x < WORLD.w - t.width / 2 + 10, `${t.id} x=${p.x}`);
      assert.ok(p.y > t.width / 2 - 10 && p.y < WORLD.h - t.width / 2 + 10, `${t.id} y=${p.y}`);
      assert.ok(Math.abs(Math.hypot(p.nx, p.ny) - 1) < 1e-9);
    }
  }
});

test('五條賽道都放大成原本的兩倍長，圈數維持 3 圈', () => {
  // 放大前的控制點折線長（WORLD 3200×1800 的版本），是四捨五入到整數的值，所以容許 1 的誤差
  const BEFORE = { bay: 11721, forest: 9110, neon: 8692, lantern: 7674, valley: 8051 };
  assert.equal(CONFIG.laps, 3);
  for (const def of TRACK_DEFS) {
    let line = 0;
    for (let i = 0; i < def.points.length; i++) {
      const a = def.points[i];
      const b = def.points[(i + 1) % def.points.length];
      line += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    assert.ok(line >= BEFORE[def.id] * 2 - 1, `${def.id} 控制點折線長只有 ${Math.round(line)}`);
    // 取樣與磨圓會把彎道切掉約 0.2%，所以取樣後的長度比折線長略短
    const track = getTrack(def.id);
    assert.ok(track.length >= (BEFORE[def.id] * 2 - 1) * 0.995, `${def.id} 取樣後長度只有 ${Math.round(track.length)}`);
    assert.ok(Math.abs(track.length / line - 1) < 0.005, `${def.id} 取樣後長度和折線長差太多`);
  }
});

test('加長後電腦車手在五條賽道、三種 cc 都跑得完 3 圈', () => {
  for (const track of TRACKS) {
    for (const cc of [50, 150, 300]) {
      const race = createRace({ track, players: P(2, true), cc, seed: 5 });
      let steps = 0;
      while (!race.ended && steps < 60 * CONFIG.maxRaceTime) {
        step(race);
        steps++;
      }
      assert.ok(race.ended, `${track.id} ${cc}cc 沒跑完`);
      assert.ok(race.time < CONFIG.maxRaceTime, `${track.id} ${cc}cc 超過時間上限 ${race.time}`);
      for (const k of race.karts) {
        assert.equal(k.finished, true, `${track.id} ${cc}cc 有人沒完賽`);
        assert.equal(k.lap, CONFIG.laps, `${track.id} ${cc}cc 圈數 ${k.lap}`);
      }
      // 名次要排得出來，而且沒有人被判定逆向卡住
      assert.deepEqual(results(race).map((k) => k.place), [1, 2]);
    }
  }
});

test('getTrack 找不到時回傳第一條', () => {
  assert.equal(getTrack('forest').id, 'forest');
  assert.equal(getTrack('nope').id, TRACKS[0].id);
});

test('nearestOnTrack：中心線上的點距離為 0，全域與區域搜尋一致', () => {
  const t = TRACKS[0];
  const p = t.pts[50];
  const g = nearestOnTrack(t, p.x, p.y);
  assert.ok(g.dist < 1e-6);
  const l = nearestOnTrack(t, p.x + p.nx * 20, p.y + p.ny * 20, 48, 6);
  assert.ok(Math.abs(l.dist - 20) < 1);
  assert.ok(Math.abs(l.seg - 50) <= 1);
  // window 太大時退回全域搜尋
  const big = nearestOnTrack(t, p.x, p.y, 0, t.n);
  assert.ok(big.dist < 1e-6);
});

test('buildTrack 處理重複控制點不會壞', () => {
  const t = buildTrack({ id: 'x', name: 'x', width: 100, theme: {}, boxes: [0.5], points: [[100, 100], [500, 100], [500, 100], [500, 500], [100, 500]] });
  assert.ok(t.n > 100);
  for (const p of t.pts) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.angle));
});

test('亂數可重現', () => {
  const a = makeRng(42);
  const b = makeRng(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
  const c = makeRng();
  assert.ok(c() >= 0);
});

test('angleDiff 會回到 -π..π', () => {
  assert.ok(Math.abs(angleDiff(0, Math.PI * 3) - Math.PI) < 1e-9 || Math.abs(angleDiff(0, Math.PI * 3) + Math.PI) < 1e-9);
  assert.ok(Math.abs(angleDiff(Math.PI * 3, 0) - Math.PI) < 1e-9 || Math.abs(angleDiff(Math.PI * 3, 0) + Math.PI) < 1e-9);
  assert.ok(Math.abs(angleDiff(0.1, -0.1) + 0.2) < 1e-9);
});

test('道具機率：落後的人容易拿到追趕道具，領先的人多半拿到防守道具', () => {
  const rng = makeRng(3);
  const count = (place, total, blocked) => {
    const c = Object.fromEntries(Object.keys(ITEMS).map((id) => [id, 0]));
    for (let i = 0; i < 6000; i++) c[pickItem(place, total, rng, blocked)]++;
    return c;
  };
  const first = count(0, 10);
  const last = count(9, 10);
  const mid = count(5, 10);
  const solo = count(0, 1);
  assert.ok(last.triple > 500 && first.triple === 0);
  assert.ok(first.gum > last.gum * 4);
  for (const id of ['cloak', 'pilot', 'storm', 'comet', 'magnet']) assert.equal(first[id], 0, `第一名不該拿到 ${id}`);
  for (const id of Object.keys(ITEMS)) assert.ok(first[id] + mid[id] + last[id] > 0, `${id} 永遠抽不到`);
  assert.ok(solo.rocket > 0 && solo.gum > 0);
  assert.equal(count(9, 10, new Set(['storm', 'comet'])).storm, 0);
  assert.equal(pickItem(0, 1, () => 0.9999999), 'storm');
});

test('起跑格：50 人也不會重疊，而且都在起跑線後面', () => {
  const t = TRACKS[0];
  const slots = Array.from({ length: 50 }, (_, i) => gridSlot(t, i, 50));
  for (let i = 0; i < slots.length; i++) {
    assert.ok(slots[i].progress < 0);
    for (let j = i + 1; j < slots.length; j++) {
      const d = Math.hypot(slots[i].x - slots[j].x, slots[i].y - slots[j].y);
      assert.ok(d >= CONFIG.kartRadius * 1.5, `slot ${i} & ${j} too close: ${d}`);
      // 車長約 57、寬約 28：不是左右錯開，就是前後錯開
      const [c, s] = [Math.cos(slots[i].angle), Math.sin(slots[i].angle)];
      const [dx, dy] = [slots[j].x - slots[i].x, slots[j].y - slots[i].y];
      if (d < 80) assert.ok(Math.abs(dy * c - dx * s) >= 28 || Math.abs(dx * c + dy * s) >= 52, `slot ${i} & ${j} 重疊`);
    }
  }
});

test('倒數 3 秒後才開跑，倒數期間不能動', () => {
  const race = createRace({ track: TRACKS[0], players: P(2), seed: 1 });
  setInput(race, 1, { steer: 0, gas: true });
  const start = { x: race.karts[0].x, y: race.karts[0].y };
  const ev = runSteps(race, 62);
  assert.equal(race.phase, 'countdown');
  assert.equal(ev[0].value, 3);
  assert.deepEqual([race.karts[0].x, race.karts[0].y], [start.x, start.y]);
  assert.ok(ev.some((e) => e.type === 'count' && e.value === 2));
  const ev2 = runSteps(race, 128);
  assert.ok(ev2.some((e) => e.type === 'go'));
  assert.equal(race.phase, 'race');
  runSteps(race, 30);
  assert.ok(race.karts[0].speed > 50);
});

test('油門加速、煞車減速、倒車有上限、放開會慢慢停', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  setInput(race, 1, { gas: true });
  runSteps(race, 40);
  const fast = k.speed;
  assert.ok(fast > 100);
  setInput(race, 1, { brake: true });
  runSteps(race, 120);
  assert.ok(k.speed < 0 && k.speed >= -CONFIG.reverseMax);
  setInput(race, 1, {});
  runSteps(race, 120);
  assert.equal(k.speed, 0);
});

test('setInput 會把轉向限制在 -1..1，未知玩家忽略', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  setInput(race, 1, { steer: 5, gas: 1 });
  assert.equal(race.karts[0].input.steer, 1);
  assert.equal(race.karts[0].input.gas, true);
  setInput(race, 1, { steer: 'abc' });
  assert.equal(race.karts[0].input.steer, 0);
  setInput(race, 99, { steer: 1 });
  setConnected(race, 99, false);
  assert.equal(getKart(race, 99), undefined);
});

test('甩尾夠久放開會加速（藍火 → 橘火）', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  setInput(race, 1, { gas: true });
  runSteps(race, 50);
  // 放到寬廣的地方測，避免跑出賽道
  k.offroad = false;
  setInput(race, 1, { gas: true, drift: true, steer: 1 });
  const ev = runSteps(race, 2);
  assert.ok(ev.some((e) => e.type === 'drift'));
  assert.equal(k.drifting, 1);
  k.driftTime = CONFIG.driftLevel2 + 0.1;
  setInput(race, 1, { gas: true });
  const ev2 = runSteps(race, 1);
  assert.ok(ev2.some((e) => e.type === 'boost' && e.level === 2));
  assert.ok(k.boostTime > 1);
  // 小加速
  k.boostTime = 0;
  k.speed = 250;
  setInput(race, 1, { gas: true, drift: true, steer: -1 });
  runSteps(race, 1);
  k.driftTime = CONFIG.driftLevel1 + 0.01;
  k.offroad = false;
  setInput(race, 1, { gas: true });
  const ev3 = runSteps(race, 1);
  assert.ok(ev3.some((e) => e.type === 'boost' && e.level === 1));
  // 太短的甩尾沒有加速
  k.boostTime = 0;
  k.speed = 250;
  setInput(race, 1, { gas: true, drift: true, steer: 1 });
  runSteps(race, 2);
  setInput(race, 1, { gas: true });
  const ev4 = runSteps(race, 1);
  assert.ok(!ev4.some((e) => e.type === 'boost'));
});

test('跑出賽道會變慢', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  // 起跑直線旁邊、護欄裡面的草地
  const p = race.track.pts[60];
  const off = race.track.width / 2 + 8;
  Object.assign(k, { x: p.x + p.nx * off, y: p.y + p.ny * off, z: p.z, seg: 60 });
  k.angle = p.angle;
  k.moveAngle = p.angle;
  setInput(race, 1, { gas: true });
  runSteps(race, 10);
  assert.ok(k.offroad);
  runSteps(race, 40);
  assert.ok(k.speed <= CONFIG.maxSpeed * CONFIG.offroadFactor + 1);
});

test('整台在護欄外面會被放回賽道', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.x = 1100;
  k.y = 560;
  const ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'respawn'));
  const near = nearestOnTrack(race.track, k.x, k.y);
  assert.ok(near.dist < race.track.width / 2);
});

test('整圈都有護欄：從任何地方往外衝，加速或飛起來都越不過去', () => {
  for (const track of TRACKS) {
    const walls = barriers(track);
    for (let seg = 5; seg < track.n; seg += 23) {
      for (const [at, side] of [[0, -1], [1, 1]]) {
        const race = createRace({ track, players: P(1), cc: 300, seed: 1 });
        race.phase = 'race';
        const k = race.karts[0];
        const p = track.pts[seg];
        const angle = p.angle + side * 1.2;
        Object.assign(k, { x: p.x, y: p.y, z: p.z, seg, angle, moveAngle: angle, speed: 400, progress: seg, boostTime: 2, ...(seg % 2 ? { hop: 20, vz: 200 } : {}) });
        setInput(race, 1, { gas: true });
        for (let i = 0; i < 50; i++) {
          assert.ok(!step(race).some((e) => e.type === 'respawn'), `${track.id} ${seg} 被重置`);
          const near = nearestOnTrack(track, k.x, k.y, k.seg, 12);
          const lateral = (k.x - near.x) * track.pts[near.seg].nx + (k.y - near.y) * track.pts[near.seg].ny;
          const wall = walls[lateral < 0 ? 0 : 1];
          assert.ok(near.dist < Math.max(wall[near.seg], wall[(near.seg + 1) % track.n]), `${track.id} 第 ${seg} 點衝出護欄 ${near.dist}`);
        }
        assert.ok(Math.abs(k.progress - seg) < 75, '沒有跳到別段路'); // 髮夾彎內側繞得快，會多跑幾格
        assert.ok(at === (side < 0 ? 0 : 1));
      }
    }
  }
});

test('賽道夠寬：每條至少有車身的 6 倍寬', () => {
  for (const track of TRACKS) assert.ok(track.width >= 170 && track.width >= CONFIG.kartRadius * 2 * 6, `${track.id} ${track.width}`);
});

test('賽道以直道和大彎為主：直道過半，一圈最多 9 個彎，沒有急彎', () => {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  for (const track of TRACKS) {
    const { pts, n, spacing } = track;
    const radius = pts.map((_, i) => (6 * spacing) / Math.max(1e-6, Math.abs(wrap(pts[(i + 3) % n].angle - pts[(i - 3 + n) % n].angle))));
    const corners = radius.filter((r, i) => r < 500 && radius[(i - 1 + n) % n] >= 500).length;
    assert.ok(radius.filter((r) => r > 900).length > n / 2, `${track.id} 直道太少`);
    assert.ok(corners <= 9, `${track.id} 有 ${corners} 個彎`);
    assert.ok(Math.min(...radius) > 100, `${track.id} 最急的彎 ${Math.min(...radius)}`);
  }
});

test('護欄不會擋到別段路，也不會突然凸出來', () => {
  for (const track of TRACKS) {
    const half = track.width / 2;
    barriers(track).forEach((wall, at) => {
      wall.forEach((w, i) => {
        const p = track.pts[i];
        assert.ok(w > half - 6 && w <= half + 26, `${track.id} ${i} ${w}`);
        assert.ok(Math.abs(w - wall[(i + 1) % track.n]) <= 3.01);
        const x = p.x + p.nx * w * (at ? 1 : -1);
        const y = p.y + p.ny * w * (at ? 1 : -1);
        track.pts.forEach((q, j) => {
          const apart = Math.min(Math.abs(i - j), track.n - Math.abs(i - j));
          if (apart > 14 && Math.abs(q.z - p.z) < 45) assert.ok(Math.hypot(q.x - x, q.y - y) > half - 6, `${track.id} ${i} 的護欄擋在 ${j} 的路上`);
        });
      });
    });
  }
});

test('撞到畫面邊界會被擋住', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.x = 5;
  k.y = -10;
  runSteps(race, 1);
  assert.ok(k.x >= CONFIG.kartRadius && k.y >= CONFIG.kartRadius);
});

test('兩台車重疊會被推開', () => {
  const race = createRace({ track: TRACKS[0], players: P(2), seed: 1 });
  skipCountdown(race);
  const [a, b] = race.karts;
  b.x = a.x;
  b.y = a.y;
  runSteps(race, 1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0);
  b.x = a.x + 5;
  b.y = a.y;
  runSteps(race, 1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= CONFIG.kartRadius * 2 - 0.01);
});

test('車子是長的：從後面追撞時，車頭不會插進前車', () => {
  const race = createRace({ track: TRACKS[0], players: P(2), seed: 1 });
  skipCountdown(race);
  const [a, b] = race.karts;
  Object.assign(b, { x: a.x - Math.cos(a.angle) * 30, y: a.y - Math.sin(a.angle) * 30, z: a.z, angle: a.angle, seg: a.seg });
  runSteps(race, 1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 50);
  // 並排時照樣只看車寬，不會被推得老遠
  Object.assign(b, { x: a.x + Math.sin(a.angle) * 30, y: a.y - Math.cos(a.angle) * 30, z: a.z, angle: a.angle });
  runSteps(race, 1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 32);
});

test('吃到道具箱會抽道具，抽完才拿得到，而且箱子會重生', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 5 });
  skipCountdown(race);
  const k = race.karts[0];
  const box = race.boxes[0];
  k.x = box.x;
  k.y = box.y;
  k.seg = Math.floor(race.track.boxes[0] * race.track.n);
  const ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'roll'));
  assert.equal(box.active, false);
  assert.equal(k.item, null);
  const ev2 = runSteps(race, Math.ceil(CONFIG.itemRollTime * 60) + 1);
  assert.ok(ev2.some((e) => e.type === 'item'));
  assert.ok(Object.keys(ITEMS).includes(k.item));
  Object.assign(k, { x: race.track.pts[110].x, y: race.track.pts[110].y, seg: 110, speed: 0 }); // 開走，不要又吃到
  runSteps(race, Math.ceil(CONFIG.boxRespawn * 60));
  assert.equal(box.active, true);
});

test('道具：火箭加速、護盾擋一次', () => {
  const race = createRace({ track: TRACKS[0], players: P(2), seed: 1 });
  skipCountdown(race);
  const [a, b] = race.karts;
  a.item = 'rocket';
  const ev = useItem(race, 1);
  assert.ok(ev.some((e) => e.type === 'use' && e.item === 'rocket'));
  assert.ok(a.boostTime > 0 && a.speed >= CONFIG.maxSpeed);
  assert.equal(a.item, null);
  // 沒道具時不做事
  assert.deepEqual(useItem(race, 1), []);
  assert.deepEqual(useItem(race, 999), []);

  b.item = 'shield';
  useItem(race, 2);
  assert.ok(b.shieldTime > 0);
  b.item = 'gum';
  useItem(race, 2);
  // 換 a 撞上 b 的泡泡糖
  const trap = race.traps[0];
  a.x = trap.x;
  a.y = trap.y;
  a.boostTime = 0;
  const hit = runSteps(race, 1);
  assert.ok(hit.some((e) => e.type === 'hit' && e.id === 1));
  assert.ok(a.spinTime > 0);
  assert.equal(race.traps.length, 0);
});

test('泡泡糖：護盾會擋掉、自己剛放的不會黏到自己', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.item = 'gum';
  useItem(race, 1);
  const tr = race.traps[0];
  k.x = tr.x;
  k.y = tr.y;
  k.speed = 0;
  setInput(race, 1, {});
  runSteps(race, 5);
  assert.equal(k.spinTime, 0);
  k.shieldTime = 5;
  tr.age = 1;
  const ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'block'));
  assert.equal(k.shieldTime, 0);
});

test('泡泡糖時間到會消失', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  race.traps.push({ x: 10, y: 1790, owner: 1, age: CONFIG.trapLife });
  runSteps(race, 1);
  assert.equal(race.traps.length, 0);
});

test('追蹤電球會追前一名並把他打轉', () => {
  const race = createRace({ track: TRACKS[0], players: P(2), seed: 1 });
  skipCountdown(race);
  const [a, b] = race.karts;
  // b 在前面
  b.progress = 40;
  a.progress = 0;
  a.item = 'orb';
  useItem(race, 1);
  assert.equal(race.orbs[0].target, 2);
  b.x = a.x + Math.cos(a.angle) * 200;
  b.y = a.y + Math.sin(a.angle) * 200;
  b.speed = 0;
  setInput(race, 2, {});
  let hit = false;
  for (let i = 0; i < 120 && !hit; i++) hit = step(race).some((e) => e.type === 'hit' && e.id === 2);
  assert.ok(hit);
  assert.equal(race.orbs.length, 0);
});

test('第一名丟電球會直直飛出去，飛出畫面就消失', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.item = 'orb';
  useItem(race, 1);
  assert.equal(race.orbs[0].target, null);
  runSteps(race, 400);
  assert.equal(race.orbs.length, 0);
});

test('電球壽命到了會消失', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  race.orbs.push({ x: 800, y: 450, angle: 0, owner: 1, target: null, age: CONFIG.orbLife });
  runSteps(race, 1);
  assert.equal(race.orbs.length, 0);
});

test('被打轉時不能控制、轉完恢復', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.spinTime = 0.2;
  const a0 = k.angle;
  setInput(race, 1, { steer: 1, gas: true });
  runSteps(race, 5);
  assert.ok(k.spinAngle > 0);
  assert.equal(k.angle, a0);
  runSteps(race, 20);
  assert.equal(k.spinTime, 0);
  assert.equal(k.spinAngle, 0);
});

test('全部電腦玩家都能在每條賽道跑完 3 圈', () => {
  for (const track of TRACKS) {
    const race = createRace({ track, players: P(8, true), laps: 3, seed: 11 });
    const ev = runSteps(race, 60 * 240);
    assert.ok(race.ended, `${track.id} 沒結束`);
    const res = results(race);
    assert.equal(res.filter((r) => r.finished).length, 8, `${track.id} 有車沒跑完`);
    assert.equal(ev.filter((e) => e.type === 'finish').length, 8);
    assert.ok(ev.some((e) => e.type === 'lap' && e.lap === 3));
    assert.deepEqual(res.map((r) => r.place), [1, 2, 3, 4, 5, 6, 7, 8]);
    for (let i = 1; i < res.length; i++) assert.ok(res[i].time >= res[i - 1].time);
  }
});

test('倒著跑不會增加圈數', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1, laps: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  const t = race.track;
  // 一路往回走
  for (let s = 0; s < t.n; s++) {
    const p = t.pts[(t.n - (s % t.n) - 4 + t.n * 2) % t.n];
    k.x = p.x;
    k.y = p.y;
    step(race);
  }
  assert.equal(k.finished, false);
  assert.ok(k.progress < 0);
  assert.equal(k.lap, 1);
});

test('第一個人完賽後，剩下的人有時間限制', () => {
  const race = createRace({ track: TRACKS[0], players: [...P(1, true), { id: 50, name: '人', color: '#f00' }], laps: 1, seed: 2, config: { finishGrace: 2 } });
  // 一圈 2 萬 3 千多，電腦車手跑完一圈要一分半以上
  const ev = runSteps(race, 60 * 150);
  assert.ok(race.ended);
  assert.ok(ev.some((e) => e.type === 'end'));
  const res = results(race);
  assert.equal(res[0].bot, true);
  assert.equal(res[1].finished, false);
  assert.equal(res[1].place, 2);
  // 結束後 step 不再產生事件
  assert.deepEqual(step(race), []);
});

test('斷線的玩家不擋比賽結束、輸入會被清空', () => {
  const race = createRace({ track: TRACKS[0], players: [...P(1, true), { id: 50, name: '人', color: '#f00' }], laps: 1, seed: 2 });
  setInput(race, 50, { gas: true, steer: 1 });
  setConnected(race, 50, false);
  assert.deepEqual(getKart(race, 50).input, { steer: 0, gas: false, brake: false, drift: false });
  runSteps(race, 60 * 150);
  assert.ok(race.ended);
  setConnected(race, 50, true);
  assert.equal(getKart(race, 50).connected, true);
});

test('沒有車的比賽會直接結束；比賽時間上限', () => {
  const empty = createRace({ track: TRACKS[0], players: [], seed: 1 });
  runSteps(empty, 200);
  assert.ok(empty.ended);
  const long = createRace({ track: TRACKS[0], players: P(1), seed: 1, config: { maxRaceTime: 1 } });
  runSteps(long, 60 * 5);
  assert.ok(long.ended);
});

test('名次排序：完賽者照時間，其他照距離', () => {
  const race = createRace({ track: TRACKS[0], players: P(3), seed: 1 });
  const [a, b, c] = race.karts;
  a.progress = 10;
  b.progress = 50;
  c.finished = true;
  c.finishTime = 30;
  assert.deepEqual(standings(race).map((k) => k.id), [3, 2, 1]);
  a.finished = true;
  a.finishTime = 20;
  assert.deepEqual(standings(race).map((k) => k.id), [1, 3, 2]);
  const order = finishRace(race);
  assert.deepEqual(order.map((k) => k.place), [1, 2, 3]);
  assert.equal(race.phase, 'finished');
});

test('addLateKart 加到最後面', () => {
  const race = createRace({ track: TRACKS[0], players: P(2), seed: 1 });
  const k = addLateKart(race, { id: 9, name: 'late', color: '#000' });
  assert.equal(race.karts.length, 3);
  assert.equal(k.id, 9);
});

test('電腦玩家卡住時會倒車', () => {
  const race = createRace({ track: TRACKS[0], players: P(1, true), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.angle += Math.PI; // 轉向反方向
  k.speed = 0;
  botThink(race, k);
  assert.equal(k.input.brake, true);
  assert.equal(k.input.gas, false);
});

test('完賽後不能再用道具', () => {
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  skipCountdown(race);
  const k = race.karts[0];
  k.item = 'rocket';
  k.finished = true;
  assert.deepEqual(useItem(race, 1), []);
  assert.equal(k.item, 'rocket');
});

test('轉向：輕點只微調，按住漸漸轉過去，放開很快回正，全速時比低速穩', () => {
  const turn = (speed, hold, frames = 40) => {
    const race = createRace({ track: TRACKS[0], players: [{ id: 1, name: 'A', color: '#f00' }], seed: 1 });
    race.phase = 'race';
    const k = race.karts[0];
    Object.assign(k, { x: race.track.pts[60].x, y: race.track.pts[60].y, seg: 60, angle: 0, moveAngle: 0, speed });
    for (let i = 0; i < frames; i++) {
      setInput(race, 1, { gas: speed === CONFIG.maxSpeed, steer: i < hold ? 1 : 0 });
      Object.assign(k, { x: race.track.pts[60].x, y: race.track.pts[60].y, seg: 60 }); // 只量轉向，不要撞到護欄
      step(race);
    }
    return { deg: (k.angle * 180) / Math.PI, wheel: k.wheel };
  };
  const tap = turn(CONFIG.maxSpeed, 6);
  assert.ok(tap.deg > 1 && tap.deg < 5, `輕點 0.1 秒轉了 ${tap.deg} 度`);
  assert.equal(tap.wheel, 0);
  const hold = turn(CONFIG.maxSpeed, 30);
  assert.ok(hold.deg > 25 && hold.deg < 42, `按住 0.5 秒轉了 ${hold.deg} 度`);
  assert.ok(CONFIG.turnRateFast < CONFIG.turnRate);
});

const soloAt = (track, seg, extra = {}) => {
  const race = createRace({ track, players: P(1), seed: 1 });
  race.phase = 'race';
  const p = track.pts[(seg + track.n) % track.n];
  const k = race.karts[0];
  Object.assign(k, { x: p.x, y: p.y, z: p.z, seg: (seg + track.n) % track.n, angle: p.angle, moveAngle: p.angle, speed: CONFIG.maxSpeed, ...extra });
  return { race, k, p };
};

test('加速帶：開過去就加速，開旁邊沒有', () => {
  const track = TRACKS[0];
  const pad = track.pads[0];
  const run = (lane) => {
    const { race, k, p } = soloAt(track, pad.seg);
    k.x = p.x + p.nx * lane;
    k.y = p.y + p.ny * lane;
    return { ev: runSteps(race, 2), k };
  };
  const on = run(pad.lane);
  // 加速時間要拉到設定值（1.6 秒），只扣掉這兩步的時間
  assert.ok(on.k.boostTime > CONFIG.padBoost - 0.2, `boostTime=${on.k.boostTime}`);
  assert.equal(CONFIG.padBoost, 1.6);
  assert.ok(on.ev.some((e) => e.type === 'boost' && e.level === 0));
  assert.equal(run(-pad.lane).k.boostTime, 0);
});

test('跳台：夠快會飛起來，空中按甩尾鍵做特技，落地有加速', () => {
  const track = TRACKS[0];
  const fly = (drift, speed = CONFIG.maxSpeed) => {
    const { race, k } = soloAt(track, track.jumps[0].seg - 4, { speed });
    const ev = [];
    let top = 0;
    for (let i = 0; i < 150; i++) {
      setInput(race, 1, { gas: speed === CONFIG.maxSpeed, drift: drift && k.hop > 12 });
      ev.push(...step(race));
      top = Math.max(top, k.hop);
    }
    return { ev, top, k };
  };
  const plain = fly(false);
  assert.ok(plain.ev.some((e) => e.type === 'jump'));
  assert.ok(plain.top > 25);
  assert.equal(plain.k.hop, 0, '會落地');
  assert.ok(!plain.ev.some((e) => e.type === 'trick'));
  const stunt = fly(true);
  assert.equal(stunt.ev.filter((e) => e.type === 'trick').length, 1);
  assert.ok(stunt.ev.findIndex((e) => e.type === 'boost') > stunt.ev.findIndex((e) => e.type === 'trick'));
  assert.ok(!fly(false, 90).ev.some((e) => e.type === 'jump'), '太慢飛不起來');
});

test('橋上的護欄擋得住車，不會掉下去', () => {
  for (const track of TRACKS) {
    const b = track.bridges[0];
    const mid = Math.floor((b.from + b.to) / 2);
    for (const side of [-1, 1]) {
      const { race, k, p } = soloAt(track, mid);
      k.angle = k.moveAngle = p.angle + side * 1.1;
      for (let i = 0; i < 90; i++) {
        setInput(race, 1, { gas: true });
        step(race);
        const near = nearestOnTrack(track, k.x, k.y, k.seg, 12);
        if (track.pts[near.seg].wall) assert.ok(near.dist <= track.width / 2 + 0.5, `${track.id} 衝出護欄 ${near.dist}`);
      }
    }
  }
});

test('闖進橋下或山裡會被放回賽道', () => {
  const track = TRACKS[2];
  const mid = track.bridges[0].from + 20;
  const { race, k, p } = soloAt(track, mid);
  k.x = p.x + p.nx * (track.width / 2 + 60);
  k.y = p.y + p.ny * (track.width / 2 + 60);
  assert.ok(runSteps(race, 1).some((e) => e.type === 'respawn'));
  assert.equal(k.speed, 0);
});

test('上下層的車、道具箱、陷阱互相碰不到', () => {
  const track = TRACKS[2];
  const race = createRace({ track, players: P(2), seed: 1 });
  race.phase = 'race';
  const [a, b] = race.karts;
  const p = track.pts[30];
  Object.assign(a, { x: p.x, y: p.y, seg: 30, z: p.z });
  Object.assign(b, { x: p.x + 4, y: p.y, seg: 30, z: p.z, hop: 90, vz: 1 });
  step(race);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 8, '飛在頭上的車不會撞到');
  race.traps.push({ x: a.x, y: a.y, z: a.z + 96, owner: 9, age: 1 });
  step(race);
  assert.equal(race.traps.length, 1, '上層的泡泡糖黏不到下層');
});

/** 全部的車排在一條直線上，每台隔 gap 個取樣點，1 號在最後面 */
const lineUp = (n, gap = 8, track = TRACKS[1]) => {
  const race = createRace({ track, players: P(n), seed: 1 });
  race.phase = 'race';
  race.karts.forEach((k, i) => {
    const seg = 60 + i * gap; // 起跑後的直線，沒有加速板
    const p = track.pts[seg];
    Object.assign(k, { x: p.x, y: p.y, z: p.z, seg, angle: p.angle, moveAngle: p.angle, progress: seg });
  });
  race.coins = [];
  race.boxes = [];
  return race;
};
const give = (race, id, item, count = 1) => {
  const k = race.karts.find((o) => o.id === id);
  Object.assign(k, { item, count });
  return useItem(race, id);
};

test('可以同時拿兩個道具，用掉一個後備用的遞補；雙道具箱一次給兩個', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  const box = { x: k.x, y: k.y, z: k.z, twin: true, active: true, respawn: 0 };
  race.boxes = [box];
  const ev = runSteps(race, 120);
  assert.equal(ev.filter((e) => e.type === 'item').length, 2);
  assert.ok(k.item && k.spare);
  // 兩格都滿了就不會再抽
  box.active = true;
  runSteps(race, 1);
  assert.equal(k.rolling, 0);
  Object.assign(k, { item: 'triple', count: 3, spare: 'marbles' });
  useItem(race, 1);
  useItem(race, 1);
  assert.deepEqual([k.item, k.count, k.spare], ['triple', 1, 'marbles']);
  useItem(race, 1);
  assert.deepEqual([k.item, k.count, k.spare], ['marbles', 3, null]);
});

test('每一排道具箱都有一個雙道具箱', () => {
  for (const track of TRACKS) {
    const race = createRace({ track, players: P(1) });
    assert.equal(race.boxes.filter((b) => b.twin).length, track.boxes.length);
  }
});

test('能量晶片：收集越多極速越高，最多 8 片，被打中會掉，過一陣子重新出現', () => {
  const race = lineUp(2);
  const [k] = race.karts;
  race.coins = [{ x: k.x, y: k.y, z: k.z, active: true, respawn: 0 }];
  assert.ok(runSteps(race, 1).some((e) => e.type === 'coin' && e.coins === 1));
  assert.equal(race.coins[0].active, false);
  for (const o of race.karts) o.finished = true;
  race.karts[1].connected = false;
  k.x += 60;
  race.cfg = { ...race.cfg, finishGrace: 999 };
  Object.assign(race.karts[1], { finished: false, connected: true, bot: false });
  runSteps(race, CONFIG.coinRespawn * 60 + 5);
  assert.equal(race.coins[0].active, true);

  const top = (coins) => {
    const r = lineUp(1);
    r.karts[0].coins = coins;
    r.karts[0].speed = CONFIG.maxSpeed;
    setInput(r, 1, { gas: true });
    runSteps(r, 20);
    return r.karts[0].speed;
  };
  assert.ok(Math.abs(top(CONFIG.coinMax) / top(0) - 1 - CONFIG.coinMax * CONFIG.coinSpeed) < 0.005);

  const hit = lineUp(2, 40);
  hit.karts[1].coins = 5;
  hit.traps.push({ kind: 'gum', x: hit.karts[1].x, y: hit.karts[1].y, z: hit.karts[1].z, owner: 9, age: 1 });
  step(hit);
  assert.equal(hit.karts[1].coins, 5 - CONFIG.coinLoss);
});

test('能量晶片都放在路面上，而且不會跟道具箱疊在一起', () => {
  for (const track of TRACKS) {
    const race = createRace({ track, players: P(1) });
    assert.ok(race.coins.length >= 24);
    for (const c of race.coins) {
      assert.ok(nearestOnTrack(track, c.x, c.y).dist < track.width / 2 - 15);
      for (const b of race.boxes) if (Math.abs(b.z - c.z) < 30) assert.ok(Math.hypot(b.x - c.x, b.y - c.y) > 26, track.id);
    }
  }
});

test('冰霜地塊：壓過去會打滑，不會打轉，冰還留著；有護盾就沒事', () => {
  const race = lineUp(2, 60);
  const [a, b] = race.karts;
  give(race, 1, 'frost');
  assert.equal(race.traps[0].kind, 'frost');
  Object.assign(race.traps[0], { x: b.x, y: b.y, z: b.z });
  b.shieldTime = 5;
  assert.ok(!runSteps(race, 1).some((e) => e.type === 'slip'));
  b.shieldTime = 0;
  const ev = runSteps(race, 5);
  assert.equal(ev.filter((e) => e.type === 'slip').length, 1);
  assert.equal(b.spinTime, 0);
  assert.equal(race.traps.length, 1);
  // 打滑時車頭轉了，車子卻還往原來方向滑
  const drift = (slip) => {
    const r = lineUp(1);
    const k = r.karts[0];
    Object.assign(k, { speed: 250, slipTime: slip });
    k.angle += 0.6;
    runSteps(r, 6);
    return Math.abs(angleDiff(k.moveAngle, k.angle));
  };
  assert.ok(drift(1) > drift(0) * 2);
  assert.equal(a.slipTime, 0);
});

test('震波鼓：只震飛最近的 3 台，不會打到自己和不同層的車', () => {
  const race = lineUp(6, 3);
  race.karts[1].hop = 90;
  race.karts[1].vz = 1;
  const hits = give(race, 1, 'drum').filter((e) => e.type === 'hit').map((e) => e.id);
  assert.deepEqual(hits, [3, 4, 5]);
  assert.ok(race.karts[0].waveTime > 0);
  runSteps(race, 40);
  assert.equal(race.karts[0].waveTime, 0);
});

test('彈簧鞋：原地跳起來，空中跳過陷阱，還能做特技', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  give(race, 1, 'spring');
  assert.ok(k.vz > 0);
  runSteps(race, 12);
  assert.ok(k.hop > 30);
  race.traps.push({ kind: 'gum', x: k.x, y: k.y, z: k.z, owner: 9, age: 1 });
  setInput(race, 1, { drift: true });
  const ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'trick'));
  assert.equal(race.traps.length, 1);
  // 在空中再用一次不會往上疊
  const before = k.vz;
  give(race, 1, 'spring');
  assert.equal(k.vz, before);
  assert.equal(k.item, 'spring', '在空中不會浪費掉');
});

test('磁力繩：把自己拉向前一名，對方變慢；前面沒人就當小加速', () => {
  const race = lineUp(2, 25);
  const [a, b] = race.karts;
  a.speed = b.speed = CONFIG.maxSpeed;
  give(race, 1, 'magnet');
  assert.equal(a.pull.id, 2);
  for (let i = 0; i < 20; i++) {
    setInput(race, 1, { gas: true });
    setInput(race, 2, { gas: true });
    step(race);
  }
  assert.ok(a.speed > CONFIG.maxSpeed && b.speed < CONFIG.maxSpeed * 0.95);
  runSteps(race, 180);
  assert.equal(a.pull, null, '時間到或追上就放開');
  const solo = lineUp(1);
  give(solo, 1, 'magnet');
  assert.ok(solo.karts[0].boostTime > 0 && !solo.karts[0].pull);
});

test('彈力珠：直直飛、碰到路邊反彈，打到人就消失', () => {
  const race = lineUp(1);
  race.karts[0].angle += 0.9;
  give(race, 1, 'marbles');
  const start = race.orbs[0].angle;
  let bounced = 0;
  let last = start;
  for (let i = 0; i < 150 && race.orbs.length; i++) {
    step(race);
    const o = race.orbs[0];
    if (!o) break;
    if (Math.abs(angleDiff(last, o.angle)) > 0.05) bounced++;
    last = o.angle;
    assert.ok(nearestOnTrack(race.track, o.x, o.y).dist < race.track.width / 2 + 25, '不會飛出賽道');
  }
  assert.ok(bounced >= 1);
  runSteps(race, CONFIG.marbleLife * 60);
  assert.equal(race.orbs.length, 0);

  const duel = lineUp(2, 12);
  give(duel, 1, 'marbles');
  assert.ok(runSteps(duel, 40).some((e) => e.type === 'hit' && e.id === 2 && e.cause === 'marble'));
  assert.equal(duel.orbs.length, 0);
});

test('迴旋飛盤：飛出去打到人之後繼續飛，最後回到主人手上', () => {
  const race = lineUp(3, 10);
  give(race, 1, 'disc');
  const ev = runSteps(race, CONFIG.discLife * 60);
  assert.deepEqual(ev.filter((e) => e.type === 'hit').map((e) => e.id).sort(), [2, 3]);
  assert.equal(race.orbs.length, 0);
  assert.equal(race.karts[0].spinTime, 0);
});

test('彗星：跳過中間的人，只對第一名爆炸；領先者換人就改追新的', () => {
  const race = lineUp(3, 22);
  give(race, 1, 'comet');
  assert.equal(race.orbs[0].target, 3);
  const ev = runSteps(race, 240);
  assert.deepEqual(ev.filter((e) => e.type === 'hit').map((e) => e.id), [3]);
  assert.ok(ev.some((e) => e.type === 'blast' && e.id === 3));

  const swap = lineUp(3, 40);
  give(swap, 1, 'comet');
  swap.karts[2].finished = true;
  step(swap);
  assert.equal(swap.orbs[0].target, 2);
});

test('極光斗篷：無敵又比較快，撞到的人打轉', () => {
  const race = lineUp(2, 3);
  const [a, b] = race.karts;
  a.spinTime = 1;
  give(race, 1, 'cloak');
  assert.equal(a.spinTime, 0, '馬上解除打轉');
  b.x = a.x + 10;
  b.y = a.y;
  race.traps.push({ kind: 'gum', x: a.x, y: a.y, z: a.z, owner: 9, age: 1 });
  const ev = runSteps(race, 1);
  assert.deepEqual(ev.filter((e) => e.type === 'hit').map((e) => [e.id, e.cause]), [[2, 'ram']]);
  runSteps(race, CONFIG.cloakTime * 60 + 2);
  assert.equal(a.cloakTime, 0);
});

test('自動領航機：不用按按鈕也會沿著賽道高速前進', () => {
  for (const track of TRACKS) {
    const race = lineUp(1, 8, track);
    const k = race.karts[0];
    give(race, 1, 'pilot');
    const from = k.progress;
    let off = 0;
    for (let i = 0; i < CONFIG.pilotTime * 60; i++) {
      step(race);
      if (k.offroad) off++;
    }
    assert.ok(k.progress - from > 100, `${track.id} 只前進 ${k.progress - from}`);
    assert.ok(off < 12, `${track.id} 開到草地 ${off} 步`);
    assert.ok(k.pilotTime < 1e-6);
  }
});

test('雷雨雲：排在前面的人變慢，護盾會被消耗，無敵的人不受影響', () => {
  const race = lineUp(5, 20);
  race.karts[2].shieldTime = 5;
  race.karts[3].cloakTime = 5;
  // 3 號（中間）使用：前面有 4、5 號
  const ev = give(race, 3, 'storm');
  assert.deepEqual(race.karts.map((k) => k.stormTime > 0), [false, false, false, false, true]);
  assert.ok(ev.some((e) => e.type === 'storm' && e.id === 5));
  const wet = race.karts[4];
  wet.speed = CONFIG.maxSpeed;
  runSteps(race, 60);
  assert.ok(wet.speed <= CONFIG.maxSpeed * CONFIG.stormSlow + 1);
  const guard = lineUp(2);
  guard.karts[1].shieldTime = 5;
  assert.ok(give(guard, 1, 'storm').some((e) => e.type === 'block'));
  assert.equal(guard.karts[1].stormTime, 0);
});

test('重的車推開輕的車', () => {
  const race = lineUp(2);
  const [a, b] = race.karts;
  a.cfg = { ...a.cfg, mass: 1.4 };
  b.cfg = { ...b.cfg, mass: 0.7 };
  Object.assign(b, { x: a.x + 10, y: a.y });
  const [ax, bx] = [a.x, b.x];
  step(race);
  assert.ok(Math.abs(b.x - bx) > Math.abs(a.x - ax) * 1.8);
});

test('空中下墜的重力倍率越小，飛得越久', () => {
  const fly = (airFall) => {
    const race = lineUp(1);
    const k = race.karts[0];
    k.cfg = { ...k.cfg, airFall };
    give(race, 1, 'spring');
    let n = 0;
    while ((k.hop > 0 || k.vz > 0) && n < 600) {
      step(race);
      n++;
    }
    return n;
  };
  assert.ok(fly(0.3) > fly(0.45) * 1.08);
  assert.ok(fly(0.45) > fly(1) * 1.15);
});

test('50cc、150cc、300cc：越快圈速越短，電腦都能跑完而且大多在路上', () => {
  const lap = (cc, track) => {
    const race = createRace({ track, players: P(4, true), laps: 1, cc, seed: 5 });
    let off = 0;
    let n = 0;
    while (!race.ended && race.time < 200) {
      step(race);
      for (const k of race.karts) if (!k.finished) { n++; off += k.offroad; }
    }
    assert.ok(race.karts.every((k) => k.finished), `${cc} ${track.id} 沒跑完`);
    assert.ok(off / n < 0.15, `${cc} ${track.id} 草地 ${off / n}`);
    return Math.min(...race.karts.map((k) => k.finishTime));
  };
  for (const track of TRACKS) {
    const [slow, base, fast] = [50, 150, 300].map((cc) => lap(cc, track));
    assert.ok(slow > base * 1.2 && base > fast * 1.12, `${track.id} ${slow} ${base} ${fast}`);
  }
  assert.equal(createRace({ track: TRACKS[0], players: P(1) }).cfg.maxSpeed, CONFIG.maxSpeed, '150cc 就是原本的速度');
});

test('彗星不會打到發射的人：自己是第一名就變成小加速，途中變第一名就消失', () => {
  const solo = lineUp(1);
  give(solo, 1, 'comet');
  assert.equal(solo.orbs.length, 0);
  assert.ok(solo.karts[0].boostTime > 0);
  assert.ok(!runSteps(solo, 60).some((e) => e.type === 'hit'));

  const race = lineUp(2, 60);
  give(race, 1, 'comet');
  assert.equal(race.orbs.length, 1);
  race.karts[0].progress += 200;
  assert.ok(!runSteps(race, 30).some((e) => e.type === 'hit'));
  assert.equal(race.orbs.length, 0);
});

test('影響全場的道具抽到當下就冷卻，不會好幾個人同時握著', () => {
  const race = lineUp(8, 20);
  race.rng = () => 0.9999999; // 一定抽到清單最後一個能抽的
  for (const k of race.karts) k.rolling = 0.001;
  step(race);
  const held = race.karts.map((k) => k.item);
  assert.equal(held.filter((i) => i === 'storm').length, 1);
  assert.ok(race.cooldown.storm > race.time);
});

test('磁力繩拖不動無敵或自動領航中的車', () => {
  for (const key of ['cloakTime', 'pilotTime']) {
    const race = lineUp(2, 40);
    const [, b] = race.karts;
    b[key] = 5;
    b.speed = CONFIG.maxSpeed * 1.1;
    race.karts[0].pull = { id: 2, time: 1 };
    setInput(race, 2, { gas: true });
    runSteps(race, 5);
    assert.ok(b.speed > CONFIG.maxSpeed, key);
  }
});

test('被放回賽道時，多算的距離會扣掉', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  const { track } = race;
  k.lastGood = { x: track.pts[190].x, y: track.pts[190].y, seg: 190 };
  k.x += track.pts[200].nx * track.width * 1.5;
  k.y += track.pts[200].ny * track.width * 1.5;
  assert.ok(runSteps(race, 1).some((e) => e.type === 'respawn'));
  assert.equal(k.seg, 190);
  assert.equal(k.progress, 190);
});

test('衝過終點就收掉加速、無敵和領航', () => {
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), laps: 1, seed: 1 });
  race.phase = 'race';
  const k = race.karts[0];
  const p = track.pts[track.n - 1];
  Object.assign(k, { x: p.x, y: p.y, z: p.z, seg: track.n - 1, angle: p.angle, moveAngle: p.angle, speed: 300, progress: track.n - 1, boostTime: 3, cloakTime: 3, pilotTime: 3 });
  assert.ok(runSteps(race, 20).some((e) => e.type === 'finish' && e.id === 1));
  assert.deepEqual([k.boostTime, k.cloakTime, k.pilotTime], [0, 0, 0]);
});

test('陷阱和飛行道具有數量上限；50cc 的最後倒數比較長', () => {
  const race = lineUp(1);
  for (let i = 0; i < 60; i++) {
    give(race, 1, 'gum');
    give(race, 1, 'marbles');
  }
  assert.equal(race.traps.length, CONFIG.maxTraps);
  assert.equal(race.orbs.length, CONFIG.maxOrbs);
  const grace = (cc) => createRace({ track: TRACKS[0], players: P(1), cc }).cfg.finishGrace;
  assert.ok(grace(50) > 40);
  assert.equal(grace(150), CONFIG.finishGrace);
  assert.equal(grace(300), CONFIG.finishGrace);
});
