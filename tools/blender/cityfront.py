"""霓虹高架：靠近賽道那幾棟大樓的外牆細部（陽台、窗框鐵窗、冷氣室外機、曬衣架、屋頂水塔），
加上路邊的台灣街屋四款（HOUSES）與住宅大樓的低樓層、女兒牆、轉角、機房模組（TOWER_PARTS），
後兩組用 house_kit 建，精緻版寫進 cityfront.bin、-low 版寫進 cityfront-low.bin（說明在檔案後半段）。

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
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
import common as c  # noqa: E402
import house_kit as hk  # noqa: E402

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


# ======================================================================
# 台灣街屋（house_kit 擬真版）：霓虹高架路邊那一排透天店鋪
# ======================================================================
# 造型照台灣都市街屋的實景抓（只看構造、比例與舊化，不抄店名與招牌）：
#   一樓是騎樓，柱子包洗石子或磁磚、每戶地坪高低不一，裡面是鐵捲門或亮著的店面；
#   樓上是小磁磚或洗石子牆，每戶的鋁窗、鐵窗、雨遮、冷氣都不一樣；頂樓有鐵皮加蓋、水塔、天線；
#   有的正面在招牌上方兩個鐵架之間橫拉幾條電線。
# 座標：原點在正面（二樓以上的外牆面）地面中央，+z 朝街，佔地 x 在 ±W/2、z 在 -D～0。
# 招牌由遊戲端照舊掛（橫式在騎樓上方 y 37～46、直式在左邊 x ≈ -18 往外伸），這裡那兩塊位置留白。
# 材質鍵：wall＝小磁磚（facadetile）、ashlar＝洗石子（washstone）、roof＝浪板鐵皮（corrugated），
# 這三種顏色由照片決定，頂點色一律用接近中性的淺色加一點色差（不然顏色會乘兩次）；
# 亮著的窗用 glow（逐窗不同色溫與亮度，窗簾從後面透光），暗的窗用 room。
SW, SD, SG, SF, SA = 46.0, 60.0, 36.0, 30.0, 26.0   # 寬、深、一樓高、樓上每層高、騎樓深
ALU = 0xc4c8c8          # 鋁窗框（銀白，偏灰一點才不會太亮）
ALU_DARK = 0x8e8a80     # 舊的古銅色鋁框
GLASS = 0x2b3a44
NEUTRAL = 0xe2ded6      # 照片材質的頂點色基底：接近中性的淺色
# 室內燈的色溫：暖黃 2700K、3000K、4000K、5000K、冷白 6500K，還有電視的藍光
LIGHTS = (0xffb468, 0xffc98e, 0xffe2bc, 0xf6f2e8, 0xdde8ff, 0xa8bcff)
CURTAINS = (0xe8dcc4, 0xd8c6a0, 0xc8d4d6, 0xb85a48, 0x8a9a7a, 0xe6e0d8, 0x6a7896)


def _quad(key, color, pts, f, z=0.0):
    """一片平的四邊形：pts 給 (x, y) 就貼在牆前 z，給 (x, y, z) 就照給的位置。"""
    hk.emit(key, color, ([p if len(p) == 3 else (p[0], p[1], z) for p in pts], [[0, 1, 2, 3]]), f, solid=False)


def _rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def _frame(pts, z0, z1, t):
    """沿外形 pts 做一圈斷面是長方形的框料（往內 t，z0～z1）。"""
    return hk.sweep(pts, [(0.0, z0), (0.0, z1), (-t, z1), (-t, z0)])


def light_of(rnd):
    """一扇亮窗的燈色與亮度：大部分暖色，少數冷白或電視藍，亮度差很多。"""
    w = rnd.random()
    color = LIGHTS[0 if w < 0.3 else 1 if w < 0.52 else 2 if w < 0.68 else 3 if w < 0.82 else 4 if w < 0.95 else 5]
    return hk.shade(color, rnd.uniform(0.18, 0.58) * (0.8 if color == LIGHTS[3] else 1.0))


def room(f, x, y, w, h, depth, rnd, lit, curtain=None):
    """窗洞後面的房間：後牆、兩側牆、天花板、地板與一兩件家具剪影；亮著的整間發光（逐窗色溫不同），
    窗簾有開、半開、拉上、紗簾、捲簾、直立百葉幾種。窗簾在亮窗裡也是從後面透光的。"""
    if hk.is_low():
        return
    back = -depth
    light = light_of(rnd) if lit else 0
    key = "glow" if lit else "room"
    wallc = light if lit else hk.mix(0x1a1816, 0x34302a, rnd.random())
    x0, x1, y0, y1 = x - w / 2 + 0.15, x + w / 2 - 0.15, y + 0.15, y + h - 0.15
    _quad(key, wallc, _rect(x0, y0, x1, y1), f, back)
    side = hk.shade(wallc, 0.7)
    hk.emit(key, side, ([(x0, y0, back), (x0, y0, -0.5), (x0, y1, -0.5), (x0, y1, back)], [[0, 1, 2, 3]]), f, solid=False)
    hk.emit(key, side, ([(x1, y0, -0.5), (x1, y0, back), (x1, y1, back), (x1, y1, -0.5)], [[0, 1, 2, 3]]), f, solid=False)
    hk.emit(key, hk.shade(wallc, 1.08 if lit else 0.8), ([(x0, y1, back), (x0, y1, -0.5), (x1, y1, -0.5), (x1, y1, back)], [[0, 3, 2, 1]]), f, solid=False)
    hk.emit(key, hk.shade(wallc, 0.55), ([(x0, y0, back), (x1, y0, back), (x1, y0, -0.5), (x0, y0, -0.5)], [[0, 3, 2, 1]]), f, solid=False)
    # 家具剪影：櫃子或沙發背、天花板的燈
    if rnd.random() < 0.7:
        cx = rnd.uniform(x0 + 3, x1 - 3)
        fc = hk.shade(wallc, 0.45) if lit else hk.shade(wallc, 1.5)
        hk.emit(key, fc, hk.cuboid(cx - rnd.uniform(1.5, 4), cx + rnd.uniform(1.5, 4), y0, y0 + rnd.uniform(3, 9), back + 0.2, back + 2.5, skip=("back", "bottom")), f)
    if lit:
        lx = rnd.uniform(x0 + 2, x1 - 2)
        hk.emit("glow", hk.shade(light, 1.0), hk.cuboid(lx - 2.2, lx + 2.2, y1 - 0.35, y1 - 0.05, back + 3, back + 4.2, skip=("top",)), f)
    style = curtain or rnd.choice(("open", "pair", "pair", "pair", "drawn", "sheer", "sheer", "roller", "vblind"))
    cloth = rnd.choice(CURTAINS)
    zc = -1.6
    ccol = hk.shade(hk.mix(cloth, light, 0.45), 0.75) if lit else hk.shade(cloth, 0.55)
    ckey = "glow" if lit else "cloth/double"
    if style in ("pair", "drawn", "sheer"):
        spans = [(-1, 0.5), (1, 0.5)] if style != "pair" else [(-1, rnd.uniform(0.18, 0.32)), (1, rnd.uniform(0.12, 0.3))]
        folds = 6 if style != "pair" else 4
        for k, frac in spans:
            span = w * frac
            cols, rows = folds * 2, 3
            verts, faces = [], []
            for j in range(rows + 1):
                yy = y0 + (y1 - y0) * j / rows
                for i in range(cols + 1):
                    u = i / cols
                    xx = x + k * (w / 2 - 0.3) - k * span * u
                    zz = zc - 0.4 * math.sin(u * folds * TAU) * (0.7 + 0.3 * j / rows)
                    verts.append((xx, yy, zz))
            for j in range(rows):
                for i in range(cols):
                    a = j * (cols + 1) + i
                    faces.append([a, a + 1, a + cols + 2, a + cols + 1])
            col = hk.shade(ccol, 1.15) if style == "sheer" else ccol
            hk.emit(ckey, col, hk.orient((verts, faces), Vector((0, 0, 1))), f, solid=False, sharp=80)
    elif style == "roller":
        drop = rnd.uniform(0.3, 0.85)
        yb = y1 - (y1 - y0) * drop
        _quad(ckey, hk.shade(ccol, 0.9), _rect(x0 + 0.3, yb, x1 - 0.3, y1), f, zc)
        hk.emit("paint", 0x8a8680, hk.cuboid(x0 + 0.3, x1 - 0.3, yb - 0.4, yb, zc - 0.2, zc + 0.2), f)
    elif style == "vblind":
        n = max(4, int(w / 1.6))
        verts, faces = [], []
        for i in range(n):
            cx = x0 + 0.6 + (x1 - x0 - 1.2) * (i + 0.5) / n
            a = 0.9 + 0.3 * math.sin(i * 1.7)
            dx, dz = math.cos(a) * 0.75, math.sin(a) * 0.75
            b = len(verts)
            verts += [(cx - dx, y0 + 0.5, zc - dz), (cx + dx, y0 + 0.5, zc + dz), (cx + dx, y1, zc + dz), (cx - dx, y1, zc - dz)]
            faces.append([b, b + 1, b + 2, b + 3])
        hk.emit(ckey, hk.shade(ccol, 1.05), hk.orient((verts, faces), Vector((0, 0, 1))), f, solid=False)


def alu_window(f, x, y, w, h, seed, lit=None, panes=2, color=ALU, reveal=3.2, depth=11.0, sill=True, curtain=None, low_detail=True):
    """台灣常見的橫拉鋁窗：牆上挖洞（內縮）、鋁框、兩到三扇前後錯開的窗扇、玻璃、窗台與滴水；
    後面是有深度的房間。lit 為 None 時依 seed 決定亮不亮（約六成亮）。"""
    rnd = random.Random(seed * 131 + 7)
    lit = rnd.random() < 0.6 if lit is None else lit
    if hk.is_low():
        if low_detail:
            _quad("paint", color, _rect(x - w / 2 - 0.4, y - 0.4, x + w / 2 + 0.4, y + h + 0.4), f, 0.1)
        _quad("glow" if lit else "glaze", light_of(rnd) if lit else 0x303a42, _rect(x - w / 2 + 0.5, y + 0.5, x + w / 2 - 0.5, y + h - 0.5), f, 0.18)
        return lit
    pts = _rect(x - w / 2, y, x + w / 2, y + h)
    hk.cut(f, pts, depth, 1.5)
    z0 = -reveal
    # 外框：埋在窗洞側壁裡，斷面有一道內階
    hk.emit("paint", color, hk.sweep(pts, [(0.05, z0 - 1.0), (0.05, z0 + 0.4), (-0.5, z0 + 0.4), (-0.5, z0 - 0.2), (-0.9, z0 - 0.2), (-0.9, z0 - 1.0)]), f, sharp=50, jitter=0.05)
    # 窗扇：前後兩條軌道，一扇推開一點
    iw = w - 1.8
    lw = iw / panes + 0.6
    shift = rnd.uniform(-0.3, 0.3) * lw
    for i in range(panes):
        cx = x - iw / 2 + lw / 2 - 0.3 + i * (iw - lw + 0.6) / max(1, panes - 1)
        if i == 1:
            cx = min(x + iw / 2 - lw / 2, max(x - iw / 2 + lw / 2, cx + shift))
        zt = z0 - 0.45 - (i % 2) * 0.55
        leaf = _rect(cx - lw / 2, y + 0.9, cx + lw / 2, y + h - 0.9)
        hk.emit("paint", color, _frame(leaf, zt - 0.4, zt, 0.55), f, sharp=50)
        hk.emit("pane", GLASS, hk.fill(hk.offset_outline(leaf, -0.5), zt - 0.2), f, solid=False)
    if sill:
        # 窗台：薄薄一片往外斜的水泥台，前緣有滴水，底下會烘出水漬
        hk._sill(f, x, y, w - 2.0, z0, lambda vf: vf)
    room(f, x, y, w, h, depth - 0.2, rnd, lit, curtain)
    return lit


def st_grille(f, x, y, w, h, kind, seed, color=0x8e8c86, out=0.0):
    """鐵窗：flat 平貼窗外的直條、grid 方格、flower 上緣弧形花樣、cage 外推的籠子（頂上一片浪板、底下花台）。
    方管都是有厚度的實心條，每戶的樣式和顏色不一樣，舊的帶點鏽色。"""
    rnd = random.Random(seed)
    col = hk.shade(color, rnd.uniform(0.85, 1.0))
    t = 0.32
    if hk.is_low():
        if kind == "cage":
            hk.emit("paint", col, hk.cuboid(x - w / 2 - 0.6, x + w / 2 + 0.6, y - 1.0, y - 0.5, 0, out + 0.3, skip=("back",)), f)
            _quad("roof", NEUTRAL, [(x - w / 2 - 1, y + h + 1.2, 0), (x + w / 2 + 1, y + h + 1.2, 0), (x + w / 2 + 1, y + h + 0.2, out + 1.2), (x - w / 2 - 1, y + h + 0.2, out + 1.2)], f)
        return
    zf = out + 0.5 if kind == "cage" else 0.9
    bars = []
    x0, x1, y0, y1 = x - w / 2 - 0.6, x + w / 2 + 0.6, y - 0.8, y + h + 0.8
    # 外框
    bars += [hk.cuboid(x0, x1, y0, y0 + t * 1.4, zf - t, zf + t), hk.cuboid(x0, x1, y1 - t * 1.4, y1, zf - t, zf + t),
             hk.cuboid(x0, x0 + t * 1.4, y0, y1, zf - t, zf + t), hk.cuboid(x1 - t * 1.4, x1, y0, y1, zf - t, zf + t)]
    step = rnd.choice((1.15, 1.3, 1.5))
    n = max(2, int((x1 - x0) / step))
    top = y1 - (2.2 if kind == "flower" else 0)
    for i in range(1, n):
        bx = x0 + (x1 - x0) * i / n
        bars.append(hk.cuboid(bx - t / 2, bx + t / 2, y0, top, zf - t / 2, zf + t / 2, skip=("top", "bottom")))
    rows = 1 if kind == "flat" else 3
    for j in range(1, rows + 1):
        by = y0 + (top - y0) * j / (rows + 1)
        bars.append(hk.cuboid(x0, x1, by - t / 2, by + t / 2, zf - t / 2, zf + t / 2, skip=("left", "right")))
    if kind == "grid":
        m = max(3, int((y1 - y0) / step))
        for j in range(1, m):
            by = y0 + (y1 - y0) * j / m
            bars.append(hk.cuboid(x0, x1, by - 0.11, by + 0.11, zf - 0.11, zf + 0.11, skip=("left", "right")))
    emit_bars = hk.merge(*bars)
    hk.emit("paint", col, emit_bars, f, sharp=50, jitter=0.05)
    if kind == "flower":
        # 上緣一排半圓弧，像老鐵窗的花樣
        k = max(2, int((x1 - x0) / 6))
        for i in range(k):
            cx = x0 + (x1 - x0) * (i + 0.5) / k
            r = (x1 - x0) / k / 2 - 0.2
            arc = [(cx + math.cos(a / 12 * math.pi) * r, top + math.sin(a / 12 * math.pi) * min(r, 1.9), zf) for a in range(13)]
            hk.emit("paint", col, hk.tube(arc, 0.16, 4), f)
    if kind == "cage":
        # 外推鐵窗：兩側也是直條，底下是花台鐵板，頂上一片斜的浪板雨遮（有厚度，兩面都看得到）
        for sx in (x0, x1):
            sb = [hk.cuboid(sx - t / 2, sx + t / 2, y0, y1, 0, zf, skip=("back",))]
            for j in range(1, 4):
                sb.append(hk.cuboid(sx - t / 2, sx + t / 2, y0 + (y1 - y0) * j / 4 - t / 2, y0 + (y1 - y0) * j / 4 + t / 2, 0, zf, skip=("back",)))
            for zz in (zf * 0.33, zf * 0.66):
                sb.append(hk.cuboid(sx - t / 2, sx + t / 2, y0, y1, zz - t / 2, zz + t / 2, skip=("top", "bottom")))
            hk.emit("paint", col, hk.merge(*sb), f)
        hk.emit("paint", hk.shade(col, 0.8), hk.cuboid(x0, x1, y0 - 0.25, y0 + 0.1, 0, zf + 0.2, skip=("back",)), f)
        tin_sheet(f, x0 - 0.8, x1 + 0.8, y1 + 1.4, 0.0, y1 + 0.4, zf + 1.4, seed)


def tin_sheet(f, x0, x1, ya, za, yb, zb, seed, thick=0.28, wave=0.9, amp=0.32, key="roof", color=NEUTRAL):
    """一片浪板（雨遮、加蓋屋頂）：沿 x 起伏的波浪，上下兩面都有、四周封邊，從 (ya, za) 斜到 (yb, zb)。"""
    rnd = random.Random(seed * 17 + 3)
    if hk.is_low():
        _quad(key, color, [(x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb)], f)
        return
    n = max(4, int((x1 - x0) / wave * 2))
    dy, dz = yb - ya, zb - za
    L = math.hypot(dy, dz)
    ny, nz = dz / L, -dy / L   # 板面法線（朝上）
    if ny < 0:
        ny, nz = -ny, -nz
    verts, faces = [], []
    for side in (0, 1):
        for j in (0, 1):
            for i in range(n + 1):
                xx = x0 + (x1 - x0) * i / n
                wv = amp * math.sin(i * math.pi)   # 每格半個波
                off = wv + (0 if side == 0 else -thick)
                yy = (ya if j == 0 else yb) + ny * off
                zz = (za if j == 0 else zb) + nz * off
                verts.append((xx, yy, zz))
    row = n + 1
    top0, top1, bot0, bot1 = 0, row, 2 * row, 3 * row
    for i in range(n):
        faces.append([top0 + i, top0 + i + 1, top1 + i + 1, top1 + i])
        faces.append([bot0 + i, bot1 + i, bot1 + i + 1, bot0 + i + 1])
        faces.append([top1 + i, top1 + i + 1, bot1 + i + 1, bot1 + i])   # 前緣
        faces.append([top0 + i, bot0 + i, bot0 + i + 1, top0 + i + 1])   # 後緣
    faces.append([top0, top1, bot1, bot0])
    faces.append([top0 + n, bot0 + n, bot1 + n, top1 + n])
    hk.emit(key, hk.shade(color, rnd.uniform(0.9, 1.04)), (verts, faces), f, sharp=60, ao=0.5)


def canopy(f, x, y, w, depth, seed, kind="tin"):
    """窗上的雨遮：浪板斜斜伸出去，兩支角鋼斜撐；kind='poly' 是半透明的採光罩（看得穿的波浪板）。"""
    hk.emit("paint", 0x6c6e70, hk.cuboid(x - w / 2, x + w / 2, y, y + 0.5, 0, 0.6, skip=("back",)), f)
    if kind == "poly":
        if hk.is_low():
            _quad("glaze", 0x8aa0a8, [(x - w / 2, y + 0.8, 0), (x + w / 2, y + 0.8, 0), (x + w / 2, y - 1.4, depth), (x - w / 2, y - 1.4, depth)], f)
        else:
            tin_sheet(f, x - w / 2, x + w / 2, y + 0.8, 0.2, y - 1.4, depth, seed, thick=0.12, key="pane", color=0x6c8a94)
    else:
        tin_sheet(f, x - w / 2, x + w / 2, y + 0.8, 0.2, y - 1.4, depth, seed)
    if hk.is_low():
        return
    for k in (-1, 1):
        bx = x + k * (w / 2 - 1.2)
        hk.emit("paint", 0x55585a, hk.merge(hk.tube([(bx, y - 3.5, 0.2), (bx, y - 1.2, depth - 0.6)], 0.2, 4), hk.tube([(bx, y - 0.4, 0.2), (bx, y - 1.1, depth - 0.4)], 0.18, 4)), f)


def st_aircon(f, x, y, seed):
    """冷氣室外機（沿用 house_kit 的機殼，再加一條往下滴水的排水管）。"""
    hk.ac_unit(f, x, y, seed)
    if not hk.is_low():
        hk.emit("paint", 0xd8d6d0, hk.tube([(x - 2.4, y + 0.2, 1.4), (x - 2.4, y - 3.5, 1.4), (x - 2.0, y - 5.5, 0.6)], 0.16, 4), f)


def wires(f, spans, seed, x0):
    """沿著正面橫拉的電線：從左邊 x0 的鐵架拉到右邊 x = 21 的鐵架，中間下垂、離牆約 6.5（外推鐵窗、凸窗外面）。
    高度在 y 16 以上、左端不到 x = -18：騎樓上方的橫式招牌（y 1.5～14.5）與左邊伸出去的直式招牌前面都不能有東西。"""
    if hk.is_low():
        return
    x1 = SW / 2 - 2.0
    for y, z, sag, r in spans:
        pts = [(x0, y + 0.6, 0.6)]
        for i in range(1, 16):
            u = i / 16
            pts.append((x0 + (x1 - x0) * u, y - sag * 4 * u * (1 - u) + 0.15 * math.sin(u * 9 + seed), z + 0.3 * math.sin(u * 3.1 + seed)))
        pts.append((x1, y + 0.6, 0.6))
        hk.emit("paint", 0x1c1d1e, hk.tube(pts, r, 4), f, ao=0.3)
    # 兩端掛電線的鐵架，左邊鐵架上方一個接線盒
    ys = [s[0] for s in spans]
    for bx in (x0, x1):
        hk.emit("paint", 0x5a5c5e, hk.cuboid(bx - 0.25, bx + 0.25, min(ys) - 1.0, max(ys) + 1.8, 0, 0.6, skip=("back",)), f)
    hk.emit("paint", 0x7e807c, hk.bevel_box(2.4, 3.2, 1.4, 0.15, (x0, max(ys) + 2.2, 0.7)), f)


def rolling_shutter(f, x, y, w, h, seed, up=0.0, color=0xb4b6b2):
    """鐵捲門：上面的捲軸箱、兩側導軌、一片片橫向的波浪鋼片、最下面的底桿與把手。
    up 是拉起來多少（0 全關），拉起來的下面看得到亮著的店裡。"""
    rnd = random.Random(seed)
    bottom = y + h * up
    col = hk.shade(color, rnd.uniform(0.9, 1.05))
    hk.emit("paint", hk.shade(col, 0.9), hk.bevel_box(w + 2.0, 3.4, 3.0, 0.3, (x, y + h, 1.2)), f, sharp=40)
    for k in (-1, 1):
        gx = x + k * (w / 2 + 0.5)
        hk.emit("paint", hk.shade(col, 0.75), hk.cuboid(gx - 0.5, gx + 0.5, y, y + h, 0, 1.0, skip=("back",)), f)
    if up > 0.95:
        return   # 整片捲進箱子裡了，只剩捲軸箱與導軌
    if hk.is_low():
        _quad("paint", col, _rect(x - w / 2, bottom, x + w / 2, y + h), f, 0.45)
        return
    # 鋼片：每片高 1.0，斷面是淺淺的 S 形；整面做成一片起伏的面，加上底桿
    verts, faces = [], []
    n = max(2, int((y + h - bottom) / 0.5))
    for j in range(n + 1):
        yy = bottom + (y + h - bottom) * j / n
        zz = 0.45 + (0.18 if j % 2 else -0.05) + 0.03 * math.sin(j * 2.3)
        verts += [(x - w / 2, yy, zz), (x + w / 2, yy, zz)]
    for j in range(n):
        faces.append([j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2])
    hk.emit("paint", col, (verts, faces), f, solid=False, sharp=20, jitter=0.03)
    hk.emit("paint", hk.shade(col, 0.6), hk.cuboid(x - w / 2, x + w / 2, bottom - 0.2, bottom + 0.6, 0.2, 0.9, skip=("back",)), f)
    for k in (-1, 1):
        hk.emit("paint", 0x3a3a3a, hk.tube([(x + k * w / 4, bottom + 0.9, 0.8), (x + k * w / 4, bottom + 0.9, 1.4), (x + k * w / 4 + 1.2, bottom + 0.9, 1.4), (x + k * w / 4 + 1.2, bottom + 0.9, 0.8)], 0.14, 4), f)
    # 鏽水與塗鴉不畫，鏽斑交給頂點色：底部一段比較暗
    hk.emit("paint", hk.shade(col, 0.7), ([(x - w / 2, bottom, 0.5), (x + w / 2, bottom, 0.5), (x + w / 2, bottom + 2.5, 0.42), (x - w / 2, bottom + 2.5, 0.42)], [[0, 1, 2, 3]]), f, solid=False)


def shop_inside(f, x, w, h, seed, light, depth=30.0, kind="grocery"):
    """亮著的店裡：後牆、側牆、天花板一排日光燈、貨架與一格格貨品、櫃台。全部發光（夜裡從騎樓看進去是亮的）。"""
    if hk.is_low():
        _quad("glow", hk.shade(light, 0.8), _rect(x - w / 2 + 0.5, 0.5, x + w / 2 - 0.5, h - 0.5), f, -0.4)
        return
    rnd = random.Random(seed)
    back = -depth
    x0, x1 = x - w / 2 + 0.2, x + w / 2 - 0.2
    _quad("glow", hk.shade(light, 0.72), _rect(x0, 0, x1, h), f, back)
    hk.emit("glow", hk.shade(light, 0.55), ([(x0, 0, back), (x0, 0, -0.3), (x0, h, -0.3), (x0, h, back)], [[0, 1, 2, 3]]), f, solid=False)
    hk.emit("glow", hk.shade(light, 0.55), ([(x1, 0, -0.3), (x1, 0, back), (x1, h, back), (x1, h, -0.3)], [[0, 1, 2, 3]]), f, solid=False)
    hk.emit("glow", hk.shade(light, 0.85), ([(x0, h, back), (x0, h, -0.3), (x1, h, -0.3), (x1, h, back)], [[0, 3, 2, 1]]), f, solid=False)
    hk.emit("glow", hk.shade(light, 0.4), ([(x0, 0.05, back), (x1, 0.05, back), (x1, 0.05, -0.3), (x0, 0.05, -0.3)], [[0, 3, 2, 1]]), f, solid=False)
    for zz in range(int(-depth + 4), -2, 7):
        hk.emit("glow", hk.shade(light, 1.35), hk.cuboid(x - w / 4, x + w / 4, h - 0.6, h - 0.1, zz - 0.4, zz + 0.4, skip=("top",)), f)
    goods = (0xc8b070, 0x7aa0b8, 0xd07050, 0xe8e0d0, 0x6a9a60, 0xe0c040, 0xb05860)
    if kind == "eatery":
        # 小吃店：幾張桌子、圓凳，後面一排冰箱
        for i in range(3):
            tz = back + 8 + i * 6.5
            tx = x + rnd.uniform(-w / 5, w / 5)
            hk.emit("glow", hk.shade(0xc8c0b0, 0.7), hk.bevel_box(7, 0.4, 4.4, 0.1, (tx, 7.0, tz)), f)
            for k in (-1, 1):
                hk.emit("glow", hk.shade(0x9a3a30, 0.6), hk.cuboid(tx + k * 4.6 - 0.8, tx + k * 4.6 + 0.8, 0, 4.4, tz - 0.8, tz + 0.8, skip=("bottom",)), f)
        for i in range(3):
            fx = x0 + 3 + i * 6
            hk.emit("glow", hk.shade(0xdce8f0, 0.7), hk.cuboid(fx, fx + 5.5, 0, 17, back + 0.2, back + 5, skip=("back", "bottom")), f)
        # 後牆的菜單板（只有色塊，不寫字）、門口的攤車（不鏽鋼台面、湯鍋）、三盞吊燈
        for i in range(4):
            mx = x + 2 + i * 4.2
            hk.emit("glow", hk.shade(rnd.choice((0xd84a30, 0xf0d070, 0xe8e0d0)), 0.55), hk.cuboid(mx, mx + 3.6, 17, 22, back + 0.1, back + 0.3, skip=("back",)), f)
        cart = x + w / 2 - 8
        hk.emit("glow", hk.shade(0xb8bcc0, 0.6), hk.bevel_box(12, 8.5, 5, 0.2, (cart, 0, -4)), f)
        hk.emit("glow", hk.shade(0x9a9ea2, 0.7), hk.cuboid(cart - 6.2, cart + 6.2, 8.5, 9.0, -6.8, -1.2), f)
        for k in (-1, 1):
            pv, pf = hk.lathe([(0.02, 0), (1.9, 0.1), (2.0, 2.4), (2.1, 2.6)], 24)
            hk.emit("glow", hk.shade(0xc8ccd0, 0.55), ([(p[0] + cart + k * 3, p[1] + 9.0, p[2] - 4) for p in pv], pf), f)
        for i in range(3):
            lz = back + 7 + i * 8
            hk.emit("glow", 0x3a3430, hk.tube([(x, h, lz), (x, h - 4, lz)], 0.08, 4), f)
            lv, lf = hk.lathe([(0.3, 1.4), (1.6, 0.3), (1.7, 0.0)], 24)
            hk.emit("glow", hk.shade(0xffd8a0, 0.9), ([(p[0] + x, p[1] + h - 5.4, p[2] + lz) for p in lv], lf), f)
        return
    # 雜貨／藥妝：兩側高貨架，中間一排矮架，前面櫃台
    for sx in (x0 + 0.2, x1 - 4.2):
        hk.emit("glow", hk.shade(0xd0ccc4, 0.55), hk.cuboid(sx, sx + 4, 0, 20, back + 2, -6, skip=("bottom",)), f)
        for j in range(5):
            for k in range(6):
                if rnd.random() < 0.8:
                    gz = back + 3 + k * ((depth - 9) / 6)
                    gy = 2 + j * 3.6
                    hk.emit("glow", hk.shade(rnd.choice(goods), rnd.uniform(0.5, 0.8)), hk.cuboid(sx + (4.05 if sx < x else -0.6), sx + (4.6 if sx < x else -0.05), gy, gy + rnd.uniform(1.4, 3.0), gz, gz + rnd.uniform(1.5, 3.2), skip=("bottom",)), f)
    hk.emit("glow", hk.shade(0xd8d0c0, 0.5), hk.cuboid(x - 5, x + 5, 0, 8, back + 10, back + 22, skip=("bottom",)), f)
    for k in range(8):
        gz = back + 10.5 + k * 1.4
        hk.emit("glow", hk.shade(rnd.choice(goods), 0.65), hk.cuboid(x - 4.5, x + 4.5, 8, 8 + rnd.uniform(1.0, 2.4), gz, gz + 1.0, skip=("bottom",)), f)
    hk.emit("glow", hk.shade(0x8a7a6a, 0.55), hk.bevel_box(12, 9, 4, 0.2, (x + w / 2 - 9, 0, -7)), f)


def block(key, ups, seed, color=NEUTRAL):
    """樓上的量體（底面就是騎樓天花板）＋一樓店面後面的量體；回傳 (樓上正面, 一樓正面, 樓上量體)。
    兩側和隔壁戶貼在一起，只有正面切細烘雨痕與水漬。"""
    up = hk.volume(key, SW, ups * SF, SD, (0, SG, -SD / 2), color, round_r=0.35, grid=(4.4, 3.8), below=0.0, fine_sides=(0, 1, 3))
    up.base = 0.0   # 牆腳髒污從地面算，不要在二樓樓板那一圈變黑
    gr = hk.volume(key, SW, SG + 0.5, SD - SA, (0, 0, -SA - (SD - SA) / 2), color, round_r=0.0, grid=(3.8, 3.4), below=12.0, fine_sides=(0,))
    # 兩側：排在中間時被隔壁戶擋住，在街角整面露出來，所以也有雨痕、幾扇小窗（樓梯間、浴室）和落水管
    rnd = random.Random(seed * 41)
    for side in (1, 3):
        fs = up.face(side)
        if hk.is_low():
            continue
        for k in range(ups):
            # 每層一到兩扇小窗（樓梯間、浴室），位置錯開
            for _ in range(1 + (rnd.random() < 0.45)):
                hk.window(fs, rnd.uniform(-18, 16), k * SF + rnd.uniform(9, 13), rnd.choice((6, 8, 10)), rnd.choice((8, 10)), "flat",
                          frame=ALU_DARK, surround=False, detail=False, seed=seed * 10 + side * 3 + k + _ * 7)
        # 補過的抹灰：微微凸起、顏色深淺不一的幾塊（有厚度、邊緣倒角，不是平貼的片）
        for _ in range(3 + rnd.randrange(3)):
            pw, ph = rnd.uniform(5, 14), rnd.uniform(3, 9)
            px, py = rnd.uniform(-22 + pw / 2, 22 - pw / 2), rnd.uniform(1, ups * SF - ph - 1)
            hk.emit(key, hk.shade(color, rnd.uniform(0.78, 0.92)), hk.bevel_box(pw, ph, 0.3, 0.1, (px, py, 0.05)), fs, weather=up)
        px = rnd.uniform(-24, -14)
        hk.pipe_run(fs, [(px, -SG - 3, 0.5), (px, ups * SF + 1, 0.5)], 0.42, 0x8e9088)
    return up.face(0), gr.face(0), up


def arcade(floor_h, floor_col, col_key, seed, lamp=0xf2f0e6):
    """騎樓：每戶高低不同的地坪（前緣倒角）、兩根包覆的柱子與深色柱腳、前緣大梁、天花板的日光燈。"""
    span = hk._Span(0.0, SG)
    rnd = random.Random(seed)
    hk.emit("ashlar", floor_col, hk.bevel_box(SW, floor_h + 4, SA + 0.4, 0.3, (0, -4, -SA / 2 + 0.2)), None, sharp=35, jitter=0.04)
    for k in (-1, 1):
        cx = k * (SW / 2 - 2.6)
        hk.emit(col_key, hk.shade(NEUTRAL, rnd.uniform(0.92, 1.02)), hk.bevel_box(5.0, SG - floor_h, 5.0, 0.35, (cx, floor_h, -2.8)), None, weather=span)
        hk.emit("paint", 0x45403c, hk.bevel_box(5.4, 3.2, 5.4, 0.25, (cx, floor_h - 0.2, -2.8)), None, sharp=35)
    hk.emit(col_key, NEUTRAL, hk.bevel_box(SW, 3.4, 3.2, 0.3, (0, SG - 3.4, -1.6)), None, weather=span)
    if not hk.is_low():
        hk.emit("glow", lamp, hk.cuboid(-6, 6, SG - 0.8, SG - 0.2, -SA / 2 - 0.35, -SA / 2 + 0.35, skip=("top",)), None)
        hk.emit("paint", 0xd8d8d0, hk.cuboid(-6.6, 6.6, SG - 0.25, SG, -SA / 2 - 0.8, -SA / 2 + 0.8, skip=("top",)), None)


def floor_lines(f, ups, depth=0.8, key="ashlar", color=0xb8b2a8):
    """樓板線：每層樓板在正面凸出一道，上緣倒角，底下烘一點陰影。"""
    for k in range(1, ups):
        hk.emit(key, color, hk.bevel_box(SW, 1.5, depth * 2, 0.25, (0, k * SF - 1.2, 0)), f, sharp=35)


def grooves(f, y0, y1, step=3.2):
    """洗石子牆的分割縫：一條條微凸的橫帶（老街屋常見），中間斷開窗洞由挖洞處理。"""
    if hk.is_low():
        return
    strips = []
    y = y0
    while y < y1 - 0.5:
        strips.append(hk.cuboid(-SW / 2, SW / 2, y, y + step - 0.4, 0.0, 0.22, skip=("back",)))
        y += step
    hk.emit("ashlar*", NEUTRAL, hk.merge(*strips), f, sharp=30, weather=f.volume)


def water_tank(x, y, z, seed, kind="steel", legs=4.0):
    """屋頂水塔：不鏽鋼桶（兩道環箍、弧形頂蓋與人孔）或塑膠桶，底下角鋼架與爬梯；圓周 24 段。"""
    rnd = random.Random(seed)
    seg = 12 if hk.is_low() else 24
    r, body = (5.2, 9.0) if kind == "steel" else (4.6, 8.4)
    if kind == "steel":
        prof = [(0.02, 0), (r - 0.3, 0), (r, 0.4), (r, body - 0.4), (r - 0.25, body), (r * 0.62, body + 1.3), (1.4, body + 1.8), (1.4, body + 2.4), (0.02, body + 2.5)]
        col = hk.shade(0xc6cacc, rnd.uniform(0.85, 1.0))
    else:
        prof = [(0.02, 0), (r - 1.0, 0), (r - 0.2, 0.6), (r, 2.0), (r, body - 1.4), (r - 0.6, body), (1.8, body + 1.0), (1.8, body + 1.8), (0.02, body + 1.9)]
        col = rnd.choice((0x3f6ea8, 0xd8c69c, 0x4a8a9a))
    v, fc = hk.lathe(prof, seg)
    hk.emit("paint", col, ([(p[0] + x, p[1] + y + legs, p[2] + z) for p in v], fc), None, sharp=50)
    stand = [hk.cuboid(x + a - 0.35, x + a + 0.35, y, y + legs, z + b - 0.35, z + b + 0.35) for a in (-r * 0.7, r * 0.7) for b in (-r * 0.7, r * 0.7)]
    stand.append(hk.cuboid(x - r * 0.75, x + r * 0.75, y + legs - 0.6, y + legs, z - r * 0.75, z + r * 0.75))
    hk.emit("paint", 0x6a6460, hk.merge(*stand), None)
    if hk.is_low():
        return
    if kind == "steel":
        for yy in (body * 0.33, body * 0.66):
            ring = [(x + math.cos(i / 24 * TAU) * (r + 0.12), y + legs + yy, z + math.sin(i / 24 * TAU) * (r + 0.12)) for i in range(24)]
            hk.emit("paint", hk.shade(col, 0.85), hk.tube(ring, 0.18, 4, closed=True), None)
    # 爬梯與進出水管
    lx = x + r + 0.6
    rails = [hk.cuboid(lx - 0.15, lx + 0.15, y, y + legs + body, z + k * 1.2 - 0.15, z + k * 1.2 + 0.15) for k in (-1, 1)]
    rails += [hk.cuboid(lx - 0.12, lx + 0.12, y + 1.2 + j * 1.6, y + 1.4 + j * 1.6, z - 1.2, z + 1.2) for j in range(int((legs + body) / 1.6))]
    hk.emit("paint", 0x7a7470, hk.merge(*rails), None)
    hk.emit("paint", 0x9a9c98, hk.tube([(x - r * 0.4, y + legs + 0.3, z + r * 0.4), (x - r * 0.4, y + 0.8, z + r * 0.4), (x - r * 0.4 - 6, y + 0.8, z + r * 0.4)], 0.4, 6), None)


def tin_house(x0, x1, z0, z1, y, h, seed, window=True):
    """頂樓鐵皮加蓋：角落鋼柱、浪板牆（照片材質的直紋）、往前斜的浪板屋頂（有厚度、出簷、兩面都看得到）、
    一扇鋁門與一扇小窗。"""
    rnd = random.Random(seed)
    col = hk.shade(NEUTRAL, rnd.uniform(0.9, 1.0))
    t = 0.45
    walls = [hk.cuboid(x0, x1, y, y + h, z1 - t, z1), hk.cuboid(x0, x1, y, y + h + 2.0, z0, z0 + t),
             hk.cuboid(x0, x0 + t, y, y + h + 1.0, z0, z1), hk.cuboid(x1 - t, x1, y, y + h + 1.0, z0, z1)]
    hk.emit("roof", col, hk.merge(*walls), None, sharp=40, ao=0.6)
    posts = [hk.cuboid(px - 0.5, px + 0.5, y, y + h + 1, pz - 0.5, pz + 0.5) for px in (x0, x1) for pz in (z0, z1)]
    hk.emit("paint", 0x5c5650, hk.merge(*posts), None)
    world = hk.Facade(0, 0)
    tin_sheet(world, x0 - 1.5, x1 + 1.5, y + h + 2.6, z0 - 1.5, y + h + 0.4, z1 + 3.0, seed + 1, thick=0.3, wave=1.0, amp=0.4)
    fr = hk.Facade(0, z1, (0, y, 0))
    dx = x0 + 5
    hk.emit("paint", 0x8c8e8a, hk.cuboid(dx - 3.5, dx + 3.5, 0, 20, 0, 0.35, skip=("back",)), fr)
    if not hk.is_low():
        hk.emit("paint", 0x6a6c68, _frame(_rect(dx - 3.5, 0, dx + 3.5, 20), 0.0, 0.6, 0.5), fr)
        hk.emit("iron", 0x2a2a2a, hk.cuboid(dx + 2.2, dx + 2.8, 9.5, 10.0, 0.35, 0.8), fr)
    if window:
        wx = (x1 + dx) / 2 + 2
        rnd2 = random.Random(seed * 3)
        lit = rnd2.random() < 0.7
        _quad("glow" if lit else "glaze", light_of(rnd2) if lit else 0x303a42, _rect(wx - 5, 9, wx + 5, 16), fr, 0.1)
        if not hk.is_low():
            hk.emit("paint", ALU, _frame(_rect(wx - 5.4, 8.6, wx + 5.4, 16.4), 0.0, 0.5, 0.5), fr)
            hk.emit("pane", GLASS, hk.fill(_rect(wx - 5, 9, wx + 5, 16), 0.3), fr, solid=False)
            hk.emit("paint", ALU, hk.cuboid(wx - 0.2, wx + 0.2, 9, 16, 0.1, 0.45), fr)


def roof_hut(x, z, y, w, d, h, seed):
    """樓梯間或機房：小量體、壓頂、一扇鐵門、一個通風百葉。"""
    v = hk.volume("ashlar*", w, h, d, (x, y, z), NEUTRAL, round_r=0.3, grid=(4.0, 3.6), below=2.0, fine_sides=(0, 1, 3))
    fr = v.face(0)
    hk.emit("ashlar", NEUTRAL, hk.bevel_box(w + 1.2, 1.0, d + 1.2, 0.3, (x, y + h, z)), None, sharp=35)
    hk.emit("paint", 0x6c7a72, hk.cuboid(-3.5, 3.5, 0.3, 20, 0, 0.4, skip=("back",)), fr)
    if not hk.is_low():
        hk.emit("paint", 0x4a5650, _frame(_rect(-3.5, 0.3, 3.5, 20), 0.0, 0.7, 0.55), fr)
        hk.emit("iron", 0x2a2a2a, hk.cuboid(2.2, 2.8, 10, 10.6, 0.4, 0.9), fr)
    return v


def antenna(x, y, z, seed):
    """屋頂天線：一根桿子、兩三支橫桿。"""
    if hk.is_low():
        return
    rnd = random.Random(seed)
    hk.emit("paint", 0x8a8c8e, hk.tube([(x, y, z), (x, y + 18, z)], 0.25, 6), None)
    for j in range(3):
        yy = y + 10 + j * 2.6
        L = 5.0 - j * 1.2
        hk.emit("paint", 0x8a8c8e, hk.tube([(x - L, yy, z + rnd.uniform(-0.3, 0.3)), (x + L, yy, z)], 0.12, 4), None)


def st_laundry(f, x0, x1, y, z, seed):
    """曬衣桿與幾件衣服：衣服是有垂墜和皺褶的布片（雙面），不是方塊。"""
    if hk.is_low():
        return
    rnd = random.Random(seed)
    hk.emit("paint", 0xb8bcbe, hk.tube([(x0, y, z), (x1, y, z)], 0.18, 6), f)
    x = x0 + 1.0
    while x < x1 - 3:
        cw = rnd.uniform(2.6, 4.6)
        ch = rnd.uniform(4.0, 7.5)
        col = rnd.choice((0xe8e4d8, 0x5070a0, 0xc05040, 0xe0c060, 0x6a9a70, 0x3a3a40, 0xd8a0b0))
        verts, faces = [], []
        cols, rows = 5, 4
        for j in range(rows + 1):
            t = j / rows
            for i in range(cols + 1):
                u = i / cols
                xx = x + cw * u
                yy = y - 0.2 - ch * t * (1 - 0.08 * math.sin(u * math.pi))
                zz = z + 0.35 * math.sin(u * 2 * TAU + j) * t + 0.15 * t
                verts.append((xx, yy, zz))
        for j in range(rows):
            for i in range(cols):
                a = j * (cols + 1) + i
                faces.append([a, a + 1, a + cols + 2, a + cols + 1])
        hk.emit("cloth/double", hk.shade(col, 0.8), hk.orient((verts, faces), Vector((0, 0, 1))), f, solid=False, sharp=80)
        x += cw + rnd.uniform(0.6, 1.8)


def st_balcony(f, y, seed, kind="rail", laundry_on=False, plants=0):
    """陽台：懸挑樓板（前緣滴水）、矮牆與壓頂、上面鐵欄杆；cage 是整個用鐵窗包起來的外推陽台。
    後面是落地的鋁門，有的曬衣服、有的放盆栽。"""
    rnd = random.Random(seed)
    dep = 6.0
    hk.emit("ashlar", NEUTRAL, hk.bevel_box(SW - 1.0, 1.4, dep, 0.3, (0, y - 1.4, dep / 2)), f, sharp=35)
    hk.emit("ashlar*", NEUTRAL, hk.bevel_box(SW - 1.0, 4.8, 0.9, 0.25, (0, y, dep - 0.45)), f, weather=hk._Span(0.0, y + SG + 5))
    for k in (-1, 1):
        hk.emit("ashlar*", NEUTRAL, hk.bevel_box(0.9, 4.8, dep - 0.9, 0.2, (k * (SW / 2 - 0.95), y, (dep - 0.9) / 2)), f)
    col = rnd.choice((0x3a3d40, 0x8e8c86, 0x2f4a3a, 0x6a5040))
    if kind == "cage":
        if hk.is_low():
            hk.emit("paint", col, hk.cuboid(-SW / 2 + 0.5, SW / 2 - 0.5, y + 4.8, y + SF - 1.5, dep - 0.3, dep, skip=("back", "bottom")), f, solid=False)
        else:
            bars = []
            n = int((SW - 2) / 1.3)
            for i in range(n + 1):
                bx = -SW / 2 + 1 + (SW - 2) * i / n
                bars.append(hk.cuboid(bx - 0.15, bx + 0.15, y + 4.8, y + SF - 1.6, dep - 0.6, dep - 0.3, skip=("top", "bottom")))
            for yy in (y + 4.8, y + 13, y + 21, y + SF - 1.9):
                bars.append(hk.cuboid(-SW / 2 + 0.6, SW / 2 - 0.6, yy, yy + 0.35, dep - 0.7, dep - 0.2))
            for sx in (-SW / 2 + 0.6, SW / 2 - 0.6):
                for zz in (1.8, 3.6):
                    bars.append(hk.cuboid(sx - 0.15, sx + 0.15, y + 4.8, y + SF - 1.6, zz - 0.15, zz + 0.15))
            hk.emit("paint", col, hk.merge(*bars), f, jitter=0.05)
        tin_sheet(f, -SW / 2, SW / 2, y + SF - 0.6, 0.2, y + SF - 1.6, dep + 0.8, seed)
    else:
        if not hk.is_low():
            bars = [hk.tube([(-SW / 2 + 1.2, y + 9.2, dep - 0.45), (SW / 2 - 1.2, y + 9.2, dep - 0.45)], 0.3, 8)]
            n = int((SW - 3) / 1.4)
            for i in range(n + 1):
                bx = -SW / 2 + 1.5 + (SW - 3) * i / n
                bars.append(hk.cuboid(bx - 0.14, bx + 0.14, y + 4.8, y + 9.0, dep - 0.6, dep - 0.3, skip=("top", "bottom")))
            hk.emit("paint", col, hk.merge(*bars), f)
    alu_window(f, -3, y + 0.4, 30, 21, seed + 5, panes=2, sill=False, depth=12.0)
    if laundry_on:
        st_laundry(f, -SW / 2 + 2, SW / 2 - 2, y + SF - 5, dep - 2.0, seed + 9)
    for i in range(0 if hk.is_low() else plants):
        px = rnd.uniform(-SW / 2 + 4, SW / 2 - 4)
        hk.planter(tuple(f.at(px, y, dep - 2.4)), rnd.uniform(1.2, 1.8), 2.4, seed=seed + 20 + i, color=rnd.choice((0xb0623c, 0x8a8a84, 0x3a5a7a)))


def bay_window(f, x, y, w, h, seed):
    """凸窗：外推的小量體（底下烘一圈髒污）、三面鋁窗中間一扇大的、上下壓頂板，後面的主牆也挖開看得到房間。"""
    dep = 4.5
    wy = SG + y
    v = hk.volume("wall*", w, h, dep, (x + f.o.x, wy, dep / 2), NEUTRAL, round_r=0.3, grid=(3.6, 3.4), below=0.0, fine_sides=(0,))
    v.base = wy - 1.0
    fb = v.face(0)
    hk.emit("ashlar", NEUTRAL, hk.bevel_box(w + 1.2, 1.0, dep + 1.0, 0.3, (x, y + h, dep / 2 + 0.2)), f, sharp=35)
    hk.emit("ashlar", NEUTRAL, hk.bevel_box(w + 1.2, 1.0, dep + 1.0, 0.3, (x, y - 1.0, dep / 2 + 0.2)), f, sharp=35)
    hk.cut(f, _rect(x - w / 2 + 2, y + 2, x + w / 2 - 2, y + h - 2), 8.0, 0.5)
    alu_window(fb, 0, 2.5, w - 5, h - 5, seed, panes=3, sill=False, depth=dep + 9.5)


def street0():
    """四樓磁磚透天、一樓鐵捲門全關：二樓一扇大鋁窗配平貼直條鐵窗與浪板雨遮，三樓花樣鐵窗配採光罩，
    四樓兩扇小窗（一扇外推鐵窗），冷氣掛在窗下；頂樓樓梯間、不鏽鋼水塔、天線。"""
    ups = 3
    f, gf, up = block("wall*", ups, 1)
    arcade(1.6, 0xb8a898, "ashlar", 2)
    rolling_shutter(gf, 2, 0, 34, 27, 3)
    hk.emit("ashlar", NEUTRAL, hk.bevel_box(8, 26, 0.6, 0.2, (-SW / 2 + 5, 0, 0.3)), gf)   # 旁邊上樓的小門框
    hk.emit("paint", 0x5a4a3c, hk.cuboid(-SW / 2 + 1.8, -SW / 2 + 8.2, 0.5, 24, 0.3, 0.7, skip=("back",)), gf)
    hk.meter_box(gf, -SW / 2 + 5, 26.5)
    floor_lines(f, ups)
    # 二樓窗台抬到 14：下面 y 1.5～14 是遊戲端掛橫式招牌的位置
    alu_window(f, 3, 14, 28, 13, 11, panes=2)
    st_grille(f, 3, 14, 28, 13, "flat", 12, color=0x8e8c86)
    canopy(f, 3, 28.6, 32, 6.0, 13)
    st_aircon(f, 13, SF + 2, 14)
    alu_window(f, 1, SF + 9, 30, 15, 21, panes=3)
    st_grille(f, 1, SF + 9, 30, 15, "flower", 22, color=0x4a5a50)
    canopy(f, 1, SF + 26.0, 34, 6.0, 23, kind="poly")
    alu_window(f, -10, 2 * SF + 9, 14, 14, 31, panes=2)
    st_grille(f, -10, 2 * SF + 9, 14, 14, "cage", 32, color=0x8a6a50, out=4.0)
    alu_window(f, 11, 2 * SF + 9, 14, 14, 33, panes=2, color=ALU_DARK, curtain="drawn")
    st_aircon(f, 11, 2 * SF + 2, 34)
    wires(f, [(18.0, 6.5, 1.4, 0.14), (19.5, 7.0, 2.0, 0.12), (18.8, 7.4, 1.1, 0.18)], 5, -13.5)
    hk.pipe_run(f, [(SW / 2 - 1.5, 15, 0.5), (SW / 2 - 1.5, ups * SF + 1, 0.5)], 0.45, 0x8a8c88)
    top = SG + ups * SF
    hk.parapet(up, 5.0, NEUTRAL, NEUTRAL, key="wall*")
    roof_hut(-9, -40, top, 16, 16, 26, 6)
    water_tank(10, top, -22, 7)
    antenna(16, top, -48, 8)


def street1():
    """三樓洗石子老屋、一樓亮著的小吃店（看得進去的桌椅與冰箱）：二樓兩扇古銅鋁窗配外推鐵窗，
    三樓一扇大窗配舊的鏽色直條鐵窗與浪板雨遮；整個頂樓是鐵皮加蓋，上面一個塑膠水塔。"""
    ups = 2
    f, gf, up = block("ashlar*", ups, 2)
    arcade(0.8, 0x9a8a7a, "ashlar", 3, lamp=0xffe0b0)
    grooves(f, 0.6, ups * SF - 0.4)
    # 一樓：整面打開，鐵捲門捲在上面的箱子裡
    hk.cut(gf, _rect(-19, 0, 19, 29), 30.0, 1.0)
    rolling_shutter(gf, 0, 0, 38, 29, 4, up=1.0)
    shop_inside(gf, 0, 38, 29, 5, 0xffd8a0, depth=29.5, kind="eatery")
    hk.emit("paint", 0xb8b4aa, hk.cuboid(-19, 19, 0, 0.4, -0.5, 0.6, skip=("bottom",)), gf)
    floor_lines(f, ups, key="ashlar*")
    alu_window(f, -10.5, 14, 16, 12, 41, panes=2, color=ALU_DARK)
    st_grille(f, -10.5, 14, 16, 12, "cage", 42, color=0x8a8882, out=4.5)
    alu_window(f, 11, 14, 16, 12, 43, panes=2, color=ALU_DARK)
    st_grille(f, 11, 14, 16, 12, "cage", 44, color=0x5c6a62, out=4.5)
    alu_window(f, 0, SF + 9, 32, 15, 45, panes=3, color=ALU_DARK)
    st_grille(f, 0, SF + 9, 32, 15, "flat", 46, color=0x7a5a44)
    canopy(f, 0, SF + 26.0, 36, 7.0, 47)
    st_aircon(f, -14, SF + 2.5, 48)
    wires(f, [(18.5, 6.5, 1.8, 0.16), (20.0, 7.2, 1.2, 0.12)], 9, 0.5)
    top = SG + ups * SF
    hk.parapet(up, 3.0, NEUTRAL, NEUTRAL, key="ashlar*")
    tin_house(-21, 21, -50, -6, top, 24, 10)
    water_tank(-12, top + 27.5, -36, 11, kind="poly", legs=1.5)
    antenna(15, top + 27, -44, 12)


def street2():
    """五樓陽台公寓式透天、一樓亮著冷白光的店（玻璃門面、貨架）：每層陽台不一樣，
    兩層是鐵欄杆（一層曬衣服、一層放盆栽）、兩層是鐵窗包起來的外推陽台；頂樓兩個水塔與天線。"""
    ups = 4
    f, gf, up = block("wall*", ups, 3)
    arcade(2.2, 0xa89c90, "ashlar", 4, lamp=0xe8f0ff)
    # 一樓店面：鋁框大玻璃與推門，後面是亮的貨架
    hk.cut(gf, _rect(-20, 0, 20, 28), 30.0, 1.0)
    shop_inside(gf, 0, 40, 28, 6, 0xeef4ff, depth=29.5, kind="grocery")
    if not hk.is_low():
        hk.emit("paint", ALU, _frame(_rect(-20, 0, 20, 28), -1.2, 0.0, 0.8), gf, sharp=50)
        mull = [hk.cuboid(xx - 0.4, xx + 0.4, 0, 28, -1.1, -0.2) for xx in (-10, 4, 12)]
        mull.append(hk.cuboid(-20, 20, 22, 22.8, -1.1, -0.2))
        hk.emit("paint", ALU, hk.merge(*mull), gf)
        for a0, a1 in ((-19.2, -10.4), (-9.6, 3.6), (4.4, 11.6), (12.4, 19.2)):
            hk.emit("pane", GLASS, hk.fill(_rect(a0, 0.8, a1, 21.8), -0.7), gf, solid=False)
        hk.emit("pane", GLASS, hk.fill(_rect(-19.2, 23.0, 19.2, 27.2), -0.7), gf, solid=False)
        hk.emit("iron", 0x9a9c9c, hk.tube([(2.6, 8, 0.2), (2.6, 14, 0.2)], 0.2, 6), gf)
    floor_lines(f, ups)
    # 二樓不做陽台：前面掛橫式招牌，陽台會把招牌擋住；改成一扇大窗配方格鐵窗
    alu_window(f, -2, 14, 30, 13, 51, panes=3)
    st_grille(f, -2, 14, 30, 13, "grid", 56, color=0x86847e)
    st_balcony(f, SF, 52, "cage", plants=2)
    st_balcony(f, 2 * SF, 53, "rail", laundry_on=True)
    st_balcony(f, 3 * SF, 54, "cage", plants=1)
    st_aircon(f, 17, 3 * SF - 7, 55)
    top = SG + ups * SF
    hk.parapet(up, 5.0, NEUTRAL, NEUTRAL, key="wall*")
    water_tank(-10, top, -30, 14, kind="poly")
    water_tank(6, top, -34, 15, kind="poly")
    antenna(14, top, -16, 16)
    hk.emit("paint", 0x8a8a86, hk.cuboid(-18, -4, top, top + 3.5, -52, -44), None)   # 太陽能熱水器的底座


def street3():
    """六樓窄高透天、一樓鐵捲門拉起三分之一（下面透出店裡的燈）：二樓、四樓是凸窗，三、五、六樓是內縮鋁窗
    配不同的鐵窗，冷氣沿右邊一路往上掛；頂樓機房、高架的不鏽鋼水塔。"""
    ups = 5
    f, gf, up = block("wall*", ups, 4)
    arcade(1.2, 0xc0b0a0, "ashlar", 5)
    hk.cut(gf, _rect(-18, 0, 18, 28), 28.0, 1.0)
    shop_inside(gf, 0, 36, 28, 7, 0xffe8c8, depth=27.5, kind="grocery")
    rolling_shutter(gf, 0, 0, 36, 28, 8, up=0.34, color=0x9aa49e)
    floor_lines(f, ups)
    bay_window(f, -2, 13, 30, 15, 61)
    alu_window(f, -2, SF + 9, 26, 15, 62, panes=2)
    st_grille(f, -2, SF + 9, 26, 15, "grid", 63, color=0x908e88)
    bay_window(f, -2, 2 * SF + 7, 30, 19, 64)
    alu_window(f, -4, 3 * SF + 9, 22, 15, 65, panes=2, color=ALU_DARK)
    st_grille(f, -4, 3 * SF + 9, 22, 15, "cage", 66, color=0x3a4a44, out=4.0)
    alu_window(f, -2, 4 * SF + 9, 26, 14, 67, panes=3)
    canopy(f, -2, 4 * SF + 25.5, 30, 6.0, 68)
    for k in range(1, ups):   # 二樓不掛：前面是橫式招牌
        st_aircon(f, 17, k * SF + 3 + (2 if k % 2 else 0), 70 + k)
    hk.pipe_run(f, [(20.5, 15, 3.4), (20.5, ups * SF, 3.4)], 0.35, 0x8e8c84)
    top = SG + ups * SF
    hk.parapet(up, 5.0, NEUTRAL, NEUTRAL, key="wall*")
    roof_hut(8, -40, top, 18, 18, 24, 18)
    water_tank(-10, top, -24, 19, legs=9.0)


HOUSES = {"street0": street0, "street1": street1, "street2": street2, "street3": street3}


# ======================================================================
# 大樓的低樓層與屋頂邊緣（街屋後面那排住宅大樓）
# ======================================================================
# 大樓本體仍是程式畫的量體（窗格由立面著色器畫），離路近的幾棟在低樓層外面套上這幾個模組：
#   tbay 一個開間一層樓：柱、樓板線、往牆裡退的窗洞（窗洞裡看到的就是著色器畫的玻璃與室內，位置對齊窗格）；
#   tbalc 有陽台的開間；tshop 一樓店面的開間（柱、通長雨遮、店面框）；tcorner 低樓層的轉角柱；
#   tparapet 屋頂女兒牆一段、troof 屋頂轉角（加高的壓頂塊）、machine 屋頂機房（百葉、鐵門、冷卻水塔、爬梯）。
# 原點在大樓外牆面、那一層的樓板高度、開間中央，+z 朝外；遊戲端照開間寬度 / TB 沿 x 縮放。
TB = 34.0     # 開間的名目寬度
TF = 30.0     # 樓高
TSHOP = 34.0  # 一樓店面高


def tower_bay(balcony=False):
    """一個開間一層樓。窗洞位置對齊立面著色器的住宅窗格（寬 12%～88%、高 28%～84%）。"""
    span = hk._Span(-TF, TF * 4)
    if not hk.is_low():
        v = hk.volume("ashlar*", TB, TF, 2.6, (0, 0, 1.3), NEUTRAL, round_r=0.0, grid=(4.2, 3.6), below=0.0, fine_sides=(0,))
        v.base = -TF
        f = v.face(0)
        x0, x1 = -TB * 0.38, TB * 0.38
        y0, y1 = (1.6, TF * 0.84) if balcony else (TF * 0.28, TF * 0.84)
        hk.cut(f, _rect(x0, y0, x1, y1), 3.5, 1.0)
        # 窗洞裡的鋁框：只做框與中梃，玻璃和室內交給後面著色器畫的窗
        hk.emit("paint", ALU, hk.sweep(_rect(x0, y0, x1, y1), [(0.0, -2.4), (0.0, -2.1), (-0.7, -2.1), (-0.7, -2.4)]), f, sharp=50)
        hk.emit("paint", ALU, hk.cuboid(-0.3, 0.3, y0, y1, -2.4, -2.1), f)
        if not balcony:
            hk._sill(f, 0, y0, x1 - x0 - 1.0, -2.0, lambda vf: vf)
    wall = hk.Facade(0, 0)
    # 樓板線與左邊的柱（右邊的柱是下一個開間的左柱）
    hk.emit("ashlar", 0xb8b2a8, hk.bevel_box(TB, 1.8, 4.6, 0.3, (0, -0.9, 2.3)), wall, sharp=35)
    hk.emit("ashlar*", NEUTRAL, hk.bevel_box(3.4, TF, 5.2, 0.4, (-TB / 2 + 1.7, 0, 2.6)), wall, weather=span)
    if balcony:
        dep = 7.0
        hk.emit("ashlar", 0xbcb6aa, hk.bevel_box(TB - 3.6, 1.4, dep, 0.3, (1.7, -0.6, 2.6 + dep / 2)), wall, sharp=35)
        hk.emit("ashlar*", NEUTRAL, hk.bevel_box(TB - 3.6, 5.0, 0.8, 0.25, (1.7, 0.8, 2.6 + dep - 0.4)), wall, weather=span)
        if not hk.is_low():
            bars = [hk.tube([(-TB / 2 + 4, 10.2, 2.6 + dep - 0.4), (TB / 2 - 0.6, 10.2, 2.6 + dep - 0.4)], 0.28, 8)]
            for i in range(17):
                bx = -TB / 2 + 4 + (TB - 4.6) * i / 16
                bars.append(hk.cuboid(bx - 0.13, bx + 0.13, 5.8, 10.0, 2.6 + dep - 0.55, 2.6 + dep - 0.25, skip=("top", "bottom")))
            hk.emit("paint", 0x4a4e52, hk.merge(*bars), wall)


def tbay():
    tower_bay(False)


def tbalc():
    tower_bay(True)


def tshop():
    """一樓店面的開間：左邊的柱（下面深色石材柱腳）、通長的雨遮板（前緣滴水、底下一排崁燈）、店面的鋁框分割。"""
    wall = hk.Facade(0, 0)
    hk.emit("ashlar*", NEUTRAL, hk.bevel_box(4.2, TSHOP, 5.6, 0.45, (-TB / 2 + 2.1, 0, 2.8)), wall, weather=hk._Span(0.0, TSHOP))
    hk.emit("paint", 0x403c38, hk.bevel_box(4.6, 3.6, 6.0, 0.3, (-TB / 2 + 2.1, -0.2, 2.8)), wall, sharp=35)
    hk.emit("ashlar", 0xbcb6aa, hk.bevel_box(TB, 1.6, 8.0, 0.35, (0, 26.6, 4.0)), wall, sharp=35)
    if hk.is_low():
        return
    for k in range(3):
        hk.emit("glow", 0xfff0d8, hk.cuboid(-TB / 3 + k * TB / 3 - 0.8, -TB / 3 + k * TB / 3 + 0.8, 26.45, 26.6, 4.2, 5.8, skip=("top",)), wall)
    frame = [hk.cuboid(-TB / 2 + 4.2, TB / 2, 0, 0.8, 0, 0.9), hk.cuboid(-TB / 2 + 4.2, TB / 2, 25.4, 26.6, 0, 0.9)]
    frame += [hk.cuboid(xx - 0.35, xx + 0.35, 0.8, 25.4, 0, 0.8) for xx in (-TB / 2 + 4.6, -2.0, TB / 2 - 0.4)]
    hk.emit("paint", 0x55585a, hk.merge(*frame), wall)


def tcorner():
    """低樓層的轉角柱：比牆面凸出、四邊倒角，柱腳深色石材；遊戲端照低樓層高度沿 y 縮放（名目高 64）。"""
    hk.emit("ashlar*", NEUTRAL, hk.bevel_box(8.0, 64.0, 8.0, 0.6, (0, 0, 0)), None, weather=hk._Span(0.0, 64.0))
    hk.emit("paint", 0x403c38, hk.bevel_box(8.6, 3.6, 8.6, 0.3, (0, -0.2, 0)), None, sharp=35)
    for y in (33.2, 63.0):
        hk.emit("ashlar", 0xb8b2a8, hk.bevel_box(9.4, 1.8, 9.4, 0.3, (0, y - 0.9, 0)), None, sharp=35)


def tparapet():
    """屋頂女兒牆一段：比外牆微凸的矮牆、壓頂往外出挑有滴水、下面一道線腳；牆面烘雨痕。"""
    wall = hk.Facade(0, 0)
    hk.emit("ashlar*", NEUTRAL, hk.bevel_box(TB + 0.1, 9.0, 1.8, 0.25, (0, 0, -0.5)), wall, weather=hk._Span(-60.0, 9.0))
    hk.emit("ashlar", 0xbcb6aa, hk.bevel_box(TB + 0.1, 1.0, 3.2, 0.3, (0, 9.0, -0.1)), wall, sharp=35)
    hk.emit("ashlar", 0xb0aa9e, hk.bevel_box(TB + 0.1, 1.6, 2.6, 0.3, (0, -2.2, 0.0)), wall, sharp=35)
    if not hk.is_low():
        # 屋頂排水口與一小段鐵管欄杆的立柱
        hk.emit("paint", 0x6a6c6a, hk.cuboid(-1.0, 1.0, 0.2, 1.2, -1.6, 0.6), wall)
        hk.emit("paint", 0x6e7276, hk.tube([(TB / 2 - 2, 10, -0.6), (TB / 2 - 2, 15, -0.6)], 0.22, 6), wall)


def troof():
    """屋頂轉角：加高、往外凸的方塊，壓頂兩層，讓大樓頂端的輪廓不是一條直線。"""
    hk.emit("ashlar*", NEUTRAL, hk.bevel_box(10.0, 15.0, 10.0, 0.5, (0, -3.0, 0)), None, weather=hk._Span(-60.0, 12.0))
    hk.emit("ashlar", 0xbcb6aa, hk.bevel_box(11.6, 1.2, 11.6, 0.35, (0, 12.0, 0)), None, sharp=35)
    hk.emit("ashlar", 0xb0aa9e, hk.bevel_box(10.8, 1.0, 10.8, 0.3, (0, 13.2, 0)), None, sharp=35)


def machine():
    """屋頂機房：量體、鐵門與門楣、通風百葉一片片葉片、冷卻水塔（圓周 24 段、頂上風扇護網）、爬梯、冷媒管與兩台室外機。"""
    v = hk.volume("ashlar*", 40.0, 24.0, 26.0, (0, 0, 0), NEUTRAL, round_r=0.4, grid=(4.4, 4.0), below=1.0, fine_sides=(0, 1, 3))
    hk.emit("ashlar", 0xbcb6aa, hk.bevel_box(41.6, 1.2, 27.6, 0.35, (0, 24.0, 0)), None, sharp=35)
    f = v.face(0)
    hk.emit("paint", 0x5e6a66, hk.cuboid(-14, -6, 0.4, 20, 0, 0.45, skip=("back",)), f)
    if not hk.is_low():
        hk.emit("paint", 0x3e4844, _frame(_rect(-14, 0.4, -6, 20), 0.0, 0.8, 0.6), f)
        hk.emit("ashlar", 0xb8b2a8, hk.bevel_box(10, 1.0, 2.2, 0.25, (-10, 20.6, 1.1)), f)
        hk.cut(f, _rect(2, 6, 16, 16), 2.0, 1.0)
        slats = []
        for j in range(12):
            yy = 6.4 + j * 0.8
            slats.append(([(2.2, yy, -1.2), (15.8, yy, -1.2), (15.8, yy + 0.75, -0.6), (2.2, yy + 0.75, -0.6)], [[0, 1, 2, 3]]))
        hk.emit("paint", 0x7a7e7c, hk.orient(hk.merge(*slats), Vector((0, 1, 1))), f, solid=False)
        hk.emit("room", 0x1a1c1c, hk.fill(_rect(2, 6, 16, 16), -1.9), f, solid=False)
    # 冷卻水塔
    seg = 12 if hk.is_low() else 24
    prof = [(0.02, 0), (6.0, 0), (6.2, 1.0), (6.2, 9.0), (5.2, 11.0), (5.2, 12.0), (0.02, 12.0)]
    tv, tf = hk.lathe(prof, seg)
    hk.emit("paint", 0x9aa6a8, ([(p[0] + 30, p[1] + 3.0, p[2] - 4) for p in tv], tf), None, sharp=50)
    hk.emit("paint", 0x6a6460, hk.merge(*[hk.cuboid(30 + a - 0.4, 30 + a + 0.4, 0, 3.2, -4 + b - 0.4, -4 + b + 0.4) for a in (-4, 4) for b in (-4, 4)]), None)
    if hk.is_low():
        return
    ring = [(30 + math.cos(i / 24 * TAU) * 4.6, 15.05, -4 + math.sin(i / 24 * TAU) * 4.6) for i in range(24)]
    hk.emit("iron", 0x3a3c3e, hk.tube(ring, 0.25, 4, closed=True), None)
    for i in range(6):
        a = i / 6 * math.pi
        hk.emit("iron", 0x3a3c3e, hk.tube([(30 - math.cos(a) * 4.6, 15.1, -4 - math.sin(a) * 4.6), (30 + math.cos(a) * 4.6, 15.1, -4 + math.sin(a) * 4.6)], 0.14, 4), None)
    # 爬梯、冷媒管、兩台室外機
    fr = v.face(1)
    rails = [hk.cuboid(-8 + k * 3 - 0.18, -8 + k * 3 + 0.18, 0, 26, 1.2, 1.6) for k in (0, 1)]
    rails += [hk.cuboid(-8, -5, 1.2 + j * 1.8, 1.5 + j * 1.8, 1.2, 1.6) for j in range(14)]
    hk.emit("paint", 0x7a7470, hk.merge(*rails), fr)
    hk.pipe_run(f, [(18, 3, 0.6), (18, 21, 0.6), (8, 21, 0.6)], 0.5, 0xa8a69e)
    hk.ac_unit(hk.Facade(0, 13.0, (-24, 0, 0)), 0, 2.0, 5, bracket=False)
    hk.ac_unit(hk.Facade(0, 13.0, (-24, 0, 0)), 0, 8.0, 6, bracket=False)


TOWER_PARTS = {"tbay": tbay, "tbalc": tbalc, "tshop": tshop, "tcorner": tcorner, "tparapet": tparapet, "troof": troof, "machine": machine}


MODELS = {
    "balcony": balcony,
    "grille": grille,
    "aircon": aircon,
    "laundry": laundry,
    "watertank": watertank,
}

# 這幾樣會沿著街整排複製，面數要省：不倒角、分段數少；街屋四款（HOUSES）與大樓模組（TOWER_PARTS）走 house_kit，
# 精緻版和外牆細部一起寫進 cityfront.bin，-low 版寫進 cityfront-low.bin
hk.run({**HOUSES, **TOWER_PARTS}, MODELS)
