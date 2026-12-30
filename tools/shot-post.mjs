// 帶後製的遊戲內截圖：node tools/shot-post.mjs <輸出檔> [賽道] [畫質] [第幾個控制點] [往前看幾點] [看哪一棟]
// 例：node tools/shot-post.mjs out.png valley high 20 8
// 看哪一棟：例如 houses:villa1 或 shops:shop（第 0 棟，離路最近）；單獨擺的地標用「名稱:第幾個」，例如 cabin:1、lookout、watermill，相機改放在離那棟最近的路面上、高 14，看向那一棟，
// 前兩個數字（控制點、往前看）此時不用；例：node tools/shot-post.mjs out.png bay high 0 0 houses:villa0
// 第 7 個參數（選用）是相對那一棟的鏡頭 [前方距離, 側移, 相機高, 看的高度]，寫法和 shot-track.js 一樣，拿來近拍屋頂、簷口：
//   node tools/shot-post.mjs roof.png bay high 0 0 houses:villa2 '[34,-14,62,52]'
//
// tools/blender/shot-track.js 是直接畫場景，沒有後製，所以看不到 SSAO、泛光、光束、
// 速度感、暗角和 ACES 色調映射，也看不到調色。要檢查那些東西就用這一支。
// 容器裡沒有顯示卡，走 swiftshader 軟體繪圖，所以會慢，但畫出來的結果一樣。
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const [out, id = 'valley', quality = 'high', from = '20', ahead = '8', target = '', near = ''] = process.argv.slice(2);
if (!out) throw new Error('要給輸出檔名');

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: process.platform === 'win32'
    ? ['--use-angle=d3d11', '--ignore-gpu-blocklist']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('主控台：', m.text()));
await page.goto(`http://127.0.0.1:${port}/`);

await page.evaluate(async ([track, level, k, look, target, near]) => {
  const at = '/games/kart/';
  const [THREE, { TRACKS }, scene3d, { createPost }, photo, models, hdri] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`),
    import(`${at}post.js`), import(`${at}photo-materials.js`), import(`${at}scenery-models.js`), import(`${at}hdri.js`),
  ]);
  if (!(await photo.loadPhotoTextures(level))) throw new Error('照片材質載不起來');
  // 和遊戲一樣先載 Blender 場景模型與天空照片，不然看到的是程式拼的備用版
  await models.loadSceneryModels();
  await hdri.loadHdri(level);
  const t = TRACKS.find((x) => x.id === track);
  if (!t) throw new Error(`沒有這條賽道：${track}`);
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 600;
  canvas.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true });
  renderer.setSize(960, 600, false);
  scene3d.setupRenderer(THREE, renderer, t, level);
  const world = scene3d.createKartScene(THREE, { track: t, players: [], quality: level });
  world.setupHdri?.(renderer);
  let a = t.pts[k % t.n];
  let b = t.pts[(k + look) % t.n];
  let aim = null;
  if (target) {
    const [base, kit] = target.split(':');
    let m = null;
    world.scene.traverse((o) => { if (!m && o.isInstancedMesh && o.name === base && (!kit || o.userData.kit === kit)) m = o; });
    if (m) {
      const mat = new THREE.Matrix4();
      m.getMatrixAt(0, mat);
      aim = new THREE.Vector3().setFromMatrixPosition(mat);
      aim.ry = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().extractRotation(mat), 'YXZ').y;
    } else {
      // 單獨擺的地標（森林的瞭望樹屋 lookout、磨坊 watermill、小木屋 cabin）不是大量複製的：名稱後面的數字是第幾個，例如 cabin:1
      const list = [];
      world.scene.traverse((o) => { if (o.name === base && !o.isMesh) list.push(o); });
      const g = list[Number(kit) || 0];
      if (!g) throw new Error(`找不到 ${target}`);
      g.updateWorldMatrix(true, false);
      aim = new THREE.Vector3().setFromMatrixPosition(g.matrixWorld);
      aim.ry = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().extractRotation(g.matrixWorld), 'YXZ').y;
    }
    let best = 0;
    t.pts.forEach((q, i) => { if (Math.hypot(q.x - aim.x, q.y - aim.z) < Math.hypot(t.pts[best].x - aim.x, t.pts[best].y - aim.z)) best = i; });
    a = t.pts[(best - 4 + t.n) % t.n];
    b = null;
  }
  // 比賽時影子的取景會跟著車子縮，截圖也要照做，不然看到的影子會比實際粗
  world.fitShadow?.([aim && near ? { x: aim.x, z: aim.z } : { x: a.x, z: a.y }]);
  const post = createPost(THREE, renderer, { quality: level, track: t, scene: world.scene, sky: world.sky });
  const cam = new THREE.PerspectiveCamera(50, 1.6, 1, 20000);
  if (aim && near) {
    const [fwd, side, up, lk] = near;
    cam.position.set(aim.x + Math.sin(aim.ry) * fwd + Math.cos(aim.ry) * side, aim.y + up, aim.z + Math.cos(aim.ry) * fwd - Math.sin(aim.ry) * side);
    cam.lookAt(aim.x, aim.y + lk, aim.z);
  } else if (aim) {
    cam.position.set(a.x, a.z + 14, a.y);
    cam.lookAt(aim.x, aim.y + 22, aim.z);
  } else {
    cam.position.set(a.x, a.z + 22, a.y);
    cam.lookAt(b.x, b.z + 20, b.y);
  }
  // 畫兩次：第一次先把後製用的畫面填起來
  for (let i = 0; i < 2; i++) post.render(world.scene, cam, { speed: 0 });
  window.done = true;
}, [id, quality, Number(from), Number(ahead), target, near ? JSON.parse(near) : null]);

await page.waitForFunction(() => window.done, null, { timeout: 300_000 });
await page.screenshot({ path: out });
console.log(`${id} ${quality} → ${out}`);
await browser.close();
await app.stop();
