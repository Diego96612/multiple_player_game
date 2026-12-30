// 道具清單：名稱、圖示（pixel-icons.js 裡的像素圖示名稱）、說明、拿到的機率
// weight = [前段班, 中段班, 後段班]，是相對比例（目前每段加總 100，剛好是百分比），落後越多越容易拿到追趕用的道具；
// 新增道具多寫一行就好，抽的時候照每段的總和換算
// desc 裡的 {名稱} 會換成 CONFIG 的數字（見 describe），這樣改數值時說明不會對不上
export const ITEMS = {
  rocket: { name: '渦輪火箭', icon: 'rocket', desc: '立刻往前衝刺 {rocketTime} 秒，和加速板的時間會相加', weight: [10, 26, 40] },
  magnet: { name: '磁力繩', icon: 'magnet', desc: '{magnetTime} 秒內，附近的能量晶片會自己飛過來', weight: [6, 10, 10] },
  turtle: { name: '烏龜殼', icon: 'turtle', desc: '往前丟 {turtleCount} 顆，碰到路邊彈開，打中暈眩 {spinTime} 秒', weight: [5, 8, 12] },
  drum: { name: '震波鼓', icon: 'drum', desc: '{drumBodies} 台車身長內的車暈眩 {spinTime} 秒，龜殼會被震飛', weight: [9, 11, 7] },
  banana: { name: '香蕉皮', icon: 'banana', desc: '丟在車後面，踩到的人暈眩 {spinTime} 秒', weight: [40, 23, 9] },
  shield: { name: '護盾泡泡', icon: 'shield', desc: '{shieldTime} 秒內不會被打到，道具直接穿過去', weight: [20, 10, 8] },
  flytrap: { name: '食人花', icon: 'flytrap', desc: '裝在車上 {flytrapTime} 秒，伸長脖子咬附近的車，暈眩 {spinTime} 秒', weight: [10, 12, 14] },
};

/** 說明頁底下的規則：能量晶片、暈眩、道具兩格 */
export const RULES = {
  coin: { name: '能量晶片', icon: 'coin', desc: '每片多 {coinPct}% 極速，最多 {coinMax} 片，被打中掉 {coinLoss} 片' },
  stun: { name: '暈眩', icon: 'question', desc: '{spinTime} 秒不能操控，車子打轉、速度大降' },
  box: { name: '道具兩格', icon: 'question', desc: '手上一格、備用一格，用掉手上的，備用的就補上' },
};

/** 把說明裡的 {名稱} 換成 cfg（也就是引擎的 CONFIG）裡的數字 */
export function describe(text, cfg) {
  const derived = { ...cfg, coinPct: Math.round(cfg.coinSpeed * 10000) / 100 };
  return text.replace(/\{(\w+)\}/g, (_, key) => String(derived[key] ?? `{${key}}`));
}

export const ITEM_IDS = Object.keys(ITEMS);

/** 依照名次抽道具 */
export function pickItem(placeIndex, total, rng) {
  const frac = total <= 1 ? 0.5 : placeIndex / (total - 1);
  const zone = frac < 0.3 ? 0 : frac > 0.7 ? 2 : 1;
  let r = rng() * ITEM_IDS.reduce((s, id) => s + ITEMS[id].weight[zone], 0);
  for (const id of ITEM_IDS) {
    r -= ITEMS[id].weight[zone];
    if (r < 0) return id;
  }
  return ITEM_IDS[0];
}

/** 說明頁用：每種道具（含圖片路徑與已換好數字的說明），再加上晶片、暈眩、道具兩格這幾條規則 */
export function itemCards(cfg) {
  const make = (id, it) => ({ id, name: it.name, icon: it.icon, art: `/games/kart/item-art/${id}.png`, desc: describe(it.desc, cfg) });
  return {
    items: ITEM_IDS.map((id) => make(id, ITEMS[id])),
    rules: Object.entries(RULES).map(([id, it]) => make(id, it)),
  };
}
