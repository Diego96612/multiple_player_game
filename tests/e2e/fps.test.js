// 瀏覽器測試：幀數顯示（F 鍵開關、記住設定），螢幕 120Hz 時車子每一幀都在動（物理還是 60 步）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupParty, startRace } from './helpers.js';

const party = setupParty();
const { openScreen, openPhone, scanQr, errors } = party;

test('幀數顯示：按 F 開關，預設關閉，重新整理後還記得', async () => {
  const screen = await openScreen();
  assert.equal(await screen.isHidden('#fpsPanel'), true, '預設關閉');
  await screen.keyboard.press('f');
  await screen.waitForSelector('#fpsPanel:not([hidden])');
  // 每 0.5 秒更新：幀數、目標、螢幕更新率、顯示卡名稱都有內容
  await screen.waitForFunction(() => /^\d+ 幀・目標 \d+・螢幕 \d+ Hz・畫質 .+・.+/.test(document.getElementById('fpsPanel').textContent));
  assert.equal(await screen.evaluate(() => localStorage.getItem('kart.fps')), '1');
  await screen.reload();
  await screen.waitForFunction(() => window.__party?.code);
  assert.equal(await screen.isHidden('#fpsPanel'), false, '重新整理後還開著');
  // 在輸入框打字不會切換
  await screen.click('.manual summary');
  await screen.focus('#baseInput');
  await screen.keyboard.press('f');
  assert.equal(await screen.isHidden('#fpsPanel'), false);
  await screen.click('h1');
  await screen.keyboard.press('Shift+F');
  await screen.waitForSelector('#fpsPanel', { state: 'hidden' });
  assert.equal(await screen.evaluate(() => localStorage.getItem('kart.fps')), null);
  assert.deepEqual(errors, []);
  await screen.context().close();
});

test('120Hz：物理每兩幀走一步，畫面每一幀車子的位置都不一樣', async () => {
  // 假的 requestAnimationFrame：平常跟著真實時間跑；測試時改成手動，一次推 1/120 秒
  const screen = await openScreen('', (page) =>
    page.addInitScript(() => {
      let queue = [];
      let t = performance.now();
      let manual = false;
      const run = (now) => {
        const list = queue;
        queue = [];
        for (const cb of list) cb(now);
      };
      window.requestAnimationFrame = (cb) => queue.push(cb);
      setInterval(() => {
        if (manual) return;
        t = Math.max(t + 1000 / 120, performance.now());
        run(t);
      }, 1000 / 120);
      window.__frame = () => {
        manual = true;
        t += 1000 / 120;
        run(t);
      };
    }),
  );
  const a = await openPhone(await scanQr(screen), '小明');
  await startRace(screen, [a]);
  await screen.waitForFunction(() => window.__party.game?.mode === 'split');
  // 沒有顯示卡時每一格要畫很久，縮小視窗才不會等太久
  await screen.setViewportSize({ width: 480, height: 270 });
  const frames = await screen.evaluate(() => {
    const game = window.__party.game;
    const id = game.race.karts[0].id;
    game.race.countdown = 0.01; // 跳過倒數
    const out = [];
    for (let i = 0; i < 96; i++) {
      game.input(id, { t: 'ctl', s: 0, g: true, b: false, d: false });
      window.__frame();
      const shown = game.shown.karts.find((k) => k.id === id);
      const real = game.race.karts.find((k) => k.id === id);
      out.push({ x: shown.x, y: shown.y, rx: real.x, ry: real.y, phase: game.race.phase });
    }
    return out;
  });
  const late = frames.slice(-48);
  assert.ok(late.every((f) => f.phase === 'race'));
  const moved = (p, q, kx, ky) => Math.hypot(p[kx] - q[kx], p[ky] - q[ky]) > 1e-3;
  for (let i = 1; i < late.length; i++) assert.ok(moved(late[i], late[i - 1], 'x', 'y'), `第 ${i} 幀畫面沒動`);
  const steps = late.slice(1).filter((f, i) => moved(f, late[i], 'rx', 'ry')).length;
  assert.ok(steps >= 22 && steps <= 25, `物理一秒 60 步，48 幀（0.4 秒）應該走 24 步左右：${steps}`);
  assert.deepEqual(errors, []);
  for (const p of [screen, a]) await p.context().close();
});
