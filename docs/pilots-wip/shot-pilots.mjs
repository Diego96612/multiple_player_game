// 臨時截圖腳本：node shot-pilots.mjs <輸出資料夾> [視角,...]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '/home/user/multiple_player_game/node_modules/playwright/index.mjs';
import { createApp } from '/home/user/multiple_player_game/server/app.js';

const [outDir, only] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const W = 1400;
const H = 1050;
// [檔名, 鏡頭位置, 看的點, 視角, 選項]
const VIEWS = [
  ['01-face', [42, 23.5, 7], [0, 20.6, 0], 15, {}],
  ['02-front34', [34, 25, 27], [-2.5, 17, 0], 30, {}],
  ['03-side', [0, 19, 52], [-3, 17.5, 0], 30, {}],
  ['04-back', [-52, 20, 0], [-4, 17.5, 0], 30, {}],
  ['05-backhigh', [-46, 40, 14], [-4, 16, 0], 30, {}],
  ['06-low-front', [34, 25, 27], [-2.5, 17, 0], 30, { low: true }],
  ['06-low-back', [-46, 40, 14], [-4, 16, 0], 30, { low: true }],
  ['07-dizzy', [42, 23.5, 7], [0, 20.6, 0], 15, { dizzy: true }],
  ['08-kart-back', [-70, 42, 22], [0, 12, 0], 30, { kart: true }],
  ['08-kart-front', [50, 30, 38], [-2, 12, 0], 30, { kart: true }],
  ['09-front', [52, 19, 0], [-2, 17.5, 0], 30, {}],
  ['10-arm', [10, 19, 22], [0.5, 14, 4.5], 22, {}],
];
const jobs = VIEWS.filter((v) => !only || only.split(',').some((o) => v[0].startsWith(o)));

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text()); });
await page.goto(`http://127.0.0.1:${port}/`);
await page.evaluate(async ([W, H]) => {
  const at = '/games/kart/';
  const [THREE, scenery, kartModels, loadout] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}scenery-models.js`), import(`${at}kart-models.js`), import(`${at}loadout.js`),
  ]);
  await scenery.loadPilotModels();
  if (scenery.pilotModelsError()) throw new Error(scenery.pilotModelsError());
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9a9ea4);
  const studio = new THREE.Scene();
  studio.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = mix(vec3(0.3,0.29,0.28), vec3(1.0,0.98,0.95), smoothstep(-0.3,0.8,h)); c += vec3(1.6) * smoothstep(0.9,0.99, dot(normalize(vP), normalize(vec3(0.6,0.7,0.4)))); gl_FragColor = vec4(c,1.0); }',
  })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.03).texture;
  scene.environmentIntensity = 0.6;
  scene.add(new THREE.HemisphereLight(0xf6f2ff, 0x6a5e52, 1.1));
  const key = new THREE.DirectionalLight(0xfff3e2, 2.2);
  key.position.set(40, 60, 35);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xcfe0ff, 1.2);
  rim.position.set(-50, 30, -30);
  scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(80, 48), new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const FEEL = { skin: [0.55, 0], fur: [0.8, 0], cloth: [0.85, 0], lacquer: [0.35, 0.05], gold: [0.3, 0.9], eye: [0.15, 0], glow: null };
  const mats = {};
  const matOf = (k) => {
    if (!mats[k]) {
      const f = FEEL[k] ?? [0.6, 0];
      mats[k] = f ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: f[0], metalness: f[1] }) : new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    }
    return mats[k];
  };
  const PARTS = ['body', 'head', 'arm-l', 'arm-r', 'tail', 'staff'];
  function pilot({ low, dizzy }) {
    const g = new THREE.Group();
    for (const p of [...PARTS, dizzy ? 'eyes-dizzy' : 'eyes']) {
      const kit = scenery.sceneryKit(THREE, `pilot-monkey-${p}${low ? '-low' : ''}`);
      if (!kit) continue;
      for (const [k, geo] of Object.entries(kit.geometries())) {
        const m = new THREE.Mesh(geo, matOf(k));
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
      }
    }
    return g;
  }
  window.shoot = (eye, look, fov, opt) => {
    for (const ch of [...scene.children]) if (ch.userData.temp) scene.remove(ch);
    const root = new THREE.Group();
    root.userData.temp = true;
    const p = pilot(opt);
    if (opt.kart) {
      const kart = kartModels.buildKart(THREE, { color: '#d94f3a', loadout: { ...loadout.DEFAULT_LOADOUT, char: 'monkey' }, quality: 'high' });
      // 把舊角色（合併在 kart-detail 裡）的三角形拿掉：座艙範圍內、腰線以上
      const detail = kart.getObjectByName('kart-detail');
      const g = detail.geometry.index ? detail.geometry.toNonIndexed() : detail.geometry.clone();
      const pos = g.attributes.position;
      const keep = [];
      for (let i = 0; i < pos.count; i += 3) {
        let cx = 0; let cy = 0; let cz = 0;
        for (let k = 0; k < 3; k++) { cx += pos.getX(i + k) / 3; cy += pos.getY(i + k) / 3; cz += pos.getZ(i + k) / 3; }
        const inChar = cx > -12 && cx < 4.2 && cy > 6.5 && Math.abs(cz) < 8.5 && !(cx > 2.9 && cy < 14);
        if (!inChar) keep.push(i);
      }
      const out = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) {
        const arr = new attr.array.constructor(keep.length * 3 * attr.itemSize);
        keep.forEach((i, j) => { for (let k = 0; k < 3 * attr.itemSize; k++) arr[j * 3 * attr.itemSize + k] = attr.array[i * attr.itemSize + k]; });
        out.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize, attr.normalized));
      }
      detail.geometry = out;
      kart.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      kart.userData.shadow.visible = false;
      root.add(kart);
      // kart-models.js 的 seated()：平移 (3,-13,0)、縮 0.78、平移 (-2.6,11.1,0)
      p.applyMatrix4(new THREE.Matrix4().makeTranslation(-2.6, 11.1, 0).multiply(new THREE.Matrix4().makeScale(0.78, 0.78, 0.78)).multiply(new THREE.Matrix4().makeTranslation(3, -13, 0)));
    }
    root.add(p);
    floor.position.y = opt.kart ? 0 : 6.5;
    scene.add(root);
    const cam = new THREE.PerspectiveCamera(fov, W / H, 0.5, 2000);
    cam.position.fromArray(eye);
    cam.lookAt(new THREE.Vector3(...look));
    renderer.render(scene, cam);
  };
}, [W, H]);
for (const [name, eye, look, fov, opt] of jobs) {
  await page.evaluate(([e, l, f, o]) => window.shoot(e, l, f, o), [eye, look, fov, opt]);
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  console.log('→', file);
}
await browser.close();
await app.stop();
