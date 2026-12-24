// 瀏覽器測試共用：開伺服器、主畫面和手機
import { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { createApp } from '../../server/app.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');

export { devices };

/** 每個測試檔開自己的伺服器（隨機埠）和瀏覽器，可以同時跑 */
export function setupParty() {
  const party = { base: '', browser: null, errors: [] };
  let app;

  before(async () => {
    app = createApp({ port: 0, host: '127.0.0.1', screenGraceMs: 2000 });
    const port = await app.start();
    party.base = `http://127.0.0.1:${port}`;
    party.browser = await chromium.launch();
  });

  after(async () => {
    await party.browser?.close();
    await app?.stop();
  });

  party.openScreen = async (query = '') => {
    const ctx = await party.browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => party.errors.push(`screen: ${e.message}`));
    await page.goto(`${party.base}/${query}`);
    await page.waitForFunction(() => window.__party?.code);
    return page;
  };

  party.openPhone = async (url, name, device = 'Pixel 7') => {
    const ctx = await party.browser.newContext({ ...devices[device] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => party.errors.push(`${name}: ${e.message}`));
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
