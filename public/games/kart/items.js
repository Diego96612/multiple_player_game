// 道具清單：名稱、圖示（pixel-icons.js 裡的像素圖示名稱）、說明、可以用幾次、拿到的機率
// global：影響全場，抽到後要隔一段時間才會再出現
// weight = [前段班, 中段班, 後段班]，落後越多越容易拿到追趕用的道具
export const ITEMS = {
  rocket: { name: '渦輪火箭', icon: 'rocket', desc: '瞬間衝刺一小段', weight: [6, 16, 12] },
  triple: { name: '三連火箭', icon: 'triple', desc: '可以衝刺三次', count: 3, weight: [0, 6, 16] },
  gum: { name: '泡泡糖陷阱', icon: 'gum', desc: '丟在車後，踩到的人會打轉', weight: [26, 12, 2] },
  frost: { name: '冰霜地塊', icon: 'frost', desc: '在車後結冰，壓過去會打滑', weight: [22, 10, 2] },
  marbles: { name: '彈力珠', icon: 'marbles', desc: '往前直射，碰到路邊會反彈，有三顆', count: 3, weight: [12, 14, 6] },
  disc: { name: '迴旋飛盤', icon: 'disc', desc: '飛出去再飛回來，沿路都會打到人', weight: [8, 12, 6] },
  shield: { name: '護盾泡泡', icon: 'shield', desc: '擋下一次攻擊', weight: [26, 10, 5] },
  orb: { name: '追蹤電球', icon: 'orb', desc: '沿著賽道追前一名', weight: [5, 16, 10] },
  drum: { name: '震波鼓', icon: 'drum', desc: '震飛身邊最近的 3 台車', weight: [5, 10, 8] },
  spring: { name: '彈簧鞋', icon: 'spring', desc: '原地跳起來，躲開攻擊還能做特技', weight: [12, 8, 4] },
  magnet: { name: '磁力繩', icon: 'magnet', desc: '把自己拉向前一名，對方會被拖慢', weight: [0, 12, 12] },
  comet: { name: '彗星追兵', icon: 'comet', desc: '一路追到第一名才爆炸', global: true, weight: [0, 3, 8] },
  cloak: { name: '極光斗篷', icon: 'cloak', desc: '一段時間無敵又加速，撞到誰誰就打轉', weight: [0, 3, 14] },
  pilot: { name: '自動領航機', icon: 'pilot', desc: '帶著你高速自動前進', weight: [0, 0, 12] },
  storm: { name: '雷雨雲', icon: 'storm', desc: '前面所有人都被淋得變慢', global: true, weight: [0, 1, 6] },
};

export const ITEM_IDS = Object.keys(ITEMS);

/**
 * 依照名次抽道具
 * @param {Set<string>} [blocked] 現在不能抽到的（影響全場的道具要隔一段時間才會再出現）
 */
export function pickItem(placeIndex, total, rng, blocked = new Set()) {
  const frac = total <= 1 ? 0.5 : placeIndex / (total - 1);
  const zone = frac < 0.3 ? 0 : frac > 0.7 ? 2 : 1;
  const pool = ITEM_IDS.filter((id) => !blocked.has(id));
  let r = rng() * pool.reduce((s, id) => s + ITEMS[id].weight[zone], 0);
  for (const id of pool) {
    r -= ITEMS[id].weight[zone];
    if (r < 0) return id;
  }
  return pool[0];
}
