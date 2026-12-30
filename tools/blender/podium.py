"""頒獎台：三階台座、地面圓台、拱門與背板、彩帶砲、獎盃，打包成 models/podium.bin。

造型參考真實賽車頒獎台的結構（只看照片的比例與做法，沒有放進專案，也沒有任何品牌）：
鋁擠型角柱夾著烤漆面板、台面是止滑橡膠、上緣包金屬收邊條、面板四角有六角螺絲、
台面下緣有一圈燈條；後面是方管桁架拱門，掛著舞台燈與印了名稱的弧形橫楣，中間是一整面背板；
兩側是架在三腳座上的彩帶砲。全部原創。

座標和遊戲一樣（y 向上），原點在地面圓台的中心、地面高度，**正面（觀眾與鏡頭那一側）朝 +z**。
單位和車子一樣（車長約 56），站上去的人偶約高 24。

零件（名稱｜面數上限：精細／-low｜內容）：
- podium-set 地面圓台、三階台座、拱門桁架與背板、舞台燈、兩支彩帶砲｜合計 40,000／4,000（含獎盃）
- podium-trophy 獎盃（黑色方座、金色杯身、雙耳、杯蓋與頂珠）｜原點在方座底面中心，高約 10
- 名稱加 -low 的是低畫質與手機用：輪廓、顏色一樣，段數少，沒有螺絲、燈珠、桁架斜撐

遊戲端（public/games/kart/podium.js）要對得上的尺寸都寫在 PODIUM 這張表，改了要一起改那邊的 PODIUM_SIZE：
- 台座：第一名在中間 x=0、第二名在觀眾的左邊 x=-25、第三名在右邊 x=25，寬 24、深 20，高 16／11.5／8（從圓台面算起，圓台面高 2.4）
- 地面圓台半徑 60、高 2.4（外牆往下埋到 -10）；拱門柱子在 x=±44、z=-24，拱頂高 72
- 彩帶砲架在 (±49, 13)，砲管從 (±49, 10.3, 13) 往 (∓0.35, 1, -0.15) 的方向伸出 7（砲口約在 (±46.7, 16.8, 12.0)）

材質鍵（遊戲端照鍵給質感，顏色在頂點色）：paint 烤漆、metal 鋁擠型（拉絲）、chrome 鍍鉻與螺絲、
rubber 止滑橡膠與塑膠、gold 金屬金（獎盃、名次面板）、fabric 背板布面、glow 燈（不受光、會發亮）。
"""
import math
import os
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
import common as c  # noqa: E402
from lettering import text  # noqa: E402

TAU = math.tau

PODIUM = {
    "steps": [(0.0, 16.0), (-25.0, 11.5), (25.0, 8.0)],  # (x, 高度)，依名次
    "width": 24.0,
    "depth": 20.0,
    "base_r": 60.0,
    "base_h": 2.4,
    "pillar_x": 44.0,
    "pillar_z": -24.0,
    "arch_top": 72.0,
    "cannon": (49.0, 13.0),
}
# 名次面板的顏色：金、銀、銅
PLACE_COLOR = [0xE0B13A, 0xC3CBD3, 0xC27A45]
WHITE = 0xEEF0F2
GRAPHITE = 0x2A2D34
NAVY = 0x16213B
INK = 0x121A2E
ALU = 0xC9CED4
RUBBER = 0x1C1E22


def Q(hi, lo):
    """精細版用 hi，-low 版用 lo。"""
    return lo if sc.LITE else hi


def lathe(key, color, line, pos=(0, 0, 0), seg=24, bevel=0.0):
    return sc.lathe(key, color, line, pos, seg, bevel)


def extrude_up(key, color, pts, y0, y1, bevel=0.0):
    """水平外形 [(x, z)…] 從 y0 往上擠到 y1。"""
    rings = [[(x, y, z) for x, z in pts] for y in (y0, y1)]
    return sc.add(key, color, c.loft_rings("up", rings, 0), bevel)


def bolt(pos, normal, r=0.38):
    """六角螺絲頭：墊圈加六角頭，埋進面板一點，頭朝 normal。"""
    if sc.LITE:
        return
    n = Vector(normal).normalized()
    p = Vector(pos)
    sc.tube("chrome", 0xB8BEC6, [p - n * 0.15, p + n * 0.12], r * 1.25, 10)
    sc.tube("chrome", 0xD6DBE0, [p + n * 0.1, p + n * 0.42], r, 6)


# ---------- 地面圓台 ----------
def base():
    r, h = PODIUM["base_r"], PODIUM["base_h"]
    seg = Q(72, 20)
    # 外圈：側壁往下埋到地面以下 10（地面不平時低的那邊不會露縫）、上緣倒角；台面是深灰烤漆
    lathe("paint", GRAPHITE, [(r - 0.6, -10.0), (r, -9.5), (r, h - 0.5), (r - 0.5, h), (0.05, h)], seg=seg)
    # 台面上的金色細圈與內圈止滑面（略高一點，不會和台面同平面閃爍）
    lathe("gold", 0xD9A93A, [(r - 4.6, h - 0.05), (r - 4.6, h + 0.18), (r - 3.2, h + 0.18), (r - 3.2, h - 0.05)], seg=seg)
    lathe("rubber", 0x2F3238, [(r - 6.0, h - 0.05), (r - 6.0, h + 0.1), (0.05, h + 0.1)], seg=seg)
    # 側壁的鋁收邊與一圈燈珠
    lathe("metal", ALU, [(r + 0.05, 0.9), (r + 0.35, 0.95), (r + 0.35, 1.45), (r + 0.05, 1.5)], seg=seg)
    if not sc.LITE:
        for i in range(36):
            a = (i + 0.5) / 36 * TAU
            d = Vector((math.sin(a), 0, math.cos(a)))
            at = d * (r + 0.3) + Vector((0, 1.95, 0))
            sc.tube("glow", 0xFFE7A8, [at - d * 0.2, at + d * 0.25], 0.32, 8)


# ---------- 三階台座 ----------
def step(place):
    x, h = PODIUM["steps"][place]
    w, d = PODIUM["width"], PODIUM["depth"]
    y0 = PODIUM["base_h"]
    color = PLACE_COLOR[place]
    post = 1.6  # 鋁擠型角柱的寬
    # 本體：白色烤漆（四邊倒角）
    sc.box("paint", WHITE, (w - 0.6, h - 1.4, d - 0.6), (x, y0 + 1.2, 0), None, 0.45)
    # 下緣的黑色踢腳板（往內縮）
    sc.box("rubber", RUBBER, (w - 1.6, 1.3, d - 1.6), (x, y0, 0), None, 0.2)
    # 台面：止滑橡膠墊，上緣一圈 L 形鋁收邊
    sc.box("rubber", 0x26282D, (w - 1.2, 0.5, d - 1.2), (x, y0 + h - 0.35, 0), None, 0.15)
    for k in (-1, 1):
        sc.box("metal", ALU, (w + 0.2, 0.7, 0.9), (x, y0 + h - 0.6, k * (d / 2 - 0.25)), None, 0.18)
        sc.box("metal", ALU, (0.9, 0.7, d + 0.2), (x + k * (w / 2 - 0.25), y0 + h - 0.6, 0), None, 0.18)
    if not sc.LITE:
        # 台面上的止滑紋（一條條略凸的細條）
        for i in range(9):
            zz = -d / 2 + 2.4 + i * (d - 4.8) / 8
            sc.box("rubber", 0x303339, (w - 3.0, 0.16, 0.5), (x, y0 + h + 0.12, zz), None)
    # 四角的鋁擠型角柱：斷面是帶溝槽的方管，溝槽朝外（前面的柱子溝朝前、後面的朝後）
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = x + sx * (w / 2 - post / 2 + 0.1), sz * (d / 2 - post / 2 + 0.1)
            if sc.LITE:
                sc.box("metal", ALU, (post, h - 0.4, post), (cx, y0, cz), None)
                continue
            q = post / 2
            ring = [(-q, -q), (q, -q), (q, q), (0.25, q), (0.25, q - 0.35), (-0.25, q - 0.35), (-0.25, q), (-q, q)]
            ring = [(cx + u, cz + v * sz) for u, v in ring]
            extrude_up("metal", ALU, ring, y0, y0 + h - 0.4, 0.12)
    # 正面（+z）的名次面板：凹進去一點的烤漆板，四角螺絲，上緣一條燈
    pw, ph = w - post * 2 - 0.8, h - 3.1
    py = y0 + 1.45
    sc.slab("gold" if place == 0 else "paint", color, [(-pw / 2, 0), (pw / 2, 0), (pw / 2, ph), (-pw / 2, ph)], 0.5, (x, py, d / 2 + 0.2), None, 0.15)
    # 背面與側面也有同色的面板，從斜後方看不會是一整片白
    for sx in (-1, 1):
        sc.slab("paint", color, [(-(d - 4.4) / 2, 0), ((d - 4.4) / 2, 0), ((d - 4.4) / 2, ph), (-(d - 4.4) / 2, ph)], 0.4,
                (x + sx * (w / 2 + 0.15), py, 0), (0, sx * math.pi / 2, 0), 0.12)
    # 名次數字（lettering.py 的筆畫，不用字型）
    text(str(place + 1), Q("hei", "song"), pw * 0.7, ph * 0.86, (x, py + ph * 0.5, d / 2 + 0.55), 0, INK, depth=0.9, key="paint")
    # 數字下面一條細飾條
    sc.box("chrome", 0xE5E8EC, (pw * 0.5, 0.35, 0.3), (x, py + 0.55, d / 2 + 0.35), None)
    for sx in (-1, 1):
        for yy in (py + 0.9, py + ph - 0.9):
            bolt((x + sx * (pw / 2 - 0.9), yy, d / 2 + 0.25), (0, 0, 1))
        # 角柱上下各兩顆
        for yy in (y0 + 1.6, y0 + h - 2.2):
            bolt((x + sx * (w / 2 - post / 2 + 0.1), yy, d / 2 + 0.15), (0, 0, 1), 0.3)
    # 台面下緣的燈條（名次顏色，正面與兩側）
    lip = y0 + h - 1.35
    sc.box("glow", color, (w - 2.2, 0.45, 0.3), (x, lip, d / 2 + 0.05), None)
    if not sc.LITE:
        for sx in (-1, 1):
            sc.box("glow", color, (0.3, 0.45, d - 2.2), (x + sx * (w / 2 + 0.05), lip, 0), None)
    # 第一名後面有兩階小樓梯上台
    if place == 0 and not sc.LITE:
        for i, hh in enumerate((h * 0.33, h * 0.66)):
            sc.box("paint", WHITE, (10, hh, 3.2), (x, y0, -d / 2 - 1.6 - (1 - i) * 3.2), None, 0.3)
            sc.box("rubber", 0x26282D, (10.2, 0.4, 3.4), (x, y0 + hh - 0.2, -d / 2 - 1.6 - (1 - i) * 3.2), None, 0.1)


# ---------- 拱門與背板 ----------
def truss(a, b, size=3.2, bay=5.0):
    """方管桁架：四根主管，每節一圈橫撐加一根斜撐。a、b 是中心線兩端。"""
    a, b = Vector(a), Vector(b)
    axis = b - a
    length = axis.length
    d = axis.normalized()
    u = d.orthogonal().normalized()
    if abs(d.y) > 0.9:
        u = Vector((1, 0, 0))
    v = d.cross(u).normalized()
    u = v.cross(d).normalized()
    s = size / 2
    corners = [u * s + v * s, -u * s + v * s, -u * s - v * s, u * s - v * s]
    if sc.LITE:
        sc.tube("metal", ALU, [a, b], size * 0.62, 4)
        return
    for cn in corners:
        sc.tube("metal", ALU, [a + cn, b + cn], 0.42, 8)
    n = max(1, round(length / bay))
    for i in range(n + 1):
        p = a + d * (length * i / n)
        for j in range(4):
            sc.tube("metal", 0xB9BFC6, [p + corners[j], p + corners[(j + 1) % 4]], 0.22, 5)
        if i < n:
            q = a + d * (length * (i + 1) / n)
            for j in range(4):
                sc.tube("metal", 0xB9BFC6, [p + corners[j], q + corners[(j + 1) % 4]], 0.2, 5)


def arch():
    px, pz, top = PODIUM["pillar_x"], PODIUM["pillar_z"], PODIUM["arch_top"]
    y0 = PODIUM["base_h"]
    beam_y = 56.0
    # 柱腳：厚鋼板底座、四顆螺栓、三角加強片
    for sx in (-1, 1):
        x = sx * px
        sc.box("paint", GRAPHITE, (8, 1.0, 8), (x, y0, pz), None, 0.25)
        for kx in (-1, 1):
            for kz in (-1, 1):
                bolt((x + kx * 3, y0 + 1.0, pz + kz * 3), (0, 1, 0), 0.42)
        truss((x, y0 + 1.0, pz), (x, beam_y + 1.6, pz))
    # 上方橫桁架
    truss((-px - 1.6, beam_y, pz), (px + 1.6, beam_y, pz))
    # 弧形橫楣：深藍烤漆、鍍鉻邊框，正面寫遊戲名稱
    seg = Q(28, 10)
    outer, inner = [], []
    span = px + 6
    for i in range(seg + 1):
        t = i / seg
        xx = -span + 2 * span * t
        yy = beam_y + 3.0 + (top - beam_y - 3.0) * math.sin(math.pi * t) ** 0.8
        outer.append((xx, yy))
        inner.append((xx, beam_y + 2.0 + (top - beam_y - 9.0) * math.sin(math.pi * t) ** 0.8 * 0.55))
    shape = outer + inner[::-1]
    sc.slab("paint", NAVY, shape, 2.2, (0, 0, pz + 2.6), None, 0.3)
    # 邊框：沿外緣與內緣的鍍鉻管
    sc.tube("chrome", 0xDCE1E6, [(xx, yy, pz + 2.7) for xx, yy in outer], 0.5, Q(8, 4))
    sc.tube("chrome", 0xDCE1E6, [(xx, yy, pz + 2.7) for xx, yy in inner], 0.4, Q(8, 4))
    text("旋風卡丁", Q("hei", "song"), 44.0, 7.5, (0, 65.5, pz + 3.1), 0, 0xF4C64A, depth=0.9, key="gold")
    # 背板：兩柱之間一整面（布面撐在框上），下緣一排方格旗
    bw, bh = 2 * px - 4.6, beam_y - y0 - 6.0
    by = y0 + 3.0
    sc.box("metal", ALU, (bw + 1.2, bh + 1.2, 0.8), (0, by - 0.6, pz), None, 0.2)
    sc.slab("fabric", 0x1D2E52, [(-bw / 2, 0), (bw / 2, 0), (bw / 2, bh), (-bw / 2, bh)], 0.3, (0, by, pz + 0.75), None)
    # 背板上的斜向速度條紋（白、金兩條，原創圖案）
    for k, (col, off, wide) in enumerate(((0xF1F3F6, -10, 3.2), (0xE0B13A, -4, 1.8), (0xF1F3F6, 18, 1.2))):
        x0 = off
        pts = [(x0 - bh * 0.42, 0.0), (x0 - bh * 0.42 + wide, 0.0), (x0 + bh * 0.42 + wide, bh), (x0 + bh * 0.42, bh)]
        pts = [(max(-bw / 2, min(bw / 2, xx)), yy) for xx, yy in pts]
        sc.slab("fabric", col, pts, 0.1, (0, by, pz + 0.85 + k * 0.04), None)
    rows, cols = Q((2, 20), (2, 10))
    cell = bw / cols
    for j in range(rows):
        for i in range(cols):
            if (i + j) % 2:
                continue
            x0 = -bw / 2 + i * cell
            sc.slab("fabric", 0xF4F5F7, [(x0, 0), (x0 + cell, 0), (x0 + cell, cell * 0.5), (x0, cell * 0.5)], 0.1, (0, by + bh - (j + 1) * cell * 0.5, pz + 1.0), None)
    # 舞台燈：掛在橫桁架前面，燈罩、U 形吊架、發光鏡面
    for x in Q((-30, -10, 10, 30), (-20, 20)):
        hang = Vector((x, beam_y - 2.0, pz + 3.0))
        aim = Vector((x * 0.2, 14, 12)) - hang
        aim.normalize()
        if not sc.LITE:
            sc.tube("paint", 0x1A1C21, [hang + Vector((-1.9, 1.8, 0)), hang + Vector((-1.9, -0.6, 0)), hang + Vector((1.9, -0.6, 0)), hang + Vector((1.9, 1.8, 0))], 0.3, 6)
        rr = 1.6
        back = hang - aim * 2.0
        front = hang + aim * 2.4
        sc.tube("paint", 0x1A1C21, [back, front], rr, Q(14, 8))
        sc.tube("paint", 0x1A1C21, [front - aim * 0.3, front + aim * 0.5], rr * 1.18, Q(14, 8))
        sc.tube("glow", 0xFFF2CC, [front + aim * 0.35, front + aim * 0.55], rr * 0.95, Q(14, 8))


# ---------- 彩帶砲 ----------
def cannon(sx):
    cx, cz = PODIUM["cannon"]
    y0 = PODIUM["base_h"]
    foot = Vector((sx * cx, y0, cz))
    # 三腳座
    hub = foot + Vector((0, 6.5, 0))
    for i in range(3):
        a = i / 3 * TAU + 0.5
        leg = foot + Vector((math.cos(a) * 4.2, 0.4, math.sin(a) * 4.2))
        sc.tube("paint", GRAPHITE, [leg, hub], 0.4, Q(6, 4))
        if not sc.LITE:
            lathe("rubber", RUBBER, [(0.9, 0), (0.9, 0.45), (0.05, 0.55)], tuple(leg - Vector((0, 0.4, 0))), 10)
    lathe("metal", ALU, [(1.1, -0.6), (1.2, 0.0), (1.2, 1.2), (0.8, 1.6)], tuple(hub), Q(16, 8))
    # 砲管：朝上、往中間與後方斜（遊戲端 podium.js 的 CANNON 要和這裡一樣）
    start = hub + Vector((0, 1.4, 0))
    d = Vector((-sx * 0.35, 1.0, -0.15)).normalized()
    length = 7.0
    mouth = start + d * length
    seg = Q(20, 8)
    sc.tube("paint", 0xD8342A, [start, start + d * length * 0.97], 1.35, seg)
    # 兩道金屬箍、砲口喇叭
    for f in Q((0.12, 0.5, 0.86), (0.5,)):
        at = start + d * length * f
        sc.tube("metal", ALU, [at - d * 0.4, at + d * 0.4], 1.55, seg)
    sc.tube("chrome", 0xDCE1E6, [mouth - d * 0.6, mouth + d * 0.35], 1.75, seg)
    if not sc.LITE:
        # 砲口內側（深色，看得出是空心的）
        sc.tube("rubber", 0x111215, [mouth + d * 0.1, mouth + d * 0.38], 1.35, seg)
        # 握把與扳機護弓
        grip = start + d * length * 0.3
        side = d.cross(Vector((0, 0, 1))).normalized()
        sc.tube("rubber", RUBBER, [grip, grip + side * 2.6, grip + side * 2.6 - d * 1.6], 0.45, 6)


# ---------- 獎盃 ----------
def trophy():
    """黑色方座、金色杯身、雙耳、杯蓋與頂珠；原點在方座底面中心，高約 10。"""
    seg = Q(32, 8)
    # 方座：兩層黑色烤漆、正面一塊金色銘牌
    sc.box("paint", 0x15161A, (3.6, 1.2, 3.6), (0, 0, 0), None, 0.15)
    sc.box("paint", 0x1E2026, (2.9, 0.9, 2.9), (0, 1.2, 0), None, 0.12)
    sc.box("gold", 0xE2B84A, (1.8, 0.5, 0.12), (0, 0.35, 1.8), None)
    # 杯腳、杯身（旋轉輪廓），杯口外翻
    lathe("gold", 0xE8BE4C, [
        (1.2, 2.1), (1.15, 2.35), (0.55, 2.6), (0.38, 3.2), (0.5, 3.6), (0.32, 4.0), (0.35, 4.7),
        (0.9, 5.0), (1.6, 5.5), (2.05, 6.3), (2.2, 7.2), (2.25, 8.0), (2.45, 8.35), (2.3, 8.45), (2.05, 8.0), (0.05, 7.9),
    ], seg=seg)
    # 杯身中段的一圈飾帶（-low 版省略）
    if not sc.LITE:
        lathe("gold", 0xF3D36E, [(2.12, 6.6), (2.24, 6.7), (2.24, 7.0), (2.12, 7.1)], seg=seg)
    # 雙耳：從杯身下段往外彎、接到杯口下緣的圓管
    for sx in (-1, 1):
        pts = []
        n = Q(12, 5)
        for i in range(n + 1):
            t = i / n
            a = math.pi * t
            r0 = 1.75 + 0.35 * t
            pts.append((sx * (r0 + math.sin(a) * 1.3), 5.7 + 2.2 * (1 - math.cos(a)) / 2, 0))
        sc.tube("gold", 0xE8BE4C, pts, 0.24, Q(8, 4))
    # 杯蓋與頂珠
    lathe("gold", 0xE8BE4C, [(2.15, 8.3), (1.9, 8.75), (1.1, 9.15), (0.35, 9.35), (0.3, 9.55)], seg=seg)
    lathe("gold", 0xF3D36E, [(0.05, 9.5), (0.55, 9.75), (0.62, 10.1), (0.4, 10.45), (0.05, 10.55)], seg=Q(16, 8))


def podium_set():
    base()
    for place in range(3):
        step(place)
    arch()
    for sx in (-1, 1):
        cannon(sx)


BUILDS = {"podium-set": podium_set, "podium-trophy": trophy}
MODELS = {}
for _name, _build in BUILDS.items():
    MODELS[_name] = _build
    MODELS[_name + "-low"] = _build

sc.run(MODELS, lambda name: name.endswith("-low"))
