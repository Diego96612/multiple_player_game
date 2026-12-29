# 建模工具（tools/blender）

車身、輪圈、引擎、海灣環道、天燈山城和森林S彎的建築，以及五條賽道的招牌（大門、龍門架、看板架和字牌）用 Blender 在背景建模，輸出成遊戲直接載入的二進位檔。招牌文字不使用字型檔，每個字的筆畫定在 `strokes.py`。模型檔已經放在 repo 裡，**只有改造型或改招牌文字時才需要重跑**。

```bash
npm run forge              # 全部重建（約 2 分鐘）
npm run forge -- --scene=lantern   # 只重建一個場景（bay、coast、signs、lantern、valley、canyon、trees、citysigns、neon、cityfront，可用逗號隔開），不動車子
npm run forge -- --scene=lantern   # 只重建一個場景（bay、signs、lantern、valley、canyon、trees、grove、citysigns、neon，可用逗號隔開），不動車子
npm run forge -- --scene=lantern   # 只重建一個場景（bay、coast、signs、lantern、valley、canyon、trees、citysigns、neon，可用逗號隔開），不動車子
npm run forge -- --cars    # 只重建車子、輪子和引擎，不動場景模型
node tools/blender/stroke-data.js  # 只重新產生畫布用的筆畫資料 public/games/kart/strokes-data.js（不需要 Blender）
npm run forge f458 nsx     # 只重建指定的車身時，其他車身不會保留，發布前請跑全部
node tools/blender/preview.js out.png            # 五台車總覽（用遊戲本身的材質）
node tools/blender/preview.js out.png high f458  # 單車特寫
node tools/blender/preview.js out.png high parts # 六種輪圈、六種引擎
node tools/blender/preview.js out.png high wheels        # 六種輪子特寫（斜前方，用鍛造輪胎）；wheels-back 看背面的碟盤，wheels-front 正面
node tools/blender/preview.js out.png high wheels:rally  # 只看一款輪子，整張圖
node tools/blender/preview.js out.png high engines       # 六種引擎特寫
node tools/blender/preview-scene.js public/games/kart/models/lantern.bin out.png temple:440:50 oldhouse1:210:48:30:0.2:6a4630   # 場景模型
node tools/blender/preview-glyphs.js out.png 牙科診所眼鏡   # 招牌字筆畫檢查圖：右邊放同樣大小的對照字，最下面一排縮到 24px 看遠處；GLYPH_CELL=300 放大，不給字就畫全部，缺字會標紅框
node tools/blender/preview-scene.js out.json out.png sign-u0:100:28:0:0 sign-l0:78:4.5:0:0   # 招牌正面：直式看的高度 28、距離 100 才會整塊入鏡
node tools/blender/shot-track.js out lantern '[["temple",0,170,20,60,45],["road",30,34,10]]'   # 遊戲內實景，兼看面數
```

需要 Blender 5.2 以上。沒有安裝 Blender 的 Linux 主機，可以用 uv 裝官方的 `bpy` 模組（Python 3.13，`uv pip install bpy==5.2.6`），再寫一支轉接腳本當 `BLENDER`：載入出廠設定後，執行 `--python` 指定的檔案。Windows 會自動找 `C:\Program Files\Blender Foundation\`，其他位置用環境變數 `BLENDER` 指定。`preview.js` 預設用 Edge，可用 `BROWSER_CHANNEL` 換。

## 流程

1. `dump.js`：把 `car-bodies.js`、`car-wheels.js`、`car-engines.js` 的尺寸匯出成 JSON。
2. `cars.py`：切面放樣成一片曲面，零件用布林接上，燈和進氣口挖出燈殼、凹槽，再倒角、算法線與遮蔽。
3. `parts.py`：輪圈、碟盤、輪胎與引擎。
   - 輪圈：外唇 64 段，唇內壁有三層車削階梯；每支輻條在 Python 裡直接產生規則四邊形網格（圓角梯形斷面、沿長度 9～14 段，法線由斷面算出，不做布林、倒角或簡化），兩端埋進輪轂和筒壁、圓滑變寬，正面有一道柔和的稜線；螺帽、氣嘴、配重塊各自是獨立的小零件；六款是五組雙輻 Y 形、單螺帽中鎖、渦輪葉片、十根 V 形細輻、越野六輻＋鎖胎環螺絲、甩尾深唇五輻。根部互相重疊的 Y 形和 V 形輻條不做布林（布林會把重疊處切碎），各自是封閉實體。螺帽、氣嘴、配重塊一起做；後面的打孔通風碟盤（`rim-*` 網格的一部分）剛好包住 `car-wheels.js` 那片碟盤。
   - 輪胎 `tyre-*`（精細版遊戲裡用這個，手機版還是 `car-wheels.js` 的簡化輪子）：不經過 Blender 的法線平均，直接產生規則的「斷面×圓周」四邊形網格（一圈 64 格），法線由斷面解析算出，胎壁完全平滑、只有一道同心細紋；花紋是整格往內推（街胎、雨胎、甩尾胎的斜溝則是胎面 96 格、經線依寬度位置偏移，每隔一條經線往內推，一圈 48 道連續斜線），溝壁另外做成獨立頂點的牆面，溝邊是硬的、排列整齊（街胎三條不對稱直溝＋肩部細縫、光頭胎完全平滑、鍛造款半熱熔大塊、雨胎 V 形導水溝、甩尾款斜溝）；越野胎是平滑胎體加上根部外擴、頂面倒角的胎塊（中央人字交錯、胎肩方塊延伸到胎壁）。半徑和 `WHEEL.r` 一樣，碰撞與離地高度不變。卡鉗在 `car-wheels.js` 的 `calipers`（弧形本體、兩道補強肋、六活塞、油管，固定在車身上不跟著轉）。
   - 引擎：照 `car-engines.js` 的零件融成鑄件，再補氣門蓋散熱肋、螺栓凸台、加油蓋、管夾、隔熱層、撐桿車削接頭、渦輪漸縮螺旋蝸殼、八喉（V10 是十喉）喇叭口濾網、馬達散熱環和高壓線接頭。引擎代表色用縐紋烤漆（材質 17 `wrinkle`）。
   - 面數上限：每顆輪子（胎＋圈＋碟）9,000、引擎 16,000；超過就不倒角，不做事後簡化（簡化會壓出三角形陰影）。
   - 磨損（頂點的第三格）：只記在夠銳利的凸稜上，車身另外加上側裙下緣、進氣口下緣；著色器只讓它近看時出現細細一道磨亮。
4. `strokes.py`：約 220 個字（中文、A–Z、0–9、`·`、`.`）的筆畫（中心線），部件共用（宀、言旁、金旁、飠、足旁、亻、扌……），每個字自己定義，不使用任何字型檔。用到新字要先在這裡補筆畫，否則會報錯說缺哪個字。
5. `lettering.py`：照 `strokes.py` 的筆畫，在 Blender 裡做成立體筆刷或霓虹燈管。
6. `signs.py`：五條賽道的大門、龍門架（含橫幅字）、看板架，以及一個字一塊的字牌。海灣是彩色衝浪板、森林是圓木切片、天燈山城是紅燈籠、裂谷是粗木板烙印字、霓虹是圓形燈牌。字牌樣式是自己設計的；大門和架子的外形參考實景照片，照片沒有放進專案。文字內容來自 `public/games/kart/sign-text.js`，尺寸由 `forge.js` 依賽道算出；共用工具在 `scene_common.py`。
7. `bay.py`：海灣的房子三款、小店、陽傘、碼頭、燈塔、修道院，尺寸對齊 `buildings.js`，遮蔽陰影烘進頂點色，打包成 `models/bay.bin`。
8. `lantern.py`：天燈山城的老街房屋三款、寺廟、寶塔、涼亭、石燈籠、燈籠柱，打包成 `models/lantern.bin`。翹角瓦頂 `curved_roof`、燕尾脊 `swallow_ridge`、格子窗 `lattice` 都在這支。
9. `valley.py`：裂谷峭壁的礦場、營地、吊橋和天然石拱，大多做成可重複擺放的模組，打包成 `models/valley.bin`。石拱只烘陰影，岩層顏色在遊戲端依高度上色，才接得上旁邊的岩壁。
10. `canyon.py`：裂谷峭壁的岩體，打包成 `models/canyon.bin`。遠景平頂台地四種（頂面水平、側面垂直斷崖、下方緩坡）、沿路重複的崖壁段三種（上半斷崖加垂直裂縫與扶壁、下半四階岩階、崖腳一小段碎石坡）、橘黃岩柱三種。崖壁段沿本地 x 延伸、正面朝 +z，原點在崖腳；分成 rock、ledge、scree 三個材質鍵，遊戲端（`valley-scape.js`）各自貼上照片材質，所以這裡只烘遮蔽、顏色一律是白的。
11. `trees.py`：森林S彎的小木屋三款（圓木屋、板條牆林務站含「森林小屋」刻字牌、兩層林務站）、瞭望樹屋、圓頂帳篷、水車磨坊與水車、木棧道模組（長 20，兩款交錯）、吊橋塔 `bridgetower-trees`，打包成 `models/trees.bin`。橋塔的塔柱位置由 forge 傳進來的 `sizes.json`（`foot`）算；建築位置與樹的避讓共用 `public/games/kart/sites.js`。
11a. `grove.py`：森林S彎的林地，打包成 `models/grove.bin`：蕨類、倒木兩款、長苔石頭兩款、溪邊墊腳石兩款，都是本來就該渾圓的石頭與木頭，`blob()` 用夠多段數加兩層噪聲做出連續的圓潤起伏。針葉、闊葉樹、灌木**不在這支裡**——試過用 Blender 的噪聲變形多面體做樹冠，審圖覺得像一塊塊有稜角的疙瘩，退回改用 `public/games/kart/plants.js` 既有的卡片式植物（真正的小葉簇卡片，alpha 裁切，貼 Canvas 畫的葉子剪影）；樹幹、石頭、苔蘚改貼 Poly Haven 的照片材質（三向投影，`public/games/kart/photo-triplanar.js` 的 `photoDual()`，模型不用處理 UV）。
12. `citysigns.py`：霓虹高架的立體招牌，打包成 `models/citysigns.bin`。直式 10×56（上下留 8%、最上面一個行業小圖案、字平均分布）、橫式 48×9（字高占板高 76%、左邊圖案、字距撐到板寬約 78%、字少的加小副標）、停車場 20×20、飯店屋頂大字 100×22，四種做法輪流用（壓克力燈箱、立體發光字、霓虹燈管、跑馬燈泡），每塊 3,000 面以內；音樂廳與捷運站名牌的筆畫接頭加圓頭。字和圖案都用筆畫自己擠成實心筆畫或方形斷面燈管。`stroke-data.js` 把用到的字匯出成 `public/games/kart/strokes-data.js` 給畫布（LED 廣告、平面版招牌）用。
13. `neon.py`：霓虹高架的地標：摩天輪（輪圈、腳架、吊艙分開，遊戲裡會轉）、音樂廳、電視塔、捷運站、墩柱、軌道梁、列車，打包成 `models/neon.bin`。
14. `forge.js`：串起上面所有步驟，用 `write.js` 打包成 `public/games/kart/models/cars.bin`（精細版）與 `cars-low.bin`（手機版）；場景的 `signs.bin`、`bay.bin`、`lantern.bin` 再用 gzip 壓過。
11. `coast.py`：海灣環道的海岸地景本體，打包成 `models/coast.bin`。海岬三種（名目半徑 100、水面以上高 100：水面下一圈礁盤、水線上一圈被浪打過的矮岩岸、上半部是長草的土坡）、遠處的小島三種（同一套做法、面數只有三分之一，手機畫質也拿它當海岬用）、沙灘礁石群三種、漂流木兩種。材質鍵 rock 由遊戲端（`bay-scape.js`）貼海岸岩石的照片材質，所以只烘遮蔽、顏色是白的；canopy（土坡表面）與 wood（漂流木）用頂點色。樹冠（闊葉樹叢、矮灌叢、棕櫚）原本在這裡用 `blob()` 疊多面體，審圖退回後改成遊戲端用 `plants.js` 的卡片式植物種在土坡上（見 `bay-scape.js` 的 `buildIslandCanopy`／`buildFarCanopy`），這裡不再放任何樹冠幾何。
12. `trees.py`：森林S彎的小木屋三款（圓木屋、板條牆林務站含「森林小屋」刻字牌、兩層林務站）、瞭望樹屋、圓頂帳篷、水車磨坊與水車、木棧道模組（長 20，兩款交錯）、吊橋塔 `bridgetower-trees`，打包成 `models/trees.bin`。橋塔的塔柱位置由 forge 傳進來的 `sizes.json`（`foot`）算；建築位置與樹的避讓共用 `public/games/kart/sites.js`。
13. `citysigns.py`：霓虹高架的立體招牌，打包成 `models/citysigns.bin`。直式 10×56（上下留 8%、最上面一個行業小圖案、字平均分布）、橫式 48×9（字高占板高 76%、左邊圖案、字距撐到板寬約 78%、字少的加小副標）、停車場 20×20、飯店屋頂大字 100×22，四種做法輪流用（壓克力燈箱、立體發光字、霓虹燈管、跑馬燈泡），每塊 3,000 面以內；音樂廳與捷運站名牌的筆畫接頭加圓頭。字和圖案都用筆畫自己擠成實心筆畫或方形斷面燈管。`stroke-data.js` 把用到的字匯出成 `public/games/kart/strokes-data.js` 給畫布（LED 廣告、平面版招牌）用。
14. `neon.py`：霓虹高架的地標：摩天輪（輪圈、腳架、吊艙分開，遊戲裡會轉）、音樂廳、電視塔、捷運站、墩柱、軌道梁、列車，打包成 `models/neon.bin`。
15. `cityfront.py`：霓虹高架近路大樓的外牆細部，打包成 `models/cityfront.bin`。陽台（懸挑樓板、滴水線、兩側牆垛、混凝土矮牆與壓頂、鋁製方管欄杆、角撐、落水管、落地門框、花台）、鐵窗（外凸方管籠子、窗台、斜撐、窗框料）、冷氣室外機（鈑金機殼、橫向百葉、圓形風扇護網、L 型角鋼牆架、保溫冷媒管）、曬衣架（出挑臂、晾衣桿、幾件有垂墜的衣服）、屋頂水塔（不鏽鋼桶、環箍、弧形頂蓋與人孔、四支角鋼腳與斜撐、爬梯、進出水管）。原點在構件貼牆處的底部，牆面在 z = 0、+z 朝街、x 沿著牆；陽台、鐵窗、曬衣架會在遊戲裡照開間寬度沿 x 微幅縮放（名目寬度寫在 `NOMINAL`），所以細長的直桿一律沿 y 或 z 擺。每個都在 1,500 面以內，遊戲端（`city-buildings.js`）只給離賽道最近的那幾個用。

16. `forge.js`：串起上面所有步驟，用 `write.js` 打包成 `public/games/kart/models/cars.bin`（精細版）與 `cars-low.bin`（手機版）；場景的 `signs.bin`、`bay.bin`、`coast.bin`、`lantern.bin` 再用 gzip 壓過。

17. `pilots.py`：西遊記師徒四人的賽車手人偶，打包成 `models/pilots.bin`（`--scene=pilots`；`PILOTS=monkey` 只重建一個角色，其他沿用系統暫存資料夾的 `kart-pilots-cache`，交件前要不設 `PILOTS` 完整建一次，約 5 到 10 分鐘）。零件表、樞紐點、面數表都在檔頭。做法是隱函數雕塑（橢球、錐管、毛束平滑聯集）→ surface nets → 減面，法線取隱函數梯度；五官、衣領、虎紋是貼著曲面的有厚度貼片。細節的做法：
    - 拳頭 `fist_sdf()`：四根各自分開、從手背外側繞過方向盤彎到內側的手指（指與指用硬聯集，接縫就是凹線），指根有指節鼓包，拇指貼在內側上方；細凹線要用 `sculpted(..., ne=0.06)` 縮小取法線的距離，否則凹線會被抹平。手機版只留手掌、一排指節和拇指的大形。
    - 悟空的毛流 `fur_shingles(..., sharp=True)`：一撮撮細長、根部最粗、尖端收細的毛片，彼此只輕輕融合，撮與撮之間留刻痕。綁腿 `wrapped_shins()` 是沿螺旋一圈圈墊高的布條，外面交叉綁兩條細繩；布靴是黑色鞋面、白色厚底、鞋面中縫、靴筒口滾邊。尾巴往左（-z）甩成 S 形，在頭的高度擺在後腦左邊，不擋頭，也和金箍棒錯開。
    - 念珠用 `bead()`：經緯球加上球心往外的法線，段數少也是圓的。
    - 手機版的頭是經緯球沿半徑投影到隱函數表面（`wrap()`），`relax` 只把比鄰居凸出的頂點往回收，鼻子不會變成鳥嘴；手機版的遮蔽比精細版淡，大三角形內插時才不會一塊塊。
    - 面數上限：精細版每個角色 14,000、手機版 1,600（兩組眼睛都算），`pilots.bin` 1.5 MB，`scenery-models.test.js` 會檢查；`kart-models.test.js` 另外檢查手機版 1,500，所以實際壓在 1,500 以內。

試做時只建幾個模型：設環境變數 `KART_ONLY=temple,pagoda`，再直接用 Blender 跑那支 `.py`，幾秒就好。

材質編號表在 `public/games/kart/forged.js`，顏色對應在 `materials.js`。
