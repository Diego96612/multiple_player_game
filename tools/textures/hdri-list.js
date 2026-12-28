// HDRI 清單：每一組對應 Poly Haven（全站 CC0）的一個 360 度天空照片
// 用法：node tools/textures/hdri.mjs 下載並打包成遊戲用的兩個檔（環境光用的 env.png 與天空背景用的 sky.jpg）
export const HDRI_SET = Object.freeze([
  { deco: 'water', zh: '海灣環道', asset: 'ivy_beach_sunrise', note: '晨曦下的海灣，金色天空、翡翠海色' },
  { deco: 'trees', zh: '森林S彎', asset: 'mossy_forest', note: '林間漫射光，清晨霧氣、柔和綠調' },
  { deco: 'lantern', zh: '天燈山城', asset: 'kloofendal_misty_morning', note: '山霧晨光，薄紗般霧靄、溫暖陽光' },
  { deco: 'neon', zh: '霓虹高架', asset: 'shanghai_bund', note: '夜晚江邊，深紫藍天色、對岸夜景' },
  // valley：裂谷峭壁參考照是大峽谷半山腰俯瞰，紅褐斷崖、黃綠碎石、藍綠河、平頂遠山、乾燥無雪
  // 用 Poly Haven API 查 outdoor 類別，找晴天、乾燥峽谷或荒原、天空乾淨的日間 HDRI
  // 選中 aarfontein_dirt_road：清晰藍天、乾燥灌叢地形、低太陽光線與岩石，最接近裂谷場景
  { deco: 'valley', zh: '裂谷峭壁', asset: 'aarfontein_dirt_road', note: '乾燥土路，清晰藍天，低光線與岩石' },
]);
