// 瀏覽器測試：外網開啟時，手機從「通道連接埠」加入（用本機的另一個連接埠模擬 Cloudflare 通道）
// 真的通道要在需求方的電腦上驗證；這裡驗證的是權限、6 碼代碼、連線品質、斷線重連、放開按鍵
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devices, setupParty, startRace } from './helpers.js';

const PUBLIC = 'https://fake-test-words.trycloudflare.com';
const party = setupParty({ tunnelPort: 0, publicUrl: PUBLIC, hostIp: '192.168.50.10' });
const { openScreen, openPhone, errors } = party;

// 通道進來的請求都帶 CF-Connecting-IP（真的通道是 Cloudflare 帶的）
const viaTunnel = { extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.30' } };

/** 主畫面 QR Code 的網址換成模擬通道的本機網址 */
async function tunnelJoinUrl(screen) {
  const src = await screen.getAttribute('#qr', 'src');
  const text = decodeURIComponent(new URL(src, party.base).searchParams.get('text'));
  assert.ok(text.startsWith(`${PUBLIC}/play?room=`), `QR Code 要用公開網址：${text}`);
  return text.replace(PUBLIC, party.tunnelBase);
}

const kartOf = (screen, name) => screen.evaluate((n) => {
  const k = window.__party.game?.race.karts.find((x) => x.name === n);
  return k && { ...k.input, connected: k.connected, id: k.id };
}, name);

test('外網開啟：主畫面有標示、6 碼代碼、QR Code 用公開網址、「掃不到？」也列區網網址；通道打不開主畫面', async () => {
  const screen = await openScreen();
  assert.equal(await screen.isVisible('#remoteBadge'), true);
  assert.match(await screen.textContent('#remoteBadge'), /外網已開啟/);
  assert.match(await screen.textContent('#joinHow'), /行動網路/);
  const code = await screen.evaluate(() => window.__party.code);
  assert.match(code, /^[A-Z]{6}$/);
  await tunnelJoinUrl(screen);
  await screen.click('.manual summary');
  assert.match(await screen.textContent('#lanUrl'), new RegExp(`^http://192\\.168\\.50\\.10:\\d+/play\\?room=${code}$`));

  // 從通道開首頁會被帶去手機頁面
  const ctx = await party.browser.newContext({ ...devices['Pixel 7'], ...viaTunnel });
  const page = await ctx.newPage();
  await page.goto(`${party.tunnelBase}/`);
  assert.match(page.url(), /\/play$/);
  await page.waitForSelector('#joinView:not([hidden])');
  assert.equal(await page.isVisible('#codeRow'), true, '外網猜不到房間，一定要輸入代碼');
  // 代碼長度不對先提醒，不會用掉錯誤次數
  await page.fill('#nameInput', '外網');
  await page.fill('#codeInput', 'ABC');
  await page.click('#joinBtn');
  assert.match(await page.textContent('#joinError'), /4 或 6/);
  // 手動輸入 6 碼可以加入
  await page.fill('#codeInput', code.toLowerCase());
  await page.click('#joinBtn');
  await page.waitForSelector('#lobbyView:not([hidden])');
  await ctx.close();
  await screen.context().close();
});

test('外網手機：量連線品質、開賽、放開按鍵的訊息掉了也不會一直加速、斷線重連拿回同一台車', async () => {
  const screen = await openScreen('?simSpeed=1');
  const url = await tunnelJoinUrl(screen);
  // 模擬斷網：記下手機的連線，__offline 時新的連線都連不上
  const netSwitch = (page) => page.addInitScript(() => {
    const Real = window.WebSocket;
    window.__sockets = [];
    window.__offline = false;
    window.WebSocket = class extends Real {
      constructor(url, protocols) {
        super(window.__offline ? String(url).replace('/ws?', '/offline?') : url, protocols);
        window.__sockets.push(this);
      }
    };
  });
  const phone = await openPhone(url, '行動網路', 'Pixel 7', netSwitch, viaTunnel);
  await phone.waitForSelector('#lobbyView:not([hidden])');

  // 連線品質：手機與主畫面的名單都看得到（本機一定是「好」）
  await phone.waitForFunction(() => document.querySelector('#lobbyNet').dataset.q === 'good', null, { timeout: 10_000 });
  assert.match(await phone.getAttribute('#lobbyNet', 'title'), /往返 \d+ 毫秒/);
  await screen.waitForFunction(() => document.querySelector('#playerList li .net')?.dataset.q === 'good', null, { timeout: 10_000 });

  await startRace(screen, [phone]);
  await phone.waitForSelector('#padView:not([hidden])');
  await screen.waitForFunction(() => window.__party.game?.race.phase === 'race', null, { timeout: 30_000 });
  const first = await kartOf(screen, '行動網路');

  // 按住右轉
  const box = await (await phone.$('[data-key="right"]')).boundingBox();
  await phone.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await phone.mouse.down();
  await screen.waitForFunction(() => window.__party.game.race.karts[0].input.steer === 1);

  // 網路卡住：手機送出的訊息全部掉了（包括放開與每秒重送）
  await phone.evaluate(() => {
    window.__realSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function () {};
  });
  await phone.mouse.up();
  // 主畫面超過 3.5 秒沒收到操作就當作放開，不會一直轉、一直加速
  await screen.waitForFunction(() => {
    const k = window.__party.game.race.karts[0].input;
    return k.steer === 0 && k.gas === false;
  }, null, { timeout: 8000 });
  // 網路恢復：每秒重送的目前狀態補上（自動油門開著，方向放開）
  await phone.evaluate(() => {
    WebSocket.prototype.send = window.__realSend;
  });
  await screen.waitForFunction(() => {
    const k = window.__party.game.race.karts[0].input;
    return k.steer === 0 && k.gas === true;
  }, null, { timeout: 5000 });

  // 斷線：一直按著右轉，斷線時主畫面把這台車的操作歸零；重連後馬上補送，拿回同一台車
  await phone.mouse.down();
  await screen.waitForFunction(() => window.__party.game.race.karts[0].input.steer === 1);
  await phone.evaluate(() => {
    window.__offline = true;
    window.__sockets.at(-1).close();
  });
  await screen.waitForFunction(() => window.__party.game.race.karts[0].connected === false, null, { timeout: 10_000 });
  assert.equal((await kartOf(screen, '行動網路')).steer, 0);
  await phone.waitForFunction(() => document.querySelector('#padView .net').dataset.q === 'bad');
  await phone.waitForFunction(() => /重新連線/.test(document.getElementById('overlayText').textContent));
  await phone.waitForTimeout(1500); // 斷一陣子，重試幾次都連不上
  await phone.evaluate(() => {
    window.__offline = false;
  });
  await screen.waitForFunction(() => window.__party.game.race.karts[0].connected === true, null, { timeout: 15_000 });
  await screen.waitForFunction(() => window.__party.game.race.karts[0].input.steer === 1, null, { timeout: 5000 });
  await phone.waitForTimeout(1500); // 重連後補送的開賽訊息不可以把還按著的方向清掉
  assert.equal((await kartOf(screen, '行動網路')).steer, 1, '重連後方向還按著');
  const back = await kartOf(screen, '行動網路');
  assert.equal(back.id, first.id, '同一台車');
  assert.equal(await screen.evaluate(() => window.__party.game.race.karts.filter((k) => k.name === '行動網路').length), 1);
  await phone.mouse.up();
  await phone.waitForSelector('#padView:not([hidden])');

  assert.deepEqual(errors, []);
  await phone.context().close();
  await screen.context().close();
});
