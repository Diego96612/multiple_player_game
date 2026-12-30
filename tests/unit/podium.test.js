// 頒獎畫面：名次對應站位、一到三人、未完賽、運鏡連續性、鏡頭不穿過人偶與台子、冠軍特寫臉在畫面中央、站姿、資源釋放
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BLINK_OFF, CANNONS, CELEBRATE, FACE, PILOT_SCALE, PODIUM_SIZE, PODIUM_TIME, STAND_Z, TROPHY_GRIP,
  blinking, celebrateAt, createPodium, faceAt, podiumCamera, podiumKeys, podiumLineup, standUp,
} from '../../public/games/kart/podium.js';
import { buildPilot, PILOT_ACTIONS } from '../../public/games/kart/kart-models.js';
import { CHARACTERS } from '../../public/games/kart/loadout.js';
import { loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';

const SETS = [[0, 1, 2], [0, 1], [0]];
const FPS = 60;
const res = (n, unfinished = []) => Array.from({ length: n }, (_, i) => ({
  id: i + 1, name: `P${i + 1}`, color: '#fff', place: i + 1, finished: !unfinished.includes(i + 1), bot: i % 2 === 1, time: 60 + i,
}));
const sub = (a, b) => a.map((v, i) => v - b[i]);
const len = (a) => Math.hypot(...a);
const norm = (a) => a.map((v) => v / len(a));

test('名次對應站位：前三名依序站第一、二、三個台，電腦車也算', () => {
  const line = podiumLineup(res(6));
  assert.equal(line.length, 3);
  assert.deepEqual(line.map((e) => e.slot), [0, 1, 2]);
  assert.deepEqual(line.map((e) => e.id), [1, 2, 3]);
  assert.equal(line[1].bot, true, '電腦車照樣上台');
  // 順序亂掉也照名次排
  assert.deepEqual(podiumLineup(res(4).reverse()).map((e) => e.place), [1, 2, 3]);
});

test('不足三人只站有人的位置；未完賽的人不上台；沒有人完賽就是空的', () => {
  assert.deepEqual(podiumLineup(res(1)).map((e) => e.slot), [0]);
  assert.deepEqual(podiumLineup(res(2)).map((e) => e.slot), [0, 1]);
  assert.deepEqual(podiumLineup(res(5, [2, 3, 4, 5])).map((e) => e.slot), [0], '只有第一名完賽');
  assert.deepEqual(podiumLineup(res(3, [3])).map((e) => e.slot), [0, 1]);
  assert.deepEqual(podiumLineup(res(3, [1, 2, 3])), []);
  assert.deepEqual(podiumLineup([]), []);
  assert.deepEqual(podiumLineup(undefined), []);
});

test('運鏡全長約 11 秒、至少四段：高處遠景 → 由低往高推近 → 冠軍正面特寫停 1.5 秒以上 → 拉遠全景', () => {
  assert.ok(PODIUM_TIME >= 10 && PODIUM_TIME <= 12);
  for (const slots of SETS) {
    const keys = podiumKeys(slots);
    assert.equal(keys[0].t, 0);
    assert.equal(keys.at(-1).t, PODIUM_TIME);
    const champ = faceAt(0);
    // (a) 開頭是高處遠景
    const a = podiumCamera(0.5, slots);
    assert.ok(a.pos[1] > 90 && len(sub(a.pos, a.look)) > 200, `${slots} 開頭要高要遠`);
    // (b) 先低後高：鏡頭從低處（台面高度附近）往上升，對著有人站的台
    const lowKey = keys.find((k) => k.t > 2 && k.t < 5 && k.pos[1] < PODIUM_SIZE.base + 10);
    assert.ok(lowKey, `${slots} 要有低角度的一格`);
    const later = keys.find((k) => k.t > lowKey.t && k.focus === lowKey.focus);
    assert.ok(later && later.pos[1] > lowKey.pos[1] + 15, `${slots} 低角度之後要往上推`);
    if (slots.includes(2)) assert.equal(lowKey.focus, 2, '有第三名時先推第三名');
    if (slots.includes(1)) assert.ok(keys.some((k) => k.focus === 1 && k.t > lowKey.t), '再帶到第二名');
    // (c) 冠軍正面特寫：停 1.5 秒以上、從正前方拍
    let hold = 0;
    for (let t = 0; t <= PODIUM_TIME; t += 1 / FPS) {
      const c = podiumCamera(t, slots);
      const d = sub(champ, c.pos);
      if (len(sub(c.look, champ)) < 0.01 && len(d) < 34 && Math.abs(c.pos[0]) < 3 && c.pos[2] > champ[2] + 20) hold += 1 / FPS;
    }
    assert.ok(hold >= 1.5, `${slots} 冠軍特寫只有 ${hold.toFixed(2)} 秒`);
    // (d) 最後拉遠拍全景，停住
    const end = podiumCamera(PODIUM_TIME, slots);
    assert.ok(len(sub(end.pos, end.look)) > 100, '最後要拉遠');
    assert.deepEqual(podiumCamera(PODIUM_TIME - 0.2, slots).pos.map((v) => Math.round(v * 10)), end.pos.map((v) => Math.round(v * 10)), '最後停住');
  }
});

test('運鏡連續：相鄰影格的位移、注視方向轉角、速度變化都有上限，畫面不會跳也不會急轉，上方永遠朝上', () => {
  for (const slots of SETS) {
    for (const side of [1, -1]) {
      let prev = null;
      let prevV = null;
      let maxStep = 0;
      let maxTurn = 0;
      let maxAcc = 0;
      for (let f = 0; f <= PODIUM_TIME * FPS; f++) {
        const c = podiumCamera(f / FPS, slots, side);
        const dir = norm(sub(c.look, c.pos));
        assert.ok(Math.abs(dir[1]) < 0.9, '不會朝正上下看（看正下方時畫面會轉歪）');
        assert.ok(c.fov >= 25 && c.fov <= 50);
        if (prev) {
          const v = sub(c.pos, prev.pos);
          maxStep = Math.max(maxStep, len(v));
          const pd = norm(sub(prev.look, prev.pos));
          maxTurn = Math.max(maxTurn, (Math.acos(Math.min(1, dir.reduce((s, x, i) => s + x * pd[i], 0))) * 180) / Math.PI);
          if (prevV) maxAcc = Math.max(maxAcc, len(sub(v, prevV)));
          prevV = v;
          assert.ok(Math.abs(c.fov - prev.fov) < 0.3, '視角不會突然變');
        }
        prev = c;
      }
      assert.ok(maxStep < 3.5, `${slots}/${side} 一格移動 ${maxStep.toFixed(2)}（每秒 210 以內）`);
      assert.ok(maxTurn < 1.8, `${slots}/${side} 一格轉 ${maxTurn.toFixed(2)} 度（每秒 108 度以內）`);
      assert.ok(maxAcc < 0.12, `${slots}/${side} 速度一格變化 ${maxAcc.toFixed(3)}（太大就是急轉或頓一下）`);
    }
  }
});

/** 頒獎台座標裡的實體：台座、人偶、拱門柱子、背板與橫楣、彩帶砲、地面圓台（外框，鏡頭不能進去） */
function solids(slots) {
  const { base, width, depth, steps, pillarX, pillarZ, archTop, radius } = PODIUM_SIZE;
  const list = [];
  steps.forEach((st, i) => {
    list.push({ name: `台座${i + 1}`, min: [st.x - width / 2, -10, -depth / 2 - 8], max: [st.x + width / 2, base + st.h, depth / 2 + 1] });
    if (slots.includes(i)) list.push({ name: `人偶${i + 1}`, min: [st.x - 8, base + st.h, STAND_Z - 7], max: [st.x + 8, base + st.h + 34, STAND_Z + 8] });
  });
  for (const sx of [-1, 1]) list.push({ name: '拱門柱', min: [sx * pillarX - 4, -10, pillarZ - 4], max: [sx * pillarX + 4, 60, pillarZ + 4] });
  list.push({ name: '背板與橫楣', min: [-pillarX - 8, -10, pillarZ - 3], max: [pillarX + 8, archTop + 1, pillarZ + 5] });
  for (const c of CANNONS) list.push({ name: '彩帶砲', min: [c.mouth[0] - 7, -10, c.mouth[2] - 6], max: [c.mouth[0] + 7, c.mouth[1] + 2, c.mouth[2] + 6] });
  list.push({ name: '圓台', min: [-radius, -10, -radius], max: [radius, base + 1.5, radius] });
  return list;
}

test('鏡頭整段不進入人偶、台座、拱門、背板、彩帶砲的外框，也不鑽到圓台裡', () => {
  for (const slots of SETS) {
    for (const side of [1, -1]) {
      const boxes = solids(slots);
      for (let f = 0; f <= PODIUM_TIME * FPS; f++) {
        const p = podiumCamera(f / FPS, slots, side).pos;
        for (const b of boxes) {
          const inside = p.every((v, i) => v > b.min[i] - 2 && v < b.max[i] + 2);
          assert.ok(!inside, `${slots}/${side} 第 ${(f / FPS).toFixed(2)} 秒鏡頭進到${b.name}裡：${p.map((v) => v.toFixed(1))}`);
        }
      }
    }
  }
});

test('只有一或兩人時不拍空的台：注視點不會對著沒人的位置', () => {
  for (const slots of [[0, 1], [0]]) {
    const empty = [0, 1, 2].filter((s) => !slots.includes(s));
    for (let t = 2.4; t <= 8.4; t += 1 / FPS) {
      const c = podiumCamera(t, slots);
      assert.ok(c.focus === null || slots.includes(c.focus), `${slots} 第 ${t.toFixed(2)} 秒在拍 ${c.focus}`);
      for (const s of empty) assert.ok(len(sub(c.look, faceAt(s))) > 9, `${slots} 第 ${t.toFixed(2)} 秒看著空的第 ${s + 1} 名`);
    }
  }
});

test('慶祝動作用現有的 PILOT_ACTIONS、三個人錯開，冠軍動作最大還會跳', () => {
  for (const plan of CELEBRATE) for (const name of plan.actions) assert.ok(PILOT_ACTIONS[name], `沒有 ${name} 這個動作`);
  const starts = CELEBRATE.map((_, slot) => {
    let t = 0;
    while (!celebrateAt(slot, t) && t < 3) t += 0.01;
    return t;
  });
  assert.ok(starts[0] < starts[1] && starts[1] < starts[2], `開始時間要錯開：${starts}`);
  assert.ok(CELEBRATE[0].boost > CELEBRATE[1].boost && CELEBRATE[0].boost > CELEBRATE[2].boost);
  assert.ok(CELEBRATE[0].hop > 0 && !CELEBRATE[1].hop && !CELEBRATE[2].hop);
  // 整段都一直在動（中間只有短暫的休息）
  let busy = 0;
  for (let t = 1; t < PODIUM_TIME; t += 0.05) if (celebrateAt(0, t)) busy++;
  assert.ok(busy > ((PODIUM_TIME - 1) / 0.05) * 0.7);
});

/** 站好的人偶放在第 slot 個台上（頒獎台座標）；回傳兩眼中間、腳底、整個身體的外框 */
function standOn(char, slot) {
  const built = buildPilot(THREE, char, 'high');
  assert.ok(built, `${char} 的人偶要載得到`);
  standUp(THREE, built);
  const stand = new THREE.Group();
  const st = PODIUM_SIZE.steps[slot];
  stand.position.set(st.x, PODIUM_SIZE.base + st.h, STAND_Z);
  built.root.rotation.y = -Math.PI / 2;
  built.root.scale.setScalar(PILOT_SCALE);
  stand.add(built.root);
  stand.updateMatrixWorld(true);
  const eyes = built.pilot.eyes.getWorldPosition(new THREE.Vector3());
  const mesh = built.pilot.mesh;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < mesh.geometry.attributes.position.count; i += 3) {
    mesh.getVertexPosition(i, v);
    box.expandByPoint(v.applyMatrix4(mesh.matrixWorld));
  }
  return { eyes, box, built };
}

test('人偶站得直：腳底踩在台面、腿在身體正下方、看得到正臉（朝向觀眾 +z），臉的位置和 FACE 一樣', async () => {
  await loadSceneryModels();
  for (const { id } of CHARACTERS) {
    const { eyes, box, built } = standOn(id, 0);
    const top = PODIUM_SIZE.base + PODIUM_SIZE.steps[0].h;
    assert.ok(Math.abs(box.min.y - top) < 0.8, `${id} 腳底在 ${box.min.y.toFixed(2)}，台面 ${top}`);
    const tall = box.max.y - box.min.y;
    assert.ok(tall > 20 && tall < 40, `${id} 高 ${tall.toFixed(1)}`);
    // 腳（最低的一層頂點）在身體的正下方，不會往前伸（坐姿的大腿朝前）
    const mesh = built.pilot.mesh;
    const feet = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      if (v.y < top + 4) feet.expandByPoint(v);
    }
    assert.ok(feet.max.z - feet.min.z < 9 && Math.abs((feet.max.z + feet.min.z) / 2 - STAND_Z) < 3.5, `${id} 腳的前後範圍 ${feet.min.z.toFixed(1)}～${feet.max.z.toFixed(1)}`);
    // 臉朝 +z：眼睛在身體中心前面
    assert.ok(eyes.z > STAND_Z + 1, `${id} 的臉要朝向觀眾`);
    const want = faceAt(0);
    assert.ok(Math.abs(eyes.y - want[1]) < 1.6 && Math.abs(eyes.z - want[2]) < 1.6 && Math.abs(eyes.x - want[0]) < 1, `${id} 的臉在 ${eyes.toArray().map((x) => x.toFixed(1))}，FACE 算的是 ${want}`);
  }
});

test('冠軍特寫段：臉在畫面正中間而且夠大（頭佔畫面高度四成以上）', async () => {
  await loadSceneryModels();
  const cam = new THREE.PerspectiveCamera(40, 16 / 9, 1, 5000);
  for (const slots of SETS) {
    for (const { id } of CHARACTERS) {
      const { eyes } = standOn(id, 0);
      for (let t = 6.5; t <= 8.2; t += 0.1) {
        const c = podiumCamera(t, slots);
        cam.position.set(...c.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(...c.look);
        cam.fov = c.fov;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        const p = eyes.clone().project(cam);
        assert.ok(Math.abs(p.x) < 0.08 && Math.abs(p.y) < 0.12, `${slots} ${id} 第 ${t.toFixed(1)} 秒臉在 ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
        // 頭高約 9（Q 版頭身比 1:2.5），看它在畫面上多高
        const headTop = eyes.clone().add(new THREE.Vector3(0, 5, 0)).project(cam);
        const chin = eyes.clone().add(new THREE.Vector3(0, -4, 0)).project(cam);
        assert.ok((headTop.y - chin.y) / 2 > 0.4, `${slots} ${id} 頭只佔畫面 ${(((headTop.y - chin.y) / 2) * 100).toFixed(0)}%`);
      }
    }
  }
});

test('頒獎台模型：精緻版 40,000 面以內、-low 版 4,000 面以內，名次數字是立體字，三階高低不同', async () => {
  await loadSceneryModels();
  const faces = (name) => Object.values(sceneryKit(THREE, name).geometries()).reduce((s, g) => s + g.index.count / 3, 0);
  for (const name of ['podium-set', 'podium-trophy', 'podium-set-low', 'podium-trophy-low']) assert.ok(sceneryKit(THREE, name), `少了 ${name}`);
  const high = faces('podium-set') + faces('podium-trophy');
  const low = faces('podium-set-low') + faces('podium-trophy-low');
  assert.ok(high > 15000 && high <= 40000, `精緻版 ${high} 面`);
  assert.ok(low <= 4000 && low < high / 4, `-low 版 ${low} 面`);
  const hs = PODIUM_SIZE.steps.map((s) => s.h);
  assert.ok(hs[0] > hs[1] && hs[1] > hs[2], '第一名最高、第三名最低');
  // 台座的高度和模型對得上：每個台座 x 範圍內，模型最高點（台面）在 base + h 附近
  const geos = Object.values(sceneryKit(THREE, 'podium-set').geometries());
  PODIUM_SIZE.steps.forEach((st) => {
    let top = 0;
    for (const g of geos) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getX(i) - st.x) < PODIUM_SIZE.width / 2 - 0.5 && Math.abs(p.getZ(i)) < 8 && p.getY(i) < 40) top = Math.max(top, p.getY(i));
      }
    }
    assert.ok(Math.abs(top - (PODIUM_SIZE.base + st.h)) < 0.6, `x=${st.x} 的台面在 ${top.toFixed(2)}`);
  });
});

test('建好再釋放：連續頒獎好幾次，場景裡不會多出東西，人偶共用的幾何不會被丟掉', async () => {
  await loadSceneryModels();
  const track = TRACKS[0];
  const players = CHARACTERS.slice(0, 3).map((c, i) => ({ id: i + 1, name: `P${i}`, color: '#f00', loadout: { char: c.id } }));
  const world = createKartScene(THREE, { track, players, quality: 'low' });
  const count = () => {
    let n = 0;
    world.scene.traverse(() => n++);
    return n;
  };
  const before = count();
  const shared = buildPilot(THREE, CHARACTERS[0].id, 'high').shared.geometry;
  let disposed = 0;
  shared.addEventListener('dispose', () => disposed++);
  for (let round = 0; round < 3; round++) {
    const lineup = podiumLineup(res(3)).map((e, i) => ({ ...e, char: CHARACTERS[i % CHARACTERS.length].id }));
    const p = createPodium(THREE, { world, track, lineup, quality: 'low' });
    for (let t = 0; t <= PODIUM_TIME; t += 0.5) p.update(t, 16 / 9);
    assert.ok(world.scene.getObjectByName('podium'));
    assert.ok(p.people.every((x) => x.pilot), '三個人偶都在');
    p.dispose();
    assert.equal(world.scene.getObjectByName('podium'), undefined);
  }
  assert.equal(count(), before, '釋放後場景物件數量回到原本');
  assert.equal(disposed, 0, '車上共用的人偶幾何不可以被丟掉');
  world.dispose();
});

test('名次順序：冠軍拿獎盃、站中間最高；第二名在觀眾左邊、第三名在右邊', () => {
  const [a, b, c] = [0, 1, 2].map(faceAt);
  assert.ok(a[1] > b[1] && b[1] > c[1]);
  assert.ok(b[0] < a[0] && a[0] < c[0]);
  assert.ok(FACE.up > 10);
});

test('獎盃一直握在冠軍手裡（連續播 11 秒，每 0.05 秒檢查杯腳到拳心的距離）；冠軍特寫時獎盃整座在畫面裡、不閉眼', async () => {
  await loadSceneryModels();
  const track = TRACKS[0];
  const players = CHARACTERS.slice(0, 3).map((c, i) => ({ id: i + 1, name: `P${i}`, color: '#f00', loadout: { char: c.id } }));
  const world = createKartScene(THREE, { track, players, quality: 'low' });
  const lineup = podiumLineup(res(3)).map((e, i) => ({ ...e, char: CHARACTERS[i % CHARACTERS.length].id }));
  const p = createPodium(THREE, { world, track, lineup, quality: 'low' });
  const champ = p.people.find((x) => x.entry.slot === 0).pilot;
  const fist = new THREE.Vector3();
  const grip = new THREE.Vector3();
  const box = new THREE.Box3();
  const corner = new THREE.Vector3();
  let worst = 0;
  for (let f = 0; f <= PODIUM_TIME * 20; f++) {
    const t = f / 20;
    p.update(t, 16 / 9);
    champ.armR.updateWorldMatrix(true, false);
    fist.copy(champ.handR).applyMatrix4(champ.armR.matrixWorld);
    p.trophy.updateWorldMatrix(true, true);
    grip.set(0, TROPHY_GRIP, 0).applyMatrix4(p.trophy.matrixWorld);
    worst = Math.max(worst, grip.distanceTo(fist));
    if (t >= 6.5 && t <= 8.2) {
      // 整座獎盃在畫面裡（上下各留 6% 給電影黑邊）
      box.setFromObject(p.trophy);
      for (let k = 0; k < 8; k++) {
        corner.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(p.camera);
        assert.ok(Math.abs(corner.x) < 1 && Math.abs(corner.y) < 0.88, `第 ${t.toFixed(2)} 秒獎盃有一角在畫面外：${corner.x.toFixed(2)}, ${corner.y.toFixed(2)}`);
      }
    }
    if (t >= BLINK_OFF[0] && t <= BLINK_OFF[1]) {
      for (const x of p.people) assert.equal(x.pilot.eyes.scale.y, 1, `第 ${t.toFixed(2)} 秒第 ${x.entry.place} 名在閉眼`);
    }
  }
  assert.ok(worst < 0.5, `獎盃離開手 ${worst.toFixed(2)}`);
  p.dispose();
  world.dispose();
});

test('眨眼只在冠軍特寫以外的時間，三個人錯開', () => {
  for (let t = 0; t <= PODIUM_TIME; t += 0.01) {
    for (const slot of [0, 1, 2]) if (t >= 6 && t <= 8.4) assert.equal(blinking(slot, t), false);
  }
  const first = [0, 1, 2].map((slot) => {
    let t = 0;
    while (!blinking(slot, t) && t < 5) t += 0.01;
    return t.toFixed(2);
  });
  assert.equal(new Set(first).size, 3, `三個人同時眨眼：${first}`);
});
