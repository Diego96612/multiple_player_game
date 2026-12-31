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


# ---------- 天燈山城：看板頂上的翹角瓦簷 ----------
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


GOLD, TEAL, LACQ, OLDRED, TILE, STONE, BRONZE = 0xcf9f42, 0x1d5447, 0xae2a1d, 0x7c3019, 0x5f7768, 0xbcb7ab, 0xa27a3a
# 天燈牌樓的材質鍵（遊戲端 gate-look.js）：oldpaint 舊朱漆柱身、carved 石雕柱座、bronze 古銅金；
# 紅枋、匾額、雀替上的金色花紋不在模型裡，是遊戲端貼的浮雕貼圖（tools/textures/relief.mjs）


def _hash(i, j, s):
    v = math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453
    return v - math.floor(v)


def noise(x, y, s=0, wrap=0):
    """平滑的值噪聲（0～1）；wrap 是 x 方向的週期，繞柱子一圈才接得起來。"""
    i, j = math.floor(x), math.floor(y)
    fx, fy = x - i, y - j
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    w = (lambda k: k % wrap) if wrap else (lambda k: k)
    a, b, p, q = _hash(w(i), j, s), _hash(w(i + 1), j, s), _hash(w(i), j + 1, s), _hash(w(i + 1), j + 1, s)
    return a + (b - a) * fx + (p - a) * fy + (a - b - p + q) * fx * fy


def mix(a, b, t):
    t = min(1.0, max(0.0, t))
    return sum(int(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s for s in (16, 8, 0))


def revolve(key, color, ys, radius, center, seg):
    """繞 y 軸的曲面，半徑可以隨角度變（蓮瓣、花苞）：radius(角度, 高度)，center 是 (x, z)。"""
    cx, cz = center
    rings = [[(cx + math.cos(i / seg * TAU) * radius(i / seg * TAU, y), y, cz + math.sin(i / seg * TAU) * radius(i / seg * TAU, y)) for i in range(seg)] for y in ys]
    return add(key, color, c.loft_rings("rev", rings, 0))


def spin(key, color, prof, o, axis, seg):
    """沿任意軸的旋轉體：prof 是 [半徑, 沿軸距離]。"""
    o, axis = Vector(o), Vector(axis).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    rings = [[o + axis * h + (u * math.cos(i / seg * TAU) + v * math.sin(i / seg * TAU)) * max(r, 0.05) for i in range(seg)] for r, h in prof]
    return add(key, color, c.loft_rings("spin", rings, 0))


# ---------- 天燈山城：牌樓 ----------
def petal(u, v):
    """一片蓮瓣的隆起：u 橫向 -1～1、v 從瓣根 0 到瓣尖 1；瓣尖收尖，中間一道稜線。"""
    w = 1 - 0.85 * v ** 1.3
    if v <= 0 or v >= 1 or abs(u) >= w:
        return 0.0
    return math.sqrt(1 - (u / w) ** 2) * math.sin(math.pi * (0.12 + 0.88 * v)) ** 0.45 * (1 + 0.2 * math.exp(-(u / 0.2) ** 2))


def lotus(a, v, n=12):
    """前後兩排錯開半瓣的蓮瓣，後排從前排的縫裡露出瓣尖。"""
    k = a / TAU * n
    front = petal(((k % 1) * 2 - 1) * 1.08, v / 0.86)
    back = petal((((k + 0.5) % 1) * 2 - 1), v)
    return max(front, 0.6 * back)


def base_shape(a, y):
    """柱座圓形段的 (半徑, 蓮瓣隆起)：覆蓮、束腰、仰蓮、石環；瓣與瓣之間的縫收到最裡面。"""
    if y <= 14.5:
        v = (14.5 - y) / 6
        b = lotus(a, v)
        return 9.1 + 1.2 * v + 1.75 * b, b
    if y <= 15.5:
        return 9.0, 0.0
    if y <= 21.5:
        v = (y - 15.5) / 6
        b = lotus(a + TAU / 24, v)
        return 8.9 + v + 1.8 * b, b
    return 9.7 + 0.6 * math.sin(math.pi * min(1.0, (y - 21.5) / 2.5)) ** 0.7, 1.0


def stone_paint(cz):
    """淺灰石的頂點色：瓣縫與階縫裡深、底部泥污；細的石紋交給照片材質。"""
    def paint(co, n):
        a = math.atan2(co.z - cz, co.x)
        y = co.y
        col = STONE
        if 8.5 < y < 21.4 and abs(n.y) < 0.95:
            col = mix(col, 0x4e4a44, 0.75 * (1 - min(1.0, base_shape(a, y)[1] * 2.2)))
        if abs(y - 6.8) < 0.25 or abs(y - 8.4) < 0.3 or abs(y - 15) < 0.6:
            col = mix(col, 0x4e4a44, 0.55)
        return mix(col, 0x6e6455, (7 - y) / 9 * (0.55 + 0.3 * noise(a * 5, y / 2, 12)))
    return paint


def lacquer(cz):
    """舊朱漆的底色：深朱紅帶棕、只有很淡的直向深淺；裂紋與下段磨白在遊戲端的材質裡做。"""
    def paint(co, n):
        if abs(n.y) > 0.9:
            return 0x3a1812
        col = (math.atan2(co.z - cz, co.x) / TAU * 32) % 32
        return shade(OLDRED, 0.93 + 0.08 * noise(col, co.y / 60, 1, 32))
    return paint


def plinth_carving(z):
    """八角座每一面的淺雕：一圈細框，中間一朵扁的團花。"""
    for i in range(8):
        a = i / 8 * TAU
        out, side = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        o = Vector((0, 0, z)) + out * 11.46  # 八角面離中心的距離（外接半徑 12.4 × cos 22.5°）；淺雕最多凸出 0.5，柱座才不超出 140～166
        w = 3.9
        tube("carved", STONE, [o + out * 0.12 + side * sx * w + Vector((0, y, 0)) for sx, y in ((-1, 0.6), (1, 0.6), (1, 5.2), (-1, 5.2), (-1, 0.6))], 0.25, 4)
        spin("carved", STONE, [(1.6, 0), (1.4, 0.3), (0.9, 0.45), (0.1, 0.5)], o - out * 0.05 + Vector((0, 2.9, 0)), out, 10)


def pillar(z, far):
    """舊朱漆粗圓柱與石雕柱座：八角座（每面淺雕）、覆蓮、束腰、仰蓮、石環。"""
    oct_ring = lambda r, y: [(math.cos((i + 0.5) / 8 * TAU) * r, y, z + math.sin((i + 0.5) / 8 * TAU) * r) for i in range(8)]
    prof = [(12.4, -4), (12.4, 1), (12.4, 3.5), (12.4, 6), (11.8, 6.8), (11.4, 6.8), (11.4, 8), (10.9, 8.6)]
    # 省面版全部用 painted（顏色照頂點色），遠處少兩個繪圖呼叫
    add("painted" if far else "carved", stone_paint(z), c.loft_rings("plinth", [oct_ring(r, y) for r, y in prof], 0))
    if far:
        lathe("painted", STONE, [(10.6, 8.5), (11.4, 11.5), (9.2, 15), (11.2, 19), (10.2, 24)], (0, 0, z), 16)
        revolve("painted", lacquer(z), [23.5, 60, 96, 128.5], lambda a, y: 8.4 - (y - 23.5) / 105 * 0.5, (0, z), 16)
        return
    plinth_carving(z)
    ys = [8.5 + i * 0.6667 for i in range(10)] + [15.0] + [15.5 + i * 0.6667 for i in range(10)] + [22.1, 22.7, 23.3, 24.0]
    revolve("carved", stone_paint(z), ys, lambda a, y: base_shape(a, y)[0], (0, z), 96)  # 一瓣 8 段，中線剛好落在頂點上
    ys = [23.5 + i * 5 for i in range(21)] + [128.5]
    revolve("oldpaint", lacquer(z), ys, lambda a, y: 8.4 - (y - 23.5) / 105 * 0.5, (0, z), 32)


def flower(fx, y, z, r):
    """八瓣古銅金花：兩層錯開，花瓣圓滑、瓣尖略尖、中間一道脈，中間花心。"""
    o, out = Vector((fx * 4.4, y, z)), Vector((fx, 0, 0))
    for layer, (length, width, height, base, ss) in enumerate(((r, r * 0.27, r * 0.14, 0.0, 9), (r * 0.7, r * 0.22, r * 0.15, r * 0.1, 5))):
        for k in range(8):
            a = (k + layer * 0.5) / 8 * TAU
            along, across = Vector((0, math.sin(a), math.cos(a))), Vector((0, math.cos(a), -math.sin(a)))
            rings = []
            for i in range(ss):
                s = 0.03 + 0.97 * i / (ss - 1)
                w = max(0.08, width * math.sin(math.pi * min(1.0, s * 0.92 + 0.04)) ** 0.75 * (1.1 - 0.25 * s))  # 中段最寬，瓣尖收尖
                arch = height * math.sin(math.pi * (0.12 + 0.88 * s)) ** 0.6
                at = o + along * (r * 0.16 + length * s) + out * base
                # 只做上表面（底面貼著板子看不到）；斷面用拋物線，相鄰面的夾角都在平滑角度以內，近看沒有折角；中間那一點略高就是花脈
                rings.append([at + across * (t * w) + out * (arch * (1 - t * t + (0.1 if t == 0 else 0))) for t in (-1, -0.5, 0, 0.5, 1)])
            add("bronze", shade(BRONZE, 1.04 - layer * 0.1), c.loft_rings("petal", rings, 0))
    spin("bronze", shade(BRONZE, 0.85), [(r * 0.26, 0), (r * 0.25, r * 0.1), (r * 0.18, r * 0.22), (0.05, r * 0.3)], o + out * (r * 0.1), out, 12)


def frame(fx, x, z0, z1, y0, y1, rad=0.32):
    """古銅金細邊框。"""
    tube("bronze", BRONZE, [(fx * x, y0, z0), (fx * x, y0, z1), (fx * x, y1, z1), (fx * x, y1, z0), (fx * x, y0, z0)], rad, 4)


def drop_post(z):
    """垂花柱：從額枋垂下的短柱，下端一顆蓮花苞。"""
    lathe("painted", LACQ, [(1.5, 0), (1.5, 5.4)], (0, 90.8, z), 12)
    lathe("bronze", BRONZE, [(1.6, 0), (2.0, 0.3), (2.0, 0.7), (1.6, 1)], (0, 90.2, z), 12)
    ys = [84.6 + i * 0.6 for i in range(10)]
    revolve("bronze", BRONZE, ys, lambda a, y: 0.2 + 1.9 * math.sin(math.pi * 0.75 * (y - 84.6) / 5.4) ** 0.7 * (0.88 + 0.12 * abs(math.cos(a * 4))), (0, z), 16)


def dou(key, color, x, y, z, a, h, d):
    """斗、升：上方下窄的木塊（沿 x 寬 2a、高 h、沿 z 深 d）。"""
    add(key, color, c.prism("dou", [(-0.7 * a, 0), (0.7 * a, 0), (a, 0.45 * h), (a, h), (-a, h), (-a, 0.45 * h)], -d / 2, d / 2, (x, y, z), None, 0))


def gong(color, y, z, length, w, along_x, h=1.3):
    """拱、翹：兩端下緣削成弧的橫木；along_x 為真時往外挑（沿 x），否則沿 z。"""
    e, r = length / 2, 1.6
    arc = [(e - r + math.sin(k / 2 * math.pi / 2) * r, 0.5 * h - math.cos(k / 2 * math.pi / 2) * 0.5 * h) for k in range(3)]
    pts = [(-e, h), (e, h)] + arc[::-1] + [(-x, yy) for x, yy in arc]
    add("painted", color, c.prism("gong", pts, -w / 2, w / 2, (0, y, z), None if along_x else (0, math.pi / 2, 0), 0))


def dougong(z0, z1, y, deep):
    """斗拱：深紅坐斗、墨綠與少量石青的拱和翹，拱頭古銅金的升；排得密、尺寸小，拱眼壁填紅板。"""
    n = max(2, round(abs(z1 - z0) / 10))
    box("painted", 0x6a1c16, (3, 5.4, abs(z1 - z0) + 4), (0, y, (z0 + z1) / 2))
    for i in range(n + 1):
        z = z0 + (z1 - z0) * i / n
        dou("painted", 0x6a1c16, 0, y, z, 2.4, 1.5, 3.2)
        for step, (w, length) in enumerate(((deep, 7), (deep + 3, 10))):
            yy = y + 1.5 + step * 2.0
            gong(0x2c5468 if step and i % 3 == 0 else 0x1d3a30, yy, z, length, 2.6, False)
            gong(0x1d3a30 if step else 0x5a1a14, yy, z, w, 2.0, True)
            if step:
                for dz in (-length / 2 + 0.8, length / 2 - 0.8):
                    dou("bronze", BRONZE, 0, yy + 1.3, z + dz, 1.3, 0.75, 1.7)
                for fx in (-1, 1):
                    dou("bronze", BRONZE, fx * (w / 2 - 1), yy + 1.3, z, 1.0, 0.75, 2.2)


def gate_roof(zc, y, half, depth, rise, seed, cap=(1, 1), far=False):
    """一段瓦頂：凹曲屋面、灰綠筒瓦一壟一壟（瓦當、滴水收邊）、兩端微翹的正脊、簷下一排椽頭。
    cap 是 (-z 端, +z 端) 要不要做翹起的脊頭與垂脊（藏在主簷下的那一端不做）；far 是遠處用的省面版。"""
    lift = lambda t: max(0.0, abs(t) - 0.6) ** 2 * 18
    height = lambda f, t: y + rise * f ** 1.6 + lift(t) * (1 - 0.5 * f)
    fs = (0, 0.12, 0.28, 0.45, 0.62, 0.8, 1) if not far else (0, 0.35, 0.7, 1)

    def paint(co, n):
        if n.y < -0.3:
            return 0x4b2a22
        return shade(TILE, 0.76 + 0.34 * noise(co.z / 3.2, (abs(co.x) + co.y) / 2.6, seed))

    rings = []
    m = 10 if not far else 8
    for i in range(m + 1):
        t = math.sin((i / m * 2 - 1) * math.pi / 2)  # 兩端翹起處切得密
        top = [(k * depth * (1 - f), height(f, t), zc + t * half) for k, ff in ((-1, fs), (1, fs[-2::-1])) for f in ff]
        rings.append(top + [(x, yy - 1.6, z) for x, yy, z in top[::-1]])
    add("tile", lambda co, n: mix(paint(co, n), 0x3a4a40, 0.35) if n.y >= -0.3 else paint(co, n), c.loft_rings("deck", rings, 0))
    m = round(half * 2 / (5.5 if not far else 9))
    for i in range(m):
        t = (i + 0.5) / m * 2 - 1
        z = zc + t * half
        for k in (-1, 1):
            pts = [(k * (depth * (1 - f) + 0.3), height(f, t) + 0.45, z) for f in ((0, 0.33, 0.66, 0.97) if not far else (0, 0.97))]
            tube("tile", paint, pts, 1.2 if not far else 1.4, 4 if not far else 3)
            if far:
                continue
            out = (Vector(pts[0]) - Vector(pts[1])).normalized()
            spin("tile", shade(TILE, 0.8), [(1.4, 0), (1.4, 0.55)], Vector(pts[0]) - out * 0.2, out, 6)
            if i % 3 == 1:
                spin("painted", 0x5a2418, [(0.75, 0), (0.75, 6)], (k * (depth - 1.2), height(0, t) - 2.4, z), (-k, -0.18, 0), 6)
            if i:
                zz, tt = z - half / m, t - 1 / m
                tongue = [(-1.3, 0), (1.3, 0), (0.9, -0.9), (0, -1.5), (-0.9, -0.9)]
                add("tile", shade(TILE, 0.72), c.prism("drip", tongue, -0.25, 0.25, (k * (depth + 0.2), height(0, tt) + 0.1, zz), (0, math.pi / 2, 0), 0))
    ridge = [(0, height(1, t) + 1.6, zc + t * half) for t in (i / 10 * 2 - 1 for i in range(11))]
    tube("tile", shade(TILE, 0.72), ridge, 1.9, 8 if not far else 5)
    if not far:
        tube("tile", shade(TILE, 0.9), [(x, yy + 1.9, z) for x, yy, z in ridge], 0.9, 6)
    for end, s in ((ridge[0], -1), (ridge[-1], 1)):
        if not cap[(s + 1) // 2]:
            continue
        x, yy, z = end
        tube("tile", shade(TILE, 0.72), [(0, yy, z - s * 2), (0, yy + 0.8, z + s * 0.6), (0, yy + 3.4, z + s * 1.6), (0, yy + 6, z + s * 0.9), (0, yy + 6.8, z - s * 0.8), (0, yy + 5.8, z - s * 1.8)], 1.8, 8 if not far else 4, taper=0.35)
        for k in (-1, 1):
            tube("tile", shade(TILE, 0.8), [(k * depth * (1 - f), height(f, s) + 1.3, z) for f in (0, 0.3, 0.6, 0.85, 1)], 0.9, 6 if not far else 3)


def gate_lantern(foot, far=False):
    """紅燈籠老街的牌樓：舊朱漆粗圓柱、石雕蓮花柱座、彩繪枋（青綠底、古銅金框與八瓣金花）、垂花柱、斗拱、灰綠筒瓦頂。
    紅枋的捲草與卷雲、匾額底的滿版捲草、回紋邊條、雀替透雕是遊戲端貼的浮雕貼片（gate-look.js），位置要和這裡對齊：
    下額枋 96～102（面在 x=±5.5）、匾額底板 102～120（x=±4.4）、上額枋 120～127（x=±6）、額枋下墊板 94.8～96.1（x=±4.5）、
    上墊板 129～133（x=±5.5）、雀替在柱子內側 foot - 8.4 往內 19、高 81～96。
    字牌（gatetext-lantern-*）掛在中間 y=110；梁下燈籠由 themes.js buildGates 掛在 96 底下，兩端到 ±(foot - 34)，垂花柱在兩顆燈籠中間。
    far 是遠處（約 900 以外）用的省面版：同樣的外形，只用 painted 與 tile 兩種材質，沒有花、斗拱與瓦壟細節。"""
    zp = foot - 8.4  # 柱子內側
    for s in (-1, 1):
        pillar(s * foot, far)
        if not far:
            drop_post(s * 74)
    for y, h, d in ((96, 6, 11), (120, 7, 12)):
        box("painted", 0x84201a, (d, h, foot * 2 + 21), (0, y, 0), None, 0.5)
        for s in (-1, 1):
            box("painted" if far else "bronze", BRONZE, (d + 0.4, h + 0.4, 0.8), (0, y - 0.2, s * (foot + 10.4)))
    box("painted", shade(LACQ, 0.6), (13, 2, foot * 2 + 22), (0, 127, 0), None, 0.4)
    box("painted", TEAL, (9, 1.3, zp * 2), (0, 94.8, 0))
    box("painted", TEAL, (8.8, 18, zp * 2), (0, 102, 0))
    box("painted", TEAL, (11, 4, 140), (0, 129, 0), None, 0.3)
    span = (zp - 68) / 3
    for s in (-1, 1):
        for i in range(3):
            z = s * (68 + span * (i + 0.5))
            box("painted", 0x84201a, (10, 18, 2.4), (0, 102, s * (68 + span * i - 1.2)), None, 0.3)
            if far:
                continue
            for fx in (-1, 1):
                frame(fx, 4.55, z - span / 2 + 1.6, z + span / 2 - 1.6, 103.4, 118.6)
                flower(fx, 111, z, 6.6)
    if not far:
        for fx in (-1, 1):
            frame(fx, 4.55, -65.5, 65.5, 103, 119)
        dougong(-64, 64, 133, 7)
        dougong(-foot - 4, -76, 129, 6)
        dougong(76, foot + 4, 129, 6)
    else:
        box("painted", 0x6a1c16, (5, 5.4, 132), (0, 133, 0))
        for s in (-1, 1):
            box("painted", 0x6a1c16, (5, 6, foot - 68), (0, 129, s * (foot + 72) / 2))
    gate_roof(0, 141, 78, 22, 14, 21, far=far)
    # 側簷：內緣塞在中央主簷底下（離中心 71）、外緣蓋過柱子（foot + 22），路加寬時是簷拉長，不會和主簷分開
    for s in (-1, 1):
        gate_roof(s * (foot + 93) / 2, 137, (foot - 49) / 2, 18, 10, 22 + s, (s < 0, s > 0), far)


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


def red_lanterns(words, center, turn, cell, half, gate=False):
    """天燈山城：一個字一顆大紅燈籠，像老街上掛的那一排。gate 為真時（牌樓的字牌）底色深一點、外圈一道金邊。"""
    r = cell * 0.48
    profile = ((-0.98, 0.45), (-0.82, 0.68), (-0.5, 0.9), (0, 1.0), (0.5, 0.9), (0.82, 0.68), (0.98, 0.45))
    for i, ch in enumerate(words):
        u = (i - (len(words) - 1) / 2) * cell
        loops = []
        for v, k in profile:
            loops.append([face(turn, center, u + math.cos(j / 20 * TAU) * r * k, v * r * 0.92, math.sin(j / 20 * TAU) * max(half, r * 0.55) * k) for j in range(20)])
        add("glow", 0xd0402c if gate else 0xd9301c, c.loft_rings("lan", loops, 0))
        if gate:
            rim = [(r * k * 1.05, v * r * 0.92) for v, k in profile]
            rim = rim + [(-x, y) for x, y in rim[::-1]] + rim[:1]
            tube("painted", GOLD, [face(turn, center, u + x, y, 0) for x, y in rim], r * 0.06, 6)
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
        if theme == "lantern":
            red_lanterns(words, (0, y, 0), turn, cell, 4.0, gate=True)
        else:
            CARRIER[theme](words, (0, y, 0), turn, cell, 4.0)
            # 吊在梁上的鍊子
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
    if theme == "lantern":
        MODELS["gate-lantern-far"] = lambda s=size: gate_lantern(s["foot"], far=True)
    MODELS[f"gantry-{theme}"] = lambda t=theme, s=size: gantry_with_banner(t, s)
    for i, words in enumerate(size["gates"]):
        MODELS[f"gatetext-{theme}-{i}"] = lambda t=theme, w=words: gate_text(t, w)
    for k, spec in enumerate(size["ads"]):
        MODELS[f"ad-{theme}-{k}"] = lambda t=theme, n=k, a=spec, s=size: ad_text(t, n, a, s["board"])
    MODELS[f"board-{theme}"] = lambda t=theme, s=size: board(t, *s["board"])
run(MODELS)
