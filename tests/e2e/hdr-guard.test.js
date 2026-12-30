// 端對端測試：場景裡算壞的像素（NaN、Inf）不會被後製放大成白塊；五張地圖後製前的 HDR 畫面也沒有壞像素
// 測試機沒有顯示卡（swiftshader），NaN 的行為和 D3D 不一樣，所以兩邊都測：故意放壞像素看防護，再直接讀回 HDR 畫面看源頭
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupParty } from './helpers.js';
import { TRACKS } from '../../public/games/kart/tracks.js';

const party = setupParty();

/** 開一頁、記錄錯誤 */
async function open(w, h) {
  const page = await (await party.browser.newContext({ viewport: { width: w, height: h } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${party.base}/`);
  return { page, errors };
}

test('故意放一塊輸出 NaN、一塊輸出 Inf 的小面片：最後畫面只有那兩小塊不同，沒有擴散成白塊', async () => {
  const { page, errors } = await open(320, 180);
  const seen = await page.evaluate(async () => {
    const at = '/games/kart/';
    const [THREE, { TRACKS }, scene3d, { createPost }] = await Promise.all([import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`), import(`${at}post.js`)]);
    const W = 320;
    const H = 180;
    const t = TRACKS.find((x) => x.theme.deco === 'neon');
    const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
    renderer.setSize(W, H, false);
    scene3d.setupRenderer(THREE, renderer, t);
    const world = scene3d.createKartScene(THREE, { track: t, players: [], quality: 'high' });
    // 高畫質：有 SSR、角落陰影、泛光，壞像素最容易被放大
    const post = createPost(THREE, renderer, { quality: 'high', track: t, scene: world.scene, sky: world.sky });
    const cam = new THREE.PerspectiveCamera(70, W / H, 1, 9000);
    const p = t.pts[60];
    cam.position.set(p.x - Math.cos(p.angle) * 90, p.z + 45, p.y - Math.sin(p.angle) * 90);
    cam.lookAt(p.x, p.z + 20, p.y);
    cam.updateMatrixWorld();
    const grab = () => {
      for (let i = 0; i < 2; i++) post.render(world.scene, cam, { speed: 0 });
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      g.drawImage(renderer.domElement, 0, 0);
      return g.getImageData(0, 0, W, H).data;
    };
    const before = grab();
    // 除數用 uniform 的 0，編譯器才不會先把它算掉；不寫深度，角落陰影和 SSR 才不會因為多了一塊東西而改變。
    // swiftshader 會把 Inf 存成半浮點的最大值 65504，所以這一塊在測試機上測的是「極大值」，顯示卡上才是真的 Inf
    const bad = (expr) => new THREE.ShaderMaterial({
      uniforms: { uZero: { value: 0 } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `uniform float uZero;\nvoid main() { gl_FragColor = vec4( vec3( ${expr} ), 1.0 ); }`,
      depthWrite: false,
    });
    const boxes = [];
    for (const [expr, side] of [['uZero / uZero', -12], ['1.0 / uZero', 12]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), bad(expr));
      m.position.copy(cam.position).add(new THREE.Vector3(side, 0, -40).applyQuaternion(cam.quaternion));
      m.quaternion.copy(cam.quaternion);
      m.frustumCulled = false;
      world.scene.add(m);
      m.updateMatrixWorld();
      // 面片在畫面上的範圍（左上角為原點的像素）
      const corners = [[-1.5, -1.5], [1.5, 1.5]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(m.matrixWorld).project(cam));
      const xs = corners.map((v) => (v.x * 0.5 + 0.5) * W);
      const ys = corners.map((v) => (0.5 - v.y * 0.5) * H);
      boxes.push([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]);
    }
    const after = grab();
    if (window.__keep) window.__keep = [before, after].map((d) => { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d), W, H), 0, 0); return c.toDataURL(); });
    let outside = 0;
    let brighter = 0;
    let inside = 0;
    const margin = 3;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const d = Math.max(Math.abs(after[i] - before[i]), Math.abs(after[i + 1] - before[i + 1]), Math.abs(after[i + 2] - before[i + 2]));
        const near = boxes.some(([x0, x1, y0, y1]) => x >= x0 - margin && x <= x1 + margin && y >= y0 - margin && y <= y1 + margin);
        if (near) inside += d > 24 ? 1 : 0;
        else if (d > 24) outside++;
        if (after[i] + after[i + 1] + after[i + 2] > 690 && before[i] + before[i + 1] + before[i + 2] < 600) brighter++;
      }
    }
    post.dispose();
    world.dispose();
    renderer.dispose();
    return { outside, brighter, inside, boxes: boxes.map((b) => b.map(Math.round)) };
  });
  // 面片內部全是壞像素，會被補成黑色；面片以外（含 3 像素的邊）不可以有明顯變化，也不可以冒出白塊
  assert.ok(seen.inside > 0, `面片沒有畫出來：${JSON.stringify(seen)}`);
  assert.equal(seen.outside, 0, `壞像素擴散到面片外面：${JSON.stringify(seen)}`);
  assert.equal(seen.brighter, 0, `出現白塊：${JSON.stringify(seen)}`);
  assert.deepEqual(errors, []);
  await page.context().close();
});

// 每張地圖兩個鏡頭：一個一般跟車高度、一個壓低到窗戶和大樓底邊剛好在地平線上（最容易出現除以 0 的角度）
for (const t of TRACKS) {
  test(`${t.name}（${t.id}）後製前的 HDR 畫面沒有 NaN、Inf 或極大值`, async () => {
    const { page, errors } = await open(200, 120);
    const seen = await page.evaluate(async (id) => {
      const at = '/games/kart/';
      const [THREE, { TRACKS }, scene3d, photo] = await Promise.all([import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`), import(`${at}photo-materials.js`)]);
      // 照片材質的凹凸也要測到
      if (!(await photo.loadPhotoTextures('high'))) throw new Error('照片材質載不起來');
      const W = 200;
      const H = 120;
      const t = TRACKS.find((x) => x.id === id);
      const renderer = new THREE.WebGLRenderer();
      renderer.setSize(W, H, false);
      scene3d.setupRenderer(THREE, renderer, t, 'high');
      const world = scene3d.createKartScene(THREE, { track: t, players: [], quality: 'high' });
      // 和後製一樣：半浮點、MSAA（窄條的邊緣外插就是 MSAA 才有）
      const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 8, depthTexture: new THREE.DepthTexture(W, H) });
      const cam = scene3d.createChaseCamera(THREE);
      cam.aspect = W / H;
      const px = new Uint16Array(W * H * 4);
      const found = [];
      for (const [k, height] of [[0.2, 56], [0.55, 30]]) {
        const p = t.pts[Math.floor(t.n * k)];
        cam.userData = { fov: cam.userData.fov };
        scene3d.updateChaseCamera(cam, { x: p.x, y: p.y, z: p.z, angle: p.angle, speed: 0 }, 0.016, { height });
        cam.updateProjectionMatrix();
        renderer.setRenderTarget(rt);
        renderer.render(world.scene, cam);
        renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
        let bad = 0;
        // 直接看半浮點的位元：指數全是 1 是 NaN／Inf；swiftshader 會把溢位寫成最大值 65504，所以 4096 以上也算
        for (let i = 0; i < px.length; i++) if ((px[i] & 0x7c00) === 0x7c00 || (i % 4 !== 3 && (px[i] & 0x7fff) >= 0x6c00)) bad++;
        found.push(bad);
      }
      rt.depthTexture.dispose();
      rt.dispose();
      world.dispose();
      renderer.dispose();
      return found;
    }, t.id);
    assert.deepEqual(seen, seen.map(() => 0), `有壞像素：${JSON.stringify(seen)}`);
    assert.deepEqual(errors, []);
    await page.context().close();
  });
}
