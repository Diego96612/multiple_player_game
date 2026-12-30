// 端對端測試：用真的瀏覽器開主畫面，再開好幾支「手機」掃 QR Code 進來比賽
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devices, finishGear, goTo, setupParty, startRace } from './helpers.js';
import { CHARACTERS, DEFAULT_LOADOUT } from '../../public/games/kart/loadout.js';

// 按「上一個」是從預設角色往前一格（第一個會繞到最後一個），
// 所以期望值要跟著角色清單和預設組合走，不要寫死名字
const PREV_CHAR = CHARACTERS[(CHARACTERS.findIndex((c) => c.id === DEFAULT_LOADOUT.char) - 1 + CHARACTERS.length) % CHARACTERS.length].name;

const party = setupParty();
const { openScreen, openPhone, scanQr, errors } = party;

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

  // 主頁只有 QR Code 和名單；速度和地圖要等人到齊才選
  assert.equal(await screen.isVisible('#qr'), true);
  assert.equal(await screen.isVisible('#trackList'), false);
  assert.equal(await screen.isVisible('#ccList'), false);

  // 第一步：隊長選速度，其他人看得到正在選什麼
  await goTo(a, screen, 'speed');
  assert.match(await b.textContent('#stepTitle'), /隊長正在選速度/);
  await a.click('#ccBtns [data-cc="300"]');
  await screen.waitForSelector('.cc-card[data-cc="300"][aria-pressed="true"]');
  await a.click('[data-step="laps"][data-d="-1"]');
  await a.click('[data-step="laps"][data-d="-1"]');
  await screen.waitForFunction(() => window.__party.settings.laps === 1);
  await a.click('[data-step="bots"][data-d="1"]');
  await screen.waitForFunction(() => window.__party.settings.bots === 1);
  await a.waitForFunction(() => document.getElementById('lapsVal').textContent === '1');

  // 第二步：選地圖，可以回上一步再回來，選好的不會不見
  await goTo(a, screen, 'track');
  await a.click('#trackBtns button[data-track="neon"]');
  await screen.waitForFunction(() => window.__party.settings.trackId === 'neon');
  await a.click('#backBtn');
  await screen.waitForFunction(() => window.__party.step === 'speed');
  await goTo(a, screen, 'gear');
  assert.match(await screen.textContent('#raceSummary'), /300cc・霓虹高架・1 圈・電腦 1 台/);

  // 第三步：角色和配備在電腦上選，每人一格；手機是遙控器
  for (const p of [a, b, c]) await p.waitForSelector('#remoteView:not([hidden])');
  await screen.waitForFunction(() => document.querySelectorAll('#gearList .gear-card').length === 3);
  assert.equal(await b.isVisible('#pickTrack'), false, '只有隊長能回上一步');
  await b.click('#pickPrev');
  await screen.waitForFunction((want) => document.querySelectorAll('.gear-card')[1].querySelector('.gear-choice').textContent === want, PREV_CHAR);
  await b.click('#pickOk');
  await b.waitForFunction(() => /選車身 2\/4/.test(document.getElementById('pickTitle').textContent));
  await screen.waitForFunction(() => /車身 2\/4/.test(document.querySelectorAll('.gear-page')[1].textContent));
  await finishGear(b);
  await screen.waitForFunction(() => document.querySelectorAll('.gear-card.ready').length === 1);
  assert.ok((await screen.textContent('.gear-card.ready')).includes(PREV_CHAR));
  await b.click('#editGear'); // 反悔再改
  await b.waitForSelector('#remoteView:not([hidden])');
  await screen.waitForFunction(() => window.__party.ready.size === 0);
  await finishGear(b);
  await finishGear(a);
  await screen.waitForFunction(() => window.__party.ready.size === 2);
  assert.equal(await screen.evaluate(() => window.__party.phase), 'lobby', '還有人沒好，不可以開賽');
  await finishGear(c);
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
  // 沒有顯示卡時每一格要畫很久，縮小視窗才不會等太久
  await screen.setViewportSize({ width: 480, height: 270 });
  // 比完賽先播頒獎（約 11 秒，加速中只要一兩秒）才出名次表，時間上限多給一點
  await screen.waitForFunction(() => window.__party.phase === 'results', null, { timeout: 60000 });
  const rows = await screen.$$eval('#resultList li', (els) => els.map((e) => e.textContent));
  assert.equal(rows.length, 4);
  assert.match(rows[0], /電腦/);
  await a.waitForSelector('#msgView:not([hidden])');
  assert.match(await a.textContent('#msgTitle'), /第 \d 名/);

  // 隊長手機按「再來一場」，直接從選速度開始
  await a.waitForSelector('#msgBtn:not([hidden])');
  await a.click('#msgBtn');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  await a.waitForSelector('#lobbyView:not([hidden])');
  assert.equal(await screen.evaluate(() => window.__party.step), 'speed');

  assert.deepEqual(errors, []);
  for (const p of [screen, a, b, c]) await p.context().close();
});

test('比賽中加入的人先觀戰；斷線重連拿回同一台車；主畫面重整保留房間', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '一號');
  await startRace(screen, [a]);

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

test('每次掃碼進派對都先問名字，大廳裡也能改名字', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const phone = await openPhone(url, '阿明');
  await phone.waitForSelector('#lobbyView:not([hidden])');
  const names = () => screen.evaluate(() => [...document.querySelectorAll('#playerList li')].map((li) => li.textContent));
  const shows = (name) => screen.waitForFunction((n) => [...document.querySelectorAll('#playerList li')].some((li) => li.textContent.includes(n)), name);
  await shows('阿明');

  // 同一支手機重新掃碼（新分頁）：先停在名字欄位，帶著上次的名字，可以改
  const again = await phone.context().newPage();
  await again.goto(url);
  await again.waitForSelector('#joinView:not([hidden])');
  await again.waitForTimeout(400);
  assert.equal(await again.isVisible('#joinView'), true, '不可以自動跳過');
  assert.equal(await again.inputValue('#nameInput'), '阿明');
  await phone.close();
  await again.fill('#nameInput', '閃電明');
  await again.click('#joinBtn');
  await shows('閃電明');

  // 大廳改名字：打字時不會被大廳更新切走，也可以取消
  await again.click('#renameBtn');
  await again.fill('#nameInput', '打到一半');
  await screen.evaluate(() => window.__party.syncLobby?.());
  const friend = await openPhone(url, '朋友'); // 有人加入，大廳會更新
  await again.waitForFunction(() => window.__pad.lobby.count === 2);
  assert.equal(await again.isVisible('#joinView'), true);
  assert.equal(await again.inputValue('#nameInput'), '打到一半');
  await again.click('#renameCancel');
  assert.equal(await again.textContent('#meName'), '閃電明');
  await again.click('#renameBtn');
  await again.fill('#nameInput', '甩尾王');
  await again.click('#joinBtn');
  await again.waitForSelector('#lobbyView:not([hidden])');
  await shows('甩尾王');
  assert.equal((await names()).length, 2, '改名字不會多出一個人');

  // 名字空白不能加入；重新整理會自動回到房間
  await again.click('#renameBtn');
  await again.fill('#nameInput', '  ');
  await again.click('#joinBtn');
  assert.match(await again.textContent('#joinError'), /名字/);
  await again.reload();
  await again.waitForSelector('#lobbyView:not([hidden])');
  assert.equal(await again.textContent('#meName'), '甩尾王');

  assert.deepEqual(errors, []);
  await friend.context().close();
  await again.context().close();
  await screen.context().close();
});

test('沒帶房間代碼的網址也能加入；錯誤代碼會顯示提示', async () => {
  const screen = await openScreen();
  const code = await screen.evaluate(() => window.__party.code);
  const ctx = await party.browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.goto(`${party.base}/play`);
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
  await startRace(screen, [a]);
  await screen.keyboard.press('Escape');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  await a.waitForSelector('#lobbyView:not([hidden])');
  for (const p of [screen, a]) await p.context().close();
});

test('有人離開就不用等他；隊長可以不等直接開始', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '隊長');
  const b = await openPhone(url, '慢慢來');
  const c = await openPhone(url, '先走了');
  await screen.waitForFunction(() => window.__party.players.size === 3);
  await goTo(a, screen, 'gear');
  await b.waitForSelector('#remoteView:not([hidden])');
  await finishGear(a);
  await c.context().close();
  await screen.waitForFunction(() => document.querySelectorAll('.gear-card').length === 2);
  assert.equal(await screen.evaluate(() => window.__party.phase), 'lobby');
  await a.click('#startBtn');
  await b.waitForSelector('#padView:not([hidden])');

  // 最後一個還沒好的人離線：等幾秒沒回來就自動開賽
  await screen.keyboard.press('Escape');
  await screen.waitForFunction(() => window.__party.phase === 'lobby');
  await goTo(a, screen, 'gear');
  await a.click('#pickReuse'); // 剛比過一場，可以直接沿用
  await screen.waitForFunction(() => window.__party.ready.size === 1);
  await b.context().close();
  await screen.waitForFunction(() => window.__party.phase === 'race', null, { timeout: 15000 });
  for (const p of [screen, a]) await p.context().close();
});
