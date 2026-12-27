"""裂谷峭壁的岩體模組：遠景平頂台地（mesa）、沿路重複的崖壁段、路邊的橘黃岩柱。

造型參照大峽谷半山腰往下看的實景照片（只看比例與構造，沒有放進專案）：
  - 遠景是一層層的平頂台地，頂面水平、側面是垂直斷崖，斷崖下方接一道緩坡。
  - 近景崖壁上半部是垂直紅褐斷崖、有近乎垂直的裂縫與扶壁；下半部是一階一階往外退的黃褐岩階；
    崖腳是約 35 度的碎石坡。
  - 路邊另有幾根橘黃色的粗糙岩柱，頂上有一塊比較硬的帽岩。

座標與遊戲一致：y 向上。崖壁段沿本地 x 延伸、正面（朝路那一面）朝 +z，原點在崖腳碎石坡的趾部。
材質鍵分成 rock（斷崖）、ledge（岩階）、scree（碎石坡），遊戲端（valley-scape.js）各自貼上照片材質，
所以這裡的顏色一律是白色，只把遮蔽烘進去。
"""
import math
import os
import random
import sys

from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import add  # noqa: E402
import common as c  # noqa: E402

TAU = math.tau
WHITE = 0xFFFFFF


def fbm(p, octaves=4):
    v, a, f = 0.0, 0.5, 1.0
    for _ in range(octaves):
        v += a * noise.noise(p * f)
        a *= 0.5
        f *= 2.03
    return v


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def sample(anchors, t):
    """折線取值：anchors 是 [(t, 值)]，由小到大。"""
    if t <= anchors[0][0]:
        return anchors[0][1]
    for i in range(len(anchors) - 1):
        a, b = anchors[i], anchors[i + 1]
        if t <= b[0]:
            return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0] or 1))
    return anchors[-1][1]


# ---------- 遠景平頂台地 ----------

# 名目尺寸：高 100、底半徑 100，遊戲端再依層數放大
MESA_PROFILE = [
    (0.00, 1.18), (0.26, 0.86), (0.31, 0.835),   # 崖腳一道寬緩的碎石坡
    (0.58, 0.815), (0.63, 0.745),                # 下段斷崖與一道平台
    (0.90, 0.725), (0.96, 0.705),                # 上段垂直斷崖
    (1.00, 0.655),                               # 水平的頂面
]


def mesa_lobe(cx, cz, radius, height, seed, segments=26):
    """一座平頂台地：平面輪廓不規則，立面照 MESA_PROFILE 一層層往內退，頂面完全水平。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 40), rnd.uniform(0, 40), rnd.uniform(0, 40)))
    # 平面輪廓：用角度上的雜訊，天生就首尾相接
    outline = []
    for j in range(segments):
        a = j / segments * TAU
        d = Vector((math.cos(a), math.sin(a), 0))
        outline.append(1 + 0.20 * noise.noise(d * 1.3 + o) + 0.08 * noise.noise(d * 3.3 + o))
    rings = []
    for t, rf in MESA_PROFILE:
        ring = []
        for j in range(segments):
            a = j / segments * TAU
            # 立面上的沖蝕溝：越往下越深，頂面保持乾淨
            gully = 1 - 0.055 * (1 - smooth(0.62, 1.0, t)) * (0.5 + 0.5 * math.sin(a * 7 + seed))
            # 立面的縱向沖蝕溝與凹凸；頂面保持乾淨水平
            rough = 1 + 0.035 * noise.noise(d * 5.5 + Vector((0, 0, t * 4)) + o) * (1 - smooth(0.9, 1.0, t))
            r = radius * rf * outline[j] * gully * rough
            ring.append((cx + math.cos(a) * r, height * t, cz + math.sin(a) * r))
        rings.append(ring)
    add("rock", WHITE, c.loft_rings("mesa", rings, 0))


def mesa(variant):
    """三種輪廓的遠景台地：主台地外加一兩座矮丘，剪影才不會每座都一樣。"""
    plan = [
        [(0, 0, 100, 100, 11), (138, -46, 44, 62, 12)],
        [(0, 0, 92, 100, 21), (-120, 38, 58, 74, 22), (126, 30, 36, 46, 23)],
        [(0, 0, 112, 100, 31), (150, 24, 40, 55, 32)],
        [(0, 0, 86, 100, 41), (-104, -40, 50, 68, 42), (112, -52, 34, 40, 43), (0, 128, 44, 52, 44)],
    ][variant]
    for cx, cz, r, h, seed in plan:
        mesa_lobe(cx, cz, r, h, seed)


# ---------- 沿路重複的崖壁段 ----------

L = 150.0     # 一段沿路的長度
H = 200.0     # 名目高度，遊戲端依實際牆高縮放
BACK = -105.0  # 背面埋進山體裡

# (高度比例, 朝路的凸出量)；平台是「高度幾乎不變、往內退一截」，立板是「往內退很少、高度拉高」
CLIFF_PROFILE = [
    (0.000, 19), (0.048, 13), (0.096, 7), (0.132, 3),   # 崖腳一小段約 35 度的碎石坡，往下接到地形的碎石坡
    (0.150, 1),
    (0.198, 0), (0.212, -13),    # 第一階：立板、平台
    (0.296, -15), (0.310, -27),  # 第二階
    (0.396, -29), (0.410, -38),  # 第三階
    (0.496, -40), (0.510, -49),  # 第四階
    (0.590, -52),
    (0.740, -54), (0.880, -56), (0.960, -59), (1.000, -72),  # 上半部的垂直斷崖，崖頂略為內收
]
SCREE_ROWS = 5    # 前 5 列是碎石坡
LEDGE_ROWS = 14   # 第 5～13 列是岩階


# 每一種崖壁段的差異：岩階整體上下挪一點、深淺不同，三段接在一起才不會像同一塊複製貼上
CLIFF_TWEAK = [(0.00, 1.00), (0.05, 0.86), (-0.04, 1.14)]


def cliff_profile(variant):
    """把共用的斷面依變體挪動：shift 是岩階整體的高度位移，gain 是岩階往內退的幅度。"""
    shift, gain = CLIFF_TWEAK[variant]
    out = []
    for t, z in CLIFF_PROFILE:
        tt = min(1.0, max(0.0, t + shift * (1 - abs(t * 2 - 1))))
        out.append((tt, z * gain if z < 0 else z))
    return out


def cliff_rings(variant, nx=24):
    """整段崖壁的斷面環：每一環是「朝路的那一排點 → 背面兩個角」構成的封閉多邊形。"""
    profile = cliff_profile(variant)
    rnd = random.Random(700 + variant)
    o = Vector((rnd.uniform(0, 60), rnd.uniform(0, 60), rnd.uniform(0, 60)))
    # 垂直裂縫（往內切）與扶壁（往外凸）：都只在岩階以上才明顯
    cracks = [(rnd.uniform(-L / 2 + 12, L / 2 - 12), rnd.uniform(3.0, 6.0), rnd.uniform(6, 11)) for _ in range(3)]
    piers = [(rnd.uniform(-L / 2 + 16, L / 2 - 16), rnd.uniform(12, 20), rnd.uniform(4, 8)) for _ in range(2)]
    rings = []
    for t, base in profile:
        y = t * H
        row = []
        for i in range(nx + 1):
            x = -L / 2 + i * L / nx
            z = base
            up = smooth(0.50, 0.64, t)          # 岩階以上才有裂縫與扶壁
            for cx, w, deep in cracks:
                d = abs(x - cx - 0.06 * y + 2.4 * noise.noise(Vector((y / 26, cx, 0))))
                if d < w:
                    z -= (1 - d / w) * deep * up
            for px, w, out in piers:
                d = abs(x - px)
                if d < w:
                    z += (1 - d / w) ** 0.7 * out * up
            # 表面起伏：大尺度的凹凸加上細碎的顆粒
            z += fbm(Vector((x / 46, y / 46, 0)) + o, 3) * 8.5 + fbm(Vector((x / 13, y / 13, 2.5)) + o, 2) * 2.6
            # 崖腳的碎石坡：坡面本身高低不平，趾部的邊緣是一條彎彎曲曲的線，不是直的
            if t < 0.17:
                near_toe = 1 - t / 0.17
                z += fbm(Vector((x / 26, 3.7, 0)) + o, 3) * 15 * near_toe
                z -= abs(fbm(Vector((x / 9, 8.1, 0)) + o, 2)) * 7 * near_toe
            # 兩端往山體裡收，一段接一段時互相重疊成連續的坡，不會冒出平整的側面
            z = lerp(z, BACK + 16, smooth(0.70, 1.0, abs(x) / (L / 2)) * 0.45)
            row.append((x, y, z))
        row.append((L / 2, y, BACK))
        row.append((-L / 2, y, BACK))
        rings.append(row)
    return rings


def cliff(variant):
    """一段可以沿路重複的崖壁：上半垂直斷崖、下半一階一階的岩階、崖腳 35 度碎石坡。
    三段分成三個材質鍵（scree、ledge、rock），共用邊界環，接起來沒有縫。"""
    rings = cliff_rings(variant)
    add("scree", WHITE, c.loft_rings("scree", rings[:SCREE_ROWS], 0))
    add("ledge", WHITE, c.loft_rings("ledge", rings[SCREE_ROWS - 1:LEDGE_ROWS], 0))
    add("rock", WHITE, c.loft_rings("face", rings[LEDGE_ROWS - 1:], 0))
    # 崖腳散落的落石：從岩階剝下來、滾到碎石坡上
    rnd = random.Random(760 + variant)
    for k in range(5):
        x = rnd.uniform(-L / 2 * 0.62, L / 2 * 0.62)
        t = rnd.uniform(0.02, 0.14)
        r = rnd.uniform(2.2, 5.5)
        # 半埋在碎石坡裡，不會浮在坡面上
        boulder((x, t * H - r * 0.35, sample(cliff_profile(variant), t) - r * 0.45), r, 900 + variant * 20 + k, "scree")


def boulder(pos, r, seed, key="rock", squash=0.78):
    """一塊有稜角的落石。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
    lat, lon = 5, 8
    rings = []
    for i in range(1, lat):
        phi = i / lat * math.pi
        ring = []
        for j in range(lon):
            th = j / lon * TAU
            d = Vector((math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)))
            k = 1 + 0.34 * noise.noise(d * 1.5 + o) + 0.13 * noise.noise(d * 3.2 + o)
            ring.append((pos[0] + d.x * r * k, pos[1] + d.y * r * k * squash, pos[2] + d.z * r * k))
        rings.append(ring)
    add(key, WHITE, c.loft_rings("boulder", rings, 0))


# ---------- 路邊的橘黃岩柱 ----------

PILLAR_PROFILE = [
    # (高度比例, 半徑比例)：腳下的碎石裙、往上收的柱身、中段的腰、頂上比較硬的帽岩
    [(0.00, 1.34), (0.10, 1.00), (0.24, 0.94), (0.38, 0.80), (0.50, 0.86), (0.62, 0.70), (0.74, 0.78), (0.84, 0.64), (0.92, 0.84), (0.97, 0.88), (1.00, 0.84)],
    [(0.00, 1.26), (0.08, 1.02), (0.22, 0.90), (0.34, 0.94), (0.48, 0.74), (0.60, 0.80), (0.72, 0.62), (0.84, 0.70), (0.94, 0.60), (1.00, 0.52)],
    [(0.00, 1.40), (0.12, 1.06), (0.26, 0.98), (0.38, 0.84), (0.50, 0.90), (0.62, 0.72), (0.74, 0.80), (0.86, 0.66), (0.94, 0.90), (1.00, 0.86)],
]


def pillar(variant):
    """一根粗糙的橘黃岩柱：柱身一層一層被風蝕出深淺，頂上有一塊比較硬的帽岩，腳下堆著崩落的碎石。"""
    prof = PILLAR_PROFILE[variant]
    rnd = random.Random(810 + variant)
    o = Vector((rnd.uniform(0, 40), rnd.uniform(0, 40), rnd.uniform(0, 40)))
    seg = 16
    height, radius = 100.0, 26.0
    lean = rnd.uniform(-0.05, 0.05)
    rings = []
    for t, rf in prof:
        y = t * height
        ring = []
        for j in range(seg):
            a = j / seg * TAU
            d = Vector((math.cos(a), math.sin(a), 0))
            # 岩層：每一層軟硬不同，硬層稍微外凸
            band = 0.045 * math.sin(t * 34 + noise.noise(Vector((0, y / 18, 0))) * 2)
            k = 1 + band + 0.17 * noise.noise(d * 1.6 + Vector((0, 0, y / 26)) + o) + 0.075 * noise.noise(d * 4 + Vector((0, 0, y / 9)) + o)
            r = radius * rf * k
            ring.append((math.cos(a) * r + lean * y, y, math.sin(a) * r))
        rings.append(ring)
    add("rock", WHITE, c.loft_rings("pillar", rings, 0))
    for k in range(6):
        a = rnd.uniform(0, TAU)
        d = radius * rnd.uniform(1.1, 2.0)
        boulder((math.cos(a) * d, rnd.uniform(1.5, 5), math.sin(a) * d), rnd.uniform(2.5, 6.5), 870 + variant * 10 + k, "scree")


MODELS = {
    "mesa-a": lambda: mesa(0), "mesa-b": lambda: mesa(1), "mesa-c": lambda: mesa(2), "mesa-d": lambda: mesa(3),
    "cliff-a": lambda: cliff(0), "cliff-b": lambda: cliff(1), "cliff-c": lambda: cliff(2),
    "pillar-a": lambda: pillar(0), "pillar-b": lambda: pillar(1), "pillar-c": lambda: pillar(2),
}

# 全部都會沿路大量複製，一律用省面模式
sc.run(MODELS, lambda name: True)
