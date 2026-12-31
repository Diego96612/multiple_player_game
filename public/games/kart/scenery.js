// 把地形、路面、天空、水和各種裝飾組成一張完整的地圖
import { WORLD } from './tracks.js';
import { WATER_LEVEL, groundHeight, rand, trackDistance, trackInfo, waterLine } from './terrain.js';
import * as tex from './textures.js';
import * as model from './models.js';
import { object, place } from './kit.js';
import { fenceKit, gantryKit, grandstandKit, signFrameKit, spectator, tyreKit } from './structures.js';
import { CHEER, FONT, animate, fadeNear, instances, pick, ribbon, signTexture, wordTexture } from './parts.js';
import { MOOD, QUALITY, useFairyForest, useLanternFestival, useMineValley, useNeonTown, usePirateBay } from './looks.js';
import { environmentMap, material } from './materials.js';
import { buildSky } from './sky.js';
import { buildTerrain, buildWater } from './ground.js';
import { buildFoliage } from './foliage.js';
import { buildRoad } from './road.js';
import { buildCity } from './city.js';
import { MODEL_BUILT_WIDTH, sceneryKit } from './scenery-models.js';
import { AD_TEXT, bannerText } from './sign-text.js';
import { inOldStreet } from './lantern-scape.js';
import { inNightMarket, neonTownReady, nightMarketReady } from './night-market.js';
import { townGround, townSurfaceHook } from './neon-town.js';
import { pirateGround, pirateReady, pirateSurfaceHook } from './pirate-bay.js';
import { FAIRY_WATER, fairyGround, fairyReady, fairySurfaceHook } from './fairy-forest.js';
import { MINE_WATER, mineGround, mineReady, mineSurfaceHook, placeMineFlats } from './mine-valley.js';
import { FESTIVAL_WATER, festivalGround, festivalReady, festivalSurfaceHook, festivalWaterDepth, placeFestivalFlats } from './lantern-festival.js';
import { buildBay, buildForest, buildGates, buildLantern, buildFestoons } from './themes.js';
import { buildValley } from './valley.js';

export { MOOD, QUALITY, ribbon };

function buildTrackside(ctx) {
  const { THREE, track, q, clock, group, neon } = ctx;
  const { deco } = track.theme;
  const { half, corner, landmarks } = trackInfo(track);
  const { pts } = track;
  const n = pts.length;
  const { solid } = ctx;
  // 夜市那一段（night-market.js）旁邊不放看板與箭頭牌
  const market = nightMarketReady(THREE, track, q.crowd === 1);
  const inMarket = (i) => market && inNightMarket(track, i);
  const fine = q.crowd === 1;
  const put = (geo, x, z, rot = 0, h = groundHeight(track, x, z), mat = solid) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, h, z);
    m.rotation.y = rot;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const isFree = (x, y, clear) => {
    const near = trackDistance(track, x, y);
    return near.d >= half + clear && x > 8 && y > 8 && x < WORLD.w - 8 && y < WORLD.h - 8
      && !pts[near.index].wall && waterLine(track, x, y) < -8 && !landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r);
  };

  // 起終點龍門架：鋼桁架，橫幅貼在梁的兩面
  const s = pts[0];
  const span = track.width + 74;
  const solidGantry = fine && !ctx.mineOn && !ctx.lanternOn ? sceneryKit(THREE, `gantry-${deco}`) : null;
  const arch = object(ctx, solidGantry || gantryKit(THREE, span, ctx.lanternOn ? 'festival' : ctx.mineOn ? 'mine' : ctx.fairyOn ? 'fairy' : ctx.pirateOn ? 'pirate' : deco, fine), 'gantry', { fade: true });
  // Blender 版龍門架已含橫幅與字，退回程式版時才畫布橫幅
  if (!solidGantry) {
    const banner = signTexture(THREE, 1024, 112, (c2, w, h) => {
      c2.fillStyle = ctx.lanternOn ? '#a82436' : ctx.mineOn ? '#20386e' : ctx.fairyOn ? '#3a2470' : ctx.pirateOn ? '#123a7a' : ctx.townOn ? '#2a1458' : neon ? '#130a2a' : '#c9302a';
      c2.fillRect(0, 0, w, h);
      for (let x = 0; x < 9; x++) {
        for (let y = 0; y < 4; y++) {
          for (const base of [0, w - 9 * 28]) {
            c2.fillStyle = (x + y) % 2 ? (ctx.lanternOn ? '#ffc533' : ctx.mineOn ? '#27b4e8' : ctx.fairyOn ? '#8a5cf0' : ctx.pirateOn ? '#1e8fe0' : ctx.townOn ? '#4a22a0' : '#111') : '#fff';
            c2.fillRect(base + x * 28, y * 28, 28, 28);
          }
        }
      }
      c2.fillStyle = ctx.lanternOn ? '#fff2d0' : ctx.mineOn ? '#ffcf2e' : ctx.fairyOn ? '#ffe66b' : ctx.pirateOn ? '#ffd23a' : ctx.townOn ? '#25dcff' : neon ? '#4df4ff' : '#fff';
      c2.font = `900 78px ${FONT}`;
      c2.textAlign = 'center';
      c2.textBaseline = 'middle';
      c2.fillText(bannerText(track.name), w / 2, h / 2 + 4, w - 9 * 56 - 30);
    });
    const signMat = fadeNear(neon || ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn ? new THREE.MeshBasicMaterial({ map: banner, color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ map: banner, emissive: 0xffffff, emissiveMap: banner, emissiveIntensity: 0.35 }));
    for (const dir of [-1, 1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(span - 12, 11), signMat);
      face.position.set(dir * 4.3, 110, 0);
      face.rotation.y = (dir * Math.PI) / 2;
      arch.add(face);
    }
  }
  // Blender 龍門架照舊路寬做：整座等比放大到柱子落在新路緣外
  if (solidGantry) arch.scale.setScalar(span / 2 / ((MODEL_BUILT_WIDTH[deco] ?? 240) / 2 + 37));
  arch.position.set(s.x, s.z, s.y);
  arch.rotation.y = -s.angle;
  // 整圈卡通風（neon-town.js）：看台與觀眾、箭頭牌、輪胎牆、廣告看板都不放（路邊的大箭頭與招牌由模型零件負責）
  if (ctx.townOn || ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn) {
    ctx.put = put;
    return;
  }

  // 看台與觀眾
  const stand = landmarks.find((m) => m.type === 'stand');
  const { kit: standKit, seats } = grandstandKit(THREE, deco, fine);
  const seat = object(ctx, standKit, 'grandstand');
  const crowd = seats.filter((p) => rand(p.id, 63) < q.crowd).map((p) => ({ x: p.x, y: p.z, h: p.y, rot: Math.PI, size: 0.9 + rand(p.id, 64) * 0.25 }));
  const people = spectator(THREE);
  const shirts = [0xe8473c, 0xf2b632, 0x3f7fd6, 0xffffff, 0x4aa65a, 0xe07bb0, 0x30343f, 0x7a5fc4];
  const skins = [0xf1c9a5, 0xd9a27e, 0xb98160, 0x8a5a3c, 0xf4d6bd];
  seat.add(instances(THREE, people.body, animate(new THREE.MeshLambertMaterial({ vertexColors: true }), clock, CHEER), crowd, {
    color: (p, i) => pick(shirts, rand(i, 65)), shadow: false, name: 'crowd',
  }));
  seat.add(instances(THREE, people.head, animate(new THREE.MeshLambertMaterial({ vertexColors: true }), clock, CHEER), crowd, {
    color: (p, i) => pick(skins, rand(i, 66)), shadow: false, name: 'crowd',
  }));
  seat.position.set(stand.x, stand.z, stand.y);
  // 模型面向 -z，轉到面向賽道
  seat.rotation.y = -stand.angle + (stand.side > 0 ? 0 : Math.PI);

  // 急彎外側：箭頭牌與輪胎牆
  const boards = [];
  const tyres = [];
  for (let i = 0; i < n; i++) {
    const bend = corner[i];
    if (Math.abs(bend) < 0.55 || pts[i].wall || inMarket(i)) continue;
    const side = -Math.sign(bend);
    const p = pts[i];
    const at = (off) => [p.x + p.nx * off * side, p.y + p.ny * off * side];
    const facing = -p.angle + (side > 0 ? Math.PI : 0);
    if (i % 4 === 0) {
      const [x, y] = at(half + 74);
      if (isFree(x, y, 40)) boards.push({ x, y, h: groundHeight(track, x, y), rot: facing, flip: side > 0 });
    }
    for (const step of fine ? [0] : i % 2 ? [] : [0]) {
      const [x, y] = at(half + 62);
      const tx = x + Math.cos(p.angle) * step * track.spacing;
      const ty = y + Math.sin(p.angle) * step * track.spacing;
      if (isFree(tx, ty, 34)) tyres.push({ x: tx, y: ty, h: groundHeight(track, tx, ty), id: i, rot: facing });
    }
  }
  const chevron = new THREE.DataTexture(chevronData(neon), 64, 32, THREE.RGBAFormat);
  chevron.colorSpace = THREE.SRGBColorSpace;
  chevron.generateMipmaps = true;
  chevron.minFilter = THREE.LinearMipmapLinearFilter;
  chevron.magFilter = THREE.LinearFilter;
  chevron.needsUpdate = true;
  const boardGeo = new THREE.PlaneGeometry(32, 15);
  boardGeo.translate(0, 17, 0);
  const boardMat = neon ? new THREE.MeshBasicMaterial({ map: chevron, side: THREE.DoubleSide, toneMapped: false }) : new THREE.MeshLambertMaterial({ map: chevron, side: THREE.DoubleSide });
  for (const flip of [false, true]) {
    const list = boards.filter((b) => b.flip === flip);
    if (!list.length) continue;
    const g = boardGeo.clone();
    if (flip) g.attributes.uv.array.forEach((v, k, a) => { if (k % 2 === 0) a[k] = 1 - v; });
    group.add(instances(THREE, g, boardMat, list, { name: 'chevrons' }));
  }
  if (boards.length) {
    const post = model.mergeParts(THREE, [{ geo: new THREE.CylinderGeometry(0.8, 0.8, 12, 6).translate(0, 5, 0), color: 0xc9ced4 }]);
    group.add(instances(THREE, post, material(ctx, 'metal'), boards, { shadow: false }));
  }
  place(ctx, tyreKit(THREE, q.detail > 1), tyres, {
    tint: (t) => (neon ? pick([0x26283a, 0xd63fc4], (t.id % 6) / 6) : pick([0x4a4a4c, 0xe9e6df, 0xc23a30], (Math.floor(t.id / 2) % 3) / 3)), name: 'tyres',
  });

  // 直線路段的廣告看板
  const lantern = deco === 'lantern';
  const lit = neon || lantern;
  const list = AD_TEXT[deco] ?? AD_TEXT.water;
  const solidAds = fine ? list.map((_, j) => sceneryKit(THREE, `ad-${deco}-${j}`)) : [];
  const ads = [];
  const adTexture = (j) => (ads[j] ??= wordTexture(THREE, 512, lit ? 256 : 112, list[j][0], { back: list[j][1], front: list[j][2], glow: neon, size: lit ? 150 : 74 }));
  const groups = list.map(() => []);
  const gap = Math.max(1, Math.round(560 / track.spacing)); // 每約 560 一面，數量跟著賽道長度
  const frames = [];
  const bh = lit ? 37 : 16;
  const mid = lit ? 44 : 26;
  for (let i = Math.floor(gap / 2), k = 0; i < n; i += gap) {
    if (pts[i].wall || inMarket(i) || Math.abs(corner[i]) > 0.3) continue;
    const p = pts[i];
    for (const side of [1, -1]) {
      const x = p.x + p.nx * (half + 42) * side;
      const y = p.y + p.ny * (half + 42) * side;
      if (!isFree(x, y, 36)) continue;
      const j = k % list.length;
      // 天燈山城的紅燈籠老街不放看板（會擋住牌樓）；編號照算，其他地方的看板不變
      if (inOldStreet(track, i)) { k++; break; }
      const turn = -p.angle + (side > 0 ? Math.PI : 0);
      const ground = groundHeight(track, x, y);
      frames.push({ x, y, h: ground, rot: turn });
      if (solidAds[j]) groups[j].push({ x, y, h: ground, rot: turn });
      else {
        const mat = lit ? new THREE.MeshBasicMaterial({ map: adTexture(j), toneMapped: false }) : new THREE.MeshLambertMaterial({ map: adTexture(j) });
        // 兩面都貼，從背面看字才不會左右顛倒
        for (const back of [0, Math.PI]) {
          const board = put(new THREE.PlaneGeometry(74, bh), x, y, turn + back, ground + mid, mat);
          board.name = 'ad';
          board.translateZ(1.5);
          board.castShadow = false;
        }
      }
      k++;
      break;
    }
  }
  groups.forEach((spots, j) => { if (solidAds[j]) place(ctx, solidAds[j], spots, { name: 'ad' }); });
  place(ctx, (fine && sceneryKit(THREE, `board-${deco}`)) || signFrameKit(THREE, 74, bh, mid, deco), frames, { name: 'ad-frames' });

  // 世界邊界的圍欄（場地到這裡為止）；水面上改用浮球
  const posts = [];
  const buoys = [];
  const edge = (x, y, rot) => {
    const h = groundHeight(track, x, y);
    if (trackDistance(track, x, y).d < half + 32) return;
    if (landmarks.some((m) => m.type === 'stand' && Math.hypot(m.x - x, m.y - y) < m.r - 8)) return;
    if (h < WATER_LEVEL + 1) buoys.push({ x, y, h: WATER_LEVEL, rot, size: 5 });
    else posts.push({ x, y, h, rot });
  };
  for (let x = 0; x <= WORLD.w; x += 40) {
    edge(x, -5, 0);
    edge(x, WORLD.h + 5, 0);
  }
  for (let y = 20; y <= WORLD.h; y += 40) {
    edge(-5, y, Math.PI / 2);
    edge(WORLD.w + 5, y, Math.PI / 2);
  }
  // 城市的街道會穿過場地邊界、峽谷的邊界是峭壁，都不圍欄杆（賽道兩側本來就有護欄擋著）
  if (!neon && deco !== 'valley') place(ctx, fenceKit(THREE, deco, fine), posts, { name: 'fence' });
  if (buoys.length) {
    group.add(instances(THREE, new THREE.SphereGeometry(1, 6, 4), new THREE.MeshLambertMaterial({ color: 0xffffff }), buoys, { color: (_, i) => (i % 2 ? 0xffffff : 0xf0562f), shadow: false, name: 'buoys' }));
  }
  ctx.put = put;
}

function chevronData(neon) {
  const [on, off] = neon ? [[255, 77, 240], [20, 10, 40]] : [[206, 44, 36], [246, 246, 240]];
  const data = new Uint8Array(64 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 64; x++) {
      const c = (x + Math.abs(y - 15.5)) % 32 < 16 ? on : off;
      data.set([...c, 255], (y * 64 + x) * 4);
    }
  }
  return data;
}

/**
 * 建立整張地圖
 * @returns {{group:any, sky:any, sun:any, sunLight:any, farLight:any, hemi:any, mood:any, update:(time:number)=>void}}
 */
// 影子取景的全圖半徑：原本是 3680×2800，改成正方形取最大邊，太陽轉向時才不會缺角
const SHADOW_FULL = 3680;
// 玩家周圍要多照多遠。要比遠樹的繪製距離（looks.js 的 farTrees，最遠 1800）大，
// 不然會在畫面裡看到影子的邊界
const SHADOW_MARGIN = 1900;
// 照全圖時用的偏移值，取景縮小時會照比例縮
// 太陽光源離 target 多遠。daylight.js 每幀重算位置時用同一個值
export const SUN_DISTANCE = 2900;
const SHADOW_BIAS = -0.0006;
const SHADOW_NORMAL_BIAS = 1.2;

// 遠處粗影子：太陽轉超過這個角度（弧度，約 1.1 度）才重畫那張全圖的粗影子
export const FAR_SHADOW_TURN = 0.02;
// 近處影子圖邊緣這一段（取景半徑的比例）慢慢換成粗影子，交界才不會看到一條線
const FAR_FADE = [0.8, 0.96];

// three 原本的平行光影子那一行，找得到才換得掉
const DIR_SHADOW_LINE = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';

/**
 * 讓第 0 盞平行光（太陽）在近處影子圖的範圍外改讀第 1 盞（不發光、只拿影子圖的那盞）的粗影子。
 * 只有場景裡有兩盞投影的平行光時才生效，其他畫面（只有一盞）編出來的著色器和原本一模一樣。
 * 第 1 盞本身的顏色是 0，照明加了也是 0，所以它自己那一輪的影子直接跳過不算。
 * @returns {boolean} three 的著色器片段找得到、換得掉才回 true
 */
export function patchFarShadow(THREE) {
  const chunk = THREE.ShaderChunk;
  if (chunk.lights_fragment_begin.includes('KART_FAR_SHADOW')) return true;
  if (!chunk.lights_fragment_begin.includes(DIR_SHADOW_LINE)) return false;
  const glsl = `// KART_FAR_SHADOW
		#if NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 0
		{
			vec4 kartNear = vDirectionalShadowCoord[ 0 ];
			vec2 kartEdge = abs( kartNear.xy / kartNear.w - 0.5 ) * 2.0;
			float kartFade = smoothstep( ${FAR_FADE[0].toFixed(2)}, ${FAR_FADE[1].toFixed(2)}, max( kartEdge.x, kartEdge.y ) );
			if ( directLight.visible && receiveShadow ) {
				float kartA = kartFade < 1.0 ? getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, kartNear ) : 1.0;
				float kartB = kartFade > 0.0 ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
				directLight.color *= mix( kartA, kartB, kartFade );
			}
		}
		#elif NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 1
		#else
		${DIR_SHADOW_LINE}
		#endif`;
  chunk.lights_fragment_begin = chunk.lights_fragment_begin.replace(DIR_SHADOW_LINE, glsl);
  return true;
}

export function buildScenery(THREE, track, quality = 'high') {
  const q = QUALITY[quality] ?? QUALITY.high;
  const deco = track.theme.deco;
  const neon = deco === 'neon';
  // 整圈卡通風（neon-town.js）：模型齊了才換天色（見 looks.js 的 useNeonTown），不然維持原本的城市
  const town = neon && neonTownReady(THREE, track, q.crowd === 1);
  if (neon) useNeonTown(town);
  // 海盜港（pirate-bay.js）：模型齊了才換天色與整張地圖，不然維持原本的海灣
  const pirate = deco === 'water' && pirateReady(THREE, track, q.crowd === 1);
  if (deco === 'water') usePirateBay(pirate);
  // 蘑菇精靈村（fairy-forest.js）：模型齊了才換天色與整張地圖，不然維持原本的森林
  const fairy = deco === 'trees' && fairyReady(THREE, track, q.crowd === 1);
  if (deco === 'trees') useFairyForest(fairy);
  // 礦車遊樂園（mine-valley.js）：模型齊了才換天色、地形與整張地圖，不然維持原本的裂谷
  const mine = deco === 'valley' && mineReady(THREE, track, q.crowd === 1);
  if (deco === 'valley') useMineValley(mine);
  // 元宵燈會（lantern-festival.js）：模型齊了才換天色、地形與整張地圖，不然維持原本的天燈山城
  const fest = deco === 'lantern' && festivalReady(THREE, track, q.crowd === 1);
  if (deco === 'lantern') useLanternFestival(fest);
  const mood = MOOD[deco] ?? MOOD.water;
  const clock = { value: 0 };
  const sun = new THREE.Vector3(...mood.sun).normalize();
  const group = new THREE.Group();
  group.name = 'scenery';
  const tick = [];
  const ctx = { THREE, track, q, neon, town, townOn: town, pirateOn: pirate, fairyOn: fairy, mineOn: mine, lanternOn: fest, mood, clock, group, tick, lanternGeo: model.lantern(THREE, q.crowd === 1) };
  ctx.solid = material(ctx, 'smooth');
  // 大門、起點橫幅、摩天輪的材質吸附到夜市的調色盤（kit.js 的 surface 會呼叫）
  if (town) ctx.surfaceHook = townSurfaceHook(ctx);
  if (pirate) ctx.surfaceHook = pirateSurfaceHook(ctx);
  if (fairy) ctx.surfaceHook = fairySurfaceHook(ctx);
  if (mine) ctx.surfaceHook = mineSurfaceHook(ctx);
  if (fest) ctx.surfaceHook = festivalSurfaceHook(ctx);
  // 路旁大物件腳下先整平（要在建地形之前登記），大招牌、摩天輪、車站才不會懸空或埋進坡裡
  if (mine) placeMineFlats(track);
  if (fest) placeFestivalFlats(track);

  const sky = buildSky(THREE, mood, tex.cloudNoise(THREE, q.small), clock, sun, { toon: fest ? 'festival' : fairy ? 'dusk' : pirate || mine ? 'day' : town });
  const { mesh: terrain, depth } = buildTerrain(THREE, track, q);
  if (town) townGround(THREE, terrain, q, track);
  if (pirate) pirateGround(THREE, terrain, depth, q);
  if (fairy) fairyGround(THREE, terrain, depth, q);
  if (mine) mineGround(THREE, terrain, depth, q, track);
  if (fest) festivalGround(THREE, terrain, depth, q, track);
  group.add(terrain);
  buildRoad(ctx);
  if (!neon) group.add(buildWater(THREE, track, terrain, fest ? festivalWaterDepth(track, terrain, depth) : depth, mood, q, clock, sun, fairy ? FAIRY_WATER : mine ? MINE_WATER : fest ? FESTIVAL_WATER : pirate));

  buildTrackside(ctx);
  buildGates(ctx);
  buildFestoons(ctx);
  buildFoliage(ctx);
  if (!fest) ({ water: buildBay, trees: buildForest, neon: buildCity, lantern: buildLantern, valley: buildValley })[deco](ctx);

  const hemi = new THREE.HemisphereLight(mood.skyLight, mood.groundLight, mood.ambient);
  const sunLight = new THREE.DirectionalLight(mood.sunColor, mood.sunPower);
  sunLight.position.copy(sun).multiplyScalar(SUN_DISTANCE).add(new THREE.Vector3(WORLD.w / 2, 0, WORLD.h / 2));
  sunLight.target.position.set(WORLD.w / 2, 0, WORLD.h / 2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(q.shadow, q.shadow);
  // 預設照全圖；高、中畫質會由 fitShadow 縮到玩家附近
  Object.assign(sunLight.shadow.camera, { left: -SHADOW_FULL, right: SHADOW_FULL, top: SHADOW_FULL, bottom: -SHADOW_FULL, near: 100, far: 10000 });
  sunLight.shadow.bias = SHADOW_BIAS;
  sunLight.shadow.normalBias = SHADOW_NORMAL_BIAS;

  // 遠處粗影子：另一盞不發光（顏色、強度都是 0）的平行光，只拿它照全圖的影子圖，
  // 放在 group 裡（排在太陽後面，著色器才會把它當第 1 盞），
  // 不跟著每次影子重畫，太陽明顯移動時才由 daylight.js 叫它重畫。低畫質不做
  let farLight = null;
  if (q.farShadow && patchFarShadow(THREE)) {
    farLight = new THREE.DirectionalLight(0x000000, 0);
    farLight.name = 'farShadow';
    farLight.castShadow = true;
    farLight.shadow.mapSize.set(q.farShadow, q.farShadow);
    Object.assign(farLight.shadow.camera, { left: -SHADOW_FULL, right: SHADOW_FULL, top: SHADOW_FULL, bottom: -SHADOW_FULL, near: 100, far: 10000 });
    // 偏移值是照 q.shadow 那麼細調的，粗影子的 texel 比較大，要照比例放大
    const k = q.shadow / q.farShadow;
    farLight.shadow.bias = SHADOW_BIAS * k;
    farLight.shadow.normalBias = SHADOW_NORMAL_BIAS * k;
    farLight.shadow.autoUpdate = false;
    farLight.shadow.needsUpdate = true;
    farLight.target.position.set(WORLD.w / 2, 0, WORLD.h / 2);
    farLight.position.copy(sun).multiplyScalar(SUN_DISTANCE).add(farLight.target.position);
    group.add(farLight, farLight.target);
  }

  return {
    group, sky, sun, sunLight, farLight, hemi, mood, deco, q,
    /**
     * 把影子的取景範圍縮到這些點附近，近處的影子邊緣就會細很多。
     * 一張 4096 的影子圖攤在 7360 單位寬的全圖上，一個 texel 要管 1.8 個單位，
     * 近處的邊緣自然是粗的。縮到玩家周圍之後 texel 密度可以差到四倍以上，
     * 而遠處超出範圍的地方沒有影子，靠霧和距離本來就看不太出來。
     * 只在既有的影子更新時機呼叫，不會增加重畫影子的次數。
     * 玩家散開時範圍會自己長回去，最大就是原本的全圖，所以不會比以前差。
     * @param {{x:number,z:number}[]} points 要照到的世界座標，通常是每一台車
     */
    fitShadow(points) {
      if (!points?.length) return;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      // 正方形取景，太陽轉到哪個方向都不會缺角
      const half = Math.min(SHADOW_FULL, Math.max(maxX - minX, maxZ - minZ) / 2 + SHADOW_MARGIN);
      const cam = sunLight.shadow.camera;
      if (Math.abs(cam.right - half) > 1) {
        cam.left = -half;
        cam.right = half;
        cam.top = half;
        cam.bottom = -half;
        cam.updateProjectionMatrix();
        // bias 是照全圖那個大小調出來的，取景縮小後 texel 跟著變細，
        // 原本的值會過頭，讓影子整個離開投影的物體，所以要照比例縮
        const k = half / SHADOW_FULL;
        sunLight.shadow.bias = SHADOW_BIAS * k;
        sunLight.shadow.normalBias = SHADOW_NORMAL_BIAS * k;
      }
      // target 一動，光源位置就要跟著重算，否則光的方向會跑掉，影子會打到別的地方去
      sunLight.target.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
      sunLight.position.copy(sun).multiplyScalar(SUN_DISTANCE).add(sunLight.target.position);
    },
    environment: q.pbr ? environmentMap(THREE, mood) : null,
    update(time) {
      clock.value = time;
      for (const f of tick) f(time);
    },
  };
}
