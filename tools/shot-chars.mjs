// 角色造型截圖：node tools/shot-chars.mjs <輸出檔> [角色 id,角色 id,...] [wide]
// 加 wide 會從斜後方拉遠拍，看得到背在身上的東西；不加是正面近拍，看臉
// 不給角色就畫全部。每個角色一格，從斜前上方看坐在座艙裡的樣子。
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const [out, only, view] = process.argv.slice(2);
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

const names = await page.evaluate(async ([want, wide]) => {
  const at = '/games/kart/';
  const [THREE, { CHARACTERS, DEFAULT_LOADOUT }, { buildKart }] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}loadout.js`), import(`${at}kart-models.js`), import(`${at}scenery-models.js`).then((m) => m.loadPilotModels()),
  ]);
  const list = want ? want.split(',') : CHARACTERS.map((c) => c.id);
  const cols = Math.ceil(Math.sqrt(list.length));
  const rows = Math.ceil(list.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  canvas.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(960, 540, false);
  renderer.setScissorTest(true);
  renderer.setClearColor(0x20242c);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3630, 2.2));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
  sun.position.set(60, 90, 40);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(wide ? 34 : 22, (960 / cols) / (540 / rows), 1, 2000);
  renderer.clear();
  for (let i = 0; i < list.length; i++) {
    const kart = buildKart(THREE, { color: '#d94f3a', loadout: { ...DEFAULT_LOADOUT, char: list[i] }, quality: 'high' });
    scene.add(kart);
    const w = 960 / cols;
    const h = 540 / rows;
    const x = (i % cols) * w;
    const y = 540 - Math.floor(i / cols + 1) * h;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    if (wide) {
      // 從斜後上方拉遠：看得到背在身上的東西和整台車
      cam.position.set(14, 46, 54);
      cam.lookAt(-4, 16, 0);
    } else {
      // 角色臉朝 +x，所以從正前方稍微偏右上看，才看得到臉；頭在 y≈21
      cam.position.set(46, 30, 15);
      cam.lookAt(-1, 20.5, 0);
    }
    renderer.render(scene, cam);
    scene.remove(kart);
  }
  return list;
}, [only ?? null, view === 'wide']);

await page.screenshot({ path: out });
console.log(`${names.join('、')} → ${out}`);
await browser.close();
await app.stop();
