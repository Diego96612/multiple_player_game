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

/** 霓虹高架的直式招牌（16 個，從上往下讀） */
export const UPRIGHT = Object.freeze(['牙科診所', '眼鏡', '小吃', '麵包', '中藥行', '書局', '咖啡', '火鍋', '藥局', '卡拉OK', '旅館', '美髮', '鐘錶', '電器', '補習班', '診所']);

/** 霓虹高架的橫式招牌（32 個，最後一個是飯店屋頂的大字） */
export const LONG = Object.freeze(['早餐店', '滷肉飯', '手搖飲', '超商 24H', '五金行', '水果行', '花店', '洗衣店', '牛肉麵', '便當', '鍋貼', '豆花', '麻辣燙', '珍珠奶茶', '日式拉麵', '健身房',
  '瑜珈教室', '房屋仲介', '手機維修', '寵物美容', '停車場 P', '銀行 ATM', '牙醫', '烘焙坊', '冰店', '素食', '燒肉', '麵線', '滷味', '咖啡館', '書店', '雲頂酒店']);

/** LED 看板的 8 則原創廣告：[標題, 副標, 底色, 強調色, 字色, 圖形主體] */
export const ADS = Object.freeze([
  ['旋風汽水', 'WHIRL SODA · 冰涼加倍', '#0a3d8f', '#36c6ff', '#ffffff', 'soda'], ['夜光跑鞋', 'RUN THE NIGHT', '#120a24', '#ff4fa3', '#ffe14d', 'shoe'],
  ['雲端銀行', 'CLOUD BANK 24H', '#062a2a', '#2fe0b0', '#ffffff', 'cloud'], ['城市音樂節', 'CITY BEATS 12.31', '#2a0636', '#ff7a2f', '#ffffff', 'note'],
  ['光速網路', 'LIGHTSPEED 6G', '#03101f', '#3d8bff', '#e8f4ff', 'beam'], ['綠能電車', 'GO GREEN · 搭捷運', '#0b2a12', '#7be35a', '#ffffff', 'tram'],
  ['星河百貨', '週年慶 全館 8 折', '#3a0a0a', '#ffcf40', '#ffffff', 'fireworks'], ['極光手機', 'AURORA X', '#05051a', '#a07bff', '#ffffff', 'phone'],
]);

/** 音樂廳廣場前的名牌、高架捷運車站的站名 */
export const HALL_NAME = '城市音樂廳　CITY CONCERT HALL';
export const STATION_NAME = '城心站　CITY CENTER';

/** 招牌上會出現的每一個字（英文一律大寫；空白不算） */
export function signChars() {
  const all = [...Object.values(GATE_TEXT).flat(), ...Object.values(AD_TEXT).flat().map((a) => a[0]), ...UPRIGHT, ...LONG, ...ADS.flatMap((a) => a.slice(0, 2)), HALL_NAME, STATION_NAME, bannerText('')];
  return [...new Set([...all.join('').toUpperCase()].filter((c) => c.trim()))].sort();
}
