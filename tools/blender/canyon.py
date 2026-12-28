"""裂谷峭壁的岩體模組：遠景平頂台地（mesa）、沿路重複的崖壁段、路邊的橘黃岩柱。

造型參照大峽谷半山腰往下看的實景照片（只看比例與構造，沒有放進專案）：
  - 遠景是一層層的平頂台地，頂面水平、側面是垂直斷崖，斷崖下方接一道緩坡。
  - 近景崖壁上半部是垂直紅褐斷崖、有近乎垂直的裂縫與扶壁；下半部是一層層往外退的黃褐岩階，
    但每一階的厚薄、深淺都不一樣，外緣崩落磨圓，階面上堆著剝落下來的碎石；崖腳是約 35 度的碎石坡。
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

# 崖腳那一小段約 35 度的碎石坡：(高度比例, 朝路的凸出量)，往下接到地形上的碎石坡
SCREE_PROFILE = [(0.000, 19), (0.048, 13), (0.096, 7), (0.132, 3)]
LEDGE_FOOT = (0.085, 1.0)  # 岩階最底下那一階的外緣（碎石坡只堆到這個高度）
# 岩階的名目尺寸（由下往上）：(階高, 階面深度)。實際每一階會沿著 x 被雜訊拉扯成不一樣厚、不一樣深
LEDGE_STEPS = [(21.0, 15.0), (20.0, 13.0), (19.0, 12.0), (18.0, 11.0)]
TOP_FRACS = [0.10, 0.30, 0.52, 0.72, 0.90, 1.00]  # 上段垂直斷崖的節點（佔剩餘高度的比例）

STEP_NODES = 4                                   # 每一階 4 個節點：外緣、崩圓的唇、階面內側、立面中段
SCREE_ROWS = len(SCREE_PROFILE) + 1              # 碎石坡佔前 5 環（最後一環和岩階共用）
LEDGE_ROWS = SCREE_ROWS + len(LEDGE_STEPS) * STEP_NODES  # 岩階到第 21 環（最後一環和上段斷崖共用）

# 三種崖壁段的差異：雜訊種子、階高倍率、階深倍率、崩落的劇烈程度
CLIFF_TWEAK = [(0.0, 1.00, 1.00, 1.00), (3.7, 0.82, 1.20, 1.28), (8.1, 1.18, 0.84, 0.78)]


def cliff_random(variant):
    """每一種崖壁段自己的亂數源：先取雜訊原點，再取裂縫與扶壁的位置。"""
    rnd = random.Random(700 + variant)
    o = Vector((rnd.uniform(0, 60), rnd.uniform(0, 60), rnd.uniform(0, 60)))
    cracks = [(rnd.uniform(-L / 2 + 12, L / 2 - 12), rnd.uniform(3.0, 6.0), rnd.uniform(6, 11)) for _ in range(3)]
    piers = [(rnd.uniform(-L / 2 + 16, L / 2 - 16), rnd.uniform(12, 20), rnd.uniform(4, 8)) for _ in range(2)]
    return o, cracks, piers


def cliff_column(x, variant):
    """算出橫向位置 x 處的崖壁斷面，回傳由下往上的 [(高度, 朝路的凸出量)] 節點。

    每一階的厚度、退縮深度、外緣崩圓的程度、立面是外凸還是內凹，都由沿著 x 走的平滑雜訊決定，
    另外還有一條「崩塌帶」會把整疊岩階整個往內啃掉一塊。相鄰的斷面因為共用同一組平滑雜訊，
    接起來還是連續的岩面，但整排看過去每一階的高低深淺都不一樣，不會像一層層等高的方塊疊起來。
    """
    key, hs, ds, brk = CLIFF_TWEAK[variant]
    # 碎石坡堆得多高、鋪得多出去都沿著 x 變；坡頂（岩階的趾部）不是一條水平的直線
    pile = 0.46 + 1.06 * (0.5 + 0.5 * (noise.noise(Vector((x / 52.0 + key, 13.0, 6.0))) + 0.45 * noise.noise(Vector((x / 19.0 + key, 15.0, 6.5)))))
    spread = 0.72 + 0.6 * (0.5 + 0.5 * noise.noise(Vector((x / 37.0 + key, 17.0, 7.0))))
    foot = LEDGE_FOOT[0] * H * pile
    nodes = [(t / LEDGE_FOOT[0] * foot, z * spread) for t, z in SCREE_PROFILE]
    y, z = foot, LEDGE_FOOT[1] * spread
    # 崩塌帶：沿著 x 每隔一段就有一處整疊岩階被啃掉，是這面崖壁最破碎的地方
    cut = max(0.0, noise.noise(Vector((x / 44.0 + key, 21.0, 5.0))))
    for k, (h0, d0) in enumerate(LEDGE_STEPS):
        s = x / 34.0 + k * 2.7 + key   # 每一階各走各的雜訊，階與階不會一起起伏
        nh = noise.noise(Vector((s, k * 1.9 + key, 0.0))) + 0.4 * noise.noise(Vector((s * 2.9, k * 3.1 + key, 4.0)))
        nd = noise.noise(Vector((s * 0.76 + 5.0, k * 1.3 + key, 1.0)))
        nb = 0.5 + 0.5 * noise.noise(Vector((s * 1.45 + 11.0, k * 2.6 + key, 2.0)))  # 外緣崩掉多少
        h = max(8.0, h0 * hs * (1.0 + 0.44 * brk * nh))
        d = max(1.6, d0 * ds * (1.0 + 0.72 * brk * nd))
        r = min(h, d) * (0.3 + 0.34 * nb)        # 崩落磨圓的半徑：邊緣不是直角
        nodes.append((y, z))                      # 立面頂端剛要轉成階面的外緣
        nodes.append((y + r * 0.46, z - r * 0.8))  # 崩圓的唇，往上往內收一點
        nodes.append((y + r * 0.46 + h * 0.1, z - d))  # 階面內側，略為往內上傾（碎屑往內積）
        bulge = (0.22 * nb - 0.14) * d            # 立面有的往外凸、有的往內凹
        nodes.append((y + h * 0.6, z - d + bulge))
        y += h
        z -= d + 0.1 * d + 10.0 * brk * cut ** 1.6 * (k + 1) / len(LEDGE_STEPS)
    # 崖頂本身也高低不平，不是一條水平的直線
    rest = max(30.0, H * (0.86 + 0.14 * (0.5 + 0.5 * noise.noise(Vector((x / 61.0 + key, 29.0, 8.0))))) - y)
    lean = 11.0 + 9.0 * (0.5 + 0.5 * noise.noise(Vector((x / 70.0 + key, 7.3, 3.0))))
    for f in TOP_FRACS:
        nodes.append((y + rest * f, z - lean * f - 7.0 * f * f))  # 上段垂直斷崖，崖頂略為內收
    return nodes


def cliff_relief(x, y, variant):
    """岩面本身的起伏：垂直裂縫（往內切）、扶壁（往外凸）、大小兩層凹凸，崖腳再加一層碎石坡的亂度。

    斷面、落石擺位都呼叫這一支，落石才會真的落在岩面上，不會浮空也不會埋進壁裡。
    """
    o, cracks, piers = cliff_random(variant)
    z = 0.0
    up = 0.3 + 0.7 * smooth(0.50, 0.64, y / H)   # 裂縫與扶壁在岩階上淡一點，上段斷崖最明顯
    for cx, w, deep in cracks:
        d = abs(x - cx - 0.06 * y + 2.4 * noise.noise(Vector((y / 26, cx, 0))))
        if d < w:
            z -= (1 - d / w) * deep * up
    for px, w, out in piers:
        d = abs(x - px)
        if d < w:
            z += (1 - d / w) ** 0.7 * out * up
    z += fbm(Vector((x / 46, y / 46, 0)) + o, 3) * 7.5 + fbm(Vector((x / 13, y / 13, 2.5)) + o, 2) * 2.6
    # 崖腳的碎石坡：坡面本身高低不平，趾部的邊緣是一條彎彎曲曲的線，不是直的
    if y < 0.17 * H:
        near_toe = 1 - y / (0.17 * H)
        z += fbm(Vector((x / 26, 3.7, 0)) + o, 3) * 15 * near_toe
        z -= abs(fbm(Vector((x / 9, 8.1, 0)) + o, 2)) * 7 * near_toe
    return z


def cliff_rings(variant, nx=28):
    """整段崖壁的斷面環：每一環是「朝路的那一排點 → 背面兩個角」構成的封閉多邊形。

    同一環上每一個 x 的高度都不一樣（取自該處自己的斷面），所以岩階是一條彎彎曲曲、
    忽厚忽薄的岩棚，不是一條水平的直線。
    """
    cols = [cliff_column(-L / 2 + i * L / nx, variant) for i in range(nx + 1)]
    rings = []
    for j in range(len(cols[0])):
        row = []
        for i in range(nx + 1):
            x = -L / 2 + i * L / nx
            y, z = cols[i][j]
            z += cliff_relief(x, y, variant)
            # 兩端往山體裡收，一段接一段時互相重疊成連續的坡，不會冒出平整的側面
            z = lerp(z, BACK + 16, smooth(0.70, 1.0, abs(x) / (L / 2)) * 0.45)
            row.append((x, y, z))
        row.append((L / 2, row[-1][1], BACK))
        row.append((-L / 2, row[0][1], BACK))
        rings.append(row)
    return rings


def rubble_pile(x, variant, seed):
    """階面上的一堆落石：從上面剝落下來，散在階面上、靠著立面堆著。"""
    rnd = random.Random(seed)
    k = rnd.randrange(len(LEDGE_STEPS))
    base = SCREE_ROWS - 1 + k * STEP_NODES
    for _ in range(rnd.randint(2, 4)):
        f = rnd.uniform(0.25, 0.9)           # 落在階面上的哪裡：0 是外緣、1 是貼著立面
        sx = x + rnd.uniform(-5.0, 5.0)
        r = rnd.uniform(1.3, 3.4)
        nodes = cliff_column(sx, variant)
        lip = nodes[base + 1]                # 階面外緣（崩圓的唇）
        inner = nodes[base + 2]              # 階面內側
        y = lerp(lip[0], inner[0], f) + r * 0.34
        z = lerp(lip[1], inner[1], f) + cliff_relief(sx, y, variant)
        boulder((sx, y, z), r, rnd.randrange(1 << 20), "ledge", squash=0.66, lat=4, lon=6)


def cliff(variant):
    """一段可以沿路重複的崖壁：上半垂直斷崖、下半破碎的岩階、崖腳 35 度碎石坡。
    三段分成三個材質鍵（scree、ledge、rock），共用邊界環，接起來沒有縫。"""
    rings = cliff_rings(variant)
    add("scree", WHITE, c.loft_rings("scree", rings[:SCREE_ROWS], 0))
    add("ledge", WHITE, c.loft_rings("ledge", rings[SCREE_ROWS - 1:LEDGE_ROWS], 0))
    add("rock", WHITE, c.loft_rings("face", rings[LEDGE_ROWS - 1:], 0))
    rnd = random.Random(760 + variant)
    # 階面上的落石堆
    for k in range(6):
        rubble_pile(rnd.uniform(-L / 2 * 0.8, L / 2 * 0.8), variant, 1300 + variant * 40 + k)
    # 崖腳散落的落石：從岩階剝下來、滾到碎石坡上
    for k in range(5):
        x = rnd.uniform(-L / 2 * 0.62, L / 2 * 0.62)
        nodes = cliff_column(x, variant)
        i = rnd.randrange(len(SCREE_PROFILE) - 1)
        a, b = nodes[i], nodes[i + 1]
        f = rnd.random()
        r = rnd.uniform(2.2, 5.5)
        y = lerp(a[0], b[0], f)
        # 半埋在碎石坡裡，不會浮在坡面上
        boulder((x, y - r * 0.35, lerp(a[1], b[1], f) + cliff_relief(x, y, variant) - r * 0.45), r, 900 + variant * 20 + k, "scree")


def boulder(pos, r, seed, key="rock", squash=0.78, lat=5, lon=8):
    """一塊崩落的石頭：稜角被磨過，輪廓是不規則的。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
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
