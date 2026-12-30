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
node tools/blender/shot-track.js out bay '[["houses:villa1",0,95,0,22,26],["roadview","houses:villa1",0,40,14,22]]'   # 指定房子款式；roadview 是玩家在路上看到的樣子
node tools/shot-post.mjs out.png bay high 0 0 houses:villa0   # 有後製（最接近玩家看到的），從最近的路面看那一棟
node tools/shot-post.mjs out.png neon high 0 0 streets:street1   # 霓虹的街屋（streets:street0～3）；大樓模組是 tower-parts:tbay、tower-parts:machine……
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
7. `bay.py`：海灣的白牆屋三款（villa0 拱形門廊＋鑄鐵弧形陽台的兩層四坡頂、villa1 一樓勾縫配木捲簾的三層方樓、villa2 人字頂加彎曲實心外梯）與海邊小店（架高木平台、深色木店面、波浪垂邊條紋布棚）用 `house_kit.py` 重畫，陽傘、碼頭、燈塔、修道院沿用舊做法；佔地範圍、門面方向、主色與輔色對齊舊版。精緻版打包成 `models/bay.bin`，`-low` 版另外打包成 `models/bay-low.bin`。
8. `lantern.py`：天燈山城的老街房屋三款、寺廟、寶塔、涼亭用 `house_kit.py` 重畫（精緻版進 `models/lantern.bin`、`-low` 版進 `models/lantern-low.bin`），石燈籠、燈籠柱沿用舊流程（只把折角改成 24 段）。
   - oldhouse0 閩南式紅磚老屋（橘紅筒瓦、白灰燕尾脊、步口廊舊木柱、舊木格扇門、石框直櫺窗、右邊山牆朝街的護龍、「小吃」招牌）；oldhouse1 灰瓦長苔白牆茶樓（一樓整排深紅格扇門、樓上挑出、綠色花磚窗、深紅木窗扇往外推、灰瓦腰簷、屋脊兩端上捲、「茶樓」招牌）；oldhouse2 山腳三戶窄高街屋（高度、牆色、窗板顏色都不同，每層深出挑木陽台、木欄杆、花盆、晾衣，山牆朝街、木托架撐著深出簷、「芋圓」招牌）。
   - temple：三層石台基（一塊塊花崗石）、石階與御路浮雕、望柱蓮苞石欄杆、石獅與龍柱（雕塑式隱函數，見下面）、香爐；斗拱 `bracket()`、彩繪額枋 `painted_beam()`、鎏金雀替 `queti()`、朱漆門與門釘 `temple_door()`、石雕圓窗；重簷歇山 `poly_roof()` 鋪橘紅筒瓦、燕尾脊上一對龍與火焰寶珠 `temple_ridge()`。pagoda：七層八角、每面石框拱窗、角柱與斗拱、綠琉璃翹角簷與欄杆。pavilion：六角、朱漆柱、彩繪額枋、掛落、美人靠、綠琉璃攢尖頂。
   - 自己的工具（不在 house_kit 裡，因為只有這張地圖用）：`Gable`／`gable_roof_l()` 凹曲人字頂（屋脊與簷口兩端微翹，`gable_fill()` 照屋面曲線補山牆）、`pent_roof()` 腰簷、`lay_tiles()` 在曲面上鋪筒瓦（瓦當與筒瓦同寬、瓦當間的滴水、苔）、`eave_under()` 簷下與椽頭、`swallow_tail()` 燕尾、`lattice_door()`／`bar_window()`／`casement()`／`flower_brick_window()`／`french_door()` 門窗、`timber_balcony()` 木陽台、`blob()` metaball 雕塑（屋脊上的龍、御路浮雕）、`lion_sdf()`／`dragon_sdf()` 雕塑式隱函數（借用 `pilots.py` 的 `ellipsoid`、`cone`、`chain`、`torus`、`blend`、`carve`、`sculpt`，那支檔案沒有改；`rbox` 圓角方塊、`curl` 螺髮、`bounded` 讓小零件只在附近才計算）、`inset_edge()` 封簷板往屋內收、`interior()` 窗後的室內、`glyphs()` 把 `lettering.py` 的筆畫字搬進 house_kit 的零件表、`red_lantern()` 24 段有竹骨稜線的燈籠。
   - 材質：白灰牆 `wall`、石作 `ashlar`、灰瓦 `roof`（`greytile` 槽位）、舊木 `timber`、油漆木作 `paint`、鎏金 `iron` 走 `house-materials.js` 的 `HOUSE_LOOKS.lantern`；紅磚 `brick`、橘紅陶瓦 `oldtile`、粗石 `stone` 交回 `lantern-scape.js` 的牆面鉤子；寶塔與涼亭的綠瓦是程式材質 `tile`（顏色就是頂點色）。照片材質的頂點色一律是中性淺色加逐片色差。簷下用油漆木作，不貼木紋照片（近看會一粒粒白點）。
   - 面數：老街房屋每棟 24,000 以內、-low 500～900；廟、塔、涼亭各 90,000 以內（-low 給手機，12,000 以內）。遊戲端精緻版棟數是 `themes.js` 的 `FINE_OLDHOUSES`。試做只建一棟：`KART_ONLY=oldhouse1 npm run forge -- --scene=lantern`；`LANTERN_TEST=1 KART_ONLY=liontest`（或 `dragontest`）只建一隻石獅（或一根龍柱）。
   - 石獅：蹲坐、厚胸、大而方的頭、張口露齒（獠牙、門牙、舌頭）、凸眼粗眉扁鼻、頭頂頭後與頸後一排排螺髮、項圈鈴鐺、一爪踩繡球一爪護小獅、背脊與腿的肌肉。龍柱：龍身由細尾到粗腹再收到頸、一圈圈鱗甲刻溝、背上一排圓鰭、四腳三爪抓柱、龍頭有角鬚凸眼張口獠牙、柱上淺浮雕的雲；前廊只有中門兩側一對龍柱（左右盤的方向相反，各約 5,800 面）。整座廟建一次約 75 秒。
   - 封簷板（連簷）一律用 `inset_edge()` 收進簷口線後面、頂面壓在屋面板下：瓦當與滴水掛在簷口線前面，放在簷口線上的話滴水會從板子裡穿出來。門窗石框的內緣比挖洞多蓋 0.15，不然切面和框共面會閃成鋸齒。
9. `valley.py`：裂谷峭壁的礦場（坑口、卸礦平台、井架、鐵軌、木棧台木架）、營地（帆布帳、營地雜物）、吊橋（原木塔、橋板）和天然石拱，大多做成可重複擺放的模組，打包成 `models/valley.bin`，礦場、營地、吊橋這幾款（以及礦車、營火、長椅、獨木舟）另外有手機與中低畫質用的 `-low` 版，打包成 `models/valley-low.bin`。石拱只烘陰影，岩層顏色在遊戲端依高度上色，才接得上旁邊的岩壁。做法（建在 `house_kit.py` 之上，只在 `valley.py` 裡另外寫了這張地圖要用的工具，沒有動共用的檔案）：
    - 木料：`beam()` 是鋸過的舊方木（八邊形斷面倒角、手鋸的微彎與微扭、沿長度切段，兩端有年輪切口）；`log()` 是原木（圓周 16 段、樹皮縱溝、疙瘩與乾裂的縫、微彎、切口有五圈年輪加放射裂紋）。灰化、裂縫、泥污、雨痕都烘在頂點色（顏色是接近中性的淺色加色差，顏色由照片材質決定，不然會乘兩次變飽和）。
    - 接頭：`bolt()` 六角螺栓加墊圈、`nail()` 鐵釘頭、`strap()` 鐵片；每個螺栓與鐵釘都用 `stain()` 登記一條鏽水痕，烘焙頂點色時順著下方的木料或鐵皮染成鏽褐色（`valley.py` 在載入時換掉 `hk.weathering`，木料、鏽鐵、浪板、帆布、毛石各有自己的風化函式，不改 `house_kit.py`）。
    - 鐵皮：`tin_sheet()` 是真的波浪鐵皮（波形斷面沿坡掃出、上下兩面、有厚度、波峰上每隔一個波一支鐵釘、下垂、下緣捲起、缺角），`tin_wall()` 立浪板牆。
    - 帆布：帳篷每片由幾塊布縫起來（縫線凸起、顏色較深）、布面皺褶、兩根營柱之間下垂、下緣捲邊與扇形垂擺，門簾掀開用繩子綁住。
    - 材質鍵借用 `house_kit` 現有的幾個，不加新種類（`house-materials.js` 的 `HOUSE_LOOKS.valley`）：`paint`＝原木樹皮（pinebark）、`timber`＝鋸過的舊木（woodplank）、`roof`＝浪板（corrugated）、`iron`＝鏽鐵（rustmetal）、`ashlar`＝毛石與碎石（stonewall）、`cloth`＝帆布與繩子、`room`＝原木切口（純頂點色）、`rock`＝坑口的土石坡（遊戲端依高度上岩層色，沒動）。
    - 面數（精緻版／`-low`）：坑口 15,287／884、卸礦平台 20,724／870、井架 20,224／856、帳篷 6,664／520、營地雜物 5,911／562、吊橋塔 7,674／564；沿路的模組（鐵軌 3,364、木架頂 1,532、木架一節 2,128、橋板三款約 600）的 `-low` 只有 12 到 240 面。`tests/unit/valley-houses.test.js` 會檢查。
    - 輸出：`valley.scene.json`（精緻版與舊流程的模型）與 `valley.low.json`（`-low` 版），`forge.js --scene=valley` 打包。試做時設 `KART_ONLY=tipple,headframe`，再直接用 Blender 跑 `valley.py`，幾秒就好；`HK_PROFILE=1` 會印出每個工具各用多少面。
10. `canyon.py`：裂谷峭壁的岩體，打包成 `models/canyon.bin`。遠景平頂台地四種（頂面水平、側面垂直斷崖、下方緩坡）、沿路重複的崖壁段三種（上半斷崖加垂直裂縫與扶壁、下半四階岩階、崖腳一小段碎石坡）、橘黃岩柱三種。崖壁段沿本地 x 延伸、正面朝 +z，原點在崖腳；分成 rock、ledge、scree 三個材質鍵，遊戲端（`valley-scape.js`）各自貼上照片材質，所以這裡只烘遮蔽、顏色一律是白的。
11. `trees.py`：森林S彎的小木屋三款、瞭望樹屋、圓頂帳篷、水車磨坊與水車（第二階段用 `house_kit.py` 重畫，精緻版打包成 `models/trees.bin`，`-low` 版打包成 `models/trees-low.bin`）、木棧道模組（長 20，兩款交錯，舊流程）、吊橋塔 `bridgetower-trees`（舊流程）。橋塔的塔柱位置由 forge 傳進來的 `sizes.json`（`foot`）算；建築位置與樹的避讓共用 `public/games/kart/sites.js`。重畫的做法（共用零件都寫在 `trees.py` 自己裡面，沒有改 `house_kit.py`）：
    - 圓木 `put_log()`：一根圓木斷面 18 段（`LOG_SEG`），端面外圈直接用本體端緣的頂點、心材圈同輪廓內縮，粗細沿長度起伏、有節瘤、中間微微下垂，兩端是年輪切口（淺色邊材、中圈、深色心材三層，加一道放射裂紋），表面有乾裂的縱向細縫；牆是一根根疊起來的，粗細不一，兩端突出牆角（鞍形咬口），中間用泥灰牆心 `core_wall()` 填縫，窗洞門洞處圓木截斷。
    - 木板屋 `board_wall()`：直板加壓條，每塊板子寬窄不一、翹曲、灰化深淺不同，壓條上有釘頭與鏽水痕；`lap_siding()` 是橫向壓邊板。
    - 木片瓦 `shingle_plane()`：一片片疊瓦，寬窄長短和色差都不同，簷口參差、偶爾缺一片、微微翹起，青苔用頂點色（`MOSS_VERT`）染在瓦、石塊、樹幹下段與水車輪緣上；鐵皮屋頂 `metal_plane()` 是一片片搭接的波浪板，帶鏽水痕。
    - 窗 `cabin_window()`、門 `plank_door()`：窗往牆裡縮，木框、窗櫺、會反射的玻璃，窗後用 `room_behind()`（暖色後牆、擱板罐子、有皺褶的窗簾），百葉窗用 `house_kit.shutters()` 加褪色與掉漆，有過梁、窗台板、百葉板；門是凸起的直板加 Z 形橫撐、鐵鉸鏈條與門把，門前有石階板。
    - 石作 `stone_stack()`（煙囪，下寬上窄）、`stone_course_face()`（基座與牆面砌石）：每塊 `chunk()` 都是正面內縮的歪斜塊石，大小與色差都不同。
    - 瞭望樹屋有樹幹樹皮稜、板根、青苔、鐵箍與鐵板接頭；磨坊二樓是 `house_kit.volume` 抹灰牆（雨痕、水漬、牆腳髒污烘進頂點色）加半木構、水槽有水漬與青苔；水車有鐵板接頭、鐵釘、鐵箍與青苔；帳篷的篷布 `dome_cloth()` 每片裁片中間內凹、有皺褶、縫線與營柱。
    - 材質鍵：`log`（圓木與圓柱，`pinebark` 針葉樹皮：沒有板縫、整根連續）、`timber`（板子、方梁，`woodplank` 照片）、`wall`（泥灰與抹灰，`washstone`）、`ashlar`（石砌，`stonewall`）、`roof`（木片瓦，`pinebark`）、`iron`（鐵件，`rustmetal`）、`paint`（頂點色直接當顏色：年輪切口、鐵皮屋頂、窗框）、`pane`、`room`、`cloth/double*`（帳篷主色）與 `cloth/double^`（輔色）、`leaf`（青苔）。頂點色一律是接近中性的淺色加色差。
    - 面數：精緻版 cabin0 23.5k、cabin1 12.4k、cabin2 20.7k、lookout 18.7k、mill 17.2k、waterwheel 5.0k、tent 6.1k（上限 24,000）；`-low` 版 500～900 面。`TREES_LOWPROF=cabin0,mill HK_PROFILE=1` 可以印出 `-low` 版每個工具用了幾面。**增量試建要注意**：`KART_ONLY` 只建幾個時，檔裡舊的同名鍵不會被清掉（舊鍵與新鍵都畫出來），所以試建完要不設 `KART_ONLY` 完整建一次。
11a. `grove.py`：森林S彎的林地，打包成 `models/grove.bin`：蕨類、倒木兩款、長苔石頭兩款、溪邊墊腳石兩款，都是本來就該渾圓的石頭與木頭，`blob()` 用夠多段數加兩層噪聲做出連續的圓潤起伏。針葉、闊葉樹、灌木**不在這支裡**——試過用 Blender 的噪聲變形多面體做樹冠，審圖覺得像一塊塊有稜角的疙瘩，退回改用 `public/games/kart/plants.js` 既有的卡片式植物（真正的小葉簇卡片，alpha 裁切，貼 Canvas 畫的葉子剪影）；樹幹、石頭、苔蘚改貼 Poly Haven 的照片材質（三向投影，`public/games/kart/photo-triplanar.js` 的 `photoDual()`，模型不用處理 UV）。
12. `citysigns.py`：霓虹高架的立體招牌，打包成 `models/citysigns.bin`。直式 10×56（上下留 8%、最上面一個行業小圖案、字平均分布）、橫式 48×9（字高占板高 76%、左邊圖案、字距撐到板寬約 78%、字少的加小副標）、停車場 20×20、飯店屋頂大字 100×22，四種做法輪流用（壓克力燈箱、立體發光字、霓虹燈管、跑馬燈泡），每塊 3,000 面以內；音樂廳與捷運站名牌的筆畫接頭加圓頭。字和圖案都用筆畫自己擠成實心筆畫或方形斷面燈管。`stroke-data.js` 把用到的字匯出成 `public/games/kart/strokes-data.js` 給畫布（LED 廣告、平面版招牌）用。
13. `neon.py`：霓虹高架的地標：摩天輪（輪圈、腳架、吊艙分開，遊戲裡會轉）、音樂廳、電視塔、捷運站、墩柱、軌道梁、列車，打包成 `models/neon.bin`。
14. `forge.js`：串起上面所有步驟，用 `write.js` 打包成 `public/games/kart/models/cars.bin`（精細版）與 `cars-low.bin`（手機版）；場景的 `signs.bin`、`bay.bin`、`lantern.bin` 再用 gzip 壓過。
11. `coast.py`：海灣環道的海岸地景本體，打包成 `models/coast.bin`。海岬三種（名目半徑 100、水面以上高 100：水面下一圈礁盤、水線上一圈被浪打過的矮岩岸、上半部是長草的土坡）、遠處的小島三種（同一套做法、面數只有三分之一，手機畫質也拿它當海岬用）、沙灘礁石群三種、漂流木兩種。材質鍵 rock 由遊戲端（`bay-scape.js`）貼海岸岩石的照片材質，所以只烘遮蔽、顏色是白的；canopy（土坡表面）與 wood（漂流木）用頂點色。樹冠（闊葉樹叢、矮灌叢、棕櫚）原本在這裡用 `blob()` 疊多面體，審圖退回後改成遊戲端用 `plants.js` 的卡片式植物種在土坡上（見 `bay-scape.js` 的 `buildIslandCanopy`／`buildFarCanopy`），這裡不再放任何樹冠幾何。
12. `trees.py`：說明見上面第 11 項（森林的房子第二階段已用 `house_kit.py` 重畫）。
13. `citysigns.py`：霓虹高架的立體招牌，打包成 `models/citysigns.bin`。直式 10×56（上下留 8%、最上面一個行業小圖案、字平均分布）、橫式 48×9（字高占板高 76%、左邊圖案、字距撐到板寬約 78%、字少的加小副標）、停車場 20×20、飯店屋頂大字 100×22，四種做法輪流用（壓克力燈箱、立體發光字、霓虹燈管、跑馬燈泡），每塊 3,000 面以內；音樂廳與捷運站名牌的筆畫接頭加圓頭。字和圖案都用筆畫自己擠成實心筆畫或方形斷面燈管。`stroke-data.js` 把用到的字匯出成 `public/games/kart/strokes-data.js` 給畫布（LED 廣告、平面版招牌）用。
14. `neon.py`：霓虹高架的地標：摩天輪（輪圈、腳架、吊艙分開，遊戲裡會轉）、音樂廳、電視塔、捷運站、墩柱、軌道梁、列車，打包成 `models/neon.bin`。
15. `cityfront.py`：霓虹高架近路大樓的外牆細部，打包成 `models/cityfront.bin`。陽台（懸挑樓板、滴水線、兩側牆垛、混凝土矮牆與壓頂、鋁製方管欄杆、角撐、落水管、落地門框、花台）、鐵窗（外凸方管籠子、窗台、斜撐、窗框料）、冷氣室外機（鈑金機殼、橫向百葉、圓形風扇護網、L 型角鋼牆架、保溫冷媒管）、曬衣架（出挑臂、晾衣桿、幾件有垂墜的衣服）、屋頂水塔（不鏽鋼桶、環箍、弧形頂蓋與人孔、四支角鋼腳與斜撐、爬梯、進出水管）。原點在構件貼牆處的底部，牆面在 z = 0、+z 朝街、x 沿著牆；陽台、鐵窗、曬衣架會在遊戲裡照開間寬度沿 x 微幅縮放（名目寬度寫在 `NOMINAL`），所以細長的直桿一律沿 y 或 z 擺。每個都在 1,500 面以內，遊戲端（`city-buildings.js`）只給離賽道最近的那幾個用。
    - **台灣街屋四款**（`street0`～`street3`，用 `house_kit.py` 建，精緻版寫進 `cityfront.bin`、`-low` 版寫進 `cityfront-low.bin`）：霓虹高架路邊那一排透天店鋪。寬 46、深 60、一樓 36、樓上每層 30（和程式版街屋同尺寸，招牌照舊掛），原點在二樓外牆面的地面中央、+z 朝街。`street0` 四樓小磁磚、一樓鐵捲門全關、平貼直條鐵窗與浪板雨遮、花樣鐵窗配採光罩、外推鐵窗、樓梯間與不鏽鋼水塔；`street1` 三樓洗石子老屋、一樓亮著的小吃店（桌椅、冰箱看得進去）、外推鐵窗、整個頂樓鐵皮加蓋；`street2` 五樓陽台式、一樓冷白光的店（鋁框玻璃門面、貨架）、二樓大窗配方格鐵窗（前面要掛橫式招牌，不做陽台）、三到五樓陽台各不相同（鐵欄杆、曬衣、盆栽、鐵窗包起來的外推陽台）；`street3` 六樓窄高、二樓與四樓凸窗、鐵捲門拉起三分之一透出店裡的燈、冷氣沿右邊一路往上、高架水塔。共通：騎樓（每戶地坪高低不同、包覆的柱與深色柱腳、天花板日光燈）、正面兩個鐵架之間橫拉的電線（在招牌上方）、窗洞往牆裡挖 11 以上、後面是有後牆、側牆、天花板與家具剪影的房間。
    - **亮窗**：用 `glow` 鍵，每扇窗依 seed 挑色溫（2700K 暖黃到 6500K 冷白，少數電視藍光）和亮度（0.22～0.72），約六成亮；窗簾有開、半開、拉上、紗簾、捲簾、直立百葉，亮窗裡的窗簾是從後面透光的顏色。暗的窗是 `room`。
    - **材質**：`wall`＝外牆小磁磚（`facadetile`）、`ashlar`＝洗石子（`washstone`）、`roof`＝浪板鐵皮（`corrugated`），遊戲端在 `house-materials.js` 的 `HOUSE_LOOKS.neon`；頂點色一律用接近中性的淺色（`NEUTRAL`）加一點色差，顏色交給照片與每戶的主色。浪板（雨遮、加蓋屋頂、外推鐵窗頂板）有厚度、上下兩面與封邊。
    - **大樓模組**（`TOWER_PARTS`）：街屋後面的住宅大樓本體仍是程式畫的量體，離路近的低樓層套上 `tbay`（一個開間一層樓：柱、樓板線、往牆裡退的窗洞，窗洞位置對齊立面著色器的窗格，裡面看到的是著色器畫的玻璃與室內）、`tbalc`（陽台）、`tshop`（一樓店面的柱、通長雨遮、崁燈）、`tcorner`（轉角柱，遊戲端照低樓層高度沿 y 縮放，名目高 64），屋頂邊緣是 `tparapet`（女兒牆一段）與 `troof`（加高的轉角塊），屋頂中間放 `machine`（機房、百葉、鐵門、冷卻水塔、爬梯、室外機）。名目開間寬 34，遊戲端照實際開間沿 x 縮放。
    - 遊戲端（`city-buildings.js`）：細部範圍內的街屋換成這四款（樓層數 3～7 對到最接近的一款），離路最近的 `FINE_STREET`（高 48、中 20）棟用精緻版，其餘用 `-low`；手機只換離路 250 以內的（約 25 棟），整張圖才壓得在 80 萬面以內。大樓模組離路最近的 `FINE_TOWERS`（高 10、中 4）棟用精緻版，手機不加。街屋後面剩下的進深仍是程式量體，**一樓與樓上要分兩段**（立面著色器從 base 往上算樓層，量體底部低於 base 又不是店面那段會算出 NaN，後製會出現黑塊白邊）。

16. `forge.js`：串起上面所有步驟，用 `write.js` 打包成 `public/games/kart/models/cars.bin`（精細版）與 `cars-low.bin`（手機版）；場景的 `signs.bin`、`bay.bin`、`coast.bin`、`lantern.bin` 再用 gzip 壓過。

17. `pilots.py`：西遊記師徒四人的賽車手人偶，打包成 `models/pilots.bin`（`--scene=pilots`；`PILOTS=monkey` 只重建一個角色，其他沿用系統暫存資料夾的 `kart-pilots-cache`，交件前要不設 `PILOTS` 完整建一次，約 5 到 10 分鐘）。零件表、樞紐點、面數表都在檔頭。做法是隱函數雕塑（橢球、錐管、毛束平滑聯集）→ surface nets → 減面，法線取隱函數梯度；五官、衣領、虎紋是貼著曲面的有厚度貼片。細節的做法：
    - 拳頭 `fist_sdf()`：四根各自分開、從手背外側繞過方向盤彎到內側的手指（指與指用硬聯集，接縫就是凹線），指根有指節鼓包，拇指貼在內側上方；細凹線要用 `sculpted(..., ne=0.06)` 縮小取法線的距離，否則凹線會被抹平。手機版只留手掌、一排指節和拇指的大形。
    - 悟空的毛流 `fur_shingles(..., sharp=True)`：一撮撮細長、根部最粗、尖端收細的毛片，彼此只輕輕融合，撮與撮之間留刻痕。綁腿 `wrapped_shins()` 是沿螺旋一圈圈墊高的布條，外面交叉綁兩條細繩；布靴是黑色鞋面、白色厚底、鞋面中縫、靴筒口滾邊。尾巴往左（-z）甩成 S 形，在頭的高度擺在後腦左邊，不擋頭，也和金箍棒錯開。
    - 念珠用 `bead()`：經緯球加上球心往外的法線，段數少也是圓的。
    - 手機版的頭是經緯球沿半徑投影到隱函數表面（`wrap()`），`relax` 只把比鄰居凸出的頂點往回收，鼻子不會變成鳥嘴；手機版的遮蔽比精細版淡，大三角形內插時才不會一塊塊。
    - 面數上限：精細版每個角色 14,000、手機版 1,600（兩組眼睛都算），`pilots.bin` 1.5 MB，`scenery-models.test.js` 會檢查；`kart-models.test.js` 另外檢查手機版 1,500，所以實際壓在 1,500 以內。

18. `podium.py`：頒獎台，打包成 `models/podium.bin`（`--scene=podium`，十幾秒）。`podium-set` 是地面圓台（外牆往下埋 10，地面不平也不露縫，側壁一圈鋁收邊與燈珠）、三階台座（白色烤漆本體倒角、溝槽鋁擠型角柱、止滑橡膠台面與止滑條、L 形鋁收邊、名次色面板與四角六角螺絲、台面下緣燈條、第一名背後兩階小樓梯，名次數字用 `lettering.py` 的筆畫擠成立體字）、方管桁架拱門（四根主管、每節橫撐加斜撐、鋼板柱腳與螺栓）、弧形橫楣（鍍鉻邊框、「旋風卡丁」立體字）、背板（布面、斜向速度條紋、方格旗）、四盞舞台燈與兩支三腳架彩帶砲；`podium-trophy` 是獎盃（黑色方座與銘牌、旋轉輪廓的杯身、雙耳、杯蓋與頂珠）。原點在圓台中心的地面、正面朝 +z；台座、拱門、彩帶砲的尺寸寫在檔頭的 `PODIUM`，要和 `public/games/kart/podium.js` 的 `PODIUM_SIZE`、`CANNONS` 一起改。面數：精緻版合計約 24,000（上限 40,000）、`-low` 約 3,900（上限 4,000），`tests/unit/podium.test.js` 會檢查。`-low` 沒有螺絲、燈珠與桁架斜撐，名次數字改用沒有圓頭的 `song` 筆法。材質鍵：`paint` 烤漆、`metal` 鋁擠型、`chrome` 鍍鉻與螺絲、`rubber` 橡膠、`gold` 金屬金、`fabric` 背板布面、`glow` 燈。

試做時只建幾個模型：設環境變數 `KART_ONLY=temple,pagoda`，再直接用 Blender 跑那支 `.py`，幾秒就好。

## house_kit（擬真房屋的共用工具）

`house_kit.py` 建在 `common.py` 之上，自己收零件（不經過 `scene_common.parts`），所以舊場景完全不受影響。之後森林、天燈山城、峽谷、霓虹的房子重畫照同一套做：

```python
import house_kit as hk

def house():
    v = hk.volume("wall*", 40, 54, 34, (0, 0, 0))   # 量體：轉角磨圓、牆面切細（fine_sides 指定哪幾面）、埋進地下 12
    f = v.face(0)                                     # 0 正面（+z）、1 右、2 後、3 左
    hk.window(f, -10, 7, 8, 14, "round", shutter="half", behind="blind")
    hk.door(f, 0, 0.2, 12, 21, "round", recess=5)     # recess：門廊往牆裡退
    hk.hip_roof(v, 14)                                # 或量體用 gable=(屋脊高, 沿 x) 建，再 hk.gable_roof(v)
hk.run({"house": house}, OTHERS)                      # 精緻版 → <場景>.scene.json，-low 版 → <場景>.low.json
```

- **同一支函式建兩個版本**：`hk.is_low()` 為真時每個工具自動省面（窗變成平的拱邊＋深色玻璃、瓦片只剩屋面板、欄杆剩扶手與兩支柱子），位置、顏色、窗的位置和精緻版一樣。`forge.js --scene=<場景>` 把 `<場景>.low.json` 打包成自己的 `models/<場景>-low.bin`，每張地圖一個檔，五張地圖可以同時做。
- **陶瓦顏色**：顏色由照片材質決定，頂點色一律用 `TILE_NEUTRAL`（中性淺暖色）加 `TILE_TONES` 逐片色差（偏黃、偏粉、偏灰）；不要再給紅橘色，不然紅色會乘兩次變成飽和的大紅。
- **抹灰牆的遮蔽**：有 `weather` 的零件預設遮蔽強度 1/3、光線只找 3.5，避免窗框、陽台旁邊烘出一團黑霧；要改用 `emit(..., ao=, ao_range=)`。

天燈山城是照這個步驟接的第二張地圖（`lantern.py`、`HOMES_LOW.lantern`、`HOUSE_LOOKS.lantern`、`FINE_OLDHOUSES`），可以對照著看。

### 新地圖怎麼接（以森林 `trees` 為例）

1. 在 `tools/blender/trees.py` 用 `import house_kit as hk` 寫房子，最後 `hk.run(HOUSES, OTHERS)`（OTHERS 是沿用舊流程的模型）。
2. `KART_ONLY=cabin0 npm run forge -- --scene=trees` 試建一棟（檔裡其他模型會保留），會輸出 `models/trees.bin` 與 `models/trees-low.bin`。
3. `public/games/kart/scenery-models.js` 的 `HOMES_LOW` 加一行 `trees: 'trees-low'`（鍵是賽道的 `theme.deco`），電腦版和手機就會載這個檔。
4. `public/games/kart/house-materials.js` 的 `HOUSE_LOOKS` 加 `trees` 一組（用哪幾個照片槽位、tint、風化），在那張地圖的建場景函式開頭呼叫 `installHouseMaterials(ctx, HOUSE_LOOKS.trees)`。
5. 擺房子時比照 `themes.js` 的 `houseKits()`：離路最近的幾棟用精緻版、其餘用 `<名稱>-low`，棟數 × 面數合計不超過 200 萬面，並在 `tests/unit/house-materials.test.js` 補上這張地圖的檢查。
- **上限**：精緻版每棟 24,000 面、-low 版 500～900 面（`tests/unit/house-materials.test.js` 會檢查）；設 `HK_PROFILE=1` 會印出每個工具各用了多少面。
- **材質鍵**：`wall`（抹灰，`*` 主色、`^` 輔色）、`ashlar`（窗台、欄杆、托座等石作）、`roof`（陶瓦）、`timber`（木頭）、`paint`（油漆木作與鐵件）、`iron`（鑄鐵）、`pane`（看得穿的玻璃）、`glaze`（-low 版不透明玻璃）、`room`／`roomlit`（暗的室內／夜裡會亮的室內）、`cloth`（窗簾、布棚，`/double` 雙面）、`leaf`、`bloom`。遊戲端 `public/games/kart/house-materials.js` 依鍵換照片材質，新地圖在 `HOUSE_LOOKS` 加一組。
- **風化**：抹灰牆的頂點色烘進窗台下的水漬（每個窗台自動登記）、從簷口往下的雨痕、牆腳髒污與色調不均；遮蔽陰影另外用光線投射烘，瓦片用 `ao=0.4` 減弱，不然整片發黑。

函式清單：

| 類別 | 函式 |
|---|---|
| 量體與牆 | `volume`、`Volume.face`、`band`（踢腳帶）、`rustication`（水平勾縫）、`cornice`（樓層線腳）、`parapet`（女兒牆）、`chimney`、`colonnette`（成對拱窗的細柱） |
| 窗與門 | `window`（平滑拱 24 段以上、深窗洞、外框／窗扇／窗櫺三層、洩水窗台與滴水槽、窗後的窗簾／捲簾／暗室內）、`shutters`（斜葉片、鉸鍊、全開／半開／關上）、`door`（雙開格子門、凸起門板、鉸鍊、門把、扇形窗）、`shopfront`（店面櫥窗） |
| 陽台與樓梯 | `balcony_slab`（懸挑樓板＋石托座或木梁頭）、`corbel`、`iron_railing`（鑄鐵欄杆，可做弧形鼓肚）、`stone_balustrade`（寶瓶柱石欄杆）、`curved_stair`（沿曲線的實心抹灰外梯） |
| 屋頂 | `hip_roof`、`gable_roof`、`tile_field`（一片片筒瓦、色差與錯位、瓦頭白灰封口）、`ridge`（脊瓦）、`eave_trim`（封簷板、簷口底板、天溝、落水管） |
| 布與植物 | `awning`（布面下垂、波浪垂邊、條紋吃輔色）、`foliage`（葉簇，不是多面體球）、`climber`（爬藤＋花）、`planter`（陶盆、木桶、棕櫚） |
| 生活痕跡 | `meter_box`、`ac_unit`、`pipe_run`、`lamp` |
| 基本形狀 | `cuboid`、`bevel_box`、`outline`、`offset_outline`、`sweep`、`extrude`、`fill`、`lathe`、`tube`、`arc_pts`、`orient`、`merge`、`transform`、`emit` |
| 建置 | `finish_volumes`、`bake`、`build`、`legacy`（用舊流程建其他模型）、`run` |

試做時只建幾個模型：設環境變數 `KART_ONLY=temple,pagoda`，再直接用 Blender 跑那支 `.py`，幾秒就好。用 `npm run forge -- --scene=bay` 搭配 `KART_ONLY=villa0` 時，模型檔裡其他模型會保留，只換掉這次建的。

材質編號表在 `public/games/kart/forged.js`，顏色對應在 `materials.js`。
