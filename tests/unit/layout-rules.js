// 賽道上加速板、道具箱、能量晶片的擺放規則（單元測試用，排賽道資料時也拿這支檢查）
// 位置都用「沿賽道第幾個取樣點」比較；跳台的禁區用引擎實際模擬飛行算出來，不寫死距離
import { PAD, RAMP } from '../../public/games/kart/tracks.js';
import { BOX_ROW, CONFIG, jumpFlight, makeBoxes } from '../../public/games/kart/engine.js';
import { CHARACTERS, CLASSES, PARTS, tuneOf } from '../../public/games/kart/loadout.js';

/** 落地後要多久才反應得過來（這段距離內也不可以有東西） */
export const REACTION = 0.3;
/** 板子、道具離隧道口、橋頭接縫、大門、起跑線至少再空這麼多（世界單位） */
export const MARK_GAP = 10;
/** 道具箱和能量晶片中心至少隔多遠（沿用原本的測試） */
export const BOX_COIN_GAP = 26;

/** 極速最慢與最快的配備（全部組合裡找） */
export function extremeLoadouts() {
  const all = [];
  for (const c of CHARACTERS) for (const b of PARTS.body) for (const e of PARTS.engine) for (const t of PARTS.tyre) all.push({ char: c.id, body: b.id, engine: e.id, tyre: t.id });
  const speed = (l) => tuneOf(l, CONFIG).maxSpeed;
  all.sort((a, b) => speed(a) - speed(b));
  return [all[0], all[all.length - 1]];
}

/**
 * 每個跳台的禁區：斜面起點到「最遠落點＋反應距離」（取樣點編號，to 可能超過 n，比較時要繞圈）。
 * 最遠落點取每個 cc 等級、最慢與最快配備、加速中與一般速度、晶片全滿的最大值
 */
export function jumpZones(track) {
  const loadouts = extremeLoadouts();
  return track.jumps.map((jump, i) => {
    let far = 0;
    for (const cc of Object.keys(CLASSES).map(Number)) {
      for (const loadout of loadouts) {
        for (const boost of [false, true]) {
          const f = jumpFlight(track, i, { cc, loadout, boost, coins: CONFIG.coinMax });
          if (f) far = Math.max(far, f.distance + f.speed * REACTION);
        }
      }
    }
    return { from: jump.seg - RAMP.length / track.spacing, to: jump.seg + far / track.spacing, far };
  });
}

/** 能量晶片：每一排從哪個取樣點開始、往前每 4 點一片，一排 4 片（和 engine.js 的 makeCoins 一樣） */
export const coinSegs = (track) => track.coins.flatMap((row) => [0, 1, 2, 3].map((c) => (row.seg + c * 4) % track.n));

/**
 * 找出擺放不合規則的地方（空陣列就是全部合格）：每筆是 { text 說明, refs 牽涉到哪些東西，例如 ['pad:3', 'box:12'] }。
 * 能量晶片的 ref 是第幾排（coin:排），道具箱的 ref 是第幾排（box:排）。zones 可以先算好傳進來（模擬比較花時間）
 */
export function layoutProblems(track, zones = jumpZones(track)) {
  const { n, spacing } = track;
  const wrap = (d) => ((((d + n / 2) % n) + n) % n) - n / 2;
  const out = [];
  // 沿賽道 [seg - half, seg + half]（half 是世界單位）有沒有碰到禁區
  const zoneOf = (seg, half) => zones.findIndex((z) => {
    const a = wrap(seg - z.from);
    return a + half / spacing >= 0 && a - half / spacing <= z.to - z.from;
  });
  const marks = [
    ...track.gates.map((g) => ['大門', g]),
    ...track.tunnels.flatMap((t) => [['隧道口', t.from], ['隧道口', t.to]]),
    ...track.bridges.flatMap((b) => [['橋頭接縫', b.from], ['橋頭接縫', b.to]]),
    ['起跑線', 0],
  ];
  const markOf = (seg, half) => marks.find(([, m]) => Math.abs(wrap(seg - m)) * spacing < half + MARK_GAP);
  const add = (text, ...refs) => out.push({ text, refs });
  const check = (what, ref, seg, half) => {
    const z = zoneOf(seg, half);
    if (z >= 0) add(`${what} 在第 ${z} 個跳台的禁區`, ref);
    const m = markOf(seg, half);
    if (m) add(`${what} 疊到${m[0]}`, ref);
  };
  const plates = track.pads.map((pad) => {
    const q = track.pts[pad.seg];
    return { x: q.x + q.nx * pad.lane, y: q.y + q.ny * pad.lane, z: q.z, c: Math.cos(q.angle), s: Math.sin(q.angle) };
  });
  // 圓（道具）到板子長方形的距離
  const toPlate = (p, o) => {
    const dx = o.x - p.x;
    const dy = o.y - p.y;
    const a = Math.abs(dx * p.c + dy * p.s) - PAD.length / 2;
    const b = Math.abs(dy * p.c - dx * p.s) - PAD.width / 2;
    return Math.hypot(Math.max(0, a), Math.max(0, b));
  };
  const sameLayer = (a, b) => Math.abs((a.z ?? 0) - (b.z ?? 0)) < CONFIG.layerGap;

  track.pads.forEach((pad, i) => check(`加速板 ${i}`, `pad:${i}`, pad.seg, PAD.length / 2));
  track.pads.forEach((a, i) => track.pads.forEach((b, j) => {
    if (j > i && Math.abs(wrap(a.seg - b.seg)) * spacing < PAD.length + MARK_GAP) add(`加速板 ${i}、${j} 疊在一起`, `pad:${i}`, `pad:${j}`);
  }));
  track.boxes.forEach((f, i) => check(`道具箱第 ${i} 排`, `box:${i}`, Math.floor(f * n) % n, CONFIG.boxRadius));
  coinSegs(track).forEach((seg, i) => check(`能量晶片 ${i}`, `coin:${i >> 2}`, seg, CONFIG.coinRadius));

  const boxes = makeBoxes(track);
  const coins = track.coins.flatMap((row) => [0, 1, 2, 3].map((c) => {
    const p = track.pts[(row.seg + c * 4) % n];
    return { x: p.x + p.nx * row.lane, y: p.y + p.ny * row.lane, z: p.z };
  }));
  plates.forEach((p, i) => {
    boxes.forEach((b, j) => sameLayer(p, b) && toPlate(p, b) < CONFIG.boxRadius && add(`加速板 ${i} 疊到道具箱 ${j}`, `pad:${i}`, `box:${Math.floor(j / BOX_ROW)}`));
    coins.forEach((c, j) => sameLayer(p, c) && toPlate(p, c) < CONFIG.coinRadius && add(`加速板 ${i} 疊到能量晶片 ${j}`, `pad:${i}`, `coin:${j >> 2}`));
  });
  coins.forEach((c, i) => boxes.forEach((b, j) => sameLayer(b, c) && Math.hypot(b.x - c.x, b.y - c.y) <= BOX_COIN_GAP && add(`能量晶片 ${i} 疊到道具箱 ${j}`, `coin:${i >> 2}`, `box:${Math.floor(j / BOX_ROW)}`)));
  return out;
}
