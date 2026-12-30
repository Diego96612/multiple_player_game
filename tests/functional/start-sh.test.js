// 功能測試：start.sh 的外網流程。不真的開通道：用假的 docker 指令記錄呼叫，用假的 metrics 伺服器回答 /quicktunnel
// （Windows 的 start.ps1 在這裡跑不了，邏輯一樣，見 tests/unit/start-script.test.js）
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let dir;
let metrics;
let metricsPort;
let answer = { status: 200, body: '{"hostname":""}' };

before(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'start-sh-'));
  // 假的 docker：把參數與要傳給 compose 的環境變數寫進記錄檔；FAKE_TUNNEL_FAIL=1 時開通道失敗
  writeFileSync(path.join(dir, 'docker'), `#!/bin/sh
echo "$* | REMOTE=$REMOTE PUBLIC_URL=$PUBLIC_URL" >> "$FAKE_DOCKER_LOG"
case "$*" in
  version*) if [ "$FAKE_DOCKER_DOWN" = 1 ]; then echo "Cannot connect to the Docker daemon" >&2; exit 1; fi ;;
  "container inspect"*multiple-player-game) if [ -n "$FAKE_OLD_DIR" ]; then echo "$FAKE_OLD_DIR"; else exit 1; fi ;;
  "container inspect"*) exit 1 ;;
  *"compose build"*) if [ "$FAKE_BUILD_FAIL" = 1 ]; then echo "failed to solve" >&2; exit 1; fi ;;
  "compose up"*) if [ -n "$FAKE_UP_ERROR" ]; then echo "$FAKE_UP_ERROR" >&2; exit 1; fi ;;
  *"up -d tunnel"*) if [ "$FAKE_TUNNEL_FAIL" = 1 ]; then echo "pull access denied" >&2; exit 1; fi ;;
esac
exit 0
`, { mode: 0o755 });
  metrics = http.createServer((req, res) => {
    if (req.url !== '/quicktunnel') {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(answer.body);
  });
  await new Promise((r) => metrics.listen(0, '127.0.0.1', r));
  metricsPort = metrics.address().port;
});

after(() => {
  metrics?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** 跑 start.sh，回傳輸出與假 docker 的呼叫記錄 */
function run(args = [], env = {}) {
  const log = path.join(dir, `docker-${Math.random().toString(36).slice(2)}.log`);
  return new Promise((resolve) => {
    execFile('sh', [path.join(ROOT, 'start.sh'), ...args], {
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        FAKE_DOCKER_LOG: log,
        TUNNEL_METRICS_PORT: String(metricsPort),
        TUNNEL_WAIT: '2',
        PORT: '3999',
        ...env,
      },
      timeout: 20_000,
    }, (err, stdout, stderr) => {
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
      resolve({ code: err ? err.code : 0, out: stdout + stderr, calls });
    });
  });
}

const gameUp = (calls) => calls.find((c) => c.startsWith('compose up -d multiple-player-game'));

test('預設只用區域網、不詢問，並關掉上一次的通道', async () => {
  const r = await run();
  assert.equal(r.code, 0, r.out);
  assert.ok(r.calls.some((c) => c.startsWith('compose --profile remote rm --stop --force tunnel')), '要先關掉上一次的通道');
  assert.ok(!r.calls.some((c) => c.includes('up -d tunnel')), '不可以開通道');
  assert.match(gameUp(r.calls), /REMOTE= /);
  assert.doesNotMatch(r.out, /提醒|要讓手機用行動網路加入嗎/);
  // 有終端機時也不可以停下來等輸入
  assert.doesNotMatch(readFileSync(path.join(ROOT, 'start.sh'), 'utf8'), /\bread -t\b/);
});

test('指定外網：先提醒，拿到網址後才用 REMOTE=1 與公開網址啟動遊戲', async () => {
  answer = { status: 200, body: '{"hostname":"fake-test-words.trycloudflare.com"}' };
  for (const how of [{ args: ['remote'] }, { env: { PARTY_REMOTE: '1' } }]) {
    const r = await run(how.args, how.env);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /【提醒】遊戲會暫時有一個公開網址，拿到網址和房間代碼的人都能加入/);
    const up = r.calls.findIndex((c) => c.startsWith('compose --profile remote up -d tunnel'));
    const game = r.calls.findIndex((c) => c.startsWith('compose up -d multiple-player-game'));
    assert.ok(up >= 0 && game > up, '先開通道再開遊戲');
    assert.match(r.calls[game], /REMOTE=1 PUBLIC_URL=https:\/\/fake-test-words\.trycloudflare\.com$/);
    assert.match(r.out, /外網已開啟/);
  }
});

test('參數 lan 優先於環境變數', async () => {
  const r = await run(['lan'], { PARTY_REMOTE: '1' });
  assert.ok(!r.calls.some((c) => c.includes('up -d tunnel')));
  assert.match(gameUp(r.calls), /REMOTE= /);
});

test('Cloudflare 一直沒配給網址：說明原因、關掉通道、退回區網，不會卡住', async () => {
  answer = { status: 200, body: '{"hostname":""}' };
  const t0 = Date.now();
  const r = await run(['remote']);
  assert.ok(Date.now() - t0 < 10_000);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /沒有配給公開網址/);
  assert.match(r.out, /已自動改用區網/);
  const up = r.calls.findIndex((c) => c.includes('up -d tunnel'));
  const rm = r.calls.findIndex((c, i) => i > up && c.includes('rm --stop --force tunnel'));
  assert.ok(rm > up, '要把開到一半的通道關掉');
  assert.match(gameUp(r.calls), /REMOTE= /);
  assert.doesNotMatch(gameUp(r.calls), /trycloudflare/);
});

test('metrics 沒有回應、或回傳的不是 trycloudflare 網址：一樣退回區網', async () => {
  answer = { status: 500, body: 'oops' };
  let r = await run(['remote']);
  assert.match(r.out, /沒有回應/);
  assert.match(gameUp(r.calls), /REMOTE= /);
  answer = { status: 200, body: '{"hostname":"evil.example.com"}' };
  r = await run(['remote']);
  assert.match(gameUp(r.calls), /REMOTE= /);
});

test('開通道失敗（例如下載不到映像）：說明原因並退回區網', async () => {
  const r = await run(['remote'], { FAKE_TUNNEL_FAIL: '1' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /通道程式啟動失敗/);
  assert.match(r.out, /pull access denied/);
  assert.match(gameUp(r.calls), /REMOTE= /);
});

test('別的資料夾留下的同名舊容器：新版建好之後、啟動之前移除；同一個資料夾的不動', async () => {
  const at = (r, head) => r.calls.findIndex((c) => c.startsWith(head));
  let r = await run([], { FAKE_OLD_DIR: '/somewhere/old-game' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /移除舊的容器 multiple-player-game（從 \/somewhere\/old-game 啟動的）/);
  const rm = at(r, 'rm --force multiple-player-game');
  assert.ok(at(r, 'compose build') < rm && rm < at(r, 'compose up -d multiple-player-game'), r.calls.join('\n'));
  r = await run([], { FAKE_OLD_DIR: ROOT });
  assert.equal(at(r, 'rm --force'), -1, '同一個資料夾的容器不可以移除，會中斷正在玩的遊戲');
  assert.ok(gameUp(r.calls));
});

test('建立新版失敗：說明原因，舊容器留著，不啟動', async () => {
  const r = await run([], { FAKE_OLD_DIR: '/somewhere/old-game', FAKE_BUILD_FAIL: '1' });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /建立遊戲映像失敗/);
  assert.ok(!r.calls.some((c) => c.startsWith('rm --force')) && !gameUp(r.calls));
});

test('啟動失敗會說出真正的原因：Docker 沒開、連接埠被占用、其他訊息照原文', async () => {
  let r = await run([], { FAKE_DOCKER_DOWN: '1' });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /連不到 Docker：請先打開 Docker/);
  assert.equal(r.calls.length, 1, '連不到就不再往下做');
  r = await run([], { FAKE_UP_ERROR: 'Bind for 0.0.0.0:3999 failed: port is already allocated' });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /連接埠 3999 被別的程式占用/);
  r = await run([], { FAKE_UP_ERROR: 'something strange' });
  assert.match(r.out, /啟動失敗：請看下面 Docker 的訊息\nsomething strange/);
  assert.doesNotMatch(r.out, /連不到 Docker/);
});
