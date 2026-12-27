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
