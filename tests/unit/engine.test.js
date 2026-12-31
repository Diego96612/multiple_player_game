import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barriers } from '../../public/games/kart/terrain.js';
import { CHARACTERS, PARTS, DEFAULT_LOADOUT } from '../../public/games/kart/loadout.js';
import { TRACKS, TRACK_DEFS, getTrack, nearestOnTrack, buildTrack, SAMPLE_SPACING, WORLD, PAD } from '../../public/games/kart/tracks.js';
import { coinSegs, extremeLoadouts, jumpZones, layoutProblems } from './layout-rules.js';
import {
  BOX_ROW, makeBoxes,
  CONFIG, ITEMS, makeRng, angleDiff, pickItem, gridSlot, createRace, step, setInput, useItem,
  setConnected, standings, results, getKart, addLateKart, finishRace, botThink, jumpFlight,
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

test('轉彎時按煞車就是甩尾：煞車和甩尾一起按，可以甩尾就照甩尾走、不減速，油門照常；放開才結束', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  k.speed = CONFIG.maxSpeed * 0.9;
  setInput(race, 1, { gas: true, brake: true, drift: true, steer: 1 });
  const ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'drift'));
  assert.equal(k.drifting, 1);
  assert.ok(k.speed >= CONFIG.maxSpeed * 0.9, '開始甩尾那一步不減速，油門照常');
  for (let i = 0; i < 20; i++) {
    const before = k.speed;
    step(race);
    assert.ok(k.speed >= before - 1e-9 || k.speed >= CONFIG.maxSpeed - 1e-9, '甩尾中不減速');
  }
  // 甩尾中方向放回中間也照甩尾走（手機只有放開煞車才結束）
  setInput(race, 1, { gas: true, brake: true, drift: true, steer: 0 });
  const before = k.speed;
  runSteps(race, 5);
  assert.equal(k.drifting, 1);
  assert.ok(k.speed >= before - 1e-9);
  k.driftTime = CONFIG.driftLevel2 + 0.1;
  setInput(race, 1, { gas: true, steer: 1 });
  assert.ok(runSteps(race, 1).some((e) => e.type === 'boost' && e.level === 2), '放開煞車才結束，照樣有甩尾加速');
});

test('轉彎時按煞車就是甩尾：太慢或在草地上不能甩尾，就當煞車；只按煞車沒轉彎照舊是煞車', () => {
  const brakes = (setup, input) => {
    const race = lineUp(1);
    const k = race.karts[0];
    setup(k);
    const before = k.speed;
    setInput(race, 1, { gas: true, ...input });
    const ev = step(race);
    return { slowed: k.speed < before - CONFIG.brakeDecel / 60 * 0.9, drift: ev.some((e) => e.type === 'drift') };
  };
  const both = { brake: true, drift: true, steer: 1 };
  assert.deepEqual(brakes((k) => (k.speed = CONFIG.driftMinSpeed * 0.8), both), { slowed: true, drift: false }, '太慢');
  assert.deepEqual(brakes((k) => Object.assign(k, { speed: CONFIG.maxSpeed * 0.9, offroad: true }), both), { slowed: true, drift: false }, '草地上');
  assert.deepEqual(brakes((k) => (k.speed = CONFIG.maxSpeed * 0.9), { brake: true }), { slowed: true, drift: false }, '只按煞車');
  assert.deepEqual(brakes((k) => (k.speed = CONFIG.maxSpeed * 0.9), { brake: true, steer: 1 }), { slowed: true, drift: false }, '電腦版：轉彎按煞車但沒按甩尾鍵');
  assert.deepEqual(brakes((k) => (k.speed = CONFIG.maxSpeed * 0.9), { drift: true, steer: 0.1 }), { slowed: false, drift: false }, '方向太小不甩尾也不煞車');
});

test('空中按煞車也算特技，落地有加速，空中不會因為煞車掉速度', () => {
  for (const input of [{ brake: true }, { brake: true, drift: true, steer: 1 }]) {
    const race = lineUp(1);
    const k = race.karts[0];
    const { x, y } = k;
    Object.assign(k, { speed: CONFIG.maxSpeed, hop: 1, vz: 200 });
    setInput(race, 1, { gas: true, ...input });
    const ev = [];
    for (let i = 0; i < 120 && (k.hop > 0 || k.vz > 0); i++) {
      Object.assign(k, { x, y }); // 只看速度，不要飛去撞護欄
      ev.push(...step(race));
      if (k.hop > 0) assert.ok(k.speed >= CONFIG.maxSpeed - 1e-6, '空中不減速');
    }
    assert.ok(ev.some((e) => e.type === 'trick'), JSON.stringify(input));
    assert.ok(ev.some((e) => e.type === 'boost' && e.level === 1), '落地加速');
  }
});

test('電腦玩家要煞車時不送甩尾，煞車才煞得住', () => {
  const race = createRace({ track: TRACKS[0], players: P(1, true), seed: 1 });
  skipCountdown(race);
  runSteps(race, 200); // 先開一段，車頭大致朝著要去的方向
  const k = race.karts[0];
  k.botBrain.skill = 1;
  k.angle += 2; // 方向差很多
  k.speed = 250;
  botThink(race, k);
  assert.equal(k.input.brake, true);
  assert.equal(k.input.drift, false);
  // 不用煞車的急彎照樣會甩尾
  k.angle -= 1.2; // 差約 0.8 弧度
  botThink(race, k);
  assert.equal(k.input.brake, false);
  assert.equal(k.input.drift, true);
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

test('全部電腦玩家都能在每條賽道、每個種子跑完 3 圈（用遊戲真正的倒數時間）', () => {
  assert.equal(CONFIG.finishGrace, 60);
  for (const track of TRACKS) {
    for (const seed of [11, 12, 13]) {
      const race = createRace({ track, players: P(8, true), laps: 3, seed });
      const ev = runSteps(race, 60 * 420);
      assert.ok(race.ended, `${track.id} ${seed} 沒結束`);
      const res = results(race);
      assert.equal(res.filter((r) => r.finished).length, 8, `${track.id} ${seed} 有車沒跑完`);
      assert.equal(ev.filter((e) => e.type === 'finish').length, 8);
      assert.ok(ev.some((e) => e.type === 'lap' && e.lap === 3));
      assert.deepEqual(res.map((r) => r.place), [1, 2, 3, 4, 5, 6, 7, 8]);
      for (let i = 1; i < res.length; i++) assert.ok(res[i].time >= res[i - 1].time);
    }
  }
});

test('暈眩中不能用道具，道具留在手上；電腦玩家也不會用', () => {
  const race = lineUp(2, 8);
  const [a] = race.karts;
  a.item = 'rocket';
  a.spinTime = 1;
  assert.deepEqual(useItem(race, 1), []);
  assert.equal(a.item, 'rocket');
  assert.equal(a.boostTime, 0);
  a.bot = true;
  let used = false;
  for (let i = 0; i < 600; i++) used = botThink(race, a) || used;
  assert.equal(used, false, '暈眩中電腦不用道具');
  a.spinTime = 0;
  assert.ok(useItem(race, 1).some((e) => e.type === 'use'));
  assert.equal(a.item, null);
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
  // 路加寬後起跑格會偏離中線，電腦車的目標車道又是隨機的，這裡先把車和目標都放回中線，才測得到「正對反方向」
  const q = race.track.pts[k.seg];
  Object.assign(k, { x: q.x, y: q.y, angle: q.angle + Math.PI, speed: 0 }); // 轉向反方向
  k.botBrain = { lane: 0, itemDelay: 9, hold: 0, skill: 1 };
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

test('轉向比試玩前慢約 15%：方向盤打到底約 1/3 秒，全速按住 1 秒轉 50～65 度（原本約 73 度）', () => {
  assert.ok(Math.abs(1 / CONFIG.steerIn - 1 / 3) < 0.04, `打到底要 ${1 / CONFIG.steerIn} 秒`);
  const race = createRace({ track: TRACKS[0], players: P(1), seed: 1 });
  race.phase = 'race';
  const k = race.karts[0];
  const p = race.track.pts[60];
  Object.assign(k, { angle: 0, moveAngle: 0, speed: CONFIG.maxSpeed });
  for (let i = 0; i < 60; i++) {
    setInput(race, 1, { gas: true, steer: 1 });
    Object.assign(k, { x: p.x, y: p.y, seg: 60 }); // 只量轉向，不要撞到護欄
    step(race);
  }
  const deg = (k.angle * 180) / Math.PI;
  assert.ok(deg > 50 && deg < 65, `轉了 ${deg} 度`);
});

/** 每張地圖最急的彎：前後各 12 個取樣點的轉角換算半徑，取最小的 */
const tightest = (track) => {
  let best = { r: Infinity, seg: 0 };
  for (let i = 0; i < track.n; i++) {
    const turn = Math.abs(angleDiff(track.pts[(i - 12 + track.n) % track.n].angle, track.pts[(i + 12) % track.n].angle));
    const r = (24 * track.spacing) / Math.max(turn, 1e-6);
    if (r < best.r) best = { r, seg: i };
  }
  return best;
};

/** 玩家開法：油門按到底，朝中心線前方的點打方向；drift 時轉得大就按煞車（手機會同時送甩尾），甩尾中方向還朝同一邊就一直按著 */
const throughCorner = (track, cc, loadout, drift) => {
  const race = createRace({ track, players: [{ ...P(1)[0], loadout }], cc, seed: 1 });
  race.phase = 'race';
  race.boxes = [];
  race.coins = [];
  const k = race.karts[0];
  const walls = barriers(track);
  const s0 = (tightest(track).seg - 70 + track.n) % track.n;
  const p = track.pts[s0];
  Object.assign(k, { x: p.x, y: p.y, z: p.z, seg: s0, progress: s0, angle: p.angle, moveAngle: p.angle, lastX: p.x, lastY: p.y, speed: k.cfg.maxSpeed });
  let wall = 0;
  for (let f = 0; f < 60 * 6; f++) {
    const t = track.pts[(nearestOnTrack(track, k.x, k.y, k.seg, 12).seg + 14) % track.n];
    const steer = Math.max(-1, Math.min(1, angleDiff(k.angle, Math.atan2(t.y - k.y, t.x - k.x)) * 2.4));
    const hard = drift && (k.drifting ? steer * k.drifting > 0.2 : Math.abs(steer) > 0.6);
    setInput(race, 1, { steer, gas: true, brake: hard, drift: hard });
    if (step(race).some((e) => e.type === 'respawn')) wall += 100;
    const near = nearestOnTrack(track, k.x, k.y, k.seg, 12);
    const q = track.pts[near.seg];
    const side = (k.x - near.x) * q.nx + (k.y - near.y) * q.ny < 0 ? 0 : 1;
    if (near.dist >= walls[side][near.seg] - 12.5) wall++;
  }
  return wall;
};

test('轉彎變慢後，每張地圖最急的彎：三個 cc、最慢最快配備，甩尾或只打方向都不碰牆', () => {
  const bay = TRACKS.reduce((m, t) => (tightest(t).r < tightest(m).r ? t : m));
  assert.equal(bay.id, 'bay', '最急的彎在海灣');
  for (const track of TRACKS) {
    for (const cc of [50, 150, 300]) {
      for (const loadout of extremeLoadouts()) {
        assert.equal(throughCorner(track, cc, loadout, true), 0, `${track.id} ${cc}cc 甩尾`);
        assert.equal(throughCorner(track, cc, loadout, false), 0, `${track.id} ${cc}cc 不甩尾`);
      }
    }
  }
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
  const fly = (drift, speed = CONFIG.maxSpeed, jump = 0) => {
    const { race, k } = soloAt(track, track.jumps[jump].seg - 4, { speed });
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
  // 跳台前面緊貼著一塊加速板，車身一開始就踩在上面（level 0），這裡只看特技落地的加速（level 1）
  assert.ok(stunt.ev.findIndex((e) => e.type === 'boost' && e.level === 1) > stunt.ev.findIndex((e) => e.type === 'trick'));
  // 太慢飛不起來（換一個後面沒有緊貼著加速板的跳台，車身才不會先踩到板子被加速）
  const bare = track.jumps.findIndex((j) => track.pads.every((p) => p.seg > j.seg || j.seg - p.seg > 15));
  assert.ok(bare >= 0);
  assert.ok(!fly(false, 90, bare).ev.some((e) => e.type === 'jump'), '太慢飛不起來');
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
  race.traps.push({ kind: 'banana', x: a.x, y: a.y, z: a.z + 96, owner: 9, age: 1 });
  step(race);
  assert.equal(race.traps.length, 1, '上層的香蕉皮踩不到下層');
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
const give = (race, id, item) => {
  const k = race.karts.find((o) => o.id === id);
  k.item = item;
  return useItem(race, id);
};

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
  hit.traps.push({ kind: 'banana', x: hit.karts[1].x, y: hit.karts[1].y, z: hit.karts[1].z, owner: 9, age: 1 });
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
    Object.assign(k, { hop: 0.1, vz: CONFIG.jumpLift }); // 跟跳台一樣的起跳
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

test('衝過終點就收掉加速和磁力繩', () => {
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), laps: 1, seed: 1 });
  race.phase = 'race';
  const k = race.karts[0];
  const p = track.pts[track.n - 1];
  Object.assign(k, { x: p.x, y: p.y, z: p.z, seg: track.n - 1, angle: p.angle, moveAngle: p.angle, speed: 300, progress: track.n - 1, boostTime: 3, magnetTime: 3 });
  assert.ok(runSteps(race, 20).some((e) => e.type === 'finish' && e.id === 1));
  assert.deepEqual([k.boostTime, k.magnetTime], [0, 0]);
});


// ---------------------------------------------------------------------------
// 道具改版：六種道具（渦輪火箭、磁力繩、烏龜殼、震波鼓、香蕉皮、護盾泡泡）
// ---------------------------------------------------------------------------

/** 把車直接放在賽道上某一點（lane 是往側邊偏多遠），速度歸零 */
const put = (race, k, seg, lane = 0) => {
  const p = race.track.pts[((seg % race.track.n) + race.track.n) % race.track.n];
  const s = ((seg % race.track.n) + race.track.n) % race.track.n;
  Object.assign(k, {
    x: p.x + p.nx * lane, y: p.y + p.ny * lane, z: p.z, seg: s, t: 0, angle: p.angle, moveAngle: p.angle,
    progress: seg, speed: 0, hop: 0, vz: 0, lastGood: { x: p.x, y: p.y, seg: s },
  });
};

test('七種道具（多了食人花），每種都有名稱、圖示、說明，設定值也只留還在用的', () => {
  assert.deepEqual(Object.keys(ITEMS).sort(), ['banana', 'drum', 'flytrap', 'magnet', 'rocket', 'shield', 'turtle']);
  for (const [id, it] of Object.entries(ITEMS)) {
    assert.ok(it.name && it.icon && it.desc, id);
    assert.equal(it.weight.length, 3);
    assert.ok(!('count' in it) && !('global' in it), `${id} 不該再有次數或全場旗標`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(ITEMS).map(([id, it]) => [id, it.weight])), {
    rocket: [10, 26, 40], magnet: [6, 10, 10], turtle: [5, 8, 12], drum: [9, 11, 7], banana: [40, 23, 9], shield: [20, 10, 8], flytrap: [10, 12, 14],
  });
  for (const key of ['globalCooldown', 'slipTime', 'slipGrip', 'drumTargets', 'springLift', 'cloakTime', 'pilotTime', 'stormTime', 'orbSpeed', 'orbLife', 'marbleSpeed', 'discSpeed', 'cometSpeed', 'turtlePast', 'padSize', 'turtleSpread']) {
    assert.ok(!(key in CONFIG), `${key} 應該刪掉`);
  }
  const race = createRace({ track: TRACKS[0], players: P(2) });
  assert.ok(!('cooldown' in race));
  for (const k of race.karts) for (const key of ['spare', 'count', 'rollQueue', 'rolling', 'pull', 'cloakTime', 'pilotTime', 'stormTime', 'slipTime']) assert.ok(!(key in k), `${key} 應該刪掉`);
});

test('道具機率：落後越多越容易拿到追趕道具，領先的多半拿到防守道具', () => {
  const rng = makeRng(3);
  const N = 20000;
  const count = (place, total) => {
    const c = Object.fromEntries(Object.keys(ITEMS).map((id) => [id, 0]));
    for (let i = 0; i < N; i++) c[pickItem(place, total, rng)]++;
    return c;
  };
  const first = count(0, 10);
  const mid = count(5, 10);
  const last = count(9, 10);
  for (const id of ['rocket', 'turtle', 'magnet']) assert.ok(last[id] > mid[id] * 0.9 && last[id] > first[id] * 1.5, `${id} 越後面越容易抽到`);
  for (const id of ['banana', 'shield']) assert.ok(first[id] > mid[id] && mid[id] > last[id] && first[id] > last[id] * 2, `${id} 越前面越容易抽到`);
  for (const id of Object.keys(ITEMS)) assert.ok(first[id] + mid[id] + last[id] > 0, `${id} 永遠抽不到`);
  // 抽到的比例要跟 weight 一致
  for (const [zone, got] of [[0, first], [1, mid], [2, last]]) {
    const sum = Object.values(ITEMS).reduce((s, it) => s + it.weight[zone], 0);
    for (const [id, it] of Object.entries(ITEMS)) assert.ok(Math.abs(got[id] / N - it.weight[zone] / sum) < 0.015, `${id} 區段 ${zone}`);
  }
  assert.ok(ITEMS[pickItem(0, 1, () => 0)] && ITEMS[pickItem(0, 1, () => 0.9999999)]);
});

test('道具兩格：手上一格、備用一格，抽的時候也佔一格；兩格都滿了經過道具箱不會再抽，箱子留著', () => {
  assert.equal(CONFIG.itemSlots, 2);
  const race = lineUp(1);
  const k = race.karts[0];
  const roll = Math.ceil(CONFIG.itemRollTime * 60) + 2;
  let row = 0;
  const box = () => ({ x: k.x, y: k.y, z: k.z, row: row++, active: true, respawn: 0 }); // 每個都是不同排
  // 第一個箱子進手上
  const first = box();
  race.boxes = [first];
  let ev = runSteps(race, roll);
  assert.equal(ev.filter((e) => e.type === 'roll').length, 1);
  assert.ok(ITEMS[k.item] && k.next === null);
  // 手上有了，第二個箱子進備用格
  const second = box();
  race.boxes = [second];
  ev = runSteps(race, 1);
  assert.equal(ev.filter((e) => e.type === 'roll').length, 1);
  assert.deepEqual(k.rolls.length, 1);
  // 正在抽的那一個也算一格：再經過箱子不會抽，箱子留著
  const third = box();
  race.boxes = [third];
  assert.equal(runSteps(race, 3).filter((e) => e.type === 'roll').length, 0);
  assert.equal(third.active, true);
  runSteps(race, roll);
  assert.ok(ITEMS[k.item] && ITEMS[k.next], '兩格都有道具');
  // 兩格都滿：箱子不動
  Object.assign(third, { active: true, respawn: 0 });
  assert.equal(runSteps(race, 5).filter((e) => e.type === 'roll').length, 0);
  assert.equal(third.active, true);
  assert.equal(k.rolls.length, 0);
  // 用掉手上的，備用的遞補上來，又空出一格
  const hand = k.item;
  const spare = k.next;
  assert.ok(useItem(race, 1).some((e) => e.type === 'use' && e.item === hand));
  assert.equal(k.item, spare);
  assert.equal(k.next, null);
  assert.equal(runSteps(race, 1).filter((e) => e.type === 'roll').length, 1);
  assert.equal(third.active, false);
});

/** 在 k 前方 ahead 個賽道點擺一排道具箱（和真的地圖一樣用 makeBoxes 排），k 偏離中心線 lane */
const boxRowAhead = (race, k, ahead, lane) => {
  const { track } = race;
  race.boxes = makeBoxes({ ...track, boxes: [(k.seg + ahead + 0.5) / track.n] });
  put(race, k, k.seg, lane);
  return race.boxes;
};
const gap = (track) => track.width / 3.8; // 同一排相鄰兩個箱子的間距

test('一個道具箱一個道具：車身同時碰到同一排兩個箱子，只拿離車子中心最近的，另一個留給別人', () => {
  const race = lineUp(2);
  const [a, b] = race.karts;
  const boxes = boxRowAhead(race, a, 0, 3); // 夾在中間兩個箱子之間，偏一邊一點
  const near = boxes.reduce((m, o) => (Math.hypot(o.x - a.x, o.y - a.y) < Math.hypot(m.x - a.x, m.y - a.y) ? o : m));
  const other = boxes.find((o) => o !== near && Math.hypot(o.x - a.x, o.y - a.y) < CONFIG.hullWidth / 2 + CONFIG.boxRadius);
  assert.ok(other, '另一個箱子也碰得到');
  let ev = runSteps(race, 1);
  assert.equal(ev.filter((e) => e.type === 'roll').length, 1, '兩格都空也只拿一個');
  assert.equal(near.active, false);
  assert.equal(other.active, true, '另一個留在原地');
  // 停在原地等抽完，車身一直碰著那一排，也不會再拿
  ev = runSteps(race, Math.ceil(CONFIG.itemRollTime * 60) + 2);
  assert.equal(ev.filter((e) => e.type === 'roll').length, 0);
  assert.ok(ITEMS[a.item] && a.next === null);
  // 別人開過來拿得到留下的那個
  Object.assign(b, { x: other.x, y: other.y, z: other.z, seg: a.seg, progress: a.progress, angle: a.angle, moveAngle: a.angle });
  ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'roll' && e.id === 2));
  assert.equal(other.active, false);
});

test('一個道具箱一個道具：開過同一排的過程中後面才碰到第二個也不拿，離開那一排才算下一次', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  const g = gap(race.track);
  const boxes = boxRowAhead(race, k, 0, -g / 2); // 正對第二個箱子
  const p = race.track.pts[k.seg];
  const slide = (dx) => Object.assign(k, { x: k.x + p.nx * dx, y: k.y + p.ny * dx });
  assert.equal(runSteps(race, 1).filter((e) => e.type === 'roll').length, 1);
  // 在這一排裡一路往旁邊滑過另外三個箱子，每一步都碰得到箱子
  let rolls = 0;
  for (let moved = 0; moved < g * 2; moved += 4) {
    slide(4);
    rolls += runSteps(race, 1).filter((e) => e.type === 'roll').length;
  }
  assert.equal(rolls, 0, '同一排不會拿第二個');
  assert.equal(boxes.filter((o) => o.active).length, BOX_ROW - 1);
  // 往前離開那一排，再回來就算下一次（兩格還有一格空）
  const fwd = (d) => Object.assign(k, { x: k.x + Math.cos(k.angle) * d, y: k.y + Math.sin(k.angle) * d });
  fwd(CONFIG.hullLength / 2 + CONFIG.boxRadius + 2);
  assert.equal(runSteps(race, 1).filter((e) => e.type === 'roll').length, 0);
  fwd(-(CONFIG.hullLength / 2 + CONFIG.boxRadius + 2));
  assert.equal(runSteps(race, 1).filter((e) => e.type === 'roll').length, 1, '離開再回來可以拿');
});

test('一個道具箱一個道具：高速或掉幀一步跨過整排，也只拿一個，拿的是第一次碰到時最近的那個', () => {
  const ahead = CONFIG.hullLength / 2 + CONFIG.boxRadius + 2; // 退到剛好還沒碰到的地方
  for (const [dt, speed, cross] of [[1 / 60, CONFIG.maxSpeed * 1.6], [1 / 8, CONFIG.maxSpeed], [1 / 4, CONFIG.maxSpeed * 2, true]]) {
    const race = lineUp(1);
    const k = race.karts[0];
    const boxes = boxRowAhead(race, k, 0, 3);
    Object.assign(k, { x: k.x - Math.cos(k.angle) * ahead, y: k.y - Math.sin(k.angle) * ahead, speed });
    setInput(race, 1, { gas: true });
    const near = boxes.reduce((m, o) => (Math.hypot(o.x - k.x, o.y - k.y) < Math.hypot(m.x - k.x, m.y - k.y) ? o : m));
    let rolls = 0;
    let jump = 0; // 拿到的那一步走了多遠
    for (let t = 0; t < CONFIG.boxRespawn - 0.5; t += dt) { // 箱子重新出現之前就看結果
      const [x0, y0] = [k.x, k.y];
      const got = step(race, dt).filter((e) => e.type === 'roll').length;
      if (got) jump = Math.hypot(k.x - x0, k.y - y0);
      rolls += got;
    }
    assert.equal(rolls, 1, `每步 ${dt} 秒`);
    assert.equal(near.active, false, `每步 ${dt} 秒拿最近的`);
    if (cross) assert.ok(jump > ahead * 2, '這一步從排前跨到排後');
  }
});

test('道具兩格：不同排的箱子才會各拿一個，兩格可以是一樣的道具', () => {
  const same = lineUp(1);
  same.rng = () => 0;
  const s = same.karts[0];
  same.boxes = [0, 1].map((row) => ({ x: s.x, y: s.y, z: s.z, row, active: true, respawn: 0 }));
  const ev = runSteps(same, Math.ceil(CONFIG.itemRollTime * 60) + 3);
  assert.equal(ev.filter((e) => e.type === 'roll').length, 2);
  assert.ok(s.item && s.item === s.next);
});

test('道具兩格：手上的用掉時備用的遞補；抽到的先補手上；暈眩中兩格都留著', () => {
  const race = lineUp(2, 40);
  const [a] = race.karts;
  Object.assign(a, { item: 'shield', next: 'banana' });
  useItem(race, 1);
  assert.deepEqual([a.item, a.next], ['banana', null]);
  useItem(race, 1);
  assert.deepEqual([a.item, a.next], [null, null]);
  assert.deepEqual(useItem(race, 1), [], '兩格都空就不做事');
  // 手上有一個、備用正在抽，這時用掉手上的：抽完直接到手上
  Object.assign(a, { item: 'magnet', rolls: [0.3] });
  useItem(race, 1);
  assert.equal(a.item, null);
  const got = runSteps(race, 30).find((e) => e.type === 'item' && e.id === 1);
  assert.ok(got && a.item === got.item && a.next === null);
  // 暈眩：不能用，兩格都留著，也不會互換
  Object.assign(a, { item: 'rocket', next: 'turtle', spinTime: 1 });
  assert.deepEqual(useItem(race, 1), []);
  assert.deepEqual([a.item, a.next], ['rocket', 'turtle']);
  a.spinTime = 0;
  useItem(race, 1);
  assert.deepEqual([a.item, a.next], ['turtle', null]);
});

test('道具箱都是普通箱，沒有雙道具箱', () => {
  for (const track of TRACKS) {
    const race = createRace({ track, players: P(1) });
    assert.equal(race.boxes.length, track.boxes.length * BOX_ROW);
    // 同排的箱子邊轉邊擺也不可以互相穿插（邊長約 32，對角線 46）
    const row = race.boxes.slice(0, BOX_ROW);
    for (let i = 1; i < BOX_ROW; i++) assert.ok(Math.hypot(row[i].x - row[i - 1].x, row[i].y - row[i - 1].y) > 46, `${track.id} 箱子太擠`);
    assert.ok(race.boxes.every((b) => !('twin' in b)));
  }
});

test('渦輪火箭：立刻衝刺', () => {
  const race = lineUp(2);
  const [a] = race.karts;
  const ev = give(race, 1, 'rocket');
  assert.ok(ev.some((e) => e.type === 'use' && e.item === 'rocket'));
  assert.ok(a.boostTime > 0 && a.speed >= CONFIG.maxSpeed);
  assert.equal(a.item, null);
  assert.deepEqual(useItem(race, 1), [], '沒道具時不做事');
  assert.deepEqual(useItem(race, 999), []);
});

test('暈眩：1.5 秒不能操控、車子打轉、速度大降、掉 3 片晶片；暈眩中再被打不重新計時也不再扣晶片', () => {
  assert.equal(CONFIG.spinTime, 1.5);
  assert.equal(CONFIG.coinLoss, 3);
  const race = lineUp(2, 40);
  const k = race.karts[1];
  k.coins = 6;
  k.speed = 250;
  race.traps.push({ kind: 'banana', x: k.x, y: k.y, z: k.z, owner: 9, age: 1 });
  const events = step(race);
  assert.ok(events.some((e) => e.type === 'hit' && e.id === 2 && e.cause === 'banana'));
  assert.ok(k.spinTime > CONFIG.spinTime - 0.05 && k.spinTime <= CONFIG.spinTime);
  assert.equal(k.coins, 3);
  assert.ok(k.speed < 100, '速度大降');
  // 不能操控：油門和轉向都沒用
  const a0 = k.angle;
  setInput(race, 2, { steer: 1, gas: true, drift: true });
  runSteps(race, 30);
  assert.equal(k.angle, a0);
  assert.ok(k.spinAngle > 0 && k.speed < 100);
  // 再被打：不重新計時、不再掉晶片
  const left = k.spinTime;
  race.traps.push({ kind: 'banana', x: k.x, y: k.y, z: k.z, owner: 9, age: 1 });
  const second = step(race);
  assert.ok(!second.some((e) => e.type === 'hit'));
  assert.ok(k.spinTime < left && k.coins === 3);
  // 剛好 spinTime 秒後恢復
  runSteps(race, Math.ceil(CONFIG.spinTime * 60));
  assert.equal(k.spinTime, 0);
  assert.equal(k.spinAngle, 0);
});

test('能量晶片：每片 +0.75% 極速，最多 8 片', () => {
  assert.equal(CONFIG.coinSpeed, 0.0075);
  assert.equal(CONFIG.coinMax, 8);
});

test('護盾泡泡：固定 3 秒，不受角色和配備影響，期間沒有 block 事件', () => {
  assert.equal(CONFIG.shieldTime, 3);
  for (const char of CHARACTERS.map((c) => c.id)) {
    for (const slot of ['body', 'engine', 'tyre']) {
      for (const opt of PARTS[slot]) {
        const loadout = { ...DEFAULT_LOADOUT, char, [slot]: opt.id };
        const race = createRace({ track: TRACKS[0], players: [{ id: 1, name: 'a', color: '#fff', loadout }], seed: 1 });
        assert.equal(race.karts[0].cfg.shieldTime, 3, `${char} ${slot} ${opt.id}`);
      }
    }
  }
  const race = lineUp(2, 40);
  const [a] = race.karts;
  give(race, 1, 'shield');
  assert.ok(Math.abs(a.shieldTime - 3) < 1e-9);
  const ev = runSteps(race, 179);
  assert.ok(a.shieldTime > 0);
  ev.push(...runSteps(race, 2));
  assert.equal(a.shieldTime, 0);
  assert.ok(!ev.some((e) => e.type === 'block'));
});

test('護盾泡泡：不受任何攻擊，龜殼和香蕉皮直接穿過去，不消失也不彈開，護盾不會破', () => {
  const race = lineUp(2, 40);
  const [a, b] = race.karts;
  b.shieldTime = 2.5;
  race.traps.push({ kind: 'banana', x: b.x, y: b.y, z: b.z, owner: 1, age: 1 });
  runSteps(race, 3);
  assert.equal(race.traps.length, 1, '香蕉皮留在原地');
  assert.equal(b.spinTime, 0);
  // 龜殼：放在護盾車身上
  give(race, 1, 'turtle');
  assert.equal(race.orbs.length, CONFIG.turtleCount);
  const shells = [...race.orbs];
  for (const o of race.orbs) Object.assign(o, { x: b.x, y: b.y, z: b.z, seg: b.seg, progress: b.progress, t: 0 });
  let ev = runSteps(race, 1);
  assert.equal(race.orbs.length, CONFIG.turtleCount, '龜殼穿過去，沒有消失');
  assert.ok(shells.every((o) => race.orbs.includes(o)));
  assert.equal(b.spinTime, 0);
  assert.ok(b.shieldTime > 0, '護盾沒有破');
  assert.ok(!ev.some((e) => e.type === 'hit' || e.type === 'block'));
  // 震波鼓
  Object.assign(a, { x: b.x + 20, y: b.y });
  ev = give(race, 1, 'drum');
  assert.ok(!ev.some((e) => e.type === 'hit' && e.id === 2));
  assert.equal(b.spinTime, 0);
  // 護盾結束後，同一個香蕉皮就踩得到
  race.orbs = [];
  runSteps(race, 160);
  assert.equal(b.shieldTime, 0);
  assert.equal(race.traps.length, 0, '護盾一結束就踩到了');
  assert.ok(b.spinTime > 0);
});

test('香蕉皮：丟在車後，踩到的人暈眩並消失；自己剛放的不會踩到自己', () => {
  const race = lineUp(2, 12);
  const [a, b] = race.karts;
  const ev = give(race, 2, 'banana');
  assert.ok(ev.some((e) => e.type === 'use' && e.item === 'banana'));
  const tr = race.traps[0];
  assert.equal(tr.kind, 'banana');
  const back = (tr.x - b.x) * Math.cos(b.angle) + (tr.y - b.y) * Math.sin(b.angle);
  assert.ok(back < -20, '丟在車後面');
  Object.assign(b, { x: tr.x, y: tr.y, speed: 0 });
  runSteps(race, 5);
  assert.equal(b.spinTime, 0, '剛放的不會黏到自己');
  assert.equal(race.traps.length, 1);
  // 還在空中飛（trapLand 秒內）：別人開到落點上也踩不到
  Object.assign(a, { x: tr.x, y: tr.y, speed: 0 });
  runSteps(race, Math.floor(CONFIG.trapLand * 60) - 6);
  assert.ok(tr.age < CONFIG.trapLand);
  assert.equal(a.spinTime, 0, '落地前不會害人踩到');
  assert.equal(race.traps.length, 1);
  // 落地了才踩到
  Object.assign(b, { x: tr.x + 200, y: tr.y });
  const hit = runSteps(race, 2);
  assert.ok(hit.some((e) => e.type === 'hit' && e.id === 1 && e.cause === 'banana'));
  assert.ok(a.spinTime > 0);
  assert.equal(race.traps.length, 0, '踩到就消失');
  // 時間到也會消失
  race.traps.push({ kind: 'banana', x: 10, y: 1790, owner: 1, age: CONFIG.trapLife });
  runSteps(race, 1);
  assert.equal(race.traps.length, 0);
});

test('震波鼓：以自己為中心 5 台車身長（280）內、同一層的車全部暈眩，沒有人數上限', () => {
  assert.equal(CONFIG.drumRange, 5 * 56);
  const race = lineUp(14, 2); // 每台隔 20，13 台都在 280 以內（最遠 260）
  race.karts[1].hop = 90; // 飛在空中算不同層
  race.karts[1].vz = 1;
  const hits = give(race, 1, 'drum').filter((e) => e.type === 'hit');
  assert.deepEqual(hits.map((e) => e.id).sort((x, y) => x - y), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  assert.ok(hits.every((e) => e.cause === 'drum'));
  assert.ok(race.karts.slice(2).every((k) => k.spinTime > 0));
  assert.equal(race.karts[0].spinTime, 0, '不會打到自己');
  assert.ok(race.karts[0].waveTime > 0);
  runSteps(race, Math.ceil(CONFIG.waveTime * 60) + 1);
  assert.equal(race.karts[0].waveTime, 0);
  // 範圍外的不受影響
  const far = lineUp(2, 40); // 隔 400
  assert.ok(!give(far, 1, 'drum').some((e) => e.type === 'hit'));
  const edge = lineUp(3, 1);
  const [c0, c1, c2] = edge.karts;
  const dir = [Math.cos(c0.angle), Math.sin(c0.angle)];
  Object.assign(c2, { x: c0.x + dir[0] * (CONFIG.drumRange - 5), y: c0.y + dir[1] * (CONFIG.drumRange - 5) });
  Object.assign(c1, { x: c0.x + dir[0] * (CONFIG.drumRange + 5), y: c0.y + dir[1] * (CONFIG.drumRange + 5) });
  const got = give(edge, 1, 'drum').filter((e) => e.type === 'hit').map((e) => e.id);
  assert.deepEqual(got, [3]);
});

test('烏龜殼：一次丟 1 顆，朝車頭正前方直線飛，不追蹤', () => {
  assert.equal(CONFIG.turtleCount, 1);
  const race = lineUp(2, 40);
  const [a] = race.karts;
  a.angle += 0.3; // 車頭和賽道切線不同向，龜殼也要照車頭，不會歪
  const ev = give(race, 1, 'turtle');
  assert.ok(ev.some((e) => e.type === 'use' && e.item === 'turtle'));
  assert.equal(race.orbs.length, 1);
  assert.equal(race.orbs[0].angle, a.angle);
  const [o] = race.orbs;
  assert.ok(Math.abs(angleDiff(a.angle, Math.atan2(o.y - a.y, o.x - a.x))) < 1e-9, '從車頭正前方丟出');
  assert.ok(race.orbs.every((o) => o.owner === 1 && o.kind === 'turtle'));
  // 對手在側邊，龜殼也不會轉過去追
  const p = race.track.pts[a.seg];
  Object.assign(race.karts[1], { x: a.x + p.nx * 90 + Math.cos(a.angle) * 150, y: a.y + p.ny * 90 + Math.sin(a.angle) * 150, speed: 0 });
  race.karts[1].shieldTime = 99;
  const before = race.orbs.map((o) => o.angle);
  runSteps(race, 10);
  race.orbs.forEach((o, i) => assert.ok(Math.abs(angleDiff(before[i], o.angle)) < 0.05, '沒有轉向'));
});

test('烏龜殼：每顆打中一個人就消失，被打中的人暈眩，不會打到丟的人自己', () => {
  const race = lineUp(3, 10);
  const [a, b, c] = race.karts;
  give(race, 1, 'turtle');
  const shells = [...race.orbs];
  // 龜殼放到 b 身上，b、c 重疊也只打一個人
  Object.assign(c, { x: b.x, y: b.y });
  const mid = shells.find((o) => Math.abs(angleDiff(a.angle, o.angle)) < 0.01);
  Object.assign(mid, { x: b.x, y: b.y, z: b.z, seg: b.seg, progress: b.progress, t: 0 });
  const ev = runSteps(race, 1);
  assert.equal(ev.filter((e) => e.type === 'hit' && e.cause === 'turtle').length, 1);
  assert.ok(!race.orbs.includes(mid), '打中就消失');
  assert.ok(b.spinTime > 0 || c.spinTime > 0);
  assert.equal(a.spinTime, 0);
  // 丟的人自己停在龜殼上也不會被打
  const one = lineUp(1);
  give(one, 1, 'turtle');
  for (const o of one.orbs) Object.assign(o, { x: one.karts[0].x, y: one.karts[0].y });
  assert.ok(!runSteps(one, 3).some((e) => e.type === 'hit'));
  assert.equal(one.karts[0].spinTime, 0);
});

test('烏龜殼：碰到路邊用賽道切線反射，不會飛出賽道，和切線夾角限制在 60 度內', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  const { track } = race;
  const half = track.width / 2;
  put(race, k, 90, half - 6);
  const p = track.pts[90];
  const side = Math.sign((k.x - p.x) * p.nx + (k.y - p.y) * p.ny);
  k.angle = p.angle + 0.8 * side; // 朝路外斜斜飛
  give(race, 1, 'turtle');
  const center = race.orbs.find((o) => Math.abs(angleDiff(k.angle, o.angle)) < 0.01);
  const rel = (o) => angleDiff(track.pts[o.seg].angle, o.angle);
  assert.ok(rel(center) * side > 0.5);
  let flipped = false;
  for (let i = 0; i < 90 && race.orbs.includes(center); i++) {
    step(race);
    const near = nearestOnTrack(track, center.x, center.y, center.seg, 14);
    assert.ok(near.dist < half + 25, '不會飛出賽道');
    assert.ok(Math.abs(rel(center)) <= CONFIG.turtleTilt + 1e-6, '夾角在 60 度內');
    if (rel(center) * side < -0.3) flipped = true;
  }
  assert.ok(flipped, '碰到路邊會反彈');
  assert.equal(Math.round(CONFIG.turtleTilt * 180 / Math.PI), 60);
});

test('烏龜殼：五張地圖、多個位置丟出去，一路沿賽道前進、不出界，在合理時間內消失', () => {
  for (const track of TRACKS) {
    const length = track.n * track.spacing;
    const bound = Math.ceil(((length * 1.2) / (CONFIG.maxSpeed * CONFIG.turtleSpeed * 0.5) + 5) * 60);
    for (const frac of [0.02, 0.27, 0.51, 0.78]) {
      for (const lane of [-0.4, 0, 0.4]) {
        for (const leaderAhead of [false, true]) {
          const seg = Math.floor(track.n * frac);
          const race = createRace({ track, players: P(2), seed: 1 });
          race.phase = 'race';
          const [a, b] = race.karts;
          race.coins = [];
          race.boxes = [];
          put(race, a, seg, lane * track.width);
          put(race, b, leaderAhead ? seg + 70 : seg - 70, 0);
          b.shieldTime = 999; // 龜殼穿過去，這裡只看飛行
          a.item = 'turtle';
          useItem(race, 1);
          const last = new Map(race.orbs.map((o) => [o, o.progress + o.t]));
          const lastSeg = new Map(race.orbs.map((o) => [o, o.seg]));
          let n = 0;
          while (race.orbs.length && n < bound) {
            step(race);
            n++;
            for (const o of race.orbs) {
              const near = nearestOnTrack(track, o.x, o.y, o.seg, 14);
              assert.ok(near.dist < track.width / 2 + 25, `${track.id} ${frac} 飛出賽道 ${near.dist}`);
              const pos = o.progress + o.t;
              assert.ok(pos >= last.get(o) - 0.6, `${track.id} ${frac} 倒退 ${last.get(o)} -> ${pos}`);
              last.set(o, pos);
              let jump = Math.abs(o.seg - lastSeg.get(o));
              jump = Math.min(jump, track.n - jump);
              assert.ok(jump <= 4, `${track.id} 一步跳了 ${jump} 格（不可跳到另一層）`);
              lastSeg.set(o, o.seg);
              assert.ok(Math.abs(angleDiff(track.pts[o.seg].angle, o.angle)) <= CONFIG.turtleTilt + 1e-6);
            }
          }
          assert.equal(race.orbs.length, 0, `${track.id} ${frac} ${lane} ${leaderAhead} 沒有消失`);
          assert.equal(a.spinTime, 0, '不會打到丟的人自己');
        }
      }
    }
  }
});

test('烏龜殼：追到第一名的平行位置沒打中就消失，同一排的第一名打得到', () => {
  const track = TRACKS[1];
  const reach = (CONFIG.kartRadius + CONFIG.turtleRadius) / track.spacing;
  const race = createRace({ track, players: P(2), seed: 1 });
  race.phase = 'race';
  const [a, b] = race.karts;
  put(race, a, 100);
  put(race, b, 160);
  b.shieldTime = 999; // 龜殼穿過去，只看什麼時候消失
  give(race, 1, 'turtle');
  let farthest = 0;
  for (let i = 0; i < 60 * 10 && race.orbs.length; i++) {
    step(race);
    for (const o of race.orbs) {
      farthest = Math.max(farthest, o.progress + o.t);
      assert.ok(o.progress + o.t <= b.progress + b.t + reach + 1e-9, '過了平行位置還在飛');
    }
  }
  assert.equal(race.orbs.length, 0);
  assert.ok(farthest > b.progress + b.t, '有追到平行位置才消失，不會差一點就先不見');

  // 同一排的第一名：中間那顆正對著他，偏一點點的也打得到
  for (const lane of [0, CONFIG.kartRadius + CONFIG.turtleRadius - 4]) {
    const r = createRace({ track, players: P(2), seed: 1 });
    r.phase = 'race';
    put(r, r.karts[0], 100);
    put(r, r.karts[1], 160, lane);
    give(r, 1, 'turtle');
    const ev = runSteps(r, 60 * 3);
    assert.ok(ev.some((e) => e.type === 'hit' && e.id === 2 && e.cause === 'turtle'), `偏 ${lane} 也要打得到`);
  }

  // 還沒追到之前不會消失
  const far = createRace({ track, players: P(2), seed: 1 });
  far.phase = 'race';
  put(far, far.karts[0], 100);
  put(far, far.karts[1], 300);
  far.karts[1].shieldTime = 999;
  give(far, 1, 'turtle');
  runSteps(far, 60 * 2);
  assert.equal(far.orbs.length, CONFIG.turtleCount, '兩秒還追不到 2000 單位外的第一名');
  assert.ok(!('turtlePast' in CONFIG));
});

test('烏龜殼：丟的人自己是第一名，跑 turtleSolo 秒後消失', () => {
  assert.equal(CONFIG.turtleSolo, 2);
  const race = lineUp(2, 20);
  const [, lead] = race.karts; // 2 號在前面
  give(race, 2, 'turtle');
  assert.ok(race.orbs.every((o) => o.solo));
  runSteps(race, Math.floor(CONFIG.turtleSolo * 60) - 3);
  assert.equal(race.orbs.length, CONFIG.turtleCount, '時間還沒到');
  runSteps(race, 5);
  assert.equal(race.orbs.length, 0);
  assert.equal(lead.spinTime, 0);
  // 只有自己一台也一樣
  const solo = lineUp(1);
  give(solo, 1, 'turtle');
  runSteps(solo, Math.ceil(CONFIG.turtleSolo * 60) + 2);
  assert.equal(solo.orbs.length, 0);
});

test('烏龜殼：途中換人領先，以目前名次為準；丟的人自己超前或沒有別人在跑就消失', () => {
  const track = TRACKS[1];
  const reach = (CONFIG.kartRadius + CONFIG.turtleRadius) / track.spacing;
  const race = createRace({ track, players: P(3), seed: 1 });
  race.phase = 'race';
  const [a, b, c] = race.karts;
  put(race, a, 100);
  put(race, b, 140);
  put(race, c, 60);
  b.shieldTime = c.shieldTime = 999;
  give(race, 1, 'turtle');
  step(race);
  put(race, c, 260); // 3 號一下子衝到最前面
  c.shieldTime = 999;
  let passedB = false;
  for (let i = 0; i < 60 * 10 && race.orbs.length; i++) {
    step(race);
    for (const o of race.orbs) {
      if (o.progress + o.t > b.progress + b.t + reach) passedB = true;
      assert.ok(o.progress + o.t <= c.progress + c.t + reach + 1e-9);
    }
  }
  assert.ok(passedB, '原本的第一名被超過了，龜殼改追新的第一名');
  assert.equal(race.orbs.length, 0);

  // 丟的人自己後來超到最前面：要追的人在龜殼後面，馬上消失
  const r2 = createRace({ track, players: P(2), seed: 1 });
  r2.phase = 'race';
  put(r2, r2.karts[0], 100);
  put(r2, r2.karts[1], 200);
  give(r2, 1, 'turtle');
  put(r2, r2.karts[0], 400);
  put(r2, r2.karts[1], 90);
  step(r2);
  assert.equal(r2.orbs.length, 0);

  // 別人都完賽了
  const r3 = lineUp(2, 20);
  give(r3, 1, 'turtle');
  r3.karts[1].finished = true;
  step(r3);
  assert.equal(r3.orbs.length, 0);
});

test('震波鼓：範圍內同一層的龜殼（不管誰丟的）往外彈飛、往上拋，knockTime 秒後消失，彈飛中不會打到人', () => {
  assert.equal(CONFIG.knockTime, 0.6);
  // 1 號敲鼓；2 號在範圍內丟龜殼；3 號在範圍外、正好在龜殼飛過去的路上
  const setup = () => {
    const race = lineUp(4, 2);
    const [drummer, thrower, victim, other] = race.karts;
    put(race, thrower, 82);
    put(race, victim, 90);
    put(race, other, 66);
    Object.assign(other, { hop: 90, vz: 1 }); // 飛在空中，不同層
    give(race, 2, 'turtle');
    const mine = { kind: 'turtle', x: drummer.x - 40 * Math.cos(drummer.angle), y: drummer.y - 40 * Math.sin(drummer.angle), z: drummer.z, seg: drummer.seg, angle: drummer.angle, owner: 1, age: 0, progress: drummer.progress, t: 0 };
    const high = { ...mine, z: drummer.z + 100 }; // 另一層的不彈
    race.orbs.push(mine, high);
    return { race, drummer, thrower, victim, high };
  };
  // 對照：沒敲鼓的話，龜殼會打到 3 號
  const plain = setup();
  assert.ok(runSteps(plain.race, 36).some((e) => e.type === 'hit' && e.id === 3 && e.cause === 'turtle'));

  const { race, drummer, thrower, victim, high } = setup();
  assert.ok(Math.hypot(victim.x - drummer.x, victim.y - drummer.y) > CONFIG.drumRange, '3 號在震波範圍外');
  const before = new Map(race.orbs.map((o) => [o, Math.hypot(o.x - drummer.x, o.y - drummer.y)]));
  give(race, 1, 'drum');
  const knocked = race.orbs.filter((o) => o.knock != null);
  assert.equal(knocked.length, CONFIG.turtleCount + 1, '別人丟的加上自己的一顆');
  assert.equal(high.knock, undefined);
  assert.ok(thrower.spinTime > 0, '震波照常打到範圍內的車');
  const z0 = knocked.map((o) => o.z);
  const frames = Math.round(CONFIG.knockTime * 60);
  for (let i = 0; i < frames - 2; i++) {
    const ev = step(race);
    assert.ok(!ev.some((e) => e.type === 'hit' && e.cause === 'turtle'), '彈飛中不會打到人');
    if (i === 10) knocked.forEach((o, j) => assert.ok(o.z > z0[j] + 10, '往上拋'));
  }
  assert.equal(victim.spinTime, 0);
  assert.ok(knocked.every((o) => race.orbs.includes(o)), '時間還沒到');
  knocked.forEach((o) => assert.ok(Math.hypot(o.x - drummer.x, o.y - drummer.y) > before.get(o) + 100, '往外飛'));
  runSteps(race, 4);
  assert.ok(knocked.every((o) => !race.orbs.includes(o)), '時間到就消失');
  assert.equal(high.knock, undefined);
});

test('烏龜殼：很多人同時丟，別人的龜殼不會無故消失；超過保險上限也不會擠掉舊的', () => {
  const race = lineUp(30, 3);
  for (const k of race.karts) k.shieldTime = 999;
  for (const k of race.karts) give(race, k.id, 'turtle');
  const all = [...race.orbs];
  assert.equal(all.length, 30 * CONFIG.turtleCount);
  assert.ok(CONFIG.maxOrbs >= all.length);
  runSteps(race, 3);
  assert.ok(all.every((o) => race.orbs.includes(o)), '3 秒內沒有被收掉');
  const small = lineUp(2, 3);
  small.cfg = { ...small.cfg, maxOrbs: CONFIG.turtleCount * 2 - 1 };
  give(small, 1, 'turtle');
  const first = [...small.orbs];
  give(small, 2, 'turtle');
  assert.equal(small.orbs.length, small.cfg.maxOrbs);
  assert.ok(first.every((o) => small.orbs.includes(o)));
});

test('磁力繩：5 秒內把範圍 260 內、同一層的晶片真的飛過來吸收，不是瞬間消失，原位照規則重生', () => {
  assert.equal(CONFIG.magnetTime, 5);
  assert.equal(CONFIG.magnetRange, 260);
  const race = lineUp(1);
  const k = race.karts[0];
  const ahead = (d, side = 0) => ({ x: k.x + Math.cos(k.angle) * d - Math.sin(k.angle) * side, y: k.y + Math.sin(k.angle) * d + Math.cos(k.angle) * side, z: k.z, active: true, respawn: 0 });
  const near = ahead(200);
  const origin = { x: near.x, y: near.y };
  const tooFar = ahead(300);
  const otherLayer = { ...ahead(120), z: k.z + 100 };
  race.coins = [near, tooFar, otherLayer];
  runSteps(race, 5);
  assert.ok(race.coins.every((c) => c.active && !c.fly), '沒開磁力繩不會動');
  give(race, 1, 'magnet');
  assert.ok(Math.abs(k.magnetTime - 5) < 1e-9);
  let flying = 0;
  let moved = false;
  let got = [];
  for (let i = 0; i < 120 && !got.length; i++) {
    got = step(race).filter((e) => e.type === 'coin');
    if (near.fly) {
      flying++;
      assert.equal(k.coins, 0);
      assert.equal(near.active, false);
      if (Math.hypot(near.fly.x - origin.x, near.fly.y - origin.y) > 10) moved = true;
    }
  }
  assert.ok(flying >= 3 && moved, `晶片要飛過來，只飛了 ${flying} 步`);
  assert.equal(k.coins, 1);
  assert.equal(near.fly, null);
  assert.deepEqual([near.x, near.y], [origin.x, origin.y], '原位不動');
  assert.equal(near.active, false);
  assert.ok(tooFar.active && !tooFar.fly && otherLayer.active && !otherLayer.fly, '太遠或不同層的不吸');
  runSteps(race, CONFIG.coinRespawn * 60 + 2);
  assert.equal(near.active, true, '照原本規則重生');
  runSteps(race, 5 * 60);
  assert.equal(k.magnetTime, 0);
  const late = ahead(100);
  race.coins = [late];
  runSteps(race, 3);
  assert.ok(late.active && !late.fly, '時間到就不吸了');
});

test('磁力繩：不拉前一名、不改變雙方速度；滿 8 片就不再吸', () => {
  const race = lineUp(2, 25);
  const [a, b] = race.karts;
  a.speed = b.speed = CONFIG.maxSpeed;
  give(race, 1, 'magnet');
  assert.ok(!('pull' in a));
  for (let i = 0; i < 20; i++) {
    setInput(race, 1, { gas: true });
    setInput(race, 2, { gas: true });
    step(race);
  }
  assert.ok(a.speed <= CONFIG.maxSpeed + 1, '沒有被拉快');
  assert.ok(b.speed >= CONFIG.maxSpeed - 1, '前一名沒有被拖慢');
  const full = lineUp(1);
  full.karts[0].coins = CONFIG.coinMax;
  full.coins = [{ x: full.karts[0].x + 60, y: full.karts[0].y, z: full.karts[0].z, active: true, respawn: 0 }];
  give(full, 1, 'magnet');
  runSteps(full, 3);
  assert.ok(!full.coins[0].fly);
});

test('電腦玩家會合理使用六種道具', () => {
  const think = (race, k, frames = 400) => {
    for (let i = 0; i < frames; i++) if (botThink(race, k)) return true;
    return false;
  };
  const fresh = (n, gap) => {
    const race = lineUp(n, gap);
    race.karts.forEach((k) => (k.bot = true));
    return race;
  };
  const alone = fresh(1, 8);
  alone.karts[0].item = 'turtle';
  assert.equal(think(alone, alone.karts[0], 600), false, '前面沒人不丟');
  const duo = fresh(2, 8);
  duo.karts[0].item = 'turtle';
  assert.equal(think(duo, duo.karts[0]), true);
  const far = fresh(2, 40);
  far.karts[0].item = 'drum';
  assert.equal(think(far, far.karts[0], 600), false);
  const close = fresh(2, 3);
  close.karts[0].item = 'drum';
  assert.equal(think(close, close.karts[0]), true);
  const lonely = fresh(1, 8);
  lonely.karts[0].item = 'magnet';
  assert.equal(think(lonely, lonely.karts[0], 600), false);
  const k = lonely.karts[0];
  lonely.coins = [60, 90, 120].map((d) => ({ x: k.x + Math.cos(k.angle) * d, y: k.y + Math.sin(k.angle) * d, z: k.z, active: true, respawn: 0 }));
  assert.equal(think(lonely, k), true);
  const lead = fresh(2, 8);
  lead.karts[1].item = 'banana';
  assert.equal(think(lead, lead.karts[1]), true);
  const front = fresh(2, 8);
  front.karts[0].item = 'banana';
  assert.equal(think(front, front.karts[0], 600), false);
  const calm = fresh(2, 40);
  calm.karts[0].item = 'shield';
  assert.equal(think(calm, calm.karts[0], 600), false);
  const threat = fresh(2, 40);
  threat.karts[1].item = 'turtle';
  useItem(threat, 2);
  threat.karts[0].item = 'shield';
  threat.orbs.forEach((o) => Object.assign(o, { x: threat.karts[0].x + 100, y: threat.karts[0].y }));
  assert.equal(think(threat, threat.karts[0]), true);
  const r = fresh(1, 8);
  r.karts[0].item = 'rocket';
  assert.equal(think(r, r.karts[0]), true);
  const stuck = fresh(1, 8);
  stuck.karts[0].item = 'drum';
  assert.equal(think(stuck, stuck.karts[0], 60 * 14), true, '抱太久還是會放掉');
});

test('第一名抵達後的倒數：開得慢的 50cc 給久一點，150cc 以上照基準值', () => {
  const grace = (cc) => createRace({ track: TRACKS[0], players: P(1), cc }).cfg.finishGrace;
  assert.ok(grace(50) > CONFIG.finishGrace);
  assert.equal(grace(150), CONFIG.finishGrace);
  assert.equal(grace(300), CONFIG.finishGrace);
});

// ---------------------------------------------------------------------------
// 加速板：車身輪廓判定、掃過去不漏、和火箭的時間相加

/** 車子停在第 i 塊板子旁邊：沿板子方向偏 along、橫向偏 across，車頭和板子差 turn 弧度 */
const nearPad = (i, along, across, turn = 0) => {
  const track = TRACKS[0];
  const pad = track.pads[i];
  const q = track.pts[pad.seg];
  const race = lineUp(1, 8, track);
  const k = race.karts[0];
  const c = Math.cos(q.angle);
  const s = Math.sin(q.angle);
  const x = q.x + q.nx * pad.lane + c * along - s * across;
  const y = q.y + q.ny * pad.lane + s * along + c * across;
  Object.assign(k, { x, y, lastX: x, lastY: y, z: q.z, seg: pad.seg, progress: pad.seg, t: 0, angle: q.angle + turn, moveAngle: q.angle + turn, speed: 0, lastGood: { x: q.x, y: q.y, seg: pad.seg } });
  return { race, k, q };
};

test('加速板：車身輪廓碰到畫出來的板子（再寬容一點）就算，剛好擦到車角也算', () => {
  assert.deepEqual(PAD, { length: 68, width: 96 }); // 路寬加倍後，加速板寬度加寬為 1.5 倍
  assert.ok(CONFIG.padSlack > 0 && CONFIG.padSlack <= 6);
  const i = TRACKS[0].pads.findIndex((p) => p.lane === 0);
  const turn = 0.35; // 車子斜斜的，最外側是車角
  const corner = (CONFIG.hullLength / 2) * Math.sin(turn) + (CONFIG.hullWidth / 2) * Math.cos(turn);
  const edge = PAD.width / 2 + CONFIG.padSlack + corner;
  for (const side of [-1, 1]) {
    const touch = nearPad(i, 0, side * (edge - 0.05), turn);
    assert.ok(runSteps(touch.race, 1).some((e) => e.type === 'boost' && e.level === 0), '車角剛好擦到');
    assert.ok(touch.k.boostTime > CONFIG.padBoost - 0.05);
    const miss = nearPad(i, 0, side * (edge + 0.5), turn);
    runSteps(miss.race, 1);
    assert.equal(miss.k.boostTime, 0, '差一點點就沒有');
  }
  // 前後：車頭剛好碰到板子後緣（以前用車中心算，要整台開上去才算）
  const front = PAD.length / 2 + CONFIG.padSlack + CONFIG.hullLength / 2;
  const head = nearPad(i, -(front - 0.05), 0);
  runSteps(head.race, 1);
  assert.ok(head.k.boostTime > 0);
  const short = nearPad(i, -(front + 0.5), 0);
  runSteps(short.race, 1);
  assert.equal(short.k.boostTime, 0);
});

test('加速板：600cc 加上加速一步走十幾單位、掉幀一步走一百多單位，前後兩步之間掃過去都不會漏', () => {
  const i = TRACKS[0].pads.findIndex((p) => p.lane === 0);
  for (const [speed, dt] of [[1100, 1 / 60], [1500, 0.1]]) {
    const start = -(PAD.length / 2 + CONFIG.hullLength / 2 + CONFIG.padSlack + 10);
    const { race, k } = nearPad(i, start, 0);
    k.speed = speed;
    race.karts[0].cfg = { ...k.cfg, maxSpeed: speed, overDecel: 0 };
    setInput(race, 1, { gas: true });
    const ev = [];
    for (let n = 0; n < 4; n++) ev.push(...step(race, dt));
    const moved = speed * dt;
    assert.ok(moved > PAD.length + CONFIG.hullLength + 2 * CONFIG.padSlack || dt < 0.05, '掉幀那組一步就跨過整塊板子');
    assert.equal(ev.filter((e) => e.type === 'boost' && e.level === 0).length, 1, `速度 ${speed}、每步 ${dt}`);
    assert.ok(k.boostTime > 0);
  }
});

test('加速板與火箭：時間相加（先踩板再用火箭、先用火箭再踩板都一樣），最多 boostMax 秒', () => {
  assert.equal(CONFIG.boostMax, 6);
  const i = TRACKS[0].pads.findIndex((p) => p.lane === 0);
  const sum = CONFIG.padBoost + CONFIG.rocketTime;
  // 先踩板再用火箭
  const a = nearPad(i, 0, 0);
  runSteps(a.race, 1);
  a.k.item = 'rocket';
  useItem(a.race, 1);
  assert.ok(Math.abs(a.k.boostTime - sum) < 0.05, `板＋火箭 ${a.k.boostTime}`);
  // 先用火箭再踩板
  const b = nearPad(i, 0, 0);
  b.k.item = 'rocket';
  useItem(b.race, 1);
  b.k.speed = 0;
  runSteps(b.race, 1);
  assert.ok(Math.abs(b.k.boostTime - sum) < 0.05, `火箭＋板 ${b.k.boostTime}`);
  // 上限
  const c = nearPad(i, 0, 0);
  c.k.boostTime = CONFIG.boostMax - 0.5;
  runSteps(c.race, 1);
  assert.ok(c.k.boostTime <= CONFIG.boostMax && c.k.boostTime > CONFIG.boostMax - 0.05);
  c.k.item = 'rocket';
  useItem(c.race, 1);
  assert.equal(c.k.boostTime, CONFIG.boostMax);
});

test('加速板：同一塊板子踩著不會一直加，離開再踩才再加；先後踩兩塊不同的板子會相加', () => {
  const pads = TRACKS[0].pads;
  const i = pads.findIndex((p) => p.lane === 0);
  const { race, k } = nearPad(i, 0, 0);
  const ev = [];
  for (let n = 0; n < 30; n++) {
    k.speed = 0; // 加速中會自己往前衝，這裡讓它停在板子上
    ev.push(...step(race));
  }
  assert.equal(ev.filter((e) => e.type === 'boost').length, 1, '停在板子上只加一次');
  assert.ok(Math.abs(k.boostTime - CONFIG.padBoost) < 1e-9, '踩著的時候維持 padBoost');
  // 離開板子再回來
  const q = race.track.pts[pads[i].seg];
  Object.assign(k, { x: q.x + q.nx * 90, y: q.y + q.ny * 90, lastX: q.x + q.nx * 90, lastY: q.y + q.ny * 90 });
  runSteps(race, 1);
  const left = k.boostTime;
  Object.assign(k, { x: q.x, y: q.y, lastX: q.x, lastY: q.y });
  assert.equal(runSteps(race, 1).filter((e) => e.type === 'boost').length, 1);
  assert.ok(Math.abs(k.boostTime - (left + CONFIG.padBoost - 1 / 60)) < 0.02, '離開再踩又加一次');
  // 換到另一塊板子：時間相加
  const j = i + 1;
  const other = nearPad(j, 0, 0);
  other.k.boostTime = 1;
  runSteps(other.race, 1);
  assert.ok(Math.abs(other.k.boostTime - (1 + CONFIG.padBoost)) < 0.02);
});

test('甩尾與特技的小加速維持取較大值，不會把較長的剩餘時間蓋短', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  Object.assign(k, { speed: CONFIG.maxSpeed, boostTime: 3, drifting: 1, driftTime: CONFIG.driftLevel2 + 0.1 });
  setInput(race, 1, { gas: true, steer: 1, drift: false });
  const ev = runSteps(race, 1);
  assert.ok(ev.some((e) => e.type === 'boost' && e.level === 2));
  assert.ok(k.boostTime > 3 - 0.05 && k.boostTime < 3, '取較大值，沒有加上去也沒有變短');
  k.boostTime = 0.1;
  Object.assign(k, { drifting: 1, driftTime: CONFIG.driftLevel2 + 0.1 });
  runSteps(race, 1);
  assert.ok(Math.abs(k.boostTime - (CONFIG.boostBig - 1 / 60)) < 0.02);
});

// ---------------------------------------------------------------------------
// 跳台的禁區：五張地圖逐個跳台，用引擎實際模擬飛行

test('跳台飛行距離：用引擎實際模擬，加速中飛得比較遠，晶片越多越遠', () => {
  const track = TRACKS[0];
  const plain = jumpFlight(track, 0);
  const fast = jumpFlight(track, 0, { boost: true });
  const coins = jumpFlight(track, 0, { coins: CONFIG.coinMax });
  assert.ok(plain.distance > 200 && plain.distance < 600, `一般 ${plain.distance}`);
  assert.ok(fast.distance > plain.distance * 1.2);
  assert.ok(coins.distance > plain.distance);
  assert.ok(plain.speed > CONFIG.jumpSpeed);
  const [slow, quick] = extremeLoadouts();
  assert.ok(jumpFlight(track, 0, { loadout: quick }).distance > jumpFlight(track, 0, { loadout: slow }).distance);
});

test('五張地圖每個跳台：起飛到最遠落點再加反應距離之間沒有加速板、道具箱、能量晶片，斜面也沒疊到板子', () => {
  for (const track of TRACKS) {
    const zones = jumpZones(track);
    for (const z of zones) assert.ok(z.far > 300, `${track.id} 禁區 ${z.far}`);
    assert.deepEqual(layoutProblems(track, zones).map((p) => p.text).filter((t) => t.includes('禁區')), [], track.id);
  }
});

test('挪過之後：板子和道具不互相重疊，也沒疊到隧道口、橋頭接縫、大門和起跑線；位置都在賽道資料範圍內', () => {
  for (const track of TRACKS) {
    assert.deepEqual(layoutProblems(track).map((p) => p.text), [], track.id);
    // 晶片排法和 makeCoins 一致
    const race = createRace({ track, players: P(1) });
    assert.equal(race.coins.length, track.coins.length * 4);
    coinSegs(track).forEach((seg, i) => {
      const near = nearestOnTrack(track, race.coins[i].x, race.coins[i].y, seg, 3);
      assert.ok(Math.abs(near.seg - seg) <= 1, `${track.id} 晶片 ${i}`);
    });
  }
  // 控制點座標超過最後一點會被夾在終點，不會繞回起點，所以都要小於控制點數
  for (const def of TRACK_DEFS) {
    const all = [...def.pads.map((p) => p[0]), ...def.boxes, ...def.coins.map((c) => c[0]), ...def.jumps];
    assert.ok(all.every((c) => c >= 0 && c < def.points.length), def.id);
    assert.ok(def.pads.length >= 14 && def.coins.length >= 22, `${def.id} 板子和晶片的數量維持`);
  }
});

test('道具箱與能量晶片用車身輪廓判定：車頭、車尾、車側碰到就算，道具箱半徑包住放大後看得到的箱子', () => {
  // 道具箱模型邊長約 24、會再放大 1.35 倍，轉起來俯看的外接圓半徑約 23
  assert.ok(CONFIG.boxRadius >= ((24 * 1.35) / 2) * Math.SQRT2);
  assert.ok(CONFIG.coinRadius > 11);
  for (const [kind, r] of [['box', CONFIG.boxRadius], ['coin', CONFIG.coinRadius]]) {
    for (const [along, across] of [[CONFIG.hullLength / 2 + r - 0.5, 0], [-(CONFIG.hullLength / 2 + r - 0.5), 0], [0, CONFIG.hullWidth / 2 + r - 0.5], [CONFIG.hullLength / 2 + r * 0.7, CONFIG.hullWidth / 2 + r * 0.7]]) {
      for (const far of [false, true]) {
        const race = lineUp(1);
        const k = race.karts[0];
        const c = Math.cos(k.angle);
        const s = Math.sin(k.angle);
        const a = along + (far ? Math.sign(along || 1) * 1 : 0);
        const b = across + (far ? 1 : 0);
        const o = { x: k.x + c * a - s * b, y: k.y + s * a + c * b, z: k.z, active: true, respawn: 0 };
        if (kind === 'box') race.boxes = [o];
        else race.coins = [o];
        const ev = runSteps(race, 1);
        const got = ev.some((e) => e.type === (kind === 'box' ? 'roll' : 'coin'));
        const inside = Math.hypot(Math.max(0, Math.abs(a) - CONFIG.hullLength / 2), Math.max(0, Math.abs(b) - CONFIG.hullWidth / 2)) <= r;
        assert.equal(got, inside, `${kind} ${a} ${b}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 電腦玩家：兩格道具

test('電腦玩家會撿第二個道具、兩格都會用；手上的條件一直不成立又兩格都滿，抱一陣子就放掉', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  k.bot = true;
  k.item = 'rocket';
  // 撿第二個：前面一排箱子
  const p = race.track.pts[k.seg + 6];
  race.boxes = [{ x: p.x, y: p.y, z: p.z, active: true, respawn: 0 }];
  k.botBrain = { lane: 0, itemDelay: 99, hold: 0, skill: 0.85 };
  runSteps(race, 120);
  assert.ok(k.next, '撿到第二個');
  // 兩格都用：火箭隨時可以衝
  const two = lineUp(1);
  const b = two.karts[0];
  b.bot = true;
  Object.assign(b, { item: 'rocket', next: 'rocket' });
  const used = runSteps(two, 60 * 6).filter((e) => e.type === 'use' && e.id === 1);
  assert.equal(used.length, 2);
  assert.deepEqual([b.item, b.next], [null, null]);
  // 前面沒人：龜殼條件不成立。只有一格時抱比較久，兩格都滿就早點放掉
  const hold = (next) => {
    const r = lineUp(1);
    const bot = r.karts[0];
    bot.bot = true;
    Object.assign(bot, { item: 'turtle', next });
    for (let i = 0; i < 60 * 20; i++) if (botThink(r, bot)) return i / 60;
    return Infinity;
  };
  const single = hold(null);
  const full = hold('banana');
  assert.ok(full < 8 && full > 4, `兩格滿 ${full} 秒`);
  assert.ok(single > 11 && single < 16, `只有一格 ${single} 秒`);
});

// ---------- 食人花 ----------
/** 在 race 裡把 id 這台車放到 from 車的正前方 dist 處 */
const ahead = (race, from, id, dist) => {
  const k = race.karts.find((o) => o.id === id);
  const x = from.x + Math.cos(from.angle) * dist;
  const y = from.y + Math.sin(from.angle) * dist;
  const { seg, t } = nearestOnTrack(race.track, x, y);
  Object.assign(k, { x, y, z: from.z, seg, t, progress: seg, lastGood: { x, y, seg }, angle: from.angle, moveAngle: from.angle, speed: 0 });
  return k;
};
/** 全部停住不動，只看食人花 */
const parked = (n) => {
  const race = lineUp(n, 40);
  for (const k of race.karts) Object.assign(k, { speed: 0 });
  return race;
};
const bites = (events) => events.filter((e) => e.type === 'bite');
/** 跑到食人花開始伸脖子為止，回傳跑了幾步 */
const untilBite = (race, k) => {
  let n = 0;
  for (; !k.flytrap?.bite && n < 600; n++) runSteps(race, 1);
  return n;
};

test('食人花：裝在車上 flytrapTime 秒，範圍內最近的車被伸長脖子咬到（伸 flytrapReach 秒才判定），暈眩走 hitKart', () => {
  assert.equal(CONFIG.flytrapTime, 6);
  assert.ok(CONFIG.flytrapRange >= 2 * CONFIG.bodyLength && CONFIG.flytrapRange <= 2.6 * CONFIG.bodyLength, '約兩個多車身');
  const race = parked(3);
  const [a] = race.karts;
  ahead(race, a, 2, CONFIG.flytrapRange - 10);
  ahead(race, a, 3, 60); // 比較近的先咬
  give(race, 1, 'flytrap');
  assert.ok(Math.abs(a.flytrap.left - CONFIG.flytrapTime) < 1e-9);
  // 先長出來 flytrapGrow 秒，這段時間不咬
  const grow = untilBite(race, a);
  assert.ok(Math.abs(grow - CONFIG.flytrapGrow * 60) <= 2, `${grow} 步才開始咬`);
  assert.deepEqual([a.flytrap.bite.target, a.flytrap.bite.result], [3, null]);
  const reach = Math.ceil(CONFIG.flytrapReach * 60);
  let ev = runSteps(race, reach - 2);
  assert.equal(bites(ev).length, 0, '伸到之前不會判定');
  assert.equal(race.karts[2].spinTime, 0);
  ev = runSteps(race, 3);
  assert.deepEqual(bites(ev).map((e) => [e.id, e.target, e.result]), [[1, 3, 'bite']]);
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === 3 && e.cause === 'flytrap'));
  assert.ok(race.karts[2].spinTime > 0);
  // 縮回來 flytrapBack 秒，再隔 flytrapRest 秒才咬下一台（暈眩中的不咬，所以換 2 號）
  runSteps(race, Math.ceil(CONFIG.flytrapBack * 60) + 1);
  assert.equal(a.flytrap.bite, null);
  runSteps(race, Math.floor(CONFIG.flytrapRest * 60) - 2);
  assert.equal(a.flytrap.bite, null, '冷卻中');
  runSteps(race, 3);
  assert.equal(a.flytrap.bite?.target, 2);
  // 時間到就收起來
  runSteps(race, Math.ceil(CONFIG.flytrapTime * 60));
  assert.equal(a.flytrap, null);
});

test('食人花：範圍外、別的層、完賽、暈眩中的車不咬；自己不咬自己', () => {
  const race = parked(5);
  const [a, b, c, d, e] = race.karts;
  ahead(race, a, 2, CONFIG.flytrapRange + 5);
  ahead(race, a, 3, 40);
  c.hop = 90; // 飛在空中算不同層
  c.vz = 1;
  ahead(race, a, 4, 50);
  d.finished = true;
  ahead(race, a, 5, 60);
  e.spinTime = 99;
  give(race, 1, 'flytrap');
  for (let i = 0; i < 60; i++) {
    c.hop = 90;
    runSteps(race, 1);
  }
  assert.equal(a.flytrap.bite, null);
  assert.equal(b.spinTime, 0);
});

test('食人花：伸出去的過程中對方跑出範圍（多 flytrapSlack 寬容）就咬空；有護盾就被彈回來，不算咬到', () => {
  const race = parked(2);
  const [a, b] = race.karts;
  ahead(race, a, 2, CONFIG.flytrapRange - 5);
  give(race, 1, 'flytrap');
  untilBite(race, a);
  ahead(race, a, 2, CONFIG.flytrapRange + CONFIG.flytrapSlack - 2); // 跑遠一點點還咬得到
  let ev = runSteps(race, Math.ceil(CONFIG.flytrapReach * 60) + 1);
  assert.equal(bites(ev)[0].result, 'bite');
  // 咬空
  const miss = parked(2);
  const [m] = miss.karts;
  ahead(miss, m, 2, CONFIG.flytrapRange - 5);
  give(miss, 1, 'flytrap');
  untilBite(miss, m);
  ahead(miss, m, 2, CONFIG.flytrapRange + CONFIG.flytrapSlack + 5);
  ev = runSteps(miss, Math.ceil(CONFIG.flytrapReach * 60) + 1);
  assert.equal(bites(ev)[0].result, 'miss');
  assert.equal(miss.karts[1].spinTime, 0);
  // 咬空的不算咬過，回來範圍內冷卻完就再咬
  ahead(miss, m, 2, 60);
  ev = runSteps(miss, Math.ceil((CONFIG.flytrapBack + CONFIG.flytrapRest + CONFIG.flytrapReach) * 60) + 4);
  assert.equal(bites(ev)[0].result, 'bite');
  // 護盾擋住
  const shield = parked(2);
  ahead(shield, shield.karts[0], 2, 60);
  shield.karts[1].shieldTime = 2;
  give(shield, 1, 'flytrap');
  untilBite(shield, shield.karts[0]);
  ev = runSteps(shield, Math.ceil(CONFIG.flytrapReach * 60) + 2);
  assert.equal(bites(ev)[0].result, 'block');
  assert.equal(shield.karts[1].spinTime, 0);
  assert.ok(!ev.some((e) => e.type === 'hit'));
  void b;
});

test('食人花：同一台車 flytrapRepeat 秒內不重複咬，過了才再咬', () => {
  const race = parked(2);
  const [a, b] = race.karts;
  ahead(race, a, 2, 60);
  give(race, 1, 'flytrap');
  a.flytrap.left = 99;
  const ev = [];
  for (let i = 0; i < 60 * 8 && ev.length < 2; i++) {
    b.spinTime = Math.min(b.spinTime, 1e-9); // 不等暈眩，只看冷卻規則
    ev.push(...bites(runSteps(race, 1)).map((e) => ({ ...e, time: race.time })));
  }
  assert.equal(ev.length, 2);
  assert.ok(ev.every((e) => e.result === 'bite'));
  const gap = ev[1].time - ev[0].time;
  // 3 秒一到才開始伸，伸到了才咬下去
  const want = CONFIG.flytrapRepeat + CONFIG.flytrapReach;
  assert.ok(Math.abs(gap - want) < 0.05, `隔了 ${gap} 秒`);
});

test('食人花：自己被打暈就枯掉收起來；再用一次重新計時；完賽也收起來', () => {
  const race = parked(2);
  const [a] = race.karts;
  give(race, 1, 'flytrap');
  runSteps(race, 30);
  give(race, 1, 'flytrap');
  assert.ok(Math.abs(a.flytrap.left - CONFIG.flytrapTime) < 1e-9, '重新計時');
  race.traps.push({ kind: 'banana', x: a.x, y: a.y, z: a.z, owner: 9, age: CONFIG.trapLand });
  runSteps(race, 1);
  assert.ok(a.spinTime > 0);
  assert.equal(a.flytrap, null);
  give(race, 1, 'flytrap');
  assert.equal(a.flytrap, null, '暈眩中不能用道具');
  a.spinTime = 0;
  give(race, 1, 'flytrap');
  a.finished = true;
  runSteps(race, 1);
  assert.equal(a.flytrap, null);
});

test('電腦玩家的食人花：附近有對手才放', () => {
  const race = parked(2);
  const [a] = race.karts;
  ahead(race, a, 2, CONFIG.flytrapRange * 3);
  a.bot = true;
  a.item = 'flytrap';
  a.botBrain = { lane: 0, itemDelay: 0, hold: 0, skill: 1 };
  assert.equal(botThink(race, a), false);
  ahead(race, a, 2, CONFIG.flytrapRange);
  a.botBrain.itemDelay = 0;
  assert.equal(botThink(race, a), true);
});
