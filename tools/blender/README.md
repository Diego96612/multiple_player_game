# 建模工具（tools/blender）

車身、輪圈、引擎、海灣環道、天燈山城和森林S彎的建築，以及五條賽道的招牌（大門、龍門架、看板架和字牌）用 Blender 在背景建模，輸出成遊戲直接載入的二進位檔。招牌文字不使用字型檔，每個字的筆畫定在 `strokes.py`。模型檔已經放在 repo 裡，**只有改造型或改招牌文字時才需要重跑**。

```bash
npm run forge              # 全部重建（約 2 分鐘）
npm run forge -- --scene=lantern   # 只重建一個場景（bay、signs、lantern、valley、trees、citysigns、neon，可用逗號隔開），不動車子
node tools/blender/stroke-data.js  # 只重新產生畫布用的筆畫資料 public/games/kart/strokes-data.js（不需要 Blender）
npm run forge f458 nsx     # 只重建指定的車身時，其他車身不會保留，發布前請跑全部
node tools/blender/preview.js out.png            # 五台車總覽（用遊戲本身的材質）
node tools/blender/preview.js out.png high f458  # 單車特寫
node tools/blender/preview.js out.png high parts # 六種輪圈、六種引擎
node tools/blender/preview-scene.js public/games/kart/models/lantern.bin out.png temple:440:50 oldhouse1:210:48:30:0.2:6a4630   # 場景模型
node tools/blender/preview-glyphs.js out.png 牙科診所眼鏡   # 招牌字筆畫檢查圖：右邊放同樣大小的對照字，最下面一排縮到 24px 看遠處；GLYPH_CELL=300 放大，不給字就畫全部，缺字會標紅框
node tools/blender/preview-scene.js out.json out.png sign-u0:100:28:0:0 sign-l0:78:4.5:0:0   # 招牌正面：直式看的高度 28、距離 100 才會整塊入鏡
node tools/blender/shot-track.js out lantern '[["temple",0,170,20,60,45],["road",30,34,10]]'   # 遊戲內實景，兼看面數
```

需要 Blender 5.2 以上。沒有安裝 Blender 的 Linux 主機，可以用 uv 裝官方的 `bpy` 模組（Python 3.13，`uv pip install bpy==5.2.6`），再寫一支轉接腳本當 `BLENDER`：載入出廠設定後，執行 `--python` 指定的檔案。Windows 會自動找 `C:\Program Files\Blender Foundation\`，其他位置用環境變數 `BLENDER` 指定。`preview.js` 預設用 Edge，可用 `BROWSER_CHANNEL` 換。

## 流程

1. `dump.js`：把 `car-bodies.js`、`car-wheels.js`、`car-engines.js` 的尺寸匯出成 JSON。
2. `cars.py`：切面放樣成一片曲面，零件用布林接上，燈和進氣口挖出燈殼、凹槽，再倒角、算法線與遮蔽。
3. `parts.py`：輪圈（桶身、外唇、輻條、輪轂融成一塊）與引擎。
4. `strokes.py`：約 220 個字（中文、A–Z、0–9、`·`、`.`）的筆畫（中心線），部件共用（宀、言旁、金旁、飠、足旁、亻、扌……），每個字自己定義，不使用任何字型檔。用到新字要先在這裡補筆畫，否則會報錯說缺哪個字。
5. `lettering.py`：照 `strokes.py` 的筆畫，在 Blender 裡做成立體筆刷或霓虹燈管。
6. `signs.py`：五條賽道的大門、龍門架（含橫幅字）、看板架，以及一個字一塊的字牌。海灣是彩色衝浪板、森林是圓木切片、天燈山城是紅燈籠、裂谷是粗木板烙印字、霓虹是圓形燈牌。字牌樣式是自己設計的；大門和架子的外形參考實景照片，照片沒有放進專案。文字內容來自 `public/games/kart/sign-text.js`，尺寸由 `forge.js` 依賽道算出；共用工具在 `scene_common.py`。
7. `bay.py`：海灣的房子三款、小店、陽傘、碼頭、燈塔、修道院，尺寸對齊 `buildings.js`，遮蔽陰影烘進頂點色，打包成 `models/bay.bin`。
8. `lantern.py`：天燈山城的老街房屋三款、寺廟、寶塔、涼亭、石燈籠、燈籠柱，打包成 `models/lantern.bin`。翹角瓦頂 `curved_roof`、燕尾脊 `swallow_ridge`、格子窗 `lattice` 都在這支。
9. `valley.py`：裂谷峭壁的礦場、營地、吊橋和天然石拱，大多做成可重複擺放的模組，打包成 `models/valley.bin`。石拱只烘陰影，岩層顏色在遊戲端依高度上色，才接得上旁邊的岩壁。
10. `trees.py`：森林S彎的小木屋三款（圓木屋、板條牆林務站含「森林小屋」刻字牌、兩層林務站）、瞭望樹屋、圓頂帳篷、水車磨坊與水車、木棧道模組（長 20，兩款交錯）、吊橋塔 `bridgetower-trees`，打包成 `models/trees.bin`。橋塔的塔柱位置由 forge 傳進來的 `sizes.json`（`foot`）算；建築位置與樹的避讓共用 `public/games/kart/sites.js`。
11. `citysigns.py`：霓虹高架的立體招牌，打包成 `models/citysigns.bin`。直式 10×56（上下留 8%、最上面一個行業小圖案、字平均分布）、橫式 48×9（字高占板高 76%、左邊圖案、字距撐到板寬約 78%、字少的加小副標）、停車場 20×20、飯店屋頂大字 100×22，四種做法輪流用（壓克力燈箱、立體發光字、霓虹燈管、跑馬燈泡），每塊 3,000 面以內；音樂廳與捷運站名牌的筆畫接頭加圓頭。字和圖案都用筆畫自己擠成實心筆畫或方形斷面燈管。`stroke-data.js` 把用到的字匯出成 `public/games/kart/strokes-data.js` 給畫布（LED 廣告、平面版招牌）用。
12. `neon.py`：霓虹高架的地標：摩天輪（輪圈、腳架、吊艙分開，遊戲裡會轉）、音樂廳、電視塔、捷運站、墩柱、軌道梁、列車，打包成 `models/neon.bin`。
13. `forge.js`：串起上面所有步驟，用 `write.js` 打包成 `public/games/kart/models/cars.bin`（精細版）與 `cars-low.bin`（手機版）；場景的 `signs.bin`、`bay.bin`、`lantern.bin` 再用 gzip 壓過。

試做時只建幾個模型：設環境變數 `KART_ONLY=temple,pagoda`，再直接用 Blender 跑那支 `.py`，幾秒就好。

材質編號表在 `public/games/kart/forged.js`，顏色對應在 `materials.js`。
