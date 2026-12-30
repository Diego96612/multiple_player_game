// 端對端測試：在電腦上選角色和配備（3D 預覽、滑鼠與手機遙控、記住選擇、各種人數不破版）和速度等級
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { goTo } from './helpers.js';
import { createApp } from '../../server/app.js';
import { CHARACTERS, DEFAULT_LOADOUT, PARTS, STAT_BASE } from '../../public/games/kart/loadout.js';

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
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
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

/** 看得到的按鈕和 3D 畫面都要在視窗裡 */
const outside = (page, selector) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((n) => n.offsetParent).flatMap((n) => {
  const r = n.getBoundingClientRect();
  const ok = r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1 && r.height >= 20;
  return ok ? [] : [`${n.id || n.className} ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`];
}), selector);

test('角色和配備在電腦上選：滑鼠和手機都能操作、3D 車子跟著換、重整後還記得', async () => {
  const screen = await openScreen();
  const phone = await join(screen, '阿明');
  await screen.waitForFunction(() => window.__party.loadouts.size === 1);
  assert.equal((await pickOf(screen)).char, DEFAULT_LOADOUT.char);
  assert.equal(await screen.evaluate(() => window.__party.gear3d ?? null), null, '還沒到這一步不用開 3D');

  await goTo(phone, screen, 'gear');
  await screen.waitForFunction(() => window.__party.gear3d?.frames > 5);
  assert.ok((await screen.evaluate(() => window.__party.gear3d.triangles)) > 1000);
  assert.equal(await phone.locator('#remoteView canvas').count(), 0, '手機只是遙控器');
  assert.equal(await phone.isVisible('#pickReuse'), false, '第一次玩沒有上次的搭配');
  // 不寫死數量，角色增減時這條才不用跟著改
  assert.equal(await screen.locator('.gear-options .option').count(), CHARACTERS.length);
  assert.deepEqual(await screen.$$eval('.gear-stats b', (els) => els.map((e) => e.textContent)), Array(6).fill('6'));

  // 3D 車子真的畫在那一格裡
  const lit = await screen.evaluate(() => {
    const cv = document.querySelector('.gear-stage canvas');
    const d = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data;
    return d[3];
  });
  assert.ok(lit > 200, '看不到車子');

  // 用滑鼠點電腦
  // 挑一個極速不是 0 的角色，不要寫死 id 和名字，角色換掉時這段才不用跟著改
  const PICK = CHARACTERS.find((c) => c.stats.speed !== 0) ?? CHARACTERS[1];
  await screen.click(`.option[data-id="${PICK.id}"]`);
  await phone.waitForFunction((want) => document.getElementById('pickName').textContent === want, PICK.name);
  assert.equal(await screen.locator('.gear-stats .stat[data-stat="speed"] b').textContent(), String(STAT_BASE + PICK.stats.speed));
  await screen.click('.gear-foot .ok');
  await screen.click('.option[data-id="huracan"]');
  // 換手機遙控
  await phone.waitForFunction(() => window.__pad.lobby.gear.at === 1);
  await phone.click('#pickOk');
  await phone.waitForFunction(() => window.__pad.lobby.gear.at === 2);
  await phone.click('#pickNext');
  // 按了一次「下一個」，所以是預設引擎的後一個；不要寫死 id
  const nextEngine = PARTS.engine[(PARTS.engine.findIndex((e) => e.id === DEFAULT_LOADOUT.engine) + 1) % PARTS.engine.length].id;
  await screen.waitForFunction((want) => [...window.__party.loadouts.values()][0].engine === want, nextEngine);
  assert.equal(await screen.locator('.gear-options .option').count(), 6);
  await phone.click('#pickBack');
  await phone.waitForFunction(() => window.__pad.lobby.gear.at === 1);
  assert.equal((await pickOf(screen)).body, 'huracan');

  // 拖曳可以轉車子；一直換裝，顯示卡上的幾何數量不會跟著增加
  const box = await screen.locator('.gear-stage canvas').boundingBox();
  await screen.mouse.move(box.x + 40, box.y + box.height / 2);
  await screen.mouse.down();
  await screen.mouse.move(box.x + 240, box.y + box.height / 2, { steps: 5 });
  await screen.mouse.up();
  for (let i = 0; i < 12; i++) await screen.click('.gear-foot [aria-label="隨機搭配"]');
  await screen.waitForTimeout(300);
  assert.ok((await screen.evaluate(() => window.__party.gear3d.geometries)) <= 8);

  // 手機記得選好的搭配：手機重整、主畫面重整都不會不見，下次可以直接沿用
  const chosen = await pickOf(screen);
  await phone.waitForFunction((c) => localStorage.getItem('party.loadout') === JSON.stringify(c), chosen);
  await phone.reload();
  await screen.reload();
  await screen.waitForFunction(() => window.__party?.loadouts?.size === 1);
  assert.deepEqual(await pickOf(screen), chosen);
  assert.equal(await screen.locator('.gear-card').count(), 0);
  await goTo(phone, screen, 'gear');
  await phone.click('#pickReuse');
  await screen.waitForFunction(() => window.__party.phase === 'race');
  assert.deepEqual(await screen.evaluate(() => window.__party.game.race.karts[0].loadout), chosen);
  assert.equal(await screen.locator('.gear-card').count(), 0, '開賽前要放掉選車的 3D');
  await phone.context().close();
  await screen.context().close();
});

test('人多人少，電腦上每一格的按鈕都放得下', async () => {
  const screen = await openScreen();
  await screen.setViewportSize({ width: 1366, height: 768 });
  const phone = await join(screen, '隊長');
  await goTo(phone, screen, 'gear');
  const code = await screen.evaluate(() => window.__party.code);
  const helper = await openPage({}, `${base}/icon.svg`);
  let count = 1;
  for (const [total, size] of [[1, 'big'], [2, 'big'], [4, 'mid'], [10, 'small'], [20, 'tiny']]) {
    for (; count < total; count++) {
      await helper.evaluate(([room, n]) => new Promise((resolve) => {
        const ws = new WebSocket(`ws://${location.host}/ws?role=controller&room=${room}&cid=friend-number-${n}&name=${encodeURIComponent('名字很長的朋友' + n)}`);
        (window.all ??= []).push(ws);
        ws.onopen = resolve;
      }), [code, count]);
    }
    await screen.waitForFunction((n) => document.querySelectorAll('.gear-card').length === n, total);
    assert.equal(await screen.getAttribute('#gearList', 'data-size'), size);
    assert.deepEqual(await outside(screen, '#gearList button, .gear-stage, .step-nav button'), [], `${total} 人`);
  }
  for (const p of [phone, helper, screen]) await p.context().close();
});

test('選地圖：每張地圖的卡片在各種螢幕大小都看得完整，不用捲動', async () => {
  const screen = await openScreen();
  const phone = await join(screen, '選圖');
  for (let i = 0; i < 2; i++) {
    const now = await screen.evaluate(() => window.__party.step);
    await phone.waitForFunction((s) => window.__pad.lobby?.step === s, now);
    await phone.click('#nextBtn');
    await screen.waitForFunction((s) => window.__party.step !== s, now);
  }
  for (const [width, height] of [[1280, 720], [1366, 768], [1600, 900], [1920, 1080]]) {
    await screen.setViewportSize({ width, height });
    const seen = await screen.evaluate(() => {
      const list = document.getElementById('trackList');
      const box = [...document.querySelectorAll('.track-btn')].map((b) => b.getBoundingClientRect());
      const foot = document.elementFromPoint(box.at(-1).left + box.at(-1).width / 2, box.at(-1).bottom - 6);
      const corner = document.elementFromPoint(box[2].right - 6, box[2].top + 6); // 右上角不能被 QR Code 蓋住
      return { count: box.length, inside: list.contains(foot) && list.contains(corner), bottom: Math.max(...box.map((b) => b.bottom)) };
    });
    assert.ok(seen.count >= 5 && seen.inside && seen.bottom < height, `${width}x${height}：${JSON.stringify(seen)}`);
  }
  await screen.context().close();
  await phone.context().close();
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
  assert.deepEqual(await pickOf(screen), { ...DEFAULT_LOADOUT });
  assert.equal(await screen.locator('.cc-card[data-cc="300"]').getAttribute('aria-pressed'), 'true');
  await phone.context().close();
  await screen.context().close();
});

test('小手機直向和橫向都放得下遙控器；隊長改速度、帶著配備開賽', async () => {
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
  await phone.waitForSelector('#remoteView:not([hidden])');
  assert.deepEqual(await outside(phone, '#remoteView button, .remote-now'), [], '直向');
  await phone.click('#pickNext');
  // 加入時手機會要求全螢幕，全螢幕下不能改視窗大小
  await phone.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : null));
  await phone.setViewportSize({ width: 667, height: 375 });
  assert.deepEqual(await outside(phone, '#remoteView button, .remote-now'), [], '橫向');
  await phone.click('#pickOk');
  await phone.waitForFunction(() => window.__pad.lobby.gear.at === 1);
  assert.deepEqual(await outside(phone, '#remoteView button, .remote-now'), [], '橫向第二項');

  // 還沒選完就用電腦上的按鈕直接開賽，已經選的要帶進去
  await screen.click('#startBtn');
  await phone.waitForSelector('#padView:not([hidden])');
  const kart = await screen.evaluate(() => {
    const k = window.__party.game.race.karts[0];
    return { loadout: k.loadout, cc: window.__party.game.race.cc };
  });
  // 手機按了一次「下一個」，所以是預設角色的後一個；不要寫死 id
  const afterDefault = CHARACTERS[(CHARACTERS.findIndex((c) => c.id === DEFAULT_LOADOUT.char) + 1) % CHARACTERS.length].id;
  assert.equal(kart.loadout.char, afterDefault);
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
  await push({ ...sample, item: 'turtle', itemName: '烏龜殼', next: 'banana', coins: 10 });
  await phone.waitForSelector('#padView:not([hidden])');
  assert.equal(await phone.getAttribute('#itemIcon', 'data-ico'), 'turtle');
  // 道具格用 item-art 的圖，圖載不到才用像素圖示
  if (await phone.isVisible('#itemArt')) assert.match(await phone.getAttribute('#itemArt', 'src'), /item-art\/turtle\.png$/);
  else assert.ok(await phone.isVisible('#itemIcon'));
  // 道具兩格：按鈕右上角的小格是下一個，不可以擋到其他按鍵
  assert.ok(await phone.isVisible('#nextSlot'));
  assert.equal(await phone.getAttribute('#nextIcon', 'data-ico'), 'banana');
  const slot = await phone.locator('#nextSlot').boundingBox();
  const btn = await phone.locator('#itemBtn').boundingBox();
  assert.ok(slot.x >= btn.x && slot.x + slot.width <= btn.x + btn.width + 1 && slot.y >= btn.y && slot.y + slot.height <= btn.y + btn.height + 1, '小格在道具按鈕裡面');
  assert.equal(await phone.textContent('#coinText'), '10');
  const top = await phone.locator('.pad-top').boundingBox();
  const coins = await phone.locator('.pad-top .coins').boundingBox();
  assert.ok(coins.x + coins.width <= top.x + top.width + 1, '頂列不可以擠出去');
  // 道具框是圓的：大圓比小圓大，兩個都是正圓
  const big = await phone.locator('#itemDisc').boundingBox();
  assert.equal(big.width, big.height);
  assert.ok(big.width > slot.width && slot.width === slot.height, '手上的大、備用的小');
  await phone.screenshot({ path: process.env.PAD_SHOT || undefined });
  await push({ ...sample, item: null, next: null, coins: 0 });
  await phone.waitForFunction(() => document.getElementById('coinText').textContent === '0');
  assert.equal(await phone.isVisible('#nextSlot'), false);
  assert.equal(await phone.textContent('#coinText'), '0');
  await phone.context().close();
  await host.context().close();
});

test('沒有頁面錯誤', () => {
  assert.deepEqual(errors, []);
});
