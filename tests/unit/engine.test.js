import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barriers } from '../../public/games/kart/terrain.js';
import { CHARACTERS, PARTS, DEFAULT_LOADOUT } from '../../public/games/kart/loadout.js';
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

test('只剩六種道具，每種都有名稱、圖示、說明，設定值也只留還在用的', () => {
  assert.deepEqual(Object.keys(ITEMS).sort(), ['banana', 'drum', 'magnet', 'rocket', 'shield', 'turtle']);
  for (const [id, it] of Object.entries(ITEMS)) {
    assert.ok(it.name && it.icon && it.desc, id);
    assert.equal(it.weight.length, 3);
    assert.ok(!('count' in it) && !('global' in it), `${id} 不該再有次數或全場旗標`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(ITEMS).map(([id, it]) => [id, it.weight])), {
    rocket: [4, 16, 30], turtle: [6, 20, 30], magnet: [8, 18, 22], drum: [14, 16, 10], banana: [34, 15, 4], shield: [34, 15, 4],
  });
  for (const key of ['globalCooldown', 'slipTime', 'slipGrip', 'drumTargets', 'springLift', 'cloakTime', 'pilotTime', 'stormTime', 'orbSpeed', 'orbLife', 'marbleSpeed', 'discSpeed', 'cometSpeed']) {
    assert.ok(!(key in CONFIG), `${key} 應該刪掉`);
  }
  const race = createRace({ track: TRACKS[0], players: P(2) });
  assert.ok(!('cooldown' in race));
  for (const k of race.karts) for (const key of ['spare', 'count', 'rollQueue', 'pull', 'cloakTime', 'pilotTime', 'stormTime', 'slipTime']) assert.ok(!(key in k), `${key} 應該刪掉`);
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
  for (const id of ['banana', 'shield']) assert.ok(first[id] > mid[id] && mid[id] > last[id] && first[id] > last[id] * 4, `${id} 越前面越容易抽到`);
  for (const id of Object.keys(ITEMS)) assert.ok(first[id] + mid[id] + last[id] > 0, `${id} 永遠抽不到`);
  // 抽到的比例要跟 weight 一致
  for (const [zone, got] of [[0, first], [1, mid], [2, last]]) {
    const sum = Object.values(ITEMS).reduce((s, it) => s + it.weight[zone], 0);
    for (const [id, it] of Object.entries(ITEMS)) assert.ok(Math.abs(got[id] / N - it.weight[zone] / sum) < 0.015, `${id} 區段 ${zone}`);
  }
  assert.ok(ITEMS[pickItem(0, 1, () => 0)] && ITEMS[pickItem(0, 1, () => 0.9999999)]);
});

test('一次只拿 1 個道具：手上有道具或正在抽時，經過道具箱不會再抽，箱子也留著', () => {
  const race = lineUp(1);
  const k = race.karts[0];
  const box = { x: k.x, y: k.y, z: k.z, active: true, respawn: 0 };
  race.boxes = [box];
  const ev = runSteps(race, Math.ceil(CONFIG.itemRollTime * 60) + 5);
  assert.equal(ev.filter((e) => e.type === 'roll').length, 1);
  assert.equal(ev.filter((e) => e.type === 'item').length, 1);
  assert.ok(ITEMS[k.item]);
  // 手上有道具：箱子不動
  Object.assign(box, { active: true, respawn: 0 });
  assert.equal(runSteps(race, 5).filter((e) => e.type === 'roll').length, 0);
  assert.equal(k.rolling, 0);
  assert.equal(box.active, true);
  // 用掉以後才能再抽
  useItem(race, 1);
  assert.equal(k.item, null);
  assert.ok(runSteps(race, 1).some((e) => e.type === 'roll'));
  // 正在抽的時候又經過一個箱子
  const other = { x: k.x, y: k.y, z: k.z, active: true, respawn: 0 };
  race.boxes = [other];
  assert.ok(k.rolling > 0);
  assert.equal(runSteps(race, 3).filter((e) => e.type === 'roll').length, 0);
  assert.equal(other.active, true);
});

test('道具箱都是普通箱，沒有雙道具箱', () => {
  for (const track of TRACKS) {
    const race = createRace({ track, players: P(1) });
    assert.equal(race.boxes.length, track.boxes.length * 5);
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

test('暈眩：2 秒不能操控、車子打轉、速度大降、掉 3 片晶片；暈眩中再被打不重新計時也不再扣晶片', () => {
  assert.equal(CONFIG.spinTime, 2);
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
  // 剛好 2 秒後恢復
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
  assert.equal(race.orbs.length, 3);
  const shells = [...race.orbs];
  for (const o of race.orbs) Object.assign(o, { x: b.x, y: b.y, z: b.z, seg: b.seg, progress: b.progress, t: 0 });
  let ev = runSteps(race, 1);
  assert.equal(race.orbs.length, 3, '龜殼穿過去，沒有消失');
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
  // 別人踩上去
  Object.assign(a, { x: tr.x, y: tr.y });
  const hit = runSteps(race, 1);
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
  runSteps(race, 40);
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

test('烏龜殼：一次朝前扇形丟 3 顆（中間一顆、左右各約 12 度），直線飛，不追蹤', () => {
  const race = lineUp(2, 40);
  const [a] = race.karts;
  const ev = give(race, 1, 'turtle');
  assert.ok(ev.some((e) => e.type === 'use' && e.item === 'turtle'));
  assert.equal(race.orbs.length, 3);
  assert.deepEqual(race.orbs.map((o) => Math.round(angleDiff(a.angle, o.angle) * 180 / Math.PI)).sort((x, y) => x - y), [-12, 0, 12]);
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
  // 中間那顆放到 b 身上，b、c 重疊也只打一個人
  Object.assign(c, { x: b.x, y: b.y });
  const mid = shells.find((o) => Math.abs(angleDiff(a.angle, o.angle)) < 0.01);
  Object.assign(mid, { x: b.x, y: b.y, z: b.z, seg: b.seg, progress: b.progress, t: 0 });
  const ev = runSteps(race, 1);
  assert.equal(ev.filter((e) => e.type === 'hit' && e.cause === 'turtle').length, 1);
  assert.ok(!race.orbs.includes(mid), '打中就消失');
  assert.ok(shells.filter((o) => o !== mid).every((o) => race.orbs.includes(o)), '另外兩顆還在飛');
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

test('烏龜殼：追到第一名旁邊並超過他才消失；自己是第一名就繞一整圈', () => {
  const track = TRACKS[1];
  const race = createRace({ track, players: P(2), seed: 1 });
  race.phase = 'race';
  const [a, b] = race.karts;
  put(race, a, 100);
  put(race, b, 160);
  b.shieldTime = 999;
  give(race, 1, 'turtle');
  let passedLeader = false;
  for (let i = 0; i < 60 * 30 && race.orbs.length; i++) {
    step(race);
    for (const o of race.orbs) if (o.progress + o.t > b.progress + b.t) passedLeader = true;
  }
  assert.ok(passedLeader && race.orbs.length === 0);

  // 超過第一名之前不會消失
  const r2 = createRace({ track, players: P(2), seed: 1 });
  r2.phase = 'race';
  put(r2, r2.karts[0], 100);
  put(r2, r2.karts[1], 300);
  r2.karts[1].shieldTime = 999;
  give(r2, 1, 'turtle');
  runSteps(r2, 60 * 2);
  assert.equal(r2.orbs.length, 3, '兩秒還追不到 2000 單位外的第一名');

  // 自己是第一名：繞一整圈後消失，不會半路消失
  const solo = createRace({ track, players: P(1), seed: 1 });
  solo.phase = 'race';
  put(solo, solo.karts[0], 100);
  give(solo, 1, 'turtle');
  const lap = (track.n * track.spacing) / (CONFIG.maxSpeed * CONFIG.turtleSpeed);
  runSteps(solo, Math.floor(lap * 0.6 * 60));
  assert.equal(solo.orbs.length, 3);
  runSteps(solo, Math.ceil(lap * 1.6 * 60));
  assert.equal(solo.orbs.length, 0);
});

test('烏龜殼：很多人同時丟，別人的龜殼不會無故消失；超過保險上限也不會擠掉舊的', () => {
  const race = lineUp(30, 3);
  for (const k of race.karts) k.shieldTime = 999;
  for (const k of race.karts) give(race, k.id, 'turtle');
  const all = [...race.orbs];
  assert.equal(all.length, 90);
  assert.ok(CONFIG.maxOrbs >= 90);
  runSteps(race, 3);
  assert.ok(all.every((o) => race.orbs.includes(o)), '3 秒內沒有被收掉');
  const small = lineUp(2, 3);
  small.cfg = { ...small.cfg, maxOrbs: 4 };
  give(small, 1, 'turtle');
  const first = [...small.orbs];
  give(small, 2, 'turtle');
  assert.equal(small.orbs.length, 4);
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
