// 用遊戲本身的模型和材質把五台車排成一張圖（車尾、斜前方、側面）
// 用法：node tools/blender/preview.js <輸出.png> [high|low] [特寫的車名｜parts｜wheels｜wheels-back｜engines]
// wheels／wheels-back／wheels-front：六種輪子的正面／背面特寫（用模型檔裡的鍛造輪胎 tyre-*，看得到碟盤）；engines：六種引擎特寫
import { createRequire } from 'node:module';
import { createApp } from '../../server/app.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const [out = 'preview.png', quality = 'high', only = ''] = process.argv.slice(2);

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', args: process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1250 } });
page.on('pageerror', (e) => console.error(e.message));
page.on('console', (m) => m.type() === 'error' && console.error(m.text()));

const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#5f636a"><canvas id="c"></canvas><script type="module">
import * as THREE from '/vendor/three/three.module.js';
import { buildKart } from '/games/kart/kart-models.js';
import { loadForged, forgedGeometry } from '/games/kart/forged.js';
import { metalMaterial } from '/games/kart/car-metal.js';
await loadForged('${quality}');
const only = '${only}';
const W = 1500, H = 1250;
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true });
renderer.setSize(W, H);
renderer.setScissorTest(true);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x5f636a);
scene.add(new THREE.HemisphereLight(0xffffff, 0x30344a, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(40, 80, 50);
scene.add(sun);
const cars = only && !only.includes(':') ? [only] : ['r8', 'f458', 'f488', 'huracan', 'nsx'];
const colors = ['#b9c2cc', '#d01822', '#e6b01e', '#1f9a4c', '#d8d8d2'];
const views = only ? [[0.65, 0.35], [2.5, 0.45], [1.5708, 0.05], [0, 1.45]] : [[3.14159, 0.42], [0.65, 0.35], [1.5708, 0.06]];
const cols = only ? 2 : 3, rows = only ? 2 : cars.length;
const cw = W / cols, ch = H / rows;
const camera = new THREE.PerspectiveCamera(20, cw / ch, 1, 2000);
const [mode, pick] = only.split(':');
if (mode === 'wheels' || mode === 'wheels-back' || mode === 'wheels-front' || mode === 'engines') {
  // 特寫：三欄兩列，每格一款（wheels:forged 只看一款、整張圖）；輪子用模型檔裡的鍛造輪胎（沒有的話退回遊戲裡的輪胎）
  const isTyre = mode !== 'engines';
  const ids = pick ? [pick] : isTyre ? ['forged', 'slick', 'aero', 'rain', 'rally', 'drift'] : ['v6', 'v8', 'flat', 'hybrid', 'v10', 'turbo'];
  const w = pick ? W : W / 3, h = pick ? H : H / 2;
  camera.aspect = w / h;
  camera.fov = 20;
  camera.updateProjectionMatrix();
  ids.forEach((id, i) => {
    const kart = buildKart(THREE, { color: colors[1], loadout: { char: 'fox', body: 'f458', engine: isTyre ? 'v8' : id, tyre: isTyre ? id : 'forged' }, quality: '${quality}' });
    const group = new THREE.Group();
    const names = isTyre ? ['kart-rims'] : ['kart-engine'];
    for (const n of names) {
      const src = kart.getObjectByName(n);
      group.add(new THREE.Mesh(src.geometry, src.material));
    }
    if (isTyre) {
      let geo = null;
      try { geo = forgedGeometry(THREE, '${quality}', 'tyre-' + id); } catch { geo = kart.getObjectByName('kart-wheels').geometry; }
      group.add(new THREE.Mesh(geo, metalMaterial(THREE, 0x222222)));
    }
    scene.add(group);
    const back = mode === 'wheels-back';
    const [at, dist, dir] = isTyre ? [[0, 0, back ? -1 : 0.5], 30, back ? [-0.55, 0.3, -1] : mode === 'wheels-front' ? [0.02, 0.02, 1] : [0.55, 0.3, 1]] : [[0, 2.2, 0], 34, [-0.55, 0.9, 0.6]];
    const d = new THREE.Vector3(...dir).normalize().multiplyScalar(dist);
    camera.position.set(at[0] + d.x, at[1] + d.y, at[2] + d.z);
    camera.lookAt(...at);
    renderer.setViewport((i % 3) * w, H - (Math.floor(i / 3) + 1) * h, w, h);
    renderer.setScissor((i % 3) * w, H - (Math.floor(i / 3) + 1) * h, w, h);
    renderer.render(scene, camera);
    scene.remove(group);
  });
} else if (only === 'parts') {
  // 零件展示：上兩排六種輪圈（含輪胎），下兩排六種引擎
  const tyres = ['forged', 'slick', 'aero', 'rain', 'rally', 'drift'];
  const engines = ['v6', 'v8', 'flat', 'hybrid', 'v10', 'turbo'];
  const w = W / 3, h = H / 4;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  [...tyres, ...engines].forEach((id, i) => {
    const isTyre = i < 6;
    const kart = buildKart(THREE, { color: colors[1], loadout: { char: 'fox', body: 'f458', engine: isTyre ? 'v8' : id, tyre: isTyre ? id : 'forged' }, quality: '${quality}' });
    const names = isTyre ? ['kart-wheels', 'kart-rims'] : ['kart-engine'];
    const group = new THREE.Group();
    for (const n of names) {
      const src = kart.getObjectByName(n);
      group.add(new THREE.Mesh(src.geometry, src.material));
    }
    scene.add(group);
    const [at, dist, dir] = isTyre ? [[0, 0, 0], 38, [0.45, 0.25, 1]] : [[0, 3, 0], 48, [-0.6, 0.85, 0.55]];
    const d = new THREE.Vector3(...dir).normalize().multiplyScalar(dist);
    camera.position.set(at[0] + d.x, at[1] + d.y, at[2] + d.z);
    camera.lookAt(...at);
    renderer.setViewport((i % 3) * w, H - (Math.floor(i / 3) + 1) * h, w, h);
    renderer.setScissor((i % 3) * w, H - (Math.floor(i / 3) + 1) * h, w, h);
    renderer.render(scene, camera);
    scene.remove(group);
  });
} else
cars.forEach((body, i) => {
  const kart = buildKart(THREE, { color: colors[only ? 1 : i], loadout: { char: 'fox', body, engine: 'v8', tyre: 'forged' }, quality: '${quality}' });
  scene.add(kart);
  views.forEach(([az, tilt], j) => {
    const r = only ? 175 : 195;
    camera.position.set(Math.cos(az) * Math.cos(tilt) * r, Math.sin(tilt) * r + 7, Math.sin(az) * Math.cos(tilt) * r);
    camera.lookAt(0, 8, 0);
    const col = only ? j % 2 : j, row = only ? Math.floor(j / 2) : i;
    renderer.setViewport(col * cw, H - (row + 1) * ch, cw, ch);
    renderer.setScissor(col * cw, H - (row + 1) * ch, cw, ch);
    renderer.render(scene, camera);
  });
  scene.remove(kart);
});
window.done = true;
</script>`;

await page.route('**/__preview', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
await page.goto(`http://127.0.0.1:${port}/__preview`);
await page.waitForFunction(() => window.done, null, { timeout: 60_000 });
await page.screenshot({ path: out });
await browser.close();
await app.stop();
console.log(`已輸出 ${out}`);
