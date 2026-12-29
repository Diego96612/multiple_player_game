// 角色造型與道具動作截圖
//   舊用法：node tools/shot-chars.mjs <輸出檔> [角色 id,角色 id,...] [wide]
//     不給角色就畫全部，每個角色一格；加 wide 從斜後方拉遠拍，看得到背在身上的東西，不加是正面近拍看臉。
//   動作用法：node tools/shot-chars.mjs <輸出檔> --action=drum [--t=0.1,0.3,0.6] [--cam=front,side,game] [--body=f458,...] [--chars=pig,monk]
//     --action  道具動作名稱（PILOT_ACTIONS 的鍵：turtle、banana、drum、rocket、shield、got、cheer）；有給才會用完整的比賽場景，
//               畫得出鼓、鼓棒、護盾泡泡這些手上的東西，背景的場景會藏起來
//     --t       動作開始後的秒數，可給多個（逗號分隔），每個秒數一格；預設 0.3
//     --cam     鏡頭方位，可給多個：front 正面、side 側面（從車右邊看）、rear 正後方、game 遊戲裡車後上方的追尾鏡頭、
//               iso 斜後上方拉遠、top 正上方俯視、fq 右前斜上方；預設 front
//     --body    車身 id（loadout 的 body，例如 f458），可給多個；預設 DEFAULT_LOADOUT 的車身
//     --chars   角色 id，可給多個；預設全部角色
//     --cols    每列幾格（預設：連續圖是秒數的個數，其他自動）；--size=寬x高 畫面大小（預設 960x540）
//   每一格 = 車身 × 角色 × 鏡頭 × 秒數；欄數優先等於秒數的個數（連續圖一列一個鏡頭）。
//   手機畫面：node tools/shot-chars.mjs <輸出檔> --phone --action=turtle [--t=0,0.15,0.3,0.45] [--chars=pig]
//     用手機尺寸（390×844）開真正的手機畫面（phone-view.js），餵快照給它（動作旗標跟真實比賽一樣只送 0.25 秒），
//     在動作開始後的指定秒數各截一張（真實時間，軟體繪圖很慢，秒數只是大概），橫向拼成一張；--clip=x,y,寬,高 只截車子附近（預設 110,295,170,110，放大 --zoom=3 倍）
// 建車前一定要等 loadForged('high')（鑄造車身）與 loadPilotModels()（人偶），否則偶爾會畫到沒有車身或舊造型。
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => {
  const [k, ...v] = a.slice(2).split('=');
  return [k, v.join('=') || '1'];
}));
const [out, only, view] = argv.filter((a) => !a.startsWith('--'));
if (!out) throw new Error('要給輸出檔名');
const list = (s) => (s ? String(s).split(',').filter(Boolean) : null);
const [W, H] = (flags.size ?? '960x540').split('x').map(Number);
const opts = {
  chars: list(flags.chars ?? only),
  action: flags.action ?? null,
  ts: (list(flags.t) ?? ['0.3']).map(Number),
  cams: list(flags.cam) ?? [view === 'wide' ? 'wide' : 'face'],
  bodies: list(flags.body),
  cols: flags.cols ? Number(flags.cols) : null,
  W,
  H,
};
if (opts.ts.some((t) => !Number.isFinite(t) || t < 0)) throw new Error('--t 要是不小於 0 的數字');

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: process.platform === 'win32' ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
if (flags.phone) {
  await phoneShots(browser, port);
  await browser.close();
  await app.stop();
  process.exit(0);
}
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
await page.goto(`http://127.0.0.1:${port}/`);

const names = await page.evaluate(async (o) => {
  const at = '/games/kart/';
  const [THREE, { CHARACTERS, DEFAULT_LOADOUT }, models, scenery, forged, scene3d, tracks, engine, net] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}loadout.js`), import(`${at}kart-models.js`), import(`${at}scenery-models.js`),
    import(`${at}forged.js`), import(`${at}scene3d.js`), import(`${at}tracks.js`), import(`${at}engine.js`), import(`${at}net.js`),
  ]);
  // 一定要等鑄造車身與人偶載完才建車，否則偶爾會建出沒有車身或沒有人偶的車
  await Promise.all([forged.loadForged('high'), scenery.loadPilotModels()]);
  const chars = o.chars ?? CHARACTERS.map((c) => c.id);
  const bodies = o.bodies ?? [DEFAULT_LOADOUT.body];
  const cells = [];
  for (const body of bodies) for (const char of chars) for (const cam of o.cams) for (const t of o.ts) cells.push({ body, char, cam, t });
  const cols = o.cols ?? (o.action && o.ts.length > 1 ? o.ts.length : Math.ceil(Math.sqrt(cells.length)));
  const rows = Math.ceil(cells.length / cols);
  const w = o.W / cols;
  const h = o.H / rows;
  const canvas = document.createElement('canvas');
  canvas.width = o.W;
  canvas.height = o.H;
  canvas.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(o.W, o.H, false);
  renderer.setScissorTest(true);
  renderer.setClearColor(0x20242c);

  // 鏡頭（相對車子原點；車頭朝 +x、右側是 +z、y 向上）：[位置, 看向的點, 視角]
  const CAMS = {
    face: [[46, 30, 15], [-1, 20.5, 0], 22],
    wide: [[14, 46, 54], [-4, 16, 0], 34],
    front: [[62, 30, 10], [0, 17, 0], 30],
    side: [[8, 24, 84], [8, 16, 0], 30],
    rear: [[-74, 26, 0], [0, 17, 0], 30],
    game: [[-70, 74, 0], [12, 10, 0], 32],
    iso: [[-52, 58, 46], [2, 15, 0], 30],
    top: [[2, 110, 0.5], [2, 12, 0], 26],
    fq: [[55, 38, 40], [2, 14, 0], 30],
  };
  for (const c of o.cams) if (!CAMS[c]) throw new Error(`不認得的鏡頭 ${c}，可用：${Object.keys(CAMS).join('、')}`);
  const aim = (cam, mesh, cell) => {
    const [p, look, fov] = CAMS[cell.cam];
    cam.fov = fov;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const base = mesh ? mesh.position : new THREE.Vector3();
    cam.position.set(base.x + p[0], base.y + p[1], base.z + p[2]);
    cam.lookAt(base.x + look[0], base.y + look[1], base.z + look[2]);
  };
  const cam = new THREE.PerspectiveCamera(30, w / h, 1, 3000);
  renderer.clear();

  if (!o.action) {
    // 只看造型：最簡單的燈光，不載場景
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3630, 2.2));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
    sun.position.set(60, 90, 40);
    scene.add(sun);
    cells.forEach((cell, i) => {
      const kart = models.buildKart(THREE, { color: '#d94f3a', loadout: { ...DEFAULT_LOADOUT, char: cell.char, body: cell.body }, quality: 'high' });
      scene.add(kart);
      const x = (i % cols) * w;
      const y = o.H - (Math.floor(i / cols) + 1) * h;
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      aim(cam, null, cell);
      renderer.render(scene, cam);
      scene.remove(kart);
    });
    return cells.map((c) => c.char);
  }

  if (!models.PILOT_ACTIONS[o.action]) throw new Error(`不認得的動作 ${o.action}，可用：${Object.keys(models.PILOT_ACTIONS).join('、')}`);
  // 動作：用完整的比賽場景（手上的道具由 scene3d 管），每一格重建一台車，再把時間推到指定秒數
  const track = tracks.TRACKS[0];
  let T = 100;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const players = [{ id: 1, name: 'P1', color: '#d94f3a', loadout: { ...DEFAULT_LOADOUT, char: cell.char, body: cell.body } }];
    const race = engine.createRace({ track, players, seed: 1 });
    race.phase = 'race';
    const world = scene3d.createKartScene(THREE, { track, players, quality: 'high' });
    const mesh = world.karts.get(1);
    const scene = mesh.parent;
    scene.background = new THREE.Color(0x20242c);
    world.hideLabel(1);
    const view1 = net.viewFromRace(race);
    const k = view1.karts[0];
    k.angle = 0;
    k.hop = 0;
    k.speed = 0;
    k.wave = o.action === 'drum';
    k.shield = o.action === 'shield';
    k.boost = k.rocket = o.action === 'rocket';
    world.update(view1, T);
    world.used(1, o.action);
    world.act(1, o.action); // got、cheer 不是用道具，要用 act 才會開始（其他動作這行會被當成重複而略過）
    world.update(view1, T + 0.001); // 從這一刻開始算動作時間
    // 丟龜殼：把剛丟出的三顆龜殼放進快照（age 就是動作秒數），畫面上才看得到龜殼從手上飛出去
    if (o.action === 'turtle') view1.orbs = [-1, 0, 1].map((n) => ({ kind: 'turtle', x: k.x + 22, y: k.y + n * 14, z: k.z, owner: 1, age: cell.t }));
    world.update(view1, T + cell.t);
    // 只留這台車與燈光，其他場景（天空、道具箱、晶片）藏起來，才看得清楚動作；要在最後一次 update 之後藏，不然會被改回來
    for (const c of scene.children) if (c !== mesh && !c.isLight && c.name !== 'fly-turtle') c.visible = false;
    mesh.updateMatrixWorld(true);
    const x = (i % cols) * w;
    const y = o.H - (Math.floor(i / cols) + 1) * h;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    aim(cam, mesh, cell);
    renderer.render(scene, cam);
    world.dispose();
    T += 10;
  }
  return cells.map((c) => `${c.body}/${c.char}/${c.cam}/${c.t}s`);
}, opts);

await page.screenshot({ path: out });
console.log(`${names.join('、')} → ${out}`);
await browser.close();
await app.stop();

/** 手機畫面模式：真的跑 phone-view.js，餵動作快照，每隔幾十毫秒截一張再拼起來 */
async function phoneShots(browserHandle, serverPort) {
  const action = opts.action ?? 'turtle';
  const clip = (flags.clip ?? '110,295,170,110').split(',').map(Number);
  const ctx = await browserHandle.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const phone = await ctx.newPage();
  phone.on('pageerror', (e) => console.error('錯誤：', e.message));
  phone.on('console', (m) => (m.type() === 'error' ? console.error('主控台：', m.text()) : null));
  await phone.goto(`http://127.0.0.1:${serverPort}/`);
  await phone.evaluate(async ([act, char]) => {
    const at = '/games/kart/';
    const [{ createPhoneView }, engine, net, loadout, tracks] = await Promise.all([
      import(`${at}phone-view.js`), import(`${at}engine.js`), import(`${at}net.js`), import(`${at}loadout.js`), import(`${at}tracks.js`),
    ]);
    const track = tracks.TRACKS[0];
    const players = [{ id: 1, name: 'P1', color: '#d94f3a', loadout: { ...loadout.DEFAULT_LOADOUT, char: char ?? loadout.DEFAULT_LOADOUT.char } }];
    const race = engine.createRace({ track, players, seed: 1 });
    race.phase = 'race';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
    document.body.replaceChildren(canvas);
    const view = await createPhoneView({ canvas, trackId: track.id, players, myId: 1, cc: 150 });
    const k = race.karts[0];
    const state = { acts: new Map(), left: 0 };
    const rockets = new Set();
    const send = () => {
      k.shieldTime = act === 'shield' && state.left > 0 ? 3 : 0;
      k.waveTime = act === 'drum' && state.left > 0 ? 0.5 : 0;
      k.finished = act === 'cheer' && state.left > 0;
      k.boostTime = act === 'rocket' && state.left > 0 ? 1 : 0;
      if (act === 'rocket' && state.left > 0) rockets.add(1); else rockets.clear();
      const acts = new Map();
      if (['turtle', 'banana', 'got'].includes(act) && state.left > 0 && state.left > 0.0) acts.set(1, net.actCode(act));
      view.snap(net.encodeSnapshot(race, { rockets, acts }));
      if (state.left > 0) state.left -= 1 / 30;
    };
    window.__phone = { fire: () => { state.left = act === 'got' || act === 'turtle' || act === 'banana' ? 0.25 : 3; }, view };
    setInterval(send, 33);
    send();
  }, [action, opts.chars?.[0] ?? null]);
  await phone.waitForTimeout(2500); // 讓模型、材質載完，畫面穩定
  const shots = [await phone.screenshot({ clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3] } })];
  await phone.evaluate(() => window.__phone.fire());
  const t0 = Date.now();
  for (const t of opts.ts.filter((v) => v > 0)) {
    const wait = t * 1000 - (Date.now() - t0);
    if (wait > 0) await phone.waitForTimeout(wait);
    shots.push(await phone.screenshot({ clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3] } }));
  }
  const zoom = Number(flags.zoom ?? 3);
  const sheet = await ctx.newPage();
  await sheet.setViewportSize({ width: clip[2] * zoom * shots.length, height: clip[3] * zoom });
  await sheet.setContent(`<body style="margin:0;display:flex">${shots.map((b) => `<img style="width:${clip[2] * zoom}px;image-rendering:auto" src="data:image/png;base64,${b.toString('base64')}">`).join('')}</body>`);
  await sheet.screenshot({ path: out });
  console.log(`手機 ${action}：${shots.length} 格（第一格是動作前）→ ${out}`);
}
