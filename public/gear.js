// 挑角色和配備的規則：一次選一種，選到最後一項才能「準備好」。純邏輯，電腦畫面和測試共用
import { SLOTS, optionsOf, randomLoadout } from './games/kart/loadout.js';

export const LAST_PAGE = SLOTS.length - 1;

/**
 * 一個人按了一下按鈕之後的狀態；沒有作用時回傳原本的物件
 * @param {{at: number, loadout: object, ready: boolean, reuse?: boolean}} now at 是選到第幾項（0 開始），reuse 是有沒有上次的搭配
 * @param {{act: string, at?: number, id?: string, page?: number}} input at 是按的人看到的那一項，跟現在不同就不算（避免連點跳過）
 * @param {() => number} [rng]
 */
export function applyGear(now, input, rng = Math.random) {
  if (input.at != null && input.at !== now.at) return now;
  if (now.ready) return input.act === 'edit' ? { ...now, ready: false, at: 0 } : now;
  const slot = SLOTS[now.at];
  const options = optionsOf(slot);
  const pick = (id) => ({ ...now, reuse: false, loadout: { ...now.loadout, [slot]: id } });
  const index = options.findIndex((o) => o.id === now.loadout[slot]);
  switch (input.act) {
    case 'prev':
      return pick(options[(index - 1 + options.length) % options.length].id);
    case 'next':
      return pick(options[(index + 1) % options.length].id);
    case 'set':
      return options.some((o) => o.id === input.id) ? pick(input.id) : now;
    case 'ok':
      return now.at < LAST_PAGE ? { ...now, at: now.at + 1 } : { ...now, ready: true };
    case 'back':
      return now.at > 0 ? { ...now, at: now.at - 1 } : now;
    case 'random':
      return { ...now, reuse: false, loadout: randomLoadout(rng) };
    case 'reuse':
      return now.reuse ? { ...now, ready: true } : now;
    default:
      return now;
  }
}
