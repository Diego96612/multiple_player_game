// 像素介面工具：圖示、點陣字、道具圖示都要齊全，格式不能錯
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, ICON_COLORS } from '../../public/pixel-icons.js';
import { GLYPHS, iconFrameCount, iconFrames, isPlain, label, pxTextWidth, pixelate } from '../../public/pixel.js';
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
