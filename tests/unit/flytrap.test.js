// 食人花與丟道具的畫面：姿勢時間軸、莖沿曲線平滑變形、進比賽（主畫面與手機快照）、香蕉皮與龜殼的出手動畫、道具淡出
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, CONFIG, useItem, step } from '../../public/games/kart/engine.js';
import { viewFromRace, encodeSnapshot, decodeSnapshot } from '../../public/games/kart/net.js';
import { loadItemModels } from '../../public/games/kart/scenery-models.js';
import { itemSet } from '../../public/games/kart/item-models.js';
import { BANANA_RELEASE, PILOT_ACTIONS, pilotAction } from '../../public/games/kart/kart-models.js';
import { createFlytrap, flytrapPose, FLYTRAP_LOOK } from '../../public/games/kart/flytrap.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#ff0000', loadout: { char: 'pig', body: 'f458', engine: 'v8', tyre: 'drift' } }));
const R = CONFIG.flytrapReach;
const B = CONFIG.flytrapBack;

test('食人花的姿勢時間軸：長出來、伸出去時嘴巴張到最大、咬到閉嘴頓一下再縮回、護盾彈回、咬空、枯萎', () => {
  const at = (bite, time = 10, extra = {}) => flytrapPose({ start: 0, end: null, bite, ...extra }, time);
  // 長出來：FLYTRAP_LOOK.grow 秒（和規則裡不咬的時間一樣）
  assert.equal(FLYTRAP_LOOK.grow, CONFIG.flytrapGrow);
  assert.ok(flytrapPose({ start: 0 }, FLYTRAP_LOOK.grow / 2).grow < 1);
  assert.equal(flytrapPose({ start: 0 }, FLYTRAP_LOOK.grow).grow, 1);
  // 平常：嘴巴一張一闔（不是固定的）
  const idle = [0, 0.3, 0.6, 0.9, 1.2].map((t) => at(null, 10 + t).open);
  assert.ok(Math.max(...idle) - Math.min(...idle) > 0.2, `平常要開合 ${idle}`);
  assert.ok(idle.every((o) => o > 0.2 && o < 0.8));
  // 伸出去：越來越長，伸到時剛好到底，嘴巴張到最大
  const reach = [0, R / 3, (2 * R) / 3, R].map((t) => at({ t, result: null }));
  assert.ok(reach.every((p, i) => i === 0 || p.reach > reach[i - 1].reach));
  assert.equal(reach[0].reach, 0);
  assert.equal(reach[3].reach, 1);
  assert.ok(reach.slice(1).every((p) => p.open === 1));
  // 咬到：閉上嘴、頓 hold 秒停在對方車上、有打擊光圈，再縮回來
  const bit = (d) => at({ t: R + d, result: 'bite' });
  assert.equal(bit(FLYTRAP_LOOK.snap).open, 0);
  assert.equal(bit(FLYTRAP_LOOK.hold * 0.9).reach, 1, '頓一下');
  assert.ok(bit(0.01).flash > 0.9 && bit(FLYTRAP_LOOK.flash).flash === 0);
  assert.ok(bit((B + FLYTRAP_LOOK.hold) / 2).reach < 1 && bit((B + FLYTRAP_LOOK.hold) / 2).reach > 0);
  assert.equal(bit(B).reach, 0, '縮回來');
  // 護盾擋住：彈回來（比咬到的縮得快），不閃打擊光圈
  const block = at({ t: R + B * 0.3, result: 'block' });
  assert.ok(block.reach < bit(B * 0.3).reach && block.flash === 0);
  // 咬空：在空中闔上嘴，再縮回來
  assert.ok(at({ t: R + FLYTRAP_LOOK.snap, result: 'miss' }).open < 0.15);
  assert.equal(at({ t: R + B, result: 'miss' }).reach, 0);
  // 收起來：枯萎 wilt 秒，正在咬的也立刻縮回
  const wilt = flytrapPose({ start: 0, end: 5, bite: { t: R, result: 'bite' } }, 5 + FLYTRAP_LOOK.wilt / 2);
  assert.ok(wilt.wilt > 0.4 && wilt.wilt < 0.6 && wilt.reach === 0);
  assert.ok(flytrapPose({ start: 0, end: 5 }, 5 + FLYTRAP_LOOK.wilt).wilt > 0.999);
});

test('食人花的莖沿曲線平滑變形：伸長時一整條連著（不一節一節斷開）、從芽座接到頭座、嘴巴對準目標', async () => {
  await loadItemModels();
  for (const q of ['high', 'low']) {
    const plant = createFlytrap(THREE, itemSet(THREE, q));
    const target = new THREE.Vector3(70, 6, -30);
    for (const [reach, aim] of [[0, null], [0.5, target], [1, target]]) {
      plant.pose({ grow: 1, wilt: 0, reach, open: 1, flash: 0 }, 3, { target: aim });
      plant.group.updateMatrixWorld(true);
      const stem = plant.group.getObjectByName('flytrap-stem').children[0].geometry;
      const pos = stem.attributes.position;
      // 莖上的頂點依原本的高度排成一圈一圈（莖上的小托葉離中心比較遠，不算）：相鄰兩圈的中心距離都差不多，沒有斷開的大縫
      const rest = plant.stemRest;
      const rings = new Map();
      for (let i = 0; i < pos.count; i++) {
        if (Math.hypot(rest[i * 3], rest[i * 3 + 2]) > 2) continue;
        const y = Math.round(rest[i * 3 + 1] * 1000);
        if (!rings.has(y)) rings.set(y, { sum: new THREE.Vector3(), n: 0 });
        rings.get(y).sum.add(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
        rings.get(y).n++;
      }
      const centers = [...rings].sort((a, b) => a[0] - b[0]).map(([, r]) => r.sum.divideScalar(r.n));
      const gaps = centers.slice(1).map((c, i) => c.distanceTo(centers[i]));
      const total = gaps.reduce((s, g) => s + g, 0);
      assert.ok(Math.max(...gaps) < (total / gaps.length) * 3.5, `${q} reach=${reach} 莖有斷開的大縫 ${Math.max(...gaps).toFixed(1)}`);
      assert.ok(pos.array.every(Number.isFinite));
      // 莖底在芽座、莖頂插進頭座
      assert.ok(centers[0].distanceTo(new THREE.Vector3(0, FLYTRAP_LOOK.stemBase, 0)) < 1, `${q} 莖底 ${centers[0].toArray()}`);
      const head = plant.group.getObjectByName('flytrap-head');
      const dir = new THREE.Vector3(1, 0, 0).applyQuaternion(head.quaternion);
      const tip = head.position.clone().addScaledVector(dir, -FLYTRAP_LOOK.attach);
      assert.ok(centers.at(-1).distanceTo(tip) < 1.2, `${q} reach=${reach} 莖頂沒接到頭座 ${centers.at(-1).distanceTo(tip).toFixed(2)}`);
      if (reach === 1) {
        const mouth = head.position.clone().addScaledVector(dir, FLYTRAP_LOOK.mouth);
        assert.ok(mouth.distanceTo(target) < 0.5, `${q} 嘴巴沒對準目標 ${mouth.distanceTo(target).toFixed(2)}`);
        assert.ok(total > 60, '伸長了');
      } else if (reach === 0) assert.ok(total < 30, `平常的莖長 ${total.toFixed(1)}`);
    }
    plant.dispose();
  }
});

/** 場景裡某台車的食人花 */
const plantOf = (world, id) => world.karts.get(id).getObjectByName('flytrap');

test('食人花進比賽：裝上去長出來、頭轉向對手、咬人時脖子伸到對方車上、時間到枯萎收起來；手機快照一樣看得到', async () => {
  await loadItemModels();
  const track = TRACKS[1];
  const race = createRace({ track, players: P(2), seed: 1 });
  race.phase = 'race';
  race.boxes = [];
  race.coins = [];
  const [a, b] = race.karts;
  const p0 = track.pts[60];
  const p1 = track.pts[67];
  Object.assign(a, { x: p0.x, y: p0.y, z: p0.z, seg: 60, angle: p0.angle, moveAngle: p0.angle, progress: 60, lastGood: { x: p0.x, y: p0.y, seg: 60 } });
  Object.assign(b, { x: p1.x, y: p1.y, z: p1.z, seg: 67, angle: p1.angle, moveAngle: p1.angle, progress: 67, lastGood: { x: p1.x, y: p1.y, seg: 67 } });
  const tv = createKartScene(THREE, { track, players: P(2), quality: 'high' });
  const phone = createKartScene(THREE, { track, players: P(2), quality: 'low' });
  let time = 0;
  const frame = () => {
    step(race, 1 / 60);
    time += 1 / 60;
    tv.update(viewFromRace(race), time);
    phone.update(decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(race))), track), time);
    tv.scene.updateMatrixWorld(true); // 真的畫面在 render 時才更新矩陣
    phone.scene.updateMatrixWorld(true);
  };
  frame();
  assert.equal(plantOf(tv, 1), undefined, '沒用就不建');
  a.item = 'flytrap';
  useItem(race, 1);
  frame();
  frame();
  for (const world of [tv, phone]) assert.ok(plantOf(world, 1).visible, '裝上去就出現');
  const small = plantOf(tv, 1).scale.x;
  assert.ok(small < 0.5, `剛出現是小小的 ${small}`);
  while (!a.flytrap.bite) frame();
  assert.ok(plantOf(tv, 1).scale.x > 0.95, '長好了才咬');
  // 伸到對方車上：嘴巴離對方車子很近
  while (a.flytrap.bite && !a.flytrap.bite.result) frame();
  for (const world of [tv, phone]) {
    const head = plantOf(world, 1).getObjectByName('flytrap-head');
    const w = head.getWorldPosition(new THREE.Vector3());
    const victim = world.karts.get(2).position;
    assert.ok(w.distanceTo(victim) < 30, `頭伸到對方車上 ${w.distanceTo(victim).toFixed(1)}`);
  }
  assert.equal(a.flytrap.bite.result, 'bite');
  assert.ok(b.spinTime > 0);
  // 縮回來
  for (let i = 0; i < Math.ceil(B * 60) + 2; i++) frame();
  const back = plantOf(tv, 1).getObjectByName('flytrap-head').getWorldPosition(new THREE.Vector3());
  const base = plantOf(tv, 1).parent.getWorldPosition(new THREE.Vector3());
  assert.ok(back.distanceTo(base) < 25, `縮回自己車上 ${back.distanceTo(base).toFixed(1)}`);
  // 時間到：枯萎 wilt 秒才收掉
  a.flytrap.left = 1 / 60;
  frame();
  assert.equal(a.flytrap, null);
  frame();
  for (const world of [tv, phone]) assert.ok(plantOf(world, 1).visible, '還在枯萎');
  for (let i = 0; i < Math.ceil(FLYTRAP_LOOK.wilt * 60) + 2; i++) frame();
  for (const world of [tv, phone]) assert.equal(plantOf(world, 1).visible, false, '收起來了');
  tv.dispose();
  phone.dispose();
});

test('香蕉皮的出手時間和人偶往後拋的動作對上：手舉到最高附近才離手，飛 trapLand 秒落地', () => {
  const fly = CONFIG.trapLand - BANANA_RELEASE;
  assert.ok(Math.abs(fly - 0.45) < 0.03, `飛行 ${fly} 秒`);
  const lift = (t) => pilotAction('banana', t).armR[2];
  const top = Math.max(...Array.from({ length: 70 }, (_, i) => lift((i / 70) * PILOT_ACTIONS.banana.time)));
  assert.ok(lift(BANANA_RELEASE) > top * 0.85, '離手時手舉到快最高');
});

test('丟香蕉皮：離手前看不到，飛的時候在空中、從車上往車後走弧線，落到規則裡的位置再輕輕彈一下；手機快照也一樣', async () => {
  await loadItemModels();
  const track = TRACKS[0];
  const race = createRace({ track, players: P(1), seed: 1 });
  race.phase = 'race';
  const [k] = race.karts;
  for (const mode of ['tv', 'phone']) {
    const world = createKartScene(THREE, { track, players: P(1), quality: 'low' });
    race.traps = [];
    k.item = 'banana';
    const ev = useItem(race, 1);
    for (const e of ev) if (e.type === 'use') world.used(e.id, e.item);
    const tr = race.traps[0];
    const view = () => (mode === 'tv' ? viewFromRace(race) : decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(race))), track));
    const ground = world.groundAt(tr.x, tr.y, tr.z);
    const seen = [];
    let time = 5;
    world.update(view(), time);
    for (let i = 0; i < 70; i++) {
      tr.age += 1 / 60;
      time += 1 / 60;
      world.update(view(), time);
      world.scene.updateMatrixWorld(true); // 真的畫面在 render 時才更新矩陣（人偶的手）
      const layer = world.itemLayers.banana;
      seen.push({ age: tr.age, n: layer.count(), at: layer.count() ? layer.at(0) : null });
    }
    const before = seen.filter((s) => s.age < BANANA_RELEASE - 0.02);
    assert.ok(before.every((s) => s.n === 0), `${mode} 離手前看不到`);
    const mid = seen.find((s) => Math.abs(s.age - (BANANA_RELEASE + CONFIG.trapLand) / 2) < 0.01);
    assert.ok(mid.n === 1 && mid.at.y > ground + 8, `${mode} 飛的時候在空中 ${mid.at.y - ground}`);
    const kart = world.karts.get(1).position;
    const along = (s) => (s.at.x - kart.x) * Math.cos(k.angle) + (s.at.z - kart.z) * Math.sin(k.angle);
    assert.ok(along(mid) < 0 && along(mid) > -34, `${mode} 在車子和落點之間`);
    const landed = seen.filter((s) => s.age > CONFIG.trapLand + 0.35);
    assert.ok(landed.length && landed.every((s) => Math.abs(s.at.x - tr.x) < 0.06 && Math.abs(s.at.z - tr.y) < 0.06 && Math.abs(s.at.y - ground) < 1), `${mode} 落在規則的位置`);
    const bounce = seen.filter((s) => s.age > CONFIG.trapLand && s.age < CONFIG.trapLand + 0.25);
    assert.ok(bounce.some((s) => s.at.y > ground + 0.8), `${mode} 落地彈一下`);
    world.dispose();
  }
});

test('丟龜殼：手甩出去才出現、走一段弧線落到路面；不見的時候翻滾彈開縮小 0.4 秒；手機快照也看得到出手', async () => {
  await loadItemModels();
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), seed: 1 });
  race.phase = 'race';
  const world = createKartScene(THREE, { track, players: P(2), quality: 'low' });
  const phone = createKartScene(THREE, { track, players: P(2), quality: 'low' });
  race.karts[0].item = 'turtle';
  for (const e of useItem(race, 1)) if (e.type === 'use') world.used(e.id, e.item);
  let time = 1;
  const heights = [];
  const counts = [];
  for (let i = 0; i < 40; i++) {
    for (const o of race.orbs) o.age += 1 / 60;
    time += 1 / 60;
    world.update(viewFromRace(race), time);
    phone.update(decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(race))), track), time);
    world.scene.updateMatrixWorld(true);
    phone.scene.updateMatrixWorld(true);
    counts.push([race.orbs[0].age, world.itemLayers.turtle.count(), phone.itemLayers.turtle.count()]);
    if (world.itemLayers.turtle.count()) heights.push(world.itemLayers.turtle.at(0).y - world.groundAt(race.orbs[0].x, race.orbs[0].y, race.orbs[0].z));
  }
  assert.ok(counts.filter(([age]) => age < 0.2).every(([, n, m]) => n === 0 && m === 0), '手還在收時看不到');
  assert.ok(counts.filter(([age]) => age > 0.3).every(([, n, m]) => n === race.orbs.length && m === race.orbs.length), '甩出去之後電視和手機都看得到');
  assert.ok(heights[0] > 8, `從手上（高處）出發 ${heights[0]}`);
  assert.ok(heights.at(-1) < 1, '落到路面滑行');
  // 打中人或消失：畫面上留 0.4 秒翻滾彈開
  const last = world.itemLayers.turtle.at(0);
  race.orbs = race.orbs.slice(0, 0);
  world.update(viewFromRace(race), (time += 0.02));
  world.update(viewFromRace(race), (time += 0.1));
  assert.ok(world.itemLayers.turtle.count() >= 1, '不會瞬間不見');
  assert.ok(world.itemLayers.turtle.at(0).y > last.y + 3, '往上彈開');
  world.update(viewFromRace(race), (time += 0.35));
  assert.equal(world.itemLayers.turtle.count(), 0);
  world.dispose();
  phone.dispose();
});

test('道具結束時淡出：火箭縮小 0.35 秒才收、磁力繩最後縮小、震波光圈畫約 1 秒（傷害時間不變）最後淡出', async () => {
  await loadItemModels();
  const track = TRACKS[0];
  const race = createRace({ track, players: P(3), seed: 1 });
  race.phase = 'race';
  const world = createKartScene(THREE, { track, players: P(3), quality: 'high' });
  const [a, b, c] = race.karts;
  a.boostTime = 1;
  world.used(1, 'rocket');
  b.magnetTime = CONFIG.magnetTime;
  c.waveTime = CONFIG.waveTime;
  world.used(3, 'drum');
  world.update(viewFromRace(race), 10);
  const rocket = world.karts.get(1).getObjectByName('held-rocket');
  assert.ok(rocket.visible && rocket.scale.x < 0.3, '火箭從小彈出來');
  world.update(viewFromRace(race), 10.3);
  assert.ok(Math.abs(rocket.scale.x - 0.85) < 1e-6);
  a.boostTime = 0;
  world.update(viewFromRace(race), 11);
  world.update(viewFromRace(race), 11.2);
  assert.ok(rocket.visible && rocket.scale.x < 0.85 && rocket.scale.x > 0, '衝刺結束後慢慢縮小');
  world.update(viewFromRace(race), 11.4);
  assert.equal(rocket.visible, false);
  // 磁力繩：最後一點時間縮小
  const magnet = world.karts.get(2).getObjectByName('held-magnet');
  b.magnetTime = CONFIG.magnetTime - 1;
  world.update(viewFromRace(race), 11.45);
  const full = magnet.scale.x;
  assert.ok(full > 0.3);
  b.magnetTime = 0.1;
  world.update(viewFromRace(race), 11.5);
  assert.ok(magnet.scale.x < full * 0.5 && magnet.scale.x > 0);
  // 震波：規則裡一用就判定完，畫面約 1 秒，光圈越後面越淡
  assert.ok(CONFIG.waveTime >= 0.9 && CONFIG.waveTime <= 1.2, `震波畫面 ${CONFIG.waveTime} 秒`);
  const ring = () => world.scene.children.find((o) => o.name === 'wave' && o.visible);
  const op = [];
  for (const t of [0.4, 0.6, 0.8, 0.98]) {
    world.update(viewFromRace(race), 10 + t);
    op.push(ring()?.material.opacity ?? 0);
  }
  assert.ok(op[0] > 0.3 && op[1] > 0.3, `光圈前段看得清楚 ${op}`);
  assert.ok(op[3] < 0.1 && op[3] < op[2], `最後淡出 ${op}`);
  world.dispose();
});
