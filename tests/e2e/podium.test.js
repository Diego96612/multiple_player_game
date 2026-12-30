// 瀏覽器測試：比完賽先播頒獎，隊長手機可以略過，名次表之後再來一場；不略過也會自己播完；主畫面按 Enter 也能略過
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goTo, setupParty, startRace } from './helpers.js';

const party = setupParty();
const { openScreen, openPhone, scanQr, errors } = party;

/** 隊長把比賽設成 1 圈、加 1 台電腦車，再開賽（電腦車會先跑完，60 秒後比賽結束；加速中） */
async function quickRace(screen, leader) {
  await goTo(leader, screen, 'speed');
  while ((await screen.evaluate(() => window.__party.settings.laps)) > 1) {
    const laps = await screen.evaluate(() => window.__party.settings.laps);
    await leader.click('[data-step="laps"][data-d="-1"]');
    await screen.waitForFunction((n) => window.__party.settings.laps < n, laps);
  }
  if ((await screen.evaluate(() => window.__party.settings.bots)) === 0) {
    await leader.click('[data-step="bots"][data-d="1"]');
    await screen.waitForFunction(() => window.__party.settings.bots === 1);
  }
  await startRace(screen, [leader]);
  // 沒有顯示卡時每一格要畫很久，縮小視窗才不會等太久
  await screen.setViewportSize({ width: 480, height: 270 });
}

test('頒獎：比完先播 3D 頒獎，手機看到自己的名次，隊長按「略過」→ 名次表 → 再來一場', async () => {
  const screen = await openScreen('?simSpeed=12');
  const a = await openPhone(await scanQr(screen), '阿明');
  await quickRace(screen, a);

  await screen.waitForFunction(() => window.__party.phase === 'podium', null, { timeout: 90_000 });
  const info = await screen.evaluate(() => ({ podium: window.__party.game?.podium, hidden3d: document.getElementById('game3d').hidden, hint: document.getElementById('resultsView').hidden }));
  assert.ok(info.podium, '主畫面在播頒獎');
  assert.ok(info.podium.slots.includes(0), '至少有冠軍上台');
  assert.equal(info.hidden3d, false, '3D 畫面看得到');
  assert.equal(info.hint, true, '頒獎時名次表還沒出現（秒數不倒數）');
  // 手機：自己的名次，隊長有「略過」
  await a.waitForFunction(() => /第 \d+ 名/.test(document.getElementById('msgTitle').textContent));
  await a.waitForSelector('#msgBtn:not([hidden])');
  assert.equal((await a.textContent('#msgBtn')).trim(), '略過');
  await a.click('#msgBtn');
  await screen.waitForFunction(() => window.__party.phase === 'results');
  assert.match(await screen.textContent('#resultsHint'), /^(20|19) 秒後/, '名次表出來才開始倒數');
  assert.equal(await screen.evaluate(() => window.__party.game), null, '頒獎的 3D 已經放掉');
  // 到了名次表，同一顆按鈕變成「再來一場」
  await a.waitForFunction(() => document.getElementById('msgBtn').textContent === '再來一場' && !document.getElementById('msgBtn').hidden);
  await a.click('#msgBtn');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  assert.equal(await screen.evaluate(() => window.__party.step), 'speed');

  assert.deepEqual(errors, []);
  for (const p of [screen, a]) await p.context().close();
});

test('頒獎不略過也會自己播完接名次表；下一場在主畫面按 Enter 也能略過', async () => {
  const screen = await openScreen('?simSpeed=12');
  const a = await openPhone(await scanQr(screen), '小華');
  await quickRace(screen, a);

  await screen.waitForFunction(() => window.__party.phase === 'podium', null, { timeout: 90_000 });
  // 頒獎時間會往前走，最後自己換成名次表
  const t0 = await screen.evaluate(() => window.__party.game.podium.t);
  await screen.waitForFunction((t) => (window.__party.game?.podium?.t ?? 99) > t, t0);
  await screen.waitForFunction(() => window.__party.phase === 'results', null, { timeout: 60_000 });
  assert.equal(await screen.isVisible('#resultList'), true);
  assert.match(await screen.textContent('#resultsHint'), /^(20|19|18) 秒後/);

  // 再來一場，這次在主畫面按 Enter 略過
  await screen.click('#againBtn');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  await screen.setViewportSize({ width: 1600, height: 900 });
  await quickRace(screen, a);
  await screen.waitForFunction(() => window.__party.phase === 'podium', null, { timeout: 90_000 });
  await screen.keyboard.press('Enter');
  await screen.waitForFunction(() => window.__party.phase === 'results');
  await a.waitForFunction(() => document.getElementById('msgBtn').textContent === '再來一場');
  // Esc 照舊回大廳
  await screen.keyboard.press('Escape');
  await screen.waitForFunction(() => window.__party.phase === 'lobby' && window.__party.step === 'join');

  assert.deepEqual(errors, []);
  for (const p of [screen, a]) await p.context().close();
});
