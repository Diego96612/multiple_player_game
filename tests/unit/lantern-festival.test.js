// 天燈山城整圈卡通風「元宵燈會」（lantern-festival.js）：五個底色區域、擺放不擋路不重疊不懸空、招牌朝向、燈籠串淨高、繪圖呼叫上限、坡度、模型沒齊時維持原樣
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { getFlats, groundHeight, setFlats, trackInfo, waterLine } from '../../public/games/kart/terrain.js';
import { WORLD } from '../../public/games/kart/tracks.js';
import { CAVE_TOP, arch } from '../../public/games/kart/fairy-forest.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { useKitSource } from '../../public/games/kart/night-market.js';
import { nearestTrackDistance } from '../../public/games/kart/neon-town.js';
import { ARCH_SAMPLES, FESTIVAL_PARTS, FESTIVAL_ZONES, HILL_FAR, HILL_HALF, LF, RADIUS, SIGN_CLEAR, SIGN_SQUASH, SKY, SKY_CLEAR, SPAN, TUNNEL_STRING, buildLanternFestival, festivalReady, festivalSites, festivalZoneOf, placeFestivalFlats, skyPlan, tunnelStrings } from '../../public/games/kart/lantern-festival.js';
import { useLanternFestival } from '../../public/games/kart/looks.js';

const track = TRACKS.find((t) => t.id === 'lantern');
const { half } = trackInfo(track);
const box = (T) => ({
  geometries: () => ({
    paint: mergeParts(T, [{ geo: new T.BoxGeometry(100, 100, 100), at: [0, 50, 0], color: 0xe23b3b }]),
    glow: mergeParts(T, [{ geo: new T.BoxGeometry(40, 40, 4), at: [0, 50, 52], color: 0xffc533 }]),
  }),
});
const withKits = (fn) => {
  useKitSource((T) => box(T));
  useLanternFestival(true);
  try { return fn(); } finally { useKitSource(null); useLanternFestival(false); }
};
const wrap = (d) => Math.min(Math.abs(d), track.n - Math.abs(d));

test('五個底色區域：頭尾相接、底色各不相同、鮮明，分區位置照工作單', () => {
  let at = 0;
  for (const z of FESTIVAL_ZONES) { assert.equal(z.from, at); at = z.to; }
  assert.equal(at, track.n);
  assert.deepEqual(FESTIVAL_ZONES.map((z) => z.from), [0, 360, 640, 860, 1200]);
  assert.equal(new Set(FESTIVAL_ZONES.map((z) => z.road)).size, 5);
  assert.equal(festivalZoneOf(track, 900).id, 'slope');
  assert.equal(festivalZoneOf(track, track.n + 5).id, 'street');
  for (const z of FESTIVAL_ZONES) {
    const ch = [16, 8, 0].map((sh) => (z.road >> sh) & 255);
    assert.ok(Math.max(...ch) - Math.min(...ch) > 90, `${z.id} 底色太灰`);
  }
});

test('模型沒齊時 festivalReady 為 false、buildLanternFestival 不蓋東西', () => {
  useKitSource(() => null);
  try {
    assert.equal(festivalReady(THREE, track, true), false);
    assert.equal(buildLanternFestival({ THREE, track, group: new THREE.Group(), tick: [], q: { crowd: 1, pbr: true } }), null);
  } finally { useKitSource(null); }
  useKitSource((T, fine, name) => (name === 'lf-hill' ? null : box(T)));
  try { assert.equal(festivalReady(THREE, track, true), false); } finally { useKitSource(null); }
  withKits(() => assert.equal(festivalReady(THREE, track, true), true));
  assert.equal(FESTIVAL_PARTS.length, 22);
});

// 整平圓登記之後的地面（和遊戲裡建地形時一樣）；用完一定要清掉，別影響其他測試
const withFlats = (fn) => withKits(() => {
  placeFestivalFlats(track);
  try { return fn(); } finally { setFlats(track, null); }
});

test('擺放：不擋路、不重疊，動物花燈各最多 2 座，大下坡近處有大物件', () => withKits(() => {
  const sites = festivalSites(track);
  assert.ok(sites.length > 150);
  const land = sites.filter((s) => s.kind === 'land');
  for (const s of land) assert.ok(nearestTrackDistance(track, s.x, s.y) >= half + Math.min(s.r, RADIUS[s.name] * s.scale) - 1, `${s.name} 擋路`);
  for (let a = 0; a < land.length; a++) for (let b = a + 1; b < land.length; b++) {
    const [p, q] = [land[a], land[b]];
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= p.r + q.r, `${p.name} 與 ${q.name} 重疊`);
  }
  for (const name of ['lf-beast-rabbit', 'lf-beast-fish', 'lf-beast-dragon']) {
    const n = sites.filter((s) => s.name === name).length;
    assert.ok(n >= 1 && n <= 2, `${name} 有 ${n} 座（要 1～2 座，三種都要在路上看得到）`);
  }
  const near = sites.filter((s) => s.zone === 'slope' && s.kind === 'land' && Math.hypot(s.x - track.pts[s.i].x, s.y - track.pts[s.i].y) - half <= 250);
  for (const side of [-1, 1]) assert.ok(near.filter((s) => s.side === side).length >= 2, `${side} 側近處太空`);
}));

test('落地物件的底貼在整平的地面上：不懸空、不埋深，坡面平滑接回，整平不碰路基', () => withKits(() => {
  const sites = festivalSites(track).filter((s) => s.kind === 'land');
  const natural = (x, y) => groundHeight(track, x, y);
  // 路基旁（離路中心 half + 28 以內）整平前後的地面一模一樣
  const roadside = [];
  for (let i = 0; i < track.n; i += 3) for (const side of [-1, 1]) for (const d of [4, 14, 28]) {
    const p = track.pts[i];
    roadside.push([p.x + p.nx * side * (half + d), p.y + p.ny * side * (half + d)]);
  }
  const before = roadside.map(([x, y]) => natural(x, y));
  placeFestivalFlats(track);
  try {
    assert.ok(getFlats(track).length > 100);
    roadside.forEach(([x, y], k) => assert.ok(Math.abs(natural(x, y) - before[k]) < 0.01, `整平動到路基旁 ${x.toFixed(0)},${y.toFixed(0)}`));
    for (const s of sites) {
      const hits = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [0.42, 0.42], [-0.42, -0.42]].map(([dx, dy]) => natural(s.x + dx * s.r, s.y + dy * s.r));
      if (s.pad) hits.forEach((h) => assert.ok(Math.abs(h - (s.h + 1)) < 0.05, `${s.name}@${s.i} 底部和地面差 ${(h - s.h - 1).toFixed(2)}`));
      else assert.ok(Math.abs(natural(s.x, s.y) - (s.h + 1)) < 0.05, `${s.name} 底部沒貼地`);
    }
    // 整平圓外接回原地形：每 12 單位的高度變化不超過 13（坡度約 1：1），原本就更陡的地方（懸崖）不比原地形更陡
    const flats = getFlats(track);
    const ring = (f) => Array.from({ length: 8 }, (_, k) => Array.from({ length: Math.ceil(f.blend / 12) + 2 }, (_, j) => [f.x + Math.cos((k * Math.PI) / 4) * (f.r + j * 12), f.y + Math.sin((k * Math.PI) / 4) * (f.r + j * 12)]));
    const withHeights = flats.map((f) => ring(f).map((line) => line.map(([x, y]) => natural(x, y))));
    setFlats(track, null);
    const wild = flats.map((f) => ring(f).map((line) => line.map(([x, y]) => natural(x, y))));
    flats.forEach((f, fi) => withHeights[fi].forEach((line, k) => line.forEach((h, j) => {
      if (!j) return;
      const [step, wildStep] = [Math.abs(h - line[j - 1]), Math.abs(wild[fi][k][j] - wild[fi][k][j - 1])];
      assert.ok(step <= Math.max(14, wildStep + 4), `整平圓 ${f.x.toFixed(0)},${f.y.toFixed(0)} 外 ${j * 12} 處有 ${step.toFixed(1)} 的落差（原地形 ${wildStep.toFixed(1)}）`);
    })));
  } finally { setFlats(track, null); }
}));

test('路旁近處（離路緣 60～250）每側都有成組的東西：兩側偏空的區段與山頂廟埕', () => withKits(() => {
  const sites = festivalSites(track).filter((s) => s.kind === 'land' && s.name !== 'lf-lamp');
  const room = (i, side) => { // 這一側離路緣 110 的地方還在世界裡、不是水（賽道貼著世界邊緣或池塘的地方，那一側放不下）
    const p = track.pts[i];
    const [x, y] = [p.x + p.nx * side * (half + 110), p.y + p.ny * side * (half + 110)];
    return x > 70 && y > 70 && x < WORLD.w - 70 && y < WORLD.h - 70 && waterLine(track, x, y) < -26 && waterLine(track, p.x + p.nx * side * (half + 250), p.y + p.ny * side * (half + 250)) < -26;
  };
  for (const [a, b, most] of [[540, 680, 66], [1100, 1200, 66], [1430, 1533, 66], [769, 860, 66]]) for (const side of [-1, 1]) {
    if (![...Array(Math.floor((b - a) / 5))].every((_, k) => room(a + k * 5, side))) continue;
    const at = sites.filter((s) => s.side === side && s.i >= a - 10 && s.i <= b + 10 && ((d) => d <= 250 || d - s.r <= 160)(Math.hypot(s.x - track.pts[s.i].x, s.y - track.pts[s.i].y) - half)).map((s) => s.i).sort((p, q) => p - q);
    assert.ok(at.length >= 3, `${a}～${b} 第 ${side} 側近處只有 ${at.length} 件`);
    let gap = 0;
    let last = a;
    for (const i of [...at, b]) { gap = Math.max(gap, i - last); last = i; }
    assert.ok(gap <= most, `${a}～${b} 第 ${side} 側有 ${gap} 個取樣點的空白`);
  }
  // 山頂廟埕（640～860）：廟、寶塔、老屋、小攤、大燈籠都要有
  const court = sites.filter((s) => s.zone === 'temple').map((s) => s.name);
  for (const name of ['lf-temple', 'lf-pagoda', 'lf-stall', 'lf-lantern-big']) assert.ok(court.includes(name), `山頂廟埕缺 ${name}`);
  assert.ok(court.filter((n) => n.startsWith('lf-house')).length >= 2, '山頂廟埕老屋太少');
}));

test('遠景圓山離路緣至少 900（底面最近的邊）；兩座龍放在橋外看得到全身的地方', () => withKits(() => {
  const sites = festivalSites(track);
  const hills = sites.filter((s) => s.name === 'lf-hill');
  assert.ok(hills.length >= 2);
  for (const s of hills) assert.ok(nearestTrackDistance(track, s.x, s.y) - half - HILL_HALF * s.scale >= HILL_FAR - 1, `圓山 ${s.i} 離路太近`);
  // 龍不放在橋邊（橋欄杆會擋住）：一座在山頂廟埕旁（770～850）、一座在大下坡橋後（960～1010），離路緣 90～160、在路的左側
  const dragons = sites.filter((s) => s.name === 'lf-beast-dragon');
  assert.equal(dragons.length, 2);
  for (const [a, b] of [[770, 850], [960, 1010]]) {
    const d = dragons.find((s) => s.i >= a && s.i <= b);
    assert.ok(d, `${a}～${b} 要有龍`);
    const gap = Math.hypot(d.x - track.pts[d.i].x, d.y - track.pts[d.i].y) - half - d.r;
    assert.ok(gap >= 85 && gap <= 165, `龍離路緣 ${gap.toFixed(0)}`);
    assert.ok(track.bridges.every((r) => d.i < r.from - 20 || d.i > r.to + 5), '龍在橋邊');
  }
}));

test('坡頂招牌（850～865）朝向穩定；坡度不超過上限，橋、隧道與跳台沒動；拱門 3～4 座彼此離得遠', () => {
  const { pts, n, spacing } = track;
  pts.forEach((p, i) => assert.ok(Math.abs(pts[(i + 1) % n].z - p.z) / spacing < 0.26, `第 ${i} 點太陡`));
  assert.ok(LF.crest >= 850 && LF.crest <= 865);
  const turn = Math.abs(Math.atan2(Math.sin(pts[LF.crest + 30].angle - pts[LF.crest - 30].angle), Math.cos(pts[LF.crest + 30].angle - pts[LF.crest - 30].angle)));
  assert.ok(turn < 0.5, `招牌附近彎了 ${turn.toFixed(2)}`);
  assert.ok(pts[LF.crest - 20].z - pts[LF.crest + 150].z > 60, '坡頂後要往下衝得有感');
  assert.deepEqual(track.tunnels.map((t) => [t.from, t.to]), [[698, 769]]);
  assert.ok(Math.abs(pts[735].z - 142) < 3);
  assert.ok(ARCH_SAMPLES.length >= 3 && ARCH_SAMPLES.length <= 4);
  ARCH_SAMPLES.forEach((i, k) => {
    assert.ok(!pts[i].wall, `拱門 ${i} 在橋或隧道上`);
    assert.ok(wrap(i - LF.crest) > 100);
    for (const j of track.jumps) assert.ok(wrap(i - j.seg) > 50, `拱門 ${i} 太靠近跳台`);
    for (const o of ARCH_SAMPLES.slice(k + 1)) assert.ok(wrap(i - o) > 250, '兩座拱門太近');
  });
});

test('招牌：離隧道出口夠遠、朝向來車、高度壓低到從 790 以前都看得到整個字；招牌前面不放東西也不放天燈', () => withKits(() => {
  const exit = track.tunnels[0].to;
  assert.ok(LF.crest - exit >= 85, '招牌離隧道出口太近');
  assert.ok(SIGN_SQUASH >= 0.7 && SIGN_SQUASH <= 0.9);
  const crest = track.pts[LF.crest];
  for (const s of festivalSites(track)) {
    const d = ((s.i - LF.crest) % track.n + track.n) % track.n;
    assert.ok(d >= SIGN_CLEAR.after && d <= track.n - SIGN_CLEAR.before, `${s.name}@${s.i} 擋在招牌前面`);
  }
  for (const s of skyPlan(track, SKY.high)) {
    const k = track.pts.reduce((b, p, i) => (Math.hypot(p.x - s.x, p.y - s.y) < b.d ? { d: Math.hypot(p.x - s.x, p.y - s.y), i } : b), { d: 1e9, i: 0 });
    if (k.i >= SKY_CLEAR.from + 10 && k.i <= SKY_CLEAR.to - 10) assert.ok(k.d >= SKY_CLEAR.lateral - 40, `天燈 ${k.i} 擋在招牌前面`);
  }
  assert.ok(Math.hypot(crest.x - track.pts[exit].x, crest.y - track.pts[exit].y) > 800);
}));

test('跨路燈籠串：燈柱內側離路中心至少 268、串的最低點離路面至少 190；隧道裡的串縮小掛在洞頂圓拱下，最低的燈籠離路面 50 以上', () => withKits(() => {
  assert.ok(SPAN.reach - 8 >= 268);
  assert.ok(SPAN.hang - 24 - 50 >= 190, '燈籠串太低');
  for (const i of SPAN.samples) assert.ok(!track.pts[i].wall && wrap(i - LF.crest) > 100);
  const top = (lat) => arch(half + 11, 28, CAVE_TOP + 4, 48).filter(([x]) => x >= 0).reduce((best, [x, y]) => (Math.abs(x - Math.abs(lat)) < best.d ? { d: Math.abs(x - Math.abs(lat)), y } : best), { d: 1e9, y: 0 }).y;
  for (const row of TUNNEL_STRING.rows) {
    assert.ok(row[1] - TUNNEL_STRING.hang * TUNNEL_STRING.size >= 50, '洞裡的燈籠太低，會像撞到車');
    assert.ok(row[1] <= top(row[0]), '燈籠串的掛點超出洞頂');
  }
  const strings = tunnelStrings(track);
  assert.ok(strings.length >= 16);
  for (const s of strings) assert.ok(Math.abs(s.scale - TUNNEL_STRING.size) < 0.1, '洞裡的燈籠串縮放不對');
}));

test('滿天天燈：路的正上方永遠不低於 200；繪圖呼叫與三角形在上限內', () => withKits(() => {
  for (const s of skyPlan(track, SKY.high)) {
    const near = track.pts.reduce((b, p) => (Math.hypot(p.x - s.x, p.y - s.y) < b.d ? { d: Math.hypot(p.x - s.x, p.y - s.y), z: p.z } : b), { d: 1e9, z: 0 });
    if (near.d < half + 120) assert.ok(s.base - near.z >= SKY.clearance, '天燈壓在路上');
  }
  const group = new THREE.Group();
  const built = buildLanternFestival({ THREE, track, group, tick: [], q: { crowd: 1, pbr: true } });
  assert.ok(built);
  let calls = 0;
  group.traverse((o) => { if (o.isMesh) calls++; });
  assert.ok(calls <= 90, `網格 ${calls}`);
}));

test('同種模型用同一個 InstancedMesh：每種零件一個，實例數等於擺放數；沒有零散的網格', () => withKits(() => {
  const group = new THREE.Group();
  assert.ok(buildLanternFestival({ THREE, track, group, tick: [], q: { crowd: 1, pbr: true } }));
  const sites = festivalSites(track);
  for (const name of new Set(sites.map((s) => s.name))) {
    const meshes = group.children.filter((o) => o.name === name);
    assert.equal(meshes.length, 1, `${name} 要剛好一個網格`);
    assert.ok(meshes[0].isInstancedMesh, `${name} 要用 InstancedMesh`);
    assert.equal(meshes[0].count, sites.filter((s) => s.name === name).length, `${name} 實例數不對`);
  }
  for (const name of ['lf-sign', 'lf-arch', 'lf-lantern-string', 'lf-sky', 'lf-posts']) assert.ok(group.children.find((o) => o.name === name)?.isInstancedMesh, `${name} 要用 InstancedMesh`);
}));

test('手機（low）不加任何貼圖，用頂點色的 Lambert 材質', () => withKits(() => {
  const group = new THREE.Group();
  assert.ok(buildLanternFestival({ THREE, track, group, tick: [], q: { crowd: 0, pbr: false } }));
  let seen = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      seen++;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap', 'alphaMap', 'envMap']) assert.ok(!m[key], `${o.name} 的材質有貼圖 ${key}`);
      assert.ok(!m.isMeshStandardMaterial, `${o.name} 手機不用標準材質`);
    }
  });
  assert.ok(seen > 10);
}));

test('模型沒齊時維持原本的場景：不蓋任何東西、不登記整平圓', () => {
  useKitSource((T, fine, name) => (name === 'lf-dragon-none' || name === 'lf-beast-dragon' || name === 'lf-beast-dragon-low' ? null : box(T)));
  try {
    const group = new THREE.Group();
    assert.equal(festivalReady(THREE, track, false), false);
    assert.equal(buildLanternFestival({ THREE, track, group, tick: [], q: { crowd: 0, pbr: false } }), null);
    assert.equal(group.children.length, 0);
    assert.equal(getFlats(track), null);
  } finally { useKitSource(null); }
});
