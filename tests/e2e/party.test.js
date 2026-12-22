// 端對端測試：用真的瀏覽器開主畫面，再開好幾支「手機」掃 QR Code 進來比賽
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createApp } from '../../server/app.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

let app;
let base;
let browser;
const errors = [];

before(async () => {
  app = createApp({ port: 0, host: '127.0.0.1', screenGraceMs: 2000 });
  const port = await app.start();
  base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await app?.stop();
});

async function openScreen(query = '') {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`screen: ${e.message}`));
  await page.goto(`${base}/${query}`);
  await page.waitForFunction(() => window.__party?.code);
  return page;
}

async function openPhone(url, name, device = 'Pixel 7') {
  const ctx = await browser.newContext({ ...devices[device] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(url);
  await page.fill('#nameInput', name);
  await page.click('#joinBtn');
  return page;
}

/** 從主畫面的 QR Code 圖片網址取出手機要開的網址（等同掃描） */
async function scanQr(screen) {
  const src = await screen.getAttribute('#qr', 'src');
  const text = decodeURIComponent(new URL(src, base).searchParams.get('text'));
  return text.replace(/^https?:\/\/[^/]+/, base);
}

test('主畫面用 QR Code 讓手機加入，隊長用手機開賽，跑完回到大廳', async () => {
  const screen = await openScreen('?simSpeed=12');
  const code = await screen.evaluate(() => window.__party.code);
  assert.match(code, /^[A-Z]{4}$/);

  // QR Code 圖片真的載得出來
  await screen.waitForFunction(() => document.getElementById('qr').naturalWidth > 0);
  const joinUrl = await scanQr(screen);
  assert.ok(joinUrl.endsWith(`/play?room=${code}`), joinUrl);

  const a = await openPhone(joinUrl, '阿明');
  const b = await openPhone(joinUrl, '小華', 'iPhone 13');
  const c = await openPhone(joinUrl, '大雄');

  await screen.waitForFunction(() => document.querySelectorAll('#playerList li').length === 3);
  const names = await screen.$$eval('#playerList li', (els) => els.map((e) => e.textContent));
  assert.ok(names[0].includes('阿明') && names[0].includes('隊長'));

  // 只有隊長看得到控制面板
  await a.waitForSelector('#leaderPanel:not([hidden])');
  await b.waitForSelector('#lobbyView:not([hidden])');
  assert.equal(await b.isVisible('#leaderPanel'), false);
  assert.match(await b.textContent('#lobbyText'), /等待隊長/);

  // 隊長從手機改設定
  await a.click('#trackBtns button[data-track="neon"]');
  await screen.waitForFunction(() => window.__party.settings.trackId === 'neon');
  await a.click('[data-step="laps"][data-d="-1"]');
  await a.click('[data-step="laps"][data-d="-1"]');
  await screen.waitForFunction(() => window.__party.settings.laps === 1);
  await a.click('[data-step="bots"][data-d="1"]');
  await screen.waitForFunction(() => window.__party.settings.bots === 1);
  await a.waitForFunction(() => document.getElementById('lapsVal').textContent === '1');

  await a.click('#startBtn');
  await screen.waitForFunction(() => window.__party.phase === 'race');
  await a.waitForSelector('#padView:not([hidden])');
  await b.waitForSelector('#padView:not([hidden])');

  // 等開跑，然後小華按右轉 + 甩尾，確認主畫面收到
  await screen.waitForFunction(() => window.__party.game?.race.phase === 'race');
  const right = await b.$('[data-key="right"]');
  const box = await right.boundingBox();
  await b.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await b.mouse.down();
  await screen.waitForFunction(() => {
    const k = window.__party.game?.race.karts.find((x) => x.name === '小華');
    return k && k.input.steer === 1 && k.input.gas === true;
  });
  await b.mouse.up();
  await screen.waitForFunction(() => window.__party.game?.race.karts.find((x) => x.name === '小華')?.input.steer === 0);

  // 關掉自動油門後就不會自己前進
  await c.click('#autoGasBtn');
  await screen.waitForFunction(() => window.__party.game?.race.karts.find((x) => x.name === '大雄')?.input.gas === false);
  assert.equal(await c.isVisible('#gasBtn'), true);

  // 手機上的名次與圈數會更新
  await a.waitForFunction(() => /第 \d+ 名/.test(document.getElementById('rankText').textContent));
  assert.match(await a.textContent('#lapText'), /圈 1\/1/);

  // 電腦玩家跑完後有 30 秒（加速中）倒數，比賽結束
  await screen.waitForFunction(() => window.__party.phase === 'results', null, { timeout: 30000 });
  const rows = await screen.$$eval('#resultList li', (els) => els.map((e) => e.textContent));
  assert.equal(rows.length, 4);
  assert.match(rows[0], /電腦/);
  await a.waitForSelector('#msgView:not([hidden])');
  assert.match(await a.textContent('#msgTitle'), /第 \d 名/);

  // 隊長手機按「回到大廳」
  await a.waitForSelector('#msgBtn:not([hidden])');
  await a.click('#msgBtn');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  await a.waitForSelector('#lobbyView:not([hidden])');

  assert.deepEqual(errors, []);
  for (const p of [screen, a, b, c]) await p.context().close();
});

test('比賽中加入的人先觀戰；斷線重連拿回同一台車；主畫面重整保留房間', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '一號');
  await a.waitForSelector('#leaderPanel:not([hidden])');
  await a.click('#startBtn');
  await screen.waitForFunction(() => window.__party.phase === 'race');

  // 比賽中才來的人
  const late = await openPhone(url, '遲到王');
  // 主畫面在跑 3D，回覆可能慢一點，等到標題變成觀戰
  await late.waitForFunction(() => /比賽進行中/.test(document.getElementById('msgTitle').textContent));

  // 一號重新整理頁面：自動用同一個身分加入並回到手把
  await a.reload();
  await a.waitForSelector('#padView:not([hidden])');
  const karts = await screen.evaluate(() => window.__party.game.race.karts.map((k) => [k.name, k.connected]));
  assert.deepEqual(karts, [['一號', true]]);

  // 主畫面按回到大廳後重新整理，房間代碼不變、玩家都在
  await screen.evaluate(() => {
    window.__party.game.stop();
  });
  const code = await screen.evaluate(() => window.__party.code);
  await screen.reload();
  await screen.waitForFunction(() => window.__party?.code);
  assert.equal(await screen.evaluate(() => window.__party.code), code);
  await screen.waitForFunction(() => document.querySelectorAll('#playerList li').length === 2);

  assert.deepEqual(errors, []);
  for (const p of [screen, a, late]) await p.context().close();
});

test('沒帶房間代碼的網址也能加入；錯誤代碼會顯示提示', async () => {
  const screen = await openScreen();
  const code = await screen.evaluate(() => window.__party.code);
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.goto(`${base}/play`);
  assert.equal(await page.isVisible('#codeRow'), true);
  // 沒填名字
  await page.fill('#codeInput', 'QQQQ');
  await page.click('#joinBtn');
  assert.match(await page.textContent('#joinError'), /名字/);
  // 錯的代碼
  await page.fill('#nameInput', '測試');
  await page.click('#joinBtn');
  await page.waitForFunction(() => /找不到/.test(document.getElementById('joinError').textContent));
  // 正確代碼
  await page.fill('#codeInput', code.toLowerCase());
  await page.click('#joinBtn');
  await page.waitForSelector('#lobbyView:not([hidden])');
  await screen.waitForFunction(() => document.querySelectorAll('#playerList li').length === 1);
  // 主畫面手動改 QR Code 的網址
  await screen.click('.manual summary');
  await screen.fill('#baseInput', 'http://192.168.50.10:3000');
  await screen.click('#baseApply');
  assert.match(await screen.getAttribute('#qr', 'src'), /192\.168\.50\.10/);
  await screen.fill('#baseInput', '');
  await screen.click('#baseApply');
  assert.doesNotMatch(await screen.getAttribute('#qr', 'src'), /192\.168\.50\.10/);
  await ctx.close();
  await screen.context().close();
});

test('QR Code 指向 localhost 時主畫面會顯示警告', async () => {
  const screen = await openScreen();
  await screen.click('.manual summary');
  await screen.fill('#baseInput', 'http://localhost:3000');
  await screen.click('#baseApply');
  assert.equal(await screen.isVisible('#localWarn'), true);
  await screen.fill('#baseInput', 'http://192.168.1.5:3000');
  await screen.click('#baseApply');
  assert.equal(await screen.isVisible('#localWarn'), false);
  await screen.evaluate(() => localStorage.removeItem('party.joinBase'));
  await screen.context().close();
});

test('主畫面按 Esc 中止比賽，手機回到大廳', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '測試員');
  await a.waitForSelector('#leaderPanel:not([hidden])');
  await a.click('#startBtn');
  await screen.waitForFunction(() => window.__party.phase === 'race');
  await screen.keyboard.press('Escape');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  await a.waitForSelector('#lobbyView:not([hidden])');
  for (const p of [screen, a]) await p.context().close();
});

test('第三人稱：2 人時電視上下分割成兩個 3D 畫面', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '左邊');
  const b = await openPhone(url, '右邊');
  await a.waitForSelector('#leaderPanel:not([hidden])');
  await screen.waitForFunction(() => /分割成 2 格/.test(document.getElementById('viewHint').textContent));
  await a.click('#startBtn');
  await screen.waitForFunction(() => window.__party.game?.mode === 'split');
  await screen.waitForSelector('#game3d:not([hidden])');
  // 手機是一般手把，不跑 3D
  await b.waitForSelector('#padView:not([hidden])');
  assert.equal(await b.evaluate(() => document.getElementById('padView').classList.contains('view3d')), false);
  // 3D 畫布真的有畫東西（取中間一點，不是全黑）
  await screen.waitForTimeout(800);
  // WebGL 畫完、還沒送去顯示前讀取（同一幀的 requestAnimationFrame 裡）
  const lit = await screen.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          const c = document.getElementById('game3d');
          const off = document.createElement('canvas');
          off.width = c.width;
          off.height = c.height;
          const ctx = off.getContext('2d');
          ctx.drawImage(c, 0, 0);
          const d = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 4), 1, 1).data;
          resolve(d[0] + d[1] + d[2]);
        });
      }),
  );
  assert.ok(lit > 30, `3D 畫面是黑的：${lit}`);
  // 比完回大廳時 3D 畫布會收起來
  await screen.keyboard.press('Escape');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  assert.equal(await screen.isHidden('#game3d'), true);
  assert.deepEqual(errors, []);
  for (const p of [screen, a, b]) await p.context().close();
});

test('第三人稱：隊長選「手機畫面」，每支手機畫自己的 3D 畫面', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '手機甲', 'Pixel 7 landscape');
  const b = await openPhone(url, '手機乙', 'iPhone 13 landscape');
  await a.waitForSelector('#leaderPanel:not([hidden])');
  await a.click('#viewBtns button[data-view="phone"]');
  await screen.waitForFunction(() => window.__party.settings.view === 'phone');
  await a.waitForFunction(() => document.querySelector('#viewBtns button[data-view="phone"]').getAttribute('aria-pressed') === 'true');
  await a.click('#startBtn');
  await screen.waitForFunction(() => window.__party.game?.mode === 'phone');
  for (const p of [a, b]) {
    await p.waitForFunction(() => document.getElementById('padView').classList.contains('view3d'));
    await p.waitForFunction(() => window.__pad.view3d && window.__pad.view3d.snaps > 5 && window.__pad.view3d.frames > 3, null, { timeout: 20000 });
  }
  // 手機畫面模式下按鈕還是能操作
  const right = await a.$('[data-key="right"]');
  const box = await right.boundingBox();
  await a.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await a.mouse.down();
  await screen.waitForFunction(() => window.__party.game?.race.karts.find((k) => k.name === '手機甲')?.input.steer === 1);
  await a.mouse.up();
  // 回大廳後手機 3D 停止
  await screen.keyboard.press('Escape');
  await a.waitForSelector('#lobbyView:not([hidden])');
  assert.equal(await a.evaluate(() => window.__pad.view3d), null);
  assert.deepEqual(errors, []);
  for (const p of [screen, a, b]) await p.context().close();
});
