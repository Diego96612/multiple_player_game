// 靜態檔案的 ETag 與壓縮方式挑選
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickEncoding, etagOf, etagMatches, COMPRESSIBLE } from '../../server/assets.js';

test('Accept-Encoding：br 優先，其次 gzip，q=0 代表不要', () => {
  assert.equal(pickEncoding('gzip, deflate, br'), 'br');
  assert.equal(pickEncoding('gzip'), 'gzip');
  assert.equal(pickEncoding('br;q=0, gzip;q=0.5'), 'gzip');
  assert.equal(pickEncoding('identity'), '');
  assert.equal(pickEncoding(''), '');
  assert.equal(pickEncoding(undefined), '');
});

test('ETag 跟著檔案大小與修改時間變，If-None-Match 可以比對多個與弱比對', () => {
  const a = etagOf({ size: 1000, mtimeMs: 1700000000123.4 });
  assert.match(a, /^W\/"[0-9a-f]+-[0-9a-f]+"$/);
  assert.notEqual(a, etagOf({ size: 1001, mtimeMs: 1700000000123.4 }));
  assert.notEqual(a, etagOf({ size: 1000, mtimeMs: 1700000009999 }));
  assert.equal(etagMatches(a, a), true);
  assert.equal(etagMatches(`"x", ${a}`, a), true);
  assert.equal(etagMatches(a.replace('W/', ''), a), true);
  assert.equal(etagMatches('*', a), true);
  assert.equal(etagMatches('"nope"', a), false);
  assert.equal(etagMatches(undefined, a), false);
});

test('文字與模型檔壓縮，圖片不壓', () => {
  for (const e of ['.js', '.css', '.html', '.json', '.svg', '.bin']) assert.ok(COMPRESSIBLE.has(e), e);
  for (const e of ['.png', '.jpg']) assert.ok(!COMPRESSIBLE.has(e), e);
});
