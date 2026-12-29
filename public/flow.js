// 開賽前的步驟：大家加入 → 選速度 → 選地圖 → 看道具說明 → 各自挑角色與配備 → 比賽。純邏輯，主畫面、手機和測試共用
export const STEPS = Object.freeze(['join', 'speed', 'track', 'items', 'gear']);
export const STEP_NAMES = Object.freeze({ join: '加入', speed: '速度', track: '地圖', items: '道具', gear: '角色與配備' });

/**
 * 往前或往後一步。from 是按按鈕的人看到的步驟，跟現在不一樣就不動（避免連點兩下跳過一步）
 * @param {string} now
 * @param {number} dir 1 或 -1
 * @param {string} [from]
 */
export function moveStep(now, dir, from = now) {
  const i = STEPS.indexOf(now);
  if (from !== now || i < 0 || (dir !== 1 && dir !== -1)) return now;
  return STEPS[i + dir] ?? now;
}

/** 在場的人全部準備好了嗎；沒有真人時不算 */
export function allReady(players, ready) {
  return players.length > 0 && players.every((p) => ready.has(p.id));
}
