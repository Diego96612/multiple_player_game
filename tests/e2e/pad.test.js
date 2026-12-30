// 端對端測試：手機手把的按鍵邏輯（用假的主畫面收手機送出的操作）
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createApp } from '../../server/app.js';
import { ITEM_IDS } from '../../public/games/kart/items.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

let app;
let base;
let browser;
let host;
let phone;
let cdp;
let roomCode;
const errors = [];

before(async () => {
  app = createApp({ port: 0, host: '127.0.0.1', screenGraceMs: 5000 });
  base = `http://127.0.0.1:${await app.start()}`;
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  host = await (await browser.newContext()).newPage();
  await host.goto(`${base}/icon.svg`);
  const code = await host.evaluate(
    () =>
      new Promise((resolve) => {
        window.ctls = [];
        window.joinedAll = [];
        window.ws = new WebSocket(`ws://${location.host}/ws?role=screen`);
        window.ws.onmessage = (e) => {
          const msg = JSON.parse(e.data);
          if (msg.type === 'room') resolve(msg.code);
          if (msg.type === 'join') window.joined = window.joinedAll.push(msg.player.id) && msg.player.id;
          if (msg.type === 'input' && msg.data.t === 'ctl') window.ctls.push(msg.data);
        };
      }),
  );
  roomCode = code;
  const ctx = await browser.newContext(devices['Pixel 7']);
  phone = await ctx.newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto(`${base}/play?room=${code}`);
  await phone.fill('#nameInput', '阿寶');
  await phone.click('#joinBtn');
  await host.waitForFunction(() => window.joined != null);
  await host.evaluate(() => window.ws.send(JSON.stringify({ type: 'send', to: window.joined, data: { kind: 'race-start', view: 'tv' } })));
  await phone.waitForSelector('#padView:not([hidden])');
  cdp = await ctx.newCDPSession(phone);
});

after(async () => {
  await browser?.close();
  await app?.stop();
});

const center = async (sel) => {
  const b = await phone.locator(sel).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const touches = new Map();
/** 已經按著的手指移動到某個鍵的中央 */
async function finger(id, sel) {
  touches.set(id, await center(sel));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [...touches].map(([i, p]) => ({ ...p, id: i })) });
}
async function press(id, sel) {
  touches.set(id, await center(sel));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [...touches].map(([i, p]) => ({ ...p, id: i })) });
}
async function lift(id) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...touches.get(id), id }] });
  touches.delete(id);
}
async function expectCtl(want) {
  await host.waitForFunction((w) => {
    const c = window.ctls.at(-1);
    return c && Object.entries(w).every(([k, v]) => c[k] === v);
  }, want, { timeout: 3000 }).catch(async () => {
    assert.deepEqual(await host.evaluate(() => window.ctls.at(-1)), want);
  });
}
const label = () => phone.textContent('#brakeText');

test('什麼都沒按：油門自動、不煞車、不甩尾', async () => {
  await expectCtl({ s: 0, g: true, b: false, d: false });
  assert.equal(await phone.locator('#autoGasBtn, #gasBtn, #driftBtn').count(), 0, '沒有自動油門、油門、甩尾鍵');
});

test('只按煞車：是煞車，不甩尾', async () => {
  await press(1, '#brakeBtn');
  await expectCtl({ s: 0, g: false, b: true, d: false });
  assert.equal(await label(), '煞車');
  await lift(1);
  await expectCtl({ g: true, b: false, d: false });
});

test('轉彎時按煞車就是甩尾，放開方向或換方向都不中斷，放開煞車才結束', async () => {
  await press(1, '[data-key="left"]');
  await press(2, '#brakeBtn');
  await expectCtl({ s: -1, g: true, b: true, d: true });
  assert.equal(await label(), '甩尾');
  await lift(1); // 放開方向：還在甩尾
  await expectCtl({ s: 0, g: true, b: true, d: true });
  await press(3, '[data-key="right"]'); // 換方向：還在甩尾
  await expectCtl({ s: 1, g: true, b: true, d: true });
  await lift(2); // 放開煞車：結束
  await expectCtl({ s: 1, g: true, b: false, d: false });
  assert.equal(await label(), '煞車');
  await lift(3);
});

test('先按煞車、之後才轉彎也算甩尾；放開煞車再按要重新判斷', async () => {
  await press(1, '#brakeBtn');
  await expectCtl({ b: true, d: false });
  await press(2, '[data-key="right"]');
  await expectCtl({ s: 1, g: true, b: true, d: true });
  await lift(1);
  await lift(2);
  await expectCtl({ s: 0, g: true, b: false, d: false });
  await press(1, '#brakeBtn');
  await expectCtl({ b: true, d: false, g: false });
  await lift(1);
});

test('左右轉之間可以滑過去換方向，滑到煞車或道具不會誤觸', async () => {
  await press(1, '[data-key="left"]');
  await expectCtl({ s: -1, b: false });
  await finger(1, '[data-key="right"]');
  await expectCtl({ s: 1, b: false, d: false });
  await finger(1, '#brakeBtn');
  await finger(1, '#itemBtn');
  await expectCtl({ s: 1, b: false, d: false });
  await lift(1);
  await expectCtl({ s: 0, b: false });
});

test('切到別的 App：全部放開，甩尾也結束', async () => {
  await press(1, '[data-key="left"]');
  await press(2, '#brakeBtn');
  await expectCtl({ d: true });
  await phone.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expectCtl({ s: 0, g: true, b: false, d: false });
  touches.clear();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
});

test('鍵盤：下鍵或空白鍵是煞車，加方向鍵就是甩尾，沒有上鍵', async () => {
  await phone.keyboard.down('ArrowDown');
  await expectCtl({ g: false, b: true, d: false });
  await phone.keyboard.down('ArrowLeft');
  await expectCtl({ s: -1, g: true, b: true, d: true });
  await phone.keyboard.up('ArrowLeft');
  await expectCtl({ s: 0, b: true, d: true });
  await phone.keyboard.up('ArrowDown');
  await expectCtl({ s: 0, g: true, b: false, d: false });
  await phone.keyboard.down('ArrowUp');
  await phone.keyboard.up('ArrowUp');
  await expectCtl({ s: 0, g: true, b: false, d: false });
});

test('手機版面：左轉右轉各佔一半，煞車在左轉上面、道具在右轉上面，貼著中線', async () => {
  const box = async (sel) => phone.locator(sel).boundingBox();
  const [l, r, b, i] = [await box('[data-key="left"]'), await box('[data-key="right"]'), await box('#brakeBtn'), await box('#itemBtn')];
  const w = phone.viewportSize().width;
  assert.ok(Math.abs(l.width - r.width) < 1 && l.x + l.width < w / 2 && r.x > w / 2);
  assert.ok(b.y + b.height <= l.y && i.y + i.height <= r.y, '煞車與道具在上面');
  assert.ok(b.x === l.x && i.x === r.x && b.width === l.width && i.width === r.width, '直的對齊左右轉');
  assert.ok(l.height > b.height && r.height > i.height, '左右轉比較大');
  assert.ok(b.width > 120 && i.width > 120, '夠寬');
  assert.deepEqual(errors, []);
});

// 道具圖不可以太小：四種尺寸，有或沒有 3D，大圓的圖要夠大、不超出圓框，小圓約六成大，兩個圓不重疊
const SIZES = [
  { name: '直 390×844', w: 390, h: 844, minArt: 88 },
  { name: '直 360×640', w: 360, h: 640, minArt: 72 },
  { name: '橫 844×390', w: 844, h: 390, minArt: 56 },
  { name: '橫 667×375', w: 667, h: 375, minArt: 56 },
];
for (const size of SIZES) {
  for (const view3d of [false, true]) {
    test(`道具圓框的圖夠大：${size.name}${view3d ? '（3D）' : ''}`, async () => {
      const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(`${base}/play?room=${roomCode}`);
      await p.fill('#nameInput', '量圖');
      await p.click('#joinBtn');
      await host.waitForFunction(() => window.joinedAll.length >= 2 && window.joinedAll.at(-1) !== window.joinedAll[0]);
      const id = await host.evaluate(() => window.joined);
      const push = (data) => host.evaluate(([to, d]) => window.ws.send(JSON.stringify({ type: 'send', to, data: d })), [id, data]);
      await push({ kind: 'race-start', view: 'tv' });
      await p.waitForSelector('#padView:not([hidden])');
      if (view3d) await p.evaluate(() => document.getElementById('padView').classList.add('view3d'));
      await push({ kind: 'race', phase: 'race', rank: 2, total: 4, lap: 1, laps: 3, drift: -1, finished: false, coins: 0, item: ITEM_IDS[0], itemName: '甲', next: ITEM_IDS[1] });
      await p.waitForSelector('#itemArt:not([hidden])');
      await p.waitForSelector('#nextArt:not([hidden])');
      const box = (sel) => p.locator(sel).boundingBox();
      const [art, disc, nart, ndisc] = [await box('#itemArt'), await box('#itemDisc'), await box('#nextArt'), await box('#nextSlot')];
      assert.ok(art.width >= size.minArt, `大圖 ${art.width}px 小於 ${size.minArt}px`);
      assert.equal(disc.width, disc.height, '大圓是正圓');
      assert.ok(art.x >= disc.x && art.y >= disc.y && art.x + art.width <= disc.x + disc.width && art.y + art.height <= disc.y + disc.height, '圖在圓框裡面');
      assert.ok(art.width <= (disc.width * 12) / 16 + 0.5, '圖不超出圓框的內圈');
      assert.ok(ndisc.width / disc.width > 0.55 && ndisc.width / disc.width < 0.7, `小圓約六成大（${ndisc.width}/${disc.width}）`);
      assert.ok(nart.width >= 30 && nart.x >= ndisc.x && nart.x + nart.width <= ndisc.x + ndisc.width && nart.y >= ndisc.y && nart.y + nart.height <= ndisc.y + ndisc.height, `小圖認得出來（${nart.width}px）且在小圓裡面`);
      const apart = disc.x + disc.width <= ndisc.x || ndisc.x + ndisc.width <= disc.x || disc.y + disc.height <= ndisc.y || ndisc.y + ndisc.height <= disc.y;
      assert.ok(apart, '兩個圓不重疊');
      for (const b of [disc, ndisc]) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= size.w && b.y + b.height <= size.h, '圓框在螢幕裡面');
      const brake = await p.locator('#brakeText').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      assert.ok(brake >= 30, `煞車字 ${brake}px 要看得清楚`);
      await p.screenshot({ path: process.env.PAD_SHOT_DIR ? `${process.env.PAD_SHOT_DIR}/${size.name}${view3d ? '-3d' : ''}.png` : undefined });
      await ctx.close();
    });
  }
}

test('沒有頁面錯誤', () => {
  assert.deepEqual(errors, []);
});
