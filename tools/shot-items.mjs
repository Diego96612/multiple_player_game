// 道具造型截圖：node tools/shot-items.mjs <輸出檔> [道具 key,道具 key,...]
// 不給 key 就畫全部九種道具，每個道具一格，從斜前上方看。
// 鏡頭會依道具的 bounding sphere 自動調整距離，所以無論大小都看得清楚。
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const [out, only] = process.argv.slice(2);
if (!out) throw new Error('要給輸出檔名');

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: process.platform === 'win32' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
await page.goto(`http://127.0.0.1:${port}/`);

const names = await page.evaluate(async ([want]) => {
  const at = '/games/kart/';
  const [THREE, { trapModels, flyingModels, effectModels }] = await Promise.all([
    import('/vendor/three/three.module.js'),
    import(`${at}item-models.js`),
  ]);

  // 合併所有道具模型，
  const allModels = {
    ...trapModels(THREE, true),
    ...flyingModels(THREE, true),
    ...effectModels(THREE, true),
  };
  const list = want ? want.split(',') : Object.keys(allModels);

  // 計算分格，
  const cols = Math.ceil(Math.sqrt(list.length));
  const rows = Math.ceil(list.length / cols);

  // 建立 canvas 和 renderer，
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  canvas.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(960, 540, false);
  renderer.setScissorTest(true);
  renderer.setClearColor(0x20242c);

  // 建立場景和燈光，
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3630, 2.2));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
  sun.position.set(60, 90, 40);
  scene.add(sun);

  // 建立鏡頭，
  const cam = new THREE.PerspectiveCamera(30, (960 / cols) / (540 / rows), 1, 2000);
  renderer.clear();

  // 為每個道具畫一格，
  for (let i = 0; i < list.length; i++) {
    const key = list[i];
    const model = allModels[key];
    if (!model) {
      console.warn(`道具 ${key} 不存在`);
      continue;
    }

    // 建立 mesh，
    const mesh = new THREE.Mesh(model.geo, model.mat);
    scene.add(mesh);

    // 計算 bounding box，決定鏡頭距離和注視點，
    model.geo.computeBoundingBox();
    const box = model.geo.boundingBox;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z);

    // 分格視窗，
    const w = 960 / cols;
    const h = 540 / rows;
    const x = (i % cols) * w;
    const y = 540 - Math.floor(i / cols + 1) * h;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);

    // 鏡頭從斜前上方看，對準幾何中心，
    cam.position.set(center.x + r * 1.0, center.y + r * 0.8, center.z + r * 1.2);
    cam.lookAt(center);

    renderer.render(scene, cam);
    scene.remove(mesh);
  }

  return list;
}, [only ?? null]);

await page.screenshot({ path: out });
console.log(`格位對照：${names.map((k, i) => `${i + 1}:${k}`).join(' ')}`);
await browser.close();
await app.stop();
