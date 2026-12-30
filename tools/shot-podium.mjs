// 頒獎畫面看圖：把運鏡的各個時間點拍成一張拼圖（有後製、有字幕，跟主畫面看到的一樣）
//   node tools/shot-podium.mjs <輸出png> <地圖> [秒數,秒數…] [人數] [畫質]
//   例：node tools/shot-podium.mjs out.png bay 0.5,2.5,4,6,7.5,10.5 3 high
//   秒數預設 0.5,2.5,4,6,7.5,10.5；人數 1～3（預設 3，角色從 CHARACTERS 依序輪）；畫質 high／mid／low（預設 high）
//   第 6 個參數（選用）可以換頒獎台位置試看，例如 '{"x":2370,"z":2391,"yaw":1.57,"side":1}'（找新地圖的位置時用，平常用 podium.js 的 PODIUM_SITES）
//   每格 640×360；每格都重新從第 0 秒開始算，所以任何時間點拍出來都跟連續播放到那一秒一樣。
//   容器裡沒有顯示卡，走 swiftshader 軟體繪圖，一格要幾秒。
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const [out, id = 'bay', times = '0.5,2.5,4,6,7.5,10.5', count = '3', quality = 'high', siteArg = ''] = process.argv.slice(2);
const site = siteArg ? JSON.parse(siteArg) : null;
if (!out) throw new Error('要給輸出檔名：node tools/shot-podium.mjs <輸出png> <地圖> [秒數,…] [人數] [畫質]');
const ts = times.split(',').map(Number);
if (ts.some((t) => !Number.isFinite(t) || t < 0)) throw new Error('秒數要是不小於 0 的數字');
const n = Math.max(1, Math.min(3, Number(count) || 3));
if (!['high', 'mid', 'low'].includes(quality)) throw new Error('畫質是 high、mid 或 low');
const W = 640;
const H = 360;
const cols = Math.min(ts.length, ts.length > 6 ? 6 : 3);
const rows = Math.ceil(ts.length / cols);

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W * cols, height: H * rows } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('主控台：', m.text()));
await page.goto(`http://127.0.0.1:${port}/`);

await page.evaluate(async ([track, ts, n, level, W, H, cols, site]) => {
  const at = '/games/kart/';
  const [THREE, { TRACKS }, scene3d, { createPost }, photo, models, hdri, forged, podiumMod, { CHARACTERS }] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`), import(`${at}post.js`),
    import(`${at}photo-materials.js`), import(`${at}scenery-models.js`), import(`${at}hdri.js`), import(`${at}forged.js`),
    import(`${at}podium.js`), import(`${at}loadout.js`),
  ]);
  await Promise.all([photo.loadPhotoTextures(level), models.loadSceneryModels(), hdri.loadHdri(level), forged.loadForged('high'), forged.loadForged('low')]);
  const t = TRACKS.find((x) => x.id === track);
  if (!t) throw new Error(`沒有這張地圖：${track}，可用：${TRACKS.map((x) => x.id).join('、')}`);
  const sheet = document.createElement('canvas');
  sheet.width = W * cols;
  sheet.height = H * Math.ceil(ts.length / cols);
  sheet.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(sheet);
  const g = sheet.getContext('2d');
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const hud = document.createElement('canvas');
  hud.width = W;
  hud.height = H;
  const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.setScissorTest(true);
  scene3d.setupRenderer(THREE, renderer, t, level);
  const players = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: ['阿明', '電腦小美', '小華'][i], color: ['#ff6b5b', '#6bc8ff', '#9be15d'][i], loadout: { char: CHARACTERS[i % CHARACTERS.length].id } }));
  const world = scene3d.createKartScene(THREE, { track: t, players, quality: level });
  world.setupHdri(renderer);
  const post = createPost(THREE, renderer, { quality: level, track: t, scene: world.scene, sky: world.sky });
  const lineup = players.map((p, i) => ({ id: p.id, name: p.name, color: p.color, place: i + 1, bot: p.name.startsWith('電腦'), slot: i, char: p.loadout.char }));
  const podium = podiumMod.createPodium(THREE, { world, track: t, lineup, quality: level, site });
  const empty = { karts: [], boxes: [], coins: [], flyCoins: [], traps: [], orbs: [] };
  ts.forEach((sec, i) => {
    world.update(empty, 100 + sec);
    podium.update(sec, W / H);
    // 畫兩次：第一次先把後製用的畫面填起來
    for (let k = 0; k < 2; k++) post.render(world.scene, podium.camera, { x: 0, y: 0, w: W, h: H, speed: 0 });
    const x = (i % cols) * W;
    const y = Math.floor(i / cols) * H;
    g.drawImage(canvas, x, y);
    const hg = hud.getContext('2d');
    podiumMod.drawPodiumHud(hg, { w: W, h: H }, podium.caption(sec), sec);
    g.drawImage(hud, x, y);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(x + 6, y + 6, 74, 26);
    g.fillStyle = '#fff';
    g.font = 'bold 18px sans-serif';
    g.fillText(`${sec.toFixed(1)} 秒`, x + 12, y + 25);
  });
  window.done = true;
}, [id, ts, n, quality, W, H, cols, site]);

await page.waitForFunction(() => window.done, null, { timeout: 600_000 });
await page.screenshot({ path: out });
console.log(`${id} ${quality} ${n} 人 → ${out}`);
await browser.close();
await app.stop();
