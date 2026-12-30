// 端對端測試：比賽前的道具說明頁（主畫面每種道具一張卡片、四種解析度不溢出、圖載不到的退回、手機清單）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devices, goTo, setupParty } from './helpers.js';
import { STEPS } from '../../public/flow.js';
import { ITEM_IDS, ITEMS, RULES, describe } from '../../public/games/kart/items.js';
import { CONFIG } from '../../public/games/kart/engine.js';

const party = setupParty();
const noArt = (page) => page.route('**/item-art/*.png', (r) => r.fulfill({ status: 404, body: '' })); // 模擬圖檔載不到
const SHOTS = process.env.ITEM_SHOTS; // 設了就把畫面存到這個資料夾，給人眼檢查

async function setup(viewport = { width: 1600, height: 900 }, setupPage) {
  const screen = await party.openScreen('', setupPage);
  await screen.setViewportSize(viewport);
  const phone = await party.openPhone(await party.scanQr(screen), '隊長', 'Pixel 7');
  await phone.waitForSelector('#lobbyView:not([hidden])');
  await goTo(phone, screen, 'items');
  await screen.waitForSelector('.step-items:not([hidden]) .item-list article');
  return { screen, phone };
}

test('步驟列多了「道具」，順序在地圖和角色與配備之間', async () => {
  const { screen, phone } = await setup();
  const names = await screen.$$eval('#stepBar li', (li) => li.map((x) => x.textContent));
  assert.equal(names.length, STEPS.length);
  assert.deepEqual(names.slice(-3), ['地圖', '道具', '角色與配備']);
  assert.equal(await screen.evaluate(() => window.__party.step), 'items');
  // 沒有準備好的人，不會自動開賽
  assert.equal(await screen.evaluate(() => window.__party.phase), 'lobby');
  await phone.context().close();
  await screen.context().close();
});

test('主畫面每種道具一張卡片：內容來自 ITEMS 和 CONFIG，圖載不到時退回像素圖示', async () => {
  const { screen, phone } = await setup(undefined, noArt);
  const cards = await screen.$$eval('.item-list article', (a) => a.map((x) => ({ id: x.dataset.item, name: x.querySelector('strong').textContent, desc: x.querySelector('small').textContent, ico: !!x.querySelector('.item-art .ico[data-ico]'), img: !!x.querySelector('.item-art img') })));
  assert.deepEqual(cards.map((c) => c.id), ITEM_IDS);
  for (const c of cards) {
    assert.equal(c.name, ITEMS[c.id].name);
    assert.equal(c.desc, describe(ITEMS[c.id].desc, CONFIG));
    assert.ok(!c.desc.includes('{'), c.desc);
  }
  // 圖檔還沒做出來（404），一定要退回像素圖示，不能留破圖
  await screen.waitForFunction(() => document.querySelectorAll('.item-art img').length === 0);
  assert.ok(cards.every((c) => c.ico || c.img));
  const broken = await screen.$$eval('.item-art img', (imgs) => imgs.filter((i) => i.complete && !i.naturalWidth).length);
  assert.equal(broken, 0);
  const rules = await screen.$$eval('.rule-list p', (a) => a.map((x) => [x.dataset.item, x.querySelector('small').textContent]));
  assert.deepEqual(rules.map((r) => r[0]), Object.keys(RULES));
  for (const [id, text] of rules) assert.equal(text, describe(RULES[id].desc, CONFIG));
  assert.ok(rules[0][1].includes('0.75%') && rules[1][1].includes(`${CONFIG.spinTime} 秒`));
  // 排成兩列（七、八種道具四欄，六種以內三欄）
  const rows = await screen.$$eval('.item-list article', (a) => [...new Set(a.map((x) => Math.round(x.getBoundingClientRect().top)))].length);
  const cols = await screen.$$eval('.item-list article', (a) => [...new Set(a.map((x) => Math.round(x.getBoundingClientRect().left)))].length);
  assert.deepEqual([cols, rows], [Math.ceil(ITEM_IDS.length / 2), 2]);
  await phone.context().close();
  await screen.context().close();
});

test('圖載得到時顯示圖，不顯示像素圖示', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');
  const { screen, phone } = await setup(undefined, (page) => page.route('**/item-art/*.png', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: png })));
  await screen.waitForFunction((n) => [...document.querySelectorAll('.item-list .item-art img')].length === n && [...document.querySelectorAll('.item-art img')].every((i) => i.naturalWidth > 0), ITEM_IDS.length);
  assert.equal(await screen.locator('.item-list .item-art .ico').count(), 0);
  await phone.context().close();
  await screen.context().close();
});

test('四種常見解析度：不用捲動、不溢出、卡片不重疊', async () => {
  for (const [width, height] of [[1280, 720], [1366, 768], [1600, 900], [1920, 1080]]) {
    const { screen, phone } = await setup({ width, height });
    if (SHOTS && (width === 1366 || width === 1920)) await screen.screenshot({ path: `${SHOTS}/screen-${width}.png` });
    const r = await screen.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const step = document.querySelector('.step-items');
      const items = [...document.querySelectorAll('.item-list article, .rule-list p')].map((x) => x.getBoundingClientRect());
      const overflow = [...document.querySelectorAll('.item-list article, .rule-list p')].filter((x) => x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1).length;
      const overlap = items.some((a, i) => items.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      const card = document.querySelector('.item-list article');
      const art = card.querySelector('.item-art').getBoundingClientRect();
      const font = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize);
      return {
        descPx: font('.item-list small'),
        rulePx: font('.rule-list small'),
        namePx: font('.item-list strong'),
        artRatio: art.height / card.getBoundingClientRect().height,
        pageScroll: document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1,
        stepScroll: step.scrollHeight > step.clientHeight + 1,
        overflow,
        overlap,
        nextVisible: box('#nextBtn').bottom <= innerHeight && box('#nextBtn').right <= innerWidth,
        inside: items.every((b) => b.left >= 0 && b.right <= innerWidth && b.top >= box('.step-items').top - 1 && b.bottom <= box('.step-items').bottom + 1),
      };
    });
    const tag = `${width}x${height}`;
    // 給坐在電視前的人看：說明字至少 22px（1366×768）或 28px（1920×1080），圖約佔卡片高度八成
    if (width === 1366) assert.ok(r.descPx >= 22, `${tag} 說明只有 ${r.descPx}px`);
    if (width === 1920) assert.ok(r.descPx >= 28, `${tag} 說明只有 ${r.descPx}px`);
    assert.ok(r.namePx > r.descPx && r.rulePx >= 18, `${tag} 字級 ${r.namePx}/${r.descPx}/${r.rulePx}`);
    assert.ok(r.artRatio >= 0.7 && r.artRatio <= 0.95, `${tag} 圖佔卡片高度 ${r.artRatio}`);
    assert.equal(r.pageScroll, false, `${tag} 頁面要捲動`);
    assert.equal(r.stepScroll, false, `${tag} 這一頁要捲動`);
    assert.equal(r.overflow, 0, `${tag} 卡片文字溢出`);
    assert.equal(r.overlap, false, `${tag} 卡片重疊`);
    assert.ok(r.nextVisible && r.inside, `${tag} 超出畫面`);
    await phone.context().close();
    await screen.context().close();
  }
});

test('手機：隊長有上一步、下一步，其他人看到等待提示，都能捲動看全部道具', async () => {
  const screen = await party.openScreen();
  const url = await party.scanQr(screen);
  const leader = await party.openPhone(url, '隊長', 'Pixel 7', noArt);
  await leader.waitForSelector('#lobbyView:not([hidden])');
  const other = await party.openPhone(url, '路人', 'iPhone 13', noArt);
  await other.waitForSelector('#lobbyView:not([hidden])');
  await goTo(leader, screen, 'items');
  for (const phone of [leader, other]) {
    await phone.waitForFunction(() => window.__pad.lobby?.step === 'items');
    const rows = await phone.$$eval('#itemRef .ref-row', (a) => a.map((x) => [x.dataset.item, x.querySelector('strong').textContent, x.querySelector('small').textContent]));
    assert.deepEqual(rows.slice(0, ITEM_IDS.length).map((r) => r[0]), ITEM_IDS);
    assert.equal(rows.length, ITEM_IDS.length + Object.keys(RULES).length);
    for (const [id, name, desc] of rows.slice(0, ITEM_IDS.length)) {
      assert.equal(name, ITEMS[id].name);
      assert.equal(desc, describe(ITEMS[id].desc, CONFIG));
    }
    await phone.waitForFunction(() => [...document.querySelectorAll('#itemRef .ref-art img')].length === 0);
    assert.ok(await phone.isVisible('#itemRef'));
    const scrolls = await phone.$eval('#itemRef', (e) => getComputedStyle(e).overflowY === 'auto');
    assert.ok(scrolls);
    const page = await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    assert.ok(page, '手機不可以橫向溢出');
  }
  assert.ok(await leader.isVisible('#nextBtn') && await leader.isVisible('#backBtn'));
  assert.equal(await other.isVisible('#nextBtn'), false);
  assert.match(await other.textContent('#stepTitle'), /隊長/);
  if (SHOTS) await leader.screenshot({ path: `${SHOTS}/phone.png` });
  // 上一步回到地圖，下一步進到角色與配備
  await leader.click('#backBtn');
  await screen.waitForFunction(() => window.__party.step === 'track');
  await leader.waitForFunction(() => window.__pad.lobby?.step === 'track');
  await leader.click('#nextBtn');
  await screen.waitForFunction(() => window.__party.step === 'items');
  await leader.waitForFunction(() => window.__pad.lobby?.step === 'items');
  await leader.click('#nextBtn');
  await screen.waitForFunction(() => window.__party.step === 'gear');
  assert.deepEqual(party.errors, []);
  await leader.context().close();
  await other.context().close();
  await screen.context().close();
});
