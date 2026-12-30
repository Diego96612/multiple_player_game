// 功能測試：外網（與區網）送得進來的任何東西都不可以讓伺服器結束
// 畸形網址、奇怪的查詢字串、標頭、cookie、非 JSON 或 JSON 不是物件的訊息、超長名字、二進位訊息、超過大小上限的訊息
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import WebSocket from 'ws';
import { createApp, parseMessage, parseRequestUrl } from '../../server/app.js';
import { REMOTE_LIMITS } from '../../server/remote.js';

// 有任何未處理的例外或 rejection 都記下來，最後檢查是 0
const crashes = [];
const onCrash = (e) => crashes.push(String(e?.message || e));
process.on('uncaughtException', onCrash);
process.on('unhandledRejection', onCrash);

let app;
let lanPort;
let tunnelPort;
let code;
let screen;
const inputs = [];

before(async () => {
  app = createApp({ port: 0, host: '127.0.0.1', tunnelPort: 0, heartbeatMs: 200, limits: { headersTimeoutMs: 1000, requestTimeoutMs: 2000, checkIntervalMs: 200 } });
  lanPort = await app.start();
  tunnelPort = app.tunnelPort();
  screen = new WebSocket(`ws://127.0.0.1:${lanPort}/ws?role=screen`);
  code = await new Promise((resolve) => {
    screen.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'room') resolve(m.code);
      if (m.type === 'input') inputs.push(m);
    });
  });
});

after(async () => {
  screen?.terminate();
  await app?.stop();
  process.off('uncaughtException', onCrash);
  process.off('unhandledRejection', onCrash);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ports = () => [['區網', lanPort], ['通道', tunnelPort]];

/** 用原始 TCP 送一段文字，回傳第一行（狀態列） */
function raw(port, text, ms = 1500) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(text));
    let out = '';
    s.on('data', (d) => (out += d));
    s.on('error', () => {});
    s.on('close', () => resolve(out.split('\r\n')[0]));
    setTimeout(() => s.destroy(), ms);
  });
}

const upgradeHead = (target, extra = '') =>
  `GET ${target} HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n${extra}\r\n`;

/** 伺服器還活著：兩個連接埠都能開手機頁面，而且外網手機能正常加入並送出操作 */
async function stillServing(tag) {
  for (const [name, port] of ports()) {
    const r = await fetch(`http://127.0.0.1:${port}/play`);
    assert.equal(r.status, 200, `${tag}：${name} 還能服務`);
    await r.arrayBuffer();
  }
  const ws = new WebSocket(`ws://127.0.0.1:${tunnelPort}/ws?role=controller&room=${code}&cid=alive&name=alive`, {
    origin: `http://127.0.0.1:${tunnelPort}`,
    headers: { 'cf-connecting-ip': '192.0.2.200' },
  });
  const first = await new Promise((resolve, reject) => {
    ws.once('message', (m) => resolve(JSON.parse(m.toString())));
    ws.once('error', reject);
  });
  assert.equal(first.type, 'joined', `${tag}：還能加入`);
  const before = inputs.length;
  ws.send(JSON.stringify({ t: 'ctl', s: 0 }));
  for (let i = 0; i < 50 && inputs.length === before; i++) await sleep(20);
  assert.ok(inputs.length > before, `${tag}：操作還轉得到主畫面`);
  ws.terminate();
  assert.deepEqual(crashes, [], `${tag}：沒有未處理的例外`);
}

test('安全解析網址：只接受單一個「/」開頭，其他都是 null', () => {
  assert.equal(parseRequestUrl('/play?room=ABCD').pathname, '/play');
  assert.equal(parseRequestUrl('/play?room=ABCD').searchParams.get('room'), 'ABCD');
  assert.equal(parseRequestUrl('/%').pathname, '/%');
  for (const bad of ['//', '//evil.example/x', 'http://[', 'http://a/play', '*', '', 'play', undefined, null, 42, `/${'a'.repeat(9000)}`]) {
    assert.equal(parseRequestUrl(bad), null, String(bad).slice(0, 30));
  }
});

test('收到的訊息只接受一般物件', () => {
  assert.deepEqual(parseMessage(Buffer.from('{"t":"ctl"}')), { t: 'ctl' });
  for (const bad of ['null', '[]', '[1,2]', '42', '"x"', 'true', 'not json', '', '{', Buffer.from([0xff, 0xfe, 0x00, 0x01])]) {
    assert.equal(parseMessage(typeof bad === 'string' ? Buffer.from(bad) : bad), null, String(bad));
  }
});

test('畸形網址：兩個連接埠的一般請求與 WebSocket 升級都回 400，之後照常服務', async () => {
  for (const [name, port] of ports()) {
    for (const target of ['//', 'http://[', '*', 'http://a/play', '//evil.example/ws', `/${'a'.repeat(9000)}`]) {
      assert.match(await raw(port, `GET ${target} HTTP/1.1\r\nHost: a\r\n\r\n`), /^HTTP\/1\.1 400/, `${name} GET ${target.slice(0, 20)}`);
      assert.match(await raw(port, upgradeHead(target)), /^HTTP\/1\.1 400/, `${name} 升級 ${target.slice(0, 20)}`);
    }
    // 其他怪路徑：不一定是 400，但不可以讓程式結束
    for (const target of ['/%', '/games/%E0%A4%A', '/games/..%2f..%2fserver/app.js', '/games/kart/%00', '/ws?%zz=%', '/ws?role=%E0']) {
      const line = await raw(port, `GET ${target} HTTP/1.1\r\nHost: a\r\n\r\n`);
      assert.match(line, /^HTTP\/1\.1 [2345]\d\d/, `${name} ${target}`);
      await raw(port, upgradeHead(target));
    }
    // 不是 HTTP 的垃圾、沒有送完的升級
    await raw(port, '\x00\x01\x02 garbage\r\n\r\n');
    await raw(port, 'GET /ws HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  }
  await stillServing('畸形網址之後');
});

test('奇怪的查詢字串：缺參數、重複參數、超長名字、怪字元、怪房間代碼', async () => {
  const origin = `http://127.0.0.1:${tunnelPort}`;
  const queries = [
    '',
    'role=',
    'role=controller',
    'role=controller&role=screen',
    'role=screen&role=controller',
    `role=controller&room=${code}&cid=&name=`,
    `role=controller&room=${code}&cid=${'c'.repeat(3000)}&name=${'名'.repeat(2000)}`,
    `role=controller&room=${code}&cid=x1&name=%00%01%3Cscript%3E%F0%9F%98%80`,
    `role=controller&room=${encodeURIComponent('ÀÉ{}[]')}&cid=x2`,
    `role=controller&room=${code.toLowerCase()}%20&cid=x3&name=${encodeURIComponent('\u202e反向文字')}`,
    'role=controller&room[]=a&cid[]=b',
    'role=controller&room=%E0%A4%A&cid=%',
  ];
  for (const q of queries) {
    for (const [base, opts] of [[`ws://127.0.0.1:${tunnelPort}/ws`, { origin, headers: { 'cf-connecting-ip': '192.0.2.10' } }], [`ws://127.0.0.1:${lanPort}/ws`, {}]]) {
      const ws = new WebSocket(`${base}?${q}`, opts);
      await new Promise((resolve) => {
        ws.on('error', () => resolve());
        ws.on('unexpected-response', (req) => {
          req.destroy();
          resolve();
        });
        ws.on('close', () => resolve());
        ws.on('message', () => setTimeout(resolve, 50));
      });
      ws.terminate();
    }
  }
  // HTTP 也帶一樣的查詢字串
  for (const q of queries) {
    for (const [, port] of ports()) await (await fetch(`http://127.0.0.1:${port}/play?${q}`)).arrayBuffer();
  }
  await (await fetch(`http://127.0.0.1:${lanPort}/api/qr?text=${'%'.repeat(10)}`)).arrayBuffer();
  await (await fetch(`http://127.0.0.1:${lanPort}/api/qr?text=${encodeURIComponent('x'.repeat(5000))}`)).arrayBuffer();
  await stillServing('奇怪的查詢字串之後');
});

test('奇怪的標頭與 cookie：假的、重複的、超長的 CF-Connecting-IP、Origin、Host、壓縮與快取標頭', async () => {
  const heads = [
    'CF-Connecting-IP: not-an-ip\r\n',
    'CF-Connecting-IP: 1.2.3.4\r\nCF-Connecting-IP: 5.6.7.8\r\n',
    'CF-Connecting-IP: ::::::::::\r\n',
    `CF-Connecting-IP: ${'9'.repeat(4000)}\r\n`,
    'CF-Connecting-IP: 2001:db8::1%eth0\r\n',
    'Origin: \r\n',
    'Origin: http://[\r\n',
    'Origin: null\r\n',
    `Cookie: ${'a=b; '.repeat(2000)}\r\n`,
    'Cookie: %%%; =;;;\r\n',
    'Accept-Encoding: br;q=abc, gzip;q=, *;q=-1\r\n',
    'If-None-Match: W/\r\n',
    `If-None-Match: ${'"x",'.repeat(1000)}\r\n`,
    'Range: bytes=999999-\r\n',
    'Content-Length: 5\r\n',
  ];
  for (const [, port] of ports()) {
    for (const h of heads) {
      await raw(port, `GET /play HTTP/1.1\r\nHost: a\r\n${h}\r\n`, 600);
      await raw(port, `GET /games/kart/engine.js HTTP/1.1\r\nHost: a\r\n${h}\r\n`, 600);
      await raw(port, upgradeHead(`/ws?role=controller&room=${code}&cid=h`, h), 600);
    }
    // 沒有 Host、Host 很怪
    await raw(port, 'GET /play HTTP/1.1\r\n\r\n', 600);
    await raw(port, 'GET /play HTTP/1.1\r\nHost: [::1\r\n\r\n', 600);
    await raw(port, upgradeHead(`/ws?role=controller&room=${code}&cid=h`, 'Host: \r\nOrigin: http://\r\n'), 600);
  }
  await stillServing('奇怪的標頭之後');
});

test('奇怪的訊息：非 JSON、null、陣列、數字、字串、二進位、很深的 JSON、超過大小上限，都不會轉給主畫面也不會讓程式結束', async () => {
  for (const [name, port, extra] of [['通道', tunnelPort, { origin: `http://127.0.0.1:${tunnelPort}`, headers: { 'cf-connecting-ip': '192.0.2.20' } }], ['區網', lanPort, {}]]) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=controller&room=${code}&cid=msg-${name}&name=m`, extra);
    await new Promise((resolve) => ws.once('message', resolve));
    const before = inputs.length;
    for (const m of ['not json', 'null', '[]', '[1,{"t":"ctl"}]', '42', '"ctl"', 'true', '', '{', '{"t":', '\u0000']) ws.send(m);
    ws.send(Buffer.from([0x00, 0xff, 0x7b, 0x22]), { binary: true });
    ws.send(Buffer.from('{"t":"item"}'), { binary: true }); // 二進位但內容是 JSON 物件：照樣當成一般訊息
    ws.send('['.repeat(2000) + ']'.repeat(2000));
    ws.send(`{"a":${'{"a":'.repeat(1000)}1${'}'.repeat(1000)}}`);
    ws.send(JSON.stringify({ t: 'ping', n: { x: [1, 2, 3] }, rtt: 'NaN', q: '__proto__', __proto__: { polluted: true } }));
    await sleep(300);
    const got = inputs.slice(before).map((m) => m.data);
    assert.ok(got.every((d) => d && typeof d === 'object' && !Array.isArray(d)), `${name}：只轉送一般物件`);
    assert.ok(got.some((d) => d.t === 'item'), `${name}：正常的訊息照常轉送`);
    assert.equal({}.polluted, undefined, '不會汙染物件原型');
    ws.terminate();
  }
  // 大小：通道超過上限直接斷線，區網超過 4KB 丟掉
  const big = new WebSocket(`ws://127.0.0.1:${tunnelPort}/ws?role=controller&room=${code}&cid=big&name=b`, { origin: `http://127.0.0.1:${tunnelPort}`, headers: { 'cf-connecting-ip': '192.0.2.21' } });
  await new Promise((resolve) => big.once('message', resolve));
  big.send('x'.repeat(REMOTE_LIMITS.msgMaxBytes + 1));
  assert.equal(await new Promise((r) => big.on('close', r)), 1009);
  const lanBig = new WebSocket(`ws://127.0.0.1:${lanPort}/ws?role=controller&room=${code}&cid=lanbig&name=b`);
  await new Promise((resolve) => lanBig.once('message', resolve));
  lanBig.send(JSON.stringify({ t: 'ctl', pad: 'y'.repeat(100_000) }));
  lanBig.send(Buffer.alloc(200_000), { binary: true });
  await sleep(200);
  lanBig.terminate();
  await stillServing('奇怪的訊息之後');
});

test('WebSocket 層的壞資料：不合法的 UTF-8 文字框、沒有遮罩的框、亂送的位元組', async () => {
  for (const [, port] of ports()) {
    const extra = `Origin: http://127.0.0.1:${port}\r\nCF-Connecting-IP: 192.0.2.30\r\n`;
    for (const frame of [
      Buffer.from([0x81, 0x82, 1, 2, 3, 4, 0xff ^ 1, 0xfe ^ 2]), // 文字框但內容不是 UTF-8
      Buffer.from([0x81, 0x02, 0x41, 0x42]), // 用戶端沒加遮罩
      Buffer.from([0x8f, 0x80, 0, 0, 0, 0]), // 不存在的操作碼
      Buffer.from([0x81, 0xff, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // 宣稱超大長度
      Buffer.from('random garbage that is not a frame'),
    ]) {
      await new Promise((resolve) => {
        const s = net.connect(port, '127.0.0.1', () => s.write(upgradeHead(`/ws?role=controller&room=${code}&cid=frame&name=f`, extra)));
        let upgraded = false;
        s.on('data', (d) => {
          if (!upgraded && d.toString().startsWith('HTTP/1.1 101')) {
            upgraded = true;
            s.write(frame);
          }
        });
        s.on('error', () => {});
        s.on('close', resolve);
        setTimeout(() => s.destroy(), 600);
      });
    }
  }
  await stillServing('壞掉的 WebSocket 資料之後');
});

test('收尾：整個過程沒有任何未處理的例外，stop 可以正常結束', async () => {
  assert.deepEqual(crashes, []);
  const extra = createApp({ port: 0, host: '127.0.0.1', tunnelPort: 0 });
  await extra.start();
  await raw(extra.tunnelPort(), 'GET // HTTP/1.1\r\nHost: a\r\n\r\n');
  await raw(extra.tunnelPort(), upgradeHead('http://['));
  const done = await Promise.race([extra.stop().then(() => 'ok'), sleep(5000).then(() => 'timeout')]);
  assert.equal(done, 'ok');
});
