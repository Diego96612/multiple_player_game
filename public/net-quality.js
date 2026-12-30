// 連線品質：手機與主畫面共用的判斷，往返時間是 手機 → 伺服器 → 主畫面 → 伺服器 → 手機

/** 每隔幾毫秒量一次 */
export const PING_EVERY_MS = 3000;

/** 往返時間的分界（毫秒）：一般 4G／5G 透過通道約 80～250 毫秒 */
export const NET_LIMITS = { good: 150, ok: 400 };

export const NET_LABELS = { good: '好', ok: '普通', bad: '差', wait: '量測中' };

/**
 * @param {number|null} rtt 最近一次的往返時間
 * @param {number} missed 連續幾次沒有回應
 * @returns {'good'|'ok'|'bad'|'wait'}
 */
export function netQuality(rtt, missed = 0) {
  if (missed >= 2) return 'bad';
  if (rtt == null || !Number.isFinite(rtt)) return missed ? 'bad' : 'wait';
  if (rtt < NET_LIMITS.good && !missed) return 'good';
  if (rtt < NET_LIMITS.ok) return 'ok';
  return 'bad';
}

/** 主畫面收到手機回報的品質，只接受已知的值 */
export function cleanQuality(q) {
  return Object.hasOwn(NET_LABELS, q) ? q : 'wait';
}
