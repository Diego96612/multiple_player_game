// 把招牌用到的字的筆畫（strokes.py）匯出成 public/games/kart/strokes-data.js，給畫布（LED 看板、平面版招牌）畫字用，不需要 Blender
// 用法：node tools/blender/stroke-data.js（npm run forge 也會順便跑）；Windows 的 python 指令名稱不同，用環境變數 PYTHON 指定
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { signChars } from '../../public/games/kart/sign-text.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const STROKE_FILE = path.resolve(HERE, '../../public/games/kart/strokes-data.js');

const PY_CODE = `
import sys, json
sys.path.insert(0, sys.argv[1])
import strokes
out = {}
for ch in json.loads(sys.argv[2]):
    out[ch] = "|".join(" ".join("%d,%d" % (round(x * 200), round(y * 200)) for x, y in s) for s in strokes.strokes(ch))
print(json.dumps(out, ensure_ascii=False))
`;

/** 讀 strokes.py，回傳 { 字: 'x,y x,y|…' }（座標 0～200，y 向下） */
export function strokeTable(chars = signChars()) {
  const py = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const raw = execFileSync(py, ['-I', '-c', PY_CODE, HERE, JSON.stringify(chars)], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return JSON.parse(raw);
}

export function writeStrokeData() {
  const table = strokeTable();
  const body = Object.entries(table).map(([k, v]) => `  ${JSON.stringify(k)}: '${v}',`).join('\n');
  fs.writeFileSync(STROKE_FILE, `// 自動產生（tools/blender/stroke-data.js 讀 strokes.py），不要手改：招牌字的筆畫中心線，座標 0～200、y 向下，筆畫用 | 分開\nexport const STROKES = {\n${body}\n};\n`);
  console.log(`strokes-data.js：${Object.keys(table).length} 字`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) writeStrokeData();
