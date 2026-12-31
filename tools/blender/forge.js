// npm run forge：匯出車身尺寸 → Blender 背景建模 → 打包成 public/games/kart/models/cars.bin 與 cars-low.bin
// 需要 Blender 5.2 以上；找不到時用環境變數 BLENDER 指定 blender 執行檔
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readMeshes, writeForged } from './write.js';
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

// 場景清單是 scenery-models.js 的 SCENES（海盜港是 pirate：tools/blender/pirate.py → pirate.bin、pirate-low.bin；
// 蘑菇精靈村是 fairy：tools/blender/fairy.py → fairy.bin、fairy-low.bin；礦車遊樂園是 mine：tools/blender/mine.py → mine.bin、mine-low.bin；
// 元宵燈會是 festival：tools/blender/festival.py → festival.bin、festival-low.bin）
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
const toTyped = (m) => {
  const channel = (k) => Uint8Array.from({ length: m.pos.length / 3 }, (_, i) => m.col[i * 3 + k]);
  return { pos: Float32Array.from(m.pos), nor: Float32Array.from(m.nor), mat: channel(0), ao: channel(1), wear: channel(2), index: Uint32Array.from(m.index) };
};
/** 讀回已經 gzip 過的模型檔（不存在就是空的） */
const readPacked = (file) => {
  if (!fs.existsSync(file)) return {};
  const raw = path.join(work, `${path.basename(file)}.raw`);
  fs.writeFileSync(raw, gunzipSync(fs.readFileSync(file)));
  return readMeshes(raw);
};
/** 有 KART_ONLY（只試建幾個模型）時，保留檔案裡其他模型，只換掉這次建的 */
const keepOthers = (file, built) => {
  if (!process.env.KART_ONLY) return {};
  const models = new Set(Object.keys(built).map((k) => k.split('|')[0]));
  return Object.fromEntries(Object.entries(readPacked(file)).filter(([k]) => !models.has(k.split('|')[0])));
};
const writePacked = (file, meshes) => {
  writeForged(file, meshes);
  const packed = gzipSync(fs.readFileSync(file), { level: 9 });
  fs.writeFileSync(file, packed);
  console.log(`${path.basename(file)}：${(packed.length / 1024).toFixed(0)} KB`);
};
for (const scene of scenes) {
  const built = {};
  for (const [name, m] of Object.entries(JSON.parse(fs.readFileSync(path.join(work, `${scene}.scene.json`), 'utf8')))) built[name] = toTyped(m);
  const file = path.join(OUT, `${scene}.bin`);
  writePacked(file, { ...keepOthers(file, built), ...built });
  // 房子與場景物件的 -low 版（house_kit.py、nightmarket.py、pirate.py、fairy.py、mine.py、festival.py 寫的 <場景>.low.json）：每張地圖自己一個 models/<場景>-low.bin，
  // 五張地圖可以同時做、不會搶同一個檔；遊戲端在 scenery-models.js 的 HOMES_LOW 登記
  const lowJson = path.join(work, `${scene}.low.json`);
  if (fs.existsSync(lowJson)) {
    const fresh = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(lowJson, 'utf8'))).map(([k, m]) => [k, toTyped(m)]));
    const lowFile = path.join(OUT, `${scene}-low.bin`);
    writePacked(lowFile, { ...keepOthers(lowFile, fresh), ...fresh });
  }
}
console.log(`中間檔與 .blend 在 ${work}`);
