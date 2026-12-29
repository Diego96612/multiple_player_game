// 帶後製的遊戲內截圖：node tools/shot-post.mjs <輸出檔> [賽道] [畫質] [第幾個控制點] [往前看幾點]
// 例：node tools/shot-post.mjs out.png valley high 20 8
//
// tools/blender/shot-track.js 是直接畫場景，沒有後製，所以看不到 SSAO、泛光、光束、
// 速度感、暗角和 ACES 色調映射，也看不到調色。要檢查那些東西就用這一支。
// 容器裡沒有顯示卡，走 swiftshader 軟體繪圖，所以會慢，但畫出來的結果一樣。
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const [out, id = 'valley', quality = 'high', from = '20', ahead = '8'] = process.argv.slice(2);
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

await page.evaluate(async ([track, level, k, look]) => {
  const at = '/games/kart/';
  const [THREE, { TRACKS }, scene3d, { createPost }, photo] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`),
    import(`${at}post.js`), import(`${at}photo-materials.js`),
  ]);
  if (!(await photo.loadPhotoTextures(level))) throw new Error('照片材質載不起來');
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
  const a = t.pts[k % t.n];
  const b = t.pts[(k + look) % t.n];
  // 比賽時影子的取景會跟著車子縮，截圖也要照做，不然看到的影子會比實際粗
  world.fitShadow?.([{ x: a.x, z: a.y }]);
  const post = createPost(THREE, renderer, { quality: level, track: t, scene: world.scene, sky: world.sky });
  const cam = new THREE.PerspectiveCamera(50, 1.6, 1, 20000);
  cam.position.set(a.x, a.z + 22, a.y);
  cam.lookAt(b.x, b.z + 20, b.y);
  // 畫兩次：第一次先把後製用的畫面填起來
  for (let i = 0; i < 2; i++) post.render(world.scene, cam, { speed: 0 });
  window.done = true;
}, [id, quality, Number(from), Number(ahead)]);

await page.waitForFunction(() => window.done, null, { timeout: 300_000 });
await page.screenshot({ path: out });
console.log(`${id} ${quality} → ${out}`);
await browser.close();
await app.stop();
