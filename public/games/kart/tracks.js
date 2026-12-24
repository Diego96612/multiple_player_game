// 原創賽道：用控制點描述中心線 [x, y, 高度]，再用 Catmull-Rom 平滑並以固定間距重新取樣
// 路段設定（bridges、tunnels、pads、jumps、gates）的位置用控制點編號表示，3.5 就是第 3 和第 4 點的中間
export const WORLD = { w: 3200, h: 1800 };
export const SAMPLE_SPACING = 10;
export const RAMP = { length: 46, height: 8 }; // 跳台的斜面

export const TRACK_DEFS = [
  {
    id: 'bay',
    name: '海灣環道',
    desc: '懸崖螺旋、紅色吊橋和海底隧道',
    width: 204,
    theme: { edge: '#f4f4f4', curb: '#e84a4a', deco: 'water' },
    points: [
      [480, 1600, 0], [900, 1605, 0], [1250, 1590, 0], [1579, 1494, 0], [1919, 1564, 0], [2300, 1600, 0],
      [2660, 1500, 0], [2948, 1576, 0], [3039, 1359, 6], [2840, 1190, 14], [2602, 1074, 24], [2651, 830, 38],
      [2614, 520, 60], [2761, 254, 90], [2990, 400, 118], [2850, 620, 140], [2558, 620, 150], [2287, 520, 138],
      [2130, 300, 112], [1860, 340, 80], [1480, 330, 48], [1190, 190, 30], [960, 353, 20], [720, 179, 12],
      [340, 220, 6], [210, 500, 2], [470, 700, 0], [900, 800, -34], [1340, 930, -112], [1780, 960, -112],
      [2159, 1060, -44], [2181, 1284, 0], [1861, 1314, 4], [1520, 1228, 10], [1180, 1350, 10], [850, 1290, 8],
      [640, 1060, 6], [330, 1010, 4], [172, 1230, 0], [213, 1500, 0],
    ],
    bridges: [[14.6, 16.6], [19.15, 20.5]],
    tunnels: [{ from: 26.75, to: 30.55, kind: 'glass' }],
    pads: [[1.2, 0.4], [3.6, -0.45], [8.6, 0], [17.5, 0.4], [23.4, -0.35], [28.5, -0.4], [28.9, 0.4], [33.5, 0], [37.4, 0.3]],
    jumps: [4.5, 35.3],
    gates: [2.2, 25.2, 36.3],
    boxes: [1.5, 5.6, 9.5, 13.3, 18.3, 23.6, 27.6, 33, 37.8],
  },
  {
    id: 'forest',
    name: '森林S彎',
    desc: '山路髮夾彎、水晶洞穴和池邊螺旋',
    width: 176,
    theme: { edge: '#e9dfc9', curb: '#f2b134', deco: 'trees' },
    points: [
      [440, 1605, 0], [900, 1600, 0], [1330, 1590, 4], [1800, 1600, 12], [2130, 1500, 20], [2060, 1260, 30],
      [1650, 1270, 42], [1415, 1099, 52], [1621, 920, 62], [1990, 970, 72], [2221, 926, 78], [2264, 737, 84],
      [2070, 640, 90], [2060, 471, 94], [2280, 396, 94], [2500, 500, 92], [2571, 740, 84], [2409, 984, 72],
      [2430, 1300, 56], [2700, 1590, 42], [3030, 1450, 40], [2950, 1080, 60], [3010, 640, 100], [2880, 300, 140],
      [2560, 208, 156], [2130, 205, 154], [1560, 230, 140], [1150, 174, 126], [756, 168, 112], [678, 398, 100],
      [744, 702, 78], [930, 770, 56], [1100, 600, 34], [934, 435, 16], [598, 446, 6], [310, 520, 4],
      [170, 790, 4], [330, 1060, 4], [636, 1095, 2], [619, 1314, 0], [340, 1279, 0], [147, 1390, 0],
      [197, 1540, 0],
    ],
    bridges: [[25.1, 26.2], [28.5, 29.7]],
    tunnels: [{ from: 20.7, to: 22, kind: 'cave' }],
    pads: [[0.9, 0.4], [5.6, -0.4], [16.3, 0.3], [19.3, -0.3], [24.2, 0], [35.6, 0.4], [39.8, 0]],
    jumps: [17.6, 27.1, 36.5],
    gates: [2.4, 24.4, 35.1],
    boxes: [1.5, 4.6, 8.5, 15.3, 18.5, 23.3, 27.8, 32.3, 37.4],
  },
  {
    id: 'neon',
    name: '霓虹高架',
    desc: '兩度跨越自己的雙層高架道路',
    width: 192,
    theme: { edge: '#30f2ff', curb: '#ff3df5', deco: 'neon' },
    points: [
      [450, 1590, 0], [1000, 1600, 0], [1450, 1520, 0], [1700, 1240, 0], [1900, 900, 0], [2160, 640, 0],
      [2480, 680, 4], [2680, 940, 14], [2959, 860, 30], [3037, 540, 50], [2820, 240, 70], [2420, 220, 84],
      [2120, 360, 90], [1800, 200, 94], [1470, 330, 96], [1540, 620, 96], [1850, 800, 96], [2250, 980, 96],
      [2420, 1250, 96], [2790, 1200, 96], [3019, 1419, 96], [2690, 1612, 96], [2160, 1540, 96], [1800, 1440, 96],
      [1380, 1280, 92], [1130, 1020, 80], [1230, 700, 60], [1060, 420, 44], [700, 200, 28], [330, 250, 16],
      [220, 560, 8], [480, 760, 2], [800, 800, 0], [800, 1080, 0], [450, 1100, 0], [182, 1280, 0],
      [192, 1500, 0],
    ],
    bridges: [[11, 25]],
    tunnels: [{ from: 3.2, to: 3.9, kind: 'light' }],
    pads: [[0.7, 0], [4.9, 0.4], [9, -0.4], [13, 0.4], [16.7, -0.4], [21.8, 0], [24, 0.4], [27.4, 0], [34, -0.3]],
    jumps: [22.5, 28.4],
    gates: [1.5, 10.3, 22.9, 30.4],
    boxes: [1.1, 2.6, 5.6, 8.4, 12, 15.2, 18.7, 21.2, 25.8, 29.5, 33.5],
  },
  {
    id: 'lantern',
    name: '天燈山城',
    desc: '繞塔盤旋上山，滿天天燈',
    width: 186,
    theme: { edge: '#efe2c4', curb: '#d8342a', deco: 'lantern' },
    points: [
      [430, 1580, 0], [850, 1590, 0], [1200, 1430, 10], [1560, 1560, 24], [1960, 1590, 36], [2260, 1470, 46],
      [2426, 1248, 54], [2759, 1225, 62], [3030, 1400, 76], [2860, 1610, 96], [2649, 1497, 120], [2674, 1105, 142],
      [2823, 855, 144], [3040, 640, 146], [2900, 310, 152], [2560, 210, 152], [2300, 360, 146], [2330, 640, 136],
      [2040, 760, 130], [1700, 770, 124], [1450, 600, 118], [1540, 310, 112], [1300, 170, 100], [960, 230, 84],
      [850, 480, 68], [1080, 680, 52], [1180, 960, 34], [940, 1130, 20], [720, 960, 12], [660, 690, 10],
      [400, 560, 8], [170, 760, 4], [250, 1010, 2], [168, 1280, 0], [178, 1490, 0],
    ],
    bridges: [[10.3, 11.3], [18.1, 19.2]],
    tunnels: [{ from: 14.6, to: 15.6, kind: 'brick' }],
    pads: [[0.8, -0.4], [3.6, 0.4], [6.6, 0], [12, -0.3], [18.7, 0], [22.4, 0.4], [28.5, -0.3], [32.4, 0]],
    jumps: [3.2, 12.4, 25.4],
    gates: [1.5, 4.4, 22.3, 31.6],
    boxes: [1.2, 4, 7, 9, 12.9, 16.5, 20.3, 23.6, 27, 30.5, 33.3],
  },
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [0, 1, 2].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3));
}

const DENSE = 40;

/** 依弧長重新取樣成等距的封閉折線 */
function resample(line) {
  const cum = [0];
  for (let i = 1; i <= line.length; i++) {
    const a = line[i - 1];
    const b = line[i % line.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const count = Math.round(total / SAMPLE_SPACING);
  const step = total / count;
  const pts = [];
  let j = 0;
  for (let s = 0; s < count; s++) {
    const d = s * step;
    while (cum[j + 1] < d) j++;
    const f = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const b = line[(j + 1) % line.length];
    pts.push(line[j].map((v, c) => v + (b[c] - v) * f));
  }
  return { pts, cum, count, step, total };
}

/** 每一點跟左右鄰居取平均，重複幾次；太急的彎會變圓，坡度也會變順 */
function relax(line, times) {
  let cur = line;
  for (let t = 0; t < times; t++) {
    cur = cur.map((p, i) => {
      const a = cur[(i - 1 + cur.length) % cur.length];
      const b = cur[(i + 1) % cur.length];
      return p.map((v, c) => v * 0.5 + (a[c] + b[c]) * 0.25);
    });
  }
  return cur;
}

/** 把控制點轉成等距取樣的封閉中心線，每個取樣點有 x、y、z（高度）、方向與法線 */
export function buildTrack(def) {
  const cp = def.points.map(([x, y, z = 0]) => [x, y, z]);
  const n = cp.length;
  const dense = [];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < DENSE; k++) {
      dense.push(catmullRom(cp[(i - 1 + n) % n], cp[i], cp[(i + 1) % n], cp[(i + 2) % n], k / DENSE));
    }
  }
  // 等距取樣 → 把急彎磨圓 → 再等距取樣一次
  const rough = resample(dense);
  const soft = resample(relax(rough.pts, 70));
  const { count, step, total } = soft;
  const pts = soft.pts.map(([x, y, z]) => ({ x, y, z }));
  for (let i = 0; i < count; i++) {
    const a = pts[(i - 1 + count) % count];
    const b = pts[(i + 1) % count];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    pts[i].angle = ang;
    pts[i].nx = -Math.sin(ang);
    pts[i].ny = Math.cos(ang);
  }
  const at = (c) => {
    const first = Math.floor(rough.cum[Math.min(dense.length - 1, Math.round(c * DENSE))] / rough.step) % rough.count;
    return Math.floor(soft.cum[first] / step) % count;
  };
  const span = (from, to) => ({ from: at(from), to: at(to) });
  const bridges = (def.bridges ?? []).map(([f, t]) => span(f, t));
  const tunnels = (def.tunnels ?? []).map((t) => ({ ...span(t.from, t.to), kind: t.kind }));
  // 每個取樣點屬於哪種路段：橋、隧道，以及兩側有沒有擋牆
  pts.forEach((p, i) => {
    const inside = (r) => i >= r.from && i <= r.to;
    p.bridge = bridges.some(inside);
    p.tunnel = tunnels.find(inside)?.kind ?? null;
    p.wall = p.bridge || !!p.tunnel;
  });
  return {
    ...def,
    pts,
    n: count,
    length: total,
    spacing: step,
    bridges,
    tunnels,
    pads: (def.pads ?? []).map(([c, lane]) => ({ seg: at(c), lane: lane * (def.width / 2) })),
    jumps: (def.jumps ?? []).map((c) => ({ seg: at(c) })),
    gates: (def.gates ?? []).map(at),
    boxes: (def.boxes ?? []).map((c) => at(c) / count),
  };
}

/**
 * 在 hint 附近 ±window 個取樣點內找最近的中心線線段
 * @returns {{seg:number, t:number, dist:number, x:number, y:number}}
 */
export function nearestOnTrack(track, x, y, hint = 0, window = -1) {
  const { pts, n } = track;
  let best = { seg: 0, t: 0, dist: Infinity, x: 0, y: 0 };
  const full = window < 0 || window * 2 + 1 >= n;
  const from = full ? 0 : hint - window;
  const to = full ? n - 1 : hint + window;
  for (let k = from; k <= to; k++) {
    const i = ((k % n) + n) % n;
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const dist = Math.hypot(x - px, y - py);
    if (dist < best.dist) best = { seg: i, t, dist, x: px, y: py };
  }
  return best;
}

export const TRACKS = TRACK_DEFS.map(buildTrack);

export function getTrack(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}
