// 配備平衡檢查（離線跑，不在 npm test 裡）：關掉道具、單車電腦計時
// node tests/tools/balance.mjs          抽樣（約 1 分鐘內）
// node tests/tools/balance.mjs --all    列舉全部組合
// node tests/tools/balance.mjs --items  每個角色、車身、引擎、輪胎的平均圈速和基準（預設配備）的差距
import { TRACKS } from '../../public/games/kart/tracks.js';
import { CONFIG, createRace, step, makeRng } from '../../public/games/kart/engine.js';
import { CHARACTERS, PARTS, PER_POINT, statsOf, tuneOf, randomLoadout, DEFAULT_LOADOUT } from '../../public/games/kart/loadout.js';

const all = process.argv.includes('--all');
const items = process.argv.includes('--items');
const SEEDS = [1, 2];
// 電腦幾乎不靠重量、集氣拿時間，列舉時用前四項分組
const KEYS = ['speed', 'accel', 'handling', 'grip'];

function lapTime(cfg) {
  let sum = 0;
  for (const track of TRACKS) {
    for (const seed of SEEDS) {
      const race = createRace({ track, players: [{ id: 1, name: 'a', color: '#fff', bot: true }], laps: 2, seed, config: cfg });
      race.boxes = [];
      const k = race.karts[0];
      if (k.cfg) k.cfg = cfg; // 引擎有個人設定時也用同一份
      for (let n = 0; !race.ended && n < 60 * 300; n++) step(race);
      if (!k.finished) throw new Error(`沒跑完 ${track.id}`);
      sum += k.finishTime;
    }
  }
  return sum / (TRACKS.length * SEEDS.length * 2);
}

function everyLoadout() {
  const out = [];
  for (const char of CHARACTERS) for (const body of PARTS.body) for (const engine of PARTS.engine) for (const tyre of PARTS.tyre) {
    out.push({ char: char.id, body: body.id, engine: engine.id, tyre: tyre.id });
  }
  return out;
}

const combos = everyLoadout();
const groups = new Map();
for (const l of combos) {
  const s = statsOf(l);
  const key = KEYS.map((k) => s[k]).join(',');
  if (!groups.has(key)) groups.set(key, l);
}

if (items) {
  // 每種數值分組只跑一次，再依組合數加權平均，算出每個選項的平均圈速
  const timeOf = new Map();
  const timed = (l) => {
    const key = KEYS.map((k) => statsOf(l)[k]).join(',');
    if (!timeOf.has(key)) timeOf.set(key, lapTime(tuneOf(l, CONFIG)));
    return timeOf.get(key);
  };
  const base = timed(DEFAULT_LOADOUT);
  console.log(`基準（預設配備）${base.toFixed(2)}s`);
  const sections = [['char', CHARACTERS], ['body', PARTS.body], ['engine', PARTS.engine], ['tyre', PARTS.tyre]];
  let worst = 0;
  for (const [slot, list] of sections) {
    for (const o of list) {
      const mine = combos.filter((l) => l[slot] === o.id);
      const mean = mine.reduce((sum, l) => sum + timed(l), 0) / mine.length;
      const pct = (mean / base - 1) * 100;
      worst = Math.max(worst, Math.abs(pct));
      console.log(`${slot.padEnd(6)} ${o.id.padEnd(8)} ${mean.toFixed(2)}s ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`);
    }
  }
  console.log(`最大差距 ${worst.toFixed(2)}%（目標 ≤ 1.0%）`);
  process.exit(0);
}

// 抽樣：每項數值最高、最低的組合，加上固定亂數抽的一批
let picks = [...groups.values()];
if (!all) {
  const score = (l, w) => KEYS.reduce((sum, k, i) => sum + statsOf(l)[k] * w[i], 0);
  const chosen = new Set();
  // 極速權重最大的幾種方向，抓最快和最慢的候選
  for (const w of [[10, 1, 1, 1], [5, 1, 1, 1], [3, 1, 1, 1], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]) {
    const sorted = [...picks].sort((a, b) => score(a, w) - score(b, w));
    for (const l of [...sorted.slice(0, 3), ...sorted.slice(-3)]) chosen.add(l);
  }
  const rng = makeRng(7);
  for (let i = 0; i < 40; i++) chosen.add(randomLoadout(rng));
  picks = [...chosen];
}

console.log(`組合 ${combos.length} 種，數值分組 ${groups.size} 組，這次實跑 ${picks.length} 組`);
const flag = process.argv.find((a) => a.startsWith('--speed='));
const rates = flag ? flag.slice(8).split(',').map((v) => Number(v) / 100) : all ? [PER_POINT.speed] : [0.004, PER_POINT.speed, 0.01];
for (const speed of rates) {
  const res = picks.map((l) => ({ l, t: lapTime(tuneOf(l, CONFIG, { ...PER_POINT, speed })) })).sort((a, b) => a.t - b.t);
  const fast = res[0];
  const slow = res[res.length - 1];
  console.log(`極速每點 ${(speed * 100).toFixed(2)}%：最快 ${fast.t.toFixed(2)}s 最慢 ${slow.t.toFixed(2)}s 差 ${((slow.t / fast.t - 1) * 100).toFixed(2)}%`);
  if (speed === PER_POINT.speed) console.log('  最快', JSON.stringify(fast.l), '\n  最慢', JSON.stringify(slow.l));
}
