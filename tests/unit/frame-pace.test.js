// 幀數：內插、顯示卡判斷、螢幕更新率估計、自動畫質調整在不同螢幕上的行為
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, setInput, step } from '../../public/games/kart/engine.js';
import { viewFromRace } from '../../public/games/kart/net.js';
import { createInterpolator, createRefreshMeter, ease, gpuKind, gpuName, shortGpu, targetFps } from '../../public/games/kart/frame-pace.js';
import { createResolutionTuner, effectLevel, lowestLevel, softLevel, startLevel } from '../../public/games/kart/scene3d.js';

const players = [{ id: 1, name: '甲', color: '#f00' }, { id: 2, name: '乙', color: '#0f0', bot: true }];

// ---------- 內插 ----------

test('內插：畫面在前後兩步之間，原本的 race 完全不動', () => {
  const race = createRace({ track: TRACKS[0], players, laps: 1, seed: 3 });
  race.countdown = 0;
  setInput(race, 1, { gas: true });
  for (let i = 0; i < 90; i++) step(race, 1 / 60);
  const lerp = createInterpolator();
  lerp.remember(race);
  const before = race.karts.map((k) => ({ x: k.x, y: k.y }));
  step(race, 1 / 60);
  const after = JSON.stringify(race.karts.map((k) => [k.x, k.y, k.angle]));
  const half = lerp.blend(race, 0.5);
  race.karts.forEach((k, i) => {
    assert.ok(Math.abs(half.karts[i].x - (before[i].x + k.x) / 2) < 1e-9);
    assert.ok(Math.abs(half.karts[i].y - (before[i].y + k.y) / 2) < 1e-9);
  });
  assert.ok(Math.hypot(half.karts[0].x - race.karts[0].x, half.karts[0].y - race.karts[0].y) > 0.5, '有在動才看得出內插');
  assert.equal(JSON.stringify(race.karts.map((k) => [k.x, k.y, k.angle])), after, '不可寫回 race');
  assert.notEqual(half.karts[0], race.karts[0]);
  assert.equal(half.karts[0].name, '甲', '其他欄位照抄，HUD 和 viewFromRace 可以直接用');
  assert.equal(lerp.blend(race, 1).karts[0].x, race.karts[0].x, 't = 1 就是最新一步');
  // 畫面格式也吃得下
  assert.equal(viewFromRace(half).karts[0].x, half.karts[0].x);
});

test('內插：副本重複使用，不會每幀配置新的車子物件', () => {
  const race = createRace({ track: TRACKS[0], players, laps: 1, seed: 3 });
  const lerp = createInterpolator();
  lerp.remember(race);
  const a = lerp.blend(race, 0.3);
  const first = a.karts[0];
  const b = lerp.blend(race, 0.6);
  assert.equal(b, a);
  assert.equal(b.karts[0], first);
});

test('內插：角度跨過 ±π 時走短邊', () => {
  const k = { id: 1, x: 0, y: 0, angle: Math.PI - 0.05 };
  const race = { karts: [k], orbs: [], coins: [] };
  const lerp = createInterpolator();
  lerp.remember(race);
  k.angle = -Math.PI + 0.05;
  const mid = lerp.blend(race, 0.5).karts[0].angle;
  assert.ok(Math.abs(Math.abs(mid) - Math.PI) < 1e-9, `${mid}`);
  const quarter = lerp.blend(race, 0.25).karts[0].angle;
  assert.ok(Math.abs(quarter - (Math.PI - 0.025)) < 1e-9, `${quarter}`);
});

test('內插：瞬移（放回賽道、起跑重置）直接跳過去，不拉出一條線', () => {
  const k = { id: 1, x: 0, y: 0, z: 0, hop: 0, angle: 0, spinAngle: 0 };
  const race = { karts: [k], orbs: [], coins: [] };
  const lerp = createInterpolator();
  lerp.remember(race);
  Object.assign(k, { x: 900, y: -400, angle: 2 });
  const s = lerp.blend(race, 0.5).karts[0];
  assert.deepEqual([s.x, s.y, s.angle], [900, -400, 2]);
});

test('內插：倒數階段車子不動，畫面也不動', () => {
  const race = createRace({ track: TRACKS[0], players, laps: 1, seed: 3 });
  const lerp = createInterpolator();
  const start = race.karts.map((k) => [k.x, k.y, k.angle]);
  for (let i = 0; i < 30; i++) {
    lerp.remember(race);
    step(race, 1 / 60);
    for (const t of [0, 0.5, 0.99]) assert.deepEqual(lerp.blend(race, t).karts.map((k) => [k.x, k.y, k.angle]), start);
  }
  assert.equal(race.phase, 'countdown');
});

test('內插：龜殼、被吸走的晶片也在兩步之間；被打中的旋轉開始或結束時不倒轉', () => {
  const orb = { kind: 'turtle', x: 0, y: 0, z: 0, angle: 0 };
  const fly = { id: 1, x: 10, y: 10, z: 0 };
  const coin = { x: 10, y: 10, active: false, fly };
  const still = { x: 5, y: 5, active: true, fly: null };
  const k = { id: 1, x: 0, y: 0, angle: 0, spinAngle: 0 };
  const race = { karts: [k], orbs: [orb], coins: [still, coin] };
  const lerp = createInterpolator();
  lerp.remember(race);
  orb.x = 8;
  fly.x = 20;
  k.spinAngle = 5;
  const s = lerp.blend(race, 0.5);
  assert.equal(s.orbs[0].x, 4);
  assert.equal(s.coins[0], still, '沒在飛的晶片直接用原本的');
  assert.equal(s.coins[1].fly.x, 15);
  assert.equal(coin.fly.x, 20, '原本的晶片不動');
  assert.equal(s.karts[0].spinAngle, 5, '剛開始轉：直接用新的角度');
  lerp.remember(race);
  k.spinAngle = 6;
  assert.equal(lerp.blend(race, 0.5).karts[0].spinAngle, 5.5);
});

test('平滑跟隨：不管一秒幾幀，一秒後走到的位置都一樣', () => {
  const run = (fps) => {
    let v = 0;
    for (let i = 0; i < fps; i++) v += (1 - v) * ease(4, 1 / fps);
    return v;
  };
  assert.ok(Math.abs(run(60) - run(120)) < 1e-9);
  assert.ok(Math.abs(run(60) - run(165)) < 1e-9);
});

// ---------- 顯示卡 ----------

test('顯示卡：獨立顯示卡目標 120，內建、認不出來 60，沒有顯示卡另外處理', () => {
  const discrete = [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Laptop GPU (0x00002D58) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'NVIDIA GeForce RTX 3080/PCIe/SSE2',
    'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4090/PCIe/SSE2, OpenGL 4.5.0)',
    'ANGLE (NVIDIA, NVIDIA RTX A2000 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (NVIDIA, NVIDIA Quadro P2000 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon RX 6600M Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) RX Vega 64 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon Pro W6800 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  ];
  const integrated = [
    'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) 610M Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon 780M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) RX Vega 11 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x0000A7A0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) HD Graphics 530 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Mesa Intel(R) UHD Graphics 630 (CFL GT2)',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)',
    'Apple GPU',
    'Mali-G78 MC24',
    'Adreno (TM) 740',
    'ANGLE (NVIDIA, NVIDIA GeForce MX450 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'WebKit WebGL',
    '',
  ];
  const software = [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
  ];
  for (const s of discrete) assert.equal(gpuKind(s), 'discrete', s);
  for (const s of integrated) assert.equal(gpuKind(s), 'integrated', s);
  for (const s of software) assert.equal(gpuKind(s), 'software', s);
  assert.equal(targetFps('discrete'), 120);
  assert.equal(targetFps('integrated'), 60);
  assert.equal(targetFps('software'), 60);
});

test('顯示卡：讀 WebGL 的名稱（沒有擴充就退回 RENDERER），短名稱拿掉驅動資訊', () => {
  const gl = (ext) => ({ RENDERER: 1, getExtension: () => (ext ? { UNMASKED_RENDERER_WEBGL: 2 } : null), getParameter: (k) => (k === 2 ? 'real' : 'masked') });
  assert.equal(gpuName(gl(true)), 'real');
  assert.equal(gpuName(gl(false)), 'masked');
  assert.equal(gpuName(null), '');
  assert.equal(shortGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Laptop GPU (0x00002D58) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'NVIDIA GeForce RTX 5070 Laptop GPU');
  assert.equal(shortGpu('ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'AMD Radeon Graphics');
  assert.equal(shortGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)'), 'Apple M2 Pro');
  assert.equal(shortGpu('NVIDIA GeForce RTX 3080/PCIe/SSE2'), 'NVIDIA GeForce RTX 3080/PCIe/SSE2');
  assert.equal(shortGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), 'SwiftShader Device (Subzero)');
  assert.equal(shortGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'Intel UHD Graphics 620');
});

// ---------- 螢幕更新率 ----------

/** 有一點抖動的間隔（毫秒），用固定的波形，不用亂數 */
const jitter = (ms, i, amp = 0.6) => ms + Math.sin(i * 12.9898) * amp;
const feed = (meter, list) => list.forEach((ms) => meter.add(ms / 1000));
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

test('更新率：60、120、144、165Hz 都量得出來', () => {
  for (const hz of [60, 75, 120, 144, 165, 240]) {
    const m = createRefreshMeter();
    feed(m, times(240, (i) => jitter(1000 / hz, i, 0.15)));
    assert.equal(m.hz, hz);
  }
});

test('更新率：慢的電腦不會把自己的慢誤認成螢幕 30Hz', () => {
  // 從頭到尾都慢：最低當作 60
  const slow = createRefreshMeter();
  feed(slow, times(600, (i) => jitter(33.3, i)));
  assert.equal(slow.hz, 60);
  // 大廳量到 120，比賽中畫不完、每幀都多等一次垂直同步（16.7），一分鐘內不往下修太多也不低於 60
  const busy = createRefreshMeter();
  feed(busy, times(240, (i) => jitter(8.33, i, 0.1)));
  assert.equal(busy.hz, 120);
  feed(busy, times(600, (i) => jitter(i % 5 ? 16.67 : 25, i, 0.1)));
  assert.equal(busy.hz, 120, '10 秒內還是 120');
  feed(busy, times(1200, (i) => jitter(50, i)));
  assert.equal(busy.hz, 60, '真的一直都慢才往下修，而且最低 60');
});

test('更新率：忽快忽慢（一半的幀多等一次垂直同步）還是量得到真正的更新率', () => {
  const m = createRefreshMeter();
  feed(m, times(600, (i) => (i % 3 === 0 ? 16.67 : i % 3 === 1 ? 33.33 : 50)));
  assert.equal(m.hz, 60);
  const fast = createRefreshMeter();
  feed(fast, times(600, (i) => jitter(i % 2 ? 6.94 : 13.89, i, 0.2)));
  assert.equal(fast.hz, 144);
  // 時間戳抖動比較大（±1.5 毫秒）也不會把 100Hz 量成 120
  const shaky = createRefreshMeter();
  feed(shaky, times(600, (i) => jitter(10, i, 1.5)));
  assert.equal(shaky.hz, 100);
});

test('更新率：切換分頁的停頓不算，換到比較慢的螢幕會隨時間修正', () => {
  const m = createRefreshMeter();
  feed(m, times(300, (i) => (i % 100 === 50 ? 4000 : jitter(6.94, i, 0.1))));
  assert.equal(m.hz, 144);
  // 視窗拖到 60Hz 螢幕：20 秒以後改成 60
  feed(m, times(600, (i) => jitter(16.67, i, 0.2)));
  assert.equal(m.hz, 144, '10 秒還不改');
  feed(m, times(1200, (i) => jitter(16.67, i, 0.2)));
  assert.equal(m.hz, 60);
  // 拖回來：很快就認得
  feed(m, times(200, (i) => jitter(6.94, i, 0.1)));
  assert.equal(m.hz, 144);
});

// ---------- 自動畫質調整 ----------

/**
 * 模擬一台電腦：cost(level) 是這一級每幀要算幾毫秒，螢幕 hz 有垂直同步（畫不完就多等一次）。
 * 先在大廳跑 2 秒（很輕），再比賽 seconds 秒
 */
function simulate({ hz, kind, cost, seconds = 180, max = 1.5 }) {
  const meter = createRefreshMeter();
  const vsync = 1000 / hz;
  for (let i = 0; i < hz * 2; i++) meter.add(jitter(vsync, i, 0.1) / 1000);
  const levels = [];
  let rises = 0;
  const tuner = createResolutionTuner(max, () => {
    if (tuner.level < levels.at(-1)) rises++;
    levels.push(tuner.level);
  }, {
    effects: true, min: 0.5, start: startLevel(kind, max, 0.5), target: () => Math.min(targetFps(kind), meter.hz),
  });
  const startAt = tuner.level;
  levels.push(startAt);
  let t = 0;
  const late = [];
  while (t < seconds * 1000) {
    const ms = Math.ceil(cost(tuner.level) / vsync - 1e-9) * vsync;
    t += ms;
    meter.add(ms / 1000);
    tuner.frame(ms / 1000);
    if (t > (seconds - 30) * 1000) late.push(ms);
  }
  const fps = (late.length * 1000) / late.reduce((a, b) => a + b, 0);
  return { tuner, levels: levels.slice(1), rises, startAt, fps, hz: meter.hz };
}

test('自動調整：60Hz 螢幕跑滿 60 就是達標，獨立顯示卡也不會一直降', () => {
  const r = simulate({ hz: 60, kind: 'discrete', cost: () => 14 });
  assert.equal(r.hz, 60);
  assert.equal(r.startAt, 0, '獨立顯示卡從最高開始');
  assert.deepEqual(r.levels, [], '一直維持全開');
  assert.ok(r.fps > 59);
});

test('自動調整：120Hz 螢幕配獨立顯示卡，降到守得住 120 為止，不會來回跳', () => {
  // 每降一級省 12%：第 0 級 14 毫秒（只有 60 幀），第 5 級以後才進得了 8.3 毫秒
  const r = simulate({ hz: 120, kind: 'discrete', cost: (l) => 14 * 0.88 ** l });
  assert.equal(r.hz, 120);
  assert.ok(r.tuner.level >= 5, `${r.tuner.level}`);
  assert.ok(r.fps > 110, `${r.fps}`);
  // 達到 120 時看不出還有沒有餘裕，只能偶爾試著升一級；變慢就退回，等待一次比一次久，三分鐘內只試幾次
  assert.ok(r.rises <= 4, `${r.rises}：${r.levels.join(',')}`);
  assert.equal(r.levels.at(-1), r.tuner.level);
});

test('自動調整：144／165Hz 螢幕配獨立顯示卡，目標是 120，不要求跑滿螢幕', () => {
  const r = simulate({ hz: 144, kind: 'discrete', cost: () => 6.5 });
  assert.equal(r.hz, 144);
  assert.equal(r.tuner.target, 120);
  assert.deepEqual(r.levels, [], '跑得到 144 就維持全開');
  const fast = simulate({ hz: 165, kind: 'discrete', cost: (l) => 9 * 0.88 ** l, seconds: 60 });
  assert.equal(fast.hz, 165);
  assert.equal(fast.tuner.target, 120);
  assert.ok(fast.fps > 110, `${fast.fps}`);
});

test('自動調整：內建顯示卡從低一點的等級開始，守得住 60', () => {
  const max = 1.5;
  const start = startLevel('integrated', max, 0.5);
  assert.ok(start > 3 && effectLevel(start, max, 0.5).ratio <= 1, '先關 SSR、降光束和反鋸齒，解析度不超過螢幕');
  assert.ok(effectLevel(start, max, 0.5).ratio > 0.5, '還有往下降的空間');
  for (const hz of [60, 120]) {
    const r = simulate({ hz, kind: 'integrated', cost: (l) => 30 * 0.85 ** l });
    assert.equal(r.tuner.target, 60);
    assert.ok(r.fps > 55, `${r.fps}`);
    assert.ok(r.rises <= 6, `${r.rises}：${r.levels.join(',')}`);
  }
});

test('自動調整：怎麼降都不夠快的電腦降到底，螢幕還是當 60Hz', () => {
  const r = simulate({ hz: 60, kind: 'integrated', cost: () => 40, seconds: 60 });
  assert.equal(r.tuner.level, r.tuner.top);
  assert.equal(r.hz, 60);
  assert.equal(effectLevel(lowestLevel(1.5, 0.5), 1.5, 0.5).ratio, 0.5, '最低解析度 0.5 倍');
});

test('追 120 幀不會把畫面降到糊：守得住 60 就停在解析度 1 倍以上，守不住 60 才繼續降', () => {
  const run = (fps) => {
    const tuner = createResolutionTuner(1.5, () => {}, { effects: true, min: 0.5, target: 120 });
    for (let i = 0; i < 90 * fps; i++) tuner.frame(1 / fps);
    return tuner;
  };
  const soft = softLevel(1.5, 0.5);
  assert.ok(effectLevel(soft, 1.5, 0.5).ratio >= 1);
  for (const fps of [100, 80, 62]) {
    const t = run(fps);
    assert.equal(t.level, soft, `${fps} 幀停在第 ${soft} 級`);
    assert.ok(t.ratio >= 1);
  }
  assert.equal(run(45).level, run(45).top, '不到 60 幀才降到底');
  assert.equal(run(120).level, 0, '跑得到 120 就維持最高');
});
