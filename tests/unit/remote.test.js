// 外網防護的純邏輯：令牌桶、錯誤次數鎖定、連線數、來源判斷、記錄去識別化、Origin、通道允許的路徑
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REMOTE_LIMITS, TokenBucket, RateLimiter, FailureGuard, ConnectionCounter,
  sourceKey, maskIp, maskCode, originAllowed, tunnelPathAllowed,
} from '../../server/remote.js';
import { RoomManager } from '../../server/rooms.js';
import { netQuality, cleanQuality, NET_LABELS } from '../../public/net-quality.js';

test('令牌桶：一下子最多 burst 個，之後照每秒 rate 補回來', () => {
  const b = new TokenBucket(10, 3, 0);
  assert.equal(b.take(0), true);
  assert.equal(b.take(0), true);
  assert.equal(b.take(0), true);
  assert.equal(b.take(0), false);
  assert.equal(b.take(100), true, '0.1 秒補 1 個');
  assert.equal(b.take(100), false);
  assert.equal(b.full(10_000), true);
});

test('每個來源各自限流，再加一個全域上限', () => {
  const r = new RateLimiter({ rate: 1, burst: 2, globalRate: 1, globalBurst: 3 });
  assert.equal(r.allow('a', 0), true);
  assert.equal(r.allow('a', 0), true);
  assert.equal(r.allow('a', 0), false);
  assert.equal(r.allow('b', 0), true);
  assert.equal(r.allow('c', 0), false, '全域滿了');
  // 補滿的桶會被清掉，不會一直佔記憶體
  r.sweep(60_000);
  assert.equal(r.buckets.size, 0);
});

test('錯誤代碼：同一個來源錯到上限就鎖住，過了區間自動解鎖', () => {
  const g = new FailureGuard({ windowMs: 1000, perSource: 3, global: 100 });
  for (let i = 0; i < 2; i++) g.record('a', i * 10);
  assert.equal(g.sourceLocked('a', 30), false);
  g.record('a', 40);
  assert.equal(g.sourceLocked('a', 50), true);
  assert.equal(g.sourceLocked('b', 50), false, '別的來源不受影響');
  assert.equal(g.retryAfter('a', 50), 950);
  assert.equal(g.sourceLocked('a', 1001), false, '最早那次過期就解鎖');
  assert.equal(g.retryAfter('a', 1001), 0);
});

test('錯誤代碼：全部來源加起來到上限也會鎖住（單一來源可以換 IP）', () => {
  const g = new FailureGuard({ windowMs: 1000, perSource: 100, global: 3 });
  g.record('a', 0);
  g.record('b', 0);
  assert.equal(g.globalLocked(0), false);
  g.record('c', 0);
  assert.equal(g.globalLocked(0), true);
  assert.equal(g.retryAfter('z', 500), 500);
  assert.equal(g.globalLocked(1000), false);
});

test('連線數：每個來源與總數，釋放只算一次', () => {
  const c = new ConnectionCounter({ perSource: 2, total: 3 });
  const a1 = c.acquire('a');
  const a2 = c.acquire('a');
  assert.ok(a1 && a2);
  assert.equal(c.acquire('a'), null);
  const b1 = c.acquire('b');
  assert.ok(b1);
  assert.equal(c.acquire('c'), null, '總數滿了');
  a1();
  a1();
  assert.equal(c.count, 2);
  assert.ok(c.acquire('c'));
  a2();
  b1();
  assert.equal(c.bySource.has('a'), false);
});

test('來源：只看 CF-Connecting-IP，IPv6 同一個 /64 算同一個，亂寫的算 unknown', () => {
  const req = (ip) => ({ headers: ip == null ? {} : { 'cf-connecting-ip': ip } });
  assert.equal(sourceKey(req('203.0.113.5')), '203.0.113.5');
  assert.equal(sourceKey(req('2001:db8:1:2::1')), sourceKey(req('2001:0db8:0001:0002:ffff::9')));
  assert.notEqual(sourceKey(req('2001:db8:1:2::1')), sourceKey(req('2001:db8:1:3::1')));
  assert.equal(sourceKey(req()), 'unknown');
  assert.equal(sourceKey(req('<script>')), 'unknown');
  assert.equal(sourceKey(req('1:2:3')), 'unknown');
});

test('記錄不留房間代碼與完整 IP', () => {
  assert.equal(maskIp('203.0.113.55'), '203.0.*.*');
  assert.equal(maskIp('2001:db8:1:2::/64'), '2001:db8:…');
  assert.equal(maskIp('unknown'), 'unknown');
  assert.equal(maskCode('ABCDEF'), 'A*****');
  assert.equal(maskCode(''), '');
});

test('WebSocket 的 Origin 要跟公開網址或 Host 相同', () => {
  const req = (origin, host = 'abc.trycloudflare.com') => ({ headers: { origin, host } });
  assert.equal(originAllowed(req('https://abc.trycloudflare.com')), true);
  assert.equal(originAllowed(req('https://evil.example')), false);
  assert.equal(originAllowed(req(undefined)), false);
  assert.equal(originAllowed(req('not a url')), false);
  assert.equal(originAllowed(req('https://abc.trycloudflare.com', 'multiple-player-game:3001'), 'https://abc.trycloudflare.com'), true);
  assert.equal(originAllowed(req('https://evil.example', 'multiple-player-game:3001'), 'https://abc.trycloudflare.com'), false);
  assert.equal(originAllowed(req('https://abc.trycloudflare.com', 'x'), 'not a url'), false);
});

test('通道只開手機頁面要用的檔案，主畫面與 API 都不開', () => {
  for (const ok of ['/play', '/p', '/play.html', '/controller.js', '/games/kart/engine.js', '/vendor/three/three.module.js']) assert.equal(tunnelPathAllowed(ok), true, ok);
  for (const bad of ['/', '/index.html', '/screen.js', '/screen.css', '/gear-screen.js', '/api/info', '/api/rooms', '/api/qr', '/healthz', '/games/../screen.js', '/games/%2e%2e/screen.js', '/%E0%A4%A']) {
    assert.equal(tunnelPathAllowed(bad), false, bad);
  }
});

test('手機頁面 import 的根目錄檔案都在通道的允許清單裡', () => {
  const src = readFileSync(new URL('../../public/controller.js', import.meta.url), 'utf8');
  const roots = [...src.matchAll(/from '\.\/([^/']+\.js)'/g)].map((m) => `/${m[1]}`);
  assert.ok(roots.length > 3);
  for (const r of roots) assert.equal(tunnelPathAllowed(r), true, r);
  // 手機頁面的模組再 import 的根目錄檔案（保持清醒的 awake.js 與它的備用影片）也要開
  const awakeSrc = readFileSync(new URL('../../public/awake.js', import.meta.url), 'utf8');
  for (const m of awakeSrc.matchAll(/from '\.\/([^/']+\.js)'/g)) assert.equal(tunnelPathAllowed(`/${m[1]}`), true, m[1]);
  const html = readFileSync(new URL('../../public/play.html', import.meta.url), 'utf8');
  for (const m of html.matchAll(/(?:href|src)="(\/[^"]+)"/g)) assert.equal(tunnelPathAllowed(m[1]), true, m[1]);
});

test('外網的房間代碼加長到 6 碼，預設上限有寫', () => {
  assert.equal(REMOTE_LIMITS.codeLength, 6);
  const rm = new RoomManager({ codeLength: REMOTE_LIMITS.codeLength });
  assert.match(rm.createRoom().code, /^[A-HJ-NP-Z]{6}$/);
  assert.match(new RoomManager().createRoom().code, /^[A-Z]{4}$/, '區網維持 4 碼');
  assert.ok(REMOTE_LIMITS.httpBurst >= 6 * 140, '同一個出口好幾支手機第一次載入不可誤擋');
  assert.ok(REMOTE_LIMITS.msgRate >= 45, '正常連按不可誤擋（瀏覽器量到極端連打每秒 41 則）');
});

test('連線品質：好、普通、差，沒回應也算差', () => {
  assert.equal(netQuality(null, 0), 'wait');
  assert.equal(netQuality(60, 0), 'good');
  assert.equal(netQuality(60, 1), 'ok', '漏一次就不算好');
  assert.equal(netQuality(250, 0), 'ok');
  assert.equal(netQuality(900, 0), 'bad');
  assert.equal(netQuality(60, 2), 'bad');
  assert.equal(netQuality(null, 1), 'bad');
  assert.equal(cleanQuality('good'), 'good');
  assert.equal(cleanQuality('<b>'), 'wait');
  assert.equal(cleanQuality('constructor'), 'wait');
  for (const q of ['good', 'ok', 'bad', 'wait']) assert.ok(NET_LABELS[q]);
});
