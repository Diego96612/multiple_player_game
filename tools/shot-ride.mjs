// 玩家視角的跟車截圖：node tools/shot-ride.mjs <輸出檔> [賽道] [畫質] [取樣點,取樣點,...]
// 例：node tools/shot-ride.mjs out/before.jpg neon high 1015,1070,1115,1200
// 輸出檔：名稱裡有 {p} 就換成取樣點；沒有的話，一律在副檔名前面加 -<取樣點>（before.jpg → before-1015.jpg）。
// 畫面和比賽一樣：跟車鏡頭（scene3d.js 的 createChaseCamera／updateChaseCamera）、一台有人偶的車、完整後製，高畫質 1280×720。
// 鏡頭不是直接擺：先讓車子從取樣點前面 60 點開始沿路開，每點更新一次鏡頭，等高度與方向收斂才拍，和比賽中看到的一樣。
// --pick=x,y 印出畫面這個像素往前打到的物件名稱（找是什麼東西畫在那裡）。
// --hide=名稱,... 藏起指定名稱的網格。
// --off 強制不載入場景模型（夜市、海盜港、精靈村、礦車遊樂園都維持原本的樣子，用來比對）。
// --aerial=高度,退後距離 改成從高處往下看（俯看全景，用來檢查擺放），鏡頭在車後上方，看向車子。
// --calls 會多印一行：視錐裡的網格依名稱統計。
// 每一張印出三角形數與繪圖呼叫數（包含陰影、後製各道繪圖，一次畫面全部加起來）。
// 夜市模型（models/nightmarket.bin）裡還沒出現的零件（包含整圈卡通風新增的 nm-steamer、nm-gacha、nm-tv、nm-shop-a/b、nm-arch、nm-lamp、nm-sky-a/b/c），
// 會自動改用腳本裡的佔位方塊（尺寸照 docs/CARTOON-STYLE.md 與工作單的介面），已經有的零件用真模型；
// 透過 night-market.js 的 useKitSource 換進去，專案程式本身沒有備用造型。--stub 全部用佔位方塊、--no-stub 一律不用佔位（缺的零件就是沒有）。
// 容器沒有顯示卡，走 swiftshader 軟體繪圖，所以會慢，但畫出來的結果一樣。
import fs from 'node:fs';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';

const argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => {
  const [k, ...v] = a.slice(2).split('=');
  return [k, v.join('=') || '1'];
}));
const [out, id = 'neon', quality = 'high', pointsArg = '1015'] = argv.filter((a) => !a.startsWith('--'));
if (!out) throw new Error('要給輸出檔名');
const points = pointsArg.split(',').map(Number);
if (points.some((p) => !Number.isInteger(p) || p < 0)) throw new Error('取樣點要是不小於 0 的整數，可以用逗號給多個');
const bin = new URL(`../public/games/kart/models/${{ bay: 'pirate', forest: 'fairy', valley: 'mine', lantern: 'festival' }[id] ?? 'nightmarket'}.bin`, import.meta.url);
// stub：缺的零件用佔位方塊；allStub：連已有的零件都用佔位方塊
const allStub = Boolean(flags.stub) || !fs.existsSync(bin);
const stub = !flags['no-stub'];
if (allStub && stub) console.log('場景模型（夜市 nightmarket.bin、海盜港 pirate.bin、蘑菇精靈村 fairy.bin 、礦車遊樂園 mine.bin 或元宵燈會 festival.bin）還沒出現，全部改用佔位方塊（只是示意位置與大小）');
const W = 1280;
const H = 720;
const nameOf = (p) => {
  if (out.includes('{p}')) return out.replace('{p}', String(p));
  return out.replace(/(\.[a-z]+)?$/i, (ext) => `-${p}${ext ?? ''}`);
};

const app = createApp({ port: 0, host: '127.0.0.1' });
const port = await app.start();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  args: process.platform === 'win32'
    ? ['--use-angle=d3d11', '--ignore-gpu-blocklist']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('錯誤：', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('主控台：', m.text()));
await page.goto(`http://127.0.0.1:${port}/`);

await page.evaluate(async ([track, level, stub, allStub, listCalls, off, hide, pick, aerial]) => {
  // 佔位方塊：[材質鍵, 寬高深, 中心（原點在底部中央，正面朝 +z）, 顏色]
  const BOXES = {
    'nm-sign': [['paint', [230, 66, 14], [0, 133, 0], 0xff3fa4], ['glow', [200, 36, 4], [0, 133, 8], 0xffd21f], ['paint', [36, 210, 30], [-170, 65, 0], 0xff3fa4], ['paint', [36, 210, 30], [170, 65, 0], 0xff3fa4]],
    'nm-boba': [['paint', [110, 170, 110], [0, 85, 0], 0xffffff], ['paint', [120, 30, 120], [0, 185, 0], 0x4a22a0], ['glow', [14, 70, 14], [20, 215, 0], 0xff3fa4]],
    'nm-candy': [['paint', [70, 40, 70], [0, 20, 0], 0xff3fa4], ['paint', [10, 180, 10], [0, 130, 0], 0xffffff], ['glow', [60, 190, 60], [0, 125, 0], 0xff3fa4]],
    'nm-scoop': [['paint', [120, 40, 120], [0, 20, 0], 0x25dcff], ['paint', [130, 14, 130], [0, 100, 0], 0xffd21f], ['glow', [90, 6, 90], [0, 40, 0], 0xffd21f]],
    'nm-ringtoss': [['paint', [130, 12, 70], [0, 6, 0], 0xffd21f], ['paint', [20, 80, 20], [-40, 50, 0], 0xff3fa4], ['paint', [20, 80, 20], [0, 50, 0], 0x25dcff], ['paint', [20, 80, 20], [40, 50, 0], 0xff3fa4]],
    'nm-cart': [['paint', [150, 60, 90], [0, 50, 0], 0xff3fa4], ['paint', [160, 20, 100], [0, 110, 0], 0xffd21f], ['glow', [140, 8, 8], [0, 95, 46], 0xffffff]],
    'nm-goldfish': [['paint', [190, 80, 80], [0, 0, 0], 0xffd21f], ['glow', [14, 20, 84], [40, 10, 0], 0x4a22a0], ['paint', [10, 70, 6], [-100, 0, 0], 0xff3fa4]],
    'nm-arrow': 'arrow',
    // 海盜港（尺寸照 bay-common.md 的介面；顏色是調色盤）
    'pr-sign': [['paint', [40, 440, 40], [-340, 180, 0], 0x6e4226], ['paint', [40, 440, 40], [340, 180, 0], 0x6e4226], ['paint', [760, 110, 30], [0, 330, 0], 0xc98345], ['glow', [560, 60, 6], [0, 330, 18], 0xffd23a]],
    'pr-wheel-arch': [['paint', [34, 230, 40], [-318, 85, 0], 0xc98345], ['paint', [34, 230, 40], [318, 85, 0], 0xc98345], ['paint', [670, 30, 40], [0, 215, 0], 0xc98345], ['paint', [100, 100, 24], [0, 280, 0], 0xff5a4d]],
    'pr-ship': [['paint', [460, 100, 130], [0, 10, 0], 0x6e4226], ['paint', [16, 380, 16], [0, 230, 0], 0xc98345], ['paint', [10, 220, 200], [0, 240, 0], 0xffffff], ['paint', [10, 130, 160], [0, 360, 0], 0xff5a4d]],
    'pr-house-a': [['paint', [140, 110, 120], [0, 55, 0], 0xf6d99a], ['paint', [160, 60, 140], [0, 135, 0], 0xff5a4d], ['glow', [40, 40, 4], [0, 70, 62], 0xffd23a]],
    'pr-house-b': [['paint', [120, 170, 110], [0, 85, 0], 0xffffff], ['paint', [140, 50, 130], [0, 195, 0], 0x1e8fe0]],
    'pr-house-c': [['paint', [160, 100, 130], [0, 50, 0], 0xc98345], ['paint', [170, 70, 140], [0, 135, 0], 0x2fd0c0]],
    'pr-tower': [['paint', [150, 330, 150], [0, 165, 0], 0xffffff], ['paint', [120, 60, 120], [0, 360, 0], 0xff5a4d], ['glow', [100, 50, 100], [0, 400, 0], 0xffd23a]],
    'pr-chest': [['paint', [130, 70, 90], [0, 35, 0], 0xc98345], ['glow', [100, 30, 70], [0, 85, 0], 0xffd23a]],
    'pr-barrels': [['paint', [60, 70, 60], [-30, 35, 0], 0xc98345], ['paint', [60, 70, 60], [30, 35, 0], 0x6e4226], ['paint', [60, 40, 60], [0, 90, 0], 0xc98345]],
    'pr-crane': [['paint', [30, 260, 30], [0, 130, 0], 0xc98345], ['paint', [150, 20, 20], [60, 250, 0], 0xc98345], ['paint', [50, 40, 50], [120, 200, 0], 0x6e4226]],
    'pr-dock': [['paint', [120, 6, 120], [0, -3, 0], 0xc98345], ['paint', [14, 60, 14], [-50, -30, -50], 0x6e4226], ['paint', [14, 60, 14], [50, -30, 50], 0x6e4226]],
    'pr-palm': [['paint', [18, 150, 18], [0, 75, 0], 0xc98345], ['paint', [100, 30, 100], [0, 165, 0], 0x3fbf5a]],
    'pr-bush': [['paint', [50, 46, 50], [0, 23, 0], 0x3fbf5a], ['glow', [14, 14, 14], [0, 48, 0], 0xff5a4d]],
    'pr-lamp': [['paint', [8, 70, 8], [0, 35, 0], 0x6e4226], ['glow', [26, 26, 26], [0, 80, 0], 0xffd23a]],
    'pr-boat': [['paint', [90, 16, 36], [0, 8, 0], 0xff5a4d], ['paint', [60, 6, 26], [0, 18, 0], 0xffffff]],
    'pr-buoy': [['paint', [28, 50, 28], [0, 25, 0], 0xff5a4d], ['paint', [30, 14, 30], [0, 25, 0], 0xffffff]],
    'pr-fish': [['paint', [60, 28, 24], [0, 0, 0], 0xffffff], ['paint', [16, 30, 6], [-36, 0, 0], 0xffffff]],
    'pr-isle': [['paint', [500, 130, 280], [0, 65, 0], 0x3fbf5a], ['paint', [24, 70, 24], [60, 165, 0], 0xc98345]],
    // 蘑菇精靈村（尺寸照 forest-common.md 的介面；顏色是調色盤）
    'fv-sign': [['paint', [40, 440, 40], [-300, 180, 0], 0x5e3a26], ['paint', [40, 440, 40], [300, 180, 0], 0x5e3a26], ['paint', [680, 110, 30], [0, 330, 0], 0xb9793f], ['glow', [500, 60, 6], [0, 330, 18], 0xffe66b]],
    'fv-arch': [['paint', [60, 230, 60], [-292, 85, 0], 0x8a5cf0], ['paint', [60, 230, 60], [292, 85, 0], 0x8a5cf0], ['paint', [640, 40, 50], [0, 215, 0], 0x2fd0b0], ['glow', [100, 30, 10], [0, 215, 28], 0xffe66b]],
    'fv-house-a': [['paint', [130, 100, 120], [0, 50, 0], 0xfff0c8], ['paint', [170, 70, 150], [0, 135, 0], 0x2fd0b0], ['glow', [36, 36, 4], [0, 60, 62], 0xffe66b]],
    'fv-house-b': [['paint', [120, 120, 110], [0, 60, 0], 0xb9793f], ['paint', [150, 60, 140], [0, 150, 0], 0xff9a3c], ['glow', [36, 36, 4], [0, 70, 57], 0xffe66b]],
    'fv-house-c': [['paint', [140, 130, 130], [0, 65, 0], 0x5e3a26], ['paint', [170, 50, 150], [0, 155, 0], 0x46b85a], ['glow', [36, 36, 4], [0, 70, 67], 0xffe66b]],
    'fv-tree-house': [['paint', [60, 420, 60], [0, 210, 0], 0xb9793f], ['paint', [260, 120, 220], [0, 330, 0], 0x46b85a], ['paint', [140, 90, 120], [0, 260, 0], 0xff8ac0], ['glow', [30, 30, 4], [0, 270, 62], 0xffe66b]],
    'fv-mill': [['paint', [120, 220, 120], [0, 110, 0], 0xfff0c8], ['paint', [150, 80, 150], [0, 250, 0], 0x8a5cf0]],
    'fv-mill-blades': [['paint', [220, 24, 14], [0, 0, 0], 0xff8ac0], ['paint', [24, 220, 14], [0, 0, 0], 0xff8ac0]],
    'fv-shroom-a': [['paint', [30, 150, 30], [0, 75, 0], 0xfff0c8], ['glow', [210, 60, 210], [0, 210, 0], 0x2fd0b0]],
    'fv-shroom-b': [['paint', [24, 80, 24], [0, 40, 0], 0xfff0c8], ['glow', [150, 40, 150], [0, 100, 0], 0x8a5cf0], ['glow', [110, 30, 110], [0, 130, 0], 0xff8ac0]],
    'fv-shroom-c': [['paint', [14, 36, 14], [0, 18, 0], 0xfff0c8], ['glow', [70, 36, 70], [0, 52, 0], 0xff9a3c]],
    'fv-shroom-group': [['glow', [30, 30, 30], [-20, 15, 0], 0x2fd0b0], ['glow', [24, 24, 24], [20, 12, 10], 0xff8ac0], ['glow', [18, 18, 18], [0, 9, -20], 0xffe66b]],
    'fv-tree-a': [['paint', [24, 110, 24], [0, 55, 0], 0xb9793f], ['paint', [140, 140, 140], [0, 170, 0], 0x46b85a]],
    'fv-tree-b': [['paint', [20, 80, 20], [0, 40, 0], 0xb9793f], ['paint', [110, 100, 110], [0, 120, 0], 0x2fd0b0]],
    'fv-pine': [['paint', [18, 50, 18], [0, 25, 0], 0x5e3a26], ['paint', [110, 60, 110], [0, 80, 0], 0x1f6b52], ['paint', [80, 60, 80], [0, 130, 0], 0x46b85a], ['paint', [50, 60, 50], [0, 190, 0], 0x1f6b52]],
    'fv-flower': [['paint', [6, 60, 6], [0, 30, 0], 0x46b85a], ['glow', [40, 30, 40], [0, 75, 0], 0xff8ac0]],
    'fv-bush': [['paint', [60, 40, 60], [0, 20, 0], 0x46b85a], ['glow', [10, 10, 10], [10, 45, 10], 0xffe66b]],
    'fv-stump': [['paint', [50, 40, 50], [0, 20, 0], 0xb9793f], ['paint', [40, 26, 36], [34, 13, 10], 0xfff0c8]],
    'fv-lamp': [['paint', [8, 70, 8], [0, 35, 0], 0x46b85a], ['glow', [24, 28, 24], [0, 82, 0], 0xffe66b]],
    'fv-bridge-tower': [['paint', [44, 380, 44], [-290, 70, 0], 0xb9793f], ['paint', [44, 380, 44], [290, 70, 0], 0xb9793f], ['paint', [630, 36, 40], [0, 120, 0], 0xb9793f], ['glow', [60, 20, 10], [0, 120, 24], 0xffe66b]],
    'fv-hill': [['paint', [600, 150, 400], [0, 75, 0], 0x46b85a], ['paint', [90, 60, 90], [-120, 180, 0], 0x1f6b52]],
    // 元宵燈會（尺寸照 lantern-common.md 的介面；顏色是調色盤，只是示意位置與大小）
    'lf-sign': [['paint', [44, 420, 44], [-330, 170, 0], 0xe23b3b], ['paint', [44, 420, 44], [330, 170, 0], 0xe23b3b], ['paint', [680, 120, 36], [0, 330, 0], 0xa82436], ['glow', [560, 70, 6], [0, 330, 20], 0xfff2d0], ['glow', [80, 100, 80], [-300, 270, 0], 0xe23b3b], ['glow', [80, 100, 80], [300, 270, 0], 0xe23b3b]],
    'lf-arch': [['paint', [50, 240, 60], [-300, 60, 0], 0xe23b3b], ['paint', [50, 240, 60], [300, 60, 0], 0xe23b3b], ['paint', [650, 50, 60], [0, 205, 0], 0xe23b3b], ['glow', [60, 50, 60], [-150, 160, 0], 0xff9a3c], ['glow', [60, 50, 60], [0, 160, 0], 0xff6fa3], ['glow', [60, 50, 60], [150, 160, 0], 0xffc533]],
    'lf-house-a': [['paint', [150, 120, 140], [0, 60, 0], 0xa82436], ['paint', [170, 50, 160], [0, 140, 0], 0xa82436], ['glow', [40, 40, 4], [0, 70, 71], 0xffc533]],
    'lf-house-b': [['paint', [160, 190, 140], [0, 95, 0], 0xa8683a], ['paint', [180, 50, 160], [0, 215, 0], 0x2bb5a0], ['glow', [40, 40, 4], [0, 100, 71], 0xffc533]],
    'lf-house-c': [['paint', [130, 260, 120], [0, 130, 0], 0xfff2d0], ['paint', [150, 60, 140], [0, 290, 0], 0x1f3a7a], ['glow', [36, 40, 4], [0, 150, 61], 0xffc533]],
    'lf-temple': [['paint', [300, 120, 220], [0, 60, 0], 0xe23b3b], ['paint', [330, 60, 250], [0, 150, 0], 0xffc533], ['paint', [200, 50, 160], [0, 220, 0], 0xa82436], ['glow', [30, 40, 30], [-60, 80, 114], 0xff9a3c], ['glow', [30, 40, 30], [60, 80, 114], 0xff9a3c]],
    'lf-pagoda': [['paint', [150, 150, 150], [0, 75, 0], 0xe23b3b], ['paint', [120, 150, 120], [0, 225, 0], 0xffc533], ['paint', [90, 150, 90], [0, 375, 0], 0xe23b3b], ['glow', [30, 50, 4], [0, 100, 76], 0xfff2d0]],
    'lf-beast-rabbit': [['glow', [110, 110, 110], [0, 110, 0], 0xfff2d0], ['glow', [30, 90, 30], [-26, 190, 0], 0xff6fa3], ['paint', [130, 20, 130], [0, 10, 0], 0xa8683a]],
    'lf-beast-fish': [['glow', [260, 110, 100], [0, 110, 0], 0xff9a3c], ['paint', [200, 20, 120], [0, 10, 0], 0xa8683a]],
    'lf-beast-dragon': [['glow', [380, 120, 160], [0, 100, 0], 0x2bb5a0], ['glow', [110, 100, 110], [140, 170, 0], 0xffc533], ['paint', [400, 20, 220], [0, 10, 0], 0xa8683a]],
    'lf-lantern-big': [['glow', [150, 150, 150], [0, 105, 0], 0xe23b3b], ['paint', [60, 30, 60], [0, 20, 0], 0xa8683a], ['paint', [60, 14, 60], [0, 188, 0], 0xffc533]],
    'lf-lantern-string': [['paint', [160, 3, 3], [0, -8, 0], 0xa8683a], ['glow', [26, 30, 26], [-60, -26, 0], 0xe23b3b], ['glow', [26, 30, 26], [-30, -34, 0], 0xffc533], ['glow', [26, 30, 26], [0, -38, 0], 0xe23b3b], ['glow', [26, 30, 26], [30, -34, 0], 0xffc533], ['glow', [26, 30, 26], [60, -26, 0], 0xe23b3b]],
    'lf-lotus': [['glow', [100, 20, 100], [0, 10, 0], 0xff6fa3], ['paint', [110, 6, 110], [0, 3, 0], 0x4fae5a]],
    'lf-sky': [['glow', [40, 60, 40], [0, 30, 0], 0xffc533]],
    'lf-stall': [['paint', [110, 70, 80], [0, 35, 0], 0xa8683a], ['paint', [130, 24, 100], [0, 82, 0], 0xff6fa3], ['glow', [20, 20, 20], [0, 60, 40], 0xffc533]],
    'lf-drum': [['paint', [100, 14, 70], [0, 7, 0], 0x5b3626], ['paint', [90, 90, 50], [0, 60, 0], 0xe23b3b], ['paint', [100, 14, 70], [0, 115, 0], 0x5b3626]],
    'lf-tree-a': [['paint', [24, 90, 24], [0, 45, 0], 0x5b3626], ['paint', [110, 100, 110], [0, 140, 0], 0x4fae5a]],
    'lf-tree-b': [['paint', [20, 80, 20], [0, 40, 0], 0x5b3626], ['paint', [100, 90, 100], [0, 125, 0], 0xff6fa3]],
    'lf-bush': [['paint', [90, 60, 90], [0, 30, 0], 0x4fae5a], ['glow', [10, 10, 10], [10, 62, 10], 0xffc533]],
    'lf-lamp': [['paint', [8, 80, 8], [0, 40, 0], 0xa8683a], ['glow', [26, 30, 26], [0, 90, 0], 0xe23b3b]],
    'lf-wall': [['paint', [120, 40, 20], [0, 20, 0], 0xfff2d0], ['paint', [120, 10, 28], [0, 45, 0], 0x1f3a7a]],
    'lf-hill': [['paint', [700, 280, 500], [0, 140, 0], 0x2f62c9], ['glow', [20, 20, 4], [-120, 120, 250], 0xffc533], ['glow', [20, 20, 4], [100, 160, 240], 0xffc533]],
    // 整圈卡通風新增的零件（介面見 neon-common.md）
    'nm-steamer': [['paint', [200, 300, 200], [0, 150, 0], 0xffd21f], ['paint', [140, 100, 140], [0, 350, 0], 0xff3fa4], ['glow', [210, 12, 210], [0, 100, 0], 0x25dcff]],
    'nm-gacha': [['paint', [190, 240, 190], [0, 120, 0], 0xff3fa4], ['glow', [170, 170, 170], [0, 355, 0], 0x25dcff], ['paint', [60, 30, 60], [0, 440, 0], 0xffd21f]],
    'nm-tv': [['paint', [240, 360, 200], [0, 180, 0], 0x4a22a0], ['glow', [200, 200, 6], [0, 200, 101], 0x25dcff], ['paint', [6, 70, 6], [0, 395, 0], 0xffd21f]],
    'nm-shop-a': [['paint', [130, 110, 130], [0, 55, 0], 0xffd21f], ['glow', [70, 60, 4], [0, 60, 66], 0x25dcff], ['paint', [140, 20, 140], [0, 120, 0], 0xff3fa4]],
    'nm-shop-b': [['paint', [130, 140, 130], [0, 70, 0], 0xff3fa4], ['glow', [70, 60, 4], [0, 80, 66], 0xffd21f], ['paint', [140, 20, 140], [0, 150, 0], 0x25dcff]],
    'nm-arch': [['paint', [20, 190, 24], [-160, 65, 0], 0x4a22a0], ['paint', [20, 190, 24], [160, 65, 0], 0x4a22a0], ['glow', [340, 24, 24], [0, 150, 0], 0xff3fa4]],
    'nm-lamp': [['paint', [8, 70, 8], [0, 35, 0], 0x4a22a0], ['glow', [28, 28, 28], [0, 85, 0], 0xffd21f]],
    'nm-sky-a': [['paint', [200, 450, 100], [0, 225, 0], 0x2a1458], ['glow', [200, 10, 102], [0, 380, 0], 0x25dcff]],
    'nm-sky-b': [['paint', [200, 650, 100], [0, 325, 0], 0x2a1458], ['glow', [10, 650, 102], [60, 325, 0], 0xff3fa4]],
    'nm-sky-c': [['paint', [200, 850, 100], [0, 425, 0], 0x2a1458], ['glow', [200, 10, 102], [0, 700, 0], 0xffd21f]],
  };
  const at = '/games/kart/';
  const [THREE, { TRACKS }, scene3d, { createPost }, photo, models, hdri, engine, net, forged, loadout] = await Promise.all([
    import('/vendor/three/three.module.js'), import(`${at}tracks.js`), import(`${at}scene3d.js`),
    import(`${at}post.js`), import(`${at}photo-materials.js`), import(`${at}scenery-models.js`), import(`${at}hdri.js`),
    import(`${at}engine.js`), import(`${at}net.js`), import(`${at}forged.js`), import(`${at}loadout.js`),
  ]);
  if (!(await photo.loadPhotoTextures(level))) throw new Error('照片材質載不起來');
  // 和遊戲一樣先載場景模型、鑄造車身、人偶與天空照片，不然看到的是備用版
  await Promise.all([models.loadSceneryModels(), forged.loadForged(level), models.loadPilotModels(), hdri.loadHdri(level)]);
  const t = TRACKS.find((x) => x.id === track);
  if (!t) throw new Error(`沒有這條賽道：${track}`);
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  canvas.style.cssText = 'position:fixed;inset:0';
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(1280, 720, false);
  renderer.info.autoReset = false;
  scene3d.setupRenderer(THREE, renderer, t, level);
  const players = [{ id: 1, name: 'P1', color: '#d94f3a', loadout: { ...loadout.DEFAULT_LOADOUT } }];
  const race = engine.createRace({ track: t, players, seed: 1 });
  race.phase = 'race';
  if (off) {
    (await import(`${at}night-market.js`)).useKitSource(() => null);
  } else if (stub) {
    const [{ useKitSource }, { mergeParts }] = await Promise.all([import(`${at}night-market.js`), import(`${at}models.js`)]);
    useKitSource((T, fine, name) => {
      // 真模型有的零件用真的（天際線沒有 -low 版，手機也用同一個）
      if (!allStub) {
        const real = (fine && models.sceneryKit(T, name)) || models.sceneryKit(T, `${name}-low`) || (name.startsWith('nm-sky') ? models.sceneryKit(T, name) : null);
        if (real) return real;
      }
      const parts = BOXES[name];
      if (!parts) return null;
      if (parts === 'arrow') {
        // 佔位的胖箭頭：一個箭頭形狀擠出來，箭尖朝 +x、厚度沿 z
        const sh = new T.Shape();
        sh.moveTo(70, 0); sh.lineTo(10, 55); sh.lineTo(10, 22); sh.lineTo(-70, 22); sh.lineTo(-70, -22); sh.lineTo(10, -22); sh.lineTo(10, -55); sh.closePath();
        const g = new T.ExtrudeGeometry(sh, { depth: 14, bevelEnabled: false }).translate(0, 0, -7);
        return { geometries: () => ({ glow: mergeParts(T, [{ geo: g, color: 0xffd21f }]) }) };
      }
      const out = {};
      for (const key of ['paint', 'glow']) {
        const list = parts.filter((b) => b[0] === key).map(([, [w, h, d], at3, color]) => ({ geo: new T.BoxGeometry(w, h, d), at: at3, color }));
        if (list.length) out[key] = mergeParts(T, list);
      }
      return { geometries: () => out };
    });
  }
  const world = scene3d.createKartScene(THREE, { track: t, players, quality: level });
  world.setupHdri?.(renderer);
  world.hideLabel?.(1);
  // --hide=名稱,名稱：把這些名字的網格藏起來（找畫面上多出來的東西）
  world.scene.traverse((o) => { if (hide.includes(o.name)) o.visible = false; });
  if (hide.includes('SHADERS')) world.scene.traverse((o) => { if (o.isMesh && o.material?.isShaderMaterial) o.visible = false; });
  world.scene.traverse((o) => { if (hide.includes('SHADOWOFF') && o.name === 'nm-body') o.receiveShadow = false; });
  const post = createPost(THREE, renderer, { quality: level, track: t, scene: world.scene, sky: world.sky });
  const cam = scene3d.createChaseCamera(THREE, 68);
  cam.aspect = 16 / 9;
  cam.updateProjectionMatrix();
  const lens = scene3d.cameraFor(race.cc);
  const kart = race.karts[0];
  const speed = 330; // 世界單位每秒，鏡頭收斂只看距離與時間，抓接近實際巡航的速度
  const dt = t.spacing / speed;
  let clock = 0;
  const step = (i) => {
    const p = t.pts[((i % t.n) + t.n) % t.n];
    Object.assign(kart, { x: p.x, y: p.y, z: p.z, angle: p.angle, moveAngle: p.angle, speed, hop: 0 });
    const view = net.viewFromRace(race);
    clock += dt;
    world.update(view, clock);
    scene3d.updateChaseCamera(cam, view.karts[0], dt, { groundAt: world.groundAt, ...lens.view });
  };
  window.__ride = (p) => {
    cam.userData.yaw = null;
    cam.userData.lift = null;
    for (let i = p - 60; i <= p; i++) step(i);
    if (aerial.length === 2) {
      // 俯看：鏡頭抬到車子後上方，看向車子
      const q = t.pts[p % t.n];
      cam.position.set(q.x - Math.cos(q.angle) * aerial[1], q.z + aerial[0], q.y - Math.sin(q.angle) * aerial[1]);
      cam.lookAt(q.x + Math.cos(q.angle) * 200, q.z, q.y + Math.sin(q.angle) * 200);
      cam.updateMatrixWorld(true);
    }
    // 畫兩次：第一次先把後製用的畫面填起來；數字取第二次
    post.render(world.scene, cam, { x: 0, y: 0, w: 1280, h: 720, speed: 0.35 });
    renderer.info.reset();
    post.render(world.scene, cam, { x: 0, y: 0, w: 1280, h: 720, speed: 0.35 });
    const { triangles, calls } = renderer.info.render;
    // --calls：列出視錐裡的網格，依名稱統計（找哪裡的繪圖呼叫多）
    let names = null;
    if (listCalls) {
      names = {};
      const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      world.scene.traverseVisible((o) => {
        if (!o.isMesh && !o.isPoints && !o.isLine) return;
        if (o.frustumCulled && !frustum.intersectsObject(o)) return;
        const key = o.name || `(${o.material?.name || o.geometry?.type})`;
        const tris = ((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
        const [c, t] = names[key] ?? [0, 0];
        names[key] = [c + 1, t + tris];
      });
    }
    let hit = null;
    if (pick.length === 2) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((pick[0] / 1280) * 2 - 1, 1 - (pick[1] / 720) * 2), cam);
      hit = ray.intersectObjects(world.scene.children, true).slice(0, 8).map((h) => `${h.face ? ['a', 'b', 'c'].map((k) => [0, 1, 2].map((c) => Math.round(h.object.geometry.attributes.position.array[h.face[k] * 3 + c])).join(',')).join(' ') : ''} `+`${h.object.name || h.object.type}[${h.object.geometry?.type}|${h.object.material?.type}|${h.object.parent?.name}|${Math.round(h.point.x)},${Math.round(h.point.y)},${Math.round(h.point.z)}]@${Math.round(h.distance)}`).join(' > ');
    }
    return { triangles, calls, names, hit };
  };
  window.done = true;
}, [id, quality, stub, allStub, Boolean(flags.calls), Boolean(flags.off), (flags.hide ?? '').split(',').filter(Boolean), (flags.pick ?? '').split(',').filter(Boolean).map(Number), (flags.aerial ?? '').split(',').filter(Boolean).map(Number)]);
await page.waitForFunction(() => window.done, null, { timeout: 300_000 });

for (const p of points) {
  const stats = await page.evaluate((pt) => window.__ride(pt), p);
  await page.screenshot({ timeout: 180_000, path: nameOf(p), type: nameOf(p).endsWith('.png') ? 'png' : 'jpeg', ...(nameOf(p).endsWith('.png') ? {} : { quality: 90 }) });
  console.log(`${id} ${quality} 取樣點 ${p} → ${nameOf(p)}　三角形 ${stats.triangles}　繪圖呼叫 ${stats.calls}`);
  if (stats.hit) console.log(`  --pick 打到：${stats.hit}`);
  if (stats.names) console.log(Object.entries(stats.names).sort((a, b) => b[1][1] - a[1][1]).slice(0, 40).map(([k, [c, t]]) => `${k}×${c}(${Math.round(t / 1000)}k)`).join('　'));
}
await browser.close();
await app.stop();
