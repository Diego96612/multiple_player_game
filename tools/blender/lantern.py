"""天燈山城的建築：老街房屋三款、寺廟、七層寶塔、六角涼亭、石燈籠、燈籠柱。

造型參考山城老街茶樓、台灣廟宇和六角亭的實景照片（只看比例與做法，沒有放進專案）。
尺寸與方位對齊 public/games/kart/buildings.js 的程式版，面朝 +z。
"""
import math
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import *  # noqa: F403
import common as c
from lettering import text

TAU = math.tau
RED, DARK_RED, GOLD = 0xB3301F, 0x7A2418, 0xD8A83C
WOOD, DARK_WOOD = 0x5A3A26, 0x3A2418
BLACK_TILE, ORANGE_TILE, GREEN_TILE = 0x34333A, 0xC4582E, 0x2F6F5C
STONE, WARM = 0xB0AA9C, 0xFFC56A


# ---------- 共用零件 ----------
def tube(key, color, pts, r, seg=6, taper=None):
    """沿折線走的圓管，一整條是一個物件；taper 是末端粗細倍率。"""
    pts = [Vector(p) for p in pts]
    rings = []
    ref = None
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if ref is None:
            ref = d.orthogonal().normalized()
        u = (ref - d * ref.dot(d)).normalized()
        ref = u
        v = d.cross(u)
        k = r * (1 if taper is None else 1 + (taper - 1) * i / (len(pts) - 1))
        rings.append([p + (u * math.cos(j / seg * TAU) + v * math.sin(j / seg * TAU)) * k for j in range(seg)])
    return add(key, color, c.loft_rings("tube", rings, 0))


def beam(key, color, a, b, h, w):
    """水平的方樑，a、b 是底面中線兩端。"""
    a, b = Vector(a), Vector(b)
    d = b - a
    mid = (a + b) / 2
    return box(key, color, (w, h, d.length), tuple(mid), (0, math.atan2(d.x, d.z), 0), 0.25)


def red_lantern(x, y, z, s=1.0, color=0xE8401F):
    """紅燈籠：鼓形燈身、上下金圈、流蘇；(x, y, z) 是燈身中心。"""
    seg = 6 if sc.LITE else 12
    line = [(1.1, -2.3), (2.3, -1.4), (2.6, 0), (2.3, 1.4), (1.1, 2.3)]
    lathe("glow", color, [(r * s, h * s) for r, h in line], (x, y, z), seg)
    for h in (2.2,) if sc.LITE else (-2.7, 2.2):
        cyl("painted", GOLD, 1.15 * s, 1.15 * s, 0.5 * s, (x, y + h * s, z), 5 if sc.LITE else 8)
    if not sc.LITE:
        cyl("painted", GOLD, 0.25 * s, 0.5 * s, 2 * s, (x, y - 4.6 * s, z), 5)
        cyl("painted", DARK_WOOD, 0.12 * s, 0.12 * s, 2 * s, (x, y + 2.6 * s, z), 4)


def curved_roof(low, top, y, rise, lift, color, skirt=DARK_RED, step=3.6, hip=None, tip=1.0, caps=True, power=1.45):
    """翹角瓦頂：low、top 是屋簷與屋頂的角（x, z），中間凹、四角往上翹，鋪筒瓦，垂脊尾端上揚。"""
    n = len(low)
    nu, nv = (6, 4) if sc.LITE else (10, 6)
    low = [Vector((x, 0, z)) for x, z in low]
    top = [Vector((x, 0, z)) for x, z in top]

    def at(i, u, v, off=0.0):
        a, b = low[i], low[(i + 1) % n]
        ta, tb = top[i], top[(i + 1) % n]
        e = abs(2 * u - 1) ** 3.2
        p = a.lerp(b, u).lerp(ta.lerp(tb, u), v)
        p = p * (1 + 0.05 * e * (1 - v) ** 2)
        p.y = y + rise * v ** power + lift * e * (1 - v) ** 2 + off
        return p

    ring = lambda v, off, k=1.0: [Vector((p.x * k, p.y, p.z * k)) for i in range(n) for p in (at(i, j / nu, v, off) for j in range(nu))]
    # 屋簷底板（木色）和瓦面
    add("wood", skirt, c.loft_rings("eave", [ring(0.3, -2.6), ring(0, -2.4, 0.985), ring(0, -0.6, 0.995)], 0))
    add("tile", color, c.loft_rings("roof", [ring(0, -0.7)] + [ring(j / nv, 0) for j in range(nv + 1)], 0))
    # 筒瓦：垂直屋簷往上鋪，碰到垂脊就停
    for i in range(n):
        a, b = low[i], low[(i + 1) % n]
        ta, tb = top[i], top[(i + 1) % n]
        axis = (b - a).normalized()
        half, thalf = (b - a).length / 2, (tb - ta).length / 2
        mid = (a + b) / 2
        m = max(3, int(half * 2 / (step * (1.45 if sc.LITE else 1))))
        for j in range(m + 1):
            x = (j / m * 2 - 1) * (half - 0.8)
            end = 1.0 if abs(x) <= thalf else (half - abs(x)) / max(half - thalf, 0.01)
            if end < 0.12:
                continue
            k = 3 if sc.LITE else max(3, round(5 * end) + 1)
            pts = []
            for q in range(k):
                v = end * q / (k - 1) * 0.985
                wide = half + (thalf - half) * v
                pts.append(at(i, 0.5 + x / (2 * wide) if wide > 0.01 else 0.5, v, 0.35))
            tube("tile", shade(color, 0.92 + (j % 3) * 0.08), pts, 0.95 if sc.LITE else 0.8, 3 if sc.LITE else 5)
            if caps and not sc.LITE:
                out = Vector((mid.x, 0, mid.z)).normalized()
                add("painted", GOLD, c.capsule("cap", pts[0] - out * 0.3, pts[0] + out * 0.5, 0.95, 0, 6))
    # 垂脊：順著角往下，尾端翹起
    hip = shade(color, 0.75) if hip is None else hip
    for i in range(n):
        pts = [at(i, 0, 1 - q / 5, 1.0) for q in range(6)]
        out = Vector((pts[-1].x - pts[-2].x, 0, pts[-1].z - pts[-2].z)).normalized()
        pts += [pts[-1] + out * 2.2 * tip + Vector((0, 1.6 * tip, 0)), pts[-1] + out * 3.4 * tip + Vector((0, 4.4 * tip, 0))]
        tube("tile", hip, pts, 1.25, 4 if sc.LITE else 7, 0.55)


def rect(w, d):
    return [(-w / 2, d / 2), (w / 2, d / 2), (w / 2, -d / 2), (-w / 2, -d / 2)]


def poly(n, r, turn=0.0):
    return [(math.sin(-(i / n) * TAU + turn) * r, math.cos(-(i / n) * TAU + turn) * r) for i in range(n)][::-1]


def swallow_ridge(length, y, color=GOLD, band=0x2F7A68, dragons=True, pos=(0, 0), along_x=True, size=1.0):
    """燕尾脊：中間低、兩端翹起又分岔的屋脊，脊上有寶珠和兩條龍。"""
    turn = (lambda x, h, z=0: (pos[0] + x, y + h, pos[1] + z)) if along_x else (lambda x, h, z=0: (pos[0] + z, y + h, pos[1] + x))
    half = length / 2
    curve = lambda t: 11 * size * abs(t) ** 3.4
    loops = []
    n = 8 if sc.LITE else 16
    for i in range(n + 1):
        t = i / n * 2 - 1
        x, h = t * half, curve(t)
        w = 1.5 * size * (1 - 0.45 * abs(t) ** 4)
        loops.append([turn(x, h - 1.2, -w), turn(x, h - 1.2, w), turn(x, h + 3.2 * size, w), turn(x, h + 3.2 * size, -w)])
    add("painted", band, c.loft_rings("ridge", loops, 0))
    tube("tile", color, [turn((i / n * 2 - 1) * half, curve(i / n * 2 - 1) + 3.6 * size) for i in range(n + 1)], 1.1 * size, 4 if sc.LITE else 6)
    for s in (-1, 1):  # 分岔的燕尾
        for dz in (-1, 1):
            a = curve(1) + 2.4 * size
            tube("tile", color, [turn(s * (half - 1), a, 0), turn(s * (half + 3.5 * size), a + 4 * size, dz * 0.8 * size), turn(s * (half + 5.5 * size), a + 9.5 * size, dz * 1.8 * size)], 0.9 * size, 4 if sc.LITE else 6, 0.25)
    if not dragons:
        return
    # 脊上的花飾
    rnd = random.Random(int(length))
    for i in range(int(length / 3.2)):
        x = -half * 0.86 + i * 3.2 * 0.9
        h = curve(x / half)
        add("painted", rnd.choice((0xD9486A, 0xF2B632, 0x3F9A86, 0x3566B8)), c.capsule("f", turn(x, h + 1.4 * size, -1.9 * size), turn(x, h + 1.4 * size, 1.9 * size), 0.95 * size, 0, 6))
    lathe("glow", 0xFFB040, [(0.3, 0), (2.4, 1.4), (2.8, 3), (1.8, 5), (0.2, 6.4)], turn(0, 4.4 * size), 12)
    for s in (-1, 1):
        body = [turn(s * (6 + k * 2.1) * size, 4.6 * size + curve((6 + k * 2.1) * size / half) + 2.4 * size * (1 + math.sin(k * 1.25)), math.sin(k * 0.9) * 0.9) for k in range(10)]
        tube("tile", 0x2F8A6A, body, 1.35 * size, 7, 0.35)
        head = Vector(body[0])
        toward = Vector(turn(-s, 0)) - Vector(turn(0, 0))
        add("tile", 0x3AA07C, c.capsule("head", head, head + toward * 2.6 * size + Vector((0, 0.8, 0)), 1.7 * size, 0, 8))
        for dz in (-1, 1):  # 角與鬚
            side = Vector(turn(0, 0, dz)) - Vector(turn(0, 0))
            tube("painted", GOLD, [head + side * 0.8, head + side * 1.6 + Vector((0, 2.6, 0)) - toward * 1.6], 0.35, 4, 0.4)
            tube("painted", GOLD, [head + toward * 3 + side * 0.6, head + toward * 5 + side * 1.4 + Vector((0, 1.8, 0))], 0.22, 4, 0.4)
        for k in (3, 6):  # 腳
            p = Vector(body[k])
            tube("tile", 0x2F8A6A, [p, p + Vector((0, -2.4, 0)) + toward * 1.2], 0.55, 5, 0.6)
        for k in range(1, 9):  # 背鰭
            p = Vector(body[k])
            add("painted", 0xE86A3A, c.capsule("fin", p + Vector((0, 1, 0)), p + Vector((0, 2.1, 0)) - toward * 0.8, 0.4, 0, 4))


def dougong(x, y, z, turn, s=1.0, color=RED):
    """斗拱：三層往外挑的小木塊，青綠與金色相間。"""
    for step, (w, d, key) in enumerate(((5, 5, 0x2A5F9A), (11, 3, 0x2F7A68), (3.4, 9, color), (14, 3, 0x2A5F9A))):
        box("painted", key, (w * s, 1.7 * s, d * s), (x, y + step * 1.75 * s, z), (0, turn, 0), 0.3 if s > 0.65 else 0)
    for k in (-1, 1):
        box("painted", GOLD, (2.2 * s, 1.1 * s, 3.4 * s), (x + math.cos(turn) * 6 * s * k, y + 5.6 * s, z - math.sin(turn) * 6 * s * k), (0, turn, 0))


def lattice(face, x, y, w, h, cols, rows, wood=DARK_WOOD, depth=0.0, warm=WARM):
    """一扇亮著燈的格子窗：外框、直橫木條，後面是暖光。"""
    box("glow", warm, (w, h, 0.4), face.at(x, y, depth - 0.5), face.rot)
    for k in (-1, 1):
        box("wood", wood, (0.9, h, 1.3), face.at(x + k * (w / 2 - 0.3), y, depth), face.rot)
    for yy in (0, h - 0.9):
        box("wood", wood, (w, 0.9, 1.3), face.at(x, y + yy, depth), face.rot)
    for i in range(1, cols):
        box("wood", wood, (0.42, h, 0.6), face.at(x - w / 2 + i * w / cols, y, depth - 0.2), face.rot)
    for j in range(1, rows):
        box("wood", wood, (w, 0.42, 0.6), face.at(x, y + j * h / rows - 0.2, depth - 0.2), face.rot)


def disc(key, color, face, x, y, r, depth, thick, seg=20):
    """貼在牆面上的平圓片。"""
    seg = 10 if sc.LITE else seg
    return slab(key, color, [(math.cos(i / seg * TAU) * r, math.sin(i / seg * TAU) * r) for i in range(seg)], thick, face.at(x, y, depth), face.rot)


def double_door(face, x, y, w, h, color=0xA02A1C, studs=True):
    """對開的紅木門：門板、金色門釘與門環。"""
    box("wood", DARK_WOOD, (w + 2.4, h + 1.4, 1.2), face.at(x, y, 0), face.rot, 0.2)
    for s in (-1, 1):
        box("painted", color, (w / 2 - 0.4, h - 0.4, 0.9), face.at(x + s * w / 4, y + 0.2, 0.7), face.rot, 0.2)
        if studs:
            for i in range(2 if sc.LITE else 3):
                for j in range(3 if sc.LITE else 5):
                    px, py = x + s * (w / 4 + (i - (0.5 if sc.LITE else 1)) * w * 0.13), y + h * (0.2 + j * (0.3 if sc.LITE else 0.16))
                    add("painted", GOLD, c.capsule("stud", face.at(px, py, 1.0), face.at(px, py, 1.5), w * 0.022 + 0.1, 0, 4 if sc.LITE else 6))


def greenery(face, x, y, w, seed, depth=2.4):
    """窗台外的花槽，垂下來的綠葉夾幾朵花。"""
    rnd = random.Random(seed)
    box("wood", WOOD, (w, 1.6, 2.6), face.at(x, y, depth - 0.6), face.rot)
    n = int(w / (3.4 if sc.LITE else 1.5))
    for i in range(n):
        px = x - w / 2 + (i + rnd.uniform(0.2, 0.8)) * w / n
        flower = rnd.random() < 0.18
        color = rnd.choice((0xD9486A, 0xE86A8A, 0xF2B632)) if flower else rnd.choice((0x4F7A36, 0x5C8A3C, 0x3F6A30, 0x6C9444, 0x456F32))
        r = rnd.uniform(0.7, 1.0) if flower else rnd.uniform(1.2, 2.1)
        at = Vector(face.at(px, y + rnd.uniform(0.2, 2.2), depth + rnd.uniform(-0.4, 0.9) + (0.7 if flower else 0)))
        add("smooth", color, c.capsule("leaf", at, at + Vector((rnd.uniform(-1, 1), rnd.uniform(-0.9, 0.3), rnd.uniform(-0.3, 0.3))) * r, r, 0, 5 if sc.LITE else 7))


def hanging_sign(words, x, y, z, w, back=0x9A241A, front=0xFFE2A0):
    """直掛在牆邊的木招牌，一個字一格，正面朝 +z。"""
    h = w * len(words) * 1.02 + 1.4
    box("wood", DARK_WOOD, (w + 1.6, h + 1.4, 1.4), (x, y - 0.7, z), None, 0.2)
    box("painted", back, (w + 0.5, h, 1.8), (x, y, z), None, 0.2)
    for i, ch in enumerate(words):
        text(ch, "kai", w, w * 0.92, (x, y + h - 0.7 - (i + 0.5) * w * 1.02, z + 1.1), 0, front, depth=0.4)


# ---------- 老街房屋 ----------
def oldhouse0():
    """磚造兩層：山牆朝街、黑瓦、木陽台、門口小披簷與招牌。"""
    w, d, fh = 46, 40, 29
    base_course(w, d)
    for f in range(2):
        wall = block("brick*", 0xFFFFFF, w, fh, d, (0, f * fh, 0))
        for side in range(4):
            face = Face(side, (w if side % 2 else d) / 2, (0, f * fh, 0))
            for x in ((-14, 14) if side == 0 and f == 0 else (-12, 12)):
                window(wall, face, x, 9, 9, 13, f == 0 and side == 0, None, side != 2, 0x5A3A26)
        box("stone", 0x9A9082, (w + 1.6, 1.8, d + 1.6), (0, (f + 1) * fh - 1.4, 0), None, 0.3)
    front = Face(0, d / 2)
    double_door(front, 0, 0, 12, 21)
    for i in range(2):
        box("stone", 0x9A9488, (18 - i * 3, 1.6, 6 - i * 2), front.at(0, i * 1.6 - 1.6, 3 - i), front.rot, 0.2)
    # 門上的披簷和橫匾
    for k in range(9):
        x = -11 + k * 2.75
        add("tile", shade(BLACK_TILE, 0.9 + k % 3 * 0.12), c.capsule("t", front.at(x, 27.4, 0.2), front.at(x, 23.6, 7.4), 1.5, 0, 4))
    beam("wood", WOOD, front.at(-12, 22.4, 6.4), front.at(12, 22.4, 6.4), 1.2, 1.2)
    for s in (-1, 1):
        tube("wood", WOOD, [front.at(s * 11, 16, 0.4), front.at(s * 11, 22.4, 6.2)], 0.7, 4)
        red_lantern(*front.at(s * 9.4, 19, 6.8), 0.85)
    # 二樓木陽台
    up = Face(0, d / 2, (0, fh, 0))
    box("wood", WOOD, (34, 1.4, 7), up.at(0, 5.4, 3.5), up.rot, 0.2)
    for y in (8.4, 12.6):
        box("wood", DARK_WOOD, (34, 0.8, 0.8), up.at(0, y, 6.6), up.rot)
    for i in range(12):
        box("wood", DARK_WOOD, (0.6, 7, 0.6), up.at(-16.6 + i * 33.2 / 11, 6.4, 6.6), up.rot)
    greenery(up, 0, 6.6, 26, 3, 8.6)
    hanging_sign("小吃", 19.4, 31, d / 2 + 4.6, 6.4)
    beam("wood", DARK_WOOD, (19.4, 46.2, d / 2), (19.4, 46.2, d / 2 + 5), 0.8, 0.8)
    gable_roof(w, d, 2 * fh, 18, 5, BLACK_TILE, along_x=False)
    for i in range(len(parts)):  # 山牆也用磚
        if parts[i][0] == "plaster*":
            parts[i] = ("brick*", 0xFFFFFF, parts[i][2])
    # 山牆上的圓窗
    disc("stone", 0xD8CDB4, front, 0, 2 * fh + 7, 4, 0.5, 1)
    disc("glow", WARM, front, 0, 2 * fh + 7, 3.1, 0.7, 0.4)
    box("wood", DARK_WOOD, (6, 0.5, 0.5), front.at(0, 2 * fh + 6.75, 0.9))
    box("wood", DARK_WOOD, (0.5, 6, 0.5), front.at(0, 2 * fh + 4, 0.9))
    chimney(-13, -9, 2 * fh, 20)
    pipe(-w / 2 - 0.6, 12, 2 * fh)


def oldhouse1():
    """三層木造茶樓：每層整排格子窗，樓層之間一圈小瓦簷，簷下掛滿紅燈籠。"""
    w, d, fh = 46, 36, 27
    base_course(w, d)
    for f in range(3):
        y = f * fh
        if f == 0:
            block("stone", 0x9A8A74, w - 2, fh, d - 2, (0, y, 0))
        else:
            block("wood*", 0xFFFFFF, w - 2, fh, d - 2, (0, y, 0))
        for sx in (-1, 1):  # 四角的柱
            for sz in (-1, 1):
                box("wood", DARK_WOOD, (2.6, fh, 2.6), (sx * (w / 2 - 1), y, sz * (d / 2 - 1)))
        for side in range(4):
            length = d if side % 2 else w
            face = Face(side, (w if side % 2 else d) / 2 - 1, (0, y, 0))
            if side == 2:
                for x in (-11, 11):
                    lattice(face, x, 8, 10, 12, 3, 3, depth=0.7)
                continue
            if f == 0 and side == 0:
                double_door(face, 0, 0, 13, 19)
                for x in (-15, 15):
                    lattice(face, x, 6, 12, 13, 4, 3, depth=0.8)
                continue
            n = 3 if side % 2 else 4
            step = (length - 5) / n
            for i in range(n):
                lattice(face, -(length - 5) / 2 + (i + 0.5) * step, 8, step - 0.6, 13, 3, 3, depth=0.8)
            if side == 0 or f == 1:
                greenery(face, 0, 5, length - 8, f * 4 + side, 2.6)
        # 樓層間的瓦簷與燈籠
        if f < 2:
            curved_roof(rect(w + 15, d + 15), rect(w - 2, d - 2), y + fh - 5, 5.4, 1.8, BLACK_TILE, DARK_WOOD, 4.4, tip=0.35, power=1.1)
            for i in range(6 if f == 0 else 5):  # 右邊留給直招牌
                red_lantern(-24 + i * 9.6, y + fh - 10.6, d / 2 + 5.4, 0.85)
            for s in (-1, 1):
                for i in range(3):
                    red_lantern(s * (w / 2 + 5.4), y + fh - 10.6, -10 + i * 10, 0.85)
    curved_roof(rect(w + 19, d + 19), rect(20, 2), 3 * fh - 2, 18, 5, BLACK_TILE, DARK_RED, 4.2, tip=0.5)
    swallow_ridge(23, 3 * fh + 16.6, GOLD, 0x7A2418, False, size=0.42)
    for i in range(5):
        red_lantern(-20 + i * 10, 3 * fh - 8.6, d / 2 + 6.4, 0.95)
    hanging_sign("茶樓", w / 2 + 0.5, 30, d / 2 + 5, 7.4)
    for i in range(2):
        box("stone", 0x9A9488, (20 - i * 3, 1.6, 6 - i * 2), (0, i * 1.6 - 1.6, d / 2 + 2 - i), None, 0.2)


def oldhouse2():
    """紅磚騎樓街屋：樓下三個拱廊，樓上三扇窗，頂上是弧形山牆和花瓶欄杆。"""
    w, d, fh = 46, 38, 28
    cream = 0xE2D6BC
    base_course(w, d)
    block("brick*", 0xFFFFFF, w, fh, d - 10, (0, 0, -5))
    arcade = block("brick*", 0xFFFFFF, w, fh, 5, (0, 0, d / 2 - 2.5))
    front = Face(0, d / 2)
    for x in (-14.4, 0, 14.4):
        c.apply_boolean(arcade, c.prism("h", arch_pts(10.6, 21, True), -8, 3, front.at(x, -0.2), front.rot, 0), "DIFFERENCE")
        for i in range(7):  # 拱石
            a = (i + 0.5) / 7 * math.pi
            add("stone", cream, c.box("v", (2.7, 1.5, 0.9), front.at(x + math.cos(a) * 6, 15.6 + math.sin(a) * 6, 0.3), euler(0, a - math.pi / 2), 0))
        box("stone", cream, (2.2, 2.6, 1.6), front.at(x, 21.2, 0.5), None, 0.3)
    for x in (-21.4, -7.2, 7.2, 21.4):
        box("stone", cream, (4.4, 3, 6), front.at(x, 0, -2.4), None, 0.3)
        box("stone", cream, (4.2, 1.2, 5.8), front.at(x, 14.4, -2.4), None, 0.2)
    shop = Face(0, d / 2 - 10)
    double_door(shop, 0, 0, 10, 18, 0x6A3A22, False)
    for x in (-14.4, 14.4):
        lattice(shop, x, 4, 12, 14, 4, 3, depth=0.6)
    for x in (-14.4, 0, 14.4):
        red_lantern(x, 17, d / 2 - 2.6, 0.9)
    # 二樓
    wall = block("brick*", 0xFFFFFF, w, fh, d, (0, fh, 0))
    box("stone", cream, (w + 2.4, 2, d + 2.4), (0, fh - 1.4, 0), None, 0.4)
    for side in range(4):
        face = Face(side, (w if side % 2 else d) / 2, (0, fh, 0))
        for x in (-14, 0, 14) if side == 0 else (-10, 10):
            window(wall, face, x, 7, 8.6, 15, side == 0, None, side != 2, cream)
    for x in (-21, -7, 7, 21):
        box("stone", cream, (2.4, fh - 2, 1.4), (x, fh + 0.4, d / 2 + 0.4), None, 0.3)
    # 女兒牆：花瓶欄杆與弧形山牆
    top = 2 * fh
    box("stone", cream, (w + 3, 2, d + 3), (0, top - 1.2, 0), None, 0.4)
    for s in (-1, 1):
        for i in range(4):
            lathe("stone", cream, [(0.9, 0), (0.5, 1), (1.2, 2.8), (0.5, 4.6), (0.9, 5.6)], (s * (12 + i * 3), top + 0.8, d / 2 - 0.8), 6)
        box("stone", cream, (13, 1.2, 2.4), (s * 16.6, top + 6.2, d / 2 - 0.8), None, 0.2)
        box("stone", cream, (3, 10, 3), (s * (w / 2 - 0.6), top + 0.6, d / 2 - 0.8), None, 0.3)
        lathe("stone", cream, [(1.7, 0), (0.7, 0.8), (1.6, 2.4), (0.1, 4)], (s * (w / 2 - 0.6), top + 10.6, d / 2 - 0.8), 8)
        box("brick*", 0xFFFFFF, (2, 5, d - 2), (s * (w / 2 - 1), top + 0.6, -1))
    box("brick*", 0xFFFFFF, (w, 5, 2), (0, top + 0.6, -d / 2 + 1))
    crest = [(-10, 0), (10, 0), (10, 6), (7.6, 7.4), (6.4, 11)] + [(math.cos(a) * 5.4, 11 + math.sin(a) * 4.6) for a in (0.5, 1.05, math.pi / 2, 2.1, 2.64)] + [(-6.4, 11), (-7.6, 7.4), (-10, 6)]
    slab("brick*", 0xFFFFFF, crest, 2.4, (0, top + 0.8, d / 2))
    tube("stone", cream, [(x, top + 0.8 + y, d / 2 - 0.8) for x, y in crest[2:]], 1.0, 5)
    disc("stone", cream, front, 0, top + 8.6, 4.4, 0.7, 1)
    text("月", "kai", 5.6, 5.6, (0, top + 8.6, d / 2 + 0.95), 0, 0x8A2A1C, depth=0.5)
    # 屋頂上的水塔與遮棚
    cyl("metal", 0xC9CED2, 4.6, 4.6, 10, (12, top + 5, -8), 10)
    for x, z in ((8.8, -11), (15.2, -11), (8.8, -5), (15.2, -5)):
        box("painted", 0x6A6A6A, (0.7, 5, 0.7), (x, top, z))
    box("metal", 0x8A6A52, (20, 0.8, 16), (-10, top + 11, -8), (0.16, 0, 0))
    for x in (-18, -2):
        for z in (-14, -2):
            box("wood", WOOD, (1, 11 + z * 0.1, 1), (x, top, z))
    hanging_sign("芋圓", -w / 2 + 0.6, 27, d / 2 + 3.6, 6.6, 0x8A2A1C)
    pipe(w / 2 + 0.6, -10, top)


# ---------- 寺廟 ----------
def dragon_column(x, y, z, h, s):
    """龍柱：青石柱身，一條龍盤旋而上。"""
    lathe("stone", 0x8D948E, [(4.4, 0), (4.8, 1.6), (3.6, 3.2), (2.7, 4), (2.6, h - 2), (3.4, h - 0.6), (3.4, h)], (x, y, z), 14)
    pts = []
    for k in range(34):
        a = k / 33 * TAU * 2.6 * s + 0.6
        r = 3.1 + 0.4 * math.sin(k * 1.7)
        pts.append((x + math.sin(a) * r, y + 5 + k / 33 * (h - 12), z + math.cos(a) * r))
    tube("stone", 0xB9C0B4, pts, 0.95, 6, 1.25)
    head = Vector(pts[-1])
    add("stone", 0xC8CEC0, c.capsule("head", head, head + Vector((0, 1.6, 2.4)), 1.7, 0, 8))
    for dz in (-1, 1):
        tube("painted", GOLD, [head + Vector((dz * 0.8, 1, 0)), head + Vector((dz * 1.8, 3.6, -1.4))], 0.35, 4, 0.4)
    rnd = random.Random(int(x) + 90)
    for _ in range(12):  # 雲紋
        a, yy = rnd.uniform(0, TAU), rnd.uniform(6, h - 6)
        add("stone", 0xA6ADA2, c.capsule("cloud", (x + math.sin(a) * 2.6, y + yy, z + math.cos(a) * 2.6), (x + math.sin(a + 0.5) * 2.9, y + yy + 0.6, z + math.cos(a + 0.5) * 2.9), 0.75, 0, 6))


def lion(x, z, s):
    """石獅：基座、蹲坐的身體、捲毛的頭。"""
    box("stone", 0x9A958A, (8, 4, 9), (x, 0, z), None, 0.5)
    lathe("stone", 0xB4AEA0, [(2.8, 0), (3.2, 2), (2.6, 5), (1.8, 7.4)], (x, 4, z - 0.6), 12)
    for k in (-1, 1):
        tube("stone", 0xB4AEA0, [(x + k * 1.6, 9, z + 1), (x + k * 1.9, 4.4, z + 3)], 0.95, 7)
    add("stone", 0xBAB4A6, c.capsule("head", (x + s * 0.4, 12.4, z), (x + s * 0.6, 12.6, z + 2), 2.6, 0, 12))
    add("stone", 0xBAB4A6, c.capsule("jaw", (x + s * 0.6, 11.6, z + 2), (x + s * 0.7, 11.6, z + 3.6), 1.3, 0, 8))
    for k in range(14):
        a = k / 14 * TAU
        add("stone", 0xA39D90, c.capsule("curl", (x + math.cos(a) * 2.6, 12.6 + math.sin(a) * 2.6, z - 0.4), (x + math.cos(a) * 2.9, 12.6 + math.sin(a) * 2.9, z + 0.4), 0.8, 0, 6))


def temple():
    for i, (w, d) in enumerate(((190, 150), (172, 132), (154, 114))):
        box("stone", shade(STONE, 0.94 + i * 0.05), (w, 24 if i == 0 else 4, d), (0, -20 if i == 0 else i * 4, 0), None, 0.7)
    for i in range(6):
        box("stone", 0xAAA498, (44, 2, 7), (0, 2 * i, 78 - i * 3), None, 0.3)
    # 石欄杆
    for s in (-1, 1):
        n = 9
        for i in range(n + 1):
            x = s * (27 + i * 66 / n)
            box("stone", 0xBDB7A8, (2.4, 8.4, 2.4), (x, 4, 73), None, 0.4)
            lathe("stone", 0xC6C0B2, [(1.2, 0), (0.7, 0.6), (1.3, 1.8), (0.1, 3)], (x, 12.4, 73), 8)
            if i < n:
                box("stone", 0xB4AEA0, (66 / n - 2, 1.2, 1.4), (x + s * 33 / n, 10, 73), None, 0.2)
                box("stone", 0xA8A294, (66 / n - 2, 3.6, 1), (x + s * 33 / n, 5, 73), None, 0.2)
        lion(s * 34, 92, -s)
    # 香爐
    lathe("metal", 0x9A7A3A, [(3.4, 0), (5.2, 2), (6.4, 6), (5.4, 9), (6.6, 10.4), (5.6, 10.6), (5, 9.6)], (0, 5, 100), 18, 0.2)
    for k in range(3):
        a = k / 3 * TAU + 0.5
        tube("metal", 0x8A6A30, [(math.sin(a) * 4, 7, 100 + math.cos(a) * 4), (math.sin(a) * 5.6, 0, 100 + math.cos(a) * 5.6)], 1.1, 7, 0.7)
    for k in (-1, 1):
        tube("metal", 0x9A7A3A, [(k * 6, 12, 100), (k * 9, 14, 100), (k * 9, 18, 100), (k * 6.4, 17, 100)], 0.7, 7)
    for k in range(5):
        cyl("painted", 0xB3301F, 0.18, 0.18, 7, (-2 + k, 13, 100 + (k % 2)), 5)
        cyl("glow", 0xFF7A30, 0.24, 0.24, 0.5, (-2 + k, 20, 100 + (k % 2)), 5)

    # 大殿
    y0, front = 12, 43
    wall = block("plaster", 0xA8321F, 112, 40, 66, (0, y0, 0))
    face = Face(0, 33, (0, y0, 0))
    box("stone", STONE, (114, 6, 68), (0, y0, 0), None, 0.5)
    double_door(face, 0, 0, 24, 29)
    for s in (-1, 1):
        double_door(face, s * 26, 0, 15, 26)
        # 圓形石雕窗
        x = s * 46
        disc("stone", 0xC4BEB0, face, x, 20, 8, 1, 2, 28)
        disc("glow", WARM, face, x, 20, 6.2, 1.2, 0.6, 28)
        for k in range(6):
            a = k / 6 * math.pi
            tube("stone", 0xB4AEA0, [face.at(x - math.cos(a) * 6.4, 20 - math.sin(a) * 6.4, 1.5), face.at(x + math.cos(a) * 6.4, 20 + math.sin(a) * 6.4, 1.5)], 0.5, 5)
    for side in (1, 2, 3):
        f = Face(side, 56 if side % 2 else 33, (0, y0, 0))
        for x in (-20, 0, 20) if side % 2 else (-40, -20, 0, 20, 40):
            window(wall, f, x, 13, 11, 16, False, None, True, 0x5A3A26)
    # 前廊：中間兩根龍柱，兩側朱柱
    for i in range(6):
        x = -50 + i * 20
        if i in (1, 2, 3, 4):
            dragon_column(x, y0, front, 34, 1 if x > 0 else -1)
        else:
            lathe("wood", RED, [(3, 0), (2.8, 34)], (x, y0, front), 14)
            lathe("stone", 0x9A958A, [(4.2, 0), (4.4, 1.6), (3.2, 3)], (x, y0, front), 14)
        dougong(x, 51, front, 0, 0.9)
        dougong(x, 51, -33 - 4, 0, 0.9)
        if i < 5:
            dougong(x + 10, 51, front, 0, 0.7)
    for s in (-1, 1):
        for k in range(1, 4):
            z = front - k * 19
            lathe("wood", RED, [(3, 0), (2.8, 34)], (s * 60, y0, z), 12)
            dougong(s * 60, 51, z, math.pi / 2, 0.9)
    # 彩繪額枋
    box("painted", RED, (124, 5.4, 4), (0, 45.6, front), None, 0.5)
    for i in range(5):
        x = -40 + i * 20
        box("painted", 0x23584C if i % 2 else 0x234A7A, (15, 3.6, 4.6), (x, 46.5, front), None, 0.4)
        for k in range(5):
            add("painted", GOLD, c.capsule("dot", (x - 5 + k * 2.5, 48.3, front + 2.2), (x - 5 + k * 2.5, 48.3, front + 2.7), 0.8 if k % 2 else 1.2, 0, 8))
    for y in (45, 50.6):
        box("painted", GOLD, (124.6, 0.9, 4.6), (0, y, front), None, 0.2)
    for i in range(5):  # 雀替：柱間的鏤空花板
        for k in (-1, 1):
            x = -40 + i * 20 + k * 6.2
            slab("painted", 0x2F7A68, [(0, 0), (k * 2.6, 0), (k * 2.6, -7), (k * 1, -4.4), (-k * 2, -2.4), (-k * 3.4, 0)][::k], 1.2, (x, 45.4, front + 0.6))
    # 門楣大匾
    box("painted", GOLD, (30, 12.6, 1.6), (0, 43.4, 46.4), None, 0.5)
    box("painted", 0x1C2030, (27.6, 10.2, 2), (0, 44.6, 46.5), None, 0.3)
    text("天燈", "kai", 24, 8.6, (0, 49.7, 47.8), 0, 0xFFD46A, depth=0.6)

    # 下簷、上層、上簷
    curved_roof(rect(150, 108), rect(80, 44), 57, 17, 10, ORANGE_TILE, DARK_RED, 3.8, 0x2F7A68, 1.0)
    box("plaster", 0xA8321F, (78, 22, 42), (0, 66, 0), None, 0.4)
    for side in (0, 2):
        f = Face(side, 21, (0, 66, 0))
        for x in (-27, -9, 9, 27):
            lattice(f, x, 8.6, 14, 9, 6, 3, 0x6A2A1C, 0.7)
    for i in range(5):
        for z in (21.6, -21.6):
            dougong(-34 + i * 17, 85.2, z, 0, 0.75)
    curved_roof(rect(108, 72), rect(54, 4), 92, 20, 10, ORANGE_TILE, DARK_RED, 3.8, 0x2F7A68, 1.0)
    swallow_ridge(66, 112, 0xE0B048)
    for s in (-1, 1):
        swallow_ridge(30, 74.6, 0xE0B048, dragons=False, pos=(s * 41, 0), along_x=False, size=0.7)

    # 兩側護龍
    for s in (-1, 1):
        x = s * 112
        box("stone", STONE, (32, 34, 106), (x, -22, 4), None, 0.6)
        wing = block("plaster", 0xA8321F, 26, 30, 100, (x, 12, 4))
        for side, out in ((1, 13), (3, 13)):
            f = Face(side, out, (x, 12, 4))
            for k in (-36, -12, 12, 36):
                window(wing, f, k, 9, 9, 13, False, None, True, 0x5A3A26)
        f = Face(0, 50, (x, 12, 4))
        double_door(f, 0, 0, 11, 21)
        gable_roof(26, 100, 42, 13, 6, ORANGE_TILE, (x, 0, 4), along_x=False)
        for k in range(len(parts)):
            if parts[k][0] == "plaster*":
                parts[k] = ("plaster", 0xA8321F, parts[k][2])
        swallow_ridge(100, 56.6, 0xE0B048, dragons=False, pos=(x, 4), along_x=False, size=0.8)
        for k in (-1, 1):
            red_lantern(x + k * 8, 34, 58, 1.2)


# ---------- 寶塔 ----------
def octagon(key, color, r0, r1, y, h, bevel=0.3):
    lines = lambda r, yy: [(math.sin((i + 0.5) / 8 * TAU) * r, yy, math.cos((i + 0.5) / 8 * TAU) * r) for i in range(8)][::-1]
    return add(key, color, c.loft_rings("o", [lines(r0, y), lines(r1, y + h)], 0), bevel)


def pagoda():
    octagon("stone", 0xA8A294, 58, 53, -24, 28, 0.6)
    octagon("stone", 0xB4AEA0, 50, 49, 4, 4, 0.5)
    octagon("stone", 0xBDB7A8, 46, 45, 8, 3, 0.5)
    for i in range(4):
        box("stone", 0xAAA498, (18, 2.8, 4), (0, i * 2.8 - 0.2, 55.5 - i * 3.2), None, 0.3)
    y = 11
    for i in range(7):
        r = 28 - 15 * i / 6
        ap = r * math.cos(math.pi / 8)
        side = 2 * r * math.sin(math.pi / 8)
        octagon("plaster", 0xA83A2A, r, r * 0.985, y, 24)
        octagon("stone", 0xB4AEA0, r + 5.4, r + 5.4, y - 1, 2, 0.3)
        for k in range(8):
            a = k / 8 * TAU
            f = Face(0, ap, (0, y, 0))
            f.cos, f.sin, f.rot = math.cos(a), math.sin(a), (0, a, 0)
            w = side * 0.5
            if i == 0 and k == 0:
                double_door(f, 0, 1, w * 1.1, 16)
            else:
                # 拱窗：石框、暖光、窗格
                slab("stone", 0xD8CDB4, arch_pts(w + 2, 15.4), 1, f.at(0, 4.2, 0.8), f.rot, 0.2)
                slab("glow" if k % 2 == 0 else "wood", WARM if k % 2 == 0 else 0x4A2C1C, arch_pts(w, 13.8), 0.6, f.at(0, 5, 1.2), f.rot)
                box("wood", DARK_WOOD, (0.5, 13.4, 0.5), f.at(0, 5, 1.4), f.rot)
                for yy in (9, 13):
                    box("wood", DARK_WOOD, (w, 0.5, 0.5), f.at(0, yy, 1.4), f.rot)
            # 角柱、額枋、斗拱、欄杆
            b = a + math.pi / 8
            cyl("wood", RED, 1.3, 1.4, 24, (math.sin(b) * r, y, math.cos(b) * r), 8)
            box("painted", 0x23584C, (side, 2.4, 1.2), f.at(0, 20.4, 0.5), f.rot, 0.2)
            box("painted", GOLD, (side, 0.6, 1.5), f.at(0, 22.8, 0.5), f.rot)
            dougong(math.sin(b) * (r + 1), y + 21, math.cos(b) * (r + 1), b, 0.5)
            dougong(*f.at(0, 21.6, 1), a, 0.45)
            rail = Face(0, ap + 4.4, (0, y, 0))
            rail.cos, rail.sin, rail.rot = f.cos, f.sin, f.rot
            rl = 2 * (ap + 4.4) * math.tan(math.pi / 8)
            if not (i == 0 and k == 0):
                for yy in (2.4, 5):
                    box("wood", RED, (rl, 0.7, 0.7), rail.at(0, yy), rail.rot)
                for q in range(5):
                    box("wood", RED, (0.6, 5.4, 0.6), rail.at(-rl / 2 + q * rl / 4, 0.8), rail.rot)
        color = GREEN_TILE if i % 2 else 0x357A68
        # 外圈多邊形的角對齊牆角
        low = [(math.sin((q + 0.5) / 8 * TAU) * (r + 14), math.cos((q + 0.5) / 8 * TAU) * (r + 14)) for q in range(8)]
        last = i == 6
        tr = 3 if last else r - 2.6
        top = [(math.sin((q + 0.5) / 8 * TAU) * tr, math.cos((q + 0.5) / 8 * TAU) * tr) for q in range(8)]
        curved_roof(low, top, y + 25, 13 if last else 6.4, 4.2, color, DARK_RED, 4.2, 0xC79A3A, 0.6, power=1.3)
        for q in range(8):
            red_lantern(low[q][0] * 1.0, y + 23.4, low[q][1] * 1.0, 0.7)
        y += 29
    # 塔剎：覆缽、相輪、寶珠
    top = y + 8
    lathe("tile", GOLD, [(4.6, 0), (5.4, 2), (3.4, 5), (1.4, 6)], (0, top, 0), 16)
    for i in range(6):
        k = 4.6 - i * 0.55
        lathe("tile", GOLD, [(k - 1, 0), (k, 0.6), (k, 1.4), (k - 1, 2)], (0, top + 6.6 + i * 3, 0), 16)
    cyl("tile", 0xC79A3A, 0.9, 1.2, 24, (0, top + 4, 0), 8)
    lathe("glow", 0xFFC860, [(0.4, 0), (2.4, 1.6), (2.8, 3.2), (1.4, 5.6), (0.1, 9)], (0, top + 26, 0), 14)


# ---------- 六角涼亭 ----------
def pavilion():
    n = 6
    corner = lambda r, i: (math.cos((i + 0.5) / n * TAU) * r, math.sin((i + 0.5) / n * TAU) * r)
    for key, r0, r1, y, h in ((0xA39D90, 32, 30, -8, 9), (0xB0AA9C, 28.5, 28, 1, 3), (0xBDB7A8, 26.4, 26, 4, 3)):
        lines = lambda r, yy: [(corner(r, i)[0], yy, corner(r, i)[1]) for i in range(n)]
        add("stone", key, c.loft_rings("base", [lines(r0, y), lines(r1, y + h)], 0), 0.5)
    for i in range(n):
        (x, z), (x2, z2) = corner(21, i), corner(21, i + 1)
        lathe("wood", RED, [(1.9, 0), (1.75, 29)], (x, 7, z), 14)
        lathe("stone", 0x9A958A, [(3, 0), (3.2, 1), (2.2, 2.2)], (x, 7, z), 14)
        a, b = Vector((x, 0, z)), Vector((x2, 0, z2))
        d = (b - a).normalized()
        out = Vector(((x + x2) / 2, 0, (z + z2) / 2)).normalized()
        turn = math.atan2(out.x, out.z)
        up = lambda p, h: (p.x, h, p.z)
        beam("painted", RED, up(a, 33), up(b, 33), 3, 2.4)
        beam("painted", GOLD, up(a, 36), up(b, 36), 0.7, 2.8)
        mid = (a + b) / 2
        box("painted", 0x23584C, (11, 2, 2.9), up(mid, 33.5), (0, turn, 0), 0.2)
        add("painted", GOLD, c.capsule("flower", mid + out * 1.4 + Vector((0, 34.5, 0)), mid + out * 1.8 + Vector((0, 34.5, 0)), 1.0, 0, 8))
        # 掛落：額枋下的回紋花格
        length = (b - a).length
        for h in (31.6, 28.6):
            beam("wood", RED, up(a + d * 1.8, h), up(b - d * 1.8, h), 0.55, 0.55)
        for k in range(9):
            p = a + d * (1.9 + k * (length - 3.8) / 8)
            box("wood", RED, (0.5, 3.4 if k not in (0, 8) else 6, 0.5), up(p, 28.6 if k not in (0, 8) else 26), (0, turn, 0))
        for k in range(0, 8, 2):
            p, q = a + d * (1.9 + k * (length - 3.8) / 8), a + d * (1.9 + (k + 1) * (length - 3.8) / 8)
            beam("wood", RED, up(p, 30.1), up(q, 30.1), 0.45, 0.45)
        # 美人靠，正面留入口
        if i != 1:
            beam("wood", 0x8A2A1C, up(a + d * 2 - out * 1, 11.6), up(b - d * 2 - out * 1, 11.6), 1, 4)
            beam("wood", 0x8A2A1C, up(a + d * 2 + out * 2.4, 17.4), up(b - d * 2 + out * 2.4, 17.4), 0.9, 0.9)
            for k in range(10):
                p = a + d * (2.4 + k * (length - 4.8) / 9)
                tube("wood", 0x8A2A1C, [up(p + out * 0.6, 12), up(p + out * 2.2, 14.6), up(p + out * 2.4, 17.6)], 0.32, 5)
            for k in (0.2, 0.8):
                box("wood", 0x6A2216, (1, 4.8, 3), up(a.lerp(b, k) - out, 7), (0, turn, 0))
        ca = math.atan2(x, z)
        dougong(x, 36.6, z, ca, 0.6)
        dougong(*up(mid, 36.8), turn, 0.5)
    low = [corner(37, i) for i in range(n)][::-1]
    top = [corner(2.2, i) for i in range(n)][::-1]
    curved_roof(low, top, 42, 17, 7.5, GREEN_TILE, DARK_RED, 3.2, 0xC79A3A, 0.75, power=1.6)
    lathe("tile", GOLD, [(3.4, 0), (3.8, 1.4), (1.6, 3), (3, 5.6), (2.8, 7.4), (1, 9.6), (1.4, 10.6), (0.1, 14)], (0, 58.4, 0), 16)
    for i in range(n):
        x, z = corner(35, i)
        red_lantern(x, 40.6, z, 0.75)
    red_lantern(0, 30, 0, 1.5)
    # 石桌與石鼓凳
    lathe("stone", 0xBDB7A8, [(2.4, 0), (1.6, 1.4), (1.6, 4.4), (4.6, 5.2), (4.6, 6.2), (0.2, 6.2)], (0, 7, 0), 16, 0.1)
    for k in range(4):
        a = k / 4 * TAU + 0.4
        lathe("stone", 0xA8A294, [(1.4, 0), (2, 1.8), (1.4, 3.6), (0.1, 3.6)], (math.sin(a) * 8, 7, math.cos(a) * 8), 10)


# ---------- 路邊的小東西 ----------
def stone_lantern():
    lathe("stone", 0x9A958A, [(4.4, 0), (4.2, 1.2), (3, 2.2), (1.7, 3.2), (1.5, 8.4), (2.2, 9), (3.7, 9.8), (3.7, 10.8), (0.1, 10.8)], (0, 0, 0), 8)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("stone", 0xA8A398, (1.2, 5.2, 1.2), (sx * 2, 10.8, sz * 2))
    box("glow", 0xFFC56A, (3.6, 4.8, 3.6), (0, 11, 0))
    ring = lambda r, y, up=0: [(math.sin((i + 0.5) / 12 * TAU) * r, y + (up if i % 2 == 0 else 0), math.cos((i + 0.5) / 12 * TAU) * r) for i in range(12)][::-1]
    add("stone", 0x8D877C, c.loft_rings("cap", [ring(4.4, 16), ring(6.4, 16.2, 1.2), ring(6.4, 17, 1.2), ring(3, 18.6), ring(1, 20)], 0))
    lathe("stone", 0xA8A398, [(0.7, 0), (1.4, 1), (1, 2.2), (0.05, 3.4)], (0, 19.6, 0), 8)


def lantern_pole():
    lathe("wood", 0x6A4A30, [(2.3, 0), (2.1, 40), (1.8, 90), (1.5, 140), (0.1, 140.4)], (0, 0, 0), 8)
    lathe("stone", 0x8F8A80, [(4, -2), (3.8, 2), (2.6, 3.4)], (0, 0, 0), 8)
    for y in (34, 86, 122):
        lathe("metal", 0x35302C, [(2.3, 0), (2.4, 0.5), (2.3, 1.4)], (0, y, 0), 8)
    for y, half in ((128, 6.4), (120, 4.4)):
        box("wood", 0x4A3220, (1.5, 1.6, half * 2), (0, y, 0))
        for s in (-1, 1):
            tube("wood", 0x4A3220, [(0, y - 6, s * 0.8), (0, y, s * (half - 1.4))], 0.5, 4)
            cyl("stone", 0xE4DED0, 0.5, 0.8, 1.6, (0, y + 1.6, s * (half - 0.8)), 6)


MODELS = {
    "oldhouse0": oldhouse0, "oldhouse1": oldhouse1, "oldhouse2": oldhouse2, "temple": temple,
    "pagoda": pagoda, "pavilion": pavilion, "stone-lantern": stone_lantern, "lantern-pole": lantern_pole,
}

sc.run(MODELS, lambda name: name.startswith("oldhouse"))
