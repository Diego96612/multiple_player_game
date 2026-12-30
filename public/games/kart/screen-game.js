// 主畫面上跑一場比賽：遊戲迴圈、手機輸入、回傳狀態給手機
import { getTrack } from './tracks.js';
import { createRace, step, setInput, useItem, setConnected, standings, results, ITEMS, getKart } from './engine.js';
import { drawTrackLayer, drawFrame } from './render.js';
import { drawSplitHud } from './hud.js';
import { actCode, chooseViewMode, splitLayout, encodeSnapshot, viewFromRace } from './net.js';
import { cleanLoadout, randomLoadout } from './loadout.js';
import { cameraFor, createKartScene, createChaseCamera, createResolutionTuner, maxPixelRatio, setupRenderer, startLevel, updateChaseCamera } from './scene3d.js';
import { createInterpolator, gpuKind, gpuName, pace, targetFps, watchFrames } from './frame-pace.js';
import { createPost } from './post.js';
import { loadForged } from './forged.js';
import { loadSceneryModels } from './scenery-models.js';
import { loadPhotoTextures } from './photo-materials.js';
import { loadHdri } from './hdri.js';
import { createPodium, drawPodiumHud, podiumLineup, PODIUM_TIME } from './podium.js';
import { sfx } from '../../sound.js';

// 鑄造的車身模型在大廳時就先下載（精細＋手機版），開賽時 buildKart 才能同步建車；失敗就記下原因
let models = '車子模型還在下載';
Promise.all([loadForged('high'), loadForged('low'), loadSceneryModels(), loadPhotoTextures('high'), loadHdri('high')]).then(() => { models = null; }, (err) => {
  models = err.message;
  console.error(err);
});

const BOT_NAMES = ['電腦阿福', '電腦小美', '電腦阿強', '電腦豆豆', '電腦旺旺', '電腦米粒', '電腦飛飛', '電腦胖虎'];

export function makeBots(count, startId = 10000) {
  return Array.from({ length: count }, (_, i) => ({
    id: startId + i,
    name: BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? Math.floor(i / BOT_NAMES.length) + 1 : ''),
    color: `hsl(${(i * 47 + 200) % 360}, 25%, 70%)`,
    loadout: randomLoadout(),
    bot: true,
  }));
}

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.canvas 2D 畫布（全場畫面或分割畫面的資訊層）
 * @param {HTMLCanvasElement} [o.canvas3d] 3D 畫布（分割畫面用）
 * @param {any} [o.THREE] Three.js 模組（分割畫面用）
 * @param {Array<{id:number,name:string,color:string}>} o.players
 * @param {{trackId:string, laps:number, bots:number, cc?:50|150|300, view?:'auto'|'split'|'phone'}} o.settings
 * @param {(to:number|'all', data:object)=>void} o.send
 * @param {(res:Array<object>)=>void} o.onEnd 名次表（頒獎播完或略過之後；沒有頒獎就是比賽結束 2.5 秒後）
 * @param {(res:Array<object>, lineup:Array<object>)=>void} [o.onPodium] 開始播頒獎時呼叫；沒給就不播頒獎
 * @param {number} [o.simSpeed] 測試用：每一幀跑幾倍（頒獎也跟著加速）
 */
export function startKartRace({ canvas, canvas3d, THREE, players, settings, send, onEnd, onPodium, simSpeed = 1 }) {
  const track = getTrack(settings.trackId);
  const all = [...players.map((p) => ({ ...p, loadout: cleanLoadout(p.loadout) })), ...makeBots(settings.bots || 0)];
  const race = createRace({ track, players: all, laps: settings.laps, cc: settings.cc });
  let mode = chooseViewMode(players.length, settings.view);
  if (mode === 'split' && !(THREE && canvas3d)) mode = 'phone';
  // 車子模型沒載好就不能畫 3D：改用全場畫面，並在畫面上寫出原因
  let modelError = null;
  if (mode === 'split' && models) {
    console.error('分割畫面改成全場畫面：', models);
    modelError = models;
    mode = 'phone';
  }
  const ctx = canvas.getContext('2d');
  const humanOrder = players.map((p) => p.id);

  // 告訴手機這場用什麼畫面：phone = 手機自己顯示 3D，pad = 只當手把
  const startMessage = {
    kind: 'race-start',
    trackId: track.id,
    laps: race.cfg.laps,
    cc: race.cc,
    view: mode === 'phone' ? 'phone' : 'pad',
    players: all.map(({ id, name, color, loadout }) => ({ id, name, color, loadout })),
  };
  send('all', startMessage);

  // ---- 分割畫面的 3D ----
  let renderer = null;
  let world = null;
  let post = null;
  let tuner = null;
  const cameras = [];
  // 解析度上限要知道畫質，所以提到這裡宣告；不是分割畫面時用不到
  let quality = 'low';
  const lens = cameraFor(race.cc);
  /** 建 3D 畫面（分割畫面開賽時；全場畫面要播頒獎時才建）；WebGL 開不起來會丟出錯誤 */
  function setup3d(q) {
    canvas3d.hidden = false;
    // 反鋸齒在後製的 HDR 畫面裡用 MSAA 做，畫布本身不用再開
    renderer = new THREE.WebGLRenderer({ canvas: canvas3d, antialias: false, powerPreference: 'high-performance' });
    renderer.setScissorTest(true);
    // 沒有顯示卡的電腦用手機那套精簡畫質，才跑得動
    const gpu = gpuName(renderer.getContext());
    const kind = gpuKind(gpu);
    quality = kind === 'software' ? 'low' : q;
    // 陰影的種類依畫質決定，所以要先知道 quality
    setupRenderer(THREE, renderer, track, quality);
    world = createKartScene(THREE, { track, players: all, quality });
    // HDRI 天空與環境光：載不到就回傳 false，場景維持原本程式算的天空
    world.setupHdri(renderer);
    post = createPost(THREE, renderer, { quality, track, scene: world.scene, sky: world.sky });
    // 跑不順時照 effectLevel 的順序一級一級降（先關 SSR、再降光束和雲、反鋸齒，最後才降解析度），
    // 所以解析度上限拉高不會卡住慢的電腦。目標是獨顯 120、其他 60，但不超過螢幕更新率；內建顯示卡從低一點的等級開始
    const max = maxPixelRatio(quality, window.devicePixelRatio);
    const fps = targetFps(kind);
    tuner = createResolutionTuner(max, (r, fx) => {
      renderer?.setPixelRatio(r);
      post?.setLevel(fx);
      showLevel();
    }, { effects: true, min: 0.5, start: startLevel(kind, max, 0.5), target: () => Math.min(fps, pace.hz) });
    post.setLevel(tuner.fx);
    Object.assign(pace, { gpu, target: fps });
    showLevel();
  }
  const showLevel = () => {
    pace.level = tuner ? `${tuner.level}/${tuner.top}・${tuner.ratio.toFixed(2)}x` : '';
  };
  if (mode === 'split') {
    setup3d(humanOrder.length > 2 ? 'mid' : 'high');
    const slotOf = new Map(humanOrder.map((id, i) => [id, i]));
    world.setLabelLayers(slotOf);
    humanOrder.forEach((id, i) => {
      const cam = createChaseCamera(THREE, (humanOrder.length > 2 ? 72 : 68) + lens.fov);
      cam.layers.enable(i + 1);
      cameras.push(cam);
    });
  } else if (canvas3d) {
    canvas3d.hidden = true;
  }
  let layer = null;
  let layerScale = 0;
  let running = true;
  let last = performance.now();
  let acc = 0;
  // 物理固定 1/60 秒一步；畫面畫在前後兩步之間（shown），螢幕 120Hz 時每一幀才會都在動
  const lerp = createInterpolator();
  let shown = race;
  watchFrames();
  let stateTimer = 0;
  let endTimer = null;
  const toasts = [];
  const humanIds = new Set(players.map((p) => p.id));
  // 手機人偶的短暫動作旗標：車 id 對應 {code, left}，快照帶著大約 0.25 秒，手機端看到旗標變化才開始動作
  const acts = new Map();
  const noteAct = (id, name) => acts.set(id, { code: actCode(name), left: 0.25 });
  const rockets = new Set(); // 正在用火箭衝刺的車（快照與畫面用，不影響規則）

  function toast(text, color) {
    toasts.unshift({ text, color, life: 2.5 });
    if (toasts.length > 3) toasts.pop();
  }
  if (modelError) {
    toast(`車子模型載入失敗，改看全場畫面：${modelError}`, '#ffb4a8');
    toasts[0].life = 8;
  }

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (renderer) {
      renderer.setPixelRatio(tuner.ratio);
      renderer.setSize(w, h, false);
    }
    const want = Math.min(1, Math.max(0.25, (h * dpr) / 1800)); // 場地放大 2 倍，縮圖解析度減半才維持一樣的像素數
    if (!layer || Math.abs(want - layerScale) > 0.05) {
      layerScale = want;
      layer = drawTrackLayer(track, want);
    }
  }
  resize();
  window.addEventListener('resize', resize);

  function nameOf(id) {
    return getKart(race, id)?.name ?? '';
  }

  function handleEvents(events) {
    for (const e of events) {
      switch (e.type) {
        case 'count':
          sfx.count();
          send('all', { kind: 'count', value: e.value });
          break;
        case 'go':
          sfx.go();
          send('all', { kind: 'go' });
          break;
        case 'hit':
          if (humanIds.has(e.id)) send(e.id, { kind: 'buzz', ms: 300 });
          sfx.hit();
          break;
        case 'item':
          world?.act(e.id, 'got'); // 輪盤停下：人偶舉一下右手
          noteAct(e.id, 'got');
          if (humanIds.has(e.id)) send(e.id, { kind: 'buzz', ms: 40 });
          sfx.item();
          break;
        case 'boost':
          if (humanIds.has(e.id)) send(e.id, { kind: 'buzz', ms: 60 });
          sfx.boost();
          break;
        case 'coin':
          if (humanIds.has(e.id)) sfx.coin();
          break;
        case 'jump':
          sfx.jump();
          break;
        case 'trick':
          sfx.trick();
          break;
        case 'lap': {
          const k = getKart(race, e.id);
          if (e.lap === race.cfg.laps) toast(`${k.name} 進入最後一圈！`, k.color);
          sfx.lap();
          break;
        }
        case 'finish': {
          const k = getKart(race, e.id);
          toast(`${k.name} 第 ${e.place} 名抵達終點！`, k.color);
          sfx.finish();
          break;
        }
        case 'use':
          world?.used(e.id, e.item); // 拿在手上的道具模型與人偶的動作
          if (e.item === 'turtle' || e.item === 'banana') noteAct(e.id, e.item); // 手機的人偶也要有丟的動作
          if (e.item === 'rocket') rockets.add(e.id); // 快照裡標出火箭，手機才看得到車尾的火箭
          if (e.item === 'turtle') toast(`${nameOf(e.id)} 丟出烏龜殼`, '#7be07b');
          else if (e.item === 'banana') toast(`${nameOf(e.id)} 丟了香蕉皮`, '#ffd93b');
          else if (e.item === 'drum') {
            toast(`${nameOf(e.id)} 敲響震波鼓`, '#fff09a');
            sfx.drum();
          } else if (e.item === 'magnet') sfx.magnet();
          else if (e.item === 'flytrap') {
            toast(`${nameOf(e.id)} 種下食人花`, '#9dde5a');
            sfx.sprout();
          }
          break;
        case 'bite':
          sfx.chomp(e.result);
          if (e.result === 'bite') toast(`${nameOf(e.id)} 的食人花咬到 ${nameOf(e.target)}`, '#9dde5a');
          break;
        default:
          break;
      }
    }
  }

  function pushState() {
    const order = standings(race);
    order.forEach((k, i) => {
      if (!humanIds.has(k.id)) return;
      send(k.id, {
        kind: 'race',
        phase: race.phase,
        rank: i + 1,
        total: order.length,
        lap: k.lap,
        laps: race.cfg.laps,
        // 道具兩格：item 是手上的、next 是備用的；正在抽的先補手上，手上有了才是備用格在抽
        item: k.item,
        itemName: k.item ? ITEMS[k.item].name : '',
        next: k.next,
        rolling: !k.item && k.rolls.length > 0,
        nextRolling: k.rolls.length > (k.item ? 0 : 1),
        coins: k.coins,
        drift: k.drifting ? (k.driftTime >= race.cfg.driftLevel2 ? 2 : k.driftTime >= race.cfg.driftLevel1 ? 1 : 0) : -1,
        shield: k.shieldTime > 0,
        finished: k.finished,
        place: k.place,
      });
    });
  }

  let snapTimer = 0;
  function drawSplit(view, time, dt) {
    const layout = splitLayout(humanOrder.length, view.w, view.h);
    world.update(viewFromRace(shown, { rockets }), time);
    humanOrder.forEach((id, i) => {
      const cell = layout.cells[i];
      const k = getKart(shown, id);
      const cam = cameras[i];
      cam.aspect = cell.w / cell.h;
      cam.updateProjectionMatrix();
      updateChaseCamera(cam, k, dt, { groundAt: world.groundAt, ...lens.view });
      // 速度感：接近極速慢慢出現，加速時最強
      const pace = Math.min(1, Math.max(0, (k.speed / (k.cfg?.maxSpeed ?? race.cfg.maxSpeed) - 0.7) / 0.3));
      post.render(world.scene, cam, { ...cell, speed: Math.min(1, pace * 0.35 + cam.userData.rush * 0.75) });
    });
    if (layout.spare) {
      const sp = layout.spare;
      const y = view.h - sp.y - sp.h;
      renderer.setScissor(sp.x, y, sp.w, sp.h);
      renderer.setClearColor(0x0d0f1a);
      renderer.clear();
    }
    drawSplitHud(ctx, shown, layout, humanOrder, view, time, toasts, layer);
  }

  function frame(now) {
    if (!running) return;
    const elapsed = Math.max(0, (now - last) / 1000); // rAF 的時間戳可能比開賽時記下的時間還早一點
    const dt = Math.min(0.1, elapsed);
    last = now;
    if (podium) {
      try {
        podiumFrame(now, dt, elapsed);
      } catch (err) {
        // 頒獎畫到一半出錯也不可以卡住：直接出名次表
        console.error('頒獎畫面出錯，直接出名次表：', err);
        endPodium();
      }
      requestAnimationFrame(frame);
      return;
    }
    acc += dt * simSpeed;
    const fixed = 1 / 60;
    let guard = 0;
    while (acc >= fixed && guard < 600) {
      acc -= fixed;
      guard++;
      lerp.remember(race);
      handleEvents(step(race, fixed));
      if (race.ended) break;
    }
    shown = lerp.blend(race, acc / fixed);
    for (const t of toasts) t.life -= dt;
    while (toasts.length && toasts[toasts.length - 1].life <= 0) toasts.pop();
    stateTimer -= dt;
    if (stateTimer <= 0) {
      stateTimer = 0.15;
      pushState();
    }
    const dpr = canvas.width / (canvas.clientWidth || 1);
    const view = { w: canvas.width / dpr, h: canvas.height / dpr };
    if (mode === 'split') {
      drawSplit(view, now / 1000, dt);
      tuner.frame(elapsed);
    } else {
      drawFrame(ctx, shown, layer, view, now / 1000, toasts);
    }
    if (mode === 'phone') {
      snapTimer -= dt;
      if (snapTimer <= 0) {
        snapTimer = 1 / 30;
        for (const id of rockets) if (!(getKart(race, id)?.boostTime > 0)) rockets.delete(id);
        for (const [id, a] of acts) if ((a.left -= 1 / 30) <= 0) acts.delete(id);
        send('all', encodeSnapshot(race, { rockets, acts: new Map([...acts].map(([id, a]) => [id, a.code])) }));
      }
    }
    if (race.ended && !endTimer) {
      pushState();
      endTimer = setTimeout(() => finishRace(results(race)), 2500);
    }
    requestAnimationFrame(frame);
  }

  // 高解析度螢幕：讓繪圖座標用 CSS 像素（只包一次，避免第二場比賽重複放大）
  if (!ctx.__cssSetTransform) {
    const origSet = ctx.setTransform.bind(ctx);
    ctx.setTransform = (a, b, c, d, e, f) => {
      const dpr = canvas.width / (canvas.clientWidth || 1);
      origSet(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
    };
    ctx.__cssSetTransform = true;
  }

  // ---- 頒獎 ----
  let podium = null;
  let podiumT = 0;
  let podiumRes = null;
  let podiumGuard = null;
  const EMPTY_VIEW = { karts: [], boxes: [], coins: [], flyCoins: [], traps: [], orbs: [] };

  /** 比賽結束：有人完賽而且 3D 開得起來就先播頒獎，不然直接出名次表 */
  function finishRace(res) {
    endTimer = null;
    if (!running) return;
    if (!beginPodium(res)) {
      cleanup();
      onEnd(res);
    }
  }

  function beginPodium(res) {
    const lineup = podiumLineup(res);
    // 沒人完賽、車子模型沒載好（2D 備援）、沒有 3D 畫布：都直接出名次表
    if (!onPodium || !lineup.length || models || !THREE || !canvas3d) return false;
    try {
      if (!world) {
        setup3d(humanOrder.length > 2 ? 'mid' : 'high');
        resize();
      }
      const chars = new Map(all.map((p) => [p.id, cleanLoadout(p.loadout).char]));
      podium = createPodium(THREE, { world, track, quality, lineup: lineup.map((e) => ({ ...e, char: chars.get(e.id) })) });
    } catch (err) {
      console.error('頒獎畫面開不起來，直接出名次表：', err);
      podium?.dispose();
      podium = null;
      return false;
    }
    podiumT = 0;
    podiumRes = res;
    toasts.length = 0;
    // 保險：分頁被切到背景（畫面停止更新）或畫得太慢時，照真實時間最晚 19 秒也一定換成名次表
    podiumGuard = setTimeout(endPodium, (PODIUM_TIME + 8) * 1000);
    sfx.fanfare();
    onPodium(res, lineup);
    return true;
  }

  function podiumFrame(now, dt, elapsed) {
    // 測試加速時頒獎也一起加速（每一幀最多走 0.1 秒 × simSpeed）
    podiumT += dt * simSpeed;
    const dpr = canvas.width / (canvas.clientWidth || 1);
    const view = { w: canvas.width / dpr, h: canvas.height / dpr };
    world.update(EMPTY_VIEW, now / 1000);
    podium.update(Math.min(podiumT, PODIUM_TIME), view.w / Math.max(1, view.h));
    if (podium.takeFired()) sfx.pop();
    post.render(world.scene, podium.camera, { x: 0, y: 0, w: view.w, h: view.h, speed: 0 });
    tuner.frame(elapsed);
    drawPodiumHud(ctx, view, podium.caption(podiumT), podiumT);
    if (podiumT >= PODIUM_TIME) endPodium();
  }

  /** 頒獎播完或被略過：放掉頒獎與 3D，出名次表 */
  function endPodium() {
    clearTimeout(podiumGuard);
    if (!podium) return;
    podium.dispose();
    podium = null;
    cleanup();
    onEnd(podiumRes);
  }

  function cleanup() {
    running = false;
    tuner = null;
    showLevel();
    window.removeEventListener('resize', resize);
    if (renderer) {
      post?.dispose();
      world?.dispose();
      renderer.dispose();
      renderer = null;
      post = null;
      world = null;
      canvas3d.hidden = true;
    }
  }

  requestAnimationFrame(frame);
  pushState();

  return {
    race,
    mode,
    startMessage,
    input(id, data) {
      if (!humanIds.has(id) || !data) return;
      if (data.t === 'ctl') setInput(race, id, { steer: data.s, gas: data.g, brake: data.b, drift: data.d });
      else if (data.t === 'item') handleEvents(useItem(race, id));
    },
    playerLeft(id) {
      setConnected(race, id, false);
    },
    playerBack(id) {
      setConnected(race, id, true);
    },
    stop() {
      clearTimeout(endTimer);
      clearTimeout(podiumGuard);
      podium?.dispose();
      podium = null;
      if (running || renderer) cleanup();
    },
    /** 頒獎中：略過，直接出名次表；不在頒獎中回傳 false */
    skip() {
      if (!podium) return false;
      endPodium();
      return true;
    },
    /** 上一幀畫出來的比賽狀態（兩步物理之間內插過；測試用） */
    get shown() {
      return shown;
    },
    /** 現在是不是在播頒獎（測試用） */
    get podium() {
      return podium ? { t: podiumT, slots: podium.slots, site: podium.site } : null;
    },
  };
}
