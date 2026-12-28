"""霓虹高架：靠近賽道那幾棟大樓的外牆細部（陽台、窗框鐵窗、冷氣室外機、曬衣架、屋頂水塔）。

程式畫的立面（city-buildings.js 的著色器）只有平的窗格，從高架上看過去整棟就是一塊有格子的方板。
這裡把會掛在牆上的東西做成真的有厚度、有接合的構件，離賽道近的幾棟換成這一組，遠的仍用面數少的程式版。

造型照一般都市公寓的實際構造抓（只看構造與比例，沒有放任何照片進專案）：
  - 陽台是懸挑樓板，底面往外越來越薄、前緣有一道滴水線，兩側有實心的牆垛，
    前方是混凝土矮牆加上壓頂，矮牆上再接一段鋁製方管欄杆，樓板下有兩塊角撐和一根落水管。
  - 鐵窗是外凸的方管籠子：窗台、外框、直向方管、下方一排斜撐，窗框本身另外有框料與窗台。
  - 冷氣室外機是鈑金機殼＋前面的橫向百葉和圓形風扇護網，靠兩支 L 型角鋼牆架鎖在牆上，旁邊接保溫冷媒管。
  - 水塔是不鏽鋼圓桶，桶身有兩道環箍、頂上是弧形蓋與人孔，底下四支角鋼腳加斜撐，側面有爬梯。

座標和遊戲一致：y 向上、原點在構件貼牆處的底部，牆面在 z = 0，+z 是朝街的方向，x 沿著牆。
陽台、鐵窗、曬衣架在遊戲裡會沿 x 依開間寬度微幅縮放（名目寬度見 NOMINAL），所以 x 方向的零件要做成
「拉伸一點點也不會怪」的樣子，細長的直桿一律沿 y 或 z 擺。
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
import common as c  # noqa: E402

TAU = math.tau

# 顏色：夜景裡這些東西都只靠街燈和窗光照到，顏色本身要偏灰，不然會太跳
CONCRETE = 0xB2AEA6
COPING = 0xC2BEB5
RAIL = 0x9EA3A8
STEEL = 0x8A9099
PANEL = 0xD2D2CE
DARK = 0x4A4D52
PIPE = 0xB8BCC0

# 遊戲端擺放時的名目寬度（city-buildings.js 會用 開間寬 / 名目寬 當作 x 方向的縮放）
NOMINAL = {"balcony": 30.0, "grille": 30.0, "laundry": 21.0}


def section(key, color, pts, x0, x1, bevel=0.0):
    """把 (z, y) 的斷面沿 x 擠出成一條構件：z 往外、y 向上、x 是沿牆的兩端。"""
    shape = [(-z, y) for z, y in pts]
    return sc.add(key, color, c.prism("sec", shape, x0, x1, (0, 0, 0), (0, math.pi / 2, 0), 0), bevel)


def bar(key, color, a, b, r, seg=4, bevel=0.0):
    """方管或圓管：a、b 是兩端中心，seg = 4 是方管、6 以上是圓管。"""
    a, b = (list(map(float, a)), list(map(float, b)))
    d = [b[i] - a[i] for i in range(3)]
    length = math.dist(a, b)
    mid = [(a[i] + b[i]) / 2 for i in range(3)]
    # 先算出讓本地 y 軸對齊 a→b 的尤拉角。common.rot_matrix 是 three.js 的 XYZ 順序（Rx·Ry·Rz），
    # Blender 要用 "ZYX" 取出來才對得上（和 scene_common.euler 同一招）
    yaw = math.atan2(d[0], d[2])
    pitch = math.atan2(math.hypot(d[0], d[2]), d[1])
    rot = (0, yaw, 0)
    if abs(pitch) > 1e-4:
        m = c.rot_matrix((0, yaw, 0)) @ c.rot_matrix((pitch, 0, 0))
        e = m.to_euler("ZYX")
        rot = (e.x, e.y, e.z)
    ob = c.cylinder("bar", r, r, length, mid, rot, 0, seg)
    return sc.add(key, color, ob, bevel)


def bolt(x, y, z, r=0.26):
    sc.add("metal", DARK, c.cylinder("bolt", r, r * 1.15, 0.5, (x, y, z), (math.pi / 2, 0, 0), 0, 6))


def angle_bracket(x, y, z, up, out, t=0.55, w=0.7):
    """L 型角鋼牆架：一片貼牆、一片往外出挑。"""
    sc.box("metal", STEEL, (w, up, t), (x, y, z + t / 2), None, 0.12)
    sc.box("metal", STEEL, (w, t, out), (x, y + up - t, z + out / 2), None, 0.12)
    # 斜撐把兩片接起來，受力才合理
    bar("metal", STEEL, (x, y + 0.4, z + 0.4), (x, y + up - t - 0.3, z + out - 0.6), 0.26, 4)


def balcony():
    """懸挑樓板＋兩側牆垛＋混凝土矮牆＋鋁製方管欄杆，樓板下有角撐和落水管。"""
    half = 15.0
    out = 13.2
    # 樓板：底面從牆邊往外微微抬起（越外越薄），前緣下方留一道滴水線的凹口
    section("concrete", CONCRETE, [
        (0.0, -1.05), (11.3, -0.62), (11.3, -1.0), (12.0, -1.0), (12.6, -0.6),
        (out, -0.25), (out, 1.9), (0.0, 1.9),
    ], -half, half, 0.16)
    # 兩側牆垛：靠牆高、往外收一階，上緣有壓頂
    for s in (-1, 1):
        x = s * (half - 0.6)
        section("concrete", CONCRETE, [
            (0.3, 1.9), (out - 0.2, 1.9), (out - 0.2, 5.0), (out - 1.6, 6.3), (0.3, 6.3),
        ], x - 0.6, x + 0.6, 0.14)
        sc.box("concrete", COPING, (1.7, 0.55, out - 2.2), (x, 6.3, (out - 2.2) / 2 + 0.3), None, 0.12)
    # 前方矮牆：牆身內縮、壓頂往兩邊各出挑一點
    section("concrete", CONCRETE, [
        (out - 1.25, 1.9), (out, 1.9), (out, 5.5), (out - 1.25, 5.5),
    ], -(half - 0.6), half - 0.6, 0.12)
    sc.box("concrete", COPING, (2 * half - 0.4, 0.6, 1.9), (0, 5.5, out - 0.65), None, 0.14)
    # 矮牆面上一道內凹的裝飾溝（只是一條細帶，近看牆面才不是一整片平板）
    sc.box("concrete", sc.shade(CONCRETE, 0.84), (2 * half - 1.6, 0.5, 0.25), (0, 3.4, out - 0.08), None, 0.06)
    # 壓頂上的鋁製方管欄杆：兩支角柱、上扶手、九支直桿
    top = 9.5
    rail_z = out - 0.7
    for s in (-1, 1):
        bar("metal", RAIL, (s * (half - 1.0), 6.1, rail_z), (s * (half - 1.0), top, rail_z), 0.4, 4, 0.06)
    bar("metal", RAIL, (-(half - 1.0), top, rail_z), (half - 1.0, top, rail_z), 0.42, 8, 0.06)
    bar("metal", RAIL, (-(half - 1.0), top - 2.6, rail_z), (half - 1.0, top - 2.6, rail_z), 0.26, 4)
    for k in range(9):
        x = -(half - 2.6) + (2 * half - 5.2) * k / 8
        bar("metal", RAIL, (x, 6.1, rail_z), (x, top - 0.1, rail_z), 0.24, 4)
    # 樓板下的角撐與落水管
    for s in (-1, 1):
        section("concrete", sc.shade(CONCRETE, 0.9), [(0.0, -1.05), (6.4, -1.05), (0.0, -5.4)], s * 9.0 - 0.45, s * 9.0 + 0.45, 0.1)
    sc.tube("metal", PIPE, [(-11.8, -0.7, 11.2), (-11.8, -2.6, 12.4), (-11.8, -6.0, 12.4)], 0.42, 6)
    # 牆上的落地門框：框料、門檻，再加一塊門楣
    for s in (-1, 1):
        sc.box("concrete", COPING, (0.9, 15.5, 0.9), (s * 5.2, 1.9, 0.45), None, 0.1)
    sc.box("concrete", COPING, (11.3, 0.9, 0.9), (0, 16.5, 0.45), None, 0.1)
    sc.box("concrete", COPING, (11.3, 0.45, 1.5), (0, 1.9, 0.75), None, 0.08)
    # 角落一個花台，上面幾叢綠色
    sc.box("concrete", sc.shade(CONCRETE, 1.05), (5.2, 2.4, 3.4), (half - 4.4, 1.9, 9.4), None, 0.2)
    for k in range(4):
        a = (half - 6.2 + k * 1.2, 4.3 + (k % 2) * 0.5, 8.4 + (k % 3) * 0.9)
        sc.add("smooth", 0x4E7A42 if k % 2 else 0x5E8C4A, c.capsule("leaf", a, (a[0] + 0.7, a[1] + 1.6, a[2] + 0.5), 1.25, 0, 9))


def grille():
    """外凸的鐵窗：窗台、窗框、方管籠子與下方斜撐。"""
    half = 15.0
    w = 11.5  # 籠子半寬
    depth = 4.6
    top = 16.0
    # 窗框：外框料與窗台（窗台往外出挑並做出洩水斜面）
    for s in (-1, 1):
        sc.box("concrete", COPING, (1.0, top + 1.2, 0.9), (s * (w + 0.5), 0, 0.45), None, 0.1)
    sc.box("concrete", COPING, (2 * w + 2.0, 1.0, 0.9), (0, top + 0.2, 0.45), None, 0.1)
    section("concrete", COPING, [(0.0, -1.4), (2.6, -1.4), (2.6, 0.1), (0.0, 0.5)], -(w + 1.0), w + 1.0, 0.1)
    # 籠子：上下橫料、兩側立料
    for y in (0.2, top - 0.4):
        bar("metal", STEEL, (-w, y, depth), (w, y, depth), 0.4, 4, 0.06)
        for s in (-1, 1):
            bar("metal", STEEL, (s * w, y, 0.4), (s * w, y, depth), 0.4, 4, 0.06)
    for s in (-1, 1):
        bar("metal", STEEL, (s * w, 0.2, depth), (s * w, top - 0.4, depth), 0.42, 4, 0.06)
        bar("metal", STEEL, (s * w, 0.2, 0.4), (s * w, top - 0.4, 0.4), 0.38, 4)
    # 直向方管：外面一排
    for k in range(9):
        x = -(w - 0.9) + (2 * w - 1.8) * k / 8
        bar("metal", RAIL, (x, 0.3, depth), (x, top - 0.5, depth), 0.26, 4)
    # 中間一道橫料，和下方的斜撐
    bar("metal", STEEL, (-w, top * 0.45, depth), (w, top * 0.45, depth), 0.3, 4)
    for s in (-1, 1):
        bar("metal", STEEL, (s * (w - 1.0), 0.0, 0.5), (s * (w - 1.0), -2.6, depth - 0.4), 0.3, 4)
    # 窗扇：窗框料（中柱與橫檔），後面的玻璃交給立面著色器畫
    bar("metal", PANEL, (0, 1.0, 0.5), (0, top - 0.6, 0.5), 0.45, 4)
    bar("metal", PANEL, (-w + 0.6, top * 0.56, 0.5), (w - 0.6, top * 0.56, 0.5), 0.4, 4)


def aircon():
    """冷氣室外機：鈑金機殼、橫向百葉、圓形風扇護網、L 型牆架、保溫冷媒管。"""
    bw, bh, bd = 8.4, 6.2, 3.4
    z0 = 1.3  # 機殼離牆的距離（牆架撐出來）
    # 機殼：上蓋稍微外伸，四周倒角
    sc.box("painted", PANEL, (bw, bh, bd), (0, 0, z0 + bd / 2), None, 0.35)
    sc.box("painted", sc.shade(PANEL, 0.94), (bw + 0.5, 0.45, bd + 0.5), (0, bh - 0.15, z0 + bd / 2), None, 0.12)
    sc.box("painted", sc.shade(PANEL, 0.88), (bw + 0.3, 0.4, bd + 0.3), (0, -0.25, z0 + bd / 2), None, 0.1)
    # 前面板：四周留邊，中間是圓形出風口
    face = z0 + bd + 0.02
    cx, cy, r = 0.0, bh * 0.52, 2.35
    sc.add("painted", sc.shade(DARK, 1.1), c.cylinder("fan", r, r, 0.5, (cx, cy, face - 0.2), (math.pi / 2, 0, 0), 0, 14))
    # 護網：兩圈同心環加四根輻條
    for rr in (r * 0.95, r * 0.55):
        pts = [(cx + math.cos(i / 16 * TAU) * rr, cy + math.sin(i / 16 * TAU) * rr, face + 0.18) for i in range(17)]
        sc.tube("metal", STEEL, pts, 0.17, 4)
    for k in range(4):
        a = k / 4 * TAU + 0.4
        bar("metal", STEEL, (cx - math.cos(a) * r, cy - math.sin(a) * r, face + 0.18), (cx + math.cos(a) * r, cy + math.sin(a) * r, face + 0.18), 0.16, 4)
    sc.add("metal", STEEL, c.cylinder("hub", 0.55, 0.55, 0.4, (cx, cy, face + 0.2), (math.pi / 2, 0, 0), 0, 8))
    # 側面散熱鰭片（露出來的那一側）
    for k in range(5):
        sc.box("metal", sc.shade(STEEL, 1.05), (0.22, bh - 1.4, bd - 0.6), (-bw / 2 - 0.12, 0.7, z0 + bd / 2 + (k - 2) * 0.01), None, 0)
    # 下方的橫向百葉（進風口）
    for k in range(4):
        sc.box("painted", sc.shade(PANEL, 0.8), (bw - 1.4, 0.3, 0.28), (0, 0.9 + k * 0.75, face - 0.1), (0.35, 0, 0), 0)
    # 牆架：兩支 L 型角鋼，鎖牆的螺栓露出來
    for s in (-1, 1):
        x = s * (bw / 2 - 0.9)
        angle_bracket(x, -1.0, 0.0, 2.6, z0 + bd - 0.4)
        bolt(x, 0.6, 0.1)
        bolt(x, -0.8, 0.1)
    # 保溫冷媒管：從機殼側面繞進牆裡
    sc.tube("metal", PIPE, [
        (bw / 2 - 0.4, 1.4, z0 + bd * 0.6), (bw / 2 + 1.5, 1.2, z0 + bd * 0.5),
        (bw / 2 + 1.9, 0.2, z0 * 0.6), (bw / 2 + 1.9, -2.4, 0.5),
    ], 0.5, 6)


def laundry():
    """曬衣架：牆上固定座、兩支出挑臂、兩根晾衣桿，上面掛著幾件有垂墜的衣服。"""
    half = 10.5
    out = 7.4
    for s in (-1, 1):
        x = s * (half - 1.2)
        sc.box("metal", STEEL, (1.2, 4.6, 0.8), (x, 10.6, 0.4), None, 0.1)
        bar("metal", RAIL, (x, 14.4, 0.6), (x, 13.4, out), 0.4, 6, 0.05)
        bar("metal", RAIL, (x, 13.6, out - 0.2), (x, 11.0, 1.0), 0.28, 4)
    for z in (out - 0.4, out - 3.4):
        bar("metal", RAIL, (-(half - 1.0), 13.5 if z > out - 2 else 13.9, z), (half - 1.0, 13.5 if z > out - 2 else 13.9, z), 0.3, 6)
    cloth = [0xE4DED0, 0x486FA4, 0xC2493B, 0xE8CC70, 0x5E9468]
    for k in range(5):
        x = -half + 2.0 + k * (2 * half - 4.0) / 4
        long = 8.0 - (k % 2) * 2.4
        z = out - 0.4 if k % 2 == 0 else out - 3.4
        y = 13.5 if k % 2 == 0 else 13.9
        # 衣服：肩線在掛鉤處微微隆起、兩側往下略收、下襬是被風吹起的波浪，不是一塊平板
        pts = []
        wide = 2.4 - (k % 3) * 0.3
        n = 10
        for i in range(n + 1):
            t = i / n
            # 下襬：被風吹得微微起伏，幅度小才像布，不是三角旗
            pts.append((-wide + 2 * wide * t, -long + 0.32 * math.sin(t * math.pi * 3.0 + k) - 0.18))
        for i in range(n, -1, -1):
            t = i / n
            # 肩線：掛鉤處略高、兩側往下垂
            pts.append((-wide + 2 * wide * t, -0.8 - 0.55 * abs(t - 0.5) * 2))
        sc.add("smooth", cloth[k], c.prism("cloth", pts, -0.3, 0.3, (x, y - 0.2, z), None, 0))
        bar("metal", RAIL, (x - 0.9, y - 1.3, z), (x, y + 0.35, z), 0.16, 4)
        bar("metal", RAIL, (x + 0.9, y - 1.3, z), (x, y + 0.35, z), 0.16, 4)


def watertank():
    """屋頂水塔：不鏽鋼圓桶、兩道環箍、弧形頂蓋與人孔、四支角鋼腳與斜撐、側面爬梯。"""
    r = 6.0
    legs = 7.5
    body = 11.0
    # 腳架：四支 L 型角鋼，底下有基座墊
    for k in range(4):
        a = k / 4 * TAU + math.pi / 4
        x, z = math.cos(a) * (r - 1.0), math.sin(a) * (r - 1.0)
        sc.box("metal", STEEL, (1.0, legs, 0.5), (x, 0, z), (0, -a, 0), 0.1)
        sc.box("metal", STEEL, (0.5, legs, 1.0), (x, 0, z), (0, -a, 0), 0.1)
        sc.box("metal", DARK, (2.4, 0.5, 2.4), (x, 0, z), (0, -a, 0), 0.08)
    # 斜撐：相鄰兩支腳之間交叉拉一道
    for k in range(4):
        a0 = k / 4 * TAU + math.pi / 4
        a1 = (k + 1) / 4 * TAU + math.pi / 4
        p0 = (math.cos(a0) * (r - 1.0), 1.2, math.sin(a0) * (r - 1.0))
        p1 = (math.cos(a1) * (r - 1.0), legs - 0.8, math.sin(a1) * (r - 1.0))
        bar("metal", STEEL, p0, p1, 0.3, 4)
    # 桶身與環箍
    sc.add("metal", 0xC6CBD0, c.cylinder("tank", r, r * 0.99, body, (0, legs + body / 2, 0), None, 0, 20))
    for y in (legs + body * 0.28, legs + body * 0.72):
        sc.add("metal", sc.shade(0xC6CBD0, 0.86), c.cylinder("hoop", r + 0.22, r + 0.22, 0.7, (0, y, 0), None, 0, 20))
    # 頂蓋：弧形，中間一個人孔
    sc.lathe("metal", 0xC6CBD0, [(r, 0.0), (r * 0.98, 0.9), (r * 0.82, 2.0), (r * 0.5, 2.8), (1.6, 3.1)], (0, legs + body, 0), 20)
    sc.add("metal", sc.shade(0xC6CBD0, 1.05), c.cylinder("manhole", 1.9, 2.1, 0.8, (0, legs + body + 3.3, 0), None, 0, 10))
    sc.add("metal", DARK, c.cylinder("vent", 0.5, 0.5, 2.2, (2.9, legs + body + 3.4, 0), None, 0, 6))
    # 爬梯：兩支立桿加踏桿，扣在桶身外側
    lx = r + 0.9
    for s in (-1, 1):
        bar("metal", STEEL, (lx, 0.6, s * 1.3), (lx, legs + body + 1.6, s * 1.3), 0.26, 4)
    for k in range(7):
        y = 1.8 + k * (legs + body - 1.0) / 7
        bar("metal", STEEL, (lx, y, -1.3), (lx, y, 1.3), 0.22, 6)
    # 進出水管：從桶底拉下去
    sc.tube("metal", PIPE, [(-r * 0.6, legs + 0.4, r * 0.5), (-r * 0.6, legs - 2.0, r * 0.5), (-r * 0.6, 0.4, r * 0.5)], 0.55, 6)
    sc.tube("metal", PIPE, [(r * 0.45, legs + body * 0.9, r * 0.6), (r * 0.9, legs + body * 0.5, r * 0.9), (r * 0.9, 0.6, r * 0.9)], 0.42, 6)


MODELS = {
    "balcony": balcony,
    "grille": grille,
    "aircon": aircon,
    "laundry": laundry,
    "watertank": watertank,
}

# 這幾樣會沿著街整排複製，面數要省：不倒角、分段數少
sc.run(MODELS)
