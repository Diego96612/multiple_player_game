// 道具模型截圖（models/items.bin，由 tools/blender/items.py 產生）
//   node tools/shot-items.mjs <輸出檔> [零件,零件,...] [high|low]   每個零件一格，從斜前上方看
//   node tools/shot-items.mjs --art                                 產生說明頁用的圖 public/games/kart/item-art/*.png
// 說明頁的圖是透明底 512×512，物體填滿約八成；鼓含鼓棒、道具箱含玻璃與問號。
// 不給零件就畫全部。鏡頭依零件的包圍盒自動調整距離，大小不同也都看得清楚。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ART_DIR = path.resolve(HERE, '../public/games/kart/item-art');
const args = process.argv.slice(2);
const art = args.includes('--art');
// --only=banana,coin：說明頁的圖只重拍指定的幾張，其他圖不動
const artOnly = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const [out, only, quality = 'high'] = args.filter((a) => !a.startsWith('--'));
if (!art && !out) throw new Error('要給輸出檔名，或用 --art 產生說明頁的圖');

// 說明頁每張圖要放哪些零件，以及從哪個方向看（方位角、仰角，度）
const ART = {
  rocket: { parts: ['rocket'], view: [38, 22] },
  magnet: { parts: ['magnet'], view: [28, 18] },
  turtle: { parts: ['turtle'], view: [30, 34] },
  drum: { parts: ['drum', 'drumsticks'], view: [30, 30] },
  banana: { parts: ['banana'], view: [30, 16], fill: 0.9 }, // 低角度側看，黃色外皮才佔得多；四人分割時圖很小，所以填滿九成
  shield: { parts: ['shield'], view: [36, 16] },
  // 食人花：用遊戲裡同一套組裝（flytrap.js），擺成嘴巴張開、頭朝前的樣子
  flytrap: { plant: { open: 0.9, reach: 0.45, target: [22, 10, 6] }, parts: [], view: [58, 14] },
  coin: { parts: ['coin'], view: [22, 8] },
  box: { parts: ['box-trim', 'box'], view: [35, 26] },
  // 暈眩：三顆繞圈的星星（零件寫成「名稱@x,y,z」可以擺位置）
  stun: { parts: ['star@-6,0,0', 'star@5,3,-3', 'star@1,-4,4'], view: [20, 15] },
};
// 實際要拍的說明頁圖
const ARTS = Object.entries(ART).filter(([n]) => !artOnly.length || artOnly.includes(n));
const ALL = ['rocket', 'magnet', 'turtle', 'drum', 'drumsticks', 'banana', 'shield', 'coin', 'box', 'box-trim', 'star', 'flytrap-leaves', 'flytrap-stem', 'flytrap-head', 'flytrap-top', 'flytrap-bottom'];

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: process.platform === 'win32' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const size = art ? 512 : 960;
const page = await browser.newPage({ viewport: { width: size, height: art ? 512 : 640 } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
await page.goto(`http://127.0.0.1:${port}/`);

const shots = await page.evaluate(async ([jobs, level, W, H, transparent]) => {
  const at = '/games/kart/';
  const [THREE, scenery, models, flytrap] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}scenery-models.js`), import(`${at}item-models.js`), import(`${at}flytrap.js`),
  ]);
  await scenery.loadItemModels();
  const set = models.itemSet(THREE, level);
  if (!set) throw new Error(`items.bin 載不到：${scenery.itemModelsError()}`);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.setScissorTest(true);
  renderer.setClearColor(0x2a2f3a, transparent ? 0 : 1);

  // 柔和的攝影棚光：天光、主光、背光，另外做一張簡單的環境圖給金屬和玻璃反光
  const scene = new THREE.Scene();
  const studio = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = mix(vec3(0.25,0.22,0.2), vec3(1.0,0.97,0.92), smoothstep(-0.3,0.8,h)); c += vec3(2.2) * smoothstep(0.92,0.99, dot(normalize(vP), normalize(vec3(0.5,0.7,0.4)))); gl_FragColor = vec4(c,1.0); }',
  }));
  studio.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.02).texture;
  scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight(0xf4f0ff, 0x5a4c40, 0.9));
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
  scene.add(key, key.target);
  const back = new THREE.DirectionalLight(0xbfd8ff, 1.6);
  scene.add(back, back.target);

  const cam = new THREE.PerspectiveCamera(28, 1, 1, 4000);
  // 說明頁的圖一張一個道具，畫滿整張；截圖模式才分格
  const cols = transparent ? 1 : Math.ceil(Math.sqrt(jobs.length * 1.5));
  const rows = transparent ? 1 : Math.ceil(jobs.length / cols);
  const cw = W / cols;
  const ch = H / rows;
  const out = [];
  renderer.setScissor(0, 0, W, H);
  renderer.clear();
  jobs.forEach((job, i) => {
    const group = new THREE.Group();
    for (const spec of job.parts) {
      const [part, where] = spec.split('@');
      const mesh = models.itemMesh(THREE, set[part], part);
      if (where) {
        mesh.position.fromArray(where.split(',').map(Number));
        mesh.rotation.set(0, 0.35, 0.1 * mesh.position.x);
      }
      group.add(mesh);
    }
    if (job.plant) {
      const plant = flytrap.createFlytrap(THREE, set);
      plant.pose({ grow: 1, wilt: 0, reach: 0, flash: 0, ...job.plant }, 1.3, { target: job.plant.target && new THREE.Vector3(...job.plant.target) });
      group.add(plant.group);
    }
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const [az, el] = job.view.map((d) => (d * Math.PI) / 180);
    const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    cam.aspect = cw / ch;
    // 先放遠一點，再依包圍盒八個角投影後的範圍調整距離，讓物體填滿約八成
    let dist = r * 4;
    for (let pass = 0; pass < 3; pass++) {
      cam.position.copy(center).addScaledVector(dir, dist);
      cam.lookAt(center);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      let ext = 0;
      for (let k = 0; k < 8; k++) {
        const p = new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(cam);
        ext = Math.max(ext, Math.abs(p.x), Math.abs(p.y));
      }
      dist *= ext / job.fill;
    }
    key.position.copy(center).add(new THREE.Vector3(r * 2, r * 3, r * 2.4));
    key.target.position.copy(center);
    back.position.copy(center).add(new THREE.Vector3(-r * 2.5, r * 1.5, -r * 2.5));
    back.target.position.copy(center);
    const x = transparent ? 0 : (i % cols) * cw;
    const y = transparent ? 0 : H - (Math.floor(i / cols) + 1) * ch;
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    renderer.render(scene, cam);
    if (transparent) {
      // 說明頁的圖：讀回實際畫到的範圍，再拉近、置中，讓物體填滿約八成
      const gl = renderer.getContext();
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let x0 = W;
      let y0 = H;
      let x1 = 0;
      let y1 = 0;
      for (let yy = 0; yy < H; yy++) {
        for (let xx = 0; xx < W; xx++) {
          if (px[(yy * W + xx) * 4 + 3] < 24) continue;
          x0 = Math.min(x0, xx);
          x1 = Math.max(x1, xx);
          y0 = Math.min(y0, yy);
          y1 = Math.max(y1, yy);
        }
      }
      const k = Math.max(x1 - x0, y1 - y0) / (W * job.fill);
      const w = W * k;
      const h = H * k;
      // 只取包住物體的那一塊放大成整張（等於拉近鏡頭並置中）
      cam.setViewOffset(W, H, (x0 + x1) / 2 - w / 2, H - (y0 + y1) / 2 - h / 2, w, h);
      renderer.setScissor(0, 0, W, H);
      renderer.clear();
      renderer.render(scene, cam);
      cam.clearViewOffset();
    }
    scene.remove(group);
    if (transparent) {
      out.push(canvas.toDataURL('image/png'));
      renderer.setScissor(0, 0, W, H);
      renderer.clear();
    }
  });
  return out;
}, [
  art
    ? ARTS.map(([, a]) => ({ fill: 0.8, ...a }))
    : (only ? only.split(',') : ALL).map((p) => ({ parts: [p], view: [35, 25], fill: 0.85 })),
  art ? 'high' : quality, size, art ? 512 : 640, art,
]);

if (art) {
  fs.mkdirSync(ART_DIR, { recursive: true });
  let total = 0;
  ARTS.forEach(([name], i) => {
    const file = path.join(ART_DIR, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(shots[i].split(',')[1], 'base64'));
    total += fs.statSync(file).size;
    console.log(`${name}.png：${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  });
  console.log(`合計 ${(total / 1024).toFixed(0)} KB → ${ART_DIR}`);
} else {
  await page.screenshot({ path: out });
  console.log(`→ ${out}`);
}
await browser.close();
await app.stop();
