// 超跑、引擎、輪子和角色的 3D 模型：車身、精細版輪圈和引擎是 Blender 建好的網格（models/*.bin），其他用程式產生的形狀合併
// 車頭朝 +x，y 向上。一台車平常 4 個繪圖呼叫：鑄造車身、其他零件、四個輪子（同一個 InstancedMesh）、影子；精細版多一個玻璃
import { cleanLoadout } from './loadout.js';
import { BODIES, WHEEL } from './car-bodies.js';
import { calipers, TYRES, wheelParts } from './car-wheels.js';
import { ENGINES, exhaust } from './car-engines.js';
import { forgedGeometry } from './forged.js';
import { metalLowMaterial, metalMaterial } from './car-metal.js';

// 同一組配備和畫質共用幾何；dispose 只會釋放顯示卡上的副本，下次畫會自動重傳
// 快取有上限（最久沒用的先丟），選車時怎麼換記憶體都不會一直長；輪子只有 6 種，另外快取
/** low 要放得下 50 台車的比賽；精細版一組約 1 MB，只留常用的 */
export const CACHE_LIMIT = Object.freeze({ low: 64, high: 24 });
const cache = { low: new Map(), high: new Map() };
const wheelCache = new Map();
const effects = new Map(); // 特效幾何依畫質與排氣口間距，種類很少
export const cacheSize = () => ({ low: cache.low.size, high: cache.high.size });

/** 材質類別：[粗糙度, 金屬度, 自發光]；寫進頂點，精細版的一個網格就能有金屬、橡膠、玻璃、燈的差別 */
const SURFACES = {
  metal: [0.3, 0.9, 0],
  chrome: [0.08, 1, 0],
  rubber: [0.9, 0, 0],
  plastic: [0.45, 0, 0],
  carbon: [0.22, 0.35, 0],
  fabric: [0.9, 0, 0],
  skin: [0.6, 0, 0],
  glass: [0.03, 0.85, 0],
  light: [0.2, 0, 0.5],
  lamp: [0.15, 0, 0.9], // 頭燈燈條：冷白、比尾燈亮一點
};
const GLASS = 0x3fe0ff;

/** 收集零件，最後合併成一個幾何。color 給 null 表示用玩家顏色（不寫頂點顏色） */
export function builder(THREE, low) {
  const parts = [];
  const matrix = (pos, rot, scale) => new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
  function add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(matrix(pos, rot, scale));
    if (api.xf) g.applyMatrix4(api.xf);
    parts.push({ g, color, kind: api.kind });
  }
  /** 這件零件的材質：金屬、玻璃看顏色，其他照目前設定的類別 */
  const surfaceOf = ({ color, kind }) => SURFACES[color === METAL ? 'metal' : color === CHROME ? 'chrome' : color === GLASS ? 'glass' : kind];
  const seg = (lo, hi) => (low ? lo : hi);
  const up = new THREE.Vector3(0, 1, 0);
  const api = {
    THREE,
    low,
    /** 之後加的零件預設是什麼材質 */
    kind: 'plastic',
    /** 之後加的零件整組再套一次的變換（角色縮小坐進座艙） */
    xf: null,
    /** 精細版的透明玻璃收集器（車身用） */
    glass: null,
    /** 暫時換材質類別加幾個零件 */
    as(kind, build) {
      const before = api.kind;
      api.kind = kind;
      build();
      api.kind = before;
    },
    box: (c, size, pos, rot) => add(new THREE.BoxGeometry(...size), c, pos, rot),
    /** 圓柱（上半徑、下半徑、高），預設直立 */
    cyl: (c, rt, rb, h, pos, rot, sides, scale) => add(new THREE.CylinderGeometry(rt, rb, h, sides ?? seg(7, 14)), c, pos, rot, scale),
    cone: (c, r, h, pos, rot, sides) => add(new THREE.ConeGeometry(r, h, sides ?? seg(5, 12)), c, pos, rot),
    ball: (c, r, pos, scale, rot) => add(new THREE.SphereGeometry(r, seg(7, 12), seg(4, 9)), c, pos, rot, scale),
    /** 小圓球：眼睛、斑點這類細節，面數更少 */
    dot: (c, r, pos, scale) => add(new THREE.SphereGeometry(r, seg(4, 8), seg(3, 6)), c, pos, undefined, scale),
    ring: (c, r, tube, pos, rot, arc) => add(new THREE.TorusGeometry(r, tube, seg(3, 6), seg(6, 16), arc), c, pos, rot),
    /** 兩點之間的桿子：給 thick 是扁平的板條（寬 w、厚 thick，厚度方向盡量朝 z），否則是半徑 w 的圓管 */
    bar(c, a, b, w, thick) {
      const from = new THREE.Vector3(...a);
      const dir = new THREE.Vector3(...b).sub(from);
      const len = dir.length();
      const mid = from.addScaledVector(dir, 0.5);
      dir.normalize();
      let g;
      if (thick) {
        const z = new THREE.Vector3(0, 0, 1);
        if (Math.abs(dir.z) > 0.95) z.set(0, 1, 0);
        z.addScaledVector(dir, -z.dot(dir)).normalize();
        const y = new THREE.Vector3().crossVectors(z, dir);
        g = new THREE.BoxGeometry(len, w, thick).toNonIndexed();
        g.applyMatrix4(new THREE.Matrix4().makeBasis(dir, y, z));
      } else {
        g = new THREE.CylinderGeometry(w, w, len, seg(4, 8), 1, true).toNonIndexed();
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)));
      }
      add(g, c, mid.toArray());
    },
    /** 沿 x 的管狀曲面：每個切面 [x, y, z, 半寬z, 半高y] 的橢圓，法線照橢圓算才會平滑 */
    tube(c, secs, sides) {
      const pos = [];
      const nor = [];
      const at = (i, j) => {
        const [x, y, z, rz, ry] = secs[i];
        const t = (j / sides) * Math.PI * 2;
        const [cy, cz] = [Math.sin(t), Math.cos(t)];
        const l = Math.hypot(cy / (ry || 1), cz / (rz || 1)) || 1;
        pos.push(x, y + cy * ry, z + cz * rz);
        nor.push(0, cy / (ry || 1) / l, cz / (rz || 1) / l);
      };
      for (let i = 0; i < secs.length - 1; i++) {
        for (let j = 0; j < sides; j++) {
          for (const [ii, jj] of [[i, j], [i + 1, j + 1], [i + 1, j], [i, j], [i, j + 1], [i + 1, j + 1]]) at(ii, jj);
        }
      }
      api.raw(c, pos, nor);
    },
    /** 沿 z 的管狀曲面（尾翼）：每個切面 [x, y, z, 半寬x, 半高y] 的橢圓 */
    sweepZ(c, secs, sides) {
      const pos = [];
      const nor = [];
      const at = (i, j) => {
        const [x, y, z, rx, ry] = secs[i];
        const t = (j / sides) * Math.PI * 2;
        const [cy, cx] = [Math.sin(t), Math.cos(t)];
        const l = Math.hypot(cy / ry, cx / rx) || 1;
        pos.push(x + cx * rx, y + cy * ry, z);
        nor.push(cx / rx / l, cy / ry / l, 0);
      };
      for (let i = 0; i < secs.length - 1; i++) {
        for (let j = 0; j < sides; j++) {
          for (const [ii, jj] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) at(ii, jj);
        }
      }
      api.raw(c, pos, nor);
    },
    /** 繞 z 軸旋轉的曲面：pts 是 [半徑, z] */
    lathe(c, pts, sides) {
      const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), sides);
      add(g, c, [0, 0, 0], [Math.PI / 2, 0, 0]);
    },
    /** 平面外形擠出薄片：pts 是 [u, v]，往本地 +z 擠出 depth；bevel 是圓角大小（精細版才有） */
    shape(c, pts, depth, pos, rot, bevel = 0) {
      const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
      if (!low) {
        const opt = bevel ? { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 } : { depth, bevelEnabled: false, curveSegments: 4 };
        const g = new THREE.ExtrudeGeometry(s, opt);
        if (bevel) g.translate(0, 0, bevel);
        return add(g, c, pos, rot);
      }
      // 手機只畫正面一片，不要側邊
      const g = new THREE.ShapeGeometry(s, 1).toNonIndexed();
      g.translate(0, 0, depth);
      return add(g, c, pos, rot);
    },
    /** 已經算好的三角形（位置、法線） */
    raw(c, pos, nor) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      add(g, c);
    },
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
      let count = 0;
      for (const { g } of parts) count += g.attributes.position.count;
      const pos = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const colored = parts.some((p) => p.color != null);
      const col = colored ? new Float32Array(count * 3) : null;
      // 精細版：粗糙度、金屬度、自發光；手機只留自發光
      const surface = new Float32Array(count * (low ? 1 : 3));
      const tint = new THREE.Color();
      let at = 0;
      for (const { g, color, kind } of parts) {
        const n = g.attributes.position.count;
        pos.set(g.attributes.position.array, at * 3);
        normal.set(g.attributes.normal.array, at * 3);
        if (colored) {
          tint.set(color ?? 0xffffff);
          for (let i = at * 3; i < (at + n) * 3; i += 3) {
            col[i] = tint.r;
            col[i + 1] = tint.g;
            col[i + 2] = tint.b;
          }
        }
        const [rough, metal, glow] = color === null ? [0.3, 0.5, 0] : surfaceOf({ color, kind });
        for (let i = 0; i < n; i++) {
          if (low) surface[at + i] = glow;
          else {
            surface[(at + i) * 3] = rough;
            surface[(at + i) * 3 + 1] = metal;
            surface[(at + i) * 3 + 2] = glow;
          }
        }
        at += n;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      if (colored) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (low) out.setAttribute('glow', new THREE.BufferAttribute(surface, 1));
      else out.setAttribute('surface', new THREE.BufferAttribute(surface, 3));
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

// ---------- 角色 ----------
/** 坐在座艙裡的身體和頭（座椅、方向盤在車身那邊），各角色再加自己的特徵 */
function sitter(d, suit, skin, { head = true, headR = 5.6 } = {}) {
  d.ball(suit, 5, [-4, 13, 0], [0.9, 1.1, 1.05]);
  d.as('skin', () => {
    if (head) d.ball(skin, headR, [-3, 21, 0]);
    if (!d.low) for (const s of [-1, 1]) d.dot(skin, 1.5, [3.9, 14.6, 2.9 * s]); // 雙手握著方向盤（手機看不到）
  });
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
  // 西遊記師徒四人：造型都是照小說裡的描述自己設計的，沒有參考任何既有遊戲的美術
  monk(d) {
    const robe = 0xd9842f; // 赭黃僧袍
    const skin = 0xf0c9a0;
    sitter(d, robe, skin, { headR: 5.4 });
    // 袈裟：左肩往下斜披一條深紅色的布
    d.box(0x9e2b22, [1.3, 11, 2.8], [-6.2, 16.6, 2.6], [0.5, 0, 0.26]);
    d.box(0x9e2b22, [1.3, 2.4, 8.2], [-6.4, 11.8, 0]);
    if (!d.low) {
      // 光頭頂上的三點戒疤
      for (const z of [-1.8, 0, 1.8]) d.dot(0xc1825f, 0.55, [0.6, 25.4, z]);
      // 胸前的念珠
      for (let i = 0; i < 7; i++) {
        const t = (i / 6 - 0.5) * 2.2;
        d.dot(0x6b4a2f, 0.8, [1.6 + Math.cos(t) * 1.1, 17.8 - Math.abs(Math.sin(t)) * 2.4, Math.sin(t) * 4.4]);
      }
    }
    eyes(d, 21.6);
  },
  monkey(d) {
    const fur = 0xb8763f;
    const face = 0xf2d2a8;
    sitter(d, 0xe0c45e, fur, { headR: 5.2 });
    d.as('skin', () => {
      d.ball(face, 3.5, [1.4, 20.6, 0], [1, 0.9, 1]); // 淺色臉盤
      d.ball(face, 1.9, [4, 19.4, 0], [1.1, 0.8, 1]); // 往前凸的嘴吻
    });
    for (const s of [-1, 1]) {
      d.dot(fur, 2.3, [-3.2, 23.8, 4.9 * s], [0.45, 1, 1]); // 招風耳
      if (!d.low) d.dot(face, 1.1, [-2.5, 23.8, 5.3 * s], [0.4, 1, 1]);
    }
    d.ring(YELLOW, 4.9, 0.5, [-3, 22.9, 0], FLAT); // 金箍：貼著額頭繞一圈，不是浮在頭頂
    // 背在身後的棒子：金箍棒，兩頭箍著金環
    d.bar(0xb08a3a, [-11, 8, -6.5], [-11, 26, 6.5], 1.1);
    d.cyl(YELLOW, 1.5, 1.5, 1.6, [-11, 25.2, 6.1], [0.62, 0, 0]);
    d.cyl(YELLOW, 1.5, 1.5, 1.6, [-11, 8.8, -6.1], [0.62, 0, 0]);
    eyes(d, 21.8, 1.8, 4.2); // 眼睛要在淺色臉盤的表面上，太靠後會被臉埋住
  },
  pig(d) {
    const hide = 0xe2a2a6;
    sitter(d, 0x4f6b8a, hide, { headR: 6 });
    d.as('skin', () => d.ball(hide, 2.9, [3.6, 19.8, 0], [0.85, 0.8, 1])); // 豬鼻
    if (!d.low) for (const s of [-1, 1]) d.dot(0x8a5558, 0.65, [5.6, 20, 1.1 * s]);
    for (const s of [-1, 1]) d.box(hide, [1.1, 6.6, 4.8], [-2.4, 23.6, 5.6 * s], [0.26 * s, 0, 0.52]); // 兩片大耳往前垂
    d.box(0x3a5068, [1.3, 2.3, 10.4], [-8, 13.6, 0]); // 腰帶
    // 背在身後的釘耙：一根柄加一排耙齒
    d.bar(0x7a5230, [-11, 9, 6], [-11, 25, -5], 1);
    d.box(METAL, [1.2, 1.4, 9], [-11.4, 25.4, -4.4], [0.2, 0, 0]);
    // 耙齒朝上，才不會被耙頭自己擋住看不見
    if (!d.low) for (let i = 0; i < 5; i++) d.cone(CHROME, 0.8, 2.8, [-11.5, 27.2 - i * 0.38, -8.2 + i * 1.9], [0.2, 0, 0]);
    eyes(d, 22.4, 2.4);
  },
  sand(d) {
    const skin = 0xcfa07a;
    const hair = 0x2e2a2c;
    sitter(d, 0x5a6b55, skin, { headR: 5.6 });
    d.ball(hair, 5.9, [-3.8, 21.2, 0]); // 頭髮
    d.as('skin', () => d.ball(skin, 4.4, [0.3, 21.6, 0], [0.9, 1, 0.95])); // 臉
    d.ball(hair, 3.1, [1.4, 17.8, 0], [0.9, 0.75, 1]); // 絡腮鬍：從下巴往兩頰包上去
    for (const s of [-1, 1]) d.dot(hair, 2.1, [-0.4, 19.8, 3.3 * s], [0.8, 1.15, 0.7]);
    if (!d.low) {
      // 胸前一圈大念珠
      for (let i = 0; i < 9; i++) {
        const t = (i / 8 - 0.5) * Math.PI * 1.15;
        d.dot(0xead9c0, 1.1, [1.2 + Math.cos(t) * 2.1, 15.4, Math.sin(t) * 5.1]);
      }
    }
    eyes(d, 22.3, 1.9, 4.0); // 眼睛要在臉的表面上，太靠後會被臉埋住
  },
};

/** 引擎的代表色（模型裡「烤漆」材質的部分用這個顏色） */
const ENGINE_ACCENT = { v8: 0xd02a20, v10: 0xc43a2a, turbo: 0xb9753a, hybrid: 0x1f4fa8 };

/** 零件的幾何：排氣＋卡鉗＋角色，手機版再加引擎（車身是鑄造的，另外一個網格） */
function geometriesFor(THREE, loadout, low) {
  const kind = low ? 'low' : 'high';
  const store = cache[kind];
  const key = `${loadout.char}|${loadout.body}|${loadout.engine}|${loadout.tyre}`;
  let found = store.get(key);
  if (found) {
    store.delete(key); // 移到最後面，代表最近用過
    store.set(key, found);
    return found;
  }
  const car = BODIES[loadout.body];
  const detail = builder(THREE, low);
  if (low) ENGINES[loadout.engine](detail, car.bay); // 精細版引擎是鑄造網格，另外一個 mesh
  exhaust(detail, car.exhaust, loadout.engine);
  calipers(detail, loadout.tyre);
  detail.kind = 'fabric';
  detail.xf = seated(THREE);
  CHARS[loadout.char](detail);
  found = detail.build();
  store.set(key, found);
  while (store.size > CACHE_LIMIT[kind]) {
    const [oldest, geo] = store.entries().next().value;
    store.delete(oldest);
    geo.dispose(); // 還在畫面上的車會自動重傳
  }
  return found;
}

/** 角色縮到 0.78 倍、往下坐進座艙：肩膀在車門腰線附近，頭從擋風玻璃上緣露出一半（原本的胸口 (-3, 13) 移到 (-2.6, 11.1)） */
const SEAT_SCALE = 0.78;
const seated = (THREE) => new THREE.Matrix4().makeTranslation(-2.6, 11.1, 0)
  .multiply(new THREE.Matrix4().makeScale(SEAT_SCALE, SEAT_SCALE, SEAT_SCALE))
  .multiply(new THREE.Matrix4().makeTranslation(3, -13, 0));

/** 一個輪子的幾何（6 種 × 2 種畫質，不會長大） */
function wheelFor(THREE, tyre, low) {
  const key = `${tyre}|${low}`;
  if (!wheelCache.has(key)) {
    const w = builder(THREE, low);
    wheelParts(w, tyre);
    wheelCache.set(key, w.build());
  }
  return wheelCache.get(key);
}

/** 四個輪子在車上的位置：[x, z, 是否前輪] */
const WHEEL_AT = [[WHEEL.front, 1, true], [WHEEL.front, -1, true], [WHEEL.rear, 1, false], [WHEEL.rear, -1, false]];
const STEER = 0.42; // 方向盤打到底時前輪轉幾度（弧度）

/** 輪子滾動與前輪轉向：spin 是輪子轉過的角度，steer -1～1（正的是往左轉，跟 k.wheel 同向） */
function placeWheels(root) {
  const u = root.userData;
  const { THREE } = u;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  WHEEL_AT.forEach(([x, s, front], i) => {
    // 外側朝 +z 的幾何，左邊的輪子轉半圈；滾動方向跟著反過來
    e.set(0, (s > 0 ? 0 : Math.PI) - (front ? u.steer * STEER : 0), s > 0 ? -u.spin : u.spin, 'YXZ');
    m.compose(new THREE.Vector3(x, WHEEL.r, s * WHEEL.z), q.setFromEuler(e), one);
    u.wheels.setMatrixAt(i, m);
    u.rims?.setMatrixAt(i, m);
  });
  u.wheels.instanceMatrix.needsUpdate = true;
  if (u.rims) u.rims.instanceMatrix.needsUpdate = true;
}

/**
 * 每幀轉輪子：速度換成滾動角度，前輪轉向慢慢跟上
 * @param {any} root buildKart 回傳的車
 * @param {number} speed 車速（每秒）
 * @param {number} steer 轉向 -1～1
 * @param {number} time 秒
 */
export function rollWheels(root, speed, steer, time) {
  const u = root.userData;
  const dt = u.wheelTime == null ? 1 / 60 : Math.max(0, Math.min(0.1, time - u.wheelTime));
  u.wheelTime = time;
  u.spin = (u.spin + (speed * dt) / WHEEL.r) % (Math.PI * 2);
  u.steer += (Math.max(-1, Math.min(1, steer || 0)) - u.steer) * Math.min(1, dt * 12);
  placeWheels(root);
}

/**
 * 排氣管的火焰（zs 是每一道火焰的左右位置）：外焰、藍白核心（有馬赫環）、淡淡的熱浪，各是一層錐形，尖端朝後（-x）
 * aLayer 是層別，uv.x 是沿著火焰 0（噴口）到 1（尖端）
 */
function flameGeometry(THREE, low, zs) {
  const [sides, rings] = low ? [4, 2] : [10, 4];
  const pos = [];
  const nor = [];
  const uv = [];
  const layer = [];
  const index = [];
  for (const z of zs) {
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

/** 特效用的幾何（同畫質、同排氣口間距的車共用） */
function effectsFor(THREE, low, zs) {
  const key = `fx|${low}|${zs}`;
  let found = effects.get(key);
  if (found) return found;
  found = {
    shadow: new THREE.PlaneGeometry(60, 32),
    flame: flameGeometry(THREE, low, zs),
    shield: low ? new THREE.IcosahedronGeometry(27, 1) : new THREE.SphereGeometry(27, 18, 14),
  };
  effects.set(key, found);
  return found;
}

let partsMaterial = null;
let lowMaterial = null;
/** 零件共用的物理材質：頂點上的 surface 是 [粗糙度, 金屬度, 自發光]，著色器改用它（每台車共用同一個） */
function surfaceMaterial(THREE) {
  if (partsMaterial) return partsMaterial;
  partsMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  partsMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurface;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurface.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vSurface.z;');
  };
  partsMaterial.customProgramCacheKey = () => 'kart-surface';
  return partsMaterial;
}

let windowMaterial = null;
/** 玻璃：所有車共用，深色半透明、反射環境 */
function glassMaterial(THREE) {
  windowMaterial ??= new THREE.MeshPhysicalMaterial({
    color: 0x1a222c, transparent: true, opacity: 0.38, roughness: 0.03, metalness: 0.1,
    envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false,
  });
  return windowMaterial;
}

/** 手機的零件材質：Lambert，只多一個自發光（尾燈、頭燈晚上看得清楚） */
function glowMaterial(THREE) {
  if (lowMaterial) return lowMaterial;
  lowMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  lowMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  lowMaterial.customProgramCacheKey = () => 'kart-glow';
  return lowMaterial;
}

/**
 * 組一台車
 * @param {any} THREE
 * @param {{color:string|number, loadout?:object, quality?:'high'|'mid'|'low', shadowMap?:any}} [o]
 */
export function buildKart(THREE, { color = '#ffffff', loadout, quality = 'high', shadowMap = null } = {}) {
  const low = quality === 'low';
  const clean = cleanLoadout(loadout);
  const car = BODIES[clean.body];
  const detailGeo = geometriesFor(THREE, clean, low);
  // 火焰對準排氣口：中央排氣一道、左右排氣各一道（成對的尾管取中間）
  const tips = car.exhaust.tips;
  const zs = car.exhaust.center ? [0] : [-1, 1].map((s) => {
    const side = tips.filter((t) => t[2] * s > 0);
    return Math.round((side.reduce((a, t) => a + t[2], 0) / side.length) * 10) / 10;
  });
  const fx = effectsFor(THREE, low, zs);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // 車身：鑄造網格＋依材質編號分色的金屬材質，每台獨立（玩家顏色、斷線時要變半透明）
  // 玩家顏色偏亮，金屬烤漆在陽光下會泛白，用深一點、飽和一點的同色
  const deep = new THREE.Color(color);
  const { h, s, l } = deep.getHSL({}, THREE.SRGBColorSpace);
  if (s > 0.15) deep.setHSL(h, Math.min(1, s * 1.1), l * 0.82, THREE.SRGBColorSpace);
  const paint = low ? metalLowMaterial(THREE, deep) : metalMaterial(THREE, deep);
  const solid = low ? glowMaterial(THREE) : surfaceMaterial(THREE);
  const paintMesh = new THREE.Mesh(forgedGeometry(THREE, quality, clean.body), paint);
  paintMesh.name = 'kart-paint';
  const detailMesh = new THREE.Mesh(detailGeo, solid);
  detailMesh.name = 'kart-detail';
  // 四個輪子共用一個幾何、一次畫完；位置每幀由 rollWheels 更新
  // 精細版：模型檔裡的鍛造輪胎（胎面花紋是真的溝，半徑跟 WHEEL.r 一樣）；手機版維持 car-wheels.js 的簡化輪子
  const wheels = low
    ? new THREE.InstancedMesh(wheelFor(THREE, clean.tyre, low), solid, 4)
    : new THREE.InstancedMesh(forgedGeometry(THREE, quality, `tyre-${clean.tyre}`), metalMaterial(THREE, 0x1c1c1f), 4);
  wheels.name = 'kart-wheels';
  body.add(paintMesh, detailMesh, wheels);
  // 精細版：一體鍛造的輪圈（四輪共用、跟著輪胎轉）和鑄鐵鑄鋁引擎
  let rims = null;
  if (!low) {
    rims = new THREE.InstancedMesh(forgedGeometry(THREE, quality, `rim-${clean.tyre}`), metalMaterial(THREE, new THREE.Color(TYRES[clean.tyre].color)), 4);
    rims.name = 'kart-rims';
    const engine = new THREE.Mesh(forgedGeometry(THREE, quality, `eng-${clean.engine}`), metalMaterial(THREE, new THREE.Color(ENGINE_ACCENT[clean.engine] ?? 0x8b929c)));
    engine.name = 'kart-engine';
    // 引擎是照標準引擎室（長 10.8、半寬 7.2）建的，搬到這台車的引擎室
    const { x0, x1, w, y } = car.bay;
    engine.position.set((x0 + x1) / 2, y, 0);
    engine.scale.set((x1 - x0) / 10.8, 1, w / 7.2);
    body.add(rims, engine);
  }
  // 精細版：擋風玻璃、引擎室玻璃蓋、燈罩合成一個半透明網格（深色、高反射、不寫深度）
  if (!low) {
    const glass = new THREE.Mesh(forgedGeometry(THREE, quality, `${clean.body}-glass`), glassMaterial(THREE));
    glass.name = 'kart-glass';
    glass.renderOrder = 2;
    body.add(glass);
  }

  const shadow = new THREE.Mesh(fx.shadow, new THREE.MeshBasicMaterial({ color: 0x000000, map: shadowMap, transparent: true, opacity: 0.5, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 1;
  shadow.renderOrder = 3;
  root.add(shadow);

  const flame = new THREE.Mesh(fx.flame, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 1 }, uBurn: { value: 0 } },
    vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const back = Math.min(...tips.map((t) => t[0]));
  flame.position.set(back - 0.4, tips.reduce((a, t) => a + t[1], 0) / tips.length, 0);
  flame.renderOrder = 8;
  flame.visible = false;
  body.add(flame);

  const shield = new THREE.Mesh(fx.shield, new THREE.MeshBasicMaterial({ color: 0x78dcff, transparent: true, opacity: 0.22, depthWrite: false }));
  shield.position.y = 14;
  shield.visible = false;
  root.add(shield);

  root.userData = {
    THREE, shadow, body, flame, shield, paint, wheels, rims, tyre: clean.tyre, spin: 0, steer: 0, height: 34,
    exhaust: tips.map(([x, y, z]) => ({ x, y, z })),
  };
  placeWheels(root);
  return root;
}
