// 招牌字筆畫檢查圖：node tools/blender/preview-glyphs.js <輸出.png> [字…]
// 例：node tools/blender/preview-glyphs.js out.png 牙科診所眼鏡   （不給字就畫 strokes.py 裡所有單字）
// 每格 150px（環境變數 GLYPH_CELL 可改，例如 300），最下面再印一排縮到 24px 的遠看版，20×20 格線，筆畫用圓頭粗線，每一筆標上筆順數字；右邊放同樣大小的系統字型對照字，方便逐字比對。
// 沒有筆畫資料的字畫紅框並寫「缺」。Windows 的 python 指令名稱不同，用環境變數 PYTHON 指定。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const [out, ...words] = process.argv.slice(2);
if (!out) {
  console.error('用法：node tools/blender/preview-glyphs.js <輸出.png> [字…]');
  process.exit(1);
}

const CELL = Number(process.env.GLYPH_CELL ?? 150); // 放大檢查時設 GLYPH_CELL=300
const FAR = 24; // 遠看：每個字縮到 24px 高
const COLS = 5;
const GAP = 12;
const PAD = 20;
const STROKE = CELL * 0.07;
const FONT = '"Microsoft JhengHei", "Noto Sans TC", "PingFang TC", "WenQuanYi Zen Hei", sans-serif';

// 用 Python 匯入 strokes.py（只用標準函式庫，不需要 bpy）。-I 避免讀到目前目錄的同名模組。
const PY = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
const PY_CODE = `
import sys, json
sys.path.insert(0, sys.argv[1])
import strokes
chars = json.loads(sys.argv[2])
if not chars:
    chars = sorted({k for k in list(strokes.S) + list(strokes.C) if len(k) == 1})
out = []
for ch in chars:
    try:
        data = [[list(p) for p in s] for s in strokes.strokes(ch)]
    except KeyError:
        data = None
    out.append({"ch": ch, "strokes": data})
print(json.dumps(out))
`;
const chars = Array.from(words.join('')).filter((c) => c.trim());
const raw = execFileSync(PY, ['-I', '-c', PY_CODE, here, JSON.stringify(chars)], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
});
const glyphs = JSON.parse(raw).map((g) => ({ ...g, missing: !g.strokes || g.strokes.length === 0 }));

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function cell({ ch, strokes, missing }) {
  const grid = [];
  for (let i = 0; i <= 20; i++) {
    const p = (i * CELL) / 20;
    grid.push(`<line x1="${p}" y1="0" x2="${p}" y2="${CELL}"/><line x1="0" y1="${p}" x2="${CELL}" y2="${p}"/>`);
  }
  const body = missing
    ? ''
    : strokes
        .map((pts) => `<polyline points="${pts.map(([x, y]) => `${(x * CELL).toFixed(1)},${(y * CELL).toFixed(1)}`).join(' ')}"/>`)
        .join('');
  // 缺字的紅框和「缺」字放在筆畫群組外面，不能吃到筆畫的粗線設定
  const warn = missing
    ? `<rect x="1.5" y="1.5" width="${CELL - 3}" height="${CELL - 3}" fill="#fff5f5" stroke="#e03131" stroke-width="3"/>` +
      `<text x="${CELL / 2}" y="${CELL / 2}" text-anchor="middle" dominant-baseline="central" font-size="64" font-family='${FONT}' fill="#e03131" stroke="none">缺</text>`
    : '';
  const badges = missing
    ? ''
    : strokes
        .map((pts, i) => {
          const [x, y] = pts[0];
          return `<circle cx="${(x * CELL).toFixed(1)}" cy="${(y * CELL).toFixed(1)}" r="7" fill="#ffd43b" stroke="#1f3a5f" stroke-width="1"/>` +
            `<text x="${(x * CELL).toFixed(1)}" y="${(y * CELL + 0.5).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="10" font-family="sans-serif" fill="#1f1f1f">${i + 1}</text>`;
        })
        .join('');
  return `<svg width="${CELL}" height="${CELL}" viewBox="0 0 ${CELL} ${CELL}" overflow="visible">` +
    `<g stroke="#dcdcdc" stroke-width="1">${grid.join('')}</g>` +
    `<g fill="none" stroke="#1f3a5f" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">${body}</g>` +
    `${warn}${badges}` +
    `</svg>` +
    `<svg width="${CELL}" height="${CELL}" viewBox="0 0 ${CELL} ${CELL}">` +
    `<rect width="${CELL}" height="${CELL}" fill="#f4f6f8"/>` +
    `<text x="${CELL / 2}" y="${CELL * 0.53}" text-anchor="middle" dominant-baseline="central" font-size="${CELL * 0.9}" font-family='${FONT}' fill="#8a96a3">${esc(ch)}</text>` +
    `</svg>`;
}

const cols = Math.min(COLS, Math.max(1, glyphs.length));
const width = cols * CELL * 2 + (cols - 1) * GAP + PAD * 2;
const cellsHtml = glyphs.map((g) => `<div class="cell">${cell(g)}</div>`).join('');
// 遠看的一排：同一組筆畫縮到 24px（線寬跟著縮），確認遠處也認得出來
const farHtml = glyphs
  .map(({ strokes, missing }) => `<svg viewBox="0 0 ${CELL} ${CELL}"><g fill="none" stroke="#1f3a5f" stroke-width="${STROKE * 1.3}" stroke-linecap="round" stroke-linejoin="round">${missing ? '' : strokes.map((pts) => `<polyline points="${pts.map(([x, y]) => `${(x * CELL).toFixed(1)},${(y * CELL).toFixed(1)}`).join(' ')}"/>`).join('')}</g></svg>`)
  .join('');
const html = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; background: #fff; }
.grid { display: grid; grid-template-columns: repeat(${cols}, ${CELL * 2}px); gap: ${GAP}px; padding: ${PAD}px; width: max-content; }
.cell { width: ${CELL * 2}px; height: ${CELL}px; display: flex; }
.far { padding: 0 ${PAD}px ${PAD}px; display: flex; flex-wrap: wrap; gap: 4px; width: ${width - PAD * 2}px; }
.far svg { width: ${FAR}px; height: ${FAR}px; }
</style><div class="grid">${cellsHtml}</div><div class="far">${farHtml}</div>`;

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined) });
try {
  const page = await browser.newPage({ viewport: { width, height: 400 } });
  page.on('pageerror', (e) => console.error(e.message));
  await page.setContent(html);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await page.screenshot({ path: out, fullPage: true });
} finally {
  await browser.close();
}

const missing = glyphs.filter((g) => g.missing).map((g) => g.ch);
console.log(`已輸出 ${glyphs.length} 字：${path.resolve(out)}`);
console.log(missing.length ? `缺字（沒有筆畫資料）：${missing.join('、')}` : '沒有缺字');
