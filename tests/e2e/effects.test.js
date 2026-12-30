// 端對端測試：電視的全特效畫面（體積雲、光束、SSR、泛光、煙）與照片材質地面在真的瀏覽器裡編得過、畫得出來
// 測試機沒有顯示卡，比賽會自動改用精簡畫質，所以這裡直接把場景建起來畫幾張
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupParty } from './helpers.js';

const party = setupParty();

for (const [id, quality] of [['neon', 'high'], ['valley', 'mid']]) {
  test(`${id} 的 ${quality} 畫質：著色器沒有錯誤，畫面有明有暗`, async () => {
    const page = await (await party.browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    await page.goto(`${party.base}/`);
    const seen = await page.evaluate(async ([track, level]) => {
      const at = '/games/kart/';
      const [THREE, { TRACKS }, scene3d, { createPost }, photo] = await Promise.all([import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`), import(`${at}post.js`), import(`${at}photo-materials.js`)]);
      // 峽谷這一組順便把照片材質載進來，確認照片版地面與路面的著色器在真的瀏覽器裡編得過；霓虹那組維持退回程式貼圖
      if (track === 'valley' && !(await photo.loadPhotoTextures(level))) throw new Error('照片材質載不起來');
      const t = TRACKS.find((x) => x.id === track);
      const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
      renderer.setSize(320, 180, false);
      renderer.setScissorTest(true);
      scene3d.setupRenderer(THREE, renderer, t);
      const world = scene3d.createKartScene(THREE, { track: t, players: [], quality: level });
      const post = createPost(THREE, renderer, { quality: level, track: t, scene: world.scene, sky: world.sky });
      const cam = new THREE.PerspectiveCamera(70, 16 / 9, 1, 9000);
      const p = t.pts[60];
      cam.position.set(p.x - Math.cos(p.angle) * 90, p.z + 45, p.y - Math.sin(p.angle) * 90);
      cam.lookAt(p.x, p.z + 20, p.y);
      for (let i = 0; i < 2; i++) post.render(world.scene, cam, { speed: 0.6 });
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 36;
      const g = c.getContext('2d');
      g.drawImage(renderer.domElement, 0, 0, 64, 36);
      const d = g.getImageData(0, 0, 64, 36).data;
      let min = 765;
      let max = 0;
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i] + d[i + 1] + d[i + 2];
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
      const out = { enabled: post.enabled, min, max, software: scene3d.isSoftwareRenderer(renderer) };
      post.dispose();
      world.dispose();
      renderer.dispose();
      return out;
    }, [id, quality]);
    assert.equal(seen.enabled, true);
    assert.ok(seen.max - seen.min > 150, `畫面沒有層次：${JSON.stringify(seen)}`);
    assert.deepEqual(errors, []);
    await page.context().close();
  });
}

test('食人花與丟道具在真的瀏覽器裡畫得出來：花長在車上、伸脖子咬人，香蕉皮在空中、龜殼丟出去，著色器沒有錯誤', async () => {
  const page = await (await party.browser.newContext({ viewport: { width: 320, height: 240 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${party.base}/`);
  const seen = await page.evaluate(async () => {
    const at = '/games/kart/';
    const [THREE, { TRACKS }, scene3d, engine, net, scenery, { DEFAULT_LOADOUT }] = await Promise.all([
      import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`), import(`${at}engine.js`), import(`${at}net.js`), import(`${at}scenery-models.js`), import(`${at}loadout.js`),
    ]);
    await Promise.all([scenery.loadItemModels(), scenery.loadPilotModels()]);
    const t = TRACKS[1];
    const players = [1, 2, 3].map((id) => ({ id, name: `P${id}`, color: '#d94f3a', loadout: DEFAULT_LOADOUT }));
    const race = engine.createRace({ track: t, players, seed: 1 });
    race.phase = 'race';
    race.boxes = [];
    race.coins = [];
    race.karts.forEach((k, i) => {
      const seg = 60 + [0, 8, 30][i];
      const p = t.pts[seg];
      Object.assign(k, { x: p.x, y: p.y, z: p.z, seg, angle: p.angle, moveAngle: p.angle, progress: seg, lastGood: { x: p.x, y: p.y, seg } });
    });
    const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
    renderer.setSize(320, 240, false);
    const world = scene3d.createKartScene(THREE, { track: t, players, quality: 'mid' });
    const use = (id, item) => {
      race.karts[id - 1].item = item;
      for (const e of engine.useItem(race, id)) if (e.type === 'use') world.used(e.id, e.item);
    };
    use(1, 'flytrap');
    use(3, 'turtle');
    let time = 0;
    let bit = null;
    for (let i = 0; i < 46; i++) {
      for (const e of engine.step(race, 1 / 60)) if (e.type === 'bite') bit = e.result;
      if (i === 20) use(2, 'banana');
      world.update(net.viewFromRace(race), (time += 1 / 60));
    }
    const cam = new THREE.PerspectiveCamera(50, 4 / 3, 1, 9000);
    const mesh = world.karts.get(1);
    mesh.updateMatrixWorld(true);
    cam.position.copy(mesh.localToWorld(new THREE.Vector3(-40, 40, -45)));
    cam.lookAt(mesh.localToWorld(new THREE.Vector3(10, 16, 0)));
    renderer.render(world.scene, cam);
    const d = new Uint8Array(320 * 240 * 4);
    const gl = renderer.getContext();
    gl.readPixels(0, 0, 320, 240, gl.RGBA, gl.UNSIGNED_BYTE, d);
    let green = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] * 1.25 && d[i + 1] > d[i + 2] * 1.4 && d[i + 1] > 70) green++;
    const out = {
      plant: !!mesh.getObjectByName('flytrap')?.visible,
      bit,
      banana: world.itemLayers.banana.count(),
      turtle: world.itemLayers.turtle.count(),
      green,
    };
    world.dispose();
    renderer.dispose();
    return out;
  });
  assert.equal(seen.plant, true, '花長在車上');
  assert.ok(seen.bit, '伸脖子咬了一口');
  assert.ok(seen.banana >= 1 && seen.turtle >= 1, `香蕉皮、龜殼都畫出來 ${JSON.stringify(seen)}`);
  assert.ok(seen.green > 300, `近拍看得到綠色的花 ${seen.green}`);
  assert.deepEqual(errors, []);
  await page.context().close();
});
