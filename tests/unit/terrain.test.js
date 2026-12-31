// 地形與地標：2D 地圖和 3D 場景共用的計算
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RAMP, TRACKS, WORLD } from '../../public/games/kart/tracks.js';
import {
  WATER_LEVEL, cornerStrength, fbm, groundColor, groundDistance, groundHeight, noise2, outside, rampLift, rand,
  rideHeight, ridged, roadHeight, scatter, smooth, surfaceHeight, trackDistance, trackInfo, treePositions, waterDepth, waterLine,
} from '../../public/games/kart/terrain.js';

const [bay, forest, neon, lantern, valley] = TRACKS;

test('亂數和雜訊固定、在 0~1 之間、可以無縫重複', () => {
  for (let i = 0; i < 500; i++) {
    const r = rand(i, 3);
    assert.ok(r >= 0 && r < 1);
    assert.equal(r, rand(i, 3));
  }
  assert.notEqual(rand(1, 3), rand(1, 4));
  for (let i = 0; i < 50; i++) {
    const v = fbm(i * 0.37, i * 0.21, 4, 2, 8);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v - fbm(i * 0.37 + 8, i * 0.21, 4, 2, 8)) < 1e-9);
  }
  assert.ok(Math.abs(noise2(1.3, 2.7, 1, 4) - noise2(5.3, -1.3, 1, 4)) < 1e-9);
  assert.equal(smooth(0, 1, -5), 0);
  assert.equal(smooth(1, 0, 0), 1);
});

test('土不會從路面冒出來，路肩緊貼著路', () => {
  for (const track of TRACKS) {
    const half = track.width / 2;
    track.pts.forEach((p, i) => {
      if (p.bridge) {
        // 橋面底下的地一定比橋低
        assert.ok(groundHeight(track, p.x, p.y) < p.z - 5, `${track.id} 第 ${i} 點的橋被土蓋住`);
        return;
      }
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        const h = groundHeight(track, p.x + p.nx * k * half, p.y + p.ny * k * half);
        assert.ok(h <= p.z + 0.01, `${track.id} 第 ${i} 點冒出 ${h - p.z}`);
        if (Math.abs(k) === 1 && !p.wall && !track.pts[(i + 8) % track.n].wall && !track.pts[(i - 8 + track.n) % track.n].wall) {
          // 急彎最內側，路邊會疊在下面那段路上，看到的是路面，不算懸空
          const [x, y] = [p.x + p.nx * k * half, p.y + p.ny * k * half];
          const onRoad = track.pts.some((q) => q.z < p.z && q.z > h - 1 && Math.abs((x - q.x) * q.nx + (y - q.y) * q.ny) < half + 2 && Math.abs((x - q.x) * q.ny - (y - q.y) * q.nx) < 7);
          assert.ok(onRoad || h > p.z - 6, `${track.id} 第 ${i} 點的路肩懸空 ${p.z - h}`);
        }
      }
    });
  }
});

test('每條賽道都有高低起伏，坡度開得上去，不同層的路離得夠遠', () => {
  for (const track of TRACKS) {
    const z = track.pts.map((p) => p.z);
    assert.ok(Math.max(...z) - Math.min(...z) > 80, `${track.id} 太平`);
    track.pts.forEach((p, i) => {
      const q = track.pts[(i + 1) % track.n];
      assert.ok(Math.abs(q.z - p.z) / track.spacing < 0.26, `${track.id} 第 ${i} 點太陡`);
      // 同一段直路上相鄰的點本來就貼在一起，只比相隔夠遠的點；路寬加倍後，「夠遠」跟著路寬走（原本固定 30 點，約路寬的 1.2 倍）
      const skip = Math.ceil((track.width * 1.2) / track.spacing);
      for (let j = i + skip; j < track.n - skip && j < i + track.n - skip; j += 3) {
        const o = track.pts[j];
        if (Math.abs(o.z - p.z) > 60) continue;
        assert.ok(Math.hypot(o.x - p.x, o.y - p.y) > track.width, `${track.id} 第 ${i} 和 ${j} 點的路疊在一起`);
      }
    });
  }
});

test('立體交叉：霓虹高架從下層路面上方跨過去，可以用高度分辨上下層', () => {
  let found = null;
  neon.pts.forEach((p, i) => {
    if (!p.bridge) return;
    neon.pts.forEach((q, j) => {
      if (!q.bridge && Math.hypot(p.x - q.x, p.y - q.y) < 8) found = [i, j];
    });
  });
  assert.ok(found, '高架要跨過下層');
  const [up, low] = found.map((i) => neon.pts[i]);
  assert.ok(up.z - low.z > 75, '底下的車要過得去');
  assert.ok(Math.abs(surfaceHeight(neon, up.x, up.y, up.z) - up.z) < 3);
  assert.ok(Math.abs(surfaceHeight(neon, up.x, up.y, low.z) - low.z) < 3);
  assert.equal(groundDistance(neon, up.x, up.y).index === found[0], false, '算地形時不看橋');
});

test('水：海灣有潟湖和外海，森林和山城有池塘，霓虹沒有水', () => {
  assert.ok(waterDepth(bay, 2600, 1440) > 0);
  assert.ok(waterDepth(bay, 3000, 4200) > 0);
  assert.ok(groundHeight(bay, 3120, 1440) > 0, '燈塔的小島在水面上');
  assert.ok(waterDepth(forest, 1220, 1760) > 0);
  assert.ok(waterDepth(lantern, 1280, 2440) > 0);
  assert.equal(groundHeight(neon, 1920, 2000) <= 0, true);
  assert.ok(waterLine(neon, 800, 900) < 0);
  assert.equal(rideHeight(bay, 2600, 1440), WATER_LEVEL - 2, '開進水裡只會沉一點');
});

test('海底隧道：最深的一段在水面下，入口引道沒有水淹進來', () => {
  const deep = bay.pts.filter((p) => p.tunnel === 'glass' && p.z < -100);
  assert.ok(deep.length > 10);
  for (const p of deep) assert.ok(waterDepth(bay, p.x, p.y) > 20, '頭頂上有海水');
  for (const p of bay.pts.filter((q) => q.z < -2 && q.z > -98 && !q.bridge)) assert.ok(waterDepth(bay, p.x, p.y) <= 0, `引道淹水 z=${p.z}`);
});

test('跳台斜面只在跳台前面墊高', () => {
  for (const track of TRACKS) {
    const p = track.pts[track.jumps[0].seg];
    const at = (d) => rampLift(track, p.x + Math.cos(p.angle) * d, p.y + Math.sin(p.angle) * d, p.z);
    assert.ok(Math.abs(at(-0.001) - RAMP.height) < 0.01);
    assert.ok(at(-RAMP.length / 2) > 2 && at(-RAMP.length / 2) < RAMP.height);
    assert.equal(at(5), 0);
    assert.equal(at(-RAMP.length - 5), 0);
    assert.equal(rampLift(track, p.x, p.y, p.z + 90), 0, '不同層不算');
  }
  assert.equal(roadHeight(bay, 3), bay.pts[3].z);
});

test('場外有山', () => {
  let peak = 0;
  for (let x = -3000; x < 9400; x += 200) peak = Math.max(peak, groundHeight(forest, x, -3200));
  assert.ok(peak > 250);
  assert.equal(outside(1600, 900), 0);
  assert.equal(outside(-30, -40), 50);
});

test('彎道偵測：直線接近 0，急彎接近 1，方向相反正負號也相反', () => {
  const c = cornerStrength(bay);
  assert.ok(Math.max(...c) > 0.9);
  assert.ok(Math.min(...c) < -0.5);
  assert.ok(c.filter((v) => Math.abs(v) < 0.05).length > 30);
});

test('地標不會壓到賽道', () => {
  for (const track of TRACKS) {
    const { landmarks } = trackInfo(track);
    assert.equal(landmarks[0].type, 'stand');
    assert.equal(trackInfo(track), trackInfo(track), '只算一次');
    for (const m of landmarks) assert.ok(trackDistance(track, m.x, m.y).d > track.width / 2 + 25, `${track.id} ${m.type}`);
    // 跨路的大門不可以放在橋或隧道裡
    for (const g of track.gates) assert.ok(!track.pts[g].tunnel && !track.pts[g].bridge || track.id === 'neon', `${track.id} 大門`);
  }
});

test('散布點避開賽道、地標和水', () => {
  const list = scatter(bay, { seed: 1, count: 300, clear: 40 });
  assert.ok(list.length > 20);
  for (const p of list) {
    assert.ok(p.d >= bay.width / 2 + 40);
    assert.ok(waterLine(bay, p.x, p.y) < 0);
  }
  for (const p of scatter(bay, { seed: 1, count: 300, clear: 40, inWater: true })) assert.ok(waterLine(bay, p.x, p.y) > 0);
  assert.equal(scatter(bay, { seed: 1, count: 50, clear: 0, test: () => false }).length, 0);
});

test('四種主題的樹種不同，霓虹沒有樹', () => {
  const kinds = (t) => new Set(treePositions(t).map((p) => p.kind));
  // 海灣照參考照片：靠海是棕櫚與低矮灌木（pine 這一格在 foliage.js 換成灌木），內陸才有矮闊葉樹
  assert.deepEqual([...kinds(bay)].sort(), ['leaf', 'palm', 'pine']);
  assert.deepEqual([...kinds(forest)].sort(), ['leaf', 'pine']);
  assert.deepEqual([...kinds(lantern)].sort(), ['cherry', 'pine']);
  assert.deepEqual([...kinds(valley)].sort(), ['leaf', 'pine']);
  assert.deepEqual(treePositions(neon), []);
});

test('峽谷：河從石橋底下流過，兩側是高聳的山壁，舊地圖場內地形不受脊狀碎形影響', () => {
  const bridge = valley.pts[Math.floor((valley.bridges[0].from + valley.bridges[0].to) / 2)];
  assert.ok(waterDepth(valley, bridge.x, bridge.y) > 5, '橋下有河');
  assert.ok(groundHeight(valley, bridge.x, bridge.y) < bridge.z - 20, '橋下是深谷');
  assert.equal(valley.tunnels.length, 2);
  assert.ok(valley.tunnels.every((t) => t.kind === 'cave'));
  let wall = 0;
  for (const p of valley.pts.filter((_, i) => i % 20 === 0)) {
    for (const s of [-1, 1]) wall = Math.max(wall, groundHeight(valley, p.x + p.nx * s * 330, p.y + p.ny * s * 330) - p.z);
  }
  assert.ok(wall > 200, `山壁不夠高 ${wall}`);
  for (let i = 0; i < 200; i++) {
    const v = ridged(i * 0.137, i * 0.071);
    assert.ok(v >= 0 && v <= 1);
  }
});

test('地面顏色都是正常數值，森林的遠山改成藍綠霧色不再積雪', () => {
  for (const track of TRACKS) {
    for (let x = -200; x < WORLD.w + 200; x += 120) {
      for (let y = -200; y < WORLD.h + 200; y += 120) {
        const near = groundDistance(track, x, y);
        for (const v of groundColor(track, x, y, groundHeight(track, x, y, near), near, 0.2)) assert.ok(v >= 0 && v <= 255);
      }
    }
  }
  // 照參考照片拿掉雪峰：遠山不再是死白的雪色，而是偏淡、偏藍綠的空氣透視霧色
  const far = groundColor(forest, 1600, -4000, 900, { d: 4000, index: 0 }, 0.1);
  assert.ok(Math.min(...far) > 120 && Math.max(...far) < 220, `遠山應該是偏淡的霧色 ${far}`);
  assert.ok(far[2] >= far[0] - 2, `遠山應該偏藍綠，不是暖色 ${far}`);
});

// 路寬加倍之後：轉彎不能小到內側折疊、平行的兩段路不能近到護欄打架
// 最小轉彎半徑用相隔 8 點的三點外接圓估算（取樣間距 10，約看前後各 80 單位）
function minTurnRadius(track) {
  const { pts, n } = track;
  const K = 8;
  let min = Infinity;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - K + n) % n];
    const b = pts[i];
    const c = pts[(i + K) % n];
    const ab = Math.hypot(b.x - a.x, b.y - a.y);
    const bc = Math.hypot(c.x - b.x, c.y - b.y);
    const ca = Math.hypot(a.x - c.x, a.y - c.y);
    const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (cross > 1e-6) min = Math.min(min, (ab * bc * ca) / (2 * cross));
  }
  return min;
}

test('五張地圖的最小轉彎半徑都大於半寬加 50（內側路緣不會折疊）', () => {
  for (const track of TRACKS) {
    const r = minTurnRadius(track);
    assert.ok(r > track.width / 2 + 50, `${track.id} 最小轉彎半徑 ${r.toFixed(0)}，需要大於 ${track.width / 2 + 50}`);
  }
});

test('五張地圖同高度的兩段路，中心線間距大於兩倍半寬加 120（護欄不打架）', () => {
  for (const track of TRACKS) {
    const { pts, n } = track;
    const apart = 150; // 沿路相隔 1500 以上才算「另一段路」；髮夾彎的兩側也在這個範圍內由半徑測試管
    let min = Infinity;
    for (let i = 0; i < n; i++) {
      for (let j = i + apart; j < n - apart + i && j < n; j++) {
        if (Math.abs(pts[i].z - pts[j].z) > 45) continue; // 立體交叉的上下層不算同高度
        min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
      }
    }
    assert.ok(min > track.width + 120, `${track.id} 同高度路段最近 ${min.toFixed(0)}，需要大於 ${track.width + 120}`);
  }
});

test('路面離世界邊界夠遠：路緣外還留得下護欄與路旁景物', () => {
  for (const track of TRACKS) {
    for (const p of track.pts) {
      const edge = Math.min(p.x, p.y, WORLD.w - p.x, WORLD.h - p.y);
      assert.ok(edge > track.width / 2 + 100, `${track.id} 有路段離邊界只剩 ${edge.toFixed(0)}`);
    }
  }
});
