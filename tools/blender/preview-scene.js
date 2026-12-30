// 場景模型預覽：node tools/blender/preview-scene.js <模型 JSON 或 .bin> <輸出.png> 名稱[:距離[:看的高度[:角度[:仰角比例[:主色]]]]] …
// 例：node tools/blender/preview-scene.js public/games/kart/models/lantern.bin out.png temple:440:50 oldhouse1:210:48:30:0.2:6a4630
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createApp } from '../../server/app.js';
import { chromium } from 'playwright';
import { parseForged } from '../../public/games/kart/forged.js';

const [file, out, ...specs] = process.argv.slice(2);
const wanted = new Set(specs.map((spec) => spec.split(':')[0]));
/** 兩種來源都換成 { 名稱: {pos, nor, col, index} }；只留要看的模型，整份招牌檔太大，瀏覽器會當掉 */
function read() {
  const raw = fs.readFileSync(file);
  const pick = (list) => Object.entries(list).filter(([name]) => wanted.has(name.split('|')[0]));
  if (file.endsWith('.json')) return JSON.stringify(Object.fromEntries(pick(JSON.parse(raw.toString('utf8')))));
  const b = raw[0] === 0x1f ? gunzipSync(raw) : raw;
  const list = parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const round = (a) => Array.from(a, (v) => Math.round(v * 1000) / 1000);
  return JSON.stringify(Object.fromEntries(pick(list).map(([name, m]) => [name, {
    pos: round(m.pos), nor: round(m.nor), index: [...m.index], col: [...m.surf].filter((_, i) => i % 4 !== 3),
  }])));
}

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined), args: process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const cols = Math.min(3, specs.length);
const rows = Math.ceil(specs.length / cols);
const cw = 640;
const ch = 560;
const page = await browser.newPage({ viewport: { width: cw * cols, height: ch * rows } });
page.on('pageerror', (e) => console.error(e.message));
const html = `<!doctype html><meta charset="utf-8"><body style="margin:0"><canvas id="c"></canvas><script type="module">
import * as THREE from '/vendor/three/three.module.js';
const data = await (await fetch('/__data')).json();
const specs = ${JSON.stringify(specs)}, W = ${cw * cols}, H = ${ch * rows}, cw = ${cw}, ch = ${ch};
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true });
r.setSize(W, H); r.setScissorTest(true); r.shadowMap.enabled = true;
const mat = new THREE.MeshLambertMaterial({ vertexColors: true }), glow = new THREE.MeshBasicMaterial({ vertexColors: true });
specs.forEach((spec, i) => {
  const [name, dist = 200, look = 30, ang = 35, up = 0.35, color = 'b0664a'] = spec.split(':');
  const tint = mat.clone(); tint.color.set('#' + color);
  const s = new THREE.Scene(); s.background = new THREE.Color(0xc9a79a); s.add(new THREE.HemisphereLight(0xffffff, 0x6a5a58, 1.9));
  const sun = new THREE.DirectionalLight(0xfff0dd, 2.2); sun.position.set(200, 300, 260); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -200, right: 200, top: 260, bottom: -200, far: 900 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.6; s.add(sun);
  for (const [full, m] of Object.entries(data)) {
    const [n, key] = full.split('|'); if (n !== name) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
    const c = new THREE.Color(), col = [];
    for (let j = 0; j < m.col.length; j += 3) { c.setRGB(m.col[j] / 255, m.col[j + 1] / 255, m.col[j + 2] / 255, THREE.SRGBColorSpace); col.push(c.r, c.g, c.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(m.index);
    let mm = key.startsWith('glow') ? glow : key.endsWith('*') ? tint : mat;
    if (key.includes('/double')) { mm = mm.clone(); mm.side = THREE.DoubleSide; } // 布、葉子是雙面的（遊戲裡也是）
    const o = new THREE.Mesh(g, mm);
    o.castShadow = o.receiveShadow = !key.startsWith('glow'); s.add(o);
  }
  const a = ang * Math.PI / 180, cam = new THREE.PerspectiveCamera(32, cw / ch, 1, 4000);
  cam.position.set(Math.sin(a) * dist, +look + dist * up, Math.cos(a) * dist); cam.lookAt(0, +look, 0);
  const x = (i % ${cols}) * cw, y = H - (Math.floor(i / ${cols}) + 1) * ch;
  r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, cam);
});
window.done = true;
</script>`;
await page.route('**/__data', (q) => q.fulfill({ contentType: 'application/json', body: read() }));
await page.route('**/__shot', (q) => q.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
await page.goto(`http://127.0.0.1:${port}/__shot`);
await page.waitForFunction(() => window.done, null, { timeout: 60_000 });
await page.screenshot({ path: out });
await browser.close();
await app.stop();
