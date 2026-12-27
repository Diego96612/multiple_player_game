// car-bodies.js 用的顏色與材質類別 → 鑄造材質編號（材質表本身在 public/games/kart/forged.js，遊戲和工具共用）
import { MAT } from '../../public/games/kart/forged.js';

export { MAT };

/** 顏色（null = 車身色）＋零件材質類別 → 材質編號 */
export function matOfColor(c, kind = 'plastic') {
  if (c == null) return MAT.paint;
  switch (c) {
    case 0x0b0c0f: return kind === 'metal' ? MAT.cast : MAT.trim; // 黑：車身切面的底盤、輪拱內襯是鑄鐵，其他是霧黑鋼
    case 0x18191d: return MAT.brushed; // 霧黑飾件 → 髮絲紋鋼
    case 0x1f2228: return MAT.carbon;
    case 0x2a1d18: return MAT.leather;
    case 0x141518: return MAT.cast; // 引擎室
    case 0x0e141b: return MAT.polished; // 後視鏡鏡面
    case 0xd8dde3: return MAT.polished;
    case 0xb9bec5: return MAT.brushed;
    case 0xe6f0ff: return MAT.lamp;
    case 0xff0505: return MAT.tail;
    case 0x3a0303: return MAT.shell;
    case 0xff8a10: return MAT.amber;
    case 0xe4e4de: return MAT.plate;
    case 0x030304:
    case 0x050506: return MAT.cavity;
    default: return kind === 'carbon' ? MAT.carbon : MAT.trim;
  }
}

/** 引擎的顏色 → 材質：鑄鐵、鑄鋁、拋光鋼；accent 是這顆引擎的代表色（用玩家烤漆那一格上色） */
export function engineMat(c, kind, accent) {
  if (c === accent) return MAT.paint;
  if (kind === 'rubber') return MAT.rubber;
  if (kind === 'light') return MAT.lamp;
  switch (c) {
    case 0xb8bec6: case 0xd8dde3: case 0xc7ccd3: case 0xe4e8ee: case 0xe3e7ed: case 0xcfd4db: case 0xdfe3e9: case 0xe6e9ee: return MAT.polished;
    case 0x40454e: case 0x4a4f58: case 0x626873: case 0x8b929c: case 0x6f7783: case 0x6f7886: case 0x6c737d: case 0xb9c0c9: case 0xc3c9d1: case 0xc0c6ce: case 0x8a919b: return MAT.brushed;
    case 0x4260c8: case 0x2f6fd8: case 0x2a6fd8: return MAT.titanium;
    case 0xff7a12: case 0xe08a2a: return MAT.amber;
    case 0xc43a2a: case 0x8f1b14: return MAT.shell;
    case 0x1f2228: case 0x1b1e24: return MAT.carbon;
    default: return MAT.cast;
  }
}
