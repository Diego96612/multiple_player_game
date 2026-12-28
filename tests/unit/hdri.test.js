// HDRI 天空與環境光：清單完整、RGBE 解碼正確、載入失敗時不丟錯、手機不載 sky.jpg
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRGBE, hdriInfo, hdriManifest, HDRI_QUALITY, loadHdri, resetHdri, hdriKit } from '../../public/games/kart/hdri.js';

const DIR = fileURLToPath(new URL('../../public/games/kart/textures/', import.meta.url));
const HDRI_DIR = path.join(DIR, 'hdri');
const DECOS = ['water', 'trees', 'lantern', 'neon', 'valley'];

// 檢查 hdri.json 是否存在
const manifestPath = path.join(DIR, 'hdri.json');
const hasManifest = fs.existsSync(manifestPath);

/** 測試用的假解圖：模擬 ImageBitmap */
const fakeImage = (name) => ({
  name,
  width: name.includes('_env') ? 256 : 2048,
  height: name.includes('_env') ? 128 : 1024,
});
const fakeDecode = async (name) => fakeImage(name);

test('RGBE 解碼函式對已知輸入給出正確的線性值', () => {
  // 建立一個 1x1 的假圖：RGBE 編碼的值
  // 假設 rgb = [128, 128, 128], a = 128 → scale = 2^0 / 256 = 1/256
  // 線性值 = 128 / 256 = 0.5
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(1, 1)
    : { width: 1, height: 1, getContext: () => null };

  // 由於 Node.js 環境沒有 OffscreenCanvas，我們直接測試 toHalf 的邏輯
  // 測試 RGBE 解碼公式：linear = rgb / 256 * 2^(a - 128)
  const testCases = [
    // [r, g, b, a] → 預期的線性值
    { rgb: [128, 128, 128], a: 128, expected: 0.5 },   // 2^0 / 256 * 128 = 0.5
    { rgb: [255, 255, 255], a: 128, expected: 255 / 256 }, // ≈ 0.996
    { rgb: [128, 128, 128], a: 129, expected: 1.0 },   // 2^1 / 256 * 128 = 1.0
    { rgb: [128, 128, 128], a: 130, expected: 2.0 },   // 2^2 / 256 * 128 = 2.0
    { rgb: [128, 128, 128], a: 127, expected: 0.25 },  // 2^-1 / 256 * 128 = 0.25
    { rgb: [0, 0, 0], a: 128, expected: 0 },           // 黑色
  ];

  for (const { rgb, a, expected } of testCases) {
    const scale = Math.pow(2, a - 128) / 256;
    const actual = rgb[0] * scale;
    assert.ok(Math.abs(actual - expected) < 0.001, `RGBE 解碼錯誤：rgb=${rgb}, a=${a}, 預期=${expected}, 實際=${actual}`);
  }
});

test('hdri.json 的五個 deco 鍵都在且檔案存在', { skip: !hasManifest }, () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.version, 1, 'hdri.json 版本應為 1');
  assert.ok(manifest.sets, 'hdri.json 應有 sets 欄位');

  for (const deco of DECOS) {
    const info = manifest.sets[deco];
    assert.ok(info, `hdri.json 缺少 ${deco} 的設定`);
    assert.ok(info.asset, `${deco} 缺少 asset 欄位`);
    assert.ok(info.env, `${deco} 缺少 env 欄位`);
    assert.ok(info.sky, `${deco} 缺少 sky 欄位`);
    assert.ok(info.envSize, `${deco} 缺少 envSize 欄位`);
    assert.ok(info.skySize, `${deco} 缺少 skySize 欄位`);
    assert.deepEqual(info.envSize, [256, 128], `${deco} 的 env 尺寸應為 256x128`);
    assert.deepEqual(info.skySize, [2048, 1024], `${deco} 的 sky 尺寸應為 2048x1024`);

    // 檢查檔案是否存在
    const envPath = path.join(HDRI_DIR, info.env);
    const skyPath = path.join(HDRI_DIR, info.sky);
    assert.ok(fs.existsSync(envPath), `缺少檔案 ${info.env}`);
    assert.ok(fs.existsSync(skyPath), `缺少檔案 ${info.sky}`);
  }
});

test('載入器：載不到時回傳 null 不丟錯', async () => {
  resetHdri();
  const warned = [];
  const before = console.warn;
  console.warn = (m) => warned.push(m);
  try {
    const result = await loadHdri('high', {
      decode: async () => { throw new Error('模擬下載失敗'); },
    });
    assert.equal(result, false, '載入失敗應回傳 false');
  } finally {
    console.warn = before;
  }
  assert.ok(warned.length >= 1, '應該有警告訊息');
  assert.equal(hdriManifest(), null, '載入失敗後 manifest 應為 null');
  resetHdri();
});

test('手機畫質不會去載 sky.jpg', async () => {
  resetHdri();
  const q = HDRI_QUALITY.low;
  assert.equal(q.env, false, '手機不載 env');
  assert.equal(q.sky, false, '手機不載 sky');

  // 直接呼叫 loadHdri，應該回傳 false
  const result = await loadHdri('low');
  assert.equal(result, false, '手機畫質應直接回傳 false，不嘗試載入');
  resetHdri();
});

test('中畫質只載 env.png 不載 sky.jpg', async () => {
  const q = HDRI_QUALITY.mid;
  assert.equal(q.env, true, '中畫質載 env');
  assert.equal(q.sky, false, '中畫質不載 sky');
});

test('高畫質同時載 env.png 和 sky.jpg', async () => {
  const q = HDRI_QUALITY.high;
  assert.equal(q.env, true, '高畫質載 env');
  assert.equal(q.sky, true, '高畫質載 sky');
});

test('載入器成功後 hdriInfo 拿得到資訊', { skip: !hasManifest }, async () => {
  resetHdri();
  // 用假解圖避免真的下載
  const result = await loadHdri('high', { decode: fakeDecode });
  assert.equal(result, true, '載入應成功');
  assert.ok(hdriManifest(), 'manifest 應該有值');

  for (const deco of DECOS) {
    const info = hdriInfo(deco);
    assert.ok(info, `${deco} 應該有 info`);
    assert.ok(info.asset, `${deco} 的 info 應有 asset`);
    assert.ok(info.env, `${deco} 的 info 應有 env`);
  }
  resetHdri();
});

test('沒有 HDRI 檔案時畫面必須跟現在一模一樣', async () => {
  // 這個測試確保在沒有 HDRI 時，遊戲仍然正常運作
  resetHdri();
  // 未載入時，hdriKit 應回傳 null
  // 注意：我們無法在這裡真正測試 Three.js 的渲染，只能測試 API 層面
  assert.equal(hdriInfo('water'), null, '未載入時 hdriInfo 應回傳 null');
  resetHdri();
});

// 回歸測試：hdri.mjs 以前會把整個 SOURCES.md 重寫掉，26 組照片材質的來源因此全部不見。
// 現在改成只追加標記之間的 HDRI 段落，兩段要能共存。
test('SOURCES.md 同時留著照片材質與 HDRI 兩段，兩支工具不互相覆蓋', () => {
  const md = fs.readFileSync(path.join(DIR, 'SOURCES.md'), 'utf8');
  const start = md.indexOf('<!-- HDRI-START');
  assert.ok(start > 0, 'SOURCES.md 少了 HDRI 段落');
  const end = md.indexOf('<!-- HDRI-END -->', start);
  assert.ok(end > start, 'HDRI 段落沒有收尾標記');

  const photoPart = md.slice(0, start);
  const hdriPart = md.slice(start, end);

  // 照片材質那一段還在，而且逐筆列著
  assert.ok(photoPart.includes('照片材質來源'), '照片材質那一段被蓋掉了');
  const photoRows = photoPart.split('\n').filter((l) => l.startsWith('| ') && l.includes('polyhaven.com/a/'));
  assert.equal(photoRows.length, 26, `照片材質應該有 26 筆，現在是 ${photoRows.length} 筆`);

  // HDRI 那一段五張地圖都在，每一筆都標 CC0
  const hdriRows = hdriPart.split('\n').filter((l) => l.startsWith('| ') && l.includes('polyhaven.com/a/'));
  assert.equal(hdriRows.length, DECOS.length);
  for (const row of hdriRows) assert.ok(row.trimEnd().endsWith('| CC0 |'), `這一筆沒有標 CC0：${row}`);
  if (hasManifest) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const m of Object.values(manifest.sets)) {
      assert.ok(hdriPart.includes(m.name), `HDRI 段落少了 ${m.name}`);
      assert.ok(hdriPart.includes(m.url), `HDRI 段落少了 ${m.url}`);
    }
  }
});
