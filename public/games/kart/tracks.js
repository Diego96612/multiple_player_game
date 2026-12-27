// 原創賽道：用控制點描述中心線 [x, y, 高度]，再用 Catmull-Rom 平滑並以固定間距重新取樣
// 路段設定（bridges、tunnels、pads、jumps、gates）的位置用控制點編號表示，3.5 就是第 3 和第 4 點的中間
export const WORLD = { w: 3200, h: 1800 };
export const SAMPLE_SPACING = 10;
export const RAMP = { length: 46, height: 8 }; // 跳台的斜面

export const TRACK_DEFS = [
  {
    id: 'bay',
    name: '海灣環道',
    desc: '濱海長直線、紅色吊橋和海底隧道',
    width: 204,
    theme: { edge: '#f4f4f4', curb: '#e84a4a', deco: 'water' },
    points: [
      [520, 1590, 0], [757, 1590, 1], [994, 1590, 1], [1232, 1590, 2], [1469, 1590, 3], [1706, 1590, 3],
      [1943, 1590, 4], [2180, 1590, 5], [2417, 1590, 5], [2654, 1590, 6], [2866, 1502, 6], [2934, 1282, 25],
      [2907, 1047, 50], [2900, 810, 66], [2924, 574, 89], [2884, 348, 110], [2680, 244, 111], [2443, 256, 109],
      [2206, 266, 108], [1970, 254, 98], [1733, 233, 79], [1497, 212, 60], [1261, 193, 46], [1024, 201, 39],
      [787, 212, 28], [550, 224, 17], [325, 279, 9], [241, 490, 4], [321, 704, -1], [547, 766, -12],
      [781, 804, -23], [1014, 851, -55], [1246, 900, -101], [1481, 925, -112], [1718, 932, -112], [1955, 941, -91],
      [2192, 949, -44], [2423, 983, -5], [2492, 1193, 2], [2309, 1313, 5], [2072, 1298, 8], [1836, 1283, 11],
      [1599, 1268, 14], [1362, 1255, 16], [1125, 1254, 14], [888, 1253, 11], [651, 1252, 8], [414, 1251, 5],
      [221, 1356, 3], [288, 1565, 0],
    ],
    bridges: [[18.7, 21.8]],
    tunnels: [{ from: 30.5, to: 35.7, kind: 'glass' }],
    pads: [[2.4, 0.4], [7.5, -0.45], [12, 0], [17.4, 0.4], [23.9, -0.35], [32.9, -0.4], [33.3, 0.4], [40.7, 0], [44.9, 0.35]],
    jumps: [5.4, 45.8],
    gates: [1.8, 29.2, 41.6],
    boxes: [3.9, 13, 16.3, 22.9, 28.8, 36, 39.7, 46.8],
  },
  {
    id: 'forest',
    name: '森林S彎',
    desc: '爬山直路、水晶洞穴和一個大 S',
    width: 176,
    theme: { edge: '#e9dfc9', curb: '#f2b134', deco: 'trees' },
    points: [
      [522, 1600, 1], [758, 1600, 3], [995, 1600, 5], [1231, 1600, 8], [1468, 1600, 10], [1704, 1600, 13],
      [1941, 1600, 16], [2177, 1600, 18], [2414, 1600, 21], [2650, 1600, 23], [2868, 1525, 24], [2950, 1311, 41],
      [2934, 1075, 64], [2932, 839, 81], [2946, 603, 112], [2937, 369, 142], [2765, 220, 148], [2529, 207, 149],
      [2293, 201, 150], [2056, 210, 141], [1820, 219, 130], [1616, 320, 121], [1580, 546, 104], [1610, 781, 81],
      [1622, 1015, 61], [1465, 1180, 52], [1231, 1207, 41], [1011, 1147, 34], [936, 930, 41], [917, 694, 51],
      [898, 458, 60], [776, 267, 62], [544, 234, 49], [338, 328, 39], [299, 554, 29], [320, 790, 17],
      [317, 1026, 12], [294, 1261, 6], [323, 1490, 0],
    ],
    bridges: [[19, 20.5]],
    tunnels: [{ from: 11.8, to: 13.5, kind: 'cave' }],
    pads: [[2.5, 0.4], [7.1, -0.4], [17.1, 0.3], [22.2, -0.3], [28.6, 0], [34, 0.4], [36.7, -0.3]],
    jumps: [5, 23.3, 34.6],
    gates: [1.8, 16.3, 35],
    boxes: [3.7, 11.3, 17.5, 21.5, 25.7, 29.8, 35.9],
  },
  {
    id: 'neon',
    name: '霓虹高架',
    desc: '8 字形高架，從自己頭頂跨過去',
    width: 192,
    theme: { edge: '#30f2ff', curb: '#ff3df5', deco: 'neon' },
    points: [
      [479, 1590, 0], [716, 1590, 0], [953, 1590, 0], [1186, 1555, 0], [1389, 1436, 0], [1553, 1265, 1],
      [1715, 1092, 1], [1877, 919, 2], [2038, 746, 3], [2200, 573, 3], [2362, 400, 4], [2541, 248, 4],
      [2775, 232, 16], [2941, 382, 27], [2930, 618, 45], [2906, 853, 62], [2919, 1090, 73], [2942, 1325, 87],
      [2845, 1533, 96], [2621, 1590, 96], [2385, 1585, 96], [2165, 1501, 95], [1988, 1344, 91], [1815, 1182, 86],
      [1643, 1020, 80], [1470, 858, 74], [1297, 696, 68], [1124, 534, 63], [951, 372, 59], [755, 245, 55],
      [519, 230, 41], [306, 311, 30], [257, 535, 22], [278, 771, 12], [281, 1007, 7], [260, 1243, 3],
      [284, 1474, 0],
    ],
    bridges: [[15.7, 26.3]],
    tunnels: [{ from: 7.5, to: 9, kind: 'light' }],
    pads: [[1.6, 0], [4.7, 0.4], [12, -0.3], [15.6, 0.4], [19.5, -0.4], [24.8, 0], [33.3, 0.4]],
    jumps: [4.1, 21.9, 32.7],
    gates: [1.4, 13.9, 26.8, 34.4],
    boxes: [2.2, 6.8, 11.7, 16, 20.3, 26, 30.1, 34],
  },
  {
    id: 'lantern',
    name: '天燈山城',
    desc: '沿山坡長直線上山，滿天天燈',
    width: 186,
    theme: { edge: '#efe2c4', curb: '#d8342a', deco: 'lantern' },
    points: [
      [478, 1590, 2], [713, 1590, 4], [948, 1590, 8], [1183, 1590, 11], [1418, 1590, 15], [1653, 1590, 18],
      [1885, 1565, 20], [2094, 1460, 30], [2289, 1329, 45], [2484, 1199, 61], [2680, 1068, 77], [2873, 934, 89],
      [2960, 724, 103], [2960, 489, 128], [2875, 279, 146], [2653, 223, 144], [2418, 226, 142], [2184, 231, 141],
      [1966, 313, 135], [1787, 465, 120], [1609, 619, 101], [1429, 769, 85], [1204, 780, 76], [1047, 610, 67],
      [914, 416, 56], [742, 263, 48], [510, 240, 35], [299, 318, 24], [263, 542, 17], [287, 776, 9],
      [289, 1010, 5], [265, 1244, 3], [285, 1473, 0],
    ],
    bridges: [[8.2, 9.5], [18.7, 20.2]],
    tunnels: [{ from: 15, to: 16.5, kind: 'brick' }],
    pads: [[2.4, -0.4], [7.3, 0.4], [12.3, 0], [17, -0.3], [22.7, 0.3], [28.3, 0.4], [31, -0.3]],
    jumps: [4.6, 12.7, 23.4],
    gates: [1.8, 6.8, 23.3, 30],
    boxes: [3.5, 7.8, 13, 18.1, 21.2, 25.6, 28.9, 31.2],
  },
  {
    id: 'valley',
    name: '裂谷峭壁',
    desc: '沿著河谷穿過兩座岩洞，跨過石橋衝下峽谷',
    width: 190,
    theme: { edge: '#ece2cf', curb: '#c4472c', deco: 'valley' },
    points: [
      [479, 1590, 0], [711, 1590, 0], [943, 1590, 1], [1176, 1590, 1], [1408, 1590, 2], [1640, 1590, 2],
      [1872, 1590, 3], [2104, 1590, 3], [2336, 1590, 3], [2569, 1590, 4], [2798, 1568, 4], [2948, 1400, 14],
      [2960, 1169, 38], [2960, 937, 68], [2960, 705, 99], [2960, 472, 126], [2854, 275, 140], [2631, 230, 142],
      [2399, 230, 145], [2166, 230, 148], [1939, 263, 150], [1755, 401, 135], [1604, 578, 111], [1433, 730, 90],
      [1209, 712, 81], [1054, 542, 74], [912, 359, 67], [718, 241, 61], [486, 234, 52], [288, 335, 45],
      [255, 559, 33], [272, 791, 20], [271, 1022, 14], [254, 1254, 7], [286, 1479, 1],
    ],
    bridges: [[11.1, 12.2]],
    tunnels: [{ from: 12.7, to: 15, kind: 'cave' }, { from: 17.1, to: 18.1, kind: 'cave' }],
    pads: [[2.7, 0.4], [7.4, -0.4], [10.8, 0], [19.1, 0.3], [22.3, -0.3], [25, 0.3], [30.2, 0.4], [33, -0.3]],
    jumps: [4.8, 31],
    gates: [1.8, 19.3, 24.7, 32.3],
    boxes: [3.7, 8.3, 11.7, 13.9, 18.6, 21.6, 24.3, 27.5, 31.7],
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
