// 功能測試：外網（通道連接埠）與區網連接埠的權限差異、房間代碼、限流、鎖定、壓縮與 304
// 通道連接埠用本機的另一個連接埠模擬，CF-Connecting-IP 由測試自己帶（真的通道是 Cloudflare 帶的）
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import zlib from 'node:zlib';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { createApp } from '../../server/app.js';
import { REMOTE_LIMITS } from '../../server/remote.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 測試失敗時也要把伺服器關掉，不然整個測試會卡住
const apps = [];
after(async () => {
  for (const a of apps) await a.stop().catch(() => {});
});

/** 開一個外網開啟的伺服器；回傳區網與通道的網址 */
async function remoteApp(limits = {}, extra = {}) {
  const logs = [];
  const app = createApp({ port: 0, host: '127.0.0.1', tunnelPort: 0, limits, log: (m) => logs.push(m), ...extra });
  apps.push(app);
  const port = await app.start();
  const tport = app.tunnelPort();
  return {
    app,
    logs,
    lan: `http://127.0.0.1:${port}`,
    tunnel: `http://127.0.0.1:${tport}`,
    lanWs: `ws://127.0.0.1:${port}/ws`,
    tunnelWs: `ws://127.0.0.1:${tport}/ws`,
    tunnelOrigin: `http://127.0.0.1:${tport}`,
  };
}

/** 開一條 WebSocket，把收到的訊息排隊；連不上時 opened 會失敗並帶 HTTP 狀態碼 */
function client(url, query, { ip, origin, headers = {} } = {}) {
  const h = { ...headers };
  if (ip) h['cf-connecting-ip'] = ip;
  const ws = new WebSocket(`${url}?${new URLSearchParams(query)}`, { headers: h, origin });
  const queue = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    const i = waiters.findIndex((w) => w.pred(msg));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else queue.push(msg);
  });
  const opened = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('unexpected-response', (_req, res) => reject(Object.assign(new Error('rejected'), { status: res.statusCode })));
    ws.once('error', reject);
  });
  opened.catch(() => {});
  const closed = new Promise((resolve) => ws.on('close', (code) => resolve(code)));
  return {
    ws,
    opened,
    closed,
    next(pred = () => true, ms = 3000) {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const w = { pred, resolve };
        waiters.push(w);
        setTimeout(() => {
          const k = waiters.indexOf(w);
          if (k >= 0) {
            waiters.splice(k, 1);
            reject(new Error('等不到訊息'));
          }
        }, ms);
      });
    },
    send(obj) {
      ws.send(JSON.stringify(obj));
    },
  };
}

const type = (t) => (m) => m.type === t;

async function openRoom(s) {
  const screen = client(s.lanWs, { role: 'screen' });
  const room = await screen.next(type('room'));
  return { screen, code: room.code };
}

/** 從通道加入，回傳第一則訊息（joined 或 error） */
async function tunnelJoin(s, code, cid, ip, origin = s.tunnelOrigin) {
  const c = client(s.tunnelWs, { role: 'controller', room: code, cid, name: cid }, { ip, origin });
  await c.opened;
  return { c, first: await c.next((m) => m.type === 'joined' || m.type === 'error') };
}

test('預設不開外網：沒有通道連接埠、房間代碼 4 碼、/api/info 回報 remote=false', async () => {
  const app = createApp({ port: 0, host: '127.0.0.1' });
  const port = await app.start();
  assert.equal(app.tunnelPort(), null);
  assert.equal(app.remote, false);
  const info = await (await fetch(`http://127.0.0.1:${port}/api/info`)).json();
  assert.equal(info.remote, false);
  assert.equal(info.codeLength, 4);
  const screen = client(`ws://127.0.0.1:${port}/ws`, { role: 'screen' });
  assert.match((await screen.next(type('room'))).code, /^[A-Z]{4}$/);
  // 區網的網頁沒有壓縮（速度與內容完全照舊），但有 ETag
  const r = await fetch(`http://127.0.0.1:${port}/screen.js`, { headers: { 'accept-encoding': 'br, gzip' } });
  assert.equal(r.headers.get('content-encoding'), null);
  assert.ok(r.headers.get('etag'));
  screen.ws.terminate();
  await app.stop();
});

test('外網開啟：房間代碼 6 碼，兩個連接埠的權限逐項不同', async () => {
  const s = await remoteApp();
  const info = await (await fetch(`${s.lan}/api/info`)).json();
  assert.equal(info.remote, true);
  assert.equal(info.codeLength, 6);
  const { screen, code } = await openRoom(s);
  assert.match(code, /^[A-Z]{6}$/);

  const status = async (base, path, init) => (await fetch(base + path, { redirect: 'manual', ...init })).status;
  // 區網：全部照舊
  for (const p of ['/', '/index.html', '/screen.js', '/screen.css', '/gear-screen.js', '/api/info', '/api/rooms', '/healthz', '/play', '/controller.js']) {
    assert.equal(await status(s.lan, p), 200, `區網 ${p}`);
  }
  // 通道：主畫面帶去手機頁面，主畫面程式、API 一律擋掉
  const home = await fetch(`${s.tunnel}/`, { redirect: 'manual' });
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), '/play');
  assert.equal(await status(s.tunnel, '/index.html'), 302);
  for (const p of ['/screen.js', '/screen.css', '/gear-screen.js', '/sound.js', '/api/info', '/api/rooms', '/api/qr?text=x', '/healthz', '/vendor/../screen.js', '/%E0%A4%A']) {
    assert.ok([403, 400].includes(await status(s.tunnel, p)), `通道 ${p} 要擋掉`);
  }
  // 通道：手機頁面與它要用的檔案可以開
  for (const p of ['/play', '/p', '/play.html', '/controller.js', '/controller.css', '/pixel.css', '/pixel.js', '/pixel-icons.js', '/flow.js', '/gear.js', '/net-quality.js', '/awake.js', '/awake-media.js', '/icon.svg', '/games/kart/engine.js', '/vendor/three/three.module.js']) {
    assert.equal(await status(s.tunnel, p), 200, `通道 ${p}`);
  }
  assert.equal(await status(s.tunnel, '/play', { method: 'POST' }), 405);

  // WebSocket：通道不能當主畫面、Origin 要對、只能當手機
  await assert.rejects(client(s.tunnelWs, { role: 'screen' }, { origin: s.tunnelOrigin }).opened, (e) => e.status === 403);
  await assert.rejects(client(s.tunnelWs, { role: 'controller', room: code, cid: 'a' }).opened, (e) => e.status === 403, '沒有 Origin');
  await assert.rejects(client(s.tunnelWs, { role: 'controller', room: code, cid: 'a' }, { origin: 'https://evil.example' }).opened, (e) => e.status === 403);
  await assert.rejects(client(s.tunnelWs.replace('/ws', '/other'), { role: 'controller' }, { origin: s.tunnelOrigin }).opened, (e) => e.status === 400);
  // 區網的主畫面不受影響；標頭假裝從外網來也一樣（來源只看連接埠）
  const lanScreen = client(s.lanWs, { role: 'screen' }, { ip: '203.0.113.9', headers: { 'x-forwarded-for': '203.0.113.9' } });
  await lanScreen.next(type('room'));

  const { c, first } = await tunnelJoin(s, code, 'phone-1', '198.51.100.7');
  assert.equal(first.type, 'joined');
  await screen.next(type('join'));
  c.send({ t: 'ctl', s: 1, g: true });
  assert.deepEqual((await screen.next(type('input'))).data, { t: 'ctl', s: 1, g: true });
  screen.send({ type: 'send', to: first.player.id, data: { kind: 'pong', n: 1 } });
  assert.equal((await c.next(type('msg'))).data.kind, 'pong');

  // 公開網址的 Origin 也可以（真的通道 Host 是 trycloudflare 的網址）
  const s2 = await remoteApp({}, { publicUrl: 'https://abc-def.trycloudflare.com' });
  const r2 = await openRoom(s2);
  const ok = client(s2.tunnelWs, { role: 'controller', room: r2.code, cid: 'x' }, { origin: 'https://abc-def.trycloudflare.com' });
  assert.equal((await ok.next((m) => m.type === 'joined' || m.type === 'error')).type, 'joined');

  for (const w of [c.ws, screen.ws, lanScreen.ws, ok.ws, r2.screen.ws]) w.terminate();
  await s.app.stop();
  await s2.app.stop();
});

test('外網一定要房間代碼；錯太多次鎖住、換來源不受影響、時間到自動解鎖；區網不算次數', async () => {
  const s = await remoteApp({ failPerSource: 3, failWindowMs: 400, failGlobal: 100 });
  const { screen, code } = await openRoom(s);
  const ip = '198.51.100.20';
  // 沒有代碼、4 碼、錯的 6 碼都算錯
  for (const bad of ['', 'ABCD', 'ZZZZZZ']) {
    const { first } = await tunnelJoin(s, bad, 'guess', ip);
    assert.equal(first.code, 'NO_ROOM', bad);
  }
  // 第 4 次就算代碼對也被擋
  let r = await tunnelJoin(s, code, 'guess', ip);
  assert.equal(r.first.code, 'LOCKED');
  assert.ok(r.first.retryAfter >= 1);
  assert.equal(await r.c.closed, 4002);
  // 已經在房間裡的手機從同一個出口重連不受影響（先從別的出口加入，再換到被鎖的出口重連）
  const friend = await tunnelJoin(s, code, 'friend-cid', '198.51.100.40');
  friend.c.ws.terminate();
  assert.equal((await tunnelJoin(s, code, 'friend-cid', ip)).first.type, 'joined');
  // 同一個 IPv6 /64 網段換位址也算同一個來源
  for (let i = 0; i < 3; i++) await tunnelJoin(s, 'QQQQQQ', 'v6', `2001:db8:1:2::${i + 1}`);
  assert.equal((await tunnelJoin(s, code, 'v6', '2001:db8:1:2:ffff::9')).first.code, 'LOCKED');
  // 別的來源照常
  assert.equal((await tunnelJoin(s, code, 'other', '198.51.100.21')).first.type, 'joined');
  // 區網打錯不算（區網沒有鎖定，跟以前一樣）
  for (let i = 0; i < 5; i++) {
    const c = client(s.lanWs, { role: 'controller', room: 'QQQQ', cid: 'lan' }, { ip });
    assert.equal((await c.next(type('error'))).code, 'NO_ROOM');
  }
  // 時間到解鎖
  await sleep(450);
  r = await tunnelJoin(s, code, 'guess', ip);
  assert.equal(r.first.type, 'joined');
  // 記錄不寫房間代碼與完整 IP
  const all = s.logs.join('\n');
  assert.ok(!all.includes(code), '記錄裡不可以有房間代碼');
  assert.ok(!all.includes(ip) && !all.includes('198.51.100.21'), '記錄裡不可以有完整 IP');
  assert.match(all, /198\.51\.\*\.\*/);
  screen.ws.terminate();
  await s.app.stop();
});

test('全域錯誤上限：換 IP 猜也會鎖住新加入，但已經在房間裡的手機可以重連', async () => {
  const s = await remoteApp({ failPerSource: 100, failGlobal: 4, failWindowMs: 60_000 });
  const { screen, code } = await openRoom(s);
  const { c: old } = await tunnelJoin(s, code, 'friend', '192.0.2.1');
  old.ws.terminate();
  for (let i = 0; i < 4; i++) await tunnelJoin(s, 'QQQQQQ', 'x', `192.0.2.${10 + i}`);
  assert.equal((await tunnelJoin(s, code, 'newbie', '192.0.2.50')).first.code, 'LOCKED');
  const back = await tunnelJoin(s, code, 'friend', '192.0.2.99');
  assert.equal(back.first.type, 'joined', '斷線重連要拿回同一台車');
  back.c.ws.terminate();
  screen.ws.terminate();
  await s.app.stop();
});

test('外網連線數：每個來源與總數都有上限，關掉一條就空出名額', async () => {
  const s = await remoteApp({ connPerSource: 2, connTotal: 3 });
  const { screen, code } = await openRoom(s);
  const a = await tunnelJoin(s, code, 'a', '203.0.113.1');
  const b = await tunnelJoin(s, code, 'b', '203.0.113.1');
  assert.equal(b.first.type, 'joined');
  assert.equal((await tunnelJoin(s, code, 'c', '203.0.113.1')).first.code, 'BUSY');
  assert.equal((await tunnelJoin(s, code, 'd', '203.0.113.2')).first.type, 'joined');
  assert.equal((await tunnelJoin(s, code, 'e', '203.0.113.3')).first.code, 'BUSY', '總數滿了');
  a.c.ws.close();
  await a.c.closed;
  await sleep(50);
  assert.equal((await tunnelJoin(s, code, 'e', '203.0.113.3')).first.type, 'joined');
  // 區網不受外網的連線數影響
  const lan = client(s.lanWs, { role: 'controller', room: code, cid: 'lan' });
  assert.equal((await lan.next(type('joined'))).type, 'joined');
  screen.ws.terminate();
  await s.app.stop();
});

test('外網訊息：每秒則數上限、一直超過就斷線、太大的訊息直接斷線', async () => {
  const s = await remoteApp({ msgRate: 5, msgBurst: 5, msgDropClose: 30 });
  const { screen, code } = await openRoom(s);
  const { c } = await tunnelJoin(s, code, 'spam', '203.0.113.5');
  await screen.next(type('join'));
  for (let i = 0; i < 20; i++) c.send({ t: 'ctl', s: 0, n: i });
  await sleep(200);
  let got = 0;
  while (await screen.next(type('input'), 100).then(() => true, () => false)) got++;
  assert.ok(got >= 5 && got <= 7, `只收到前面幾則（${got}）`);
  for (let i = 0; i < 40; i++) c.send({ t: 'ctl' });
  assert.equal(await c.closed, 4008);

  const { c: big } = await tunnelJoin(s, code, 'big', '203.0.113.6');
  big.send({ t: 'ctl', pad: 'x'.repeat(REMOTE_LIMITS.msgMaxBytes + 10) });
  assert.equal(await big.closed, 1009);
  screen.ws.terminate();
  await s.app.stop();
});

test('正常操作不會被擋：用預設上限，連按 3 秒（每秒 45 則，比瀏覽器量到的極端連打每秒 41 則還多）全部送到', async () => {
  const s = await remoteApp();
  const { screen, code } = await openRoom(s);
  const { c } = await tunnelJoin(s, code, 'fast', '203.0.113.7');
  await screen.next(type('join'));
  let n = 0;
  const t0 = Date.now();
  for (let t = 0; t < 135; t++) {
    c.send({ t: 'ctl', s: t % 3 - 1, g: true, b: false, d: t % 2 === 0, n: n++ });
    // 照時間表送，不會因為計時器誤差變成一次送一大堆
    await sleep(Math.max(0, t0 + ((t + 1) * 1000) / 45 - Date.now()));
  }
  let got = 0;
  while (await screen.next(type('input'), 300).then(() => true, () => false)) got++;
  assert.equal(got, n);
  c.ws.terminate();
  screen.ws.terminate();
  await s.app.stop();
});

test('外網 HTTP 請求頻率：每個來源與總共都有上限；同一個出口 6 支手機同時第一次載入不會被擋', async () => {
  const s = await remoteApp({ httpBurst: 5, httpRate: 0.01, httpGlobalBurst: 8, httpGlobalRate: 0.01 });
  const get = (ip) => fetch(`${s.tunnel}/play`, { headers: { 'cf-connecting-ip': ip } }).then((r) => r.status);
  for (let i = 0; i < 5; i++) assert.equal(await get('203.0.113.8'), 200);
  assert.equal(await get('203.0.113.8'), 429);
  // 全域 8 個：已經用掉 5 個，再 3 個就滿
  for (let i = 0; i < 3; i++) assert.equal(await get('203.0.113.9'), 200);
  assert.equal(await get('203.0.113.10'), 429, '總數滿了');
  // 區網不受影響
  assert.equal((await fetch(`${s.lan}/play`)).status, 200);
  await s.app.stop();

  // 預設上限：手機畫面模式第一次載入約 140 個請求，6 支手機共用一個出口
  const d = await remoteApp();
  const files = ['/play', '/controller.js', '/pixel.css', '/games/kart/engine.js', '/vendor/three/three.module.js'];
  const statuses = await Promise.all(Array.from({ length: 6 * 140 }, (_, i) => fetch(`${d.tunnel}${files[i % files.length]}`, { headers: { 'cf-connecting-ip': '203.0.113.11' } }).then((r) => r.arrayBuffer().then(() => r.status))));
  assert.ok(statuses.every((x) => x === 200), '不可誤擋');
  await d.app.stop();
});

test('外網慢速連線：標頭一直送不完會被切斷', async () => {
  const s = await remoteApp({ headersTimeoutMs: 300, requestTimeoutMs: 600, checkIntervalMs: 100 });
  const port = Number(new URL(s.tunnel).port);
  const sock = net.connect(port, '127.0.0.1');
  await new Promise((r) => sock.once('connect', r));
  sock.write('GET /play HTTP/1.1\r\nHost: x\r\n');
  const t0 = Date.now();
  const ended = await new Promise((resolve) => {
    let data = '';
    sock.on('data', (d) => (data += d));
    sock.on('close', () => resolve(data));
    setTimeout(() => resolve('timeout'), 5000);
  });
  assert.notEqual(ended, 'timeout');
  assert.ok(Date.now() - t0 < 3000);
  await s.app.stop();
});

test('壓縮與 304：通道送 br／gzip 並放進記憶體快取，沒改過回 304；區網不壓縮但有 304', async () => {
  const s = await remoteApp();
  const file = '/vendor/three/three.core.js';
  const raw = readFileSync(new URL('../../node_modules/three/build/three.core.js', import.meta.url));
  const get = (base, headers = {}) => fetch(base + file, { headers });

  // fetch 會自動解壓，所以用 http 直接讀原始內容
  const rawGet = (enc, extra = {}) => new Promise((resolve, reject) => {
    const u = new URL(s.tunnel + file);
    const req = (net.connect(Number(u.port), '127.0.0.1'));
    let buf = Buffer.alloc(0);
    req.on('data', (d) => (buf = Buffer.concat([buf, d])));
    req.on('end', () => {
      const i = buf.indexOf('\r\n\r\n');
      const head = buf.subarray(0, i).toString();
      resolve({ head, body: buf.subarray(i + 4) });
    });
    req.on('error', reject);
    const lines = [`GET ${file} HTTP/1.1`, 'Host: x', 'Connection: close', `Accept-Encoding: ${enc}`, ...Object.entries(extra).map(([k, v]) => `${k}: ${v}`)];
    req.write(lines.join('\r\n') + '\r\n\r\n');
  });
  const br = await rawGet('gzip, deflate, br');
  assert.match(br.head, /content-encoding: br/i);
  assert.match(br.head, /vary: Accept-Encoding/i);
  assert.ok(br.body.length < raw.length / 4, `壓到四分之一以下（${br.body.length}）`);
  assert.ok(zlib.brotliDecompressSync(br.body).equals(raw));
  const gz = await rawGet('gzip');
  assert.match(gz.head, /content-encoding: gzip/i);
  assert.ok(zlib.gunzipSync(gz.body).equals(raw));
  const none = await rawGet('identity');
  assert.doesNotMatch(none.head, /content-encoding/i);
  assert.equal(none.body.length, raw.length);
  // 壓過的放在快取，不會每次重壓
  const before = s.app.assets.stats.compressed;
  await rawGet('br');
  await rawGet('br');
  assert.equal(s.app.assets.stats.compressed, before);
  // 已經壓不小的模型直接送原檔
  const bin = await fetch(`${s.tunnel}/games/kart/models/pilots.bin`);
  assert.equal(bin.headers.get('content-encoding'), null);

  // 304
  const first = await get(s.tunnel);
  const etag = first.headers.get('etag');
  assert.match(etag, /^W\/"/);
  assert.equal(first.headers.get('cache-control'), 'no-cache');
  assert.equal((await get(s.tunnel, { 'if-none-match': etag })).status, 304);
  assert.equal((await get(s.tunnel, { 'if-none-match': 'W/"nope"' })).status, 200);
  // 區網：一樣有 ETag 與 304，內容不壓縮
  const lan = await rawGet.call(null, 'br').then(() => get(s.lan, { 'accept-encoding': 'br' }));
  assert.equal(lan.headers.get('content-encoding'), null);
  assert.equal(lan.headers.get('etag'), etag);
  assert.equal((await get(s.lan, { 'if-none-match': etag })).status, 304);
  assert.equal(Buffer.from(await lan.arrayBuffer()).length, raw.length);
  await s.app.stop();
});

test('通道連接埠被占用時 start 會失敗，區網連接埠也不會留著', async () => {
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const busy = blocker.address().port;
  const app = createApp({ port: 0, host: '127.0.0.1', tunnelPort: busy });
  await assert.rejects(app.start(), /EADDRINUSE/);
  assert.equal(app.server.listening, false);
  blocker.close();
});
