// 霓虹高架整圈的卡通風（和「巨人的夜市」同一套，docs/CARTOON-STYLE.md）：
// 取樣點 950～1300 的夜市由 night-market.js 畫，其餘三段各有一個底色（深藍、深洋紅、深青綠，見 NEON_ZONES），
// 路面、護牆、橋面是乾淨的色塊加粗黃邊線、青光帶與稀疏的大箭頭，區與區之間有一排青、桃紅方格當交界。
// 兩旁沒有寫實的房子，只有少數幾棟又大又圓的玩具建築（每區一種主角）、成組的小店、胖胖的路燈，
// 隧道換成一個接一個的發光拱門，遠處用一圈天際線剪影圍起來，地面是大片深色加幾條粗光線。
// 模型沒載到（neonTownReady 為 false）時，這裡什麼都不做，整圈維持原本的城市；這裡沒有任何程式拼的備用造型。
import { barriers, groundHeight, lerp, rand, trackInfo } from './terrain.js';
import { WORLD } from './tracks.js';
import { fadeNear, glowing } from './parts.js';
import { mergeParts } from './models.js';
import { NEON_ZONES, NM, NM_COLOR, Mesh, deck, joined, kitFor, nmMaterials, rails, road, spawn, zoneOf } from './night-market.js';

const { deep, violet, yellow, pink, cyan, white } = NM_COLOR;

/** 路燈與主角建築用的間距、大小等常數（世界單位） */
export const TOWN = Object.freeze({
  /** 路面箭頭的間距（取樣點），比夜市稀疏 */
  arrowEvery: 40,
  /** 隧道拱門的間距（取樣點）：拱門沿路厚 24，間隔約 56 */
  archEvery: 8,
  /** 路燈間距（取樣點） */
  lampEvery: 16,
  /** 天際線離場地邊界多遠、片數 */
  skyMargin: 1500,
  skyCount: 40,
  /** 地面光線格的間距與線寬 */
  gridGap: 640,
  gridWidth: 7,
});

/** 主角建築與小店的規劃：每區 heroes 是主角的取樣點與側邊（1 左 -1 右），shops 是成組小店（一組兩間） */
export const TOWN_PLAN = Object.freeze({
  blue: { heroes: [[120, 1], [300, -1]], shops: [[40, -1], [210, 1]] },
  magenta: { heroes: [[540, 1], [660, -1], [860, 1]], shops: [[490, -1]] },
  teal: { heroes: [[1390, -1], [1640, 1]], shops: [[1470, 1], [1570, -1]] },
});

/** 這段取樣點的右側不放路燈（大招牌前面的視線） */
const LAMP_CLEAR_RIGHT = [840];

/** 各個零件擺放用的半徑（世界單位），用來找不擋路的位置 */
const RADIUS = Object.freeze({ 'nm-steamer': 105, 'nm-gacha': 100, 'nm-tv': 125, shop: 80 });

/** 這個世界座標離賽道上所有取樣點（不分高低，橋上橋下都算）的最近距離 */
export function nearestTrackDistance(track, x, y) {
  let best = Infinity;
  for (let j = 0; j < track.n; j++) {
    const p = track.pts[j];
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * 在取樣點 i 附近、路的 side 側找一塊放得下半徑 r 的空地：離任何路段都至少 half + r + 50，不出場地邊界，
 * 也不壓到已經放好的東西與摩天輪。找不到回傳 null。
 * @returns {{x:number,y:number,i:number,side:number,r:number}|null}
 */
export function findSite(track, i, side, r, taken) {
  const { half, landmarks } = trackInfo(track);
  const { pts, n } = track;
  for (const di of [0, 5, -5, 10, -10, 16, -16, 24, -24, 34, -34, 46, -46, 60, -60]) {
    const k = (((i + di) % n) + n) % n;
    const p = pts[k];
    for (const extra of [60, 100, 160, 240, 340]) {
      const lat = half + r + extra;
      const x = p.x + p.nx * side * lat;
      const y = p.y + p.ny * side * lat;
      if (x < r + 80 || y < r + 80 || x > WORLD.w - r - 80 || y > WORLD.h - r - 80) continue;
      if (nearestTrackDistance(track, x, y) < half + r + 50) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r + 40)) continue;
      if (landmarks.some((m) => m.type === 'wheel' && Math.hypot(m.x - x, m.y - y) < m.r + r + 60)) continue;
      return { x, y, i: k, side, r };
    }
  }
  return null;
}

/** 所有要擺的建築：{ name, x, y, h, rot, zone } 的陣列（主角與成組小店），同一份規劃給繪製與測試用 */
export function townSites(track) {
  const taken = [];
  const out = [];
  const face = (p, side) => {
    const f = [-p.nx * side * 0.8 - Math.cos(p.angle) * 0.55, -p.ny * side * 0.8 - Math.sin(p.angle) * 0.55];
    return Math.atan2(f[0], f[1]);
  };
  const put = (name, site, r, extra = {}) => {
    const p = track.pts[site.i];
    out.push({ name, x: site.x, y: site.y, h: groundHeight(track, site.x, site.y) - 2, rot: face(p, site.side), r, zone: zoneOf(track, site.i).id, ...extra });
  };
  for (const zone of NEON_ZONES) {
    const plan = TOWN_PLAN[zone.id];
    if (!plan) continue;
    for (const [i, side] of plan.heroes) {
      const r = RADIUS[zone.hero];
      const site = findSite(track, i, side, r, taken);
      if (!site) continue;
      taken.push(site);
      put(zone.hero, site, r);
    }
    plan.shops.forEach(([i, side], g) => {
      // 一組兩間小店並排（沿路方向），整組當成一個半徑 150 的空地
      const site = findSite(track, i, side, 150, taken);
      if (!site) return;
      taken.push(site);
      const p = track.pts[site.i];
      const [tx, ty] = [Math.cos(p.angle), Math.sin(p.angle)];
      [-1, 1].forEach((k, j) => {
        const shop = { ...site, x: site.x + tx * k * 78, y: site.y + ty * k * 78 };
        put((g + j) % 2 ? 'nm-shop-b' : 'nm-shop-a', shop, RADIUS.shop);
      });
    });
  }
  return out;
}

/** 隧道（取樣點 354～425）換成一個接一個的發光拱門：回傳每個拱門的取樣點 */
export function archSamples(track) {
  const list = [];
  for (const t of track.tunnels) for (let i = t.from; i <= t.to; i += TOWN.archEvery) list.push(i);
  return list;
}

/** 路燈的取樣點與側邊：不放在隧道、和別段路交叉的地方，也不放在夜市那一段（夜市有自己的燈） */
export function lampSamples(track) {
  const { pts, n } = track;
  const list = [];
  for (let i = 8, k = 0; i < n; i += TOWN.lampEvery, k++) {
    const p = pts[i];
    if (p.tunnel || (i >= NM.from - 4 && i <= NM.to + 4)) continue;
    const side = k % 2 ? 1 : -1;
    // 從 840 到坡頂，右側（+1）的路燈拿掉，不擋「巨人夜市」大招牌的視線
    if (side > 0 && i >= LAMP_CLEAR_RIGHT[0] && i <= NM.crest) continue;
    // 離別段路太近（交叉的橋上橋下）就跳過
    let near = false;
    for (let j = 0; j < n && !near; j += 2) {
      const apart = Math.min(Math.abs(i - j), n - Math.abs(i - j));
      near = apart > 40 && (pts[j].x - p.x) ** 2 + (pts[j].y - p.y) ** 2 < 150 ** 2;
    }
    if (!near) list.push({ i, side });
  }
  return list;
}

/** 地面上的光線格：回傳要畫的短線段 [x0, y0, x1, y1, 顏色]；避開路（含路肩與路基）、橋底與出界的地方 */
export function gridSegments(track) {
  const { half } = trackInfo(track);
  const out = [];
  const step = 80;
  const clear = half + 150;
  const ok = (x, y) => Math.abs(groundHeight(track, x, y)) < 0.4 && nearestTrackDistance(track, x, y) > clear;
  for (let x = TOWN.gridGap / 2; x < WORLD.w; x += TOWN.gridGap) {
    for (let y = 0; y < WORLD.h; y += step) if (ok(x, y + step / 2)) out.push([x, y, x, y + step, cyan]);
  }
  for (let y = TOWN.gridGap / 2; y < WORLD.h; y += TOWN.gridGap) {
    for (let x = 0; x < WORLD.w; x += step) if (ok(x + step / 2, y)) out.push([x, y, x + step, y, pink]);
  }
  return out;
}

/** 路肩：護牆和路緣之間的地面（沒有橋與隧道的地方），鋪成同色相的暗色，邊界乾淨 */
function shoulders(ctx, acc, zone) {
  const { track } = ctx;
  const { half } = trackInfo(track);
  const wall = barriers(track);
  const n = track.n;
  [-1, 1].forEach((side, at) => {
    acc.body.strip(zone.from, zone.to, (i) => {
      const k = ((i % n) + n) % n;
      const out = track.pts[k].wall ? half : wall[at][k];
      return [[side * half, 0.25, zone.deep], [side * out, 0.25, zone.deep]];
    });
  });
}

/** 把一組世界座標的線段畫成貼地的粗線（每段一個四邊形） */
function gridMesh(acc, segs) {
  for (const [x0, y0, x1, y1, color] of segs) {
    const w = TOWN.gridWidth / 2;
    const [dx, dy] = [x1 - x0, y1 - y0];
    const len = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [(-dy / len) * w, (dx / len) * w];
    const h = 0.5;
    acc.glow.quad([x0 - nx, h, y0 - ny, color], [x0 + nx, h, y0 + ny, color], [x1 + nx, h, y1 + ny, color], [x1 - nx, h, y1 - ny, color]);
  }
}

/**
 * 蓋整圈（road.js 的 buildRoad 在 buildNightMarket 後呼叫）。模型沒齊就什麼都不做並回傳 null。
 * 夜市那一段不在這裡畫（night-market.js 畫），這裡畫其餘三區的路面、護牆、橋面、隧道拱門、建築、路燈、天際線與地面光線。
 */
export function buildNeonTown(ctx) {
  const { THREE, track, group, q } = ctx;
  const fine = q.crowd === 1;
  const kit = (name) => kitFor(THREE, fine, name);
  const mats = nmMaterials(ctx);
  const acc = { body: new Mesh(THREE, track), glow: new Mesh(THREE, track), parts: [...(ctx.townPiers ?? [])], paintGeos: [], glowGeos: [] };
  for (const zone of NEON_ZONES) {
    if (zone.id === 'violet') continue;
    road(ctx, acc, zone.from, zone.to, zone, TOWN.arrowEvery);
    rails(ctx, acc, zone.from, zone.to, zone);
    deck(ctx, acc, zone.from, zone.to, zone);
    shoulders(ctx, acc, zone);
  }
  gridMesh(acc, gridSegments(track));

  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, scale = 1) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  // 建築：同一種模型一個 InstancedMesh
  const byName = new Map();
  for (const s of townSites(track)) {
    if (!byName.has(s.name)) byName.set(s.name, []);
    byName.get(s.name).push(matrix(s.x, s.h, s.y, s.rot));
  }
  for (const [name, list] of byName) spawn(ctx, mats, kit(name), list, name);

  // 路燈：立在護牆頂上（離路最外側），燈頭朝上
  const wall = barriers(track);
  const lamps = lampSamples(track).map(({ i, side }) => {
    const p = track.pts[i];
    const lat = side * (wall[side > 0 ? 1 : 0][i] + 3.5);
    return matrix(p.x + p.nx * lat, p.z + 11, p.y + p.ny * lat, 0);
  });
  if (lamps.length) spawn(ctx, mats, kit('nm-lamp'), lamps, 'nm-lamps');

  // 隧道：一個接一個的發光拱門（原點在路面中央，沿 z 厚 24；模型的 +x 是路的橫向）
  const arches = archSamples(track).map((i) => {
    const p = track.pts[i];
    return matrix(p.x, p.z, p.y, Math.atan2(-Math.cos(p.angle), -Math.sin(p.angle)));
  });
  if (arches.length) {
    // 光條（glow，模型裡是純白）用 instanceColor 依序染成黃、桃紅、青；腳墩與拱身（paint）不染色
    const rainbow = [yellow, pink, cyan];
    for (const [key, geo] of Object.entries(kit('nm-arch').geometries())) {
      const isGlow = key.replace(/[*^]$/, '') === 'glow';
      const mesh = new THREE.InstancedMesh(geo, isGlow ? mats.glow : mats.body, arches.length);
      mesh.name = isGlow ? 'nm-arches-glow' : 'nm-arches';
      mesh.frustumCulled = false;
      arches.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        if (isGlow) mesh.setColorAt(i, new THREE.Color(rainbow[i % 3]));
      });
      group.add(mesh);
    }
  }

  // 天際線：場地外圍一圈大樓剪影，面向場地中心（同一種剪影一個 InstancedMesh）
  const sky = { 'nm-sky-a': [], 'nm-sky-b': [], 'nm-sky-c': [] };
  const names = Object.keys(sky);
  const [cx, cz] = [WORLD.w / 2, WORLD.h / 2];
  const [hw, hh] = [WORLD.w / 2 + TOWN.skyMargin, WORLD.h / 2 + TOWN.skyMargin];
  const perimeter = 4 * (hw + hh);
  for (let k = 0; k < TOWN.skyCount; k++) {
    // 沿著矩形一圈等距排開，每片再隨機錯開一點
    let t = ((k + (rand(k, 71) - 0.5) * 0.5) / TOWN.skyCount) * perimeter;
    let x;
    let y;
    if (t < 2 * hw) [x, y] = [-hw + t, -hh];
    else if ((t -= 2 * hw) < 2 * hh) [x, y] = [hw, -hh + t];
    else if ((t -= 2 * hh) < 2 * hw) [x, y] = [hw - t, hh];
    else [x, y] = [-hw, hh - (t - 2 * hw)];
    [x, y] = [cx + x + (rand(k, 72) - 0.5) * 160, cz + y + (rand(k, 73) - 0.5) * 160];
    const name = names[Math.floor(rand(k, 74) * 3)];
    sky[name].push(matrix(x, -10, y, Math.atan2(cx - x, cz - y), lerp(1.4, 2.0, rand(k, 75))));
  }
  // 遠景不吃直射光（不然近的一面會被照成灰褐色）：用不受光的頂點色材質，永遠是深紫藍加細光邊
  const skyMats = { ...mats, prop: new THREE.MeshBasicMaterial({ vertexColors: true }) };
  for (const [name, list] of Object.entries(sky)) if (list.length) spawn(ctx, skyMats, kit(name), list, name, { frustum: false });

  const body = new THREE.Mesh(joined(THREE, [acc.body.geometry(), acc.parts.length ? mergeParts(THREE, acc.parts) : null, ...acc.paintGeos]), mats.body);
  body.name = 'nm-town-body';
  body.receiveShadow = true;
  const glow = new THREE.Mesh(joined(THREE, [acc.glow.geometry(), ...acc.glowGeos]), mats.glow);
  glow.name = 'nm-town-glow';
  group.add(body, glow);
  return { body, glow };
}

// ---- 地面、大門與摩天輪用的材質 ----

/** 地面顏色的格子大小（世界單位）：每格找最近的路段決定屬於哪一區，再模糊一圈，交界就柔和 */
const GROUND_CELL = 80;

/** 每個格子的地面顏色（依最近的取樣點屬於哪一區，用該區的暗色），再做 3×3 平均讓交界柔和 */
export function groundCells(THREE, track) {
  const cols = Math.ceil(WORLD.w / GROUND_CELL) + 1;
  const rows = Math.ceil(WORLD.h / GROUND_CELL) + 1;
  const raw = new Array(cols * rows);
  const tints = NEON_ZONES.map((z) => new THREE.Color(z.ground));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let best = Infinity;
      let at = 0;
      const [x, y] = [i * GROUND_CELL, j * GROUND_CELL];
      for (let k = 0; k < track.n; k += 2) {
        const p = track.pts[k];
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < best) [best, at] = [d, k];
      }
      raw[j * cols + i] = NEON_ZONES.indexOf(zoneOf(track, at));
    }
  }
  const cells = new Float32Array(cols * rows * 3);
  const c = new THREE.Color();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let n = 0;
      c.setRGB(0, 0, 0);
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const [a, b] = [Math.min(cols - 1, Math.max(0, i + di)), Math.min(rows - 1, Math.max(0, j + dj))];
          const t = tints[raw[b * cols + a]];
          c.r += t.r;
          c.g += t.g;
          c.b += t.b;
          n++;
        }
      }
      cells.set([c.r / n, c.g / n, c.b / n], (j * cols + i) * 3);
    }
  }
  return { cells, cols, rows };
}

/** 把地形換成大片深色，依四個區域換成各區的暗色（頂點色，交界柔和）；回傳換好的網格 */
export function townGround(THREE, terrain, q, track) {
  const base = { vertexColors: true, color: 0xffffff };
  terrain.material = q.pbr
    ? new THREE.MeshStandardMaterial({ ...base, roughness: 0.9, metalness: 0, envMapIntensity: 0.1 })
    : new THREE.MeshLambertMaterial(base);
  const pos = terrain.geometry.attributes.position;
  const { cells, cols, rows } = groundCells(THREE, track);
  const col = new Float32Array(pos.count * 3);
  for (let v = 0; v < pos.count; v++) {
    const i = Math.min(cols - 1, Math.max(0, Math.round(pos.getX(v) / GROUND_CELL)));
    const j = Math.min(rows - 1, Math.max(0, Math.round(pos.getZ(v) / GROUND_CELL)));
    col.set(cells.subarray((j * cols + i) * 3, (j * cols + i) * 3 + 3), v * 3);
  }
  terrain.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  terrain.name = 'terrain';
  return terrain;
}

/** 調色盤（線性空間），只有這幾個顏色 */
const PALETTE = [deep, violet, yellow, pink, cyan, white];

/**
 * 大門、起點橫幅、摩天輪原本是用很多顏色做的模型：不重建，改用這組材質，頂點色一律吸附到最接近的調色盤顏色，
 * 就和夜市同一套色。kit.js 的 surface() 會呼叫它（ctx.surfaceHook）。
 * 共用版：palette 是十六進位色的陣列，glowTint 是非發光材質的自體發光色與強度（海盜港也用這個）。
 */
export function paletteSurfaceHook(ctx, palette, glowTint = [violet, 0.25], key = 'town-snap') {
  const { THREE } = ctx;
  const cache = new Map();
  const colors = palette.map((hex) => new THREE.Color(hex));
  const make = (kind, fade) => {
    const lit = kind === 'glow';
    const mat = lit
      ? glowing(THREE, { side: THREE.DoubleSide })
      : ctx.q.pbr
        ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0, envMapIntensity: 0.3, side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    if (!lit) mat.emissive = new THREE.Color(glowTint[0]).multiplyScalar(glowTint[1]);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPalette = { value: colors };
      shader.fragmentShader = `uniform vec3 uPalette[${colors.length}];\n${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 best = uPalette[ 0 ];
    float bestD = 1e9;
    for ( int k = 0; k < ${colors.length}; k++ ) {
      vec3 d = diffuseColor.rgb - uPalette[ k ];
      float dd = dot( d, d );
      if ( dd < bestD ) { bestD = dd; best = uPalette[ k ]; }
    }
    diffuseColor.rgb = best;
  }`);
    };
    mat.customProgramCacheKey = () => `${key}-${lit}`;
    return fade ? fadeNear(mat) : mat;
  };
  return (kind, fade) => {
    const id = `${kind === 'glow'}:${Boolean(fade)}`;
    if (!cache.has(id)) cache.set(id, make(kind, fade));
    return cache.get(id);
  };
}

export const townSurfaceHook = (ctx) => paletteSurfaceHook(ctx, PALETTE);
