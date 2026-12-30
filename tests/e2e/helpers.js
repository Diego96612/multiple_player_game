// 瀏覽器測試共用：開伺服器、主畫面和手機
import { SLOTS } from '../../public/games/kart/loadout.js';
import { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { createApp } from '../../server/app.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

export { devices };

/** 隊長按下一步，走到指定的步驟 */
export async function goTo(leader, screen, step) {
  await leader.waitForSelector('#leaderPanel:not([hidden])');
  while ((await screen.evaluate(() => window.__party.step)) !== step) {
    const now = await screen.evaluate(() => window.__party.step);
    await leader.waitForFunction((s) => window.__pad.lobby?.step === s, now);
    await leader.click('#nextBtn');
    await screen.waitForFunction((s) => window.__party.step !== s, now);
  }
  await leader.waitForFunction((s) => window.__pad.lobby?.step === s, step);
}

/** 用手機把角色、車身、引擎、輪胎輪圈一項一項按過去，最後按「準備好」 */
export async function finishGear(phone) {
  await phone.waitForFunction(() => window.__pad.lobby?.gear);
  for (let at = await phone.evaluate(() => window.__pad.lobby.gear.at); at < SLOTS.length; at++) {
    await phone.waitForFunction((n) => window.__pad.lobby?.gear?.at === n, at);
    await phone.click('#pickOk');
  }
}

/** 走到選配備，所有人按「準備好」就開賽 */
export async function startRace(screen, phones) {
  await goTo(phones[0], screen, 'gear');
  for (const p of phones) await finishGear(p);
  await screen.waitForFunction(() => window.__party.phase === 'race');
}

/**
 * 每個測試檔開自己的伺服器（隨機埠）和瀏覽器，可以同時跑
 * @param {object} [appOpts] 額外的 createApp 設定（例如 tunnelPort: 0 開外網）
 */
export function setupParty(appOpts = {}) {
  const party = { base: '', tunnelBase: '', browser: null, errors: [] };
  let app;

  before(async () => {
    app = createApp({ port: 0, host: '127.0.0.1', screenGraceMs: 2000, ...appOpts });
    const port = await app.start();
    party.base = `http://127.0.0.1:${port}`;
    if (app.tunnelPort()) party.tunnelBase = `http://127.0.0.1:${app.tunnelPort()}`;
    party.browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  });

  after(async () => {
    await party.browser?.close();
    await app?.stop();
  });

  party.openScreen = async (query = '', setup) => {
    const ctx = await party.browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => party.errors.push(`screen: ${e.message}`));
    await setup?.(page);
    await page.goto(`${party.base}/${query}`);
    await page.waitForFunction(() => window.__party?.code);
    return page;
  };

  party.openPhone = async (url, name, device = 'Pixel 7', setup, ctxOpts = {}) => {
    const ctx = await party.browser.newContext({ ...devices[device], ...ctxOpts });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => party.errors.push(`${name}: ${e.message}`));
    await setup?.(page);
    await page.goto(url);
    await page.fill('#nameInput', name);
    await page.click('#joinBtn');
    return page;
  };

  /** 從主畫面的 QR Code 圖片網址取出手機要開的網址（等同掃描） */
  party.scanQr = async (screen) => {
    const src = await screen.getAttribute('#qr', 'src');
    const text = decodeURIComponent(new URL(src, party.base).searchParams.get('text'));
    return text.replace(/^https?:\/\/[^/]+/, party.base);
  };
  return party;
}
