// 卡丁車、配備和角色的 3D 模型：全部用基本形狀合併，不需要任何外部檔案
// 車頭朝 +x，y 向上。一台車平常只有 3 個繪圖呼叫（車身色、其他、影子），滑翔時多 1 個
import { cleanLoadout } from './loadout.js';

// 同一組配備和畫質共用幾何；dispose 只會釋放顯示卡上的副本，下次畫會自動重傳
// 快取有上限（最久沒用的先丟），選車時怎麼換記憶體都不會一直長
/** low 要放得下 50 台車的比賽；精細版一組約 0.6 MB，只留常用的 */
export const CACHE_LIMIT = Object.freeze({ low: 64, high: 24 });
const cache = { low: new Map(), high: new Map() };
const effects = new Map(); // 特效幾何只有兩組，不會長大
export const cacheSize = () => ({ low: cache.low.size, high: cache.high.size });

/** 材質類別：[粗糙度, 金屬度]；寫進頂點，精細版的一個網格就能有金屬、橡膠、布料、玻璃的差別 */
const SURFACES = {
  metal: [0.3, 0.9],
  chrome: [0.1, 1],
  rubber: [0.93, 0],
  plastic: [0.42, 0],
  fabric: [0.9, 0],
  skin: [0.6, 0],
  glass: [0.05, 0.15],
};
const GLASS = 0x3fe0ff;

/** 收集基本形狀，最後合併成一個幾何。color 給 null 表示用玩家顏色（不寫頂點顏色） */
function builder(THREE, low) {
  const parts = [];
  const matrix = (pos, rot, scale) => new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
  function add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(matrix(pos, rot, scale));
    parts.push({ g, color, kind: api.kind });
  }
  /** 這件零件的材質：金屬、玻璃、橡膠看顏色，其他照目前設定的類別 */
  const surfaceOf = ({ color, kind }) => SURFACES[color === METAL ? 'metal' : color === CHROME ? 'chrome' : color === GLASS ? 'glass' : kind];
  const seg = (lo, hi) => (low ? lo : hi);
  const api = {
    low,
    /** 之後加的零件預設是什麼材質 */
    kind: 'plastic',
    /** 暫時換材質類別加幾個零件 */
    as(kind, build) {
      const before = api.kind;
      api.kind = kind;
      build();
      api.kind = before;
    },
    box: (c, size, pos, rot) => add(new THREE.BoxGeometry(...size), c, pos, rot),
    /** 圓柱（上半徑、下半徑、高），預設直立 */
    cyl: (c, rt, rb, h, pos, rot, sides) => add(new THREE.CylinderGeometry(rt, rb, h, sides ?? seg(7, 14)), c, pos, rot),
    cone: (c, r, h, pos, rot, sides) => add(new THREE.ConeGeometry(r, h, sides ?? seg(5, 12)), c, pos, rot),
    ball: (c, r, pos, scale, rot) => add(new THREE.SphereGeometry(r, seg(7, 14), seg(4, 10)), c, pos, rot, scale),
    /** 小圓球：眼睛、斑點這類細節，面數更少 */
    dot: (c, r, pos, scale) => add(new THREE.SphereGeometry(r, seg(4, 8), seg(3, 6)), c, pos, undefined, scale),
    /** 貼在圓面上的片 */
    disc: (c, r, pos, rot) => add(new THREE.CircleGeometry(r, seg(6, 14)), c, pos, rot),
    /** 胎塊：低畫質用四面體就夠了 */
    knob: (c, pos, rot, depth) => (low
      ? add(new THREE.TetrahedronGeometry(1.8), c, pos, rot, [1, 1, depth / 2.4])
      : add(new THREE.BoxGeometry(2, 2, depth), c, pos, rot)),
    ring: (c, r, tube, pos, rot, arc) => add(new THREE.TorusGeometry(r, tube, seg(3, 6), seg(6, 16), arc), c, pos, rot),
    /** 薄片（兩面都看得到）：tris 是三角形頂點清單 */
    sheet(c, tris) {
      const data = [];
      for (const [p, q, r] of tris) data.push(...p, ...q, ...r, ...p, ...r, ...q);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
      g.computeVertexNormals();
      add(g, c);
    },
    build() {
      const pos = [];
      const normal = [];
      const col = [];
      const surface = [];
      const tint = new THREE.Color();
      const colored = parts.some((p) => p.color != null);
      for (const { g, color, kind } of parts) {
        const p = g.attributes.position.array;
        const n = g.attributes.normal.array;
        for (let i = 0; i < p.length; i++) {
          pos.push(p[i]);
          normal.push(n[i]);
        }
        if (colored) {
          tint.set(color ?? 0xffffff);
          for (let i = 0; i < p.length / 3; i++) col.push(tint.r, tint.g, tint.b);
        }
        if (!low && color !== null) {
          const [rough, metal] = surfaceOf({ color, kind });
          for (let i = 0; i < p.length / 3; i++) surface.push(rough, metal);
        }
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      if (colored) out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      if (surface.length) out.setAttribute('surface', new THREE.Float32BufferAttribute(surface, 2));
      return out;
    },
  };
  return api;
}

const DARK = 0x23232b;
const BLACK = 0x0c0c10;
const WHITE = 0xf4f4f0;
const METAL = 0x9aa3ad;
const CHROME = 0xd8dde3;
const RED = 0xd8342a;
const YELLOW = 0xffc93c;

const FLAT = [Math.PI / 2, 0, 0]; // 圓柱橫放（軸朝 z）
const ALONG = [0, 0, Math.PI / 2]; // 圓柱軸朝 x

// ---------- 車身（p = 玩家顏色，d = 其他顏色） ----------
const BODIES = {
  top(p, d) {
    p.cyl(null, 11.5, 12.5, 5, [0, 6, 0]);
    p.cone(null, 6, 11, [15, 6, 0], [0, 0, -Math.PI / 2]);
    d.cyl(CHROME, 14.5, 14.5, 1.4, [0, 6, 0]);
    d.cone(CHROME, 3, 7, [-15, 4.5, 0], [0, 0, Math.PI / 2]); // 尾端的陀螺軸
  },
  sparrow(p, d) {
    p.box(null, [20, 5, 12], [-1, 6, 0]);
    p.cone(null, 6, 10, [14, 6, 0], [0, 0, -Math.PI / 2]);
    for (const s of [-1, 1]) p.sheet(null, [[[7, 7, 6 * s], [-8, 7, 6 * s], [-17, 15, 19 * s]]]); // 往後翹的小翅膀
    d.box(YELLOW, [3, 2, 3], [19, 6, 0]);
  },
  ox(p, d) {
    p.box(null, [26, 7, 19], [0, 6.5, 0]);
    p.box(null, [8, 6, 15], [15, 6, 0]);
    d.box(METAL, [2.5, 3, 23], [21, 4.5, 0]);
    for (const s of [-1, 1]) d.cone(WHITE, 1.8, 8, [20, 9, 8 * s], [s * 0.7, 0, -0.5]);
  },
  shuttle(p, d) {
    p.box(null, [20, 5, 14], [-3, 6, 0]);
    p.cone(null, 6.5, 20, [17, 6, 0], [0, 0, -Math.PI / 2], 4);
    d.box(WHITE, [30, 0.8, 2], [-1, 9, 0]);
    d.box(DARK, [5, 1, 20], [20, 3.5, 0]);
  },
  frog(p, d) {
    p.box(null, [22, 6, 17], [0, 9, 0]);
    p.ball(null, 7, [11, 9, 0], [1, 0.7, 1.2]);
    for (const s of [-1, 1]) {
      p.dot(null, 3.6, [13, 13.5, 5 * s]);
      d.dot(WHITE, 2.4, [15, 14, 5 * s]);
      d.dot(BLACK, 1.1, [17, 14.2, 5 * s]);
      d.box(METAL, [18, 1.5, 1.5], [0, 5.5, 7 * s]);
    }
  },
  comet(p, d) {
    p.ball(null, 10, [3, 6.5, 0], [1.9, 0.42, 0.85]);
    p.box(null, [14, 4, 14], [-7, 6, 0]);
    for (const s of [-1, 1]) {
      p.sheet(null, [[[-6, 8, 7.5 * s], [-15, 8, 7.5 * s], [-19, 20, 9 * s]]]);
      d.dot(YELLOW, 1.6, [-19, 20, 9 * s]);
    }
  },
};

// ---------- 引擎（車尾） ----------
const pipe = (d, color, r, length, pos, tilt = 0) => d.cyl(color, r, r, length, pos, [0, 0, Math.PI / 2 - tilt]);
const ENGINES = {
  stock(d) {
    d.box(DARK, [6, 6, 8], [-12, 10, 0]);
    d.box(METAL, [6.4, 1, 8.4], [-12, 12, 0]);
    pipe(d, METAL, 1.4, 8, [-16, 9, 6]);
  },
  buzz(d) {
    d.cyl(METAL, 2.6, 2.6, 7, [-12, 11, 0]);
    for (const y of [9.5, 11.5, 13.5]) d.box(CHROME, [7, 0.6, 7], [-12, y, 0]);
    pipe(d, YELLOW, 1, 7, [-15, 9, -6]);
    d.cone(YELLOW, 2.8, 9, [-18.5, 12.5, -6], [0, 0, 0.9]); // 膨脹室排氣管往上翹
  },
  steady(d) {
    d.box(0x3d6b45, [8, 7, 11], [-12, 10.5, 0]);
    d.cyl(CHROME, 1.8, 1.8, 3, [-12, 15, 0]);
    for (const s of [-1, 1]) pipe(d, DARK, 1.8, 11, [-16, 7, 7.5 * s]);
  },
  volt(d) {
    d.box(0x2b3350, [8, 6, 13], [-12.5, 10, 0]);
    for (const z of [-4, 0, 4]) d.box(0x3fe0ff, [8.4, 4, 2.2], [-12.5, 10.5, z]);
    for (const s of [-1, 1]) d.cyl(s > 0 ? RED : DARK, 1.2, 1.2, 2.5, [-12.5, 14, 5 * s]);
  },
  twin(d) {
    d.box(DARK, [7, 4, 9], [-12, 9, 0]);
    for (const s of [-1, 1]) {
      d.cyl(RED, 2.6, 2.6, 7, [-12, 13, 3.5 * s], [s * 0.5, 0, 0]);
      pipe(d, CHROME, 2.2, 10, [-17, 9, 5.5 * s], -0.12);
    }
  },
  turbo(d) {
    d.box(DARK, [6, 5, 10], [-11, 9, 0]);
    d.ring(CHROME, 4.2, 1.8, [-15, 12, 0], [0, Math.PI / 2, 0]);
    d.dot(0xff8a1a, 2.2, [-15, 12, 0]);
    pipe(d, METAL, 2.4, 6, [-17, 8, -6]);
  },
};

// ---------- 輪胎 ----------
const TYRES = {
  balloon: { r: 5.6, w: 6, rubber: 0x3a3a44, hub: 0xffd0e0 },
  slick: { r: 4.8, w: 5.6, rubber: 0x141418, hub: RED },
  hard: { r: 4.4, w: 3, rubber: 0x44444c, hub: WHITE },
  rain: { r: 4.6, w: 4.4, rubber: DARK, hub: 0x3d8bff, grooves: 0x6fb4ff },
  mud: { r: 5.4, w: 5.4, rubber: 0x2a2420, hub: 0xc98a3a, knobs: true },
  drifter: { r: 4.2, w: 4.2, rubber: 0x1c1c24, hub: 0xb86bff, stripe: 0xb86bff },
};

function wheels(d, tyre) {
  const t = TYRES[tyre];
  for (const x of [9.5, -9.5]) {
    for (const s of [-1, 1]) {
      const z = s * (9.5 + t.w / 2);
      d.as('rubber', () => d.cyl(t.rubber, t.r, t.r, t.w, [x, t.r, z], FLAT));
      d.disc(t.hub, t.r * 0.5, [x, t.r, z + s * (t.w / 2 + 0.3)], s > 0 ? undefined : [0, Math.PI, 0]);
      if (t.stripe) d.disc(t.stripe, t.r * 0.82, [x, t.r, z + s * (t.w / 2 + 0.15)], s > 0 ? undefined : [0, Math.PI, 0]);
      if (t.grooves) {
        if (d.low) d.disc(t.grooves, t.r * 0.82, [x, t.r, z + s * (t.w / 2 + 0.15)], s > 0 ? undefined : [0, Math.PI, 0]);
        else d.cyl(t.grooves, t.r + 0.2, t.r + 0.2, 0.9, [x, t.r, z], FLAT);
      }
      if (t.knobs) {
        const n = d.low ? 4 : 10;
        d.as('rubber', () => {
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + 0.3;
            d.knob(t.rubber, [x + Math.cos(a) * t.r, t.r + Math.sin(a) * t.r, z], [0, 0, a], t.w + 0.4);
          }
        });
      }
    }
  }
}

// ---------- 角色 ----------
/** 坐在車上的身體和頭，各角色再加自己的特徵 */
function sitter(d, suit, skin, { head = true, headR = 5.6 } = {}) {
  d.box(DARK, [3, 5, 9], [-8.5, 9.5, 0]); // 矮椅背，才看得到角色的背
  d.ball(suit, 5, [-4, 13, 0], [0.9, 1.1, 1.05]);
  d.as('skin', () => {
    if (head) d.ball(skin, headR, [-3, 21, 0]);
    for (const s of [-1, 1]) d.dot(skin, 1.7, [3, 14, 5 * s]);
  });
  d.ring(DARK, 2.8, 0.7, [4.5, 13.5, 0], [0, Math.PI / 2, 0]); // 方向盤
}
const eyes = (d, y = 22, z = 2.2, x = 2.2) => {
  for (const s of [-1, 1]) d.dot(BLACK, 0.9, [x, y, z * s]);
};

const CHARS = {
  bear(d) {
    const fur = 0x45404e; // 純黑在場景裡會糊成一團，提亮一點
    sitter(d, fur, fur, { headR: 6.2 });
    for (const s of [-1, 1]) {
      d.dot(fur, 2.6, [-3.5, 27, 5 * s]);
      d.dot(0x8a6a55, 1.2, [-5.6, 27.2, 5 * s]);
    }
    d.ball(0x9a7458, 2.8, [2.5, 19.5, 0], [1, 0.8, 1]);
    d.dot(BLACK, 1, [5, 20.3, 0]);
    eyes(d, 23);
    for (const s of [-1, 1]) { // 胸口和背後都有白色 V，從後面也認得出來
      d.box(WHITE, [0.8, 6, 1.5], [-8.4, 15.5, 1.9 * s], [0.55 * s, 0, 0]);
      d.box(WHITE, [0.8, 5, 1.4], [0.5, 13.5, 1.6 * s], [0.55 * s, 0, 0]);
    }
  },
  cat(d) {
    const fur = 0xd9a25a;
    const spot = 0x5a3a22;
    sitter(d, fur, fur);
    for (const s of [-1, 1]) {
      d.cone(fur, 2.4, 5, [-3.5, 27, 3.8 * s], [0.35 * s, 0, 0]);
      d.dot(WHITE, 1.1, [-5.6, 26.6, 3.9 * s]); // 石虎耳朵背後的白斑
      d.box(WHITE, [1, 4, 0.7], [1.9, 24.4, 1 * s]);
      d.dot(spot, 1.1, [-8.6, 15, 2.8 * s]);
      d.dot(spot, 1, [-7.8, 22.5, 3 * s]);
    }
    d.ball(WHITE, 2.4, [2.2, 19.4, 0], [1, 0.7, 1.2]);
    eyes(d, 22, 2.3, 2.3);
    let y = 10;
    let x = -11;
    for (let i = 0; i < 5; i++) {
      d.dot(i % 2 ? spot : fur, 2.2 - i * 0.14, [x, y, -5]);
      x -= 2.4 - i * 0.3;
      y += 1.4 + i * 0.65;
    }
  },
  magpie(d) {
    const blue = 0x2456c8;
    sitter(d, blue, BLACK);
    d.cone(RED, 2, 6, [4.6, 20.5, 0], [0, 0, -Math.PI / 2]);
    for (const s of [-1, 1]) {
      d.dot(YELLOW, 1.2, [1.9, 23, 2.4 * s]);
      d.dot(BLACK, 0.6, [3, 23, 2.4 * s]);
      d.sheet(blue, [[[-3, 16, 4.5 * s], [-13, 13, 8 * s], [-5, 10, 5 * s]]]);
    }
    // 往上翹的長尾羽，從後面看高過頭頂
    for (const [side, len] of [[-1, 16], [1, 16], [0, 20]]) {
      const lean = 0.7;
      const mid = [-8 - Math.cos(lean) * len * 0.5, 14 + Math.sin(lean) * len * 0.5, side * 4.5];
      d.box(blue, [len, 0.9, 2.8], mid, [0, -side * 0.12, -lean]);
      d.box(WHITE, [3.6, 1.2, 3], [-8 - Math.cos(lean) * len, 14 + Math.sin(lean) * len, side * 5.6], [0, -side * 0.12, -lean]);
    }
  },
  boba(d) {
    const skin = 0xf2c9a0;
    sitter(d, 0x8fd1b0, skin);
    d.cyl(0xc99763, 6.8, 5.2, 9, [-3.5, 28.5, 0]); // 奶茶杯帽
    d.cyl(WHITE, 7.2, 7.2, 1.2, [-3.5, 33.3, 0]);
    d.cyl(0xff5f8f, 1.2, 1.2, 10, [-5, 38, 0], [0, 0, 0.3]);
    for (const [y, z] of [[25.5, -2.5], [25.8, 2.2], [27.8, 0]]) d.dot(0x241610, 1.5, [-9, y, z]);
    for (const s of [-1, 1]) d.dot(0x241610, 1.4, [-3.5, 25.6, 5.4 * s]);
    eyes(d, 21.5, 2.2, 2.3);
  },
  rabbit(d) {
    const fur = 0xf1ece4;
    sitter(d, 0x2f8f5b, fur);
    for (const s of [-1, 1]) {
      d.ball(fur, 2.2, [-4.5, 31.5, 3 * s], [0.8, 3.2, 1], [0.22 * s, 0, 0.2]);
      d.ball(0xff9fb5, 1.4, [-6.3, 31.5, 3.1 * s], [0.5, 3.5, 0.8], [0.22 * s, 0, 0.2]);
    }
    d.box(0x9a5b2e, [4.5, 6, 9], [-10.5, 14, 0]); // 郵包
    d.box(WHITE, [0.5, 2.4, 4], [-12.9, 14, 0]);
    d.box(YELLOW, [11, 1, 1.2], [-5, 17.5, 0], [0.75, 0, 0]);
    d.dot(0xff7f99, 0.9, [2.6, 20, 0]);
    eyes(d, 22.3);
  },
  robot(d) {
    sitter(d, METAL, METAL, { head: false });
    d.box(CHROME, [9, 9, 11], [-3, 22, 0]);
    d.box(BLACK, [0.6, 3, 8], [1.6, 23, 0]);
    d.box(0x3fe0ff, [0.4, 1.2, 5], [2, 23, 0]);
    d.cyl(DARK, 0.5, 0.5, 6, [-3, 29.5, 0]);
    d.dot(RED, 1.6, [-3, 33, 0]);
    for (const s of [-1, 1]) d.cyl(YELLOW, 2, 2, 1.6, [-3, 22, 6 * s], FLAT);
    d.box(DARK, [0.8, 6, 8], [-7.8, 22, 0]); // 背面散熱孔
    for (const y of [20, 22, 24]) d.box(YELLOW, [0.6, 0.8, 6], [-8.3, y, 0]);
  },
  stone(d) {
    const rock = 0x8d8b84;
    d.box(DARK, [3, 5, 9], [-8.5, 9.5, 0]);
    d.box(rock, [9, 9, 12], [-4, 13, 0], [0, 0.15, 0]);
    d.box(0xa5a39b, [9, 6.5, 9.5], [-3, 20.8, 0], [0, -0.2, 0]);
    d.box(0x77756f, [6, 4, 6], [-3.5, 25.8, 0], [0, 0.4, 0.1]);
    d.ball(0x5f8f3a, 3.2, [-4, 28, 0], [1.2, 0.5, 1.2]);
    d.cone(0x7fc04a, 1.4, 4, [-4, 31, 0], [0.4, 0, 0]);
    for (const s of [-1, 1]) {
      d.box(rock, [5, 5, 4], [1, 13, 7.5 * s], [0.3 * s, 0, 0]);
      d.box(YELLOW, [0.6, 1.2, 1.8], [1.6, 21.5, 2.2 * s]);
    }
    d.box(0xd8c58a, [0.8, 4, 5], [-8.8, 16, 0]); // 刻字胸牌掛在背後
    d.ring(DARK, 2.8, 0.7, [4.5, 13.5, 0], [0, Math.PI / 2, 0]);
  },
  owl(d) {
    const brown = 0x8a5a34;
    const cream = 0xe9d3a8;
    sitter(d, brown, brown, { headR: 6.5 });
    for (const s of [-1, 1]) {
      d.cone(0x5a3a22, 1.8, 6, [-4, 28, 4.6 * s], [0.7 * s, 0, 0.2]);
      d.ball(cream, 2.8, [2, 22, 2.6 * s], [0.6, 1, 1]);
      d.dot(BLACK, 1.4, [3.8, 22, 2.6 * s]);
      d.sheet(0x5a3a22, [[[-7, 18, 5 * s], [-11, 9, 4 * s], [-4, 11, 7.5 * s]]]);
      d.dot(cream, 1, [-8.7, 14, 2.2 * s]);
    }
    d.cone(YELLOW, 1.2, 3, [3.8, 19.5, 0], [0, 0, -Math.PI * 0.75]);
  },
  chef(d) {
    const skin = 0xf0c39a;
    sitter(d, WHITE, skin);
    d.cyl(0xffdf7a, 4.8, 6.6, 7, [-3.5, 29, 0]); // 布丁帽
    d.cyl(0x8a4a1c, 5, 4.9, 2, [-3.5, 33.4, 0]);
    for (const s of [-1, 1]) d.dot(0x8a4a1c, 1.3, [-3.5, 31.6, 4.6 * s]);
    d.dot(RED, 1.7, [-3.5, 35.6, 0]);
    d.box(RED, [0.8, 1.6, 9], [-8.6, 12.5, 0]); // 圍裙綁帶
    for (const s of [-1, 1]) d.box(RED, [0.8, 5, 1.6], [-8.8, 9.8, 1.6 * s], [-0.4 * s, 0, 0]);
    eyes(d, 22);
  },
  spark(d) {
    const skin = 0xd9a075;
    sitter(d, 0xc43b2f, skin);
    for (const [x, y, z, rz] of [[-3, 27.5, 0, 0], [-6, 26, 3, 0.7], [-6, 26, -3, 0.7], [-8, 23.5, 0, 1.2]]) d.cone(0xff7a1a, 2.6, 6, [x, y, z], [z * 0.12, 0, rz]);
    d.box(DARK, [1, 1.6, 11.6], [-3, 23.5, 0]);
    for (const s of [-1, 1]) {
      d.cyl(0x3fe0ff, 1.7, 1.7, 1.5, [2.3, 23, 2.3 * s], ALONG);
      d.cyl(s > 0 ? 0x7a3cc8 : 0x1f8f6b, 2.1, 2.1, 12, [-11.5, 18, 3.6 * s], [0.3 * s, 0, 0.3]); // 背上的煙火筒
      d.cone(YELLOW, 2.3, 3.5, [-13.4, 24.2, 5.4 * s], [0.3 * s, 0, 0.3]);
    }
  },
};

// ---------- 滑翔翼 ----------
const WING_Y = 39;
const GLIDERS = {
  kite(d) {
    const top = [8, WING_Y, 0];
    const tail = [-14, WING_Y - 2, 0];
    const l = [-2, WING_Y, -15];
    const r = [-2, WING_Y, 15];
    d.sheet(RED, [[top, [-2, WING_Y + 1, 0], l], [[-2, WING_Y + 1, 0], tail, r]]);
    d.sheet(YELLOW, [[top, r, [-2, WING_Y + 1, 0]], [[-2, WING_Y + 1, 0], l, tail]]);
    for (let i = 1; i <= 3; i++) d.dot(i % 2 ? YELLOW : RED, 1.3, [-14 - i * 4, WING_Y - 2 - i, 0]);
  },
  delta(d) {
    const nose = [13, WING_Y, 0];
    const mid = [-6, WING_Y + 1.5, 0];
    d.sheet(0x2f9bff, [[nose, mid, [-11, WING_Y - 1, -19]]]);
    d.sheet(WHITE, [[nose, [-11, WING_Y - 1, 19], mid]]);
    d.box(CHROME, [22, 0.8, 0.8], [2, WING_Y + 0.6, 0]);
  },
  dome(d) {
    const n = 8;
    const at = (i, t) => {
      const a = (i / n) * Math.PI;
      return [t, WING_Y - 6 + Math.sin(a) * 10, -Math.cos(a) * 17];
    };
    for (let i = 0; i < n; i++) {
      d.sheet(i % 2 ? WHITE : 0xff6fa8, [[at(i, 6), at(i + 1, 6), at(i + 1, -8)], [at(i, 6), at(i + 1, -8), at(i, -8)]]);
    }
  },
  biplane(d) {
    for (const y of [WING_Y - 6, WING_Y + 2]) d.box(0x4caf50, [9, 1, 34], [-2, y, 0]);
    for (const z of [-13, 13]) d.box(0xc9a36a, [1.2, 8, 1.2], [-2, WING_Y - 2, z]);
    d.box(RED, [4, 6, 0.8], [-8, WING_Y + 4, 0]);
  },
  bat(d) {
    for (const s of [-1, 1]) {
      const root = [2, WING_Y, 0];
      const p = [[6, WING_Y + 3, 9 * s], [3, WING_Y + 2, 18 * s], [-5, WING_Y, 13 * s], [-3, WING_Y, 9 * s], [-9, WING_Y - 1, 5 * s]];
      for (let i = 0; i < p.length - 1; i++) d.sheet(0x5b3a8c, [[root, p[i], p[i + 1]]]);
    }
  },
  sail(d) {
    for (const s of [-1, 1]) {
      d.sheet(WHITE, [[[7, WING_Y, 0], [1, WING_Y + 3, 24 * s], [-9, WING_Y, 0]]]);
      d.sheet(0x333a48, [[[1, WING_Y + 3, 24 * s], [-6, WING_Y + 5, 29 * s], [-2, WING_Y + 1.8, 14 * s]]]);
    }
    d.cone(0xffa31a, 1.5, 5, [6.5, WING_Y, 0], [0, 0, -Math.PI / 2]);
  },
};

function geometriesFor(THREE, loadout, low) {
  const kind = low ? 'low' : 'high';
  const store = cache[kind];
  const key = `${loadout.char}|${loadout.body}|${loadout.engine}|${loadout.tyre}|${loadout.glider}`;
  let found = store.get(key);
  if (found) {
    store.delete(key); // 移到最後面，代表最近用過
    store.set(key, found);
    return found;
  }
  const paint = builder(THREE, low);
  const detail = builder(THREE, low);
  const glider = builder(THREE, low);
  BODIES[loadout.body](paint, detail);
  detail.box(DARK, [20, 2, 11], [-1, 3.6, 0]); // 底盤大樑
  ENGINES[loadout.engine](detail);
  wheels(detail, loadout.tyre);
  detail.kind = 'fabric';
  CHARS[loadout.char](detail);
  glider.kind = 'fabric';
  for (const s of [-1, 1]) glider.box(METAL, [1, WING_Y - 13, 1], [-6, (WING_Y + 13) / 2 - 1, 7.5 * s], [-0.18 * s, 0, 0]);
  GLIDERS[loadout.glider](glider);
  found = { paint: paint.build(), detail: detail.build(), glider: glider.build() };
  store.set(key, found);
  while (store.size > CACHE_LIMIT[kind]) {
    const [oldest, geo] = store.entries().next().value;
    store.delete(oldest);
    for (const g of Object.values(geo)) g.dispose(); // 還在畫面上的車會自動重傳
  }
  return found;
}

/**
 * 兩支排氣管的火焰：外焰、藍白核心（有馬赫環）、淡淡的熱浪，各是一層錐形，尖端朝後（-x）
 * aLayer 是層別，uv.x 是沿著火焰 0（噴口）到 1（尖端）
 */
function flameGeometry(THREE, low) {
  const [sides, rings] = low ? [4, 2] : [12, 5];
  const pos = [];
  const nor = [];
  const uv = [];
  const layer = [];
  const index = [];
  for (const z of [-5, 5]) {
    for (const [which, radius, length] of [[0, 4.8, 30], [1, 2.6, 19], [2, 7, 38]].slice(0, low ? 2 : 3)) {
      const base = pos.length / 3;
      for (let r = 0; r <= rings; r++) {
        const u = r / rings;
        // 噴口處略收，很快鼓起，之後一路收成一點
        const rad = radius * (0.6 + 0.4 * Math.sin(Math.min(1, u / 0.25) * Math.PI / 2)) * (1 - u) ** 0.7;
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          const [cy, sz] = [Math.cos(a), Math.sin(a)];
          pos.push(-u * length, cy * rad * (r === rings ? 0.05 : 1), z + sz * rad * (r === rings ? 0.05 : 1));
          nor.push(0, cy, sz);
          uv.push(u, i / sides);
          layer.push(which);
        }
      }
      for (let r = 0; r < rings; r++) {
        for (let i = 0; i < sides; i++) {
          const q = base + r * (sides + 1) + i;
          index.push(q, q + 1, q + sides + 1, q + 1, q + sides + 2, q + sides + 1);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layer, 1));
  geo.setIndex(index);
  return geo;
}

const FLAME_VERTEX = `
attribute float aLayer;
uniform float uTime;
varying float vU;
varying float vLayer;
varying float vFacing;
void main() {
  vec3 p = position;
  float u = uv.x;
  // 火焰抖動：越靠近尖端晃得越兇，粗細也跟著忽大忽小
  float wob = sin( uTime * 53.0 + u * 19.0 + p.z * 3.0 ) * 0.5 + sin( uTime * 31.0 - u * 11.0 ) * 0.5;
  p.yz += normal.yz * wob * 0.35 * u + vec2( wob, -wob ) * 0.5 * u * u;
  vec4 mv = modelViewMatrix * vec4( p, 1.0 );
  vec3 n = normalize( normalMatrix * normal );
  vFacing = abs( dot( n, normalize( -mv.xyz ) ) );
  vU = u;
  vLayer = aLayer;
  gl_Position = projectionMatrix * mv;
}`;

// 加色混合：rgb 在 tonemapping 之前可以超過 1，alpha 由著色器自己決定
const FLAME_FRAGMENT = `
uniform float uTime;
uniform float uPower;
uniform float uBurn;
varying float vU;
varying float vLayer;
varying float vFacing;
void main() {
  float u = vU;
  float f = pow( vFacing, 1.8 );
  float flick = 0.85 + 0.15 * sin( uTime * 47.0 + u * 13.0 );
  vec3 col;
  float a;
  if ( vLayer < 0.5 ) {
    // 外焰：橙黃到紅，尖端消失
    col = mix( vec3( 1.0, 0.5, 0.1 ), vec3( 0.9, 0.12, 0.02 ), smoothstep( 0.1, 1.0, u ) );
    a = mix( 0.85, 0.3, f ) * pow( f, 0.4 ) * ( 1.0 - smoothstep( 0.45, 1.0, u ) );
  } else if ( vLayer < 1.5 ) {
    // 核心：噴口是藍白，往後變暖白；馬赫環是沿著火焰一節一節的亮點
    col = mix( vec3( 0.4, 0.65, 1.0 ), vec3( 1.0, 0.8, 0.5 ), smoothstep( 0.1, 0.9, u ) );
    float ring = pow( max( 0.0, sin( u * 30.0 - 0.6 ) ), 4.0 ) * ( 1.0 - u ) * smoothstep( 0.05, 0.2, u );
    col += vec3( 0.4, 0.7, 1.0 ) * ring * 1.2;
    a = f * ( 1.0 - smoothstep( 0.3, 0.95, u ) ) * 0.8 + ring * f * 0.6;
  } else {
    // 熱浪：很淡的一圈，跟著抖動
    col = vec3( 1.0, 0.5, 0.2 ) * 0.5;
    a = f * ( 1.0 - u ) * ( 0.1 + 0.05 * sin( uTime * 23.0 + u * 7.0 ) );
  }
  a *= smoothstep( 0.0, 0.08, u );
  col = pow( col, vec3( 2.0 ) ) * ( 0.9 + 0.35 * uPower ) * flick; // 顏色以畫面上看到的色調來寫，先轉回線性
  a *= uBurn;
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = clamp( a, 0.0, 1.0 );
}`;

/**
 * 噴射火焰每幀的動作：點火時伸出來，熄火時慢慢縮回去而不是突然消失
 * @param {any} root buildKart 回傳的車
 * @param {boolean} boost 有沒有在加速
 * @param {number} power 強弱：迷你 0.55、大加速 1、300cc 1.4
 * @param {number} time 秒
 */
export function animateFlame(root, boost, power, time) {
  const u = root.userData;
  const dt = u.flameTime == null ? 1 / 60 : Math.max(0, Math.min(0.1, time - u.flameTime));
  u.flameTime = time;
  const want = boost ? power : 0;
  u.burn = (u.burn ?? 0) + (want - (u.burn ?? 0)) * Math.min(1, dt * (want > (u.burn ?? 0) ? 14 : 6));
  const { flame } = u;
  flame.visible = u.burn > 0.015;
  if (!flame.visible) return;
  const { uniforms } = flame.material;
  uniforms.uTime.value = time;
  uniforms.uPower.value = power;
  uniforms.uBurn.value = Math.min(1, u.burn / Math.max(0.4, power) * 1.2);
  const size = 0.35 + 0.65 * u.burn;
  flame.scale.set(size * (1 + Math.sin(time * 61) * 0.1 + Math.sin(time * 37) * 0.06), 0.55 + 0.45 * Math.min(1, u.burn), 0.55 + 0.45 * Math.min(1, u.burn));
}

/** 特效用的幾何（所有車共用） */
function effectsFor(THREE, low) {
  const key = `fx|${low}`;
  let found = effects.get(key);
  if (found) return found;
  found = {
    shadow: new THREE.PlaneGeometry(52, 38),
    flame: flameGeometry(THREE, low),
    shield: low ? new THREE.IcosahedronGeometry(27, 1) : new THREE.SphereGeometry(27, 18, 14),
  };
  effects.set(key, found);
  return found;
}

let partsMaterial = null;
/** 零件共用的物理材質：頂點上的 surface 是 [粗糙度, 金屬度]，著色器改用它（每台車共用同一個） */
function surfaceMaterial(THREE) {
  if (partsMaterial) return partsMaterial;
  partsMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  partsMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surface;\nvarying vec2 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurface;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurface.y;');
  };
  partsMaterial.customProgramCacheKey = () => 'kart-surface';
  return partsMaterial;
}

/**
 * 組一台車
 * @param {any} THREE
 * @param {{color:string|number, loadout?:object, quality?:'high'|'mid'|'low', shadowMap?:any}} [o]
 */
export function buildKart(THREE, { color = '#ffffff', loadout, quality = 'high', shadowMap = null } = {}) {
  const low = quality === 'low';
  const geo = geometriesFor(THREE, cleanLoadout(loadout), low);
  const fx = effectsFor(THREE, low);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // 只有車身色的材質每台獨立（斷線時要變半透明）
  // 精細版：車漆是帶透明漆層的物理材質，其他零件依頂點裡的粗糙度與金屬度反射場景的環境圖；手機用簡單的材質
  const paint = low
    ? new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide })
    : new THREE.MeshPhysicalMaterial({ color, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06 });
  const solid = low ? new THREE.MeshLambertMaterial({ vertexColors: true }) : surfaceMaterial(THREE);
  const paintMesh = new THREE.Mesh(geo.paint, paint);
  paintMesh.name = 'kart-paint';
  const detailMesh = new THREE.Mesh(geo.detail, solid);
  detailMesh.name = 'kart-detail';
  const glider = new THREE.Mesh(geo.glider, solid);
  glider.name = 'kart-glider';
  glider.visible = false;
  body.add(paintMesh, detailMesh, glider);

  const shadow = new THREE.Mesh(fx.shadow, new THREE.MeshBasicMaterial({ color: 0x000000, map: shadowMap, transparent: true, opacity: 0.62, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 1;
  shadow.renderOrder = 3;
  root.add(shadow);

  const flame = new THREE.Mesh(fx.flame, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 1 }, uBurn: { value: 0 } },
    vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  flame.position.set(-24, 9, 0);
  flame.renderOrder = 8;
  flame.visible = false;
  body.add(flame);

  const shield = new THREE.Mesh(fx.shield, new THREE.MeshBasicMaterial({ color: 0x78dcff, transparent: true, opacity: 0.22, depthWrite: false }));
  shield.position.y = 14;
  shield.visible = false;
  root.add(shield);

  root.userData = { shadow, body, flame, shield, paint, glider, wheels: [], height: 41 };
  return root;
}
