// HDRI 清單：每一組對應 Poly Haven（全站 CC0）的一個 360 度天空照片
// fade：[起, 終]，天空球上 HDRI 由「程式版漸層」淡入「照片」的高度（方向向量的 y，0 是地平線、1 是天頂）。
// 沒寫就用預設 [0, 0.22]；照片裡高過地平線的實拍景物（小島、大樓）要靠它藏起來，由 sky.js 讀取
// exposure：環境光強度的倍率，預設 1，換圖後拿來把整體亮度調回接近原本
// 用法：node tools/textures/hdri.mjs 下載並打包成遊戲用的兩個檔（環境光用的 env.png 與天空背景用的 sky.jpg）
export const HDRI_SET = Object.freeze([
  { deco: 'water', zh: '海灣環道', asset: 'ivy_beach_sunrise', note: '晨曦下的海灣，金色天空、翡翠海色', fade: [0.4, 0.6] },
  { deco: 'trees', zh: '森林S彎', asset: 'belfast_open_field', note: '森林上方的天空取自開闊草地的多雲天空，照片裡有一叢高到 0.57 的大樹，用 fade 藏起來；光線柔和漫射', exposure: 0.75, fade: [0.6, 0.76] },
  { deco: 'lantern', zh: '天燈山城', asset: 'kloofendal_misty_morning', note: '山霧晨光，薄紗般霧靄、溫暖陽光' },
  { deco: 'neon', zh: '霓虹高架', asset: 'shanghai_bund', note: '夜晚江邊，深紫藍天色、對岸夜景', fade: [0.74, 0.92] },
  // valley：裂谷峭壁參考照是大峽谷半山腰俯瞰，紅褐斷崖、黃綠碎石、藍綠河、平頂遠山、乾燥無雪
  // 用 Poly Haven API 查 outdoor 類別，找晴天、乾燥峽谷或荒原、天空乾淨的日間 HDRI
  // 選中 aarfontein_dirt_road：清晰藍天、乾燥灌叢地形、低太陽光線與岩石，最接近裂谷場景
  { deco: 'valley', zh: '裂谷峭壁', asset: 'aarfontein_dirt_road', note: '乾燥土路，清晰藍天，低光線與岩石' },
]);
