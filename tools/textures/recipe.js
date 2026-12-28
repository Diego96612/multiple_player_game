// 照片材質清單：每一組對應 Poly Haven（全站 CC0）的一個材質，名稱是遊戲裡用的槽位名
// 挑選標準：和裂谷峭壁的實景照片（紅褐斷崖、黃褐岩階、黃綠碎石坡、河岸沙洲、乾草與綠草、柏油路）最接近
// asset 是 Poly Haven 的代號，metres 是這張圖在真實世界蓋多大（公尺），遊戲端換算成世界單位時會用到
export const TEXTURE_SET = Object.freeze([
  { slot: 'rockwall', big: true, zh: '岩壁', asset: 'cliff_side', note: '紅褐色、有層理和直向裂縫的斷崖' },
  { slot: 'rockstep', big: true, zh: '岩階', asset: 'dry_riverbed_rock', note: '一層層往外退的黃褐岩階' },
  { slot: 'scree', big: true, zh: '碎石坡', asset: 'rocks_ground_03', note: '黃綠色碎石坡，散布小石頭' },
  { slot: 'riversand', zh: '河岸沙', asset: 'damp_sand', note: '河床濕沙與沙洲' },
  { slot: 'drygrass', zh: '乾草地', asset: 'grass_ground', note: '乾黃的稀疏草地' },
  { slot: 'grass', zh: '草地', asset: 'leafy_grass', note: '河岸鮮綠的草' },
  { slot: 'asphalt', big: true, zh: '柏油', asset: 'asphalt_02', note: '有細裂縫的灰柏油路面' },
  // 森林S彎照片重做新增：林下腐植土、碎石路肩、溪床卵石
  { slot: 'forestfloor', zh: '林下腐植土', asset: 'forest_ground_05', note: '深褐色壓實土，混雜落葉與碎石' },
  { slot: 'shoulder', zh: '碎石路肩', asset: 'rocky_trail', note: '碎石與泥土混合的窄幅林道路肩' },
  { slot: 'mossrock', zh: '溪床卵石', asset: 'river_small_rocks', note: '大小不一的卵石，縫裡長苔' },
  // 森林S彎樹木與苔石退回重做新增：樹幹照片材質（闊葉、針葉）、苔蘚頂面
  { slot: 'bark', zh: '闊葉樹皮', asset: 'bark_brown_01', note: '一般闊葉樹的縱向溝紋樹皮' },
  { slot: 'pinebark', zh: '針葉樹皮', asset: 'knotted_pine_bark', note: '針葉樹的鱗片狀厚樹皮，帶樹瘤' },
  { slot: 'mossgreen', zh: '苔蘚', asset: 'mossy_rock', note: '長滿青苔的石頭表面，拿來蓋在苔石與溪邊岩石頂面' },
  // 海灣環道照實景照片補的四組：乾沙灘、濕沙帶（沿用上面的河岸沙 damp_sand）、海岸礁岩、海岸稀疏草
  { slot: 'beachsand', zh: '沙灘細沙', asset: 'coast_sand_01', note: '海邊的乾沙，偏灰褐、帶風紋與細碎貝殼' },
  { slot: 'coastrock', zh: '海岸岩石', asset: 'coast_land_rocks_01', note: '海岬與礁石的深褐色岩面，凹處有青苔' },
  { slot: 'coastgrass', zh: '海岸草地', asset: 'sparse_grass', note: '沙地上稀疏的濱草，露出底下的土' },
  // 天燈山城老街照實景照片補的六組：石板鋪面、粗石砌牆、裸土、茶園紅土、紅磚牆、洗石子牆面
  // （苔蘚沿用森林那組 mossgreen，不重複下載）
  { slot: 'cobblestone', zh: '石板鋪面', asset: 'cobblestone_05', note: '老街與廟埕的不規則石板，縫裡帶苔' },
  { slot: 'stonewall', zh: '粗石砌牆', asset: 'broken_wall', note: '大小不一的毛石疊砌，縫隙深，做房屋牆基與擋土牆' },
  { slot: 'soil', zh: '裸土', asset: 'brown_mud', note: '壓實的灰褐裸土，房舍周邊與陡坡裸露處' },
  { slot: 'teasoil', zh: '茶園紅土', asset: 'red_laterite_soil_stones', note: '茶園梯田裸露處的紅棕色土' },
  { slot: 'redbrick', zh: '紅磚牆', asset: 'brick_wall_02', note: '風化過的紅磚牆，磚縫灰泥斑駁' },
  { slot: 'washstone', zh: '洗石子牆面', asset: 'white_stucco', note: '米白色顆粒感抹灰牆面' },
  { slot: 'rooftile', zh: '瓦屋頂', asset: 'clay_roof_tiles_02', note: '風化斑駁的傳統陶瓦，一片片交疊' },
  // 霓虹高架照實景夜景照片補的三組：高架橋面的深色柏油、橋墩與高架結構的混凝土、人行道與裙樓地面的鋪面磚
  { slot: 'cityasphalt', big: true, zh: '城市柏油', asset: 'clean_asphalt', note: '乾淨的深灰柏油，細顆粒，夜裡濕了會反光' },
  { slot: 'cityconcrete', zh: '橋樑混凝土', asset: 'concrete_panels', note: '一塊塊模板印痕的清水混凝土，用在橋墩與高架結構' },
  { slot: 'citywalk', zh: '人行道鋪面', asset: 'concrete_pavement_02', note: '城市人行道的混凝土鋪面磚，有接縫與磨損' },
]);

/** 輸出尺寸：電腦（高畫質）1024、手機與分割畫面 512 */
export const SIZES = Object.freeze([1024, 512]);

/** 一直盯著看的那幾組（路面、崖壁、岩階、碎石坡）電腦版做到 2048 */
export const BIG_SIZES = Object.freeze([2048, 512]);

/**
 * 這一組材質要出哪幾種尺寸。
 * 全部都做 2048 的話，26 組加起來會從 25.5 MB 漲到遠超過 40 MB 的上限，
 * 所以只有標了 big 的槽位做大：那幾組是比賽時一直填滿畫面的（路面、崖壁、岩階、碎石坡）。
 * 大的那一版直接取代 1024，不是多加一種：1024 本來就只有電腦高畫質在用，
 * 手機和分割畫面走 512，所以不會多佔空間給沒人用的檔案。
 * @param {{big?:boolean}} m TEXTURE_SET 裡的一組
 */
export function sizesFor(m) {
  return m.big ? BIG_SIZES : SIZES;
}

/** 下載來源的解析度：2k 縮到 1024 邊緣才乾淨 */
export const SOURCE_RES = '2k';
