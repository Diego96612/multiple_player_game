// 像素介面工具：圖示、點陣字、道具圖示都要齊全，格式不能錯
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, ICON_COLORS } from '../../public/pixel-icons.js';
import { GLYPHS, artReady, drawArt, iconFrameCount, iconFrames, isPlain, label, pxTextWidth, pixelate } from '../../public/pixel.js';
import { ITEMS } from '../../public/games/kart/items.js';

test('每個圖示都是 16×16，字母都在調色盤裡', () => {
  for (const [name, def] of Object.entries(ICONS)) {
    for (const rows of [def.rows, def.alt].filter(Boolean)) {
      assert.equal(rows.length, 16, `${name} 要有 16 行`);
      for (const row of rows) {
        assert.equal(row.length, 16, `${name} 每行要 16 個字`);
        for (const ch of row) assert.ok(ch === '.' || Object.hasOwn(ICON_COLORS, ch), `${name} 有不認得的字母 ${ch}`);
      }
    }
  }
});

test('所有道具都有自己的像素圖示，而且每個都有動畫', () => {
  const used = new Set();
  for (const [id, item] of Object.entries(ITEMS)) {
    assert.ok(Object.hasOwn(ICONS, item.icon), `${id} 的圖示 ${item.icon} 不存在`);
    assert.ok(iconFrameCount(item.icon) >= 2, `${id} 要有 2 格以上動畫`);
    assert.ok(!used.has(item.icon), `${id} 的圖示和別的道具重複`);
    used.add(item.icon);
  }
});

test('圖示會自動補輪廓，動畫格大小不變', () => {
  const [first, second] = iconFrames('coin');
  assert.equal(iconFrames('coin').length, 4);
  assert.notDeepEqual(first, second);
  for (const rows of iconFrames('rocket')) {
    assert.equal(rows.length, 16);
    assert.ok(rows.some((r) => r.includes('K')), '要有墨色輪廓');
  }
  assert.equal(iconFrames('不存在'), null);
});

test('點陣字：數字、英文、符號、名次字尾都是 5×7', () => {
  for (const ch of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ:/.+-!%×stndrh ') {
    const rows = GLYPHS[ch];
    assert.ok(rows, `缺少 ${ch}`);
    assert.equal(rows.length, 7, `${ch} 要 7 行`);
    for (const row of rows) assert.match(row, /^[01]{5}$/, `${ch} 每行要 5 格`);
  }
  assert.equal(pxTextWidth('1ST', 2), (3 * 6 - 1) * 2);
});

test('純英數用點陣字，有中文就改用中文像素字', () => {
  assert.equal(isPlain('1st 150cc'), true);
  assert.equal(isPlain('第1名'), false);
});

test('Node 裡沒有畫布時，繪圖函式安靜略過', () => {
  const ctx = new Proxy({}, { get: () => () => {} });
  assert.doesNotThrow(() => label(ctx, '第 1 名', 0, 0, 20, '#fff'));
  assert.equal(pixelate({ width: 10, height: 10 }, 4, 4), null);
});

test('道具圖片：先載好才畫，縮小時逐次減半，載不到退回像素圖示，同一張圖不重複建立', async () => {
  const made = [];
  const loaded = new Map();
  class FakeImage {
    constructor() {
      made.push(this);
    }

    set src(v) {
      this._src = v;
      this.naturalWidth = v.includes('missing') ? 0 : 512;
      queueMicrotask(() => (v.includes('missing') ? this.onerror?.() : this.onload?.()));
      loaded.set(v, this);
    }

    get src() {
      return this._src;
    }
  }
  const canvases = [];
  globalThis.Image = FakeImage;
  globalThis.document = {
    createElement: () => {
      const c = { width: 0, height: 0, getContext: () => ({ drawImage() {}, fillRect() {}, set fillStyle(v) {}, set imageSmoothingEnabled(v) {}, set imageSmoothingQuality(v) {} }) };
      canvases.push(c);
      return c;
    },
  };
  try {
    const calls = [];
    const ctx = {
      save() {}, restore() {},
      drawImage: (...a) => calls.push(['image', ...a]),
      fillRect: (...a) => calls.push(['rect', ...a]),
      set imageSmoothingEnabled(v) { calls.push(['smooth', v]); },
      set imageSmoothingQuality(v) {},
      set fillStyle(v) {},
    };
    drawArt(ctx, 'turtle', 0, 0, 48, 'turtle'); // 還沒載好：退回像素圖示
    assert.ok(calls.some((c) => c[0] === 'image' || c[0] === 'rect'), '載入前先畫像素圖示');
    assert.equal(artReady('turtle'), false);
    await Promise.resolve();
    assert.equal(artReady('turtle'), true);
    assert.match(loaded.keys().next().value, /\/games\/kart\/item-art\/turtle\.png$/);
    calls.length = 0;
    drawArt(ctx, 'turtle', 10, 20, 48, 'turtle');
    const draw = calls.find((c) => c[0] === 'image');
    assert.deepEqual(draw.slice(2), [10, 20, 48, 48]);
    assert.ok(calls.some((c) => c[0] === 'smooth' && c[1] === true), '縮小要平滑，不可以套 pixelated');
    assert.ok(canvases.length >= 3, '512 縮到 48 要逐次減半：256、128、64');
    const before = canvases.length;
    for (let i = 0; i < 5; i++) drawArt(ctx, 'turtle', 0, 0, 48, 'turtle');
    assert.equal(canvases.length, before, '每幀不重建');
    assert.equal(made.filter((m) => m._src.includes('turtle')).length, 1, '同一張圖只載一次');
    // 載不到：一直退回像素圖示
    drawArt(ctx, 'missing', 0, 0, 32, 'coin');
    await Promise.resolve();
    assert.equal(artReady('missing'), false);
    calls.length = 0;
    drawArt(ctx, 'missing', 0, 0, 32, 'coin');
    assert.ok(!calls.some((c) => c[0] === 'image' && c[1] === made.find((m) => m._src.includes('missing'))));
  } finally {
    delete globalThis.Image;
    delete globalThis.document;
  }
});
