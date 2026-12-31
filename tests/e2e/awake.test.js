// 瀏覽器測試：玩的時候螢幕不關（主畫面用 Wake Lock，手機在沒有 Wake Lock 時改播備用影片）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupParty } from './helpers.js';

const party = setupParty();
const { openScreen, openPhone, scanQr } = party;

const mode = (page) => page.evaluate(async () => (await import('/awake.js')).awake.mode);

test('主畫面進大廳就取得 Wake Lock（localhost 是安全連線），有人加入後仍保持', async () => {
  // 無頭 Chromium 預設拒絕 Wake Lock 權限（NotAllowedError），程式會照設計退到備用影片；
  // 這裡明確授權，才是在驗證「拿得到 Wake Lock 就不用備用影片」，而不是環境的權限預設
  const screen = await openScreen('', async (p) => {
    await p.context().grantPermissions(['screen-wake-lock']);
    await p.addInitScript(() => {
      window.__locks = 0;
      const orig = navigator.wakeLock?.request.bind(navigator.wakeLock);
      if (orig) navigator.wakeLock.request = (t) => { window.__locks++; return orig(t); };
    });
  });
  await screen.waitForFunction(() => window.__locks >= 1);
  await screen.waitForFunction(async () => (await import('/awake.js')).awake.mode === 'lock');
  assert.equal(await screen.locator('#awakeVideo').count(), 0, '有 Wake Lock 就不用備用影片');
  const phone = await openPhone(await scanQr(screen), '阿明');
  await screen.waitForFunction(() => document.querySelectorAll('#playerList li').length === 1);
  assert.equal(await mode(screen), 'lock');
  await phone.context().close();
  await screen.context().close();
});

test('手機沒有 Wake Lock（區網 http）：按加入後備用影片真的在播，看不見也點不到，房間關閉後停止', async () => {
  const screen = await openScreen();
  const phone = await openPhone(await scanQr(screen), '小華', 'Pixel 7', (p) => p.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'wakeLock', { value: undefined });
  }));
  await phone.waitForSelector('#lobbyView:not([hidden])');
  await phone.waitForFunction(() => {
    const v = document.getElementById('awakeVideo');
    return v && !v.paused;
  });
  // Chrome 擋休眠的條件之一是 MediaStream：srcObject 要是串流、真的有影格
  const v0 = await phone.$eval('#awakeVideo', (v) => ({ stream: v.srcObject instanceof MediaStream, w: v.videoWidth, frames: v.getVideoPlaybackQuality().totalVideoFrames }));
  assert.equal(v0.stream, true);
  assert.ok(v0.w > 0, '有影像尺寸');
  await phone.waitForFunction((n) => document.getElementById('awakeVideo').getVideoPlaybackQuality().totalVideoFrames > n, v0.frames, { timeout: 8000 });
  assert.equal(await mode(phone), 'video');

  const info = await phone.$eval('#awakeVideo', (v) => {
    const r = v.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { muted: v.muted, opacity: +getComputedStyle(v).opacity, hit: hit === v, events: getComputedStyle(v).pointerEvents };
  });
  assert.equal(info.muted, true);
  assert.ok(info.opacity <= 0.05, '看不見');
  assert.equal(info.hit, false, '點得到的不是影片');
  assert.equal(info.events, 'none');
  // 房間關閉（主畫面離開）後停止
  await screen.context().close();
  await phone.waitForFunction(() => document.getElementById('awakeVideo').paused, null, { timeout: 15000 });
  assert.equal(await mode(phone), null);
  assert.equal(await phone.$eval('#awakeVideo', (v) => v.srcObject), null, '串流已拆掉');
  await phone.context().close();
});

test('重新整理自動重連沒有手勢：第一次觸控後才補上備用影片', async () => {
  const screen = await openScreen();
  const phone = await openPhone(await scanQr(screen), '大雄', 'Pixel 7', (p) => p.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'wakeLock', { value: undefined });
  }));
  await phone.waitForSelector('#lobbyView:not([hidden])');
  await phone.reload();
  await phone.waitForSelector('#lobbyView:not([hidden])');
  await phone.tap('body');
  await phone.waitForFunction(() => {
    const v = document.getElementById('awakeVideo');
    return v && !v.paused;
  });
  await phone.context().close();
  await screen.context().close();
});
