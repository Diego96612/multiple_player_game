// 遊戲內截圖：node tools/blender/shot-track.js <輸出前綴> <賽道> '<鏡頭 JSON>' [high|mid|low]，順便印出三角形總數與最多的幾種物件
// 鏡頭三種寫法：["物件名稱", 第幾個, 前方距離, 側移, 相機高, 看的高度]，或沿賽道看 ["road", 第幾點, 相機高, 往前看幾點]，
// 或從離那棟最近的路面看過去（玩家在路上看到的樣子）["roadview", "物件名稱", 第幾個, 沿路往後退多遠, 相機高, 看的高度]
// 物件名稱可以寫成 "houses:villa1" 只挑那一款（看 userData.kit；海灣的房子近的依離路距離排序，第 0 棟是最近的）
// 例：node tools/blender/shot-track.js out lantern '[["temple",0,170,20,60,45],["road",30,34,10]]' → out-0.png、out-1.png
// 這裡沒有後製與水面反射，水會是白色，正式畫面請開遊戲看
// 設環境變數 NO_HDRI=1 就不載 HDRI，拿來拍沒有 HDRI 的對照圖
// 設 NO_FAR_SHADOW=1 就拿掉遠處的粗影子，拿來拍只有近處影子的對照圖
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
const [prefix, id, spec = '[]', quality = 'high'] = process.argv.slice(2);
const app = createApp({ port: 0, host: '127.0.0.1' }); const port = await app.start();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined), args: process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
page.on('pageerror', (e) => console.error(e.message)); page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.error(m.text()));
const html = `<!doctype html><meta charset="utf-8"><body style="margin:0"><canvas id="c"></canvas><script type="module">
import * as THREE from '/vendor/three/three.module.js';
import { getTrack } from '/games/kart/tracks.js';
import { createKartScene, setupRenderer } from '/games/kart/scene3d.js';
import { loadForged } from '/games/kart/forged.js';
import { loadSceneryModels } from '/games/kart/scenery-models.js';
import { loadPhotoTextures } from '/games/kart/photo-materials.js';
import { loadHdri } from '/games/kart/hdri.js';
await loadForged('high'); await loadSceneryModels(); await loadPhotoTextures('${quality}');
${process.env.NO_HDRI ? '' : `await loadHdri('${quality}');`}
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true }); renderer.setSize(960, 600);
const track = getTrack('${id}'); const world = createKartScene(THREE, { track, players: [], quality: '${quality}' }); setupRenderer(THREE, renderer, track);
${process.env.NO_HDRI ? '' : 'world.setupHdri(renderer);'}
${process.env.NO_FAR_SHADOW ? "{ const f = world.scene.getObjectByName('farShadow'); f?.parent.remove(f.target, f); }" : ''}
let tris = 0; const by = {}; world.scene.traverse((o) => { const g = o.geometry; if (g && !o.isPoints) { const t = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1); tris += t; const n = o.name || o.parent?.name || '?'; by[n] = (by[n] || 0) + t; } });
window.info = [Math.round(tris), Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + ' ' + Math.round(v)).join(', ')];
const camera = new THREE.PerspectiveCamera(50, 1.6, 1, 20000);
const pick = (name, i) => { const [base, kit] = name.split(':'); const list = []; world.scene.traverse((o) => o.name === base && (!kit || o.userData.kit === kit) && list.push(o)); const m = list[0]; if (!m) return null; let p, ry;
  if (m.isInstancedMesh) { const x = new THREE.Matrix4(); m.getMatrixAt(Math.min(i, m.count - 1), x); const q = new THREE.Quaternion(), s = new THREE.Vector3(); p = new THREE.Vector3(); x.decompose(p, q, s); ry = new THREE.Euler().setFromQuaternion(q, 'YXZ').y; } else { p = m.position.clone(); ry = m.rotation.y; }
  return { p, ry }; };
// 玩家在路上看到的樣子：相機放在離這棟最近的路面上（高 up，往路的前後退 back），看向房子 look 的高度
window.roadview = (name, i, back, up, look) => { const h = pick(name, i); if (!h) return false; let best = 0, bd = Infinity; track.pts.forEach((q, k) => { const d = Math.hypot(q.x - h.p.x, q.y - h.p.z); if (d < bd) { bd = d; best = k; } });
  const a = track.pts[(best - Math.sign(back) * 6 + track.n * 4) % track.n], b = track.pts[best]; const t = Math.min(1, Math.abs(back) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));
  camera.position.set(b.x + (a.x - b.x) * t, b.z + (a.z - b.z) * t + up, b.y + (a.y - b.y) * t); camera.lookAt(h.p.x, h.p.y + look, h.p.z); focusShadow(h.p.x, h.p.z); renderer.render(world.scene, camera); return true; };
window.shot = (name, i, fwd, side, up, look) => { const list = []; world.scene.traverse((o) => o.name === name.split(':')[0] && (!name.split(':')[1] || o.userData.kit === name.split(':')[1]) && list.push(o)); let p, ry; const m = list[0]; if (!m) return false;
  if (m.isInstancedMesh) { const x = new THREE.Matrix4(); m.getMatrixAt(Math.min(i, m.count - 1), x); const q = new THREE.Quaternion(), s = new THREE.Vector3(); p = new THREE.Vector3(); x.decompose(p, q, s); ry = new THREE.Euler().setFromQuaternion(q, 'YXZ').y; } else { p = m.position; ry = m.rotation.y; }
  camera.position.set(p.x + Math.sin(ry) * fwd + Math.cos(ry) * side, p.y + up, p.z + Math.cos(ry) * fwd - Math.sin(ry) * side); camera.lookAt(p.x, p.y + look, p.z); focusShadow(p.x, p.z); renderer.render(world.scene, camera); return true; };
// 比賽時影子的取景會跟著車子縮小，截圖也要照做，不然看到的影子會比實際粗
const focusShadow = (x, z) => { if (${process.env.NO_SHADOW_FIT ? 'true' : 'false'}) return; world.fitShadow?.([{ x, z }]); renderer.shadowMap.needsUpdate = true; };
window.road = (k, up, ahead) => { const a = track.pts[k % track.n], b = track.pts[(k + ahead) % track.n]; camera.position.set(a.x, a.z + up, a.y); camera.lookAt(b.x, b.z + up * 0.9, b.y); focusShadow(a.x, a.y); renderer.render(world.scene, camera); return true; };
window.done = true;
</script>`;
await page.route('**/__shot', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
await page.goto(`http://127.0.0.1:${port}/__shot`); await page.waitForFunction(() => window.done, null, { timeout: 100_000 });
console.log(id, quality, await page.evaluate(() => window.info));
let k = 0;
for (const v of JSON.parse(spec)) { if (!(await page.evaluate((v) => (v[0] === 'road' ? window.road(...v.slice(1)) : v[0] === 'roadview' ? window.roadview(...v.slice(1)) : window.shot(...v)), v))) console.log('沒有', v[0]); await page.screenshot({ path: `${prefix}-${k++}.png` }); }
await browser.close(); await app.stop();
