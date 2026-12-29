// 道具的 3D 造型：陷阱、飛行道具、星幣，還有跟著車子跑的特效
// 改版後加入 shade 漸層、更細緻的細節，造型品質拉到和角色、場景一樣的水準
import { mergeParts } from './models.js';

/** 精細版用標準 PBR（surface 是 roughness、metalness），手機用便宜的 Lambert */
const lit = (THREE, extra = {}, pbr = true, surface = { roughness: 0.6, metalness: 0 }) => (pbr
  ? new THREE.MeshStandardMaterial({ vertexColors: true, ...surface, ...extra })
  : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));

// ========== 地上的陷阱：泡泡糖、冰霜地塊 ==========

/** 泡泡糖陷阱：中央一灘實心的糖漿團塊（用壓扁的球堆疊），邊緣拉出糖絲，散落糖珠，浮起泡泡 */
export function trapModels(THREE, pbr = true) {
  const gumParts = [];
  const pink = 0xff6fcf;
  const darkPink = 0xd94aa8;
  const lightPink = 0xffb0e0;

  // 中央的糖漿團塊：用壓扁的球堆疊成不規則的實心灘（比原本多幾塊凸起）
  // 主體大團
  gumParts.push({
    geo: new THREE.SphereGeometry(10, 12, 8),
    at: [0, 1.6, 0],
    scale: [1.1, 0.36, 1.1],
    color: pink,
    shade: (x, y, z) => {
      const dist = Math.hypot(x, z) / 11;
      return 1.15 - dist * 0.3;
    },
  });
  // 邊緣凸起的小團，讓邊緣不規則
  const lumps = [
    { x: 7, z: 3, s: 4.2 },
    { x: -6, z: 5, s: 3.8 },
    { x: -4, z: -7, s: 4 },
    { x: 5, z: -5, s: 3.5 },
  ];
  for (const lump of lumps) {
    gumParts.push({
      geo: new THREE.SphereGeometry(lump.s, 8, 6),
      at: [lump.x, 1.2, lump.z],
      scale: [1, 0.4, 1],
      color: pink,
      shade: (x, y, z) => 1.0 - Math.abs(x - lump.x) * 0.02,
    });
  }

  // 從邊緣拉出的糖絲：長短不一
  const strands = [
    { a: 0.3, len: 5, thick: 0.5 },
    { a: 1.6, len: 6, thick: 0.4 },
    { a: 3.0, len: 4, thick: 0.5 },
    { a: 4.2, len: 5.5, thick: 0.4 },
    { a: 5.4, len: 3.5, thick: 0.45 },
  ];
  for (let si = 0; si < strands.length; si++) {
    const s = strands[si];
    const startR = 9;
    const sx = Math.cos(s.a) * startR;
    const sz = Math.sin(s.a) * startR;
    const ex = Math.cos(s.a) * (startR + s.len);
    const ez = Math.sin(s.a) * (startR + s.len);
    gumParts.push({
      geo: new THREE.CylinderGeometry(s.thick * 0.25, s.thick, s.len, 4),
      at: [(sx + ex) / 2, 1.2, (sz + ez) / 2],
      rot: [0, -s.a + Math.PI / 2, Math.PI / 2 + Math.sin(si * 1.5) * 0.12],
      color: darkPink,
      shade: () => 0.9,
    });
  }

  // 散落的小糖珠：顏色用索引決定，不用 Math.random
  const beadPositions = [
    { x: 10, z: 5 }, { x: -9, z: 7 }, { x: -10, z: -3 },
    { x: 7, z: -8 }, { x: -2, z: 10 },
  ];
  for (let bi = 0; bi < beadPositions.length; bi++) {
    const b = beadPositions[bi];
    const size = 0.7 + Math.sin(bi * 2.3) * 0.25;
    gumParts.push({
      geo: new THREE.SphereGeometry(size, 5, 4),
      at: [b.x, size * 0.5 + 0.3, b.z],
      color: bi % 2 === 0 ? pink : darkPink,
      shade: () => 0.95 + Math.sin(bi * 1.7) * 0.06,
    });
  }

  // 浮起的泡泡
  const bubbles = [
    { x: 3, z: 2, r: 1.9, y: 4.0 },
    { x: -4, z: 4, r: 1.5, y: 2.8 },
    { x: 1, z: -5, r: 1.2, y: 2.3 },
  ];
  for (const bu of bubbles) {
    gumParts.push({
      geo: new THREE.SphereGeometry(bu.r, 8, 6),
      at: [bu.x, bu.y, bu.z],
      color: lightPink,
      shade: (x, y, z) => {
        const ny = (y - bu.y) / bu.r;
        return 0.8 + Math.abs(ny) * 0.3;
      },
    });
  }

  // 冰霜地塊：用實心圓柱做冰面，冰晶用錐形叢狀排列，不規則傾斜
  const iceParts = [];
  const iceBlue = 0xbdf1ff;
  const iceWhite = 0xffffff;
  const iceDark = 0x8fdcff;

  // 實心冰面：用圓柱，不會有空心問題
  iceParts.push({
    geo: new THREE.CylinderGeometry(26, 27, 1.4, 16),
    at: [0, 0.9, 0],
    color: iceBlue,
    shade: (x, y, z) => {
      const dist = Math.hypot(x, z) / 27;
      return 1.1 - dist * 0.25;
    },
  });

  // 冰晶叢：三到四叢，位置不對稱，每叢高矮與傾角都不同
  const crystalGroups = [
    { cx: 17, cz: 4, crystals: [{ h: 9, tilt: 0.25 }, { h: 6, tilt: -0.3 }, { h: 7.5, tilt: 0.15 }] },
    { cx: -11, cz: 15, crystals: [{ h: 11, tilt: 0.2 }, { h: 7, tilt: -0.25 }, { h: 8, tilt: 0.35 }] },
    { cx: -8, cz: -16, crystals: [{ h: 8, tilt: -0.2 }, { h: 10, tilt: 0.3 }, { h: 6, tilt: -0.15 }, { h: 7, tilt: 0.1 }] },
    { cx: 14, cz: -10, crystals: [{ h: 9.5, tilt: 0.28 }, { h: 6.5, tilt: -0.18 }] },
  ];
  for (const grp of crystalGroups) {
    for (let ci = 0; ci < grp.crystals.length; ci++) {
      const c = grp.crystals[ci];
      const offset = (ci - grp.crystals.length / 2) * 3;
      iceParts.push({
        geo: new THREE.ConeGeometry(2.4 + Math.sin(ci * 1.5) * 0.4, c.h, 4),
        at: [grp.cx + offset * 0.8, c.h / 2 + 1.2, grp.cz + offset * 0.5],
        rot: [c.tilt, ci * 0.7, Math.sin(ci * 2.1) * 0.2],
        color: ci % 2 === 0 ? iceWhite : iceDark,
        shade: (x, y, z) => 0.8 + (y / (c.h / 2 + 1.2)) * 0.3,
      });
    }
  }

  // 冰面上的碎冰片
  const shards = [
    { x: 5, z: 10, r: 2.2 },
    { x: -14, z: -3, r: 1.8 },
    { x: 9, z: -13, r: 2.0 },
  ];
  for (let si = 0; si < shards.length; si++) {
    const sh = shards[si];
    iceParts.push({
      geo: new THREE.CylinderGeometry(sh.r * 0.7, sh.r, 0.5, 5),
      at: [sh.x, 1.0, sh.z],
      rot: [Math.sin(si * 1.2) * 0.1, si * 0.8, Math.cos(si * 1.8) * 0.08],
      color: iceBlue,
      shade: () => 1.0,
    });
  }

  return {
    gum: { geo: mergeParts(THREE, gumParts), mat: lit(THREE, { emissive: 0x551133 }, pbr, { roughness: 0.22, metalness: 0 }) },
    frost: { geo: mergeParts(THREE, iceParts), mat: lit(THREE, { emissive: 0x1c4a5c, transparent: true, opacity: 0.88 }, pbr, { roughness: 0.12, metalness: 0 }) },
  };
}

// ========== 飛行道具：電球、彈力珠、飛盤、彗星 ==========

/** 會飛的道具：電球、彈力珠、飛盤、彗星 */
export function flyingModels(THREE, pbr = true) {
  const glow = () => new THREE.MeshBasicMaterial({ vertexColors: true });

  // 追蹤電球：多面體核心加三個不同的環，放電效果用小球代替尖刺避免破圖感
  const orbParts = [];
  const orbPurple = 0xd9b3ff;
  const orbBright = 0x9a4bff;
  const orbGlow = 0xe8d0ff;

  // 多面體核心
  orbParts.push({
    geo: new THREE.IcosahedronGeometry(6, 1),
    color: orbPurple,
    shade: (x, y, z) => 1.1 - Math.abs(y) * 0.025,
  });

  // 三個不同的環
  const rings = [
    { r: 9, tube: 0.9, rot: [0.5, 0, 0] },
    { r: 10, tube: 0.65, rot: [1.8, 0.5, 0] },
    { r: 8, tube: 0.5, rot: [1.0, -0.3, 0.7] },
  ];
  for (const ring of rings) {
    orbParts.push({
      geo: new THREE.TorusGeometry(ring.r, ring.tube, 6, 18),
      rot: ring.rot,
      color: orbBright,
      shade: () => 1.05,
    });
  }

  // 放電效果：用小球串代替尖刺，看起來像電弧
  const sparkDirs = [
    [1, 0.2, 0.1], [-0.7, 0.4, 0.5], [0.2, -0.9, 0.2], [-0.3, 0.1, 0.9], [0.4, 0.7, -0.5],
  ];
  for (let spi = 0; spi < sparkDirs.length; spi++) {
    const [dx, dy, dz] = sparkDirs[spi];
    const len = Math.hypot(dx, dy, dz);
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;
    // 兩顆小球組成電弧
    for (let j = 0; j < 2; j++) {
      const dist = 7 + j * 2.5;
      orbParts.push({
        geo: new THREE.SphereGeometry(0.75 - j * 0.2, 5, 4),
        at: [nx * dist, ny * dist, nz * dist],
        color: orbGlow,
        shade: () => 1.2,
      });
    }
  }

  // 玻璃彈珠：漩渦花紋是重點，不加外殼
  const marbleParts = [];
  const marbleColors = [0x3d6bff, 0xffffff, 0x9a5bff, 0x35d3ff];

  // 內部發光核心（較小，不遮住花紋）
  marbleParts.push({
    geo: new THREE.SphereGeometry(2.5, 8, 6),
    color: 0xffffff,
    shade: () => 1.2,
  });

  // 漩渦花瓣：八瓣，寬窄有變化，這是造型的重點
  const petalWidths = [0.95, 1.1, 0.88, 1.12, 0.92, 1.08, 0.9, 1.05];
  for (let i = 0; i < 8; i++) {
    const baseAngle = (i / 8) * Math.PI * 2;
    const width = (Math.PI / 4) * petalWidths[i];
    marbleParts.push({
      geo: new THREE.SphereGeometry(8, 4, 10, baseAngle, width),
      rot: [0.5, 0, 0.4],
      color: marbleColors[i % 4],
      shade: (x, y, z) => {
        const dist = Math.hypot(x, y, z) / 8;
        return 0.9 + dist * 0.2;
      },
    });
  }

  // 迴旋飛盤：已通過，不改動
  const discParts = [];
  const discOrange = 0xffb02e;
  const discRed = 0xff5a3c;
  const discWhite = 0xffffff;
  const discDark = 0xcc4020;

  const discProfile = [
    [0, 0], [3, 0.4], [8, 0.9], [10, 0.5],
    [10, -0.5], [8, -0.9], [3, -0.4], [0, 0],
  ];
  discParts.push({
    geo: new THREE.LatheGeometry(discProfile.map(([r, y]) => new THREE.Vector2(r, y)), 20),
    color: discOrange,
    shade: (x, y, z) => {
      const dist = Math.hypot(x, z) / 10;
      return 1.05 - dist * 0.15 + y * 0.1;
    },
  });
  discParts.push({
    geo: new THREE.TorusGeometry(11.5, 1.2, 6, 24),
    rot: [Math.PI / 2, 0, 0],
    color: discRed,
    shade: () => 0.95,
  });
  discParts.push({
    geo: new THREE.CylinderGeometry(2, 2.5, 2.5, 8),
    color: discDark,
    shade: (x, y) => 0.9 + y * 0.08,
  });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    discParts.push({
      geo: new THREE.BoxGeometry(5, 0.4, 1.5),
      at: [Math.cos(a) * 6, 0.6, Math.sin(a) * 6],
      rot: [0, -a, 0.1],
      color: discWhite,
      shade: () => 1.0,
    });
  }

  // 彗星追兵：發亮的核心、多層尾焰有漸層，尾巴朝 -x
  const cometParts = [];
  const cometCore = 0xfff1c2;
  const cometFlame1 = 0x6fd8ff;
  const cometFlame2 = 0xb79bff;
  const cometFlame3 = 0xffa060;
  const cometRock = 0x7a6a5a;

  // 發光核心：用原本的 Icosahedron
  cometParts.push({
    geo: new THREE.IcosahedronGeometry(7, 1),
    color: cometCore,
    shade: () => 1.3,
  });

  // 主尾焰：長而漸層（靠近核心亮、尾端暗）
  cometParts.push({
    geo: new THREE.ConeGeometry(7.5, 38, 8),
    at: [-22, 0, 0],
    rot: [0, 0, Math.PI / 2],
    color: cometFlame1,
    shade: (x, y, z) => {
      const progress = Math.max(0, (-x - 3) / 38);
      return 1.25 - progress * 0.7;
    },
  });

  // 副尾焰
  const subFlames = [
    { len: 26, r: 4, offY: 5, offZ: 2, color: cometFlame2 },
    { len: 22, r: 3.5, offY: -4, offZ: -4, color: cometFlame3 },
    { len: 18, r: 3, offY: 2, offZ: -6, color: cometFlame2 },
  ];
  for (const f of subFlames) {
    cometParts.push({
      geo: new THREE.ConeGeometry(f.r, f.len, 6),
      at: [-f.len / 2 - 5, f.offY, f.offZ],
      rot: [0, 0, Math.PI / 2],
      color: f.color,
      shade: (x, y, z) => {
        const progress = Math.max(0, (-x - 5) / f.len);
        return 1.2 - progress * 0.6;
      },
    });
  }

  // 碎石
  const debris = [
    { x: -34, y: 2, z: 3, r: 1.8 },
    { x: -30, y: -3, z: -4, r: 1.4 },
    { x: -37, y: 0, z: -2, r: 1.6 },
  ];
  for (const d of debris) {
    cometParts.push({
      geo: new THREE.IcosahedronGeometry(d.r, 0),
      at: [d.x, d.y, d.z],
      color: cometRock,
      shade: () => 0.65,
    });
  }

  return {
    orb: { geo: mergeParts(THREE, orbParts), mat: glow() },
    marble: { geo: mergeParts(THREE, marbleParts), mat: lit(THREE, { emissive: 0x141a4a }, pbr, { roughness: 0.06, metalness: 0.1 }) },
    disc: { geo: mergeParts(THREE, discParts), mat: lit(THREE, { emissive: 0x4a2208 }, pbr, { roughness: 0.38, metalness: 0 }) },
    comet: { geo: mergeParts(THREE, cometParts), mat: glow() },
  };
}

// ========== 能量晶片和特效道具：星幣、領航機、雷雨雲 ==========

/** 能量晶片，以及領航機、雨雲（跟在車子上方） */
export function effectModels(THREE, pbr = true) {
  // 能量晶片：有倒角的六角盤、電路板直角走線、角落防呆缺口
  const flat = [Math.PI / 2, 0, 0];
  const coinParts = [];
  const coinGreen = 0x35f0c0;
  const coinDark = 0x0a2a3a;
  const coinYellow = 0xf4ff8a;
  const coinEdge = 0x28c8a0;

  // 六角盤主體：用兩層模擬倒角效果（上層稍小）
  coinParts.push({
    geo: new THREE.CylinderGeometry(7.3, 7.3, 1.2, 6),
    rot: flat,
    color: coinGreen,
    shade: (x, y, z) => 1.1 - Math.hypot(x, y) * 0.015,
  });
  // 倒角邊框（稍大、較薄）
  coinParts.push({
    geo: new THREE.CylinderGeometry(8, 7.5, 0.6, 6),
    at: [0, 0, 0.9],
    rot: flat,
    color: coinEdge,
    shade: () => 0.92,
  });
  coinParts.push({
    geo: new THREE.CylinderGeometry(7.5, 8, 0.6, 6),
    at: [0, 0, -0.9],
    rot: flat,
    color: coinEdge,
    shade: () => 0.92,
  });

  // 中央深色區域（凹陷感）
  coinParts.push({
    geo: new THREE.CylinderGeometry(5.5, 5.5, 1.4, 6),
    rot: flat,
    color: coinDark,
    shade: () => 0.75,
  });

  // 電路板走線（兩面，直角折線風格，像 PCB）
  for (const side of [-1, 1]) {
    const zOff = 1.3 * side;
    // 中央水平主線
    coinParts.push({
      geo: new THREE.BoxGeometry(6, 0.9, 0.5),
      at: [0, 0, zOff],
      color: coinYellow,
      shade: () => 1.12,
    });
    // 上方垂直線（從中央往上）
    coinParts.push({
      geo: new THREE.BoxGeometry(0.9, 3.5, 0.5),
      at: [0, 2.2, zOff],
      color: coinYellow,
      shade: () => 1.1,
    });
    // 右上角水平折線
    coinParts.push({
      geo: new THREE.BoxGeometry(2.5, 0.9, 0.5),
      at: [1.7, 4, zOff],
      color: coinYellow,
      shade: () => 1.08,
    });
    // 左下角 L 形走線
    coinParts.push({
      geo: new THREE.BoxGeometry(0.9, 2.5, 0.5),
      at: [-2.5, -1.7, zOff],
      color: coinYellow,
      shade: () => 1.08,
    });
    coinParts.push({
      geo: new THREE.BoxGeometry(2.2, 0.9, 0.5),
      at: [-3.6, -3, zOff],
      color: coinYellow,
      shade: () => 1.06,
    });
    // 右側垂直短線
    coinParts.push({
      geo: new THREE.BoxGeometry(0.9, 2, 0.5),
      at: [2.5, -1.5, zOff],
      color: coinYellow,
      shade: () => 1.08,
    });
    // 連接點（小方塊模擬焊點）
    const pads = [[0, 4], [3, 4], [-2.5, 0], [2.5, 0], [-4.7, -3], [2.5, -2.5]];
    for (const [px, py] of pads) {
      coinParts.push({
        geo: new THREE.BoxGeometry(1.1, 1.1, 0.6),
        at: [px, py, zOff],
        color: coinYellow,
        shade: () => 1.15,
      });
    }
  }

  // 角落防呆缺口（像晶片的缺角）
  coinParts.push({
    geo: new THREE.BoxGeometry(2.5, 2.5, 3),
    at: [6, 3.5, 0],
    rot: [0, 0, Math.PI / 6],
    color: 0x000510,
    shade: () => 0.15,
  });

  // 自動領航機：已通過，不改動
  const droneParts = [];
  const droneBody = 0x4a5a8c;
  const droneBright = 0x7af0ff;
  const droneYellow = 0xffe066;
  const droneDark = 0x2a3a5c;

  droneParts.push({
    geo: new THREE.SphereGeometry(7, 12, 10),
    scale: [1.2, 0.5, 0.9],
    at: [0, 2, 0],
    color: droneBody,
    shade: (x, y, z) => 0.9 + y * 0.08,
  });
  droneParts.push({
    geo: new THREE.SphereGeometry(2.5, 10, 8),
    at: [0, 4, 0],
    color: droneBright,
    shade: () => 1.3,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const ax = Math.cos(a) * 10;
    const az = Math.sin(a) * 10;
    droneParts.push({
      geo: new THREE.BoxGeometry(8, 1, 1.2),
      at: [Math.cos(a) * 5, 1.5, Math.sin(a) * 5],
      rot: [0, -a, 0],
      color: droneDark,
      shade: () => 0.85,
    });
    droneParts.push({
      geo: new THREE.TorusGeometry(3.5, 0.5, 5, 12),
      at: [ax, 2, az],
      rot: [Math.PI / 2, 0, 0],
      color: droneBody,
      shade: () => 0.95,
    });
    droneParts.push({
      geo: new THREE.CylinderGeometry(0.8, 0.8, 1, 6),
      at: [ax, 2.5, az],
      color: droneYellow,
      shade: () => 1.1,
    });
  }
  for (const side of [-1, 1]) {
    droneParts.push({
      geo: new THREE.BoxGeometry(0.6, 2.5, 6),
      at: [side * 4, -1, 0],
      color: droneDark,
      shade: () => 0.8,
    });
    droneParts.push({
      geo: new THREE.SphereGeometry(0.8, 6, 5),
      at: [side * 4, -2.2, 2.5],
      color: droneDark,
      shade: () => 0.75,
    });
    droneParts.push({
      geo: new THREE.SphereGeometry(0.8, 6, 5),
      at: [side * 4, -2.2, -2.5],
      color: droneDark,
      shade: () => 0.75,
    });
  }

  // 雷雨雲：多層次雲團、shade 讓雲頂亮雲底暗、雨絲加密且長短不一、兩道閃電
  const cloudParts = [];
  const cloudDark = 0x4b536b;
  const cloudMid = 0x59627c;
  const cloudLight = 0x6a748f;
  const rainColor = 0x9fd0ff;
  const lightningColor = 0xffe54a;

  // 多層次雲團：八顆球，有高低層次
  const cloudBalls = [
    { x: 0, y: 3, z: 0, r: 7.5, color: cloudMid },
    { x: -8, y: 1, z: 2, r: 5.5, color: cloudDark },
    { x: 8, y: 1, z: -1, r: 6, color: cloudDark },
    { x: 3, y: 0, z: 6, r: 5, color: cloudLight },
    { x: -4, y: 0, z: -6, r: 5, color: cloudLight },
    { x: -3, y: 5, z: 1, r: 4.5, color: cloudLight },
    { x: 5, y: 4, z: 2, r: 4, color: cloudLight },
    { x: -6, y: 3, z: -3, r: 4, color: cloudMid },
  ];
  for (const cb of cloudBalls) {
    cloudParts.push({
      geo: new THREE.SphereGeometry(cb.r, 9, 7),
      at: [cb.x, cb.y, cb.z],
      color: cb.color,
      shade: (x, y, z) => {
        const normalY = (y - cb.y) / cb.r;
        return 0.7 + normalY * 0.4;
      },
    });
  }
  // 雨絲：加密到 14 條，長短不一
  const rainCount = 14;
  for (let i = 0; i < rainCount; i++) {
    const rx = ((i * 37) % 25) - 12;
    const rz = ((i * 53) % 21) - 10;
    const ry = -12 - ((i * 17) % 8);
    const rlen = 7 + ((i * 11) % 5);
    cloudParts.push({
      geo: new THREE.BoxGeometry(0.4, rlen, 0.4),
      at: [rx, ry, rz],
      color: rainColor,
      shade: (x, y, z) => 0.8 + (y + 15) * 0.02,
    });
  }
  // 兩道閃電
  const lightning = [
    { x: 4, segments: [[0, -6], [2, -10], [-1, -15], [1.5, -20]] },
    { x: -5, segments: [[0, -7], [-1.5, -11], [1, -14], [-0.5, -18]] },
  ];
  for (const lt of lightning) {
    for (let i = 0; i < lt.segments.length - 1; i++) {
      const [x1, y1] = lt.segments[i];
      const [x2, y2] = lt.segments[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      const angle = Math.atan2(x2 - x1, y2 - y1);
      cloudParts.push({
        geo: new THREE.BoxGeometry(1.8, len + 0.5, 1),
        at: [lt.x + (x1 + x2) / 2, (y1 + y2) / 2, 0],
        rot: [0, 0, -angle],
        color: lightningColor,
        shade: () => 1.2,
      });
    }
  }

  return {
    coin: { geo: mergeParts(THREE, coinParts), mat: lit(THREE, { emissive: 0x0c4a40 }, pbr, { roughness: 0.3, metalness: 0.55 }) },
    drone: { name: 'drone', geo: mergeParts(THREE, droneParts), mat: lit(THREE, { emissive: 0x18283c }, pbr, { roughness: 0.4, metalness: 0.6 }) },
    cloud: { name: 'cloud', geo: mergeParts(THREE, cloudParts), mat: lit(THREE, { emissive: 0x141a2a }, pbr, { roughness: 0.95, metalness: 0 }) },
  };
}
