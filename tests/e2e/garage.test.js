// 端對端測試：手機車庫（3D 預覽、挑角色配備、記住選擇、小螢幕不破版）和速度等級
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { goTo } from './helpers.js';
import { createApp } from '../../server/app.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

let app;
let base;
let browser;
const errors = [];

before(async () => {
  app = createApp({ port: 0, host: '127.0.0.1', screenGraceMs: 5000 });
  const port = await app.start();
  base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await app?.stop();
});

async function openPage(options, url) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  return page;
}

async function join(screen, name, options = devices['Pixel 7']) {
  const code = await screen.evaluate(() => window.__party.code);
  const phone = await openPage(options, `${base}/play?room=${code}`);
  await phone.fill('#nameInput', name);
  await phone.click('#joinBtn');
  await phone.waitForSelector('#lobbyView:not([hidden])');
  return phone;
}

async function openScreen() {
  const screen = await openPage({ viewport: { width: 1600, height: 900 } }, `${base}/`);
  await screen.waitForFunction(() => window.__party?.code);
  return screen;
}

const pickOf = (screen, index = 0) => screen.evaluate((i) => [...window.__party.loadouts.values()][i], index);

/** 按鈕都要在畫面裡、按得到，整頁不可以橫向捲動 */
async function assertFits(phone, label) {
  const report = await phone.evaluate(() => {
    const out = [];
    const { innerWidth: w, innerHeight: h } = window;
    if (document.documentElement.scrollWidth > w + 1) out.push('橫向捲動');
    for (const sel of ['#garageDone', '#garageNext', '#garageBack', '#garageRandom', '#garageTabs button', '#statBars .stat', '#garageStage']) {
      for (const node of document.querySelectorAll(sel)) {
        const r = node.getBoundingClientRect();
        if (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1 || r.height < 8) out.push(`${sel} ${Math.round(r.top)}-${Math.round(r.bottom)}/${h}`);
      }
    }
    for (const sel of ['#garageStage', '#optionList']) {
      const r = document.querySelector(sel).getBoundingClientRect();
      if (r.height < 100) out.push(`${sel} 太矮 ${Math.round(r.height)}`);
    }
    return out;
  });
  assert.deepEqual(report, [], label);
}

test('手機車庫：3D 預覽會轉也能拖、換裝立刻送到主畫面、重整後還記得', async () => {
  const screen = await openScreen();
  const phone = await join(screen, '阿明');
  await screen.waitForFunction(() => window.__party.loadouts.size === 1);
  assert.equal((await pickOf(screen)).char, 'bear');

  await goTo(phone, screen, 'gear');
  await phone.waitForFunction(() => window.__pad.garage3d?.frames > 5);
  assert.equal(await phone.isVisible('#garageNo3d'), false);
  assert.ok((await phone.evaluate(() => window.__pad.garage3d.triangles)) > 1000);
  assert.equal(await phone.locator('#garageStage canvas').count(), 1);
  assert.equal(await phone.locator('#statBars .stat').count(), 7);
  assert.equal(await phone.locator('#optionList .option').count(), 10);
  assert.deepEqual(await phone.$$eval('#statBars b', (els) => els.map((e) => e.textContent)), Array(7).fill('6'));

  await phone.click('.option[data-id="robot"]');
  await screen.waitForFunction(() => [...window.__party.loadouts.values()][0].char === 'robot');
  assert.equal(await phone.locator('#statBars .stat[data-stat="speed"] b').textContent(), '8');
  await screen.waitForFunction(() => document.querySelector('#gearList .who').textContent === '鐵罐');

  for (const [slot, id] of [['body', 'ox'], ['engine', 'volt'], ['tyre', 'mud'], ['glider', 'sail']]) {
    await phone.click(`#garageTabs [data-slot="${slot}"]`);
    assert.equal(await phone.locator('#optionList .option').count(), 6);
    await phone.click(`.option[data-id="${id}"]`);
  }
  await screen.waitForFunction(() => [...window.__party.loadouts.values()][0].glider === 'sail');

  // 拖曳可以轉車子
  const box = await phone.locator('#garageStage canvas').boundingBox();
  await phone.mouse.move(box.x + 40, box.y + box.height / 2);
  await phone.mouse.down();
  await phone.mouse.move(box.x + 240, box.y + box.height / 2, { steps: 5 });
  await phone.mouse.up();

  // 一直換裝，顯示卡上的幾何數量不會跟著增加
  for (let i = 0; i < 12; i++) await phone.click('#garageRandom');
  await phone.waitForTimeout(300);
  assert.ok((await phone.evaluate(() => window.__pad.garage3d.geometries)) <= 8);
  await phone.click('#garageTabs [data-slot="char"]');
  await phone.click('.option[data-id="owl"]');
  await screen.waitForFunction(() => [...window.__party.loadouts.values()][0].char === 'owl');
  await phone.click('#garageBack');
  await phone.waitForSelector('#lobbyView:not([hidden])');
  assert.equal(await phone.locator('#garageStage canvas').count(), 0, '離開車庫要放掉 3D');

  await phone.reload();
  await phone.waitForSelector('#lobbyView:not([hidden])');
  await goTo(phone, screen, 'gear');
  await phone.waitForSelector('.option[data-id="owl"][aria-pressed="true"]');

  // 主畫面重整後，手機會把配備再送一次
  await screen.reload();
  await screen.waitForFunction(() => [...(window.__party?.loadouts?.values() ?? [])][0]?.char === 'owl');
  await phone.context().close();
  await screen.context().close();
});

test('亂傳的配備和速度等級不會弄壞主畫面', async () => {
  const screen = await openScreen();
  const code = await screen.evaluate(() => window.__party.code);
  const phone = await openPage(devices['Pixel 7'], `${base}/play`);
  await phone.evaluate(async (room) => {
    const ws = new WebSocket(`ws://${location.host}/ws?role=controller&room=${room}&cid=hacker1234&name=x`);
    await new Promise((resolve) => {
      ws.onopen = resolve;
    });
    ws.send(JSON.stringify({ t: 'pick', loadout: { char: '<img src=x onerror=alert(1)>', body: '__proto__', tyre: 7 } }));
    ws.send(JSON.stringify({ t: 'set', cc: 'constructor' }));
    ws.send(JSON.stringify({ t: 'pick' }));
    ws.send(JSON.stringify({ t: 'set', cc: 300 }));
  }, code);
  await screen.waitForFunction(() => window.__party.settings.cc === 300);
  assert.deepEqual(await pickOf(screen), { char: 'bear', body: 'top', engine: 'stock', tyre: 'balloon', glider: 'kite' });
  assert.equal(await screen.locator('.cc-card[data-cc="300"]').getAttribute('aria-pressed'), 'true');
  await phone.context().close();
  await screen.context().close();
});

test('小手機直向和橫向都放得下車庫；隊長改速度、帶著配備開賽', async () => {
  const screen = await openScreen();
  const small = { ...devices['iPhone SE'], viewport: { width: 375, height: 667 } };
  delete small.defaultBrowserType;
  const phone = await join(screen, '小華', small);

  await goTo(phone, screen, 'speed');
  await phone.click('#ccBtns [data-cc="50"]');
  await screen.waitForFunction(() => window.__party.settings.cc === 50);
  await phone.waitForFunction(() => document.getElementById('choiceText').textContent.includes('50cc'));
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  // 每一步的「下一步」不用捲動就按得到
  for (const step of ['speed', 'track']) {
    await goTo(phone, screen, step);
    const next = await phone.locator('#nextBtn').boundingBox();
    assert.ok(next.y >= 0 && next.y + next.height <= 667, `${step} 的下一步在畫面外：${next.y}`);
  }
  await goTo(phone, screen, 'gear');
  await phone.waitForFunction(() => window.__pad.garage3d?.frames > 5);
  await assertFits(phone, '直向');
  await phone.click('.option[data-id="cat"]');
  // 加入時手機會要求全螢幕，全螢幕下不能改視窗大小
  await phone.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : null));
  await phone.setViewportSize({ width: 667, height: 375 });
  await assertFits(phone, '橫向');
  await phone.click('#garageTabs [data-slot="glider"]');
  await phone.click('.option[data-id="delta"]');
  await screen.waitForFunction(() => [...window.__party.loadouts.values()][0].glider === 'delta');

  // 人還在車庫時隊長開賽（用另一支分頁的主畫面按鈕），車庫要自動收掉
  await screen.click('#startBtn');
  await phone.waitForSelector('#padView:not([hidden])');
  assert.equal(await phone.locator('#garageStage canvas').count(), 0);
  const kart = await screen.evaluate(() => {
    const k = window.__party.game.race.karts[0];
    return { loadout: k.loadout, cc: window.__party.game.race.cc };
  });
  assert.equal(kart.loadout.char, 'cat');
  assert.equal(kart.loadout.glider, 'delta');
  assert.equal(kart.cc, 50);
  await phone.context().close();
  await screen.context().close();
});

test('手把顯示備用道具、剩餘次數和能量晶片，小手機放得下', async () => {
  // 用一個假的主畫面開房間，比賽狀態的內容由我們指定
  const host = await openPage({}, `${base}/icon.svg`);
  const code = await host.evaluate(
    () =>
      new Promise((resolve) => {
        window.ws = new WebSocket(`ws://${location.host}/ws?role=screen`);
        window.ws.onmessage = (e) => {
          const msg = JSON.parse(e.data);
          if (msg.type === 'room') resolve(msg.code);
          if (msg.type === 'join') window.joined = msg.player.id;
        };
      }),
  );
  const small = { ...devices['iPhone SE'], viewport: { width: 375, height: 667 } };
  delete small.defaultBrowserType;
  const phone = await openPage(small, `${base}/play?room=${code}`);
  await phone.fill('#nameInput', '阿寶');
  await phone.click('#joinBtn');
  await host.waitForFunction(() => window.joined != null);
  const push = (data) => host.evaluate((d) => window.ws.send(JSON.stringify({ type: 'send', to: window.joined, data: d })), data);
  const sample = { kind: 'race', phase: 'race', rank: 12, total: 50, lap: 2, laps: 3, drift: -1, finished: false };
  await push({ ...sample, item: 'gum', itemName: '泡泡糖陷阱', spare: 'orb', spareName: '追蹤電球', count: 3, coins: 10 });
  await phone.waitForSelector('#padView:not([hidden])');
  assert.equal(await phone.textContent('#itemIcon'), '🍬');
  assert.equal(await phone.textContent('#itemSpare'), '🔮');
  assert.equal(await phone.textContent('#itemCount'), '×3');
  assert.equal(await phone.textContent('#coinText'), '🔋 10');
  const top = await phone.locator('.pad-top').boundingBox();
  const toggle = await phone.locator('#autoGasBtn').boundingBox();
  assert.ok(toggle.x + toggle.width <= top.x + top.width + 1, '頂列不可以擠出去');
  assert.ok(toggle.height < 45, '自動油門按鈕不可以被擠成好幾行');
  await phone.screenshot({ path: process.env.PAD_SHOT || undefined });
  await push({ ...sample, item: null, spare: null, count: 0, coins: 0 });
  await phone.waitForFunction(() => document.getElementById('itemSpare').hidden);
  assert.equal(await phone.isVisible('#itemCount'), false);
  assert.equal(await phone.textContent('#coinText'), '🔋 0');
  await phone.context().close();
  await host.context().close();
});

test('沒有頁面錯誤', () => {
  assert.deepEqual(errors, []);
});
