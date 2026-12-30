"""有文字的地方的立體造型：跨路大門、起終點龍門架、路邊看板架，字也是一筆一筆做出來的。

造型參考實景照片：海灘漂流木拱門、森林園區的圓木入口、老街牌樓、礦坑木架入口、夜市霓虹拱門、鋁合金桁架。
用法：blender -b --python signs.py -- 輸出.json 尺寸.json
尺寸.json：{主題: {foot, span, board: [寬, 高, 離地], banner, gates, ads}}，由 forge.js 依賽道和 sign-text.js 算出。
座標：賽道沿 x，大門橫跨 z；文字板貼在 x=±5.4（大門）、±4.3（龍門架）、看板 z=±1.5。
"""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene_common import *  # noqa: E402,F401,F403
from lettering import text  # noqa: E402

with open(sys.argv[sys.argv.index("--") + 2], encoding="utf-8") as f:
    SIZES = json.load(f)


def rod(key, color, a, b, r, seg=8, bevel=0.0):
    """兩點之間的圓桿。"""
    return add(key, color, c.capsule("r", a, b, r, 0, seg), bevel)


def log(a, b, r, color=0x8a6440, seg=11, seed=0, rings=True):
    """一根有樹皮起伏的原木，兩端露出淺色年輪。"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    n = max(3, int((b - a).length / 14))
    wob = [0.92 + rnd.random() * 0.16 for _ in range(seg)]
    loops = []
    for i in range(n + 1):
        p = a.lerp(b, i / n)
        k = r * (0.95 + rnd.random() * 0.1)
        loops.append([p + (u * math.cos(j / seg * TAU) + v * math.sin(j / seg * TAU)) * k * wob[j] for j in range(seg)])
    add("bark", color, c.loft_rings("log", loops, 0))
    if rings:
        for end, out in ((a, -d), (b, d)):
            add("wood", 0xd9b887, c.capsule("end", end, end + out * 0.5, r * 0.8, 0, seg))


def stones(center, w, h, d, colors, seed=0):
    """一堆大小不一的石塊砌成的基座。"""
    rnd = random.Random(seed)
    x, y, z = center
    rows = max(2, int(h / 5))
    for row in range(rows):
        k = 1 - row / rows * 0.35
        n = 3 if row % 2 else 2
        for i in range(n):
            size = (w * k * (0.8 + rnd.random() * 0.25), h / rows * 1.15, d * k / n * 1.15)
            add("stone", colors[rnd.randrange(len(colors))], c.box("s", size, (x + rnd.uniform(-1, 1), y + (row + 0.5) * h / rows, z + (i - (n - 1) / 2) * d * k / n), (0, rnd.uniform(-0.15, 0.15), 0), 0), 1.1)


def rope(x, y, z, r, turns=4, color=0xcbb184):
    """柱子上纏的麻繩。"""
    for t in range(turns):
        for i in range(10):
            a, b = i / 10 * TAU, (i + 1) / 10 * TAU
            rod("smooth", color, (x + math.cos(a) * r, y + t * 1.3, z + math.sin(a) * r), (x + math.cos(b) * r, y + t * 1.3 + 0.1, z + math.sin(b) * r), 0.6, 4)


def surfboard(x, y, z, color, lean):
    line = [(0.3, -17), (2.4, -13), (3.8, -4), (3.7, 5), (2.3, 13), (0.3, 17)]
    loops = [[(x + math.cos(k / 10 * TAU) * w * 0.22, y + h, z + math.sin(k / 10 * TAU) * w * 1.25 + h * lean) for k in range(10)] for w, h in line]
    add("painted", color, c.loft_rings("surf", loops, 0))
    rod("painted", 0xf4f1e8, (x + 1, y - 13, z - 13 * lean), (x + 1, y + 13, z + 13 * lean), 0.45, 5)


def lifebuoy(x, y, z):
    for i in range(16):
        a, b = i / 16 * TAU, (i + 1) / 16 * TAU
        rod("painted", 0xe8503a if (i // 2) % 2 else 0xf6f2e8, (x, y + math.sin(a) * 6, z + math.cos(a) * 6), (x, y + math.sin(b) * 6, z + math.cos(b) * 6), 1.7, 7)


def lantern(x, y, z, s=1.0):
    lathe("glow", 0xff5a32, [(1.4 * s, -5 * s), (4.6 * s, -3.4 * s), (5.6 * s, 0), (4.6 * s, 3.4 * s), (1.4 * s, 5 * s)], (x, y, z), 12)
    for dy in (-5.6, 4.6):
        lathe("painted", 0xd8a83c, [(2.6 * s, 0), (2.6 * s, 1.2 * s), (0.2, 1.3 * s)], (x, y + dy * s, z), 10)
    rod("painted", 0xd8a83c, (x, y - 6 * s, z), (x, y - 10 * s, z), 0.5 * s, 5)
    rod("painted", 0x2a1a12, (x, y + 6 * s, z), (x, y + 9 * s, z), 0.3, 4)


def plank_board(width, frame_color, plank_color, y0=100.0, h=24.0):
    """大門中央的招牌底板：一片片木板加外框，文字板會貼在兩面。"""
    n = 6
    for i in range(n):
        box("wood", shade(plank_color, 0.9 + (i % 3) * 0.08), (10, h / n - 0.3, width), (0, y0 + i * h / n, 0), None, 0.5)
    for y in (y0 - 0.8, y0 + h - 0.8):
        box("wood", frame_color, (11.6, 2.2, width + 4), (0, y, 0), None, 0.6)
    for z in (-width / 2 - 1, width / 2 + 1):
        box("wood", frame_color, (11.6, h + 2, 2.6), (0, y0 - 0.8, z), None, 0.6)
        for y in (y0 + 0.6, y0 + h - 1):
            for x in (-6, 6):
                add("metal", 0x3a3d42, c.capsule("bolt", (x * 0.9, y, z), (x, y, z), 1.0, 0, 7))


# ---------- 海灣：漂流木拱門 ----------
def gate_water(foot):
    wood = 0xa88a64
    for s in (-1, 1):
        z = s * foot
        stones((0, -2, z), 22, 14, 22, [0xd8cdb4, 0xc4b89c, 0xe6dcc4], 3 + s)
        for k, dx in enumerate((-3.6, 3.6)):
            log((dx, 8, z + k * 2 * s), (dx * 0.6, 134 - k * 6, z - s * k * 2), 4.2, wood, 10, 10 + k + s)
        for y in (34, 92, 118):
            rope(0, y, z, 8.4)
        log((0, 70, z), (0, 118, z - s * 34), 2.4, 0x96785a, 8, 20 + s)
        lifebuoy(8.6, 52, z)
        surfboard(7, 27, z - s * 14, 0x2d8fc4 if s < 0 else 0xf2b632, 0.16 * s)
        surfboard(8, 24, z + s * 11, 0xe8604a if s < 0 else 0x3fa39a, -0.12 * s)
    log((0, 128, -foot - 14), (0, 128, foot + 14), 4.6, wood, 11, 31)
    log((-1, 138, -foot - 8), (1, 138, foot + 8), 2.8, 0x96785a, 9, 32)
    # 棕櫚葉屋簷
    rnd = random.Random(8)
    for i in range(int(foot * 2 / 5)):
        z = -foot + i * 5 + 2
        for x in (-1, 1):
            rod("smooth", shade(0xc9a95c, 0.8 + rnd.random() * 0.35), (0, 142, z), (x * (10 + rnd.random() * 4), 134 + rnd.random() * 2, z + rnd.uniform(-3, 3)), 1.1, 4)
    rod("wood", 0x6e5238, (0, 142, -foot), (0, 142, foot), 1.6, 8)


# ---------- 森林：圓木入口 ----------
def gate_trees(foot):
    for s in (-1, 1):
        z = s * foot
        stones((0, -2, z), 26, 22, 26, [0x8d8a7e, 0xa39f92, 0x767468], 13 + s)
        log((0, 16, z), (0, 148, z), 8.4, 0x7a5434, 13, 40 + s)
        log((0, 30, z + s * 22), (0, 92, z), 3.8, 0x6a472c, 9, 42 + s)
        log((0, 78, z), (0, 118, z - s * 40), 3.6, 0x6a472c, 9, 44 + s)
        for y in (104, 134):
            box("metal", 0x3f4246, (18, 3, 18), (0, y, z), None, 0.8)
    log((0, 134, -foot - 20), (0, 134, foot + 20), 5.6, 0x805a38, 12, 50)
    log((0, 98, -foot - 4), (0, 98, -66), 3.4, 0x805a38, 10, 51)
    log((0, 98, 66), (0, 98, foot + 4), 3.4, 0x805a38, 10, 52)
    # 木瓦小屋頂
    for k in (-1, 1):
        for row in range(3):
            x0, y0 = k * (13 - row * 4.2), 141 + row * 3.2
            for i in range(26):
                z = -68 + i * 5.2 + (row % 2) * 2.6
                add("wood", shade(0x6b4a30, 0.85 + ((i + row) % 3) * 0.12), c.box("sh", (6.4, 1.2, 4.9), (x0, y0, z), (0, 0, -k * 0.62), 0), 0.3)
    log((0, 152, -72), (0, 152, 72), 2.2, 0x5a3c26, 8, 70)


# ---------- 天燈山城：牌樓 ----------
def roof_tier(z, y, half, depth, rise, color=0x3c6b4e):
    """翹角瓦頂：中間平、兩端往上翹，一條條筒瓦。"""
    lift = lambda t: max(0.0, abs(t) - 0.55) ** 2 * 34
    n = 14
    for k in (-1, 1):
        loops = []
        for i in range(n + 1):
            t = i / n * 2 - 1
            zz, up = z + t * half, lift(t)
            loops.append([(k * depth, y + up, zz), (0, y + rise + up * 0.6, zz), (0, y + rise + 1.6 + up * 0.6, zz), (k * depth, y + 1.6 + up, zz)])
        add("tile", color, c.loft_rings("roof", loops, 0))
        m = int(half * 2 / 4.6)
        for i in range(m + 1):
            t = i / m * 1.96 - 0.98
            up = lift(t)
            rod("tile", shade(color, 1.15), (k * (depth + 0.6), y + 2 + up, z + t * half), (k * 1.2, y + rise + 2 + up * 0.6, z + t * half), 1.0, 5)
            add("painted", 0xd8a83c, c.capsule("cap", (k * (depth + 0.4), y + 1.8 + up, z + t * half), (k * (depth + 1.4), y + 1.7 + up, z + t * half), 1.15, 0, 7))
    pts = [(0, y + rise + 3 + lift(i / 10 * 2 - 1) * 0.65, z + (i / 10 * 2 - 1) * half) for i in range(11)]
    for a, b in zip(pts, pts[1:]):
        rod("tile", shade(color, 0.75), a, b, 2.0, 8)
    for s in (-1, 1):
        end = Vector(pts[0 if s < 0 else -1])
        rod("painted", 0xd8a83c, end, end + Vector((0, 6, s * 3.5)), 1.3, 7)
        rod("painted", 0xd8a83c, end + Vector((0, 6, s * 3.5)), end + Vector((0, 8.5, s * 0.5)), 0.8, 6)


def brackets(z0, z1, y):
    """斗拱：一朵朵往外挑的小木塊。"""
    n = max(2, int(abs(z1 - z0) / 11))
    for i in range(n + 1):
        z = z0 + (z1 - z0) * i / n
        for step, (w, yy) in enumerate(((10, 0), (13, 2.6), (16, 5.2))):
            box("painted", 0x2f7a68 if step % 2 == 0 else 0x2a5f9a, (w, 2, 3.2 + step), (0, y + yy, z), None, 0.45)
        box("painted", 0xd8a83c, (17, 0.8, 2.4), (0, y + 7.2, z))


def gate_lantern(foot):
    red = 0xb3261c
    for s in (-1, 1):
        z = s * foot
        box("stone", 0xa8a296, (22, 8, 22), (0, -2, z), None, 1.2)
        for x in (-10, 10):
            lathe("stone", 0xc4beb0, [(3, 0), (6.4, 3), (6.6, 9), (3.4, 12), (0.2, 12.4)], (x * 0.8, 6, z), 14, 0.4)
        lathe("painted", red, [(7.4, 6), (6.6, 12), (6.2, 130), (0.2, 130.4)], (0, 0, z), 18, 0.3)
        for y in (14, 96, 126):
            lathe("painted", 0xd8a83c, [(7, 0), (7.4, 1), (7, 2.4)], (0, y, z), 18)
        for y in (60, 48, 36):
            lantern(10.5, y, z, 0.7)
    for y, h in ((95, 4), (125, 5)):
        box("painted", red, (10.8, h, foot * 2 + 14), (0, y, 0), None, 0.8)
        box("painted", 0xd8a83c, (11.6, 0.9, foot * 2 + 14.6), (0, y + h - 0.5, 0), None, 0.2)
    # 匾額兩側的彩繪枋：青綠底、金框、中間一個金色花心
    for s in (-1, 1):
        n = 3
        span = (foot - 72) / n
        for i in range(n):
            z = s * (68 + span * (i + 0.5))
            box("painted", 0x23584c, (7, 19, span - 2), (0, 101.5, z), None, 0.8)
            for y in (101, 119.6):
                box("painted", 0xd8a83c, (8, 1.4, span - 2), (0, y, z), None, 0.3)
            for x in (-3.8, 3.8):
                for k in range(8):
                    a = k / 8 * TAU
                    rod("painted", 0xd8a83c, (x, 111, z), (x, 111 + math.sin(a) * 6, z + math.cos(a) * 6), 0.7, 5)
                add("painted", 0xb3261c, c.capsule("heart", (x * 0.95, 111, z), (x * 1.25, 111, z), 2.2, 0, 10))
            box("painted", 0xb3261c, (9, 21, 2.2), (0, 100.5, s * (68 + span * i)), None, 0.5)

    brackets(-66, 66, 130)
    brackets(-foot, -74, 130)
    brackets(74, foot, 130)
    roof_tier(0, 141, 78, 22, 14)
    # 側簷：內緣塞在中央主簷底下（離中心 71）、外緣蓋過柱子（foot + 22），路加寬時是簷拉長，不會和主簷分開
    for s in (-1, 1):
        roof_tier(s * (foot + 93) / 2, 137, (foot - 49) / 2, 18, 10)
    lathe("painted", 0xd8a83c, [(0.3, 0), (4.6, 4), (2.2, 7), (3, 10), (0.2, 14)], (0, 157, 0), 12)
    for z in (-52, -30, 30, 52):
        lantern(0, 87, z, 0.55)


# ---------- 峽谷：礦坑木架 ----------
def timber(a, b, w, color, seed):
    """削得不太平整的方木，加幾道裂紋。"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    n = max(2, int((b - a).length / 22))
    loops = []
    for i in range(n + 1):
        p = a.lerp(b, i / n)
        k = w / 2 * (0.95 + rnd.random() * 0.1)
        loops.append([p + u * sx * k + v * sy * k for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    add("wood", color, c.loft_rings("t", loops, 0), 1.0)


def strap(x, y, z, size):
    box("metal", 0x35302c, size, (x, y, z), None, 0.4)
    for dz in (-size[2] / 2 + 1.6, size[2] / 2 - 1.6):
        for s in (-1, 1):
            add("metal", 0x8a7a68, c.capsule("bolt", (x + s * size[0] / 2, y + size[1] / 2, z + dz), (x + s * (size[0] / 2 + 0.8), y + size[1] / 2, z + dz), 0.9, 0, 6))


def gate_valley(foot):
    wood = 0x7a5032
    for s in (-1, 1):
        z = s * foot
        stones((0, -4, z), 30, 34, 30, [0xb4543a, 0xa04a32, 0xc4684a, 0x8e4030], 23 + s)
        for k, x in enumerate((-5.4, 5.4)):
            timber((x, 24, z + (s * 7 if x < 0 else 0)), (x, 132, z - (s * 3 if x < 0 else 0)), 9, shade(wood, 0.9 + k * 0.18), 80 + k + s)
        timber((0, 66, z), (0, 126, z - s * 42), 6.4, 0x6a442a, 90 + s)
        timber((0, 34, z + s * 30), (0, 96, z + s * 2), 6, 0x6a442a, 92 + s)
        for y in (44, 108):
            strap(0, y, z, (22, 3.4, 13))
        rod("metal", 0x4a4d52, (0, 132, z), (0, 0, s * (foot + 72)), 0.7, 5)
        # 油燈
        rod("metal", 0x35302c, (6, 82, z), (13, 82, z), 0.6, 5)
        lathe("glow", 0xffc060, [(1, 0), (2.6, 2), (2.2, 5.4), (0.8, 6.4)], (13, 72, z), 9)
        lathe("metal", 0x35302c, [(3.4, 0), (1, 2.6), (0.2, 3.2)], (13, 78.6, z), 9)
        lathe("metal", 0x35302c, [(3, 0), (3, 1.2), (0.2, 1.3)], (13, 70.8, z), 9)
    timber((0, 136, -foot - 18), (0, 136, foot + 18), 12, wood, 95)
    timber((0, 148, -foot + 8), (0, 148, foot - 8), 7, 0x6a442a, 96)
    for i in range(9):
        z = -foot + 14 + i * (foot * 2 - 28) / 8
        timber((-9, 143, z), (9, 143, z), 4.6, 0x8a5e3a, 100 + i)
    for z in (-foot, -62, 62, foot):
        strap(0, 130, z, (14, 14, 6))


# ---------- 霓虹高架：夜市拱門 ----------
def gate_neon(foot):
    dark = 0x232638
    for s in (-1, 1):
        z = s * foot
        box("concrete", 0x55585f, (20, 6, 20), (0, -2, z), None, 1)
        box("painted", dark, (10, 132, 12), (0, 4, z), None, 1.4)
        # 直式燈箱
        for x in (-6.2, 6.2):
            box("painted", 0x11121c, (2.4, 70, 17), (x, 30, z), None, 0.8)
            colors = [0xff3df5, 0x30f2ff, 0xffd23d, 0x6dff8a]
            for i in range(4):
                box("glow", shade(colors[(i + (s > 0)) % 4], 0.85), (0.5, 14, 12.6), (x * 1.21, 33 + i * 17, z))
        for y0 in (30, 100):
            for dz in (-9.4, 9.4):
                rod("glow", 0x30f2ff, (6.8, y0, z + dz), (6.8, y0 + 70 if y0 == 30 else y0 + 30, z + dz), 0.7, 5)
        for i in range(3):
            lantern(0, 92 - i * 0.1, z - s * (14 + i * 14), 0.75)
    # 橫跨整條路的桁架梁，圓形燈牌（gatetext）掛在正面
    for x in (-3, 3):
        for y in (101, 121):
            box("painted", dark, (3.4, 4.4, foot * 2 - 8), (x, y, 0), None, 0.6)
    n = round((foot * 2 - 8) / 20)
    step = (foot * 2 - 8) / n
    for i in range(n):
        z0, z1 = -foot + 4 + i * step, -foot + 4 + (i + 1) * step
        for x in (-3, 3):
            rod("metal", 0x6a6f98, (x, 104, z0), (x, 122, z1), 0.9, 6)
            rod("metal", 0x6a6f98, (x, 122, z0), (x, 104, z1), 0.9, 6)
    # 上下梁的跑馬燈泡
    for x in (-5, 5):
        for i in range(round((foot * 2 - 24) / 5) + 1):
            z = -foot + 12 + i * 5
            for y in (103.2, 123.2):
                add("glow", 0xfff2b0 if i % 2 else 0xff8a3d, c.capsule("b", (x, y, z), (x + 0.2, y, z), 0.95, 0, 6))
    # 上方拱形霓虹
    arc = [(0, 128 + 30 * math.sin(i / 24 * math.pi), -foot + i / 24 * foot * 2) for i in range(25)]
    for a, b in zip(arc, arc[1:]):
        rod("painted", dark, a, b, 3, 8)
        for x, color in ((-3.4, 0xff3df5), (3.4, 0x30f2ff)):
            rod("glow", color, (x, a[1] + 1.4, a[2]), (x, b[1] + 1.4, b[2]), 0.8, 5)


# ---------- 起終點龍門架：鋁合金桁架 ----------
def truss(a, b, w, seg, color):
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0))
    v = d.cross(u).normalized()
    u = v.cross(d)
    corners = [u * sx * w / 2 + v * sy * w / 2 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    n = max(1, round((b - a).length / seg))
    for o in corners:
        rod("metal", color, a + o, b + o, 1.15, 7)
    for i in range(n + 1):
        p = a.lerp(b, i / n)
        for k in range(4):
            rod("metal", color, p + corners[k], p + corners[(k + 1) % 4], 0.6, 5)
            if i < n:
                q = a.lerp(b, (i + 1) / n)
                rod("metal", color, p + corners[k if i % 2 else (k + 1) % 4], q + corners[(k + 1) % 4 if i % 2 else k], 0.55, 5)
    for p in (a, b):
        for o in corners:
            add("metal", 0x55585f, c.capsule("joint", p + o - d * 0.6, p + o + d * 0.6, 1.8, 0, 7))


def gantry(theme, span):
    half = span / 2
    color = {"water": 0xd8dee4, "trees": 0xc9cfd4, "neon": 0x8a90b8, "lantern": 0xc8403a, "valley": 0xb0a090}[theme]
    for s in (-1, 1):
        z = s * half
        box("metal", 0x4a4d52, (26, 3, 22), (0, -1, z), None, 0.8)
        for x in (-9, 9):
            for i in range(3):
                box("concrete", shade(0x8a8d92, 0.9 + i * 0.08), (7, 4.4, 16), (x * 1.15, 2 + i * 4.6, z), None, 0.9)
        truss((0, 2, z), (0, 126, z), 9, 12, color)
        for x in (-5, 5):
            rod("metal", color, (x * 2.6, 3, z), (x, 40, z), 1.0, 6)
    truss((0, 122, -half - 8), (0, 122, half + 8), 9, 12, color)
    # 橫幅底板與上下桿
    box("painted", 0x1a1c24, (8.2, 13, span - 10), (0, 103.5, 0), None, 0.4)
    for y in (102.6, 116.4):
        rod("metal", color, (0, y, -half), (0, y, half), 0.9, 7)
    for i in range(int(span / 30) + 1):
        z = -half + 8 + i * (span - 16) / int(span / 30)
        rod("metal", color, (0, 116, z), (0, 118, z), 0.6, 5)
    # 投射燈
    for i in range(6):
        z = -half + (i + 0.5) * span / 6
        for x in (-1, 1):
            rod("metal", 0x35383f, (x * 4, 127, z), (x * 10, 130, z), 0.7, 5)
            add("painted", 0x1c1e24, c.cylinder("lamp", 2, 3.2, 5.4, (x * 11.5, 129, z), (0, 0, x * 1.1), 0, 10), 0.4)
            add("glow", 0x8affff if theme == "neon" else 0xfff4cc, c.cylinder("lens", 2.6, 2.6, 0.5, (x * 13.8, 127.9, z), (0, 0, x * 1.1), 0, 10))
    if theme == "neon":
        for x in (-4.8, 4.8):
            rod("glow", 0xff3df5, (x, 100.6, -half), (x, 100.6, half), 0.7, 5)


# ---------- 路邊看板架 ----------
def board(theme, w, h, mid):
    y0, y1 = mid - h / 2, mid + h / 2
    color = {"water": 0xf1f4f6, "trees": 0x7a5434, "neon": 0x2a2e48, "lantern": 0x9a2c22, "valley": 0x6e4a30}[theme]
    wooden = theme in ("trees", "valley", "lantern")
    key = "wood" if wooden else "painted"
    box("painted", 0x2a2d31, (w + 0.6, h + 0.6, 2.4), (0, y0 - 0.3, 0), None, 0.3)
    for y in (y0 - 2.4, y1):
        box(key, color, (w + 5.6, 2.6, 4.4), (0, y, 0), None, 0.6)
    for s in (-1, 1):
        box(key, color, (2.8, h + 0.4, 4.4), (s * (w / 2 + 1.4), y0, 0), None, 0.6)
        x = s * (w / 2 - 9)
        if theme == "trees":
            log((x, -2, 0), (x, y0 - 1, 0), 2.6, 0x7a5434, 9, int(x))
        else:
            lathe(key, color, [(2.2, -2), (1.7, 2), (1.5, y0 - 1.6)], (x, 0, 0), 10)
        box("stone", 0x9a968a, (8, 3.4, 8), (x, -1.4, 0), None, 1)
        rod(key, color, (x, 3, -2), (s * (w / 2 - 22), y0 - 2, 0), 0.9, 6)
    if theme == "lantern":
        # 牌樓的瓦簷原本沿 z，看板沿 x，做好後轉 90 度
        first = len(parts)
        roof_tier(0, y1 + 3, w / 2 + 6, 6, 4)
        for _, _, ob in parts[first:]:
            for v in ob.data.vertices:
                v.co = (v.co.z, v.co.y, -v.co.x)
        return
    if theme == "valley" or theme == "trees":
        for k in (-1, 1):
            add("wood", shade(color, 0.8), c.box("roof", (w + 10, 1.4, 6), (0, y1 + 5.4, k * 2.7), (k * 0.5, 0, 0), 0), 0.4)
        for s in (-1, 1):
            box("wood", color, (1.6, 3.4, 1.6), (s * (w / 2), y1 + 2, 0))
        return
    # 投射燈（海灣、霓虹）
    for x in (-w * 0.3, 0, w * 0.3):
        rod("metal", 0x3a3d42, (x, y1 + 2, 0), (x, y1 + 6, 6), 0.6, 5)
        rod("metal", 0x3a3d42, (x, y1 + 2, 0), (x, y1 + 6, -6), 0.6, 5)
        for z in (-7, 7):
            add("painted", 0x22252c, c.cylinder("lamp", 1.4, 2.4, 3.6, (x, y1 + 5.6, z), (-z / abs(z) * 2.3, 0, 0), 0, 9), 0.3)
    if theme == "neon":
        for y in (y0 - 1.2, y1 + 1.2):
            for z in (-2.4, 2.4):
                rod("glow", 0x30f2ff, (-w / 2 - 2, y, z), (w / 2 + 2, y, z), 0.5, 5)


# ---------- 有字的牌子：照參考照片的做法 ----------
NEON = (0xff3df5, 0x30f2ff, 0xffd23d, 0x6dff8a)
FACES = (math.pi / 2, -math.pi / 2)  # 大門與龍門架的兩個字面：朝 +x、朝 -x


def face(turn, center, u, v, d):
    """牌面座標（u 向右、v 向上、d 朝外）換成模型座標。"""
    cs, sn = math.cos(turn), math.sin(turn)
    return (center[0] + u * cs + d * sn, center[1] + v, center[2] - u * sn + d * cs)


def plate(key, color, pts, d0, d1, turn, center, bevel=0.3):
    return add(key, color, c.loft_rings("p", [[face(turn, center, u, v, d0) for u, v in pts], [face(turn, center, u, v, d1) for u, v in pts]], 0), bevel)


def circle(r, n=24, wob=0.0, seed=0, cx=0.0, cy=0.0, sx=1.0, sy=1.0):
    rnd = random.Random(seed)
    return [(cx + math.cos(i / n * TAU) * r * sx * (1 + rnd.uniform(-wob, wob)), cy + math.sin(i / n * TAU) * r * sy * (1 + rnd.uniform(-wob, wob))) for i in range(n)]


def both(turn):
    return (turn, turn + math.pi)


def surfboards(words, center, turn, cell, half, back=None):
    """海灣：一個字一塊衝浪板造型的彩繪木牌，高低錯開。"""
    skip = {0xf7c521: 0xf0b429, 0xe0503c: 0xe8604a, 0x5a3fc0: 0x3566b8, 0x1d6fb8: 0x1d8fc4}.get(back)  # 不和底板同色
    colors = [v for v in (0x1d8fc4, 0xe8604a, 0xf0b429, 0x2f9e8f, 0x3566b8) if v != skip]
    for i, ch in enumerate(words):
        u = (i - (len(words) - 1) / 2) * cell
        v = (1 if i % 2 else -1) * cell * 0.05
        outline = [(u + x * cell * 0.47, v + y * cell * 0.66) for x, y in ((0, 1), (0.55, 0.82), (0.9, 0.45), (1, -0.1), (0.86, -0.6), (0.5, -0.92), (0, -1), (-0.5, -0.92), (-0.86, -0.6), (-1, -0.1), (-0.9, 0.45), (-0.55, 0.82))]
        plate("painted", colors[i % len(colors)], outline, -half, half, turn, center, 0.6)
        for t in both(turn):
            uu = u if t == turn else -u
            word = ch if t == turn else words[-1 - i]  # 背面從另一頭讀，字也要倒著取，順序才對
            plate("painted", 0xfdf6e3, [(uu - cell * 0.03, v - cell * 0.62), (uu + cell * 0.03, v - cell * 0.62), (uu + cell * 0.03, v - cell * 0.45), (uu - cell * 0.03, v - cell * 0.45)], half, half + 0.3, t, center, 0)
            text(word, "kai", cell * 0.8, cell * 0.74, face(t, center, uu, v + cell * 0.03, half + 0.4), t, 0xfffaf0, depth=0.8)


def log_slices(words, center, turn, cell, half):
    """森林：一個字一片圓木切片（樹皮邊、淺色年輪），像森林遊樂區的入口招牌。"""
    for i, ch in enumerate(words):
        u = (i - (len(words) - 1) / 2) * cell
        plate("bark", 0x6a472c, circle(cell * 0.52, 22, 0.05, i + 3, u), -half, half, turn, center, 0.7)
        for t in both(turn):
            uu = u if t == turn else -u
            word = ch if t == turn else words[-1 - i]  # 背面從另一頭讀，字也要倒著取，順序才對
            plate("wood", 0xe0bd86, circle(cell * 0.43, 24, 0.035, i + 7, uu), half, half + 0.5, t, center, 0)
            for r in (0.33, 0.2):
                pts = circle(cell * r, 24, 0.05, i + int(r * 10), uu)
                for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
                    rod("wood", 0xc59a63, face(t, center, x0, y0, half + 0.45), face(t, center, x1, y1, half + 0.45), cell * 0.008, 3)
            text(word, "kai", cell * 0.64, cell * 0.64, face(t, center, uu, 0, half + 0.9), t, 0x23331c, depth=0.8)


def red_lanterns(words, center, turn, cell, half):
    """天燈山城：一個字一顆大紅燈籠，像老街上掛的那一排。"""
    r = cell * 0.48
    for i, ch in enumerate(words):
        u = (i - (len(words) - 1) / 2) * cell
        loops = []
        for v, k in ((-0.98, 0.45), (-0.82, 0.68), (-0.5, 0.9), (0, 1.0), (0.5, 0.9), (0.82, 0.68), (0.98, 0.45)):
            loops.append([face(turn, center, u + math.cos(j / 20 * TAU) * r * k, v * r * 0.92, math.sin(j / 20 * TAU) * max(half, r * 0.55) * k) for j in range(20)])
        add("glow", 0xd9301c, c.loft_rings("lan", loops, 0))
        depth = max(half, r * 0.55)
        for j in range(20):
            a = j / 20 * TAU
            if abs(math.cos(a)) > 0.72:  # 只在兩側畫骨架，不擋到字
                for n in range(len(loops) - 1):
                    rod("painted", 0x9c1d12, loops[n][j], loops[n + 1][j], r * 0.018, 3)
        for v in (-0.98, 0.9):
            plate("painted", 0xd8a83c, [(u - r * 0.48, v * r * 0.92), (u + r * 0.48, v * r * 0.92), (u + r * 0.48, v * r * 0.92 + r * 0.14), (u - r * 0.48, v * r * 0.92 + r * 0.14)], -depth * 0.5, depth * 0.5, turn, center, 0.2)
        for k in range(-3, 4):
            rod("painted", 0xf2b93a, face(turn, center, u + k * r * 0.07, -r * 0.92, 0), face(turn, center, u + k * r * 0.09, -r * 1.3, 0), r * 0.025, 4)
        rod("painted", 0x2a1a12, face(turn, center, u, r * 0.98, 0), face(turn, center, u, r * 1.35, 0), r * 0.025, 4)
        for t in both(turn):
            uu = u if t == turn else -u
            word = ch if t == turn else words[-1 - i]  # 背面從另一頭讀，字也要倒著取，順序才對
            text(word, "kai", r * 1.2, r * 1.2, face(t, center, uu, 0, depth + 0.45), t, 0x1c0e08, depth=0.7)


def burnt_plank(words, center, turn, cell, half):
    """峽谷：一整塊邊緣不平的粗木板，字像烙鐵燒上去的，四角打鐵釘。"""
    rnd = random.Random(len(words))
    w, h = cell * len(words) / 2 + cell * 0.3, cell * 0.66
    top = [(-w + i * w / 6, h * (1 + rnd.uniform(-0.12, 0.1))) for i in range(13)]
    bottom = [(w - i * w / 6, -h * (1 + rnd.uniform(-0.1, 0.12))) for i in range(13)]
    plate("wood", 0xb8824a, top + [(w * 1.05, h * 0.2), (w * 0.98, -h * 0.15)] + bottom + [(-w * 1.04, -h * 0.3), (-w * 0.97, h * 0.35)], -half, half, turn, center, 0.8)
    for t in both(turn):
        for k in range(7):  # 木紋
            v = -h * 0.8 + k * h * 0.27
            u0 = -w * rnd.uniform(0.6, 0.95)
            u1 = w * rnd.uniform(0.6, 0.95)
            rod("wood", 0x8e5f34, face(t, center, u0, v, half + 0.1), face(t, center, u1, v + rnd.uniform(-1, 1) * h * 0.06, half + 0.1), h * 0.012, 3)
        for su in (-1, 1):
            for sv in (-1, 1):
                add("metal", 0x3a3430, c.capsule("nail", face(t, center, su * w * 0.9, sv * h * 0.7, half), face(t, center, su * w * 0.9, sv * h * 0.7, half + 0.7), h * 0.055, 0, 8))
        for i, ch in enumerate(words):
            u = (i - (len(words) - 1) / 2) * cell
            text(ch, "song", cell * 0.86, cell * 0.92, face(t, center, u, 0, half + 0.45), t, 0x2a140a, depth=0.6)


def neon_discs(words, center, turn, cell, half, arc=0.0):
    """霓虹：一個字一個圓形燈牌，外圈燈管和燈泡，像夜市入口。arc 是中間比兩端高多少。"""
    r = cell * 0.47
    for i, ch in enumerate(words):
        k = (i - (len(words) - 1) / 2)
        u = k * cell
        v = arc * (1 - (2 * k / max(1, len(words) - 1)) ** 2) if len(words) > 1 else arc
        color = NEON[i % len(NEON)]
        plate("painted", 0x11121c, circle(r, 28, 0, 0, u, v), -half, half, turn, center, 0.6)
        for t in both(turn):
            uu = u if t == turn else -u
            word = ch if t == turn else words[-1 - i]  # 背面從另一頭讀，字也要倒著取，順序才對
            for rr, tube, col in ((0.93, 0.06, color),):
                pts = circle(r * rr, 28, 0, 0, uu, v)
                for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
                    rod("glow", col, face(t, center, x0, y0, half + r * 0.08), face(t, center, x1, y1, half + r * 0.08), r * tube, 5)
            for x0, y0 in circle(r * 1.0, 20, 0, 0, uu, v):
                add("glow", 0xfff2b0, c.capsule("b", face(t, center, x0, y0, half), face(t, center, x0, y0, half + r * 0.08), r * 0.055, 0, 6))
            text(word, "hei", r * 1.3, r * 1.16, face(t, center, uu, v, half + r * 0.1), t, 0xffffff, tube=r * 0.062, key="glow")


CARRIER = {"water": surfboards, "trees": log_slices, "lantern": red_lanterns, "valley": burnt_plank, "neon": neon_discs}


def gate_text(theme, words):
    """大門上的招牌，朝 +x 那一面和背面都有字。"""
    n = len(words)
    turn = math.pi / 2
    if theme == "neon":
        neon_discs(words, (0, 121, 0), turn, min(38, 152 / n), 5.6, arc=14)
    else:
        cell = min(27, (132 if theme != "valley" else 112) / n)
        y = {"water": 111, "trees": 111, "lantern": 110, "valley": 111}[theme]
        CARRIER[theme](words, (0, y, 0), turn, cell, 4.0)
        if theme != "lantern":  # 吊在梁上的鍊子
            for z in (-cell * n * 0.3, cell * n * 0.3):
                rod("metal", 0x3a3430, (0, y + cell * 0.45, z), (0, 132 if theme != "water" else 126, z), 0.7, 5)


def ad_text(theme, k, spec, board_size):
    """路邊看板：底板用廣告的底色，字照同一個主題的做法。"""
    words, back, front = spec
    w, h, mid = board_size
    back = int(back[1:], 16)
    box("painted", back, (w, h, 2.7), (0, mid - h / 2, 0), None, 0.2)
    if words.isascii():
        for t in both(0.0):
            text(words, "hei", w * 0.9, h * 0.6, face(t, (0, mid, 0), 0, 0, 2.2), t, int(front[1:], 16), tube=0.6, key="glow")
        return
    cell = min(w * 0.94 / len(words), h * 1.0)
    CARRIER[theme](words, (0, mid, 0), 0.0, cell, 1.9, **({"back": back} if theme == "water" else {}))


def banner(theme, span, words):
    """起終點橫幅：兩端格紋旗、中間立體字。"""
    neon = theme == "neon"
    cell, length = 2.75, span - 12
    for turn in FACES:
        d = 1 if turn > 0 else -1
        box("painted", 0x130a2a if neon else 0xc9302a, (0.3, 11, length), (d * 4.2, 104.5, 0), None)
        for x in range(9):
            for y in range(4):
                for base in (-length / 2, length / 2 - 9 * cell):
                    box("painted", 0x101010 if (x + y) % 2 else 0xf6f6f6, (0.3, cell, cell), (d * 4.4, 104.5 + y * cell, base + (x + 0.5) * cell), None)
        text(words, "hei", length - 18 * cell - 6, 9, (d * 4.9, 110, 0), turn, 0x4df4ff if neon else 0xffffff, depth=0.8, key="glow" if neon else "painted")


def gantry_with_banner(theme, size):
    gantry(theme, size["span"])
    banner(theme, size["span"], size["banner"])


GATES = {"water": gate_water, "trees": gate_trees, "neon": gate_neon, "lantern": gate_lantern, "valley": gate_valley}
MODELS = {}
for theme, size in SIZES.items():
    MODELS[f"gate-{theme}"] = lambda t=theme, s=size: GATES[t](s["foot"])
    MODELS[f"gantry-{theme}"] = lambda t=theme, s=size: gantry_with_banner(t, s)
    for i, words in enumerate(size["gates"]):
        MODELS[f"gatetext-{theme}-{i}"] = lambda t=theme, w=words: gate_text(t, w)
    for k, spec in enumerate(size["ads"]):
        MODELS[f"ad-{theme}-{k}"] = lambda t=theme, n=k, a=spec, s=size: ad_text(t, n, a, s["board"])
    MODELS[f"board-{theme}"] = lambda t=theme, s=size: board(t, *s["board"])
run(MODELS)
