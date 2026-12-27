// 場景裡有字的地方寫什麼：遊戲（手機版用畫布畫）和建模工具（tools/blender 做成立體字）共用這一份

/** 跨路大門依序輪流用這些名字 */
export const GATE_TEXT = Object.freeze({
  water: ['衝浪海灘', '燈塔海岸'],
  trees: ['精靈樹門', '紅葉小屋'],
  neon: ['霓虹大道', '雲端高架', '夜市入口'],
  lantern: ['紅燈籠老街', '茶樓坡', '月見台', '天燈廣場'],
  valley: ['裂谷礦場', '河谷營地', '紅岩峽', '石橋渡口'],
});

const SEA = [['旋風輪胎', '#f7c521', '#1a1a1a'], ['泡泡汽水', '#e0503c', '#ffffff'], ['電球電池', '#5a3fc0', '#fff3a0'], ['火箭機油', '#1d6fb8', '#ffffff']];

/** 路邊廣告看板：[字, 底色, 字色] */
export const AD_TEXT = Object.freeze({
  water: SEA,
  trees: SEA,
  valley: [['峽谷補給', '#7a3a24', '#ffe2b0'], ['登山鞋', '#2c3a2c', '#ffe9b8'], ['紅岩咖啡', '#5a2a1c', '#fff1c4'], ['火箭機油', '#1d6fb8', '#ffffff']],
  neon: [['旋風', '#12041f', '#ff4df0'], ['夜市', '#1d0808', '#ffb13d'], ['TURBO', '#04141f', '#3df2ff'], ['拉麵', '#1f0909', '#ff5a4d'], ['電波', '#0b0626', '#a58bff']],
  lantern: [['芋圓', '#7a1d18', '#ffe2a0'], ['茶坊', '#2c4a3a', '#ffe9b8'], ['天燈', '#8a2a1c', '#fff1c4'], ['山城小吃', '#5a2416', '#ffd98a']],
});

/** 起終點橫幅 */
export const bannerText = (trackName) => `旋風卡丁　${trackName}`;
