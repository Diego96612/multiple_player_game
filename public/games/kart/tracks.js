// 原創賽道：用控制點描述中心線 [x, y, 高度]，再用 Catmull-Rom 平滑並以固定間距重新取樣
// 路段設定（bridges、tunnels、pads、jumps、gates）的位置用控制點編號表示，3.5 就是第 3 和第 4 點的中間
export const WORLD = { w: 3200, h: 1800 };
export const SAMPLE_SPACING = 10;
export const RAMP = { length: 46, height: 8 }; // 跳台的斜面

export const TRACK_DEFS = [
  {
    id: 'bay',
    name: '海灣環道',
    desc: '沙灘、懸崖和海底隧道',
    width: 140,
    theme: { edge: '#f4f4f4', curb: '#e84a4a', deco: 'water' },
    points: [
      [560, 1580, 0], [1120, 1600, 0], [1700, 1560, 0], [2240, 1600, 0], [2720, 1560, 0], [3010, 1340, 6],
      [2950, 1040, 16], [2680, 850, 46], [2830, 560, 92], [2640, 270, 124], [2220, 230, 118], [1860, 400, 78],
      [1480, 330, 44], [1080, 210, 22], [700, 300, 8], [640, 610, 0], [930, 830, -36], [1340, 930, -112],
      [1780, 960, -112], [2160, 1060, -44], [2180, 1290, 0], [1800, 1340, 4], [1300, 1260, 10], [820, 1330, 8],
      [460, 1130, 5], [190, 1290, 0], [250, 1520, 0],
    ],
    bridges: [[11.15, 12.5]],
    tunnels: [{ from: 15.75, to: 19.55, kind: 'glass' }],
    pads: [[1.6, 0.4], [3.4, -0.45], [6.6, 0], [10.4, 0.4], [17.5, -0.4], [17.9, 0.4], [21.6, 0]],
    jumps: [13.4, 22.5],
    gates: [2.6, 23.5],
    boxes: [1.2, 5.2, 8.5, 13.0, 16.9, 20.8, 24.3],
  },
  {
    id: 'forest',
    name: '森林S彎',
    desc: '峽谷吊橋、水晶洞穴，甩尾的好地方',
    width: 124,
    theme: { edge: '#e9dfc9', curb: '#f2b134', deco: 'trees' },
    points: [
      [460, 1540, 0], [1000, 1590, 0], [1500, 1500, 10], [1770, 1190, 30], [1500, 910, 52], [1640, 610, 80],
      [2010, 580, 100], [2190, 880, 92], [2500, 1080, 72], [2380, 1410, 44], [2700, 1620, 22], [3020, 1380, 30],
      [2930, 940, 62], [2990, 520, 108], [2660, 230, 144], [2130, 210, 150], [1560, 230, 130], [1160, 350, 92],
      [1110, 700, 60], [1230, 1040, 32], [960, 1270, 14], [640, 1090, 12], [590, 720, 30], [360, 450, 32],
      [150, 760, 16], [170, 1260, 0],
    ],
    bridges: [[15.1, 16.25]],
    tunnels: [{ from: 11.7, to: 13.0, kind: 'cave' }],
    pads: [[0.9, 0.4], [6.4, 0], [10.4, -0.4], [15.6, 0], [18.5, 0.4], [24.5, -0.4]],
    jumps: [16.7, 20.6],
    gates: [2.4, 22.6],
    boxes: [1.4, 5.5, 9.5, 12.4, 14.5, 18.2, 21.6, 24.2],
  },
  {
    id: 'neon',
    name: '霓虹高架',
    desc: '夜晚都市的雙層高架道路',
    width: 128,
    theme: { edge: '#30f2ff', curb: '#ff3df5', deco: 'neon' },
    points: [
      [620, 1560, 0], [1160, 1560, 0], [1620, 1300, 0], [1960, 880, 0], [2300, 480, 0], [2720, 260, 8],
      [3020, 540, 34], [2800, 880, 66], [2990, 1230, 88], [2700, 1550, 96], [2230, 1470, 96], [1960, 1160, 96],
      [1540, 930, 94], [1200, 670, 88], [1420, 330, 70], [1040, 190, 46], [600, 330, 22], [760, 680, 4],
      [600, 1000, 0], [230, 1090, 0], [230, 1440, 0],
    ],
    bridges: [[6.6, 14.6]],
    tunnels: [{ from: 2.9, to: 4.2, kind: 'light' }],
    pads: [[0.8, 0], [4.6, 0.4], [8.5, -0.4], [11.4, 0.4], [12.2, -0.4], [16.2, 0]],
    jumps: [15.5, 17.7],
    gates: [1.5, 10.2, 18.6],
    boxes: [1.1, 3.5, 5.7, 8.2, 11.0, 13.5, 16.6, 19.4],
  },
  {
    id: 'lantern',
    name: '天燈山城',
    desc: '月光下的紅燈籠老街與滿天天燈',
    width: 124,
    theme: { edge: '#efe2c4', curb: '#d8342a', deco: 'lantern' },
    points: [
      [470, 1520, 0], [940, 1560, 0], [1360, 1410, 18], [1740, 1550, 36], [2240, 1580, 50], [2600, 1340, 72],
      [2310, 1060, 94], [2560, 800, 114], [2920, 900, 124], [3040, 560, 136], [2720, 250, 152], [2260, 280, 152],
      [2040, 620, 132], [1700, 810, 114], [1470, 560, 112], [1420, 240, 112], [960, 200, 88], [690, 450, 60],
      [980, 730, 40], [1200, 1020, 20], [820, 1190, 8], [430, 960, 4], [170, 1220, 0],
    ],
    bridges: [[12.2, 13.2]],
    tunnels: [{ from: 9.75, to: 10.75, kind: 'brick' }],
    pads: [[0.8, -0.4], [4.4, 0.4], [7.4, 0], [11.4, 0], [15.6, 0.4], [18.5, -0.4], [20.6, 0]],
    jumps: [16.6, 19.6],
    gates: [1.5, 3.5, 8.4, 20.4],
    boxes: [1.2, 3.9, 6.6, 8.8, 11.2, 14.6, 17.8, 20.8],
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
