// 森林S彎的三棟地標木屋與瞭望樹屋搬到路邊：離路距離、四棟分散、不壓到任何一段路與其他建築、
// 樹與草不長進房子、正面朝來車、地面整平、手機用 -low 版
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { barriers, groundHeight, trackInfo, treePositions, waterLine } from '../../public/games/kart/terrain.js';
import { CABIN_SCALE, FOOTPRINT, FRONT_FAN, ONCOMING_TURN, blockedByBuilding, forestSites, lodgeSites, millSites, oncoming } from '../../public/games/kart/sites.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的森林（備用路徑）：讓蘑菇精靈村的模型載不到，沿用舊森林；新場景的測試在 fairy-forest.test.js
useKitSource(() => null);

const track = TRACKS.find((t) => t.theme.deco === 'trees');
const { pts, n } = track;
const half = track.width / 2;
const info = trackInfo(track);
const homes = info.landmarks.filter((m) => m.type === 'cabin' || m.type === 'greattree');
const cabins = homes.filter((m) => m.type === 'cabin');
const lookout = homes.find((m) => m.type === 'greattree');
const deg = (rad) => (rad * 180) / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 到整條賽道「所有」取樣點的最短距離（8 字交叉、上下層的路也算，不只看最近點） */
function roadDistance(x, y) {
  let best = Infinity;
  let at = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(pts[i].x - x, pts[i].y - y);
    if (d < best) {
      best = d;
      at = i;
    }
  }
  return { d: best, index: at };
}

/** 點到線段的距離 */
function segmentDistance(x, y, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
}

test('森林有三棟地標木屋與一座瞭望樹屋，掛字牌的是第二棟（cabin1）', () => {
  assert.equal(cabins.length, 3);
  assert.ok(lookout);
  assert.equal(track.id, 'forest');
});

test('離路中心的距離：路寬/2 ＋ 建築半徑 ＋ 40 到 路寬/2 ＋ 172 之間（用整條賽道所有點算）', () => {
  for (const m of homes) {
    const { d } = roadDistance(m.x, m.y);
    assert.ok(d >= half + m.r + 40, `${m.type} 離路 ${d.toFixed(0)}，下限 ${half + m.r + 40}`);
    // 上限照路緣算（路寬 176 時就是原本的 260），路加寬時建築跟著往外移，離路緣的距離不變
    assert.ok(d <= half + 172, `${m.type} 離路 ${d.toFixed(0)}，上限 ${half + 172}`);
  }
});

test('四棟分散在賽道不同的四段：沿賽道的距離彼此至少差一圈的 15%', () => {
  const at = homes.map((m) => roadDistance(m.x, m.y).index);
  for (let i = 0; i < at.length; i++) {
    for (let j = i + 1; j < at.length; j++) {
      const gap = Math.abs(at[i] - at[j]);
      const around = Math.min(gap, n - gap);
      assert.ok(around >= n * 0.15, `第 ${i}、${j} 棟只差 ${((around / n) * 100).toFixed(1)}%`);
    }
  }
});

test('不壓到路面、護欄、跨路大門、橋與隧道、看台、帳篷、水面與瀑布', () => {
  const wall = barriers(track);
  for (const m of homes) {
    // 路面與護欄：每個取樣點兩側的護欄位置都在佔地之外
    for (let i = 0; i < n; i++) {
      assert.ok(Math.hypot(pts[i].x - m.x, pts[i].y - m.y) > half + 4 + m.r * 0.5, `${m.type} 壓到路面`);
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const bx = pts[i].x + pts[i].nx * side * wall[k][i];
        const by = pts[i].y + pts[i].ny * side * wall[k][i];
        assert.ok(Math.hypot(bx - m.x, by - m.y) >= m.r, `${m.type} 壓到護欄（取樣點 ${i}）`);
      }
    }
    // 跨路大門：龍門架橫跨整個路寬再加 74，兩端各有柱子
    for (const g of track.gates) {
      const p = pts[g];
      const reach = half + 37;
      const a = [p.x - p.nx * reach, p.y - p.ny * reach];
      const b = [p.x + p.nx * reach, p.y + p.ny * reach];
      assert.ok(segmentDistance(m.x, m.y, a, b) > m.r + 40, `${m.type} 太靠近跨路大門 ${g}`);
    }
    // 橋、隧道：離橋面與隧道的路段都在佔地之外（路段上的點已包含在上面，這裡再留一段外緣）
    for (const p of pts.filter((q) => q.bridge || q.tunnel)) assert.ok(Math.hypot(p.x - m.x, p.y - m.y) > half + m.r, `${m.type} 太靠近橋或隧道`);
    // 水面：佔地中心與外緣一圈都在乾地上
    assert.ok(waterLine(track, m.x, m.y) < -120, `${m.type} 在水邊`);
    for (let a = 0; a < 12; a++) assert.ok(waterLine(track, m.x + Math.cos(a) * m.r, m.y + Math.sin(a) * m.r) < -60, `${m.type} 佔地碰到水`);
    // 看台、帳篷與其他地標
    for (const o of info.landmarks) {
      if (o === m) continue;
      assert.ok(Math.hypot(o.x - m.x, o.y - m.y) >= o.r + m.r, `${m.type} 壓到 ${o.type}`);
    }
    // 瀑布（themes.js 的 buildForest 寫死的兩條，落水處是水面）
    for (const [a, b] of [[[3950, 660], [3770, 660]], [[3380, 240], [3600, 240]]]) assert.ok(segmentDistance(m.x, m.y, a, b) > m.r + 100, `${m.type} 太靠近瀑布`);
  }
});

test('不擋到彎道內側的視線：賽道上任兩點（相隔 400 內）的連線都不穿過建築佔地', () => {
  const span = Math.round(400 / track.spacing);
  for (const m of homes) {
    for (let i = 0; i < n; i += 2) {
      const a = pts[i];
      const b = pts[(i + span) % n];
      assert.ok(segmentDistance(m.x, m.y, [a.x, a.y], [b.x, b.y]) > m.r, `${m.type} 擋到取樣點 ${i} 的視線`);
    }
  }
});

test('正面朝向開過來的車：從垂直對著路再往來車方向轉 25～45 度，來車在正面前方的扇形內', () => {
  assert.ok(ONCOMING_TURN * 57.2958 >= 25 && ONCOMING_TURN * 57.2958 <= 45);
  for (const m of homes) {
    const { index } = roadDistance(m.x, m.y);
    const p = pts[index];
    const front = oncoming(track, m.x, m.y);
    const toRoad = Math.atan2(p.x - m.x, p.y - m.y);
    const turn = deg(wrap(front - toRoad));
    assert.ok(Math.abs(turn) >= 25 && Math.abs(turn) <= 45, `${m.type} 與垂直路的夾角 ${turn.toFixed(1)}`);
    // 轉的方向是來車那一邊（行進方向的反面）：正面向量與行進方向的內積為負
    const fx = Math.sin(front);
    const fy = Math.cos(front);
    assert.ok(fx * Math.cos(p.angle) + fy * Math.sin(p.angle) < 0, `${m.type} 轉錯邊`);
    // 到達前 200～350 的路上往前看，看到的是正面（來車方向與正面夾角小於 45 度）
    for (const back of [20, 25, 30, 35]) {
      const c = pts[(index - back + n) % n];
      const dir = Math.atan2(c.x - m.x, c.y - m.y);
      assert.ok(Math.abs(deg(wrap(dir - front))) < 45, `${m.type} 在 ${back * 10} 前看不到正面`);
    }
  }
});

test('從來車方向看過去沒有東西擋著：到達前 200～350 的路上，樹與地形都不擋住房子', () => {
  const trees = treePositions(track);
  for (const m of homes) {
    const { index } = roadDistance(m.x, m.y);
    for (const back of [20, 25, 30, 35]) {
      const c = pts[(index - back + n) % n];
      // 樹：視線（相機到房子的線段）離每棵樹的樹冠至少一個樹冠半徑
      for (const t of trees) assert.ok(segmentDistance(t.x, t.y, [c.x, c.y], [m.x, m.y]) > t.r * 0.7, `${m.type} 的視線被樹擋住（${t.x | 0}, ${t.y | 0}）`);
      // 地形：車後 100、高 56 的相機看房子約 20 高的位置，中間的地面不可高過視線
      const camH = c.z + 56;
      const target = m.z + 20;
      for (let k = 1; k < 24; k++) {
        const f = k / 24;
        const gx = c.x + (m.x - c.x) * f;
        const gy = c.y + (m.y - c.y) * f;
        assert.ok(groundHeight(track, gx, gy) + 4 < camH + (target - camH) * f, `${m.type} 被地形擋住（往前 ${back * 10}、第 ${k} 格）`);
      }
    }
  }
});

test('樹、灌木不長進房子也不擋正面扇形；林間木屋群與磨坊不跟地標建築重疊', () => {
  const sites = forestSites(track);
  const big = sites.filter((s) => s.reach);
  assert.equal(big.length, 4, '四棟都有加長的正面扇形');
  for (const t of treePositions(track)) {
    assert.equal(blockedByBuilding(sites, t), false);
    for (const s of big) assert.ok(Math.hypot(t.x - s.x, t.y - s.y) >= s.r + t.r, '樹長進地標建築');
  }
  // 扇形的長度蓋得到來車前方約 350 的路面
  for (const s of big) assert.ok(s.reach >= 400 && FRONT_FAN.half > 0.4);
  for (const l of lodgeSites(track, 18)) for (const s of big) assert.ok(Math.hypot(l.x - s.x, l.y - s.y) >= s.r + 46 * l.size, '林間木屋壓到地標建築');
  for (const w of millSites(track, 6)) for (const s of big) assert.ok(Math.hypot(w.x - s.x, w.y - s.y) >= s.r + 68, '磨坊壓到地標建築');
});

test('地面：佔地內地形高低差小，建築底部貼地（不浮空、不埋進土裡）', () => {
  for (const m of homes) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let a = 0; a < 16; a++) {
      for (const f of [0, 0.4, 0.7, 1]) {
        const h = groundHeight(track, m.x + Math.cos((a / 16) * Math.PI * 2) * m.r * f, m.y + Math.sin((a / 16) * Math.PI * 2) * m.r * f);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    assert.ok(hi - lo < 1.5, `${m.type} 佔地內高低差 ${(hi - lo).toFixed(2)}`);
    // 地標的基準高度就是地面，模型底部的石基往下埋，不會浮空
    assert.ok(Math.abs(m.z - groundHeight(track, m.x, m.y)) < 1, `${m.type} 基準高度離地面太遠`);
  }
});

test('佔地半徑蓋得住模型外框（放大之後的最遠角）', async () => {
  await loadSceneryModels();
  const far = (name, scale) => {
    const box = new THREE.Box3();
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      g.computeBoundingBox();
      box.union(g.boundingBox);
    }
    return Math.hypot(Math.max(Math.abs(box.min.x), box.max.x), Math.max(Math.abs(box.min.z), box.max.z)) * scale;
  };
  for (const name of ['cabin0', 'cabin1', 'cabin2', 'cabin0-low', 'cabin1-low', 'cabin2-low']) assert.ok(far(name, CABIN_SCALE) <= FOOTPRINT.cabin, `${name} 外框 ${far(name, CABIN_SCALE).toFixed(0)}`);
  for (const name of ['lookout', 'lookout-low']) assert.ok(far(name, 1) <= FOOTPRINT.greattree, `${name} 外框 ${far(name, 1).toFixed(0)}`);
  for (const m of cabins) assert.ok(m.r >= FOOTPRINT.cabin);
  assert.ok(lookout.r >= FOOTPRINT.greattree);
});

/** 建場景，回傳地標物件（名稱 cabin、lookout）與所有大量複製物件的實例位置 */
function sceneOf(quality) {
  const { scene } = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality });
  scene.updateMatrixWorld(true);
  const tri = (o) => {
    let sum = 0;
    o.traverse((c) => { if (c.isMesh) sum += (c.geometry.index ? c.geometry.index.count : c.geometry.attributes.position.count) / 3; });
    return sum;
  };
  const cabinObjects = [];
  let tower = null;
  const spots = [];
  const m4 = new THREE.Matrix4();
  scene.traverse((o) => {
    if (o.name === 'cabin' && !o.isMesh) cabinObjects.push(o);
    if (o.name === 'lookout' && !o.isMesh) tower = o;
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m4);
        m4.premultiply(o.matrixWorld);
        spots.push({ name: o.name, x: m4.elements[12], y: m4.elements[14] });
      }
    }
  });
  return { cabinObjects, tower, spots, tri };
}

test('場景裡的位置、朝向、放大：三棟木屋與樹屋照地標座標擺，正面（+z，樹屋的樓梯在這一面）朝來車', async () => {
  await loadSceneryModels();
  const { cabinObjects, tower } = sceneOf('high');
  assert.equal(cabinObjects.length, 3);
  assert.ok(tower);
  const check = (o, m, scale) => {
    assert.ok(Math.hypot(o.position.x - m.x, o.position.z - m.y) < 1);
    assert.ok(Math.abs(o.position.y - m.z) < 1);
    assert.ok(Math.abs(o.scale.x - scale) < 1e-6);
    assert.ok(Math.abs(wrap(o.rotation.y - oncoming(track, m.x, m.y))) < 1e-6);
    // 模型的 +z 轉到世界裡，與「朝向最近的路」夾角在 45 度內（樓梯與正面都朝路）
    const { index } = roadDistance(m.x, m.y);
    const toRoad = Math.atan2(pts[index].x - m.x, pts[index].y - m.y);
    assert.ok(Math.abs(deg(wrap(o.rotation.y - toRoad))) <= 45);
  };
  cabins.forEach((m, i) => check(cabinObjects[i], m, CABIN_SCALE));
  check(tower, lookout, 1);
});

test('高畫質用精緻版、手機用 -low 版，手機的地標面數在上限內', async () => {
  await loadSceneryModels();
  const high = sceneOf('high');
  const low = sceneOf('low');
  const lowTotal = [...low.cabinObjects, low.tower].reduce((sum, o) => sum + low.tri(o), 0);
  for (const o of high.cabinObjects) assert.ok(high.tri(o) > 5000, `高畫質木屋 ${high.tri(o)} 面，應為精緻版`);
  assert.ok(high.tri(high.tower) > 5000, `高畫質樹屋 ${high.tri(high.tower)} 面，應為精緻版`);
  for (const o of low.cabinObjects) assert.ok(low.tri(o) <= 900, `手機木屋 ${low.tri(o)} 面，應為 -low 版`);
  assert.ok(low.tri(low.tower) <= 900, `手機樹屋 ${low.tri(low.tower)} 面，應為 -low 版`);
  assert.ok(lowTotal <= 3600, `手機四棟合計 ${lowTotal} 面`);
});

test('場景裡的路邊設施（輪胎牆、箭頭牌、護欄柱、看板架）與植物都在建築佔地之外', async () => {
  await loadSceneryModels();
  for (const quality of ['high', 'low']) {
    const { spots } = sceneOf(quality);
    for (const m of homes) {
      for (const s of spots) {
        const d = Math.hypot(s.x - m.x, s.y - m.y);
        assert.ok(d >= (m.type === 'cabin' ? FOOTPRINT.cabin : FOOTPRINT.greattree) - 0.5, `${quality} ${s.name} 在 ${m.type} 佔地內（距離 ${d.toFixed(0)}）`);
      }
    }
  }
});
