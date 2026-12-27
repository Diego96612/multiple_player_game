// 端對端測試：電視分割與手機 3D 兩種第三人稱畫面
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goTo, setupParty, startRace } from './helpers.js';

const party = setupParty();
const { openScreen, openPhone, scanQr, errors } = party;

test('第三人稱：2 人時電視上下分割成兩個 3D 畫面', async () => {
  const screen = await openScreen();
  const url = await scanQr(screen);
  const a = await openPhone(url, '左邊');
  const b = await openPhone(url, '右邊');
  await screen.waitForFunction(() => /分割成 2 格/.test(document.getElementById('viewHint').textContent));
  await startRace(screen, [a, b]);
  await screen.waitForFunction(() => window.__party.game?.mode === 'split');
  await screen.waitForSelector('#game3d:not([hidden])');
  // 手機是一般手把，不跑 3D
  await b.waitForSelector('#padView:not([hidden])');
  assert.equal(await b.evaluate(() => document.getElementById('padView').classList.contains('view3d')), false);
  // 3D 畫布真的有畫東西（取中間一點，不是全黑）
  // WebGL 畫完、還沒送去顯示前讀取（同一幀的 requestAnimationFrame 裡）
  const middle = () => screen.evaluate(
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
  // 第一格要編譯著色器；沒有顯示卡的主機用 CPU 算圖會慢好幾秒，所以等到亮為止，最多 40 秒
  let lit = 0;
  for (const end = Date.now() + 40_000; lit <= 30 && Date.now() < end; ) {
    await screen.waitForTimeout(500);
    lit = await middle();
  }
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
  await goTo(a, screen, 'speed');
  await a.click('#viewBtns button[data-view="phone"]');
  await screen.waitForFunction(() => window.__party.settings.view === 'phone');
  await a.waitForFunction(() => document.querySelector('#viewBtns button[data-view="phone"]').getAttribute('aria-pressed') === 'true');
  await startRace(screen, [a, b]);
  await screen.waitForFunction(() => window.__party.game?.mode === 'phone');
  for (const p of [a, b]) {
    await p.waitForFunction(() => document.getElementById('padView').classList.contains('view3d'));
    await p.waitForFunction(() => window.__pad.view3d && window.__pad.view3d.snaps > 5 && window.__pad.view3d.frames > 3, null, { timeout: 60_000 });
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

test('車子模型下載失敗：電視改看全場畫面，手機寫出原因、手把照常能用', async () => {
  const broken = (page) => page.route('**/models/*.bin', (r) => r.fulfill({ status: 404, body: '' }));
  const logs = [];
  const screen = await openScreen('', async (page) => {
    await broken(page);
    page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
  });
  const url = await scanQr(screen);
  const a = await openPhone(url, '斷線甲', 'Pixel 7 landscape', broken);
  await startRace(screen, [a]);
  await screen.waitForFunction(() => window.__party.game?.mode === 'phone');
  assert.ok(logs.some((t) => t.includes('車子模型下載失敗')), logs.join('\n'));
  await a.waitForSelector('#view3dError:not([hidden])');
  assert.match(await a.textContent('#view3dError'), /車子模型下載失敗（404）/);
  assert.ok(await a.isVisible('[data-key="right"]'));
  assert.deepEqual(errors, []);
  for (const p of [screen, a]) await p.context().close();
});
