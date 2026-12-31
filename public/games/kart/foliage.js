// 植物：樹（近景、中景、遠景三級）、灌木、草、花、石頭與倒木，依地圖種上去；風與葉子的背光都在這裡接到材質
import { WORLD } from './tracks.js';
import { SHOULDER, clamp01, fbm, groundColor, groundHeight, lerp, outside, rand, scatter, smooth, trackDistance, trackInfo, treePositions, waterLine } from './terrain.js';
import * as tex from './textures.js';
import * as plant from './plants.js';
import { chain, material } from './materials.js';
import { instances, pick } from './parts.js';
import { blockedByBuilding, forestSites, insideBuilding, landmarkSites } from './sites.js';
import { valleyKeepOut } from './valley.js';
import { forestBarkMaterial } from './forest-scape.js';
import { inOldStreet, oldStreetHouses, streetPoint } from './lantern-scape.js';

/** 風：沿著風向的行波加上細碎的顫動；aFlex 是頂點的擺動量（枝梢最大、樹幹幾乎是 0） */
const WIND = `
  #ifdef USE_INSTANCING
    vec3 wRoot = instanceMatrix[ 3 ].xyz;
  #else
    vec3 wRoot = vec3( 0.0 );
  #endif
  float wPhase = wRoot.x * 0.0118 + wRoot.z * 0.0069 - uTime * 1.55;
  float wGust = sin( wPhase ) * 0.6 + sin( wPhase * 2.3 + 1.7 ) * 0.25 + 0.35;
  float wFlutter = sin( uTime * 4.6 + dot( position, vec3( 0.31, 0.17, 0.27 ) ) + wRoot.x );
  float wAmt = aFlex * uAmp;
  transformed.xz += wAmt * ( vec2( 0.86, 0.51 ) * wGust * 1.7 + vec2( 0.4, -0.7 ) * wFlutter * 0.4 );
  transformed.y -= wAmt * abs( wGust ) * 0.2;`;

/**
 * 讓材質會被風吹；trans > 0 時葉子有背光透光（太陽在葉子後面時整片透亮）
 * @param {{amp?:number, trans?:number, outward?:boolean}} o outward：雙面的葉叢兩面都用往外撐的法線，不要翻面
 */
function windy(material3, clock, { amp = 1, trans = 0, outward = false } = {}) {
  return chain(material3, `wind${trans ? 't' : ''}${outward ? 'o' : ''}`, (shader) => {
    shader.uniforms.uTime = clock;
    shader.uniforms.uAmp = { value: amp };
    shader.uniforms.uTrans = { value: trans };
    shader.vertexShader = `attribute float aFlex;\nuniform float uTime;\nuniform float uAmp;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`);
    let frag = `uniform float uTrans;\n${shader.fragmentShader}`;
    if (outward) frag = frag.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize( vNormal );');
    if (trans) {
      frag = frag.replace('#include <opaque_fragment>', `
        #if NUM_DIR_LIGHTS > 0
          float back = pow( clamp( dot( directionalLights[ 0 ].direction, - normalize( vViewPosition ) ), 0.0, 1.0 ), 3.0 );
          outgoingLight += diffuseColor.rgb * directionalLights[ 0 ].color * back * uTrans;
        #endif
        #include <opaque_fragment>`);
    }
    shader.fragmentShader = frag;
  });
}

/** 畫質分級：0 手機、1 中、2 高 */
const tierOf = (q) => (q.crowd < 1 ? 0 : q.detail >= 2 ? 2 : 1);

/**
 * 這張地圖的植物材料與模型（只建一次，放在 ctx.plants）
 * @param {{THREE:any,q:any,clock:{value:number}}} ctx
 */
export function plantKit(ctx) {
  if (ctx.plants) return ctx.plants;
  const { THREE, q, clock } = ctx;
  const tier = tierOf(q);
  const atlas = q.small * 2;
  const textures = {};
  const mats = {};
  const geos = new Map();
  const k = {
    tier,
    geo: (key, make) => {
      if (!geos.has(key)) geos.set(key, make());
      return geos.get(key);
    },
    map: (name, size) => (textures[name] ??= tex[name](THREE, size ?? atlas)),
    /** 鏤空葉片的材質：灰階貼圖乘上實例顏色，背光透光，風吹 */
    leaf: (name, map, { trans = 0.45, amp = 1, emissive } = {}) => {
      if (!mats[name]) {
        const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, ...(emissive ? { emissive } : {}) });
        mats[name] = windy(m, clock, { amp, trans, outward: true });
      }
      return mats[name];
    },
    /** 沒有貼圖、只靠頂點色的葉片（龍舌蘭） */
    plain: (name, amp = 0.4) => (mats[name] ??= windy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), clock, { amp, trans: 0.2, outward: true })),
    /** 樹幹：森林S彎的針葉、闊葉樹改貼 Poly Haven 的樹皮照片材質（三向投影，forest-scape.js），
     * 其餘地圖、沒有照片材質，或手機畫質時都退回程式算的 bark 材質 */
    bark: (species) => {
      const key = species && ctx.track?.theme.deco === 'trees' ? `bark:${species}` : 'bark';
      if (!mats[key]) {
        const photo = key !== 'bark' ? forestBarkMaterial(ctx, species) : null;
        mats[key] = windy(photo ?? material(ctx, 'bark', { own: true }), clock, { amp: 1 });
      }
      return mats[key];
    },
  };
  ctx.plants = k;
  return k;
}

/** 依地圖與樹種決定外觀：葉色、實際高度比例 */
const LOOK = {
  // 海灣環道照實景照片：海岸植物，全部壓低飽和度——矮而寬的闊葉樹、被風吹斜的棕櫚、
  // 整片低矮的濱海灌木（原本的針葉樹位子換成灌木），沒有櫻花
  water: {
    leaf: { species: 'broad', tones: [0x6b8442, 0x5e7a3c, 0x7a9150, 0x55703a], h: 3.4 },
    palm: { species: 'palm', tones: [0x6f8f44, 0x7d9a4c, 0x63853e], h: 4.2 },
    pine: { species: 'scrub', tones: [0x72854e, 0x647a44, 0x808f5a, 0x5a6f3e], h: 1.9 },
    cherry: { species: 'scrub', tones: [0x6c8148, 0x7a8c52], h: 1.9 },
  },
  trees: {
    leaf: { species: 'broad', tones: [0x7f9a3c, 0x93a03c, 0xc49a35, 0x6d8c3a, 0xb8702c], h: 4.1 },
    pine: { species: 'pine', tones: [0x5f8f4a, 0x4a7a5a, 0x7f9a48, 0x3f6f50, 0x6c9a50, 0x8aa04a, 0x4f7f45, 0x5a8a6a], h: 6.2 },
    palm: { species: 'palm', tones: [0x7fa844], h: 4.4 },
    cherry: { species: 'cherry', tones: [0xffc2d8], h: 3.6 },
  },
  lantern: {
    leaf: { species: 'broad', tones: [0x7ba142, 0x68933c, 0x8fae4c], h: 3.9 },
    pine: { species: 'pine', tones: [0x5f8f4a, 0x4a7a5a, 0x7f9a48, 0x3f6f50, 0x6c9a50, 0x578052], h: 5.6 },
    cherry: { species: 'cherry', tones: [0xffc2d8, 0xffa8c8, 0xffd6e4, 0xf78fb4], h: 3.7 },
    palm: { species: 'palm', tones: [0x7fa844], h: 4.4 },
  },
  // 裂谷峭壁照參考照片：整張沒有針葉樹，只有低矮灌木、乾草叢和零星的黃綠色闊葉小樹
  valley: {
    leaf: { species: 'broad', tones: [0x9ab054, 0x88a04a, 0xa8b566, 0x7d9448], h: 2.0 },
    pine: { species: 'scrub', tones: [0x9aa86a, 0x8a9a5c, 0xa3a870, 0x93a05e], h: 1.85 },
    palm: { species: 'palm', tones: [0x7fa844], h: 4.4 },
    cherry: { species: 'scrub', tones: [0x8d9a5e], h: 1.85 },
  },
};
/** 沒有登記的地圖用海灣的設定 */
const looks = (deco) => LOOK[deco] ?? LOOK.water;

/** 各樹種（模型高 100 時）樹冠的最大半徑 */
const CROWN = { pine: 38, broad: 52, cherry: 52, street: 34, palm: 42, scrub: 26, dead: 36 };

function buildTrees(ctx, inner, far) {
  const { THREE, track, q, group } = ctx;
  const k = plantKit(ctx);
  const { tier } = k;
  const { half } = trackInfo(track);
  const deco = track.theme.deco;
  const look = looks(deco);
  const near = [70, 70, 84][tier];
  const away = 420; // 離路這麼遠的樹改用遠景的平面樹，數量加倍後面數才壓得住
  const edge = (t) => trackDistance(track, t.x, t.y).d - half;
  const place = (t, i, outer) => {
    const r = rand(i, outer ? 401 : 402);
    return {
      x: t.x, y: t.y, h: groundHeight(track, t.x, t.y) - 1, rot: r * 6.28, k: r, id: i, kind: t.kind, r: t.r, outer,
      wide: 0.9 + rand(i, 403) * 0.28, tilt: (rand(i, 405) - 0.5) * 0.05, tiltX: (rand(i, 406) - 0.5) * 0.05, edge: outer ? 1e4 : edge(t),
    };
  };
  // 老街裡原本隨機長的樹讓給照斷面表排的櫻花與老松（先編號再濾掉，其他地方每棵樹的大小、轉向都不變）
  const all = [...inner.map((t, i) => place(t, i, false)), ...far.map((t, i) => place(t, i + 5000, true))]
    .filter((t) => !valleyKeepOut(track, t.x, t.y) && !inStreetZone(ctx, t.x, t.y, STREET.rim));
  const groups = new Map();
  for (const t of all) {
    let spec = look[t.kind] ?? look.leaf;
    if (spec.alt && rand(t.id, 407) < spec.alt.odds) spec = spec.alt;
    const realLod = t.outer || t.edge > away ? (spec.species === 'palm' ? 1 : 2) : t.edge < near ? 0 : 1;
    const variant = Math.floor(rand(t.id, 404) * 3) % (realLod === 0 ? 3 : 2);
    const lod = realLod;
    const key = `${t.kind}|${spec.species}|${lod}|${variant}`;
    if (!groups.has(key)) groups.set(key, { kind: t.kind, spec, lod, variant, list: [] });
    // 近景的針葉樹縮小，樹冠半徑不超過「樹到護欄」的距離，枝條才不會伸進護欄內
    const conifer = spec.species === 'pine';
    const size = (t.r * spec.h * (conifer && !t.outer && t.edge < 170 ? 0.8 : 1)) / 100;
    const reach = t.outer ? 1e4 : t.edge - SHOULDER - 3;
    const wide = Math.max(0.45, Math.min(t.wide, reach / (CROWN[spec.species] * size)));
    groups.get(key).list.push({ ...t, size, wide, tint: rand(t.id, 408) });
  }
  const leafMat = (species) => {
    if (species === 'pine' || species === 'scrub') return k.leaf('needles', k.map('needles', q.small), { trans: 0.35 });
    if (species === 'palm') return k.leaf('frond', k.map('frond', q.small), { trans: 0.3, amp: 1.6 });
    if (species === 'cherry') return k.leaf('blossom', k.map('blossoms'), { trans: 0.45, emissive: track.theme.deco === 'lantern' ? 0x4a1c30 : undefined });
    return k.leaf('leaves', k.map('leaves'), { trans: 0.5 });
  };
  for (const g of groups.values()) {
    const { kind, spec, lod, variant, list } = g;
    const tone = (t) => pick(spec.tones, t.tint);
    if (lod === 2) {
      const mat = k.leaf('far', k.map('treeShapes', q.small), { trans: 0.2, amp: 0.8 });
      const conifer = spec.species === 'pine'; // 遠景剪影：灌木（scrub）用闊葉的圓團，不用針葉的尖錐
      const geo = k.geo(`far|${conifer}`, () => plant.farTree(THREE, conifer ? 'pine' : 'broad'));
      group.add(instances(THREE, geo, mat, list, { color: tone, shadow: false, name: `${kind}-far` }));
      continue;
    }
    const model = k.geo(`${spec.species}|${variant}|${lod}`, () => plant.tree(THREE, spec.species, variant, lod, tier));
    if (model.wood) group.add(instances(THREE, model.wood, k.bark(spec.species), list, { name: `${kind}-trunks`, color: spec.species === 'palm' || spec.species === 'dead' ? undefined : (t) => pick([0xffffff, 0xe8e2da, 0xf2ece4], t.k) }));
    if (model.leaf) group.add(instances(THREE, model.leaf, leafMat(spec.species), list, { color: tone, name: `${kind}-crowns` }));
  }
}

/** 稀疏的枯樹與倒下的樹（不佔 2D 物理，純裝飾） */
function buildSnags(ctx, count) {
  const { THREE, track, q, group } = ctx;
  const k = plantKit(ctx);
  const spots = scatter(track, { seed: 600, count: Math.round(count * q.crowd * 8), clear: 60, box: [-400, -400, WORLD.w + 400, WORLD.h + 400] }).filter((p) => !valleyKeepOut(track, p.x, p.y)).slice(0, Math.round(count * q.crowd * 2));
  const list = spots.map((p, i) => ({ ...p, h: groundHeight(track, p.x, p.y) - 1, rot: p.k * 6.28, size: (0.4 + rand(i, 601) * 0.4) * 0.9, wide: 0.9 + rand(i, 602) * 0.3 }));
  for (let v = 0; v < 2; v++) {
    const model = k.geo(`dead|${v}`, () => plant.tree(THREE, 'dead', v, 0, k.tier));
    group.add(instances(THREE, model.wood, k.bark(), list.filter((_, i) => i % 2 === v), { name: 'dead-trunks', color: () => 0xffffff }));
  }
}

/** 峽谷的峭壁上長不住草木：兩側 7 單位內高低差太大就不種 */
function tooSteep(track, x, y) {
  if (track.theme.deco !== 'valley') return false;
  return Math.hypot(groundHeight(track, x + 7, y) - groundHeight(track, x - 7, y), groundHeight(track, x, y + 7) - groundHeight(track, x, y - 7)) > 12;
}

/** 一個個在固定位置的散布點，附上地形高度 */
function sites(ctx, seed, count, { clear = 40, test, dry } = {}) {
  const { track, q } = ctx;
  const want = Math.round(count * q.crowd);
  return scatter(track, { seed, count: want * 4, clear, dry, test, box: [-520, -520, WORLD.w + 520, WORLD.h + 520] })
    .filter((p) => !tooSteep(track, p.x, p.y) && !valleyKeepOut(track, p.x, p.y))
    .slice(0, want)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y), rot: p.k * 6.28 }));
}

function buildUndergrowth(ctx) {
  const { THREE, track, q, clock, group } = ctx;
  const k = plantKit(ctx);
  const { tier } = k;
  const deco = track.theme.deco;
  const { half, corner } = trackInfo(track);
  const n = track.pts.length;
  // 森林：草與野花不長進地標建築（低矮的東西不擋視線，所以只避開佔地）
  const homes = deco === 'trees' ? landmarkSites(track) : [];
  const color = new THREE.Color();
  // 枯草的顏色；海灣照參考照片用比較暗的沙褐色，原本那種接近白的亮稻草色太搶眼
  const straw = deco === 'valley' ? [0.62, 0.52, 0.32] : deco === 'water' ? [0.58, 0.54, 0.37] : [0.78, 0.66, 0.4];
  /** 草的顏色：跟著地面的顏色走，乾的地方偏稻草色 */
  const grassTone = (p) => {
    if (p.tone) return p.tone;
    const [r, g, b] = groundColor(track, p.x, p.y, p.h + 1, { d: p.d, index: p.index });
    const v = deco === 'water' ? 0.8 + p.k * 0.24 : 0.95 + p.k * 0.4;
    const dry = p.dry ?? 0;
    return color.setRGB(clamp01(lerp((r / 255) * v, straw[0] * v, dry * 0.8)), clamp01(lerp((g / 255) * v, straw[1] * v, dry * 0.8)), clamp01(lerp((b / 255) * v, straw[2] * v, dry * 0.8)), THREE.SRGBColorSpace).getHex();
  };
  const dryness = (x, y) => (deco === 'valley' ? 0.95 : smooth(0.56, 0.72, fbm(x / 480, y / 480, 3, 610)) * (deco === 'trees' ? 0.4 : 1));

  // 草：路邊最密（護欄外側），往外一片一片地分布，不是平均撒
  const cells = [[], [], [], []];
  const flowers = [[], [], [], []];
  const total = Math.round(q.tufts * (deco === 'valley' ? 0.9 : 1.3) * [1, 0.3, 5][tier]);
  for (let i = 0; i < total; i++) {
    const at = Math.floor(rand(i, 501) * n);
    const p = track.pts[at];
    if (p.wall) continue;
    const side = rand(i, 502) < 0.5 ? -1 : 1;
    const off = half + 6 + rand(i, 503) ** 1.5 * 170;
    if (side === -Math.sign(corner[at]) && Math.abs(corner[at]) > 0.35 && off < half + 88) continue;
    const x = p.x + p.nx * off * side + (rand(i, 504) - 0.5) * 14;
    const y = p.y + p.ny * off * side + (rand(i, 505) - 0.5) * 14;
    const near = trackDistance(track, x, y);
    if (homes.length && insideBuilding(homes, { x, y, r: 6 })) continue;
    if (near.d < half + 6 || waterLine(track, x, y) > -14 || near.index !== undefined && track.pts[near.index].wall) continue;
    if (inStreetZone(ctx, x, y, STREET.plain, near)) continue;
    // 成片：雜訊高的地方長得密，護欄外側保底比較密；護欄裡面（路緣到欄杆）只有零星幾叢
    const patch = fbm(x / 130, y / 130, 3, 530);
    const rail = near.d - half;
    const keep = rail < SHOULDER ? 0.22 : lerp(0.2, 1, smooth(0.38, 0.62, patch)) * lerp(1, 0.45, smooth(SHOULDER + 40, SHOULDER + 170, rail));
    // 裂谷峭壁的鐵軌、平台、營地、吊橋頭空出來（其他賽道 valleyKeepOut 一律是 false）
    if (rand(i, 509) > keep || tooSteep(track, x, y) || valleyKeepOut(track, x, y)) continue;
    const h = groundHeight(track, x, y) - 0.3;
    const s = waterLine(track, x, y);
    const base = { x, y, h, d: near.d, index: near.index, k: rand(i, 506), rot: rand(i, 507) * 6.28, dry: dryness(x, y), tilt: (rand(i, 510) - 0.5) * 0.25, tiltX: (rand(i, 511) - 0.5) * 0.25 };
    const r = rand(i, 512);
    // 海邊的高草叢、成片的野花
    const wild = fbm(x / 110, y / 110, 3, 531);
    // 海灘上照參考照片沒有野花，只有沙和濱草
    if (wild > 0.64 && r < 0.45 && deco !== 'valley' && !(deco === 'water' && s > -220)) {
      flowers[Math.floor(rand(i, 513) * 4)].push({ ...base, size: 7 + base.k * 7 });
      continue;
    }
    let cell = r < 0.5 ? 0 : r < 0.75 ? 1 : r < 0.92 ? 2 : deco === 'lantern' || deco === 'valley' ? 3 : 0;
    // 海灘上照參考照片幾乎只有沙：濕沙那一段不長草，乾沙上只有矮矮的濱草叢
    if (deco === 'water' && s > -50) continue;
    if (deco === 'water' && s > -170) cell = r < 0.62 ? 1 : 2;
    cells[cell].push({ ...base, size: (cell === 3 ? 22 : cell === 2 ? 14 : cell === 1 ? 8 : 11) * (0.75 + base.k * 0.6) });
  }
  // 老街：人行道石縫裡零星的小草、樹下的矮草、灌木前面少量草花（併進原本的草和野花，不多開網格）
  const plan = streetPlan(ctx);
  for (const p of plan.grass) cells[p.cell].push(p);
  for (const p of plan.blooms) flowers[p.cell].push(p);
  const grassMat = k.leaf('grass', k.map('grassBlades'), { trans: 0.25, amp: 0.2 });
  cells.forEach((list, cell) => {
    if (!list.length) return;
    const mesh = instances(THREE, k.geo(`tuft${cell}`, () => plant.tuft(THREE, cell)), grassMat, list, { color: grassTone, shadow: false, name: 'grass' });
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  const flowerMat = k.leaf('flowers', k.map('wildflowers'), { trans: 0.15, amp: 0.2 });
  flowers.forEach((list, cell) => {
    if (list.length) group.add(instances(THREE, k.geo(`flower${cell}`, () => plant.flowerTuft(THREE, cell)), flowerMat, list, { color: () => 0xffffff, shadow: false, name: 'wildflowers' }));
  });

  // 灌木、蕨、乾灌木與其他叢生植物
  const bush = (species, variant) => k.geo(`${species}|${variant}`, () => plant.shrub(THREE, species, variant, tier));
  // rim：老街離路多遠以內不放（圓灌木讓到 STREET.rim 以外；螢光綠的竹子和老街不搭，最近的取樣點在老街就整片不放）
  const putShrub = (species, list, { leafMat, bloomMat, tone, bloomTone, shadow = true, name, rim = STREET.plain }) => {
    for (let v = 0; v < 3; v++) {
      const part = list.filter((p, i) => i % 3 === v && !inStreetZone(ctx, p.x, p.y, rim));
      if (!part.length) continue;
      const model = bush(species, v);
      if (model.wood) group.add(instances(THREE, model.wood, k.bark(), part, { name: `${name}-stems`, shadow, color: () => 0xffffff }));
      if (model.leaf) group.add(instances(THREE, model.leaf, leafMat, part, { color: tone, shadow, name }));
      if (model.bloom) group.add(instances(THREE, model.bloom, bloomMat, part, { color: bloomTone ?? (() => 0xe8408f), shadow: false, name: `${name}-bloom` }));
    }
  };
  const green = {
    water: [0x7e8f54, 0x6f804a, 0x8c9a62], trees: [0x7d9a48, 0x97a04a, 0x6a8a44], lantern: [0x6d9a46, 0x7fa84e, 0x5d8a40], valley: [0x8a9a58, 0x9aa865, 0x7d8c4e],
  }[deco] ?? [0x86ad4e];
  const leafMat = k.leaf('leaves', k.map('leaves'), { trans: 0.5 });
  const plantMat = k.leaf('plants', k.map('plantCards'), { trans: 0.3, amp: 1.5 });
  const count = { water: 480, trees: 720, lantern: 520, valley: 380 }[deco] ?? 480;
  const bushes = sites(ctx, 520, count, { clear: 40 }).map((p) => ({ ...p, size: 0.7 + p.k * 0.9, h: p.h - 0.5 }));
  putShrub('round', bushes, { leafMat, tone: (p) => pick(green, p.k), name: 'bushes', rim: STREET.rim });

  if (deco === 'trees') {
    putShrub('fern', sites(ctx, 540, 600, { clear: 34 }).map((p) => ({ ...p, size: 0.9 + p.k * 0.7, h: p.h - 0.2 })), { leafMat: plantMat, tone: () => 0xffffff, name: 'ferns', shadow: false });
    buildFloor(ctx);
  } else if (deco === 'water') {
    // 九重葛只留在靠小鎮那一段（照片裡沒有這麼鮮豔的花，數量減少、葉色壓暗）
    putShrub('bougainvillea', sites(ctx, 550, 36, { clear: 52, test: (p) => p.d < half + 200 && p.s < -420 }).map((p) => ({ ...p, size: 0.9 + p.k * 0.7, h: p.h - 0.3 })), { leafMat, bloomMat: k.leaf('bloom', k.map('blossoms'), { trans: 0.5 }), tone: () => 0x5f8a3e, bloomTone: () => 0x9c5f78, name: 'bougainvillea' });
    putShrub('agave', sites(ctx, 560, 150, { clear: 40, test: (p) => p.s > -340 }).map((p) => ({ ...p, size: 0.8 + p.k * 0.8, h: p.h - 0.2 })), { leafMat: k.plain('agave'), tone: (p) => pick([0xd8ddd2, 0xc6cfc0], p.k), name: 'agave', shadow: true });
    // 海岸的低矮灌木：成片長在沙地上，葉色偏灰綠（照片裡的海岸灌木沒有鮮綠，也沒有花）
    putShrub('round', sites(ctx, 565, 420, { clear: 36 }).map((p) => ({ ...p, size: 0.6 + p.k * 0.6, h: p.h - 0.4 })), { leafMat, tone: (p) => pick([0x7d8a60, 0x6e7d52, 0x8c9870], p.k), name: 'coast-scrub', shadow: false });
    // 沙丘上曬乾的濱草叢
    putShrub('dry', sites(ctx, 575, 300, { clear: 34, test: (p) => p.s > -420 }).map((p) => ({ ...p, size: 0.7 + p.k * 0.8, h: p.h - 0.2 })), { leafMat: plantMat, tone: (p) => pick([0xcfc4a4, 0xbdb292, 0xded3b4], p.k), name: 'dune-grass', shadow: false });
  } else if (deco === 'lantern') {
    putShrub('bamboo', sites(ctx, 570, 80, { clear: 50, test: (p) => p.d < half + 420 }).map((p) => ({ ...p, size: 0.9 + p.k * 0.5, h: p.h - 0.5 })), { leafMat: plantMat, tone: () => 0xffffff, name: 'bamboo', rim: Infinity });
    buildPetals(ctx);
  } else if (deco === 'valley') {
    putShrub('sage', sites(ctx, 580, 560, { clear: 36 }).map((p) => ({ ...p, size: 0.8 + p.k * 0.8, h: p.h - 0.2 })), { leafMat: plantMat, tone: () => 0xffffff, name: 'sage', shadow: false });
    putShrub('dry', sites(ctx, 590, 660, { clear: 36 }).map((p) => ({ ...p, size: 0.8 + p.k * 0.9, h: p.h - 0.2 })), { leafMat: plantMat, tone: (p) => pick([0xd9c9a0, 0xc2ad7d, 0xe0d2ad], p.k), name: 'dry-shrubs', shadow: false });
  }
  if (deco === 'trees' || deco === 'valley') buildSnags(ctx, deco === 'valley' ? 14 : 24);
  buildRocks(ctx);
}

/** 石頭模型（rockModel）最遠的角離中心多遠 */
const ROCK_REACH = 23;

/** 石頭：脊狀雜訊雕出稜角的大石頭，周圍散著幾顆小的，半埋在土裡 */
function buildRocks(ctx) {
  const { THREE, track, group } = ctx;
  const k = plantKit(ctx);
  const deco = track.theme.deco;
  const count = { water: 70, trees: 130, lantern: 100, valley: 230 }[deco] ?? 90;
  const spots = sites(ctx, 700, count, { clear: 40 });
  const list = [];
  spots.forEach((p, i) => {
    const big = 0.45 + p.k ** 2.2 * 1.7;
    const sink = (s) => p.h - 3.5 * s;
    const tilt = () => ({ tilt: (rand(i, 702) - 0.5) * 0.6, tiltX: (rand(i, 703) - 0.5) * 0.6 });
    list.push({ ...p, size: big, h: sink(big), ...tilt(), wide: 1 + rand(i, 701) * 0.3 });
    for (let s = 0; s < 2; s++) {
      if (rand(i, 710 + s) < 0.7) {
        const a = rand(i, 712 + s) * 6.28;
        const o = (11 + rand(i, 714 + s) * 9) * big;
        const sz = big * (0.22 + rand(i, 716 + s) * 0.28);
        const x = p.x + Math.cos(a) * o;
        const y = p.y + Math.sin(a) * o;
        list.push({ x, y, h: groundHeight(track, x, y) - 3.2 * sz, rot: rand(i, 718 + s) * 6.28, k: rand(i, 720 + s), size: sz, wide: 1, ...tilt() });
      }
    }
  });
  // 大石頭半徑可以到 60，照每顆自己的大小留空，才不會壓在護欄上
  const { half } = trackInfo(track);
  const free = list.filter((p) => trackDistance(track, p.x, p.y).d - half - SHOULDER > ROCK_REACH * p.size * p.wide);
  const tones = deco === 'valley' ? [0xc98a64, 0xb87654, 0xd49a70, 0xa8694a] : deco === 'water' ? [0x968c7e, 0x80766a, 0xa89e90] : deco === 'lantern' ? [0x9a958a, 0x8a867c, 0xa9a396] : [0x9a958a, 0x847f76, 0xaaa496];
  const mat = material(ctx, 'rock');
  for (let v = 0; v < 3; v++) {
    const part = free.filter((p, i) => i % 3 === v && !inStreetZone(ctx, p.x, p.y, STREET.plain));
    group.add(instances(THREE, k.geo(`rock${v}`, () => plant.rockModel(THREE, v, k.tier)), mat, part, { color: (p) => pick(tones, p.k), name: 'rocks' }));
  }
}

/** 森林地面：倒木、樹樁和小蘑菇 */
function buildFloor(ctx) {
  const { THREE, track, group } = ctx;
  const k = plantKit(ctx);
  const bark = k.bark();
  const logs = sites(ctx, 730, 16, { clear: 56 }).map((p) => ({ ...p, size: 0.8 + p.k * 0.7, h: p.h + 0.4 }));
  group.add(instances(THREE, k.geo('log', () => plant.logModel(THREE, k.tier)), bark, logs, { name: 'logs', color: () => 0xffffff }));
  const stumps = sites(ctx, 740, 26, { clear: 44 }).map((p) => ({ ...p, size: 0.7 + p.k * 0.9, h: p.h - 0.6 }));
  group.add(instances(THREE, k.geo('stump', () => plant.stumpModel(THREE, k.tier)), bark, stumps, { name: 'stumps', color: () => 0xffffff }));
  // 小蘑菇三五成叢
  const caps = [[], [], []];
  sites(ctx, 750, 44, { clear: 36 }).forEach((p, i) => {
    const kind = i % 3;
    const m = 3 + Math.floor(rand(i, 751) * 4);
    for (let j = 0; j < m; j++) {
      const a = rand(i * 9 + j, 752) * 6.28;
      const o = 1 + rand(i * 9 + j, 753) * 5;
      const x = p.x + Math.cos(a) * o;
      const y = p.y + Math.sin(a) * o;
      caps[kind].push({ x, y, h: groundHeight(track, x, y) - 0.1, rot: rand(i * 9 + j, 754) * 6.28, size: 0.7 + rand(i * 9 + j, 755) * 0.8, tilt: (rand(i * 9 + j, 756) - 0.5) * 0.3, tiltX: (rand(i * 9 + j, 757) - 0.5) * 0.3 });
    }
  });
  const mat = windy(new THREE.MeshLambertMaterial({ vertexColors: true }), ctx.clock, { amp: 0.3 });
  caps.forEach((list, v) => {
    if (list.length) group.add(instances(THREE, k.geo(`mush${v}`, () => plant.mushroomModel(THREE, v)), mat, list, { name: 'toadstools', color: () => 0xffffff, shadow: false }));
  });
}

/** 櫻花落瓣：一小群粉白的點，從高處慢慢飄下來（輕量粒子） */
function buildPetals(ctx) {
  const { THREE, track, q, clock, group } = ctx;
  const trees = treePositions(track).filter((t) => t.kind === 'cherry');
  if (!trees.length) return;
  const per = q.crowd === 1 ? (q.detail >= 2 ? 14 : 8) : 5;
  const pos = [];
  // 老街的落瓣跟著排好的櫻花（接在後面編號，其他地方的落瓣位置不變）
  const picks = [...trees.filter((_, i) => i % 3 === 0), ...streetPlan(ctx).sakura];
  picks.forEach((t, i) => {
    if (!t.street && inStreetZone(ctx, t.x, t.y, STREET.rim)) return;
    for (let j = 0; j < per; j++) {
      const a = rand(i * 31 + j, 800) * 6.28;
      const o = 6 + rand(i * 31 + j, 801) * t.r * 1.8;
      const x = t.x + Math.cos(a) * o;
      const y = t.y + Math.sin(a) * o;
      pos.push(x, groundHeight(track, x, y) + rand(i * 31 + j, 802) * 70, y);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const a = clamp01(1 - (u * u * 4.2 + v * v * 11) * 3.2);
      data.set([255, 232, 240, a * 255], (y * size + x) * 4);
    }
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const mat = new THREE.PointsMaterial({ map, size: 2.6, sizeAttenuation: true, alphaTest: 0.35, depthWrite: true });
  chain(mat, 'petals', (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      float sp = 5.0 + fract( position.x * 0.37 ) * 4.0;
      transformed.y = mod( position.y - uTime * sp, 70.0 ) + ( position.y - mod( position.y, 70.0 ) );
      transformed.x += sin( uTime * 0.7 + position.z * 0.3 ) * 7.0 + uTime * 2.4;
      transformed.z += cos( uTime * 0.6 + position.x * 0.2 ) * 6.0;
      transformed.x = mod( transformed.x - position.x, 60.0 ) - 30.0 + position.x;`);
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'petals';
  pts.frustumCulled = false;
  group.add(pts);
}

// ---------------------------------------------------------------- 天燈山城的老街

/**
 * 老街的斷面（離路緣的距離，路緣是 half）：櫻花一排在 56～80（離中心 172～196）、修剪過的矮灌木中心在 47～51、
 * 人行道石縫小草在 5～24、樹下矮草在 58～86；松樹在房子之間（離路緣 96 以外）和房子後面（160～215）。
 * 牌樓前後 gate 以內不放樹；rim 以內原本隨機長的樹和圓灌木、plain 以內原本的草和石頭讓給這裡排的植栽，竹子整條老街都不放
 */
const STREET = { gate: 60, rim: 430, plain: 160, sakuraGap: [70, 130] };

/** 這一點在不在老街（lantern-scape.js 的 inOldStreet，用最近的取樣點判斷）離路 rim 以內；手機畫質不換，維持原樣 */
function inStreetZone(ctx, x, y, rim, near) {
  const { track } = ctx;
  if (track.theme.deco !== 'lantern' || tierOf(ctx.q) === 0) return false;
  const at = near ?? trackDistance(track, x, y);
  return at.d < trackInfo(track).half + rim && inOldStreet(track, at.index);
}

/** 沿著老街：從第一座牌樓起算的路程 u、往 side 側離中心線 off 的位置；落在水裡、別段路上、隧道橋樑旁就回傳 null */
function streetSpot(track, u, side, off) {
  const { x, y } = streetPoint(track, u, side, off);
  const near = trackDistance(track, x, y);
  if (track.pts[near.index].wall || near.d < off - 6 || waterLine(track, x, y) > -14) return null;
  return { x, y, h: groundHeight(track, x, y), d: near.d, index: near.index };
}

/**
 * 老街的植栽位置（只算一次，放在 ctx.oldStreet）：櫻花左右各一排、間距 70～130 不等；松樹避開房子
 * （lantern-scape.js 的 oldStreetHouses），在房子之間和後面當背景；灌木一叢一叢沿著欄杆外側排
 */
function streetPlan(ctx) {
  if (ctx.oldStreet) return ctx.oldStreet;
  const { track } = ctx;
  const plan = { sakura: [], pines: [], shrubs: [], grass: [], blooms: [] };
  ctx.oldStreet = plan;
  if (track.theme.deco !== 'lantern' || tierOf(ctx.q) === 0) return plan;
  const { half } = trackInfo(track);
  // 老街的頭尾（inOldStreet 判斷），不另外寫死長度
  const along = [];
  for (let u = -3000; u <= 3000; u += track.spacing) if (inOldStreet(track, Math.round(track.gates[0] + u / track.spacing))) along.push(u);
  if (!along.length) return plan;
  const [from, to] = [along[0], along.at(-1)];
  const houses = oldStreetHouses(track);
  const clearOfHouses = (p, gap) => !houses.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < h.r + gap);
  const open = (u, gap) => Math.abs(u) > STREET.gate + gap;
  for (const side of [1, -1]) {
    const s = side > 0 ? 1 : 0;
    // 櫻花：一排，間距不等
    for (let u = from + 30 + rand(s, 1201) * 40, k = 0; u < to - 30; k++) {
      const seed = k * 2 + s;
      const p = open(u, 25) && streetSpot(track, u, side, half + lerp(56, 80, rand(seed, 1202)));
      if (p) plan.sakura.push({ ...p, street: true, r: 28, variant: rand(seed, 1203) < 0.5 ? 0 : 1, size: 1.3 + rand(seed, 1204) * 0.35, rot: rand(seed, 1205) * 6.28, tint: rand(seed, 1206), tilt: (rand(seed, 1207) - 0.5) * 0.08, tiltX: (rand(seed, 1208) - 0.5) * 0.08 });
      u += lerp(...STREET.sakuraGap, rand(seed, 1209));
    }
    // 松樹：房子後面一排（間距 50～100），房子之間的空隙夠寬也種一棵
    const pine = (u, off, size, seed) => {
      const p = open(u, 10) && streetSpot(track, u, side, off);
      if (p && clearOfHouses(p, 8)) plan.pines.push({ ...p, variant: rand(seed, 1213) < 0.5 ? 0 : 1, size, rot: rand(seed, 1214) * 6.28, tint: rand(seed, 1215), tilt: (rand(seed, 1216) - 0.5) * 0.06, tiltX: (rand(seed, 1217) - 0.5) * 0.06 });
    };
    for (let u = from + rand(s, 1210) * 50, k = 0; u < to; k++) {
      const seed = k * 2 + s;
      pine(u, half + lerp(160, 215, rand(seed, 1211)), 1.7 + rand(seed, 1212) * 0.5, seed);
      u += 50 + rand(seed, 1218) * 50;
    }
    const row = houses.filter((h) => h.side === side).sort((a, b) => a.u - b.u);
    row.slice(1).forEach((h, i) => {
      const gap = h.u - h.w / 2 - (row[i].u + row[i].w / 2);
      if (gap > 24) pine((h.u - h.w / 2 + row[i].u + row[i].w / 2) / 2, half + lerp(100, 125, rand(i, 1219 + s)), 1.4 + rand(i, 1220 + s) * 0.4, 500 + i * 2 + s);
    });
    // 矮灌木：一叢接一叢，偶爾空一格；約十分之一開紅、橘小花
    for (let u = from + 8, k = 0; u < to - 8; k++) {
      const seed = k * 2 + s;
      const p = Math.abs(u) > 30 && rand(seed, 1221) > 0.1 && streetSpot(track, u, side, half + lerp(47, 51, rand(seed, 1222)));
      const bloom = rand(seed, 1223) < 0.11;
      if (p) plan.shrubs.push({ ...p, variant: bloom ? 1 : 0, size: 1.1 + rand(seed, 1224) ** 1.5 * 0.8, rot: rand(seed, 1225) * 6.28, tint: bloom ? 0 : rand(seed, 1226) });
      u += 12 + rand(seed, 1227) * 7;
    }
    // 人行道石縫的小草、樹下的矮草、灌木前面少量草花
    for (let u = from, k = 0; u < to; k++) {
      const seed = k * 2 + s;
      const walk = rand(seed, 1231) < 0.5;
      const p = streetSpot(track, u, side, half + (walk ? lerp(5, 24, rand(seed, 1232)) : lerp(58, 86, rand(seed, 1232))));
      if (p) plan.grass.push({ ...p, cell: walk ? 1 : 0, size: walk ? 3 + rand(seed, 1233) * 3 : 6 + rand(seed, 1233) * 4, rot: rand(seed, 1234) * 6.28, tone: pick([0x7d9a4c, 0x6f8f44, 0x8aa458], rand(seed, 1235)), k: 0.5 });
      if (rand(seed, 1236) < 0.18) {
        const q = streetSpot(track, u, side, half + lerp(40, 44, rand(seed, 1237)));
        if (q) plan.blooms.push({ ...q, cell: Math.floor(rand(seed, 1238) * 3), size: 5 + rand(seed, 1239) * 3, rot: rand(seed, 1240) * 6.28 });
      }
      u += 9 + rand(seed, 1241) * 16;
    }
  }
  return plan;
}

/** 幾何離中心軸最遠多少（模型單位）；below 有給時只看這個高度以下的頂點 */
function reachOf(geo, below = Infinity) {
  const p = geo.attributes.position.array;
  let r = 0;
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] < below) r = Math.max(r, Math.hypot(p[i], p[i + 2]));
  return r;
}

/** 老街的櫻花、老松、矮灌木：每種每個變化一個網格（樹皮和葉子同一個圖集），共 6 次繪圖呼叫；
 * 只有櫻花投影（路面上的樹影），房子後面的松樹和矮灌木的影子幾乎看不到，不投影省下畫影子的 4 次呼叫 */
function buildOldStreet(ctx) {
  const plan = streetPlan(ctx);
  if (!plan.sakura.length) return;
  const { THREE, track, q, group } = ctx;
  const k = plantKit(ctx);
  const { half } = trackInfo(track);
  const mat = k.leaf('flora', k.map('streetFlora', q.small * 4), { trans: 0.4 });
  const put = (kind, list, { name, tones, fit, cast = false }) => {
    for (let v = 0; v < plant.STREET_PLANTS[kind]; v++) {
      const part = list.filter((p) => p.variant === v);
      if (!part.length) continue;
      const geo = k.geo(`street|${kind}|${v}`, () => plant.streetPlant(THREE, kind, v, k.tier));
      const reach = reachOf(geo);
      const mesh = instances(THREE, geo, mat, part.map((p) => ({ ...p, h: p.h - 0.6, wide: fit(geo, p, reach) })), { color: (p) => pick(tones, p.tint), name });
      mesh.castShadow = cast;
      group.add(mesh);
    }
  };
  // 櫻花：樹冠可以探過欄杆，但不可以伸到路面上（離路緣至少 4，再留 4 給樹的傾斜），欄杆以內的部分要離地 45 以上
  put('sakura', plan.sakura, {
    name: 'sakura', tones: [0xffffff, 0xfff4f7, 0xf6e6f2, 0xffdce8, 0xffe8ee], cast: true,
    fit: (geo, p, reach) => Math.max(0.55, Math.min(1.05, (p.d - half - 8) / (reach * p.size), (p.d - half - SHOULDER - 2) / Math.max(1, reachOf(geo, 45 / p.size) * p.size))),
  });
  put('oldpine', plan.pines, { name: 'old-pines', tones: [0xffffff, 0xeef2e6, 0xe6ece8], fit: () => 0.9 });
  // 灌木：深綠、黃綠交錯（開花的 tint 是 0，取到第一個白色不染，花才是紅、橘色）；外緣不碰到燈柱（離路緣 33）
  put('shrub', plan.shrubs, {
    name: 'street-shrubs', tones: [0xffffff, 0xd0dcd0, 0xeceedc, 0xdce4d0],
    fit: (geo, p, reach) => Math.min(1, (p.d - half - 35) / (reach * p.size)),
  });
}

/** 把整張地圖的植物種上去 */
export function buildFoliage(ctx) {
  const { track, q, neon } = ctx;
  if (neon || ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn) return; // 海盜港、蘑菇精靈村、礦車遊樂園自己擺植物與小物（pirate-bay.js、fairy-forest.js、mine-valley.js）
  const { deco } = track.theme;
  const wild = deco === 'trees';
  const far = scatter(track, {
    seed: 410, count: q.farTrees * 5, clear: 60, box: [-1200, -1200, WORLD.w + 1200, WORLD.h + 1200],
    test: (p) => {
      const out = outside(p.x, p.y);
      return out > 48 && out < 1100 && p.s < -120 && !tooSteep(track, p.x, p.y) && (wild || fbm(p.x / 400, p.y / 400, 2, 8) > 0.5);
    },
  // 峽谷的遠景照參考照片只有稀疏的灌木，樹不可以長成一片林子
  }).slice(0, wild ? q.farTrees : Math.round(q.farTrees * (deco === 'valley' ? 0.4 : 0.6))).map((p, i) => {
    const k = rand(i, 411);
    const kind = wild ? (k < 0.78 ? 'pine' : 'leaf') : deco === 'lantern' ? (k < 0.6 ? 'pine' : 'cherry') : deco === 'valley' ? 'pine' : p.s > -380 && p.y > 1000 ? 'palm' : 'leaf';
    return { x: p.x, y: p.y, r: 15 + p.k * 13, kind };
  });
  // 森林：近處的樹（treePositions）已避開建築；遠處的樹這裡再濾一次
  const sites = wild ? forestSites(track) : [];
  const clearOf = (t) => !sites.length || !blockedByBuilding(sites, t);
  const inner = treePositions(track).filter((_, i) => q.crowd === 1 || i % 3 === 0);
  const farClear = far.filter(clearOf);
  if (inner.length || farClear.length) buildTrees(ctx, inner, farClear);
  buildOldStreet(ctx);
  buildUndergrowth(ctx);
}

// ---------------------------------------------------------------- 給城市用

/**
 * 行道樹
 * @param {any} ctx buildScenery 的 ctx
 * @param {Array<{x:number,y:number,h:number,size:number}>} list x、y 是 2D 座標，h 是地面高度，size 是樹高（世界單位，一層樓約 30）
 */
export function streetTrees(ctx, list) {
  const { THREE, group } = ctx;
  const k = plantKit(ctx);
  const out = [];
  // 夜景的行道樹是被街燈從下面打亮的，照參考照片要偏暖黃綠（約 #6F8F52），不是白天那種飽和的綠。
  // 夜裡只有月光和天光，單靠顏色會整棵變黑影，所以另外給葉子一點自發光，當作街燈的回光
  const tones = ctx.neon ? [0x93ad66, 0x86a05c, 0xa3bb78] : [0x6fa23f, 0x5f9a3a, 0x7fae46];
  // 賽道邊的用完整模型，遠一點的用簡化模型
  const reach = trackInfo(ctx.track).half + 104;
  const near = (t) => k.tier > 1 && trackDistance(ctx.track, t.x, t.y).d < reach;
  for (let v = 0; v < 6; v++) {
    const lod = v < 3 ? 0 : 1;
    const part = list.filter((t, i) => i % 3 === v % 3 && near(t) === !lod).map((t, i) => ({ ...t, rot: rand(i + v * 99, 900) * 6.28, size: (t.size ?? 50) / 100, k: rand(i + v * 99, 901) }));
    if (!part.length) continue;
    const model = k.geo(`street|${v}`, () => plant.tree(THREE, 'street', v % 3, lod, k.tier));
    out.push(instances(THREE, model.wood, k.bark(), part, { name: 'street-trunks', color: () => 0xffffff }));
    const leaf = ctx.neon
      ? k.leaf('leaves-night', k.map('leaves'), { trans: 0.5, emissive: 0x1b2512 })
      : k.leaf('leaves', k.map('leaves'), { trans: 0.5 });
    out.push(instances(THREE, model.leaf, leaf, part, { name: 'street-crowns', color: (t) => pick(tones, t.k) }));
  }
  for (const m of out) group.add(m);
  return out;
}

/**
 * 樹籬（長約 24、高約 9 的綠牆，size 是倍率）
 * @param {Array<{x:number,y:number,h:number,rot?:number,size?:number}>} list
 */
export function hedges(ctx, list) {
  const { THREE, group } = ctx;
  const k = plantKit(ctx);
  const model = k.geo('hedge', () => plant.hedgeModel(THREE, k.tier));
  const solid = windy(new THREE.MeshLambertMaterial({ vertexColors: true }), ctx.clock, { amp: 0.2 });
  const out = [
    instances(THREE, model.wood, solid, list, { name: 'hedges', color: () => 0xffffff }),
    instances(THREE, model.leaf, k.leaf('leaves', k.map('leaves'), { trans: 0.5 }), list, { name: 'hedge-leaves', color: (t, i) => pick([0x6f9a3e, 0x5e8c38, 0x7aa545], rand(i, 910)) }),
  ];
  for (const m of out) group.add(m);
  return out;
}

/**
 * 植栽箱（箱子長 16、寬 6、高 6，上面一排小灌木）
 * @param {Array<{x:number,y:number,h:number,rot?:number,size?:number}>} list
 */
export function planters(ctx, list) {
  const { THREE, group } = ctx;
  const k = plantKit(ctx);
  const model = k.geo('planter', () => plant.planterModel(THREE, k.tier));
  const out = [
    instances(THREE, model.box, material(ctx, 'concrete'), list, { name: 'planters' }),
    instances(THREE, model.leaf, k.leaf('leaves', k.map('leaves'), { trans: 0.5 }), list, { name: 'planter-leaves', color: (t, i) => pick([0x6f9a3e, 0x7fae46, 0x5e8c38], rand(i, 911)) }),
  ];
  for (const m of out) group.add(m);
  return out;
}
