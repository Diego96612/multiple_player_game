// npm run forge：匯出車身尺寸 → Blender 背景建模 → 打包成 public/games/kart/models/cars.bin 與 cars-low.bin
// 需要 Blender 5.2 以上；找不到時用環境變數 BLENDER 指定 blender 執行檔
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeForged } from './write.js';
import { FORGE_FILES } from '../../public/games/kart/forged.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../public/games/kart/models');

/** 找 Blender：環境變數優先，其次 Windows 的預設安裝位置，最後靠 PATH */
function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const root = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Blender Foundation');
  if (process.platform === 'win32' && fs.existsSync(root)) {
    const dirs = fs.readdirSync(root).sort().reverse();
    for (const d of dirs) {
      const exe = path.join(root, d, 'blender.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  return 'blender';
}

const only = process.argv.slice(2); // 只建指定車身（試做用），模型檔裡就只有這幾台
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kart-forge-'));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

run(process.execPath, [path.join(HERE, 'dump.js'), work]);
const blender = findBlender();
// 海灣的建築：顏色直接存進「材質／遮蔽／磨損」那三格，手機版不用
const bayJson = path.join(work, 'bay.json');
run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(HERE, 'bay.py'), '--', bayJson]);

for (const script of ['cars.py', 'parts.py']) {
  run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(HERE, script), '--', work, work, ...(script === 'cars.py' ? only : [])]);
}

/** Blender 輸出的 JSON → 寫檔用的型別陣列 */
const typed = (m) => ({
  pos: Float32Array.from(m.pos), nor: Float32Array.from(m.nor), mat: Uint8Array.from(m.mat),
  ao: Uint8Array.from(m.ao), wear: Uint8Array.from(m.wear), index: Uint32Array.from(m.index),
});

fs.mkdirSync(OUT, { recursive: true });
for (const tier of ['high', 'low']) {
  const meshes = {};
  for (const f of fs.readdirSync(work).filter((n) => n.endsWith(`-${tier}.mesh.json`))) {
    for (const [name, m] of Object.entries(JSON.parse(fs.readFileSync(path.join(work, f), 'utf8')))) meshes[name] = typed(m);
  }
  const size = writeForged(path.join(OUT, FORGE_FILES[tier]), meshes);
  console.log(`${FORGE_FILES[tier]}：${(size / 1024).toFixed(0)} KB`);
}
const bay = {};
for (const [name, m] of Object.entries(JSON.parse(fs.readFileSync(bayJson, 'utf8')))) {
  const channel = (k) => Uint8Array.from({ length: m.pos.length / 3 }, (_, i) => m.col[i * 3 + k]);
  bay[name] = { pos: Float32Array.from(m.pos), nor: Float32Array.from(m.nor), mat: channel(0), ao: channel(1), wear: channel(2), index: Uint32Array.from(m.index) };
}
console.log(`bay.bin：${(writeForged(path.join(OUT, 'bay.bin'), bay) / 1024).toFixed(0)} KB`);
console.log(`中間檔與 .blend 在 ${work}`);
