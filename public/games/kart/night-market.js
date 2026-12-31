// 「巨人的夜市」：霓虹高架取樣點 950～1300 這一段的樣板（docs/CARTOON-STYLE.md）。
// 坡頂一塊跨路大招牌，過了坡頂往下衝，兩側是往外斜的深紫牆面，上面有粗發光折線與大箭頭，
// 牆在坡底結束，打開成夜市廣場：路是高架，兩側各有一塊和路面差不多高的深紫平台，巨大的攤子站在上面，金魚飄在路上方。
// 顏色只有深紫底（0x2a1458、0x4a22a0）、黃、桃紅、青與白。
// 模型（models/nightmarket.bin，tools/blender）沒載到時，nightMarketReady 回傳 false，
// 路面、護欄、兩旁的城市全部維持原本的樣子；這裡沒有任何程式拼的備用造型。
// 本檔只 import 底層小檔（terrain、parts、models、scenery-models），road.js、city.js、streets.js 可以放心 import 這裡的判斷函式。
import { barriers, groundHeight, lerp, smooth, trackInfo } from './terrain.js';
import { PAD } from './tracks.js';
import { glowing, instances } from './parts.js';
import { mergeParts } from './models.js';
import { sceneryKit } from './scenery-models.js';

/** 這一段的範圍與各個區塊（都是取樣點編號）：坡頂在控制點 22 附近 */
export const NM = Object.freeze({ from: 950, to: 1300, crest: 1032, wallFrom: 1030, wallTo: 1118, plazaFrom: 1114, plazaTo: 1240 });

/** 顏色只有這幾個 */
export const NM_COLOR = Object.freeze({ deep: 0x2a1458, violet: 0x4a22a0, yellow: 0xffd21f, pink: 0xff3fa4, cyan: 0x25dcff, white: 0xffffff });
const { deep, violet, yellow, pink, cyan } = NM_COLOR;

/**
 * 整圈霓虹高架的底色區域（取樣點，頭尾相接）：每區一個底色（road）加上黃、桃紅、青三個亮色，deep 是同色相的暗一階（牆腳、橋底、輪廓用）。
 * 950～1300 是夜市，維持深紫；其餘三區各有自己的底色，區與區之間有一排青、桃紅方格當交界。所有底色都只放在這裡。
 */
export const NEON_ZONES = Object.freeze([
  Object.freeze({ id: 'blue', name: '深藍', from: 0, to: 460, road: 0x1a50b0, deep: 0x0f2a6a, ground: 0x1c3496, hero: 'nm-gacha' }),
  Object.freeze({ id: 'magenta', name: '深洋紅', from: 460, to: 950, road: 0xc41c54, deep: 0x5e1030, ground: 0x6a1a52, hero: 'nm-tv' }),
  Object.freeze({ id: 'violet', name: '深紫（夜市）', from: 950, to: 1300, road: violet, deep, ground: 0x3a1a80, hero: null }),
  Object.freeze({ id: 'teal', name: '深青綠', from: 1300, to: 1737, road: 0x0f7a6a, deep: 0x074238, ground: 0x0c5a6a, hero: 'nm-steamer' }),
]);
/** 取樣點 i 屬於哪一區（i 可以超出範圍，會繞回來） */
export function zoneOf(track, i) {
  const k = ((i % track.n) + track.n) % track.n;
  return NEON_ZONES.find((z) => k >= z.from && k < z.to) ?? NEON_ZONES[NEON_ZONES.length - 1];
}

/** 夜市本身一定要有的模型零件（每個還有 -low 手機版） */
const PARTS = Object.freeze(['nm-sign', 'nm-boba', 'nm-goldfish', 'nm-scoop', 'nm-candy', 'nm-ringtoss', 'nm-cart', 'nm-arrow']);
/** 整圈改成同一套卡通風還要的零件（天際線的 nm-sky-* 不另做 -low，手機用同一個） */
export const TOWN_PARTS = Object.freeze(['nm-steamer', 'nm-gacha', 'nm-tv', 'nm-shop-a', 'nm-shop-b', 'nm-arch', 'nm-lamp', 'nm-sky-a', 'nm-sky-b', 'nm-sky-c']);

/** 這個取樣點在不在夜市這一段（只有霓虹高架有） */
export function inNightMarket(track, i) {
  return track.theme.deco === 'neon' && i >= NM.from && i <= NM.to;
}

const nearCache = new WeakMap();

/** 這個世界座標離夜市這一段的中心線在 reach 以內嗎（蓋城市時，用來把兩旁的公寓清掉；只有霓虹高架有） */
export function nightMarketNear(track, x, y, reach) {
  if (track.theme.deco !== 'neon') return false;
  let box = nearCache.get(track);
  if (!box) {
    const list = [];
    for (let i = NM.from - 12; i <= NM.to + 12; i += 3) list.push(track.pts[i]);
    box = { list, x0: Math.min(...list.map((p) => p.x)), x1: Math.max(...list.map((p) => p.x)), y0: Math.min(...list.map((p) => p.y)), y1: Math.max(...list.map((p) => p.y)) };
    nearCache.set(track, box);
  }
  if (x < box.x0 - reach || x > box.x1 + reach || y < box.y0 - reach || y > box.y1 + reach) return false;
  const r2 = reach * reach;
  return box.list.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < r2);
}

/** 模型來源：預設讀 scenery-models.js；測試與截圖腳本可以用 useKitSource 換成自己的（不是備用造型，正式比賽不會呼叫） */
let source = null;
export function useKitSource(fn) {
  source = fn;
}
/** 目前換進去的模型來源（沒換就是 null）；海盜港（pirate-bay.js）共用同一個掛鉤，測試讓模型載不到時兩張地圖一起退回原本的樣子 */
export const kitSource = () => source;
// 天際線的 nm-sky-* 不另做精細版，手機也用同一個
export const kitFor = (THREE, fine, name) => (source ? source(THREE, fine, name) : (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`) || (name.startsWith('nm-sky') ? sceneryKit(THREE, name) : null));

/** 夜市模型有沒有齊：road.js、city.js 靠它決定要不要動這一段；少一個零件就整段維持原本的樣子 */
export function nightMarketReady(THREE, track, fine) {
  return track.theme.deco === 'neon' && PARTS.every((name) => !!kitFor(THREE, fine, name));
}

/** 整圈卡通風（neon-town.js）的模型有沒有齊：夜市零件加上 TOWN_PARTS；沒齊就只有夜市那一段是新的，其餘維持原本的城市 */
export function neonTownReady(THREE, track, fine) {
  return nightMarketReady(THREE, track, fine) && TOWN_PARTS.every((name) => !!kitFor(THREE, fine, name));
}

/**
 * 夜市用的材質（每個場景一份）：body 是低粗糙度的平滑材質（手機用 Lambert），glow 是不受光的亮色，
 * prop 是攤子用的：同一個零件的 paint 與 glow 併在一個幾何裡，glow 的頂點（aGlow = 1）不吃光、直接發亮，這樣一個零件只要一次繪圖呼叫。
 * 手機不加任何貼圖取樣；電腦版只有 body（路面、牆、平台）有一張很細的顆粒
 */
export function nmMaterials(ctx) {
  const { THREE, q } = ctx;
  if (ctx.nmMat) return ctx.nmMat;
  const solid = (extra = {}) => (q.pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0, envMapIntensity: 0.55, ...extra })
    : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));
  const body = solid({ roughness: 0.78, envMapIntensity: 0.2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // 路面與平台的紫不被霧與光線壓成藍黑：加一點同色的自體發光
  body.emissive = new THREE.Color(violet).multiplyScalar(0.3);
  if (q.pbr) {
    // 很細的顆粒：64×64 的亮度雜訊，只有 ±3%，乘在紫色上；uv 一格約 20 個世界單位
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const v = 245 + ((Math.imul(i + 1, 2654435761) >>> 24) % 11);
      data.set([v, v, v, 255], i * 4);
    }
    const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    body.map = map;
  }
  const prop = solid({ roughness: 0.3 });
  prop.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aGlow;\nvarying float vGlow;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    shader.fragmentShader = `varying float vGlow;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec3 glowColor = diffuseColor.rgb * vGlow;\n  diffuseColor.rgb *= 1.0 - vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += glowColor * 0.7;');
  };
  prop.customProgramCacheKey = () => 'nm-prop';
  ctx.nmMat = {
    body,
    prop,
    glow: glowing(THREE, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };
  return ctx.nmMat;
}

/** 收集三角形：頂點色，一條一條沿路掃出來的帶子或單獨的四邊形 */
export class Mesh {
  constructor(THREE, track) {
    Object.assign(this, { THREE, track, pos: [], col: [], uv: [], idx: [], color: new THREE.Color() });
  }

  push(x, y, z, color, u = 0, v = 0) {
    this.color.set(color);
    this.pos.push(x, y, z);
    this.col.push(this.color.r, this.color.g, this.color.b);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  /** 取樣點 from 到 to，每個取樣點一排頂點；profile(i) 回傳 [側向位移, 比路面高多少, 顏色] 的陣列 */
  strip(from, to, profile) {
    const { pts, n } = this.track;
    const base = this.pos.length / 3;
    let w = 0;
    for (let i = from; i <= to; i++) {
      const p = pts[i % n];
      const row = profile(i);
      w = row.length;
      row.forEach(([lat, h, color]) => this.push(p.x + p.nx * lat, p.z + h, p.y + p.ny * lat, color, lat / 20, i * 0.5));
    }
    for (let r = 0; r < to - from; r++) {
      for (let k = 0; k + 1 < w; k++) {
        const a = base + r * w + k;
        this.idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    }
  }

  /** 四個頂點（每個 [x, y, z, 顏色]）的單獨四邊形 */
  quad(a, b, c, d) {
    const [i, j, k, l] = [a, b, c, d].map(([x, y, z, color]) => this.push(x, y, z, color, x / 20, z / 20));
    this.idx.push(i, j, k, i, k, l);
  }

  /** 做成幾何；up 為 true 時保證面朝上（路面用） */
  geometry({ up = false } = {}) {
    const { THREE } = this;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.idx);
    geo.computeVertexNormals();
    if (up) {
      const ny = geo.attributes.normal;
      let sum = 0;
      for (let i = 0; i < ny.count; i++) sum += ny.getY(i);
      if (sum < 0) {
        const idx = [...this.idx];
        for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
        geo.setIndex(idx);
        geo.computeVertexNormals();
      }
    }
    return geo;
  }
}

/** 小數取樣點 k 上，離中心線 lat、比路面高 h 的世界座標 [x, y(高), z] */
export function at(track, k, lat, h) {
  const { pts, n } = track;
  const i = Math.floor(k);
  const f = k - i;
  const a = pts[i % n];
  const b = pts[(i + 1) % n];
  return [lerp(a.x, b.x, f) + lerp(a.nx, b.nx, f) * lat, lerp(a.z, b.z, f) + h, lerp(a.y, b.y, f) + lerp(a.ny, b.ny, f) * lat];
}

/** 坡上牆面的高度：坡頂過後慢慢長出來，坡底收成 0 */
export const wallHeight = (i) => 170 * smooth(NM.wallFrom, NM.wallFrom + 22, i) * smooth(NM.wallTo, NM.wallTo - 26, i);
/** 牆往外斜多少：每升高 1，往外 0.75 */
const LEAN = 0.75;
/** 平台的外緣離中心線多遠 */
const PLATFORM_OUT = 430;
/** 平台頂面比路面低多少（差不多高，護欄的底部剛好蓋住接縫） */
const PLATFORM_DROP = 3;

/** 這一段（夜市）用的區域：深紫 */
const MARKET_ZONE = NEON_ZONES.find((z) => z.id === 'violet');

/**
 * 路面：乾淨的底色，兩條粗黃邊線、青色外側光帶、大黃箭頭，頭尾各一條明確的色塊接回原本路面或下一區。
 * from～to 是取樣點範圍（可以超過 n，會繞回來）；arrowEvery 是箭頭的間距（取樣點）
 */
export function road(ctx, acc, from = NM.from, to = NM.to, zone = MARKET_ZONE, arrowEvery = 28) {
  const { track } = ctx;
  const { half } = trackInfo(track);
  acc.body.strip(from, to, () => [[-half, 0.35, zone.road], [0, 0.35, zone.road], [half, 0.35, zone.road]]);

  // 發光的線：兩條粗黃邊線（各 16 寬）與最外側的青色光帶（10 寬）
  const lines = acc.glow;
  const band = (a, b, color, h) => [[a, h, color], [b, h, color]];
  for (const side of [-1, 1]) {
    lines.strip(from, to, () => band(side * (half - 32), side * (half - 16), yellow, 0.6));
    lines.strip(from, to, () => band(side * (half - 10), side * half, cyan, 0.6));
  }
  // 頭尾的色塊：兩排交錯的青、桃紅方格，一格 20 寬、10 長
  const blocks = Math.round(track.width / 20);
  const checker = (shift) => () => Array.from({ length: blocks * 2 }, (_, k) => [-half + ((k >> 1) + (k & 1)) * 20, 0.7, ((k >> 1) + shift) % 2 ? pink : cyan]);
  for (const [a, shift] of [[from, 0], [from + 1, 1], [to - 2, 0], [to - 1, 1]]) lines.strip(a, a + 1, checker(shift));

  // 大黃箭頭：箭尖朝前的胖箭頭（長 92、寬 132），沿著路中央每 arrowEvery 個取樣點一個，避開加速板；順著路面的起伏貼上去
  const [L, W] = [9.2, 13.2];
  for (let i = from + 12; i <= to - 12; i += arrowEvery) {
    if (track.pads.some((pad) => Math.abs(pad.seg - (i % track.n)) < PAD.length / track.spacing + 4)) continue;
    const pt = (k, lat) => [...at(track, k, lat, 0.65), yellow];
    const [tip, notch] = [pt(i + L / 2, 0), pt(i - L / 2 + L * 0.38, 0)];
    lines.quad(tip, pt(i - L / 2, -W * 5), notch, notch);
    lines.quad(tip, notch, pt(i - L / 2, W * 5), pt(i - L / 2, W * 5));
  }
}

/** 兩側的護牆：實心牆，頂上與內側各一條粗青光帶；位置照 barriers()（和引擎的碰撞一致） */
export function rails(ctx, acc, from = NM.from, to = NM.to, zone = MARKET_ZONE) {
  const { track } = ctx;
  const wall = barriers(track);
  const solid = acc.body;
  const lights = acc.glow;
  const n = track.n;
  [-1, 1].forEach((side, at) => {
    const w = (i) => wall[at][((i % n) + n) % n];
    solid.strip(from, to, (i) => [[side * w(i), -2, zone.deep], [side * w(i), 11, zone.road], [side * (w(i) + 7), 11, zone.road], [side * (w(i) + 7), -2, zone.deep]]);
    lights.strip(from, to, (i) => [[side * (w(i) + 0.4), 11.2, cyan], [side * (w(i) + 6.6), 11.2, cyan]]);
    lights.strip(from, to, (i) => [[side * (w(i) - 0.2), 5.5, cyan], [side * (w(i) - 0.2), 9.5, cyan]]);
  });
}

/** 高架橋面（橋面改成同色相的暗色，邊緣一條青光帶）；road.js 的 buildBridges 在這一段不畫橋面 */
export function deck(ctx, acc, a = NM.from, b = NM.to, zone = MARKET_ZONE) {
  const { track } = ctx;
  const { half } = trackInfo(track);
  const e = half + 9;
  const to = Math.min(b, track.bridges[0].to);
  const from = Math.max(a, track.bridges[0].from);
  if (to <= from) return;
  const body = acc.body;
  // 橋面頂部在路面底下不重畫（會和路面打架），只從路緣往外與底部
  body.strip(from, to, () => [[-half, 0.1, zone.deep], [-e, 0.1, zone.deep], [-e, -13, zone.deep], [-e * 0.6, -17, zone.deep], [e * 0.6, -17, zone.deep], [e, -13, zone.deep], [e, 0.1, zone.deep], [half, 0.1, zone.deep]]);
  for (const side of [-1, 1]) acc.glow.strip(from, to, () => [[side * (e + 0.3), -3, cyan], [side * (e + 0.3), -8.5, cyan]]);
}

/** 往外斜的牆面與上面的粗發光折線（青、桃紅各一條，來回折，粗度是原本燈帶的好幾倍）；回傳要貼在牆上的箭頭位置 */
function slopes(ctx, acc) {
  const { THREE, track } = ctx;
  const wall = barriers(track);
  const { body, glow: lights } = acc;
  const rim = 11;
  const arrows = [];
  [-1, 1].forEach((side, ai) => {
    const base = (k) => lerp(wall[ai][Math.floor(k)], wall[ai][Math.ceil(k)], k - Math.floor(k)) + 7;
    /** 牆面上小數取樣點 k、高度比例 t（0 在牆腳、1 在牆頂）的世界座標 */
    const point = (k, t) => at(track, k, side * (base(k) + t * wallHeight(k) * LEAN), rim + t * wallHeight(k));
    body.strip(NM.wallFrom, NM.wallTo, (i) => {
      const H = wallHeight(i);
      return [[side * base(i), rim, deep], [side * (base(i) + H * LEAN * 0.5), rim + H * 0.5, deep], [side * (base(i) + H * LEAN), rim + H, violet]];
    });
    // 牆頂一條粗青光帶，貼著牆面
    lights.strip(NM.wallFrom, NM.wallTo, (i) => {
      const H = wallHeight(i);
      return [[side * (base(i) + (H - 10) * LEAN), rim + H - 10, cyan], [side * (base(i) + H * LEAN), rim + H, cyan]];
    });
    // 兩條折線：一條青、一條桃紅，相位錯開，每 16 個取樣點來回一次
    const zig = (k, phase, mid) => {
      const f = ((((k - NM.wallFrom) / 16 + phase) % 1) + 1) % 1;
      return mid + 0.3 * (f < 0.5 ? f * 2 : 2 - f * 2) - 0.15;
    };
    // 往路的那一側浮出牆面一點點，才不會和牆面打架
    const lift = (p, k) => {
      const c = track.pts[Math.floor(k)];
      return [p[0] - c.nx * side * 0.8, p[1] + 0.6, p[2] - c.ny * side * 0.8];
    };
    for (const [phase, mid, color] of [[0, 0.36, cyan], [0.5, 0.62, pink]]) {
      for (let k = NM.wallFrom + 2; k < NM.wallTo - 2; k++) {
        // 垂直方向的半粗度 7 個世界單位，換成牆面 0～1 的比例
        const thick = (kk) => 7 / Math.max(30, wallHeight(kk));
        const [ta, tb] = [zig(k, phase, mid), zig(k + 1, phase, mid)];
        const corners = [[k, ta - thick(k)], [k, ta + thick(k)], [k + 1, tb + thick(k + 1)], [k + 1, tb - thick(k + 1)]];
        lights.quad(...corners.map(([kk, t]) => [...lift(point(kk, t), kk), color]));
      }
    }
    // 大箭頭：像立牌一樣面向來車、稍微往路內轉，箭頭指向路內側的下坡方向（顏色輪流黃、桃紅、青）
    [1048, 1068, 1090].forEach((k, n) => {
      const c = point(k, 0.52);
      const p = track.pts[k];
      const fwd = new THREE.Vector3(Math.cos(p.angle), 0, Math.sin(p.angle));
      const inward = new THREE.Vector3(p.nx * -side, 0, p.ny * -side);
      const z = fwd.clone().multiplyScalar(-0.85).addScaledVector(inward, 0.5).normalize();
      const dir = inward.clone().multiplyScalar(0.8).addScaledVector(fwd, 0.25).add(new THREE.Vector3(0, -0.45, 0));
      const x = dir.sub(z.clone().multiplyScalar(dir.dot(z))).normalize();
      const y = z.clone().cross(x).normalize();
      // 離牆面浮出一段（牌面斜著，不能插進牆裡）
      const lift = 26;
      arrows.push({ c: [c[0] + inward.x * lift, c[1], c[2] + inward.z * lift], x, y, z, color: [yellow, pink, cyan][(n + (side > 0 ? 1 : 0)) % 3] });
    });
  });
  return arrows;
}

/** 夜市廣場：兩側各一塊深紫平台（頂面和路面差不多高），外緣一條粗青光帶，下面有粗柱子撐到地面 */
function plaza(ctx, acc) {
  const { THREE, track } = ctx;
  const wall = barriers(track);
  const { body, glow: lights } = acc;
  const { plazaFrom: a, plazaTo: b } = NM;
  const top = -PLATFORM_DROP;
  const low = -34;
  const columns = [];
  [-1, 1].forEach((side, ai) => {
    const l0 = (i) => side * (wall[ai][i] + 7);
    const l1 = side * PLATFORM_OUT;
    body.strip(a, b, (i) => [[l0(i), top, violet], [l1, top, violet]]);
    // 靠路的一圈淺紫細框，讓平台的邊看得清楚
    body.strip(a, b, (i) => [[l0(i), top + 0.1, violet], [l0(i) + side * 9, top + 0.1, violet]]);
    body.strip(a, b, (i) => [[l1, top, deep], [l1, low, deep]]);
    body.strip(a, b, (i) => [[l1, low, deep], [l0(i), low, deep]]);
    lights.strip(a, b, () => [[l1 - side * 22, top + 0.5, cyan], [l1, top + 0.5, cyan]]);
    lights.strip(a, b, () => [[l1 + side * 0.4, top, cyan], [l1 + side * 0.4, top - 15, cyan]]);
    // 外緣的深紫弧形布幕（略往內傾，頂上粗青光條、腰上粗桃紅光條）：擋住後面的灰樓，只讓天際線露出上緣
    const fade = (i) => smooth(a, a + 8, i) * smooth(b, b - 8, i);
    const curtain = (i, h, lean) => [side * (PLATFORM_OUT - lean * fade(i)), top + h * fade(i)];
    body.strip(a, b, (i) => [[l1, top, deep], [...curtain(i, 110, 12), deep], [...curtain(i, 210, 36), violet]]);
    lights.strip(a, b, (i) => [[...curtain(i, 196, 34), cyan], [...curtain(i, 210, 36), cyan]]);
    lights.strip(a, b, (i) => [[...curtain(i, 92, 10), pink], [...curtain(i, 108, 12), pink]]);
    // 兩端的斷面
    for (const k of [a, b]) {
      body.quad([...at(track, k, l0(k), top), deep], [...at(track, k, l1, top), deep], [...at(track, k, l1, low), deep], [...at(track, k, l0(k), low), deep]);
      lights.quad([...at(track, k, l1 - side * 22, top + 0.5), cyan], [...at(track, k, l1, top + 0.5), cyan], [...at(track, k, l1 + side * 0.4, top - 15), cyan], [...at(track, k, l1 - side * 22, top - 15), cyan]);
    }
    // 柱子：每 24 個取樣點一對，從平台底下一路撐到地面
    for (let i = a + 12; i <= b - 6; i += 24) {
      const p = track.pts[i];
      const x = p.x + p.nx * (l1 - side * 46);
      const y = p.y + p.ny * (l1 - side * 46);
      const ground = groundHeight(track, x, y) - 4;
      const h = p.z + low + 2 - ground;
      if (h < 6) continue;
      columns.push({ geo: new THREE.CylinderGeometry(19, 24, h, 20), at: [x, ground + h / 2, y], color: violet });
      columns.push({ geo: new THREE.CylinderGeometry(25, 25, 8, 20), at: [x, p.z + low - 2, y], color: deep });
    }
  });
  acc.parts.push(...columns);
}

/** 把幾個幾何接成一個（都要有 position、normal、color、uv）；flags 給的話多一個 aGlow 屬性（每個幾何一個值） */
export function joined(THREE, geos, flags = null) {
  const list = geos.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color', 'uv']) {
    const size = list[0].attributes[name].itemSize;
    const data = new Float32Array(list.reduce((sum, g) => sum + g.attributes[name].array.length, 0));
    let at = 0;
    for (const g of list) {
      data.set(g.attributes[name].array, at);
      at += g.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  if (flags) {
    const flag = new Float32Array(out.attributes.position.count);
    let at = 0;
    list.forEach((g, i) => {
      flag.fill(flags[i], at, at + g.attributes.position.count);
      at += g.attributes.position.count;
    });
    out.setAttribute('aGlow', new THREE.BufferAttribute(flag, 1));
  }
  return out;
}

/** 一個零件的 paint 與 glow 併成一個幾何（glow 的頂點標成 aGlow = 1） */
function partGeometry(THREE, kit) {
  const entries = Object.entries(kit.geometries());
  return joined(THREE, entries.map(([, g]) => g), entries.map(([key]) => (key.replace(/[*^]$/, '') === 'glow' ? 1 : 0)));
}

/** 同一個零件的實例：一個 InstancedMesh、一次繪圖呼叫（paint 吃光、glow 不吃光，見 nmMaterials 的 prop） */
export function spawn(ctx, mats, kit, matrices, name, { frustum = true } = {}) {
  const { THREE, group } = ctx;
  const mesh = new THREE.InstancedMesh(partGeometry(THREE, kit), mats.prop, matrices.length);
  mesh.name = name;
  mesh.castShadow = false; // 攤子不投影：影子那一趟要多畫一次，繪圖呼叫要省下來
  mesh.receiveShadow = true;
  mesh.frustumCulled = frustum;
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  group.add(mesh);
  return mesh;
}

/** 只有一件的零件（招牌、套圈圈）直接烤進整段的網格：搬到世界座標，paint 併進 body、glow 併進 glow */
export function bake(THREE, acc, kit, matrix) {
  for (const [key, geo] of Object.entries(kit.geometries())) {
    const moved = geo.clone().applyMatrix4(matrix);
    (key.replace(/[*^]$/, '') === 'glow' ? acc.glowGeos : acc.paintGeos).push(moved);
  }
}

/** 坡頂招牌的柱腳：模型的柱子只做到路面下 40，這一段的路在空中，柱腳往下接粗柱子到地面（柱腳的位置與粗細取自模型本身） */
function signFeet(ctx, acc, kit, k) {
  const { THREE, track } = ctx;
  const geo = kit.geometries().paint ?? Object.values(kit.geometries())[0];
  const p = geo.attributes.position;
  const feet = [-1, 1].map(() => ({ x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }));
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > -30) continue;
    const f = feet[p.getX(i) < 0 ? 0 : 1];
    f.x0 = Math.min(f.x0, p.getX(i));
    f.x1 = Math.max(f.x1, p.getX(i));
    f.z0 = Math.min(f.z0, p.getZ(i));
    f.z1 = Math.max(f.z1, p.getZ(i));
  }
  const pt = track.pts[k];
  const parts = [];
  for (const f of feet) {
    if (!Number.isFinite(f.x0)) continue;
    const lat = (f.x0 + f.x1) / 2;
    const r = Math.max(f.x1 - f.x0, f.z1 - f.z0) / 2;
    // 模型的 x 沿路面橫向、z 朝來車；轉到世界座標（rot = atan2(-cos a, -sin a)）
    const rot = Math.atan2(-Math.cos(pt.angle), -Math.sin(pt.angle));
    const dz = (f.z0 + f.z1) / 2;
    const x = pt.x + Math.sin(rot) * dz + Math.cos(rot) * lat;
    const y = pt.y + Math.cos(rot) * dz - Math.sin(rot) * lat;
    const ground = groundHeight(track, x, y) - 4;
    const h = pt.z - 38 - ground;
    if (h > 4) parts.push({ geo: new THREE.CylinderGeometry(r * 0.96, r * 1.1, h, 20), at: [x, ground + h / 2, y], color: pink });
  }
  acc.parts.push(...parts);
}

/** 平台上的攤子、坡頂招牌、牆上箭頭與飄在路上的金魚 */
function props(ctx, mats, acc, fine, arrows) {
  const { THREE, track, tick, q } = ctx;
  const { half } = trackInfo(track);
  const kit = (name) => kitFor(THREE, fine, name);
  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, tilt = 0) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, tilt);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  // 坡頂的招牌：原點在路面中央，來車看到的是 +z 面（只有一件，烤進整段的網格）
  const crest = track.pts[NM.crest];
  bake(THREE, acc, kit('nm-sign'), matrix(crest.x, crest.z, crest.y, Math.atan2(-Math.cos(crest.angle), -Math.sin(crest.angle))));
  signFeet(ctx, acc, kit('nm-sign'), NM.crest);

  // 牆上大箭頭：paint（深紫粗邊）不染色，glow（純白）用 instanceColor 染成黃、桃紅、青
  if (arrows.length) {
    const mats4 = arrows.map(({ c, x, y, z }) => new THREE.Matrix4().makeBasis(x, y, z).setPosition(c[0], c[1], c[2]).scale(new THREE.Vector3(0.95, 0.95, 0.95)));
    const arrowKit = kit('nm-arrow');
    for (const [key, geo] of Object.entries(arrowKit.geometries())) {
      const isGlow = key.replace(/[*^]$/, '') === 'glow';
      const mesh = new THREE.InstancedMesh(geo, isGlow ? mats.glow : mats.body, mats4.length);
      mesh.name = isGlow ? 'nm-arrows-glow' : 'nm-arrows';
      mesh.frustumCulled = false;
      mats4.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        if (isGlow) mesh.setColorAt(i, new THREE.Color(arrows[i].color));
      });
      ctx.group.add(mesh);
    }
  }

  // 平台上的攤子：左右交錯，正面朝向來車與路，少而大
  const lane = [
    ['nm-boba', 1128, -1], ['nm-candy', 1140, 1], ['nm-cart', 1152, -1], ['nm-scoop', 1164, 1],
    ['nm-ringtoss', 1176, -1], ['nm-boba', 1188, 1], ['nm-candy', 1200, -1], ['nm-cart', 1212, 1], ['nm-scoop', 1224, -1],
  ];
  const groups = new Map();
  for (const [name, i, side] of lane) {
    const p = track.pts[i];
    const off = half + 140;
    const face = [-p.nx * side * 0.8 - Math.cos(p.angle) * 0.55, -p.ny * side * 0.8 - Math.sin(p.angle) * 0.55];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(matrix(p.x + p.nx * side * off, p.z - PLATFORM_DROP, p.y + p.ny * side * off, Math.atan2(face[0], face[1])));
  }
  for (const [name, list] of groups) {
    if (list.length === 1) bake(THREE, acc, kit(name), list[0]);
    else spawn(ctx, mats, kit(name), list, name);
  }

  // 金魚：三隻浮在路上方兩側（偏外、抬高，不在路中央正上方），側身給玩家看輪廓，頭朝路中央偏前；低處不低於路面上方 90，電腦版慢慢上下飄（尾巴不動）
  const fishAt = [[1142, -1, 175], [1176, 1, 190], [1210, -1, 180]].map(([i, side, up]) => {
    const p = track.pts[i];
    const lat = half * 0.9;
    // 頭（模型 +x）朝路中央偏前
    const dx = -side * p.nx * 0.9 + Math.cos(p.angle) * 0.45;
    const dz = -side * p.ny * 0.9 + Math.sin(p.angle) * 0.45;
    return { p, up, rot: Math.atan2(-dz, dx), x: p.x + p.nx * side * lat, y: p.y + p.ny * side * lat };
  });
  const place = (t) => fishAt.map((f, i) => matrix(f.x, f.p.z + f.up + (q.pbr ? Math.sin(t * 0.7 + i * 2.1) * 9 : 0), f.y, f.rot, q.pbr ? Math.sin(t * 0.5 + i) * 0.05 : 0));
  const fish = spawn(ctx, mats, kit('nm-goldfish'), place(0), 'nm-goldfish', { frustum: false });
  if (q.pbr) {
    tick.push((t) => {
      place(t).forEach((m, i) => fish.setMatrixAt(i, m));
      fish.instanceMatrix.needsUpdate = true;
    });
  }
}

/**
 * 蓋整段夜市（road.js 的 buildRoad 呼叫）。模型沒齊就什麼都不做並回傳 null，整段維持原本的樣子
 * @returns {{road:any}|null}
 */
export function buildNightMarket(ctx) {
  const { THREE, track, group, q } = ctx;
  const fine = q.crowd === 1;
  if (!nightMarketReady(THREE, track, fine)) return null;
  const mats = nmMaterials(ctx);
  // 所有靜態的東西併成兩個網格（深紫的路面、牆、平台一個，發光的線與箭頭一個），繪圖呼叫才少
  const acc = { body: new Mesh(THREE, track), glow: new Mesh(THREE, track), parts: [...(ctx.nmPiers ?? [])], paintGeos: [], glowGeos: [] };
  road(ctx, acc);
  rails(ctx, acc);
  deck(ctx, acc);
  const arrows = slopes(ctx, acc);
  plaza(ctx, acc);
  props(ctx, mats, acc, fine, arrows);
  const body = new THREE.Mesh(joined(THREE, [acc.body.geometry(), acc.parts.length ? mergeParts(THREE, acc.parts) : null, ...acc.paintGeos]), mats.body);
  body.name = 'nm-body';
  body.receiveShadow = true;
  const glow = new THREE.Mesh(joined(THREE, [acc.glow.geometry(), ...acc.glowGeos]), mats.glow);
  glow.name = 'nm-glow';
  group.add(body, glow);
  return { body, glow };
}
