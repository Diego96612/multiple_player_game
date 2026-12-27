// npm run forge：匯出車身尺寸 → Blender 背景建模 → 打包成 public/games/kart/models/cars.bin 與 cars-low.bin
// 需要 Blender 5.2 以上；找不到時用環境變數 BLENDER 指定 blender 執行檔
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { writeForged } from './write.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { SCENES } from '../../public/games/kart/scenery-models.js';
import { FORGE_FILES } from '../../public/games/kart/forged.js';
import { AD_TEXT, GATE_TEXT, HALL_NAME, LONG, STATION_NAME, UPRIGHT, bannerText } from '../../public/games/kart/sign-text.js';
import { writeStrokeData } from './stroke-data.js';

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

// --scene=lantern,signs 只重建這幾個場景模型，不動車子；--cars 只重建車子、輪子和引擎，不動場景；
// 其他參數是車身名稱（試做用，模型檔裡就只有這幾台）
const sceneArg = process.argv.find((a) => a.startsWith('--scene='));
const carsOnly = process.argv.includes('--cars');
const scenes = sceneArg ? sceneArg.slice(8).split(',') : carsOnly ? [] : SCENES;
for (const s of scenes) if (!SCENES.includes(s)) throw new Error(`沒有「${s}」這個場景，可用的有：${SCENES.join('、')}`);
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kart-forge-'));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

const blender = findBlender();
// 場景模型：有文字的大門、龍門架、看板架（尺寸依各賽道算），和各賽道的建築
const sizes = {};
for (const t of TRACKS) {
  const deco = t.theme.deco;
  const lit = deco === 'neon' || deco === 'lantern';
  sizes[deco] = { foot: t.width / 2 + 36, span: t.width + 74, board: [74, lit ? 37 : 16, lit ? 44 : 26], banner: bannerText(t.name), gates: GATE_TEXT[deco], ads: AD_TEXT[deco] };
}
const sizeFile = path.join(work, 'sizes.json');
fs.writeFileSync(sizeFile, JSON.stringify(sizes));
// 霓虹高架的招牌字（citysigns.py 用）
const cityFile = path.join(work, 'city-text.json');
fs.writeFileSync(cityFile, JSON.stringify({ upright: UPRIGHT, long: LONG, hall: HALL_NAME, station: STATION_NAME }));
// 畫布用的筆畫資料（LED 看板、平面版招牌），不需要 Blender
writeStrokeData();
for (const name of scenes) {
  run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(HERE, `${name}.py`), '--', path.join(work, `${name}.scene.json`), name === 'citysigns' ? cityFile : sizeFile]);
}

if (!sceneArg) run(process.execPath, [path.join(HERE, 'dump.js'), work]);
for (const script of sceneArg ? [] : ['cars.py', 'parts.py']) {
  run(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(HERE, script), '--', work, work, ...(script === 'cars.py' ? only : [])]);
}

/** Blender 輸出的 JSON → 寫檔用的型別陣列 */
const typed = (m) => ({
  pos: Float32Array.from(m.pos), nor: Float32Array.from(m.nor), mat: Uint8Array.from(m.mat),
  ao: Uint8Array.from(m.ao), wear: Uint8Array.from(m.wear), index: Uint32Array.from(m.index),
});

fs.mkdirSync(OUT, { recursive: true });
for (const tier of sceneArg ? [] : ['high', 'low']) {
  const meshes = {};
  for (const f of fs.readdirSync(work).filter((n) => n.endsWith(`-${tier}.mesh.json`))) {
    for (const [name, m] of Object.entries(JSON.parse(fs.readFileSync(path.join(work, f), 'utf8')))) meshes[name] = typed(m);
  }
  const size = writeForged(path.join(OUT, FORGE_FILES[tier]), meshes);
  console.log(`${FORGE_FILES[tier]}：${(size / 1024).toFixed(0)} KB`);
}
// 顏色直接存進「材質／遮蔽／磨損」那三格
for (const scene of scenes) {
  const meshes = {};
  for (const [name, m] of Object.entries(JSON.parse(fs.readFileSync(path.join(work, `${scene}.scene.json`), 'utf8')))) {
    const channel = (k) => Uint8Array.from({ length: m.pos.length / 3 }, (_, i) => m.col[i * 3 + k]);
    meshes[name] = { pos: Float32Array.from(m.pos), nor: Float32Array.from(m.nor), mat: channel(0), ao: channel(1), wear: channel(2), index: Uint32Array.from(m.index) };
  }
  const file = path.join(OUT, `${scene}.bin`);
  writeForged(file, meshes);
  const packed = gzipSync(fs.readFileSync(file), { level: 9 });
  fs.writeFileSync(file, packed);
  console.log(`${scene}.bin：${(packed.length / 1024).toFixed(0)} KB`);
}
console.log(`中間檔與 .blend 在 ${work}`);
