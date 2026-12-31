// 畫質等級與每種地圖的天色光線（各模組共用的設定表）

/** 畫質：電視 1～2 格用 high，3 格以上用 mid，手機用 low；photo 是照片材質的尺寸，farShadow 是遠處粗影子圖的尺寸（0 就不做） */
export const QUALITY = {
  high: { pbr: true, fine: 12.5, tex: 512, small: 256, photo: 1024, relief: true, aniso: 8, shadow: 4096, farShadow: 2048, farTrees: 1800, tufts: 16000, detail: 2, layers: 6, crowd: 1 },
  mid: { pbr: true, fine: 12.5, tex: 512, small: 256, photo: 512, relief: false, aniso: 4, shadow: 4096, farShadow: 1024, farTrees: 960, tufts: 6800, detail: 1, layers: 5, crowd: 1 },
  low: { pbr: false, fine: 20, tex: 256, small: 128, photo: 512, relief: false, aniso: 2, shadow: 2048, farShadow: 0, farTrees: 360, tufts: 2400, detail: 1, layers: 4, crowd: 0.5 },
};

/**
 * 每種地圖開賽時的天色與光線
 * sun 主光方向（夜晚是月亮）、moon 月亮方向（沒寫就等於 sun）、night 0 白天～1 夜晚
 * envAmbient 環境反射強度的基準（沒寫就等於 ambient）
 * rays 光束強度、shade 雲影深淺、bloom 泛光門檻（HDR 線性亮度）
 * glare 城市光害 0～1（只有夜景用）：星星變少變暗，地平線一帶的天空被燈火打亮
 */
export const MOOD = {
  water: {
    zenith: 0x1f74d6, horizon: 0xc4e0f4, fog: [1000, 5800], sun: [0.55, 0.62, -0.56], sunColor: 0xfff1d6, sunPower: 3.2,
    skyLight: 0xbfe0ff, groundLight: 0xa8a27a, ambient: 2.7, clouds: [0.5, 0.74], exposure: 1.0, night: 0,
    rays: 0.5, shade: 0.3, bloom: 2.4,
  },
  // 照參考照片改掉：地平線不再是晴天的淡黃白，改成林蔭縫隙看到的清冷藍白，霧也拉近一點，
  // 遠景的森林山丘才會自然沒入霧裡，而不是像雪山那樣清楚貼在天空上
  trees: {
    zenith: 0x3f78b8, horizon: 0xbfd5df, fog: [550, 4200], sun: [-0.62, 0.5, 0.6], sunColor: 0xffe2b0, sunPower: 3.3,
    skyLight: 0xc4dcf2, groundLight: 0x98905e, ambient: 2.6, clouds: [0.5, 0.75], exposure: 1.0, night: 0,
    rays: 0.65, shade: 0.3, bloom: 2.4,
  },
  // 裂谷峭壁：照片是正午的深藍天，遠景一層層台地越遠越藍，所以地平線用淡藍、霧也拉遠
  valley: {
    zenith: 0x2f72cc, horizon: 0xbed4e8, fog: [1200, 9200], sun: [0.5, 0.66, 0.56], sunColor: 0xfff0d0, sunPower: 3.4,
    skyLight: 0xc6dcf0, groundLight: 0xb07a58, ambient: 2.6, clouds: [0.54, 0.78], exposure: 1.0, night: 0,
    rays: 0.55, shade: 0.28, bloom: 2.4,
  },
  // 霓虹高架：照實景夜景照片調——深紫藍的夜空（#232136→#3E3C5D）、城市光害蓋掉大半星星，
  // 天光壓低偏紫，地面反光帶暖橘（街燈與招牌），亮的只剩燈具本身
  neon: {
    zenith: 0x1a1930, horizon: 0x353250, fog: [700, 7200], sun: [0.4, 0.62, -0.68], sunColor: 0xa8b2cc, sunPower: 1.2,
    skyLight: 0x6e74a0, groundLight: 0x6a5038, ambient: 2.2, clouds: [0.66, 0.92], exposure: 1.15, night: 1,
    rays: 0.12, shade: 0, bloom: 0.8, glare: 0.85,
  },
  // 黃昏：太陽從側面低低照來（仰角約 20 度，樹和牌樓的影子才落得在路上），環境光比太陽弱，整體偏暖金；
  // envAmbient 是夜晚版（MOOD_END）原本環境光強度的基準，環境反射照這個比例縮放，夜晚的亮度不變
  lantern: {
    zenith: 0xd9b2a6, horizon: 0xffbe8c, fog: [600, 4600], sun: [-0.8, 0.34, -0.6], moon: [0.62, -0.08, -0.78], sunColor: 0xffcc98, sunPower: 3.6,
    skyLight: 0xd2cecc, groundLight: 0x8a8480, ambient: 1.9, envAmbient: 2.9, clouds: [0.74, 0.97], exposure: 1.08, night: 0.25,
    rays: 0.7, shade: 0.12, bloom: 1.3,
  },
};

/**
 * 比賽中光影變化的終點（約 4 分鐘走到，之後平順折返）；沒寫的欄位維持 MOOD 的值
 * 白天圖：上午 → 偏金色的午後；山城：黃昏 → 夜；城市：夜景，月亮移動、雲變多
 */
export const MOOD_END = {
  water: {
    zenith: 0x3871bc, horizon: 0xf0dcc0, sun: [0.8, 0.34, -0.5], sunColor: 0xffc98e, sunPower: 3.0,
    skyLight: 0xc8d4e8, groundLight: 0xb4946a, ambient: 2.45, exposure: 1.04, rays: 0.75, bloom: 2.2,
  },
  trees: {
    zenith: 0x3c6aa8, horizon: 0xf0d6b4, sun: [-0.45, 0.32, 0.83], sunColor: 0xffc684, sunPower: 3.1,
    skyLight: 0xcbd2e2, groundLight: 0xa48a58, ambient: 2.4, clouds: [0.47, 0.73], exposure: 1.04, rays: 0.9, bloom: 2.2,
  },
  valley: {
    zenith: 0x3269b8, horizon: 0xd8d8d4, sun: [0.76, 0.36, 0.54], sunColor: 0xffc88a, sunPower: 3.2,
    skyLight: 0xcdd4e4, groundLight: 0xc07a50, ambient: 2.4, exposure: 1.04, rays: 0.8, bloom: 2.2,
  },
  neon: {
    zenith: 0x232136, horizon: 0x40395c, sun: [-0.32, 0.7, -0.64], sunColor: 0xaeb6d0, clouds: [0.6, 0.88], exposure: 1.12,
  },
  lantern: {
    zenith: 0x0c1440, horizon: 0x6a3a62, sun: [-0.86, -0.16, -0.48], moon: [0.42, 0.55, -0.72], sunColor: 0xaab8ff, sunPower: 1.5,
    skyLight: 0xb0a2e0, groundLight: 0x9c5a3a, ambient: 3.1, clouds: [0.5, 0.8], exposure: 1.14, night: 1,
    rays: 0.18, shade: 0, bloom: 0.85,
  },
};

/**
 * 整圈卡通風的霓虹高架（neon-town.js）用的天色與光線：乾淨的深紫到藍漸層、沒有雲與光害，光偏紫；
 * 只有模型齊了（neonTownReady）才換上，其他時候維持上面原本的寫實夜景。
 * daylight.js 只認 deco，所以由 scenery.js 在蓋場景前呼叫 useNeonTown 把 MOOD.neon、MOOD_END.neon 換成對的那一組（同一時間只畫一張地圖）
 */
const NEON_REAL = { mood: MOOD.neon, end: MOOD_END.neon };
const NEON_TOON = {
  mood: {
    zenith: 0x1a0e48, horizon: 0x3340a8, fog: [900, 6500], sun: [0.4, 0.62, -0.68], sunColor: 0xd8d0ff, sunPower: 1.5,
    skyLight: 0x8a8ae0, groundLight: 0x4a3a9a, ambient: 2.4, clouds: [0.66, 0.92], exposure: 1.1, night: 1,
    rays: 0, shade: 0, bloom: 0.8, glare: 0,
  },
  end: { zenith: 0x240f5a, horizon: 0x3a3ab8, sun: [-0.32, 0.7, -0.64], sunColor: 0xd8d0ff, clouds: [0.66, 0.92], exposure: 1.1 },
};
export function useNeonTown(on) {
  const pick = on ? NEON_TOON : NEON_REAL;
  MOOD.neon = pick.mood;
  MOOD_END.neon = pick.end;
}

/**
 * 海盜港（pirate-bay.js）用的天色與光線：明亮的海藍天空、白色卡通雲、陽光明亮、陰影柔和、沒有光束；
 * 只有模型齊了（pirateReady）才換上，其他時候維持上面原本的寫實海灣。作法和 useNeonTown 一樣：由 scenery.js 在蓋場景前呼叫，
 * toon 旗標讓 kart-fx.js 知道要用淡色泡泡與沙塵。
 */
const BAY_REAL = { mood: MOOD.water, end: MOOD_END.water };
const BAY_TOON = {
  mood: {
    zenith: 0x0f5fd8, horizon: 0x6fb8f4, fog: [2600, 9500], sun: [0.55, 0.62, -0.56], sunColor: 0xfff6e0, sunPower: 2.6,
    skyLight: 0xcfe8ff, groundLight: 0xe8e2b0, ambient: 1.6, clouds: [0.5, 0.74], exposure: 0.92, night: 0,
    rays: 0, shade: 0.12, bloom: 3.2,
  },
  end: { zenith: 0x1a68dc, horizon: 0x7cc0f6, sun: [0.7, 0.55, -0.5], sunColor: 0xfff0d0, sunPower: 2.6, skyLight: 0xd6efff, groundLight: 0xe8e2b0, ambient: 1.6, exposure: 0.92, rays: 0, bloom: 3.2 },
};
export const BAY_LOOK = { toon: false };
export function usePirateBay(on) {
  const pick = on ? BAY_TOON : BAY_REAL;
  MOOD.water = pick.mood;
  MOOD_END.water = pick.end;
  BAY_LOOK.toon = on;
}

/**
 * 蘑菇精靈村（fairy-forest.js）用的天色與光線：黃昏剛入夜的魔法森林，天空由紫藍到暖粉，光偏暖、明亮飽和，沒有霧與光束；
 * 只有模型齊了（fairyReady）才換上，其他時候維持上面原本的寫實森林。作法和 usePirateBay 一樣，由 scenery.js 在蓋場景前呼叫。
 * FOREST_LOOK.toon 讓 kart-fx.js 知道要用淡色小光點。
 */
const FOREST_REAL = { mood: MOOD.trees, end: MOOD_END.trees };
const FOREST_TOON = {
  mood: {
    zenith: 0x4a3fb8, horizon: 0xffa27e, fog: [3000, 10000], sun: [-0.62, 0.5, 0.6], sunColor: 0xffe2c8, sunPower: 2.7,
    skyLight: 0xe0d0ff, groundLight: 0xbfeaa8, ambient: 1.5, clouds: [0.5, 0.75], exposure: 1.04, night: 0,
    rays: 0, shade: 0.1, bloom: 3.4,
  },
  end: { zenith: 0x4a3fb8, horizon: 0xffae8c, sun: [-0.45, 0.4, 0.8], sunColor: 0xffd8c0, sunPower: 2.7, skyLight: 0xe4d6ff, groundLight: 0xbfeaa8, ambient: 1.5, exposure: 1.04, rays: 0, bloom: 3.4 },
};
export const FOREST_LOOK = { toon: false };
export function useFairyForest(on) {
  const pick = on ? FOREST_TOON : FOREST_REAL;
  MOOD.trees = pick.mood;
  MOOD_END.trees = pick.end;
  FOREST_LOOK.toon = on;
}

/**
 * 礦車遊樂園（mine-valley.js）用的天色與光線：陽光燦爛的上午沙漠峽谷，天空是上深下淺的飽和青藍，光偏暖、明亮飽和，沒有霧與光束；
 * 只有模型齊了（mineReady）才換上，其他時候維持上面原本的寫實裂谷。作法和 usePirateBay 一樣，由 scenery.js 在蓋場景前呼叫。
 * MINE_LOOK.toon 讓 kart-fx.js 知道要用淡沙色的小圓團，也讓 terrain.js 知道要把山壁換成大塊圓潤的岩壁（只有裂谷會看這個旗標）。
 */
const MINE_REAL = { mood: MOOD.valley, end: MOOD_END.valley };
const MINE_TOON = {
  mood: {
    zenith: 0x0f78e0, horizon: 0x8fe0f2, fog: [3200, 11000], sun: [0.5, 0.66, 0.56], sunColor: 0xfff0d0, sunPower: 2.7,
    skyLight: 0xd4ecff, groundLight: 0xf6c890, ambient: 1.6, clouds: [0.54, 0.78], exposure: 0.98, night: 0,
    rays: 0, shade: 0.1, bloom: 3.4,
  },
  end: { zenith: 0x1684e6, horizon: 0x9ae4f4, sun: [0.7, 0.5, 0.5], sunColor: 0xffe8c0, sunPower: 2.7, skyLight: 0xd8eeff, groundLight: 0xf6c890, ambient: 1.6, exposure: 0.98, rays: 0, bloom: 3.4 },
};
export const MINE_LOOK = { toon: false };
export function useMineValley(on) {
  const pick = on ? MINE_TOON : MINE_REAL;
  MOOD.valley = pick.mood;
  MOOD_END.valley = pick.end;
  MINE_LOOK.toon = on;
}

/**
 * 天燈山城「元宵燈會」（lantern-festival.js）用的天色與光線：夜晚但要亮，天空由深藍、靛青到地平線的暖橘紫，一輪大圓月，光偏暖、明亮飽和，沒有霧與光束；
 * 只有模型齊了（festivalReady）才換上，其他時候維持上面原本的黃昏山城。作法和 usePirateBay 一樣，由 scenery.js 在蓋場景前呼叫。
 * moon 只給天空畫月亮（從坡頂往下衝時，大圓月在前方偏左的天上），平行光（sun）從側後方照，建築的正面才不會背光。
 * LANTERN_LOOK.toon 讓 kart-fx.js 知道要用淡金色小圓團，也讓 terrain.js 知道要把山坡換成圓潤的大色塊（只有天燈山城會看這個旗標）。
 */
const LANTERN_REAL = { mood: MOOD.lantern, end: MOOD_END.lantern };
const LANTERN_TOON = {
  mood: {
    zenith: 0x0b1850, horizon: 0xffa24a, fog: [3400, 11000], sun: [0.5, 0.7, 0.5], moon: [-0.7, 0.38, 0.6], sunColor: 0xffd9a8, sunPower: 1.9,
    skyLight: 0xffdcc0, groundLight: 0xd89070, ambient: 1.4, clouds: [0.5, 0.75], exposure: 1.0, night: 0.3,
    rays: 0, shade: 0.1, bloom: 3.0,
  },
  end: { zenith: 0x0e1c5c, horizon: 0xffa84e, sun: [0.55, 0.65, 0.45], moon: [-0.66, 0.42, 0.62], sunColor: 0xffd9a8, sunPower: 1.9, skyLight: 0xffdcc0, groundLight: 0xd89070, ambient: 1.4, exposure: 1.0, rays: 0, bloom: 3.0 },
};
export const LANTERN_LOOK = { toon: false };
export function useLanternFestival(on) {
  const pick = on ? LANTERN_TOON : LANTERN_REAL;
  MOOD.lantern = pick.mood;
  MOOD_END.lantern = pick.end;
  LANTERN_LOOK.toon = on;
}
