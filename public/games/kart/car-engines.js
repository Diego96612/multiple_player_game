// 六種引擎：裝在座艙後方的敞開引擎室裡，從後上方鏡頭看得到；另外決定排氣尾管的管徑和顏色
// bay 是車身給的引擎室範圍 {x0, x1, w, y}（車尾 x0 到座艙 x1、半寬、底部高度），有 top 就用 top 當頂緣，沒有就取底部 +5
import { pipe, revolve, sweep } from './car-wheels.js';

const BLACK = 0x121317;
const DARK = 0x26282e;
const CARBON = 0x1f2228;
const SILVER = 0xb8bec6;
const CHROME = 0xd8dde3;
const STEEL = 0xc7ccd3;
const BRACE = 0x6f7783;
const RED = 0xc4261d;
const ORANGE = 0xff7a12;
const BLUE = 0x2f6fd8;

/** 排氣尾管：r 管徑、color 顏色、kind 材質（鈦燒藍、鍍鉻、黑） */
export const TIPS = {
  v6: { r: 1.25, color: 0xb9bec4, kind: 'chrome' },
  v8: { r: 1.35, color: 0xd8dde3, kind: 'chrome' },
  flat: { r: 1.1, color: 0x2a2b30, kind: 'metal' },
  hybrid: { r: 1.15, color: 0x6a7fb8, kind: 'chrome' },
  v10: { r: 1.45, color: 0x3a4a8a, kind: 'chrome' }, // 鈦燒藍
  turbo: { r: 1.6, color: 0x18191c, kind: 'metal' },
};

/** 引擎室尺寸：頂面（進氣箱、頭蓋最高處）離引擎室頂緣約 0.8 */
function dims(bay) {
  return { x0: bay.x0, x1: bay.x1, cx: (bay.x0 + bay.x1) / 2, L: bay.x1 - bay.x0, W: bay.w, y0: bay.y, top: (bay.top ?? bay.y + 5) - 0.8 };
}

/** 引擎室：黑色底盤、碳纖維側飾板和隔板、四角支撐桿，頂上一組 X 形塔頂拉桿 */
function base(d, u) {
  const { x0, x1, cx, L, W, y0, top } = u;
  d.box(BLACK, [L, 0.8, W * 2 - 0.4], [cx, y0 + 0.4, 0]);
  if (d.low) return;
  d.as('carbon', () => {
    for (const s of [-1, 1]) {
      d.box(CARBON, [L - 0.4, 3.2, 0.35], [cx, y0 + 1.8, (W - 0.45) * s]);
      d.box(0x3d434d, [L - 1.4, 0.45, 0.2], [cx, y0 + 2.5, (W - 0.66) * s]); // 飾板上的亮色滾邊
    }
    d.box(CARBON, [0.4, 3, W * 2 - 1.2], [x0 + 0.5, y0 + 1.7, 0]); // 尾端隔板
    d.box(0x181a1f, [0.5, 3.4, W * 2 - 1.2], [x1 - 0.4, y0 + 1.9, 0]); // 前端防火牆
  });
  d.as('metal', () => {
    const z = W - 1;
    for (const [x, s] of [[x0 + 0.9, -1], [x0 + 0.9, 1], [x1 - 0.9, -1], [x1 - 0.9, 1]]) {
      d.bar(BRACE, [x, y0 + 0.8, z * s], [x, top - 0.1, z * s], 0.26); // 四角支撐桿
      d.cyl(BRACE, 0.5, 0.5, 0.25, [x, top - 0.05, z * s], undefined, 8); // 塔頂座
    }
    for (const s of [-1, 1]) d.bar(BRACE, [x0 + 0.9, top + 0.05, -z * s], [x1 - 0.9, top + 0.05, z * s], 0.13); // X 形拉桿
  });
}

/** 一排汽缸的頭蓋（橫置引擎，缸排沿 z）：圓角蓋、每缸一個點火線圈、缸間鰭片、一排螺絲 */
function bank(d, u, s, o) {
  const { gap, n, pitch, lean, cy, cw, ch, color, kind, fin = SILVER } = o;
  const phi = -s * lean;
  const [c, sn] = [Math.cos(phi), Math.sin(phi)];
  const to = (lx, ly, lz) => [u.cx + s * gap + lx * c - ly * sn, cy + lx * sn + ly * c, lz];
  const len = n * pitch;
  const rot = [0, 0, phi];
  d.as(kind, () => {
    const ends = [-1, 1].map((e) => ({ p: to(0, 0, (e * len) / 2), u: [c, sn, 0], v: [-sn, c, 0], a: cw / 2, b: ch / 2 }));
    sweep(d, color, ends, 8, { cap: true, e: 4 });
  });
  if (d.low) return;
  d.as('metal', () => {
    for (let i = 0; i <= n; i++) {
      d.box(fin, [cw + 0.3, ch * 0.6, 0.14], to(0, 0, (i - n / 2) * pitch), rot); // 缸間鰭片
      d.cone(STEEL, 0.2, 0.3, to(s * (cw / 2 - 0.4), ch / 2 - 0.05, (i - n / 2) * pitch), rot, 5);
    }
    for (let i = 0; i < n; i++) d.cyl(0x15161a, 0.4, 0.4, 0.5, to(0, ch / 2 + 0.1, (i + 0.5 - n / 2) * pitch), rot, 6); // 點火線圈
  });
}

/** 橫置引擎的下半部：曲軸箱，兩側各一個缸排的寬度 */
function crankcase(d, u, gap, len) {
  d.as('metal', () => d.box(0x40454e, [gap * 2 + 0.6, 1.8, len + 0.8], [u.cx, u.y0 + 1.5, 0]));
}

/** 進氣歧管的彎管：從中央進氣室（高 y1）弧形接到缸排內側的進氣口（高 cy），每缸一支 */
function runners(d, u, o) {
  const { n, pitch, gap, cw, y1, cy, r, color, kind = 'metal', sides = 6 } = o;
  const xe = gap - cw / 2 + 0.15;
  d.as(kind, () => {
    for (const s of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const z = (i + 0.5 - n / 2) * pitch;
        const pts = [[u.cx + s * 0.5, y1, z], [u.cx + s * xe * 0.55, y1 + 0.4, z], [u.cx + s * (xe + 0.05), cy + 0.5, z], [u.cx + s * (xe + 0.35), cy - 0.1, z]];
        pipe(d, color, pts, (t) => r * (1.15 - 0.3 * t), Math.max(12, sides), 10); // 歧管：12 段截面、沿路徑 10 段，彎得平順
      }
    }
  });
}

/** 前端皮帶輪（z 正側）與變速箱（z 負側），橫置引擎都有 */
function ends(d, u, len, belt = true) {
  const { cx, y0 } = u;
  d.as('metal', () => d.box(0x4a4f58, [3.2, 2.8, 1.4], [cx - 0.2, y0 + 2.1, -len / 2 - 0.9])); // 變速箱殼
  d.as('metal', () => d.cyl(0x626873, 1.2, 1.5, 0.6, [cx - 0.2, y0 + 1.9, -len / 2 - 1.9], [Math.PI / 2, 0, 0], 12));
  if (!belt) return;
  const zp = len / 2 + 0.8;
  const pulleys = [[cx - 1.4, y0 + 2.9, 0.9], [cx + 1.5, y0 + 3, 0.7], [cx, y0 + 1.6, 0.8]];
  d.as('metal', () => {
    for (const [x, y, r] of pulleys) d.cyl(STEEL, r, r, 0.5, [x, y, zp], [Math.PI / 2, 0, 0], 32);
  });
  d.as('rubber', () => {
    for (let i = 0; i < 3; i++) {
      const [a, b] = [pulleys[i], pulleys[(i + 1) % 3]];
      d.bar(BLACK, [a[0], a[1], zp + 0.05], [b[0], b[1], zp + 0.05], 0.3, 0.3);
    }
  });
}

/** 橡膠軟管：從 a 繞過 b 接到 c */
function hose(d, color, pts, r = 0.25) {
  d.as('rubber', () => pipe(d, color, pts, r, 12, 10));
}

/** 手機版：地板＋兩個頭蓋＋幾塊代表色，一台引擎 ≤ 100 三角形 */
function lowEngine(d, u, o) {
  const { cx, y0, W } = u;
  base(d, u);
  for (const s of [-1, 1]) d.box(o.head, [2.2, 1.6, W * 1.5], [cx + s * 2.2, y0 + 2.4, 0], [0, 0, -s * 0.3]);
  for (const [color, size, pos] of o.parts) d.box(color, size, [cx + pos[0], y0 + pos[1], pos[2]]);
}

export const ENGINES = {
  // 自然進氣 V6：深色頭蓋、六支銀色彎管接到中央進氣室
  v6(d, bay) {
    const u = dims(bay);
    if (d.low) return lowEngine(d, u, { head: 0x3a3e46, parts: [[SILVER, [2, 1.3, 7.6], [0, 3.6, 0]]] });
    base(d, u);
    const o = { gap: 2.55, n: 3, pitch: 3, lean: 0.42, cy: u.y0 + 2.7, cw: 2, ch: 1.5, color: 0x3a3f48, kind: 'metal' };
    for (const s of [-1, 1]) bank(d, u, s, o);
    crankcase(d, u, o.gap, 9);
    const y1 = u.top - 0.65;
    d.as('metal', () => {
      sweep(d, SILVER, [-1, 1].map((e) => ({ p: [u.cx, y1, e * 4.2], u: [1, 0, 0], v: [0, 1, 0], a: 1, b: 0.65 })), 8, { cap: true, e: 3 }); // 進氣室
      d.cyl(0xe4e8ee, 0.9, 0.9, 1.3, [u.cx, y1, -5], [Math.PI / 2, 0, 0], 12); // 節流閥體
    });
    runners(d, u, { ...o, y1, r: 0.36, color: SILVER });
    ends(d, u, 9);
    hose(d, BLUE, [[u.x1 - 1, u.y0 + 1.8, u.W - 1.4], [u.x1 - 2, u.y0 + 3.3, 4.6], [u.cx + 1, y1 - 0.2, 4]]);
  },
  // 高轉 V8：紅色縐漆頭蓋、中央黑色進氣箱、八支歧管
  v8(d, bay) {
    const u = dims(bay);
    if (d.low) return lowEngine(d, u, { head: RED, parts: [[0x15171b, [2.2, 1.6, 7.4], [0, 3.8, 0]]] });
    base(d, u);
    const o = { gap: 2.9, n: 4, pitch: 2.4, lean: 0.5, cy: u.y0 + 2.5, cw: 2.3, ch: 1.6, color: 0xd02a20, kind: 'fabric', fin: 0x8f1b14 };
    for (const s of [-1, 1]) bank(d, u, s, o);
    crankcase(d, u, o.gap, 9.6);
    const y1 = u.top - 0.9;
    d.as('carbon', () => {
      sweep(d, 0x1b1e24, [-1, 1].map((e) => ({ p: [u.cx, y1, e * 4.4], u: [1, 0, 0], v: [0, 1, 0], a: 1.5, b: 0.9 })), 8, { cap: true, e: 3 });
      d.box(0x2e333b, [2.4, 0.2, 5], [u.cx, u.top + 0.02, 0]); // 箱蓋的亮色框
    });
    runners(d, u, { ...o, y1: y1 - 0.1, r: 0.34, color: 0x8b929c });
    for (const s of [-1, 1]) d.as('metal', () => d.cyl(STEEL, 0.5, 0.5, 0.4, [u.cx + s * 2.9 + s * 0.5, u.y0 + 3.7, 0.3], undefined, 8)); // 加油蓋
    ends(d, u, 9.6);
    hose(d, 0x1f2126, [[u.x0 + 1, u.y0 + 1.6, -u.W + 1.6], [u.x0 + 1.6, u.y0 + 3.2, -5], [u.cx - 0.6, y1, -4.4]], 0.3);
  },
  // 水平對臥：低扁，左右平放的頭蓋，中央圓形空濾
  flat(d, bay) {
    const u = dims(bay);
    const { cx, y0, L, W } = u;
    if (d.low) {
      base(d, u);
      for (const s of [-1, 1]) d.box(SILVER, [L - 1.4, 1.6, 3.2], [cx, y0 + 2.2, s * 4.4]);
      d.cyl(DARK, 2.4, 2.4, 1.6, [cx, y0 + 3.4, 0], undefined, 8);
      return;
    }
    base(d, u);
    const len = L - 1.6;
    const hz = W - 3.4;
    d.as('metal', () => d.box(0x40454e, [len, 2.2, 3.4], [cx, y0 + 1.9, 0])); // 曲軸箱
    for (const s of [-1, 1]) {
      d.as('metal', () => {
        sweep(d, SILVER, [-1, 1].map((e) => ({ p: [cx + (e * len) / 2, y0 + 2.2, s * hz], u: [0, 0, 1], v: [0, 1, 0], a: 1.75, b: 0.95 })), 8, { cap: true, e: 4 }); // 汽缸頭蓋
        for (let i = 0; i < 6; i++) {
          const x = cx - len / 2 + 0.55 + (i * (len - 1.1)) / 5;
          d.box(0xdfe3e9, [0.16, 1.2, 3.8], [x, y0 + 2.2, s * hz]); // 鰭片
          d.cone(STEEL, 0.22, 0.3, [x, y0 + 3.2, s * (hz + 1.1)], undefined, 5);
        }
        for (let i = 0; i < 3; i++) d.cyl(0x15161a, 0.45, 0.45, 0.5, [cx - len / 2 + 1.4 + i * 1.85, y0 + 3.3, s * hz], undefined, 6);
      });
      d.as('metal', () => {
        for (let i = 0; i < 3; i++) pipe(d, 0x6f7886, [[cx - len / 2 + 0.7 + i * 1.8, y0 + 1.8, s * (hz + 1.8)], [cx - len / 2 + 0.2 + i * 1.8, y0 + 1.2, s * (hz + 2.1)], [u.x0 + 0.5 + i * 0.6, y0 + 1.1, s * (hz + 2.0)]], 0.28, 12, 8);
      });
    }
    d.as('carbon', () => {
      revolve(d, 0x59606c, [[2.7, 0], [2.7, 0.8], [2.4, 1.2], [1.2, 1.35], [0, 1.35]], 32, [cx, u.top - 1.35, 0]); // 圓形空濾蓋
    });
    d.as('metal', () => {
      revolve(d, 0xe3e7ed, [[2.75, 0.35], [2.78, 0.8], [2.55, 1.05]], 32, [cx, u.top - 1.35, 0]); // 空濾邊圈
      revolve(d, 0xcfd4db, [[0.9, 1.34], [0.9, 1.55], [0, 1.6]], 32, [cx, u.top - 1.35, 0]);
      for (const s of [-1, 1]) pipe(d, SILVER, [[cx, u.top - 1.6, s * 2.5], [cx, u.top - 1.9, s * 3.2], [cx, y0 + 3.2, s * (hz - 0.3)]], 0.45, 12, 8); // 進氣導管
    });
    // 側邊風扇與皮帶
    d.as('metal', () => d.cyl(0x2a2d33, 1.5, 1.5, 0.5, [cx + 1.6, y0 + 2.6, -W + 1.3], [Math.PI / 2, 0, 0], 12));
    hose(d, 0x2a6fd8, [[u.x1 - 1, y0 + 1.6, -1], [u.x1 - 1.4, y0 + 2.6, -2], [cx + 1.4, y0 + 3.2, -2.6]]);
  },
  // 油電混合：V6 搭配藍色電池模組、逆變器盒、電動馬達和橘色高壓線
  hybrid(d, bay) {
    const u = dims(bay);
    if (d.low) return lowEngine(d, u, { head: 0x3a3e46, parts: [[BLUE, [2.2, 1.4, 5.2], [0, 3.6, 0]], [ORANGE, [0.6, 0.6, 7.6], [1.4, 4.4, 0]]] });
    base(d, u);
    const o = { gap: 2.6, n: 3, pitch: 2.0, lean: 0.45, cy: u.y0 + 2.6, cw: 2, ch: 1.5, color: 0x363a42, kind: 'metal', fin: 0xe08a2a };
    for (const s of [-1, 1]) bank(d, u, s, o);
    crankcase(d, u, o.gap, 6);
    const y1 = u.top - 0.9;
    d.as('plastic', () => {
      for (let i = 0; i < 4; i++) {
        const z = (i - 1.5) * 1.45;
        d.box(0x1f4fa8, [2.1, 1.5, 1.3], [u.cx, y1, z]); // 電池模組
        d.as('light', () => d.box(0x3d86e8, [1.7, 0.12, 0.9], [u.cx, y1 + 0.78, z])); // 模組上的微光指示條
      }
    });
    runners(d, u, { ...o, y1: y1 - 0.1, r: 0.3, color: 0x20232a, kind: 'plastic' });
    const zi = 5.3;
    d.as('metal', () => {
      sweep(d, 0xb9c0c9, [[-1.3, 1.3]].flatMap(([a, b]) => [a, b].map((e) => ({ p: [u.cx - 0.3, u.top - 1.1, zi + e * 0.9], u: [1, 0, 0], v: [0, 1, 0], a: 1.5, b: 1.1 }))), 8, { cap: true, e: 3 }); // 逆變器盒
      for (let i = 0; i < 4; i++) d.box(0xe6e9ee, [0.14, 0.5, 2.3], [u.cx - 1.4 + i * 0.7, u.top + 0.3, zi]);
      d.cyl(0xc0c6ce, 1.5, 1.5, 2.2, [u.cx, u.y0 + 2.1, -zi], [Math.PI / 2, 0, 0], 14); // 電動馬達
      d.cyl(0x8a919b, 1.55, 1.55, 0.25, [u.cx, u.y0 + 2.1, -zi + 0.9], [Math.PI / 2, 0, 0], 14);
    });
    const orange = [[[u.cx + 0.4, y1 + 0.1, 2.9], [u.cx + 1.4, y1 + 0.7, 3.8], [u.cx + 0.2, y1 + 0.5, zi - 1.3]], [[u.cx - 0.8, y1 - 0.2, -2.9], [u.cx - 1.5, y1 + 0.4, -4], [u.cx - 0.6, u.y0 + 3.4, -zi + 1.4]], [[u.cx - 0.6, u.top - 0.3, zi - 1.4], [u.x0 + 0.9, u.top - 0.6, 1.4], [u.x0 + 0.9, u.y0 + 3, -3.4]]];
    for (const pts of orange) hose(d, ORANGE, pts, 0.3);
    hose(d, BLUE, [[u.x1 - 1, u.y0 + 1.8, u.W - 1.4], [u.x1 - 2, u.y0 + 3, 4.6], [u.cx + 1.4, u.y0 + 3.4, zi - 1.3]]);
  },
  // 咆哮 V10：兩排各五支鍍鉻進氣喇叭
  v10(d, bay) {
    const u = dims(bay);
    if (d.low) {
      base(d, u);
      for (const s of [-1, 1]) d.box(0x20232a, [2.2, 1.6, 11], [u.cx + s * 3, u.y0 + 2.4, 0], [0, 0, -s * 0.3]);
      for (let i = 0; i < 3; i++) d.box(CHROME, [1.6, 2, 2.4], [u.cx, u.y0 + 3.4, (i - 1) * 3.2]);
      return;
    }
    base(d, u);
    const o = { gap: 3.2, n: 5, pitch: 2.2, lean: 0.5, cy: u.y0 + 2.4, cw: 2.1, ch: 1.5, color: 0x1c1f25, kind: 'carbon', fin: 0xc43a2a };
    for (const s of [-1, 1]) bank(d, u, s, o);
    crankcase(d, u, o.gap, 11);
    const base0 = u.top - 2.1;
    d.as('chrome', () => {
      for (const s of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const p = [u.cx + s * 1.15, base0, (i - 2) * 2.2];
          revolve(d, CHROME, [[0.55, 0], [0.55, 0.5], [0.62, 1], [0.8, 1.5], [1.02, 1.9], [1.08, 2.08]], 20, p);
          revolve(d, CHROME, [[1.08, 2.08], [1.0, 2.1], [0.78, 1.87], [0.55, 1.57]], 20, p); // 喇叭口內側（口緣很薄）
          revolve(d, 0x15161a, [[0.55, 1.55], [0, 1.5]], 20, p);
        }
      }
    });
    d.as('metal', () => {
      for (const s of [-1, 1]) d.box(0x6c737d, [0.8, 0.7, 11], [u.cx + s * 1.15, base0 - 0.2, 0]); // 喇叭底座
    });
    ends(d, u, 11, false);
    d.as('carbon', () => d.box(0xc43a2a, [10, 0.14, 0.7], [u.cx, u.y0 + 3.55, 0])); // 谷底紅色飾條
  },
  // 雙渦輪 V8：兩顆渦輪蝸殼、銀色中冷管、燒藍排氣管
  turbo(d, bay) {
    const u = dims(bay);
    if (d.low) {
      lowEngine(d, u, { head: 0x1c1f25, parts: [[SILVER, [2, 1.2, 4], [0, 3.8, 0]]] });
      for (const s of [-1, 1]) d.box(0xb9753a, [2.4, 1.8, 1.8], [u.cx - 0.4, u.y0 + 2.8, s * 5.2]);
      return;
    }
    base(d, u);
    const o = { gap: 2.8, n: 4, pitch: 2.05, lean: 0.45, cy: u.y0 + 2.6, cw: 2.1, ch: 1.6, color: 0x1c1f25, kind: 'carbon', fin: 0xb9c0c9 };
    for (const s of [-1, 1]) bank(d, u, s, o);
    crankcase(d, u, o.gap, 8.2);
    const ty = u.y0 + 2.4;
    for (const s of [-1, 1]) {
      const z = 5.45 * s;
      const tx = u.cx - 0.3;
      d.as('metal', () => {
        // 渦輪蝸殼：渦捲形的管子，由內往外越來越粗，最後接成出口
        const pts = [];
        for (let k = 0; k <= 9; k++) {
          const a = (k / 9) * Math.PI * 1.75;
          const rc = 0.7 + 0.8 * (k / 9);
          pts.push([tx + Math.cos(a) * rc, ty, z + Math.sin(a) * rc]);
        }
        pts.push([tx + 0.3, ty, z - 2.1 * s]);
        pipe(d, 0xb9753a, pts, (t) => 0.3 + 0.5 * Math.min(1, t * 1.15), 8, 12, true);
        revolve(d, 0xc3c9d1, [[0.95, -0.55], [0.95, 0.1], [0.55, 0.7], [0.5, 1.2], [0.35, 1.2]], 10, [tx, ty, z]); // 壓縮機進氣錐
        revolve(d, 0x15161a, [[0.5, 1.2], [0, 1.0]], 8, [tx, ty, z]);
        // 燒藍排氣管：從缸排端面接到渦輪入口
        for (const k of [-1, 1]) pipe(d, 0x4260c8, [[u.cx + k * 2.7, u.y0 + 3.0, 4.1 * s], [u.cx + k * 2.2, u.y0 + 3.3, 4.8 * s], [tx + k * 0.8, ty + 0.4, z - 0.6 * s]], 0.26, 12, 8);
      });
      // 銀色中冷管：從渦輪出口繞過頭蓋接到中央進氣室
      d.as('metal', () => {
        // 中冷管：沿一條平滑的二次曲線掃掠，整段一根彎管（彎角不會折出尖角）
        const [q0, q1, q2] = [[tx + 1.2, ty + 0.9, z - 0.8 * s], [tx + 1.8, u.top - 0.3, 3.9 * s], [u.cx + 0.3, u.top - 0.5, 2.6 * s]];
        const bend = Array.from({ length: 9 }, (_, i) => {
          const t = i / 8;
          return [0, 1, 2].map((k) => (1 - t) ** 2 * q0[k] + 2 * t * (1 - t) * q1[k] + t * t * q2[k]);
        });
        pipe(d, SILVER, bend, 0.55, 12, 20);
      });
    }
    d.as('metal', () => sweep(d, SILVER, [-1, 1].map((e) => ({ p: [u.cx + 0.2, u.top - 0.65, e * 2.2], u: [1, 0, 0], v: [0, 1, 0], a: 1.2, b: 0.65 })), 8, { cap: true, e: 3 })); // 中央進氣室
    runners(d, u, { ...o, y1: u.top - 0.75, r: 0.28, color: 0x8b929c });
    d.as('carbon', () => d.box(0xc43a2a, [2.2, 0.14, 0.6], [u.cx + 0.2, u.top - 0.6, 0]));
  },
};

/** 排氣尾管：位置跟著車身，外形（圓、方、橢圓）由車身決定，管徑顏色由引擎決定 */
export function exhaust(d, info, engine) {
  const t = TIPS[engine];
  const { tips, shape, small } = info;
  const r = t.r * (small ? 0.78 : 1);
  const n = d.low ? 6 : 14;
  d.as(t.kind, () => {
    for (const [x, y, z] of tips) {
      if (shape === 'square' || d.low) d.box(t.color, [2.4, r * 1.6, r * 2.4], [x + 0.6, y, z]);
      else d.cyl(t.color, r, r * 0.9, 2.4, [x + 0.6, y, z], [0, 0, Math.PI / 2], n, shape === 'oval' ? [1, 1, 1.5] : undefined);
    }
  });
  // 管口內部是黑的，才看得出深度
  if (d.low) return;
  for (const [x, y, z] of tips) {
    if (shape === 'square') d.box(BLACK, [0.3, r * 1.2, r * 2], [x - 0.65, y, z]);
    else d.cyl(BLACK, r * 0.75, r * 0.75, 0.3, [x - 0.65, y, z], [0, 0, Math.PI / 2], n, shape === 'oval' ? [1, 1, 1.5] : undefined);
  }
}
