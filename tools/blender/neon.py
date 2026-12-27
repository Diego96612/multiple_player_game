"""霓虹高架的四個地標：摩天輪（輪、腳架、吊艙）、音樂廳、電視塔、高架捷運（車站、墩柱、軌道梁、列車）。

造型參考摩天輪、音樂廳與歌劇院、電視塔、捷運站與單軌列車的實景照片（只看比例、構造與材料，沒有放進專案）。
原點、方位、大小對齊 public/games/kart/city.js 的程式版：y 向上，正面朝 +z；列車和軌道梁沿 +x 前進，和程式版一樣。
夜景：窗內透光用暖色發光面，退在豎梃後面，不和牆面同平面；大面積的發光用暗一點的顏色，免得過曝成一片白。
"""
import math
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import *  # noqa: F403,E402
import common as c  # noqa: E402

TAU = math.tau
STEEL, STEEL_DARK = 0xE6EAEE, 0x9AA2AA
CONCRETE, CONCRETE_DARK = 0xB8B4AC, 0x8E8A84
WARM, WARM_DIM, COOL = 0xFFD08A, 0xB07A40, 0xBFE0FF
GLASS = 0x2C4250


# ---------- 共用零件 ----------
def bar(key, color, a, b, r, seg=4):
    """兩點之間的細桿（方管或圓管）。"""
    return tube(key, color, [a, b], r, seg)


def loop(key, color, path, section):
    """沿封閉路徑掃一圈的斷面；path 是點列，section 是 [(沿外法線, 沿 up)]，up 固定朝輪軸或 y。"""
    n, m = len(path), len(section)
    verts, faces = [], []
    for i, (p, out, up) in enumerate(path):
        for s, t in section:
            verts.append(Vector(p) + Vector(out) * s + Vector(up) * t)
    for i in range(n):
        for j in range(m):
            a, b = i * m + j, i * m + (j + 1) % m
            a2, b2 = ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m
            faces.append([a, b, b2, a2])
    return add(key, color, c.make("loop", verts, faces, 0))


def rect_section(w, h):
    return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


def circle_path(r, z, n, axis="z"):
    """圓周路徑：axis z 是立在 xy 平面的輪（摩天輪），axis y 是躺平的環。"""
    out = []
    for i in range(n):
        a = i / n * TAU
        if axis == "z":
            out.append(((math.cos(a) * r, math.sin(a) * r, z), (math.cos(a), math.sin(a), 0), (0, 0, 1)))
        else:
            out.append(((math.cos(a) * r, z, math.sin(a) * r), (math.cos(a), 0, math.sin(a)), (0, 1, 0)))
    return out


def ellipse_path(A, B, y, n, k=1.0):
    out = []
    for i in range(n):
        a = i / n * TAU
        p = (math.cos(a) * A * k, y, math.sin(a) * B * k)
        nrm = Vector((math.cos(a) / A, 0, math.sin(a) / B)).normalized()
        out.append((p, tuple(nrm), (0, 1, 0)))
    return out


def zcyl(key, color, r, z0, z1, seg=16, pos=(0, 0)):
    """沿 z 軸的圓柱（輪軸、輪轂）。"""
    return add(key, color, c.cylinder("z", r, r, z1 - z0, (pos[0], pos[1], (z0 + z1) / 2), (math.pi / 2, 0, 0), 0, seg))


def lamp_post(x, z, h=16, color=WARM, y=0.0):
    """廣場燈柱：細桿、扁燈頭、往下的發光面。"""
    cyl("metal", 0x3A3E44, 0.45, 0.7, h, (x, y, z), 8)
    cyl("metal", 0x3A3E44, 1.6, 1.8, 0.4, (x, y, z), 8)
    cyl("metal", 0x2E3236, 2.2, 1.4, 1.2, (x, y + h, z), 10)
    cyl("glow", color, 1.3, 1.3, 0.2, (x, y + h - 0.2, z), 10)


# ---------- 摩天輪 ----------
R, SIDE, N_CAB = 165, 11, 32


def wheel():
    """輪：兩面華倫式桁架輪圈、吊艙軸、鋼索輻條、輪轂與 LED 燈條（發光的部分整組會換色）。"""
    n = 96
    for z in (-SIDE, SIDE):
        loop("metal", STEEL, circle_path(R, z, n), rect_section(2.4, 2.4))
        loop("metal", STEEL, circle_path(R - 11, z, n), rect_section(1.8, 1.8))
        # 腹桿：之字形
        for k in range(n):
            a0, a1 = k / n * TAU, (k + 1) / n * TAU
            r0, r1 = (R, R - 11) if k % 2 == 0 else (R - 11, R)
            bar("metal", 0xD4DADF, (math.cos(a0) * r0, math.sin(a0) * r0, z), (math.cos(a1) * r1, math.sin(a1) * r1, z), 0.55)
        # LED 燈條：外弦外側、內弦內側各一圈，往外退一點才不會和鋼構同平面（這組會整體換色）
        loop("glow", 0xFFFFFF, circle_path(R + 1.9, z, n), rect_section(1.3, 1.5))
        loop("glow", 0xFFFFFF, circle_path(R - 12.6, z, n), rect_section(1.0, 1.2))
    # 吊艙軸：兩面輪圈之間的橫桿，外加小三角撐
    for k in range(N_CAB):
        a = k / N_CAB * TAU
        ca, sa = math.cos(a), math.sin(a)
        zcyl("metal", STEEL_DARK, 0.9, -SIDE - 1, SIDE + 1, 8, (ca * R, sa * R))
        for z in (-SIDE, SIDE):
            bar("metal", STEEL, (ca * R, sa * R, z), (ca * (R - 11), sa * (R - 11), z * 0.98), 0.7)
    # 內弦之間不放橫向繫桿：吊艙放大後擺過去會碰到，兩面輪圈靠吊艙軸和輪轂撐住
    # 輻條：鋼索從輪轂兩側的法蘭交叉拉到對面的內弦，正面看是放射狀
    for k in range(64):
        a = k / 64 * TAU
        for z0, z1 in ((-17, SIDE), (17, -SIDE)):
            a2 = a + (0.035 if z0 < 0 else -0.035)
            bar("metal", 0xB8C0C8, (math.cos(a) * 8, math.sin(a) * 8, z0), (math.cos(a2) * (R - 11), math.sin(a2) * (R - 11), z1), 0.3, 3)
    # 輻條上的光點：從輪轂往外由藍、紫、粉漸變到青，顏色固定（glow^），不跟著燈條換色
    ramp = [(0x2E6BFF, 0), (0x8A3DFF, 0.35), (0xFF3FA8, 0.7), (0x22E0E8, 1)]

    def neon_at(f):
        for (c0, f0), (c1, f1) in zip(ramp, ramp[1:]):
            if f <= f1:
                k = (f - f0) / (f1 - f0)
                return sum(int(((c0 >> s) & 255) * (1 - k) + ((c1 >> s) & 255) * k) << s for s in (16, 8, 0))
        return ramp[-1][0]

    for k in range(32):
        a = k / 32 * TAU
        for z0, z1 in ((-17, SIDE), (17, -SIDE)):
            a2 = a + (0.035 if z0 < 0 else -0.035)
            p0 = Vector((math.cos(a) * 8, math.sin(a) * 8, z0))
            p1 = Vector((math.cos(a2) * (R - 11), math.sin(a2) * (R - 11), z1))
            for j in range(2, 15):
                f = j / 15
                at = p0.lerp(p1, f)
                box("glow^", neon_at(f), (1.5, 1.5, 1.5), tuple(at - Vector((0, 0.75, 0))))
    # 輪轂的放射狀燈盤：兩側各 24 道光芒，粉青相間
    for z in (-19.4, 19.4):
        for k in range(24):
            a = k / 24 * TAU
            col = 0xFF4FB8 if k % 2 else 0x30E0F0
            add("glow^", col, c.prism("ray", [(5.5, -0.5), (13.5, -1.3), (13.5, 1.3), (5.5, 0.5)], -0.3, 0.3, (0, 0, z), (0, 0, a), 0))
        zcyl("glow^", 0xB070FF, 4.8, z - 0.4, z + 0.4, 20)
    # 輪轂：中間鼓形、兩側法蘭、螺栓圈與穿過去的主軸
    zcyl("metal", 0xC8CED4, 7, -14, 14, 24)
    for z in (-17, 17):
        zcyl("metal", 0xDDE2E6, 11, z - 1.2, z + 1.2, 28)
        for k in range(12):
            a = k / 12 * TAU
            zcyl("metal", 0x6A7078, 0.6, z - 1.8, z + 1.8, 6, (math.cos(a) * 9.4, math.sin(a) * 9.4))
    zcyl("metal", 0x80868E, 3.6, -21, 21, 16)


def wheel_legs():
    """腳架：兩組 A 字鋼管腳、軸承座、混凝土基座、登車月台、站房與排隊棚；原點在地面輪子正下方，輪軸沿 z。"""
    hub = R + 32
    for w in (-1, 1):
        top = Vector((0, hub - 4, w * (SIDE + 8)))
        for u in (-1, 1):
            foot = Vector((u * 70, 4, w * 34))
            tube("metal", 0xDFE3E8, [foot, foot.lerp(top, 0.5), top], 3.4, 12, taper=0.6)
            # 腳底的鉸接座與錨栓
            box("concrete", CONCRETE, (16, 5, 14), (u * 70, 0, w * 34), None, 0.4)
            box("metal", 0x6A7078, (9, 2.2, 8), (u * 70, 5, w * 34))
            for bx in (-3, 3):
                for bz in (-3, 3):
                    cyl("metal", 0x50565C, 0.5, 0.5, 1.2, (u * 70 + bx, 7, w * 34 + bz), 6)
        # A 字的兩道橫撐與斜撐
        for y, half in ((70, 46), (130, 23)):
            k = y / hub
            zz = w * (34 + (SIDE + 8 - 34) * k)
            tube("metal", 0xD4D9DE, [(-70 * (1 - k), y, zz), (70 * (1 - k), y, zz)], 1.6, 8)
        k1, k2 = 70 / hub, 130 / hub
        for u in (-1, 1):
            bar("metal", 0xC8CED4, (u * 70 * (1 - k1), 70, w * (34 + (SIDE + 8 - 34) * k1)), (-u * 70 * (1 - k2) * 0.1, 130, w * (34 + (SIDE + 8 - 34) * k2)), 1.0, 8)
        # 軸承座
        box("metal", 0xB8BEC4, (12, 12, 7), (0, hub - 8, w * (SIDE + 9)), None, 0.5)
        zcyl("metal", 0x70767E, 4.4, w * (SIDE + 5) - 0.01 if w > 0 else -(SIDE + 13), (SIDE + 13) if w > 0 else -(SIDE + 5), 16, (0, hub))
        # 檢修爬梯
        for s in (-1.2, 1.2):
            bar("metal", 0x5A6068, (70 * 0.82 + s, 8, w * 34 * 0.96), (8 + s, hub - 14, w * (SIDE + 9)), 0.25)
    # 基座：圓形廣場、矩形平台
    cyl("paving", 0xB8B2A6, 118, 118, 2.6, (0, 0, 0), 48)
    box("concrete", 0xA8A49C, (180, 4.6, 90), (0, 0, 0), None, 0.4)
    # 登車月台：輪子最低處，兩側坡道與欄杆
    box("concrete", 0xC0BCB4, (64, 10, 30), (0, 0, 0), None, 0.3)
    box("paving", 0x8A8680, (64, 0.4, 30), (0, 10, 0))
    for s in (-1, 1):
        for k in range(12):
            x = -31 + k * 62 / 11
            cyl("metal", 0x4A4E54, 0.25, 0.25, 4.2, (x, 10, s * 14.4), 4)
        tube("metal", 0x8A9096, [(-31, 14.2, s * 14.4), (31, 14.2, s * 14.4)], 0.35, 5)
        slab("concrete", 0xB4B0A8, [(32, 0), (62, 0), (32, 10)], 20, (0, 0, 10), (0, 0 if s > 0 else math.pi, 0))
    for s in (-1, 1):
        box("glow", 0xFFE6B0, (60, 0.3, 0.4), (0, 9.8, s * 15.3))
    # 站房：鋼框玻璃售票亭，正面（-z，朝排隊區）有三個售票窗口和招呼棚，屋簷一圈燈泡
    sx, sz, hw, hd = 0, 60, 28, 13
    box("concrete", 0xD8D8D4, (62, 1.2, 32), (sx, 4.6, sz))
    # 室內：深色後牆上一排暖色燈箱，天花板燈帶；窗下是實牆腰檔，暖光只從上半部透出來
    box("painted", 0x2A2420, (hw * 2 - 2, 16, hd * 2 - 2), (sx, 5.8, sz))
    box("glow", 0x7A5634, (hw * 2 - 3, 7, 0.4), (sx, 11.5, sz - hd + 1.6))
    for x in (-18, -6, 6, 18):
        box("glow", 0xE8B070, (8, 1, 0.4), (sx + x, 19.6, sz - hd + 1.8))
    for zz in (sz - hd, sz + hd):
        box("painted", 0x3A3F46, (hw * 2, 5.6, 0.8), (sx, 5.8, zz))
        box("metal", 0x30343A, (hw * 2 + 0.4, 0.8, 1), (sx, 11.2, zz))
        box("metal", 0x30343A, (hw * 2 + 0.4, 0.8, 1), (sx, 21.6, zz))
        for k in range(9):
            box("metal", 0x30343A, (0.9, 16.6, 1), (sx - hw + k * 7, 5.8, zz))
    for xx in (sx - hw, sx + hw):
        box("painted", 0x3A3F46, (0.8, 16.6, hd * 2), (xx, 5.8, sz))
    # 售票窗口：亮的小窗、窗台、窗口上方的小燈
    for x in (-14, 0, 14):
        box("glow", 0xFFD490, (7, 5, 0.3), (sx + x, 11.6, sz - hd - 0.7))
        box("metal", 0x50565E, (8.4, 0.6, 2.6), (sx + x, 11, sz - hd - 1.2))
        box("metal", 0x30343A, (8.4, 0.6, 0.8), (sx + x, 16.6, sz - hd - 0.9))
    # 平屋頂與一圈燈泡
    box("painted", 0xEDEFF1, (66, 2.6, 34), (sx, 22.4, sz))
    box("painted", 0x3A3F46, (66.4, 0.8, 34.4), (sx, 22, sz))
    bulbs = [0xFFE6A0, 0xFF6FB0, 0x60E0FF]
    i = 0
    for x0, z0, x1, z1 in ((-33, -17, 33, -17), (33, -17, 33, 17), (33, 17, -33, 17), (-33, 17, -33, -17)):
        nb = int(math.hypot(x1 - x0, z1 - z0) / 3)
        for j in range(nb):
            f = j / nb
            x, z = x0 + (x1 - x0) * f, z0 + (z1 - z0) * f
            add("glow", bulbs[i % 3], c.capsule("bulb", (sx + x * 1.01, 23.6, sz + z * 1.03), (sx + x * 1.01, 24.2, sz + z * 1.03), 0.55, 0, 4))
            i += 1
    # 招呼棚：從屋頂往排隊區斜斜伸出，下面兩排嵌燈
    add("painted", 0xE8EAEC, c.make("awning", [(-30, 22.4, sz - 17), (30, 22.4, sz - 17), (30, 19.6, sz - 30), (-30, 19.6, sz - 30), (-30, 23.4, sz - 17), (30, 23.4, sz - 17), (30, 20.6, sz - 30), (-30, 20.6, sz - 30)], [[0, 1, 2, 3], [7, 6, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]], 0))
    for x in range(-25, 26, 10):
        cyl("glow", 0xFFE8C0, 0.8, 0.8, 0.2, (sx + x, 19.9, sz - 24), 8)
    for x in (-29, 29):
        cyl("metal", 0x60666E, 0.35, 0.35, 15, (sx + x, 4.6, sz - 29.4), 6)
    # 排隊棚：細鋼柱撐張拉膜，下面是蛇形欄杆
    for k in range(5):
        x = -44 + k * 22
        for z in (20, 40):
            cyl("metal", 0x60666E, 0.45, 0.45, 15, (x, 4.6, z if k % 2 == 0 else z - 2), 6)
    for i in range(4):
        x0 = -44 + i * 22
        pts = [(x0, 19.6, 20), (x0 + 11, 17.2, 30), (x0 + 22, 19.6, 20), (x0 + 22, 19.6, 38), (x0 + 11, 17.6, 30), (x0, 19.6, 40)]
        add("smooth", 0xF2F0EA, c.make("membrane", [pts[0], pts[1], pts[2], pts[3], pts[5]], [[0, 1, 2], [2, 1, 3], [3, 1, 4], [4, 1, 0]], 0))
    for row in range(3):
        z = 24 + row * 5
        tube("metal", 0x9AA0A6, [(-42, 7.8, z), (40, 7.8, z)], 0.3, 4)
        box("glow", 0x60D8FF, (80, 0.25, 0.25), (-1, 5.2, z + 0.4))
        for k in range(8):
            cyl("metal", 0x5A6068, 0.3, 0.3, 3.2, (-42 + k * 11.7, 4.6, z), 4)


def gondola():
    """吊艙：吊臂從軸往下，蛋形玻璃艙、上下金屬殼、主色腰帶、座椅、門、底燈；原點在吊點。"""
    seg = 16
    y0 = -18.5  # 艙底
    # 上殼（金屬）、玻璃艙身、下殼
    lathe("painted", 0xE8EBEE, [(5.2, 13.2), (5.8, 13.6), (5.0, 14.8), (2.8, 15.8), (0.3, 16.1)], (0, y0, 0), seg)
    lathe("painted*", 0xFFFFFF, [(5.7, 2.2), (6.4, 2.6), (6.45, 3.6), (6.2, 3.7)], (0, y0, 0), seg)
    lathe("painted", 0xD8DCE0, [(0.3, -0.2), (3.6, 0.1), (5.4, 1.1), (5.9, 2.3)], (0, y0, 0), seg)
    # 室內暖光：上亮下暗兩段，像天花板燈照下來
    lathe("glow", 0x9A6A3C, [(6.1, 3.6), (6.5, 6.5)], (0, y0, 0), seg)
    lathe("glow", 0xFFC880, [(6.5, 6.5), (6.4, 10.5), (5.7, 13.2)], (0, y0, 0), seg)
    # 豎框
    for k in range(8):
        a = k / 8 * TAU + 0.2
        pts = [(math.cos(a) * r, y0 + y, math.sin(a) * r) for r, y in ((6.5, 3.4), (6.85, 6.5), (6.7, 10.5), (5.95, 13.3))]
        tube("painted", 0xE8EBEE, pts, 0.28, 4)
    # 門：前面（+z）的深色門框
    for x in (-2.2, 2.2):
        tube("painted", 0x3A3F46, [(x, y0 + 3.6, 6.7), (x, y0 + 6.5, 7.0), (x, y0 + 10.5, 6.85), (x, y0 + 13, 6.1)], 0.3, 4)
    # 座椅椅背與乘客的剪影，貼在窗面外一點點（窗面是發光的室內）
    for k in range(10):
        a = k / 10 * TAU + 0.31
        if abs(math.sin(a) - 1) < 0.25:
            continue  # 門
        ca, sa = math.cos(a), math.sin(a)
        box("painted", 0x2A2E36, (1.6, 2.2, 0.4), (ca * 6.62, y0 + 4.2, sa * 6.62), (0, math.pi / 2 - a, 0))
        if k % 3 == 0:
            add("painted", 0x2A2E36, c.capsule("rider", (ca * 6.66, y0 + 6.4, sa * 6.66), (ca * 6.66, y0 + 8.2, sa * 6.66), 0.7, 0, 5))
    # 吊臂：從軸往下分成兩支接到艙頂
    cyl("metal", 0xB8BEC4, 0.8, 0.8, 4.2, (0, -3.6, 0), 8)
    for x in (-2.4, 2.4):
        bar("metal", 0xB8BEC4, (0, -1.8, 0), (x, y0 + 15.4, 0), 0.45, 5)
    zcyl("metal", 0x80868E, 1.2, -1.6, 1.6, 10, (0, 0))
    # 底燈：一圈暖白燈環加中間的燈
    loop("glow", 0xFFE6B8, circle_path(4.2, y0 + 0.1, 16, "y"), rect_section(0.5, 0.4))
    cyl("glow", 0xFFFFFF, 1.4, 1.4, 0.15, (0, y0 - 0.25, 0), 10)


# ---------- 音樂廳 ----------
HA, HB = 150, 112  # 屋頂外緣
GA, GB = 116, 84  # 玻璃大廳


def roof_y(r, a):
    """屋頂頂面高度：中間拱起，外緣像波浪起伏，正面（+z）往上翹當雨庇。"""
    front = max(0.0, math.sin(a)) ** 3
    return 80 + 16 * (1 - r * r) + 17 * r * r * math.sin(a * 2 + 0.7) + 16 * r ** 3 * front


def roof_thick(r):
    return 4.2 + 7 * (1 - r) ** 1.4


def hall():
    rings, seg = 14, 72
    P = lambda r, a, y: Vector((math.cos(a) * HA * r, y, math.sin(a) * HB * r))
    # 屋頂：頂面、底面、外緣一圈收邊，做成一整片有厚度的曲面
    top = [[P(i / rings, k / seg * TAU, roof_y(i / rings, k / seg * TAU)) for k in range(seg)] for i in range(1, rings + 1)]
    bot = [[P(i / rings, k / seg * TAU, roof_y(i / rings, k / seg * TAU) - roof_thick(i / rings)) for k in range(seg)] for i in range(1, rings + 1)]
    ctop = Vector((0, roof_y(0, 0), 0))
    cbot = Vector((0, roof_y(0, 0) - roof_thick(0), 0))
    verts = [ctop, cbot] + [v for r in top for v in r] + [v for r in bot for v in r]
    faces = []
    T = lambda i, k: 2 + i * seg + k % seg
    B = lambda i, k: 2 + rings * seg + i * seg + k % seg
    for k in range(seg):
        faces.append([0, T(0, k + 1), T(0, k)])
        faces.append([1, B(0, k), B(0, k + 1)])
        for i in range(rings - 1):
            faces.append([T(i, k), T(i, k + 1), T(i + 1, k + 1), T(i + 1, k)])
            faces.append([B(i, k), B(i + 1, k), B(i + 1, k + 1), B(i, k + 1)])
        faces.append([T(rings - 1, k), T(rings - 1, k + 1), B(rings - 1, k + 1), B(rings - 1, k)])
    add("painted", 0xF0EFEA, c.make("roof", verts, faces, 0))
    # 面板分縫：屋面是沿 x 方向鋪的長條金屬板，縫順著曲面從一邊緣走到另一邊緣（不是同心圓）
    def on_roof(x, z, lift):
        r = math.hypot(x / HA, z / HB)
        a = math.atan2(z / HB, x / HA)
        return (x, roof_y(r, a) + lift, z)

    for z in range(-104, 105, 8):
        half = HA * math.sqrt(max(0.0, 1 - (z / HB) ** 2)) - 3
        if half < 10:
            continue
        n = max(4, int(half / 6))
        tube("painted", 0xB4B2AA, [on_roof(-half + 2 * half * i / n, z, 0.15) for i in range(n + 1)], 0.2, 3)
    # 板端的橫縫：錯開排，像一片片長板接起來
    for z in range(-100, 101, 8):
        for xs in ((-60, 30) if (z // 8) % 2 else (-30, 60)):
            if (xs / HA) ** 2 + (z / HB) ** 2 > 0.9:
                continue
            tube("painted", 0xB4B2AA, [on_roof(xs, z - 3.9, 0.15), on_roof(xs, z + 3.9, 0.15)], 0.18, 3)
    # 外緣收邊：一條金屬滴水線
    loop("metal", 0xC8CCD0, [(tuple(P(1.005, k / seg * TAU, roof_y(1, k / seg * TAU) - roof_thick(1) / 2)), tuple(Vector((math.cos(k / seg * TAU) / HA, 0, math.sin(k / seg * TAU) / HB)).normalized()), (0, 1, 0)) for k in range(seg)], rect_section(0.6, roof_thick(1) + 0.6))
    # 屋頂邊緣的燈線：滴水線下緣一圈暖白
    loop("glow", 0xFFE4B8, [(tuple(P(1.01, k / seg * TAU, roof_y(1, k / seg * TAU) - roof_thick(1) - 0.5)), tuple(Vector((math.cos(k / seg * TAU) / HA, 0, math.sin(k / seg * TAU) / HB)).normalized()), (0, 1, 0)) for k in range(seg)], rect_section(0.6, 0.5))
    # 出挑底面的洗牆光：格柵後面一層暗暖色的發光面（離屋頂底面 0.3，往外漸暗），木條是剪影
    for i in range(4):
        r0, r1 = 0.74 + i * 0.06, 0.8 + i * 0.06
        col = (0xA8703C, 0x8E5C30, 0x744A26, 0x5A381C)[i]
        ring = lambda r: [P(r, k / seg * TAU, roof_y(r, k / seg * TAU) - roof_thick(r) - 0.3) for k in range(seg)]
        add("glow", col, c.loft_rings("soffit", [ring(r0), ring(r1)], 0, cap=False))
    # 出挑底面：木格柵與嵌燈（只做玻璃大廳外面那圈，裡面看不到）
    for k in range(seg):
        a = (k + 0.5) / seg * TAU
        pts = [P(r, a, roof_y(r, a) - roof_thick(r) - 0.6) for r in (0.74, 0.8, 0.86, 0.92, 0.98)]
        tube("wood", 0x5A3A22, pts, 0.55, 4)
    for r in (0.79, 0.88, 0.96):
        for k in range(0, seg, 2):
            a = (k + 0.2) / seg * TAU
            p = P(r, a, roof_y(r, a) - roof_thick(r) - 1.3)
            cyl("glow", 0xFFE2B0, 0.7, 0.7, 0.2, tuple(p), 6)
    # 玻璃大廳：地坪、樓板邊、鋼豎梃、橫料，內牆是亮著的暖光；豎梃之間不放不透明的玻璃，才看得到裡面
    floor0 = 5.0
    ring_n = 64
    add("stone", 0xD2CCC0, c.loft_rings("podium", [[(math.cos(i / ring_n * TAU) * (GA + 6), y, math.sin(i / ring_n * TAU) * (GB + 6)) for i in range(ring_n)] for y in (0, floor0)], 0))
    hall_top = lambda a: roof_y(GA / HA, a) - roof_thick(GA / HA)
    for lv, y in enumerate((floor0, 24, 42)):
        k = 1 - lv * 0.06
        add("concrete", 0xE4E2DC, c.loft_rings("slab", [[(math.cos(i / ring_n * TAU) * GA * k, yy, math.sin(i / ring_n * TAU) * GB * k) for i in range(ring_n)] for yy in (y - 1.2, y)], 0))
        if lv:
            loop("metal", 0x8A9096, ellipse_path(GA * k - 0.6, GB * k - 0.6, y + 3, ring_n), rect_section(0.3, 0.3))
    # 內部的音樂廳外殼（木色，被洗牆燈照亮）與暖光牆
    add("glow", 0x9A6A3A, c.loft_rings("inner", [[(math.cos(i / ring_n * TAU) * GA * 0.72, y, math.sin(i / ring_n * TAU) * GB * 0.66) for i in range(ring_n)] for y in (floor0, 60)], 0))
    add("wood", 0x8A5A32, c.loft_rings("shell", [[(math.cos(i / ring_n * TAU) * GA * r, y, math.sin(i / ring_n * TAU) * GB * r * 0.95) for i in range(ring_n)] for r, y in ((0.74, 60), (0.6, 74), (0.3, 80))], 0))
    # 外圈豎梃與橫料，跟著屋頂高度
    nm = 96
    for i in range(nm):
        a = i / nm * TAU
        x, z = math.cos(a) * GA, math.sin(a) * GB
        h = hall_top(a)
        out = Vector((math.cos(a) / GA, 0, math.sin(a) / GB)).normalized()
        box("metal", 0x3A4048, (0.7, h - floor0, 1.6), (x + out.x * 0.4, floor0, z + out.z * 0.4), (0, math.atan2(out.x, out.z), 0))
    for y in (14, 24, 33, 42, 52, 62, 72):
        loop("metal", 0x3A4048, ellipse_path(GA + 0.6, GB + 0.6, y, ring_n), rect_section(0.9, 0.5))
    # 上半部的玻璃（深色反光），樓上看不到裡面也合理
    for i in range(ring_n):
        a0, a1 = i / ring_n * TAU, (i + 1) / ring_n * TAU
        h0, h1 = hall_top(a0), hall_top(a1)
        q = [(math.cos(a0) * GA, 62, math.sin(a0) * GB), (math.cos(a1) * GA, 62, math.sin(a1) * GB), (math.cos(a1) * GA, h1, math.sin(a1) * GB), (math.cos(a0) * GA, h0, math.sin(a0) * GB)]
        add("glass", GLASS, c.make("clere", q, [[0, 1, 2, 3]], 0))
    # 帷幕的反光層：豎梃外側一部分格子掛深色反光玻璃，其他格子看得到裡面的暖光，兩層分得開
    rnd = random.Random(11)
    rows = (14, 24, 33, 42, 52, 62)
    for i in range(nm):
        a0, a1 = i / nm * TAU, (i + 1) / nm * TAU
        for y0, y1 in zip(rows, rows[1:]):
            if rnd.random() > 0.3:
                continue
            k = 1.004
            q = [(math.cos(a0) * GA * k, y0 + 0.3, math.sin(a0) * GB * k), (math.cos(a1) * GA * k, y0 + 0.3, math.sin(a1) * GB * k), (math.cos(a1) * GA * k, y1 - 0.3, math.sin(a1) * GB * k), (math.cos(a0) * GA * k, y1 - 0.3, math.sin(a0) * GB * k)]
            add("glass", 0x1E2A34, c.make("pane", q, [[0, 1, 2, 3]], 0))
    # 大廳裡的樓梯（兩座旋轉樓梯）與吊燈
    rnd = random.Random(3)
    for sx in (-1, 1):
        cx, cz = sx * 62, 48
        for s in range(18):
            a = s / 18 * math.pi * 1.4 + (0 if sx > 0 else math.pi)
            y = floor0 + s * (24 - floor0) / 18
            box("stone", 0xE8E4DA, (9, 1, 3.2), (cx + math.cos(a) * 7, y, cz + math.sin(a) * 7), (0, -a, 0))
        tube("metal", 0xD0B070, [(cx + math.cos(s / 12 * math.pi * 1.4 + (0 if sx > 0 else math.pi)) * 11.5, floor0 + 4 + s * (24 - floor0) / 12, cz + math.sin(s / 12 * math.pi * 1.4 + (0 if sx > 0 else math.pi)) * 11.5) for s in range(13)], 0.3, 4)
    for k in range(9):
        a = math.pi * (0.15 + 0.7 * k / 8)
        cx, cz = math.cos(a) * GA * 0.86, math.sin(a) * GB * 0.86
        cyl("metal", 0x9A8A60, 0.12, 0.12, 14, (cx, 58, cz), 3)
        for j in range(7):
            rr = rnd.uniform(0.8, 2.6)
            aa = j / 7 * TAU
            add("glow", 0xFFD9A0, c.capsule("bulb", (cx + math.cos(aa) * rr, 55 + rnd.uniform(-1.5, 1.5), cz + math.sin(aa) * rr), (cx + math.cos(aa) * rr, 55.6 + rnd.uniform(-1.5, 1.5), cz + math.sin(aa) * rr), 0.55, 0, 4))
    # 撐住出挑的 V 形細柱（斜向一對，接到屋頂底面）
    for k in range(12):
        a = (k / 12) * TAU + 0.26
        if abs(math.sin(a) - 1) < 0.08:
            continue
        r = 0.9
        foot = Vector((math.cos(a) * HA * r, floor0, math.sin(a) * HB * r))
        for da in (-0.05, 0.05):
            tip = P(0.93, a + da, roof_y(0.93, a + da) - roof_thick(0.93))
            tube("metal", 0xE4E8EC, [foot, tip], 0.9, 8)
        cyl("metal", 0x7A8088, 1.6, 2, 1.2, tuple(foot), 8)
        # 洗牆燈：柱腳往上打
        box("glow", 0xFFE6C0, (2.4, 0.5, 2.4), tuple(foot + Vector((0, 1.3, 0))))
    # 入口：大階梯、雨庇、門
    w, z0, z1 = 120, GB - 6, 132
    steps = 10
    for s in range(steps):
        zz = z1 - (s + 0.5) * (z1 - z0) / steps
        box("stone", 0xD8D2C6 if s % 2 else 0xCFC9BC, (w - s * 3, floor0 * (s + 1) / steps + 2.6, (z1 - z0) / steps + 0.1), (0, 0, zz))
    for side in (-1, 1):
        box("stone", 0xBFB8AA, (5, floor0 + 3.4, z1 - z0), (side * (w / 2 + 1), 0, (z0 + z1) / 2))
        tube("metal", 0xC8CCD0, [(side * (w / 2 - 6), 6.4, z1 - 1), (side * (w / 2 - 6), floor0 + 5.4, z0 + 6)], 0.3, 5)
        tube("metal", 0xC8CCD0, [(side * 18, 6.4, z1 - 1), (side * 18, floor0 + 5.4, z0 + 6)], 0.3, 5)
    for k in range(10):
        x = -45 + k * 10
        box("glow", 0xFFE0B0, (6, 0.3, 0.3), (x, 2.7, z1 - 0.2))
    # 雨庇：鋼框玻璃，吊桿拉到屋頂
    cz0 = GB - 2
    box("metal", 0x40464E, (84, 1.2, 22), (0, 22, cz0 + 11))
    box("glass", 0x6A8AA0, (82, 0.4, 20), (0, 23.2, cz0 + 11))
    for x in (-40, -20, 0, 20, 40):
        tube("metal", 0x9AA0A8, [(x, 23.2, cz0 + 20), (x, roof_y(0.92, math.pi / 2) - roof_thick(0.92) - 1, cz0 + 20)], 0.25, 4)
        cyl("glow", 0xFFE8C0, 1.2, 1.2, 0.2, (x, 21.7, cz0 + 11), 8)
    # 門：三組雙開玻璃門，門框深色
    for x in (-26, 0, 26):
        box("metal", 0x30343A, (18, 13, 1.4), (x, floor0, GB - 0.5))
        box("glow", 0xE8B070, (16, 11.5, 0.3), (x, floor0, GB + 0.4))
        box("metal", 0x30343A, (0.6, 11.5, 0.6), (x, floor0, GB + 0.7))
    # 廣場：鋪面（分塊）、燈柱、矮樹池
    cyl("paving", 0xB7B0A4, 158, 158, 1.2, (0, 0, 0), 64)
    for r in (124, 140, 152):
        loop("paving", 0x8E887E, circle_path(r, 1.3, 64, "y"), rect_section(0.8, 0.3))
    for k in range(32):
        a = k / 32 * TAU
        bar("paving", 0x8E887E, (math.cos(a) * 122, 1.3, math.sin(a) * 122), (math.cos(a) * 157, 1.3, math.sin(a) * 157), 0.25)
    for k in range(14):
        a = k / 14 * TAU + 0.2
        x, z = math.cos(a) * 146, math.sin(a) * 146
        if z > 100 and abs(x) < 80:
            continue  # 名牌前面留空
        lamp_post(x, z, 16, WARM, 1.2)
    for k in range(6):
        a = k / 6 * TAU + 0.5
        if math.sin(a) > 0.5:
            continue
        x, z = math.cos(a) * 134, math.sin(a) * 104
        cyl("stone", 0xA8A294, 8, 8, 2.6, (x, 1.2, z), 16)
        lathe("smooth", 0x3F6A30, [(7, 0), (7.5, 2), (6, 4.5), (2, 6.2), (0.1, 6.5)], (x, 3.6, z), 10)


# ---------- 電視塔 ----------
SHAFT = 560


def core_r(y):
    """筒身半徑：底部 20 往上收到 11.5。"""
    pts = [(0, 20), (90, 17.5), (220, 14.6), (SHAFT, 11.5)]
    for (y0, r0), (y1, r1) in zip(pts, pts[1:]):
        if y <= y1:
            return r0 + (r1 - r0) * (y - y0) / (y1 - y0)
    return 11.5


def fin_r(y):
    """扶壁外緣：底部 46，曲線往上收進筒身。"""
    return core_r(y) + 26 * math.exp(-y / 55)


def room(b, y0, y1, r, light, seed):
    """觀景台室內：一圈柱子、站在窗邊的人影、天花板燈環；r 是窗內側的半徑。"""
    rnd = random.Random(seed)
    for k in range(12):
        a = k / 12 * TAU + 0.13
        cyl("painted", 0x30343A, 1.1, 1.1, y1 - y0, (math.cos(a) * (r - 2.6), b + y0, math.sin(a) * (r - 2.6)), 6)
    loop("glow", light, circle_path(r - 1.2, b + y1 - 1.2, 48, "y"), rect_section(2.2, 0.5))
    for k in range(26):
        a = rnd.uniform(0, TAU)
        h = rnd.uniform(4.6, 5.8)
        p = Vector((math.cos(a) * (r - 1.4), b + y0, math.sin(a) * (r - 1.4)))
        add("painted", 0x22252C, c.capsule("person", p + Vector((0, 1.2, 0)), p + Vector((0, h - 1, 0)), 0.75, 0, 5))
    for k in range(8):
        a = k / 8 * TAU + 0.4
        cyl("glow", 0xFFE6B0, 0.6, 0.6, 0.6, (math.cos(a) * (r - 4), b + y0 + 2.6, math.sin(a) * (r - 4)), 6)


def tower():
    seg = 32
    ys = [0, 10, 25, 45, 70, 100, 140, 180, 220, 300, 400, SHAFT]
    lathe("concrete", 0xB2AEA6, [(core_r(y), y) for y in ys] + [(0.1, SHAFT)], (0, 0, 0), seg)
    # 模板分縫：每 20 一圈淺溝
    for y in range(20, SHAFT - 92, 20):
        loop("concrete", 0x8E8A84, circle_path(core_r(y) + 0.08, y, seg, "y"), [(0, -0.4), (0.35, 0), (0, 0.4)])
    # 三道扶壁：外緣是收分曲線，下面寬上面細
    for k in range(3):
        a = k / 3 * TAU + math.pi / 2
        prof = [(core_r(0) - 3, 0)] + [(fin_r(y), y) for y in (0, 15, 35, 60, 90, 130, 180, 240, 300)] + [(core_r(300) - 2, 300)]
        rot = (0, -a, 0)
        slab("concrete", 0xB8B4AC, prof, 7, (0, 0, 3.5), rot, 0.6)
    for k in range(3):
        a = k / 3 * TAU + math.pi / 2 + math.pi / 3
        pts = [(math.cos(a) * (core_r(y) + 0.9), y, math.sin(a) * (core_r(y) + 0.9)) for y in range(90, SHAFT - 92, 30)]
        tube("glow", 0xA8CCF0, pts, 0.6, 4)
        # 扶壁外緣的燈線：順著收分曲線往上，接到筒身的燈線
        b = a - math.pi / 3
        edge = [(fin_r(y) + 0.6, y) for y in (3, 15, 35, 60, 90, 130, 180, 240, 290)]
        tube("glow", 0x40D8F0, [(math.cos(b) * r, y, math.sin(b) * r) for r, y in edge], 0.55, 4)
    # 洗牆光：塔腳的投光燈往上打，筒身下面亮、往上漸暗，靠近觀景台又被台底的燈照亮
    # 做法是貼在筒身外 0.2 的發光薄殼，分段給顏色（發光面不和牆面同平面）
    wash = [(0, 0x9AA6BC), (40, 0x7A86A0), (100, 0x56607A), (180, 0x3C4458), (280, 0x2C323E), (380, 0x2A2F3A), (440, 0x343A48), (SHAFT - 90, 0x56607A)]
    for (y0, c0), (y1, c1) in zip(wash, wash[1:]):
        steps = max(1, int((y1 - y0) / 20))
        for j in range(steps):
            ya, yb = y0 + (y1 - y0) * j / steps, y0 + (y1 - y0) * (j + 1) / steps
            f = (j + 0.5) / steps
            col = sum(int(((c0 >> s) & 255) * (1 - f) + ((c1 >> s) & 255) * f) << s for s in (16, 8, 0))
            add("glow", col, c.loft_rings("wash", [[(math.cos(i / seg * TAU) * (core_r(y) + 0.2), y, math.sin(i / seg * TAU) * (core_r(y) + 0.2)) for i in range(seg)] for y in (ya, yb)], 0, cap=False))
    # 筒身上的檢修小窗
    for y in range(120, SHAFT - 100, 60):
        for k in range(3):
            a = k / 3 * TAU + math.pi / 2 + math.pi / 3 + 0.5
            r = core_r(y) + 0.1
            box("glow", 0x8A6A40, (1.4, 3, 0.6), (math.cos(a) * r, y, math.sin(a) * r), (0, math.pi / 2 - a, 0))
    # 觀景台：下層混凝土托盤、傾斜玻璃、中層露台欄杆、上層玻璃、設備艙百葉、頂蓋
    b = SHAFT - 90
    lathe("concrete", 0xC4C0B8, [(12, 0), (30, 4), (46, 13), (51, 20), (51.5, 22), (0.1, 22)], (0, b, 0), 48)
    # 下層：玻璃往外斜（下窄上寬），豎梃；室內是深色的後牆、柱子、人影，天花板一圈燈
    lathe("glow", 0x4A3424, [(44, 22), (46.5, 46)], (0, b, 0), 40)
    room(b, 22, 46, 47.6, 0xFFD8A0, 7)
    for k in range(48):
        a = k / 48 * TAU
        bar("metal", 0x3A4048, (math.cos(a) * 51.2, b + 22, math.sin(a) * 51.2), (math.cos(a) * 54.2, b + 46, math.sin(a) * 54.2), 0.45)
    loop("metal", 0x3A4048, circle_path(52.7, b + 34, 48, "y"), rect_section(0.6, 0.5))
    lathe("concrete", 0xC8C4BC, [(54.5, 0), (55, 2), (54.5, 4), (0.1, 4)], (0, b + 46, 0), 48)
    # 中層露台：欄杆
    for k in range(64):
        a = k / 64 * TAU
        cyl("metal", 0x50565E, 0.2, 0.2, 4.4, (math.cos(a) * 53.6, b + 50, math.sin(a) * 53.6), 4)
    loop("metal", 0x8A9096, circle_path(53.6, b + 54.6, 64, "y"), rect_section(0.4, 0.4))
    loop("glow", 0xFFE0B0, circle_path(54.8, b + 49.4, 64, "y"), rect_section(0.3, 0.3))
    # 上層：玻璃往內斜，旋轉餐廳
    lathe("concrete", 0xB8B4AC, [(46, 0), (46, 4)], (0, b + 50, 0), 40)
    lathe("glow", 0x5A3E28, [(40.5, 54), (36.5, 70)], (0, b, 0), 40)
    room(b, 54, 69, 43.2, 0xFFC890, 11)
    for k in range(40):
        a = k / 40 * TAU
        bar("metal", 0x3A4048, (math.cos(a) * 46, b + 54, math.sin(a) * 46), (math.cos(a) * 40.6, b + 70, math.sin(a) * 40.6), 0.4)
    lathe("concrete", 0xC4C0B8, [(42, 70), (44, 72), (30, 76), (26, 78)], (0, b, 0), 40)
    # 設備艙：百葉
    lathe("concrete", 0x9A968E, [(25, 78), (25, 92), (0.1, 92)], (0, b, 0), 24)
    for k in range(36):
        a = k / 36 * TAU
        box("metal", 0x80868E, (2.4, 13, 0.5), (math.cos(a) * 25.8, b + 78.5, math.sin(a) * 25.8), (0, math.pi / 2 - a, 0))
    lathe("concrete", 0xB8B4AC, [(27, 92), (27, 94), (16, 100), (8, 102), (0.1, 102)], (0, b, 0), 24)
    # 觀景台上下各一圈霓虹環：台底洋紅、頂上青色
    loop("glow", 0xFF3FA8, circle_path(52.2, b + 20.4, 64, "y"), rect_section(0.9, 1.1))
    loop("glow", 0x30E0F0, circle_path(44.9, b + 71.2, 64, "y"), rect_section(0.8, 1.0))
    # 天線：三角鋼桁架，紅白分段，爬梯，再往上是圓桿
    base = SHAFT + 12
    top = SHAFT + 132
    legs = []
    for k in range(3):
        a = k / 3 * TAU
        legs.append([(math.cos(a) * 7.5, base, math.sin(a) * 7.5), (math.cos(a) * 3.6, top, math.sin(a) * 3.6)])
        tube("metal", 0xE8EAEE, legs[-1], 0.7, 6)
    nseg = 12
    for j in range(nseg):
        y0 = base + j * (top - base) / nseg
        y1 = y0 + (top - base) / nseg
        rr = lambda y: 7.5 + (3.6 - 7.5) * (y - base) / (top - base)
        col = 0xC8302A if (j // 2) % 2 == 0 else 0xF0F0EE
        for k in range(3):
            a0, a1 = k / 3 * TAU, (k + 1) / 3 * TAU
            p = lambda a, y: (math.cos(a) * rr(y), y, math.sin(a) * rr(y))
            bar("painted", col, p(a0, y0), p(a1, y0), 0.35)
            bar("painted", col, p(a0, y0), p(a1, y1), 0.3)
    # 中間的饋線管與爬梯
    cyl("painted", 0xD8DCE0, 2.2, 2.2, top - base, (0, base, 0), 10)
    for s in (-0.8, 0.8):
        bar("metal", 0x6A7078, (5.6, base, s), (2.8, top, s), 0.18)
    for j in range(40):
        y = base + 2 + j * 2.9
        x = 5.6 + (2.8 - 5.6) * (y - base) / (top - base)
        bar("metal", 0x6A7078, (x, y, -0.8), (x, y, 0.8), 0.12)
    # 平台與上段圓桿（紅白相間）
    lathe("metal", 0xB8BEC4, [(9, 0), (9, 1.2), (0.1, 1.2)], (0, top - 1, 0), 16)
    for j in range(6):
        y0 = top + j * 25
        cyl("painted", 0xC8302A if j % 2 == 0 else 0xF0F0EE, 3.4 - j * 0.35, 3.6 - j * 0.35, 25, (0, y0, 0), 12)
    cyl("painted", 0xF0F0EE, 0.5, 1.4, SHAFT + 284 - top - 150, (0, top + 150, 0), 8)
    # 基座：環形廣場、入口大廳（玻璃、雨庇），朝 +x 的路網方向
    cyl("paving", 0xB8B2A6, 108, 108, 2.6, (0, 0, 0), 48)
    # 入口大廳：順著塔身的弧形量體（朝 +x 的扇形），玻璃弧牆、弧形雨庇往外出挑
    r0, r1, a0, a1 = 50, 82, -0.95, 0.95
    n = 28
    arc = lambda r, y, k: (math.cos(a0 + (a1 - a0) * k / n) * r, y, math.sin(a0 + (a1 - a0) * k / n) * r)
    sector = lambda ra, rb, ya, yb: [[arc(ra, y, k) for k in range(n + 1)] + [arc(rb, y, k) for k in range(n, -1, -1)] for y in (ya, yb)]
    add("concrete", 0xD0D0CC, c.loft_rings("floor", sector(r0, r1, 2.6, 4.2), 0))
    add("painted", 0x2A2420, c.loft_rings("back", sector(r0, r0 + 2, 4.2, 22), 0))
    # 室內暖光（深淺兩段）、樓梯、人影
    for k in range(n):
        f = k / n
        col = 0x8A6238 if k % 4 else 0xC89058
        add("glow", col, c.make("lit", [arc(r0 + 2.2, 4.2, k), arc(r0 + 2.2, 4.2, k + 1), arc(r0 + 2.2, 21, k + 1), arc(r0 + 2.2, 21, k)], [[0, 1, 2, 3]], 0))
    for k in range(0, n, 3):
        add("painted", 0x2A2E36, c.capsule("visitor", arc(r1 - 8, 5, k + 1.3), arc(r1 - 8, 9.2, k + 1.3), 1, 0, 5))
    # 玻璃弧牆：豎梃、橫料、少數幾片深色反光玻璃
    for k in range(n + 1):
        add("metal", 0x30343A, c.box("mull", (1, 18, 1), tuple(Vector(arc(r1, 13.2, k))), (0, -(a0 + (a1 - a0) * k / n), 0), 0))
    for y in (9, 21.5):
        add("metal", 0x30343A, c.loft_rings("tran", sector(r1 - 0.5, r1 + 0.5, y, y + 0.8), 0))
    for k in range(0, n, 5):
        add("glass", 0x4A6A80, c.make("pane", [arc(r1 + 0.2, 9.8, k), arc(r1 + 0.2, 9.8, k + 1), arc(r1 + 0.2, 21.5, k + 1), arc(r1 + 0.2, 21.5, k)], [[0, 1, 2, 3]], 0))
    # 弧形雨庇：外緣薄、往外挑 14，底下嵌燈，細柱撐住，外緣一條燈線
    add("painted", 0xE8EAEC, c.loft_rings("roof", [[arc(46, y, k) for k in range(n + 1)] + [arc(r1 + 14, y - 0.8, k) for k in range(n, -1, -1)] for y in (22.4, 24.6)], 0))
    for k in range(1, n, 2):
        add("glow", 0xFFE8C0, c.cylinder("dl", 0.9, 0.9, 0.2, tuple(Vector(arc(r1 + 7, 22.1, k))), None, 0, 8))
    for k in range(0, n + 1, 7):
        add("metal", 0x8A9096, c.cylinder("col", 0.5, 0.5, 19, tuple(Vector(arc(r1 + 12, 12.1, k))), None, 0, 8))
    loop("glow", 0xFFE0B0, [(arc(r1 + 14.2, 22.4, k), (1, 0, 0), (0, 1, 0)) for k in range(n + 1)] + [(arc(r1 + 14.2, 22.4, n - k), (1, 0, 0), (0, 1, 0)) for k in range(1, n)], rect_section(0.3, 0.4))
    # 塔腳的洗牆燈
    for k in range(6):
        a = k / 6 * TAU
        box("glow", 0xD8E8FF, (3, 0.6, 3), (math.cos(a) * 52, 2.6, math.sin(a) * 52))


# ---------- 高架捷運 ----------
DECK = 70


def metro_beam():
    """一段長 60 的箱型梁（沿 x），頂面在 DECK：梁身、翼板、護欄、軌道、接觸軌、線槽、梁下燈帶；原點在梁段中心地面。"""
    L = 60
    # 箱型斷面：上寬下窄
    sec = [(-17, DECK), (17, DECK), (17, DECK - 2), (10, DECK - 3.4), (8, DECK - 11), (-8, DECK - 11), (-10, DECK - 3.4), (-17, DECK - 2)]
    slab("concrete", 0xC4C0B8, [(z, y) for z, y in sec], L, (-L / 2, 0, 0), (0, math.pi / 2, 0))
    # 護欄矮牆與頂上的扶手
    for s in (-1, 1):
        box("concrete", 0xB8B4AC, (L, 6, 1.6), (0, DECK, s * 16.2))
        box("metal", 0x6A6E74, (L, 0.5, 0.6), (0, DECK + 6, s * 16.2))
        # 梁下緣的燈帶（退在翼板底下）
        box("glow", 0x5A90D0, (L - 0.4, 0.5, 0.5), (0, DECK - 2.6, s * 16.6))
        # 電纜槽
        box("metal", 0x4A4E54, (L, 1.4, 2.2), (0, DECK, s * 13.4))
    # 兩條線路：枕木、鋼軌、接觸軌
    for t in (-7, 7):
        box("concrete", 0x8A8680, (L, 0.8, 7.4), (0, DECK, t))
        for r in (-2.4, 2.4):
            box("metal", 0x7A7E84, (L, 1, 0.8), (0, DECK + 0.8, t + r))
        box("painted", 0x3A3C40, (L, 0.8, 0.9), (0, DECK + 1.4, t + (4.4 if t > 0 else -4.4)))
    # 伸縮縫
    box("metal", 0x50545A, (0.5, 0.3, 34), (L / 2 - 0.3, DECK, 0))


def metro_pier():
    """T 形墩柱：圓角柱身、帽梁、支承、排水管、施工縫；原點在地面，帽梁頂到 DECK - 11。"""
    top = DECK - 11
    rr = 4.8
    pts = []
    for k in range(4):
        for j in range(4):
            a = (k + j / 3) * math.pi / 2
            cx, cz = (1 if k in (0, 3) else -1) * 1.4, (1 if k in (0, 1) else -1) * 1.4
            pts.append((cx + math.cos(a) * 3.4, cz + math.sin(a) * 3.4))
    for y0, y1 in ((0, 18), (18, 36), (36, top - 9)):
        add("concrete", 0xBCB8B0, c.loft_rings("col", [[(x, y, z) for x, z in pts] for y in (y0, y1 - 0.2)], 0))
        add("concrete", 0x9A968E, c.loft_rings("joint", [[(x * 0.97, y, z * 0.97) for x, z in pts] for y in (y1 - 0.2, y1)], 0))
    # 帽梁：兩端往上收的倒梯形
    prof = [(-6, top - 9), (6, top - 9), (13, top - 3), (13, top), (-13, top), (-13, top - 3)]
    slab("concrete", 0xC0BCB4, prof, 10, (0, 0, 5), (0, math.pi / 2, 0), 0.4)
    for s in (-1, 1):
        box("metal", 0x3A3C40, (3.2, 1.2, 4), (0, top, s * 6))
        # 排水管順著柱子下來
        tube("painted", 0x6A7078, [(0, top - 1, s * 10), (0, top - 6, s * 5), (2.6, top - 10, 4.2 * s), (2.6, 1, 4.2 * s)], 0.45, 6)
    box("concrete", 0xA8A49C, (12, 2, 12), (0, -1, 0), None, 0.3)


def metro_station():
    """車站：沿 x 長 270、寬 72，架在梁上；原點在地面。弧形鋼肋屋頂與採光帶、側月台、月台門、座椅、看板、玻璃側牆、電扶梯與樓梯、站體支柱。"""
    L, Wd = 270, 72
    plat = DECK + 3
    # 站體支柱與穿堂層
    for x in range(-120, 121, 40):
        for s in (-1, 1):
            cyl("concrete", 0xC0BCB4, 2.6, 3, DECK - 18, (x, 0, s * 26), 16)
            box("concrete", 0xB8B4AC, (8, 3, 8), (x, DECK - 21, s * 26), None, 0.3)
    box("concrete", 0xD0CCC4, (L - 20, 5, Wd - 18), (0, DECK - 18, 0), None, 0.3)
    # 穿堂層的玻璃與暖光
    for s in (-1, 1):
        box("glow", WARM_DIM, (L - 30, 8, 0.4), (0, DECK - 13, s * 26.6))
        for k in range(27):
            box("metal", 0x30343A, (0.6, 8, 0.6), (-130 + k * 10, DECK - 13, s * 27))
    # 側月台
    for s in (-1, 1):
        box("concrete", 0xD8D4CC, (L, plat - (DECK - 13), 17), (0, DECK - 13, s * 23.5))
        box("painted", 0xE8C840, (L, 0.15, 1), (0, plat, s * 15.8))
        # 月台門：玻璃門片、門柱、上方的指示燈條
        for k in range(28):
            x = -132 + k * 9.8
            box("metal", 0x70767E, (0.8, 11, 0.8), (x, plat, s * 15.5))
        box("metal", 0x60666E, (L - 4, 1.6, 1.2), (0, plat + 11, s * 15.5))
        box("glow", 0x6AC0A0, (L - 8, 0.4, 0.3), (0, plat + 11.6, s * 14.85))
        # 月台門的玻璃：夜裡被月台燈照亮，從外面看是一整排淡淡的亮面（往軌道側退 0.3，不和門柱同平面）
        box("glow", 0x4A6878, (L - 6, 9, 0.2), (0, plat + 0.4, s * 15.2))
        # 座椅與時刻看板（圖形，不放字）
        for x in (-90, -45, 45, 90):
            box("metal", 0x9AA0A6, (10, 2.4, 2.6), (x, plat, s * 27))
            box("painted", 0x2A6AC8, (10, 0.6, 3), (x, plat + 2.4, s * 27))
            box("painted", 0x2A6AC8, (10, 3, 0.5), (x, plat + 3, s * 28.4))
        for x in (-60, 60):
            cyl("metal", 0x40444A, 0.3, 0.3, 6, (x, plat + 16, s * 22), 4)
            box("painted", 0x1A1C22, (14, 4, 1), (x, plat + 12, s * 22))
            for j in range(3):
                box("glow", (0xFFB040, 0x6AC0FF, 0xFFFFFF)[j], (8 - j * 2, 0.6, 0.2), (x - 2 + j, plat + 12.6 + j * 1.1, s * (22 - 0.6)))
    # 玻璃側牆（退在站名牌後面，|z| = 31），豎梃
    for s in (-1, 1):
        # 下段是玻璃欄板，上段不放不透明的玻璃，月台的光才透得出來
        box("glass", 0x3A5464, (L, 4.6, 0.3), (0, plat + 1, s * 31))
        box("metal", 0x3A4048, (L, 0.8, 1.4), (0, plat + 23.6, s * 31.6))
        for k in range(28):
            box("metal", 0x3A4048, (0.8, 24, 1.2), (-135 + k * 10, plat + 1, s * 31.6))
        box("metal", 0x3A4048, (L, 0.8, 1.4), (0, plat + 10, s * 31.6))
        # 月台上方的暖光（看得到的是裡面的天花板與燈）
        box("painted", 0x2C3038, (L - 4, 0.6, 16), (0, plat + 23.4, s * 23))
        for k in range(13):
            box("glow", 0xFFF0D0, (16, 0.3, 1.6), (-120 + k * 20, plat + 23, s * 23))
        # 月台地面上的燈光反射（比地面高一點，亮度壓低）
        box("glow", 0x5A5244, (L - 10, 0.1, 9), (0, plat + 0.15, s * 22.5))
    # 弧形鋼肋屋頂：拱從 y = plat + 25 起拱，拱頂開一條採光帶
    spring, rise = plat + 25, 18
    arc = lambda t: (math.sin(t) * 38, spring + math.cos(t) * rise)
    nrib = 19
    for k in range(nrib):
        x = -L / 2 + 5 + k * (L - 10) / (nrib - 1)
        pts = [(x, arc(t)[1], arc(t)[0]) for t in [(-1 + j / 6) * math.pi / 2 for j in range(13)]]
        tube("metal", 0xDCE0E4, pts, 0.9, 6)
        for s in (-1, 1):
            tube("metal", 0xDCE0E4, [(x, plat, s * 33.5), (x, spring, s * 36.5)], 1, 6)
    for half in (-1, 1):
        for j in range(5):
            t0, t1 = half * (0.12 + j * 0.88 / 5) * math.pi / 2, half * (0.12 + (j + 1) * 0.88 / 5) * math.pi / 2
            z0, y0 = arc(t0)
            z1, y1 = arc(t1)
            add("painted", 0xE8EAEC, c.make("panel", [(-L / 2, y0 + 1, z0), (L / 2, y0 + 1, z0), (L / 2, y1 + 1, z1), (-L / 2, y1 + 1, z1), (-L / 2, y0 + 0.4, z0), (L / 2, y0 + 0.4, z0), (L / 2, y1 + 0.4, z1), (-L / 2, y1 + 0.4, z1)], [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [3, 2, 6, 7]], 0))
            box("painted", 0xA8ACB0, (L, 0.4, 0.4), (0, y1 + 1, z1))
    # 採光帶
    z0, y0 = arc(0.12 * math.pi / 2)
    add("glass", 0x7AA0B8, c.make("sky", [(-L / 2, y0 + 0.8, -z0), (L / 2, y0 + 0.8, -z0), (L / 2, spring + rise + 0.8, 0), (-L / 2, spring + rise + 0.8, 0), (L / 2, y0 + 0.8, z0), (-L / 2, y0 + 0.8, z0)], [[0, 1, 2, 3], [3, 2, 4, 5]], 0))
    # 兩端的山牆格柵
    for e in (-1, 1):
        for j in range(9):
            z = -32 + j * 8
            y = spring + math.sqrt(max(0, 1 - (z / 38) ** 2)) * rise
            box("metal", 0x3A4048, (0.6, y - plat, 0.6), (e * (L / 2), plat, z))
    # 屋頂下的線形燈
    for z in (-22, 22):
        box("glow", 0xFFF2D8, (L - 20, 0.3, 0.8), (0, spring + 6, z))
    # 兩端的電扶梯與樓梯間：落在馬路兩側的人行道（離中心線 60～100），往站中央的方向下來，頂端用天橋接回車站
    top = DECK - 13
    for e in (-1, 1):
        for s in (-1, 1):
            z = s * 84
            x0, x1 = e * 44, e * 128  # 地面端、上端
            run = abs(x1 - x0)
            ang = math.atan2(top, run)
            length = math.hypot(run, top)
            mid = ((x0 + x1) / 2, top / 2, z)
            rot = (0, 0, e * ang)
            # 桁架本體、踏階（深色）、兩側亮的扶手帶
            add("metal", 0x9AA0A6, c.box("esc", (length, 3.4, 9), mid, rot, 0))
            add("painted", 0x2A2E34, c.box("step", (length - 1, 0.4, 6.4), (mid[0], mid[1] + 1.9, z), rot, 0))
            for w in (-1, 1):
                add("painted", 0x3A3F46, c.box("bal", (length, 3.2, 0.5), (mid[0], mid[1] + 3.2, z + w * 3.6), rot, 0))
                add("glow", 0x7AD8FF, c.box("rail", (length, 0.5, 0.7), (mid[0], mid[1] + 5, z + w * 3.6), rot, 0))
            # 玻璃頂棚：架在細柱上，順著坡度
            add("glass", 0x6A8AA0, c.box("hood", (length + 4, 0.4, 12), (mid[0], mid[1] + 12, z), rot, 0))
            add("metal", 0x70767E, c.box("hoodf", (length + 4, 0.8, 0.6), (mid[0], mid[1] + 11.6, z + 6.2), rot, 0))
            add("metal", 0x70767E, c.box("hoodf", (length + 4, 0.8, 0.6), (mid[0], mid[1] + 11.6, z - 6.2), rot, 0))
            for k in range(1, 6):
                f = k / 6
                x = x0 + (x1 - x0) * f
                y = top * f
                for w in (-1, 1):
                    cyl("metal", 0x70767E, 0.4, 0.4, 10.5, (x, y + 1.5, z + w * 6), 6)
                if k in (2, 4):
                    cyl("concrete", 0xB8B4AC, 1.4, 1.6, y - 1.5, (x, 0, z), 10)
            # 地面端的落地平台與燈、上端接到穿堂層的平台
            box("concrete", 0xC8C4BC, (14, 1.2, 14), (x0 - e * 5, 0, z))
            box("glow", 0xFFE8C0, (8, 0.3, 0.6), (x0 - e * 9, 1.2, z + s * 6))
            # 跨過車道的天橋：橋面、兩側玻璃欄板與扶手、頂棚
            box("concrete", 0xD0CCC4, (14, 3, 62), (e * 134, top - 3, s * 61))
            for w in (-1, 1):
                box("glass", 0x3A5464, (0.3, 7, 62), (e * 134 + w * 6.6, top, s * 61))
                box("glow", 0x7AD8FF, (0.5, 0.4, 62), (e * 134 + w * 6.6, top + 7, s * 61))
                for k in range(6):
                    box("metal", 0x70767E, (0.6, 14, 0.6), (e * 134 + w * 6.6, top, s * (33 + k * 11)))
            box("painted", 0xE8EAEC, (16, 1, 64), (e * 134, top + 14, s * 61))
            box("glow", 0xFFF0D0, (1.2, 0.3, 56), (e * 134, top + 13.6, s * 61))
            # 樓梯間塔（緊急逃生梯），退到電扶梯外側
            box("concrete", 0xC8C4BC, (14, DECK - 10, 14), (e * 150, 0, s * 84), None, 0.4)
            box("glow", WARM_DIM, (10, DECK - 16, 0.4), (e * 150, 4, s * 84 + s * 7.1))
            for y in range(8, DECK - 14, 9):
                box("concrete", 0xB8B4AC, (10.4, 0.8, 0.6), (e * 150, y, s * 84 + s * 7.4))
            box("painted", 0xE8EAEC, (18, 1.6, 18), (e * 150, DECK - 10, s * 84), None, 0.2)
        box("metal", 0x9AA0A6, (6, DECK - 13, 6), (e * 128, 0, 0))

CAR_SEC = [(-7, 2.6), (-7, 9), (-6.6, 13.5), (-5.2, 16), (-2.6, 17), (2.6, 17), (5.2, 16), (6.6, 13.5), (7, 9), (7, 2.6), (5.8, 1.6), (-5.8, 1.6)]


def nose_ring(x_front, t):
    """車頭第 t（0～1）道斷面：往前縮窄、上緣往下壓。"""
    k = 1 - 0.45 * t ** 1.6
    return [Vector((x_front + 9 * t, 1.6 + (y - 1.6) * (1 - 0.55 * t ** 2) if y > 2 else y, z * k)) for z, y in CAR_SEC]


def metro_car(head):
    """一節車廂（沿 x 長 60，車頭朝 +x）：圓弧車身、車窗帶（窗內有立柱與椅背的剪影）、側門、腰帶、轉向架、集電靴、風擋；
    head 時加流線車頭：整片包到側面的深色擋風玻璃、邊框、雨刷、圖形的終點顯示、細長 LED 頭燈、融進車頭的黑色保險桿。"""
    L = 60
    x_front = L / 2 - (9 if head else 0)
    add("painted", 0xEEF0F2, c.loft_rings("car", [[(x, y, z) for z, y in CAR_SEC] for x in (-L / 2, x_front)], 0))
    if head:
        ts = [0, 0.18, 0.36, 0.52, 0.66, 0.78, 0.88, 0.95, 1.0]
        rings = [nose_ring(x_front, t) for t in ts]
        m = len(CAR_SEC)
        groups = {"body": [], "glass": [], "bumper": []}
        verts = [v for r in rings for v in r]
        for i in range(len(ts) - 1):
            for j in range(m):
                q = [i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j]
                if 1 <= j <= 7 and ts[i] >= 0.18 and ts[i + 1] <= 0.88:
                    groups["glass"].append(q)  # 從兩側腰線以上包過車頂前緣
                elif j in (9, 10, 11) and ts[i] >= 0.52:
                    groups["bumper"].append(q)
                elif j in (0, 8) and ts[i] >= 0.66:
                    groups["bumper"].append(q)
                else:
                    groups["body"].append(q)
        tip = [(len(ts) - 1) * m + j for j in range(m)]
        groups["bumper"].append(tip)
        add("painted", 0xEEF0F2, c.make("nose", verts, groups["body"], 0))
        add("glass", 0x141C24, c.make("windshield", verts, groups["glass"], 0))
        add("painted", 0x1E2024, c.make("bumper", verts, groups["bumper"], 0))
        # 擋風玻璃的邊框：沿玻璃外緣一圈深灰細管
        edge = [rings[1][j] for j in range(1, 8)] + [rings[i][7] for i in range(2, 7)] + [rings[6][j] for j in range(7, 0, -1)] + [rings[i][1] for i in range(5, 0, -1)]
        out = lambda v: v + Vector((0.12, 0.08, 0.1 if v.z > 0 else -0.1))
        tube("painted", 0x30343A, [out(v) for v in edge], 0.22, 4)
        # 雨刷：兩支細桿貼在玻璃下緣
        for zz in (-2.2, 1.4):
            p0 = rings[5][2].lerp(rings[5][7], 0.5 + zz / 14)
            tube("metal", 0x202226, [p0 + Vector((0.25, 0.15, 0)), p0 + Vector((-1.6, 3.4, 1.6)) + Vector((0.25, 0, 0))], 0.12, 3)
        # 終點顯示：玻璃後上方的一條燈箱，只放圖形（一段色塊加幾個點），不放字
        p = rings[2][4].lerp(rings[2][5], 0.5)
        box("painted", 0x101216, (0.4, 1.6, 6.4), (p.x - 1.2, p.y - 2.4, 0))
        box("glow", 0xFF9A30, (0.3, 0.9, 2.4), (p.x - 0.9, p.y - 2.05, -1.6))
        for k in range(4):
            box("glow", 0x6AD0FF, (0.3, 0.6, 0.6), (p.x - 0.9, p.y - 1.9, 0.6 + k * 0.9))
        # 細長 LED 頭燈：順著車頭兩側的弧線，各一條白燈加一條短的紅色尾燈
        for zs in (-1, 1):
            pts = [rings[i][8 if zs > 0 else 0].lerp(rings[i][9 if zs > 0 else 11], 0.15) for i in (4, 5, 6, 7)]
            pts = [v + Vector((0.2, 0, 0.18 * zs)) for v in pts]
            tube("glow", 0xF4FAFF, pts, 0.35, 4)
            tail = [rings[i][8 if zs > 0 else 0].lerp(rings[i][9 if zs > 0 else 11], -0.25) + Vector((0.2, 0, 0.2 * zs)) for i in (6, 7)]
            tube("glow", 0xFF3A2A, tail, 0.3, 4)
        # 車頭的主色斜帶
        band = [rings[i][9].lerp(rings[i][8], 0.3) + Vector((0, 0, 0.12)) for i in range(0, 5)]
        tube("painted*", 0x2A6AC8, band, 0.45, 4)
        tube("painted*", 0x2A6AC8, [Vector((v.x, v.y, -v.z)) for v in band], 0.45, 4)
    straight = x_front - (-L / 2)
    for s in (-1, 1):
        box("glass", 0x1E2A34, (straight - 4, 5.4, 0.3), ((x_front - L / 2) / 2, 8.4, s * 7.05))
        # 窗內：暖光退在玻璃後面一點點；前面貼立柱、扶手橫桿、椅背的剪影，車窗就不只是一片色塊
        for k in range(4 if not head else 3):
            x = -L / 2 + 6 + k * 15 + 4
            box("glow", 0xD8C8A0, (8.4, 4.4, 0.2), (x, 8.9, s * 7.12))
            box("glow", 0xFFF6E0, (8.4, 0.5, 0.15), (x, 12.9, s * 7.2))
            for px in (-2.4, 2.4):
                box("painted", 0x4A4E56, (0.35, 4.4, 0.1), (x + px, 8.9, s * 7.24))
            box("painted", 0x4A4E56, (8.4, 0.3, 0.1), (x, 11.8, s * 7.24))
            for k2 in range(3):
                box("painted", 0x3A3E48, (2.2, 1.4, 0.1), (x - 2.8 + k2 * 2.8, 8.9, s * 7.24))
        for k in range(2):
            x = -L / 2 + 15 + k * 30 - (2 if head else 0)
            box("painted", 0xD8DCE0, (7, 12.4, 0.3), (x, 2.8, s * 7.1))
            box("glass", 0x1E2A34, (2.4, 5, 0.2), (x - 1.8, 8.2, s * 7.3))
            box("glass", 0x1E2A34, (2.4, 5, 0.2), (x + 1.8, 8.2, s * 7.3))
            box("painted", 0x50565C, (0.2, 12.4, 0.3), (x, 2.8, s * 7.32))
        # 原創塗裝：主色腰帶與下緣細線
        box("painted*", 0x2A6AC8, (straight, 1.6, 0.3), ((x_front - L / 2) / 2, 4.2, s * 7.1))
        box("painted", 0x18C0B0, (straight, 0.5, 0.3), ((x_front - L / 2) / 2, 6.1, s * 7.12))
    # 轉向架：側架、輪對、集電靴
    for bx in (-L / 2 + 10, L / 2 - 10):
        box("metal", 0x30343A, (14, 2.4, 11), (bx, -0.6, 0))
        for wx in (-4, 4):
            for s in (-1, 1):
                add("metal", 0x50565C, c.cylinder("wheel", 2, 2, 1.2, (bx + wx, 0.6, s * 5), (math.pi / 2, 0, 0), 0, 10))
        box("metal", 0x6A6E74, (4, 0.8, 1.2), (bx, 0, 5.8))
    # 風擋：車廂兩端各一半（車頭只有後端），伸縮棚一圈圈的皺褶，兩節之間剛好接起來
    for end in ((-1,) if head else (-1, 1)):
        for k in range(4):
            x = end * (L / 2 + 0.15 + k * 0.23)
            box("smooth", 0x1C1E22 if k % 2 == 0 else 0x34373C, (0.25, 12.6 - (k % 2) * 0.6, 11.4 - (k % 2) * 0.6), (x, 3 + (k % 2) * 0.3, 0))
    # 車頂設備
    box("painted", 0xC8CCD0, (16, 1.4, 8), (0, 17, 0), None, 0.3)

MODELS = {
    "wheel": wheel, "wheel-legs": wheel_legs, "gondola": gondola,
    "hall": hall, "tower": tower,
    "metro-station": metro_station, "metro-pier": metro_pier, "metro-beam": metro_beam,
    "metro-car-head": lambda: metro_car(True), "metro-car": lambda: metro_car(False),
}

sc.run(MODELS, lambda name: name in ("gondola", "metro-pier", "metro-beam", "metro-car", "metro-car-head"))
