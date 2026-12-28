"""海灣環道的海岸地景：長滿樹的海岬、遠處的小島、沙灘上的礁石與漂流木。

造型參照海灘日出的實景全景照片（只看比例與構造，沒有放進專案）：
  - 海岬是一座低矮的土丘，腳下一圈被浪打過的深褐色岩岸，上半部整片覆蓋濃密的灌木，
    輪廓毛毛躁躁、高低不一，頂上冒出幾棵剪影很細的棕櫚。
  - 遠處的小島同一個做法但更矮更小，遊戲端越遠的一層染得越偏藍。
  - 沙灘與水線附近有一群群深褐色的礁石，表面粗糙、半埋在沙裡。
  - 潮線上躺著曬白的漂流木，樹皮剝光、根部開岔。

座標與遊戲一致：y 向上，y = 0 是海平面，所以每個模型的腳都往下延伸一段，不會露出水面下的破口。
材質鍵 rock（岩岸與礁石）由遊戲端（bay-scape.js）貼海岸岩石的照片材質，所以這裡一律白色、只烘遮蔽；
canopy（樹冠灌木）與 wood（漂流木、棕櫚幹）用頂點色。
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
# 海岬與小島的名目尺寸：半徑 100、水面以上高 100（遊戲端 bay-scape.js 的 ISLE_R／ISLE_H 和這裡一致）
ISLE_R = 100.0
ISLE_H = 100.0
# 樹冠：逆光下偏橄欖灰綠，順光亮一點；遊戲端再依距離染藍
CANOPY = [0x4E6834, 0x465E2E, 0x5C7640, 0x3A4E26, 0x546E3A, 0x415628, 0x667E46, 0x334420]
DRIFT = 0xB6AC9C  # 曬白的漂流木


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


def blob(pos, r, seed, key, color, squash=0.72, lat=4, lon=8):
    """一團有稜有角的橢球：樹冠的一叢，或是一塊礁石。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
    rings = []
    for i in range(1, lat):
        phi = i / lat * math.pi
        ring = []
        for j in range(lon):
            th = j / lon * TAU
            d = Vector((math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)))
            k = 1 + 0.42 * noise.noise(d * 1.5 + o) + 0.2 * noise.noise(d * 3.4 + o) + 0.1 * noise.noise(d * 7.1 + o)
            ring.append((pos[0] + d.x * r * k, pos[1] + d.y * r * k * squash, pos[2] + d.z * r * k))
        rings.append(ring)
    add(key, color, c.loft_rings("blob", rings, 0))


# ---------- 海岬／小島 ----------

# （高度比例, 半徑比例）：水面下往外攤開的礁盤、水線上一圈被浪打出的矮岩岸、
# 再來是一段土坡，頂上是圓而不平的丘頂
MOUND_PROFILE = [
    (-0.30, 1.46), (-0.12, 1.22),   # 水面下的礁盤
    (0.00, 1.08), (0.06, 1.02),     # 水線上的矮岩岸（浪打的那一圈）
    (0.14, 0.97), (0.30, 0.88),
    (0.52, 0.74), (0.72, 0.56),
    (0.88, 0.36), (1.00, 0.0),
]
ROCK_TOP = 0.1  # 這個高度以下是岩岸，以上是長草的土坡


def mound(radius, height, seed, segments=22, ragged=0.22):
    """一座海岬／小島的本體：平面輪廓不規則，腳下是岩岸、上半部是土坡。
    回傳每一環的點，樹冠要靠它找落點。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 40), rnd.uniform(0, 40), rnd.uniform(0, 40)))
    outline = []
    for j in range(segments):
        a = j / segments * TAU
        d = Vector((math.cos(a), math.sin(a), 0))
        outline.append(1 + ragged * noise.noise(d * 1.2 + o) + 0.09 * noise.noise(d * 3.1 + o))
    rings = []
    for t, rf in MOUND_PROFILE:
        ring = []
        for j in range(segments):
            a = j / segments * TAU
            d = Vector((math.cos(a), math.sin(a), 0))
            # 岩岸上被浪刻出的凹槽，土坡上是比較柔和的起伏
            rough = 1 + 0.07 * noise.noise(d * 4.2 + Vector((0, 0, t * 3)) + o) * (1 - smooth(0.2, 0.6, t))
            rough += 0.045 * noise.noise(d * 1.8 + Vector((0, 0, t * 1.4)) + o)
            r = radius * rf * outline[j] * rough
            ring.append((math.cos(a) * r, height * t, math.sin(a) * r))
        rings.append(ring)
    # 岩岸與土坡分成兩個材質鍵，共用交界的那一環，接起來沒有縫
    cut = next(i for i, (t, _) in enumerate(MOUND_PROFILE) if t >= ROCK_TOP)
    add("rock", WHITE, c.loft_rings("shore", rings[: cut + 1], 0))
    add("canopy", 0x3E5130, c.loft_rings("slope", rings[cut:], 0))
    return rings


def scatter_canopy(rings, height, seed, count, size, cover=0.12):
    """把一叢叢灌木鋪滿土坡：在本體的環與環之間內插出落點，每一叢半埋進坡面，
    越往上越密、越靠邊緣的越小，剪影才會毛毛的、不是一顆光滑的球。"""
    rnd = random.Random(seed)
    # 哪幾環算是長草的坡（含交界的那一環）
    levels = [i for i, (t, _) in enumerate(MOUND_PROFILE) if t >= cover]
    lo = levels[0]
    for k in range(count):
        # 偏向上半部：越高越密
        f = rnd.random() ** 0.88 * (len(MOUND_PROFILE) - 1 - lo)
        i = lo + int(f)
        fi = f - int(f)
        ring = rings[i]
        nxt = rings[min(i + 1, len(rings) - 1)]
        j = rnd.randrange(len(ring))
        fj = rnd.random()
        def at(n):
            a = n[j]
            b = n[(j + 1) % len(n)]
            return [lerp(a[m], b[m], fj) for m in range(3)]
        p0, p1 = at(ring), at(nxt)
        x, y, z = (lerp(p0[m], p1[m], fi) for m in range(3))
        t = lerp(MOUND_PROFILE[i][0], MOUND_PROFILE[min(i + 1, len(MOUND_PROFILE) - 1)][0], fi)
        out = 1 + rnd.uniform(-0.05, 0.11)
        r = size * (0.62 + 0.62 * t) * rnd.uniform(0.6, 1.32)
        blob((x * out, y + r * 0.3, z * out), r, seed * 31 + k, "canopy",
             CANOPY[k % len(CANOPY)], squash=rnd.uniform(0.72, 1.0), lat=4, lon=6)
    # 丘頂再壓一叢大的，剪影才不會凹下去
    blob((0, height - size * 0.6, 0), size * 2.4, seed * 31 + 999, "canopy", CANOPY[1], squash=0.5)


def palm(x, z, base, h, seed):
    """一棵剪影很細的棕櫚：樹幹微彎，頂上一圈往下垂的葉子。"""
    rnd = random.Random(seed)
    lean = Vector((rnd.uniform(-0.1, 0.1), 0, rnd.uniform(-0.1, 0.1)))
    rings = []
    for i in range(5):
        t = i / 4
        r = lerp(1.5, 0.75, t) * (1 + 0.08 * math.sin(t * 9))
        cx = x + lean.x * h * t * t
        cz = z + lean.z * h * t * t
        rings.append([(cx + math.cos(j / 6 * TAU) * r, base + h * t, cz + math.sin(j / 6 * TAU) * r) for j in range(6)])
    add("wood", 0x7A6248, c.loft_rings("palmtrunk", rings, 0))
    top = Vector((x + lean.x * h, base + h, z + lean.z * h))
    leaf = CANOPY[rnd.randrange(len(CANOPY))]
    for k in range(7):
        a = k / 7 * TAU + rnd.uniform(-0.2, 0.2)
        span = h * rnd.uniform(0.42, 0.58)
        drop = span * rnd.uniform(0.45, 0.8)
        d = Vector((math.cos(a), 0, math.sin(a)))
        side = Vector((-d.z, 0, d.x))
        # 葉子是一條由寬變窄、尾端垂下去的扁片
        rings = []
        for i in range(4):
            t = i / 3
            w = lerp(0.8, 3.4, math.sin(t * math.pi) ** 0.6) * (1 - 0.3 * t)
            at = top + d * (span * t) + Vector((0, -drop * t * t + h * 0.03, 0))
            rings.append([
                (at.x + side.x * w, at.y + 0.35, at.z + side.z * w),
                (at.x + side.x * w, at.y - 0.35, at.z + side.z * w),
                (at.x - side.x * w, at.y - 0.35, at.z - side.z * w),
                (at.x - side.x * w, at.y + 0.35, at.z - side.z * w),
            ])
        add("canopy", leaf, c.loft_rings("frond", rings, 0))


def headland(variant):
    """長滿樹的海岬：名目半徑 100、水面以上高 100，遊戲端照離路多遠縮放。"""
    # 三種都是名目半徑 100、水面以上高 100（遊戲端照離岸多遠縮放），差在輪廓的亂度與棕櫚棵數
    plan = [
        (0.26, 5),   # 輪廓比較圓
        (0.34, 4),   # 輪廓拖得比較長，像伸出去的岬角
        (0.18, 6),   # 輪廓比較規整，樹比較多
    ][variant]
    radius, height = ISLE_R, ISLE_H
    ragged, palms = plan
    seed = 310 + variant * 7
    rings = mound(radius, height, seed, ragged=ragged)
    scatter_canopy(rings, height, seed, count=330, size=radius * 0.05)
    rnd = random.Random(seed + 1)
    for k in range(palms):
        a = rnd.uniform(0, TAU)
        d = rnd.uniform(0.1, 0.46)
        x = math.cos(a) * radius * d
        z = math.sin(a) * radius * d
        t = sample([(p[1] * radius, p[0] * height) for p in reversed(MOUND_PROFILE)], math.hypot(x, z))
        palm(x, z, t - 2, height * rnd.uniform(0.34, 0.5), seed * 13 + k)
    # 岬角腳下被浪打落的大石
    for k in range(5):
        a = rnd.uniform(0, TAU)
        d = radius * rnd.uniform(1.0, 1.28)
        blob((math.cos(a) * d, rnd.uniform(-3, 3), math.sin(a) * d), radius * rnd.uniform(0.05, 0.1),
             seed * 17 + k, "rock", WHITE, squash=0.62)


def islet(variant):
    """遠處的小島：同一套做法，面數少三分之二，沒有棕櫚（太遠看不到）。
    名目尺寸和海岬一樣是半徑 100、高 100，遊戲端照距離縮放；手機畫質也拿它當海岬用。"""
    radius, height = ISLE_R, ISLE_H
    ragged = [0.3, 0.18, 0.36][variant]
    seed = 360 + variant * 7
    rings = mound(radius, height, seed, segments=16, ragged=ragged)
    scatter_canopy(rings, height, seed, count=110, size=radius * 0.08, cover=0.14)


# ---------- 沙灘上的礁石 ----------

def reef(variant):
    """一群半埋在沙裡的礁石：名目半徑 20，一大塊帶幾塊小的，整群略呈長條狀（順著潮水）。"""
    seed = 420 + variant * 5
    rnd = random.Random(seed)
    plan = [
        [(0, 0, 11, 0.62), (16, 5, 6.5, 0.5), (-14, -4, 5.5, 0.72), (8, -13, 3.6, 0.6), (-20, 9, 3.0, 0.55)],
        [(0, 0, 8.5, 0.8), (12, -7, 7.5, 0.56), (-11, 6, 6.0, 0.68), (21, 6, 3.4, 0.5)],
        [(0, 0, 13, 0.5), (-17, 3, 4.6, 0.66), (14, 9, 4.0, 0.6), (5, -15, 3.2, 0.7), (-8, -12, 2.6, 0.5), (22, -4, 2.2, 0.6)],
    ][variant]
    for k, (x, z, r, squash) in enumerate(plan):
        # 半埋：中心壓到地面以下，露出來的是上半截
        blob((x, -r * squash * rnd.uniform(0.3, 0.5), z), r, seed * 11 + k, "rock", WHITE, squash=squash, lat=4, lon=9)


# ---------- 漂流木 ----------

def driftwood(variant):
    """曬白的漂流木：主幹微彎、一頭粗一頭細，根部開岔，旁邊躺一兩段斷枝。"""
    seed = 460 + variant * 3
    rnd = random.Random(seed)
    length, thick = [(34, 2.6), (24, 3.4)][variant]
    bend = rnd.uniform(0.1, 0.22)
    rings = []
    for i in range(7):
        t = i / 6
        r = thick * lerp(1.0, 0.42, t) * (1 + 0.14 * math.sin(t * 11 + variant))
        y = thick * 0.55 + bend * length * (t - 0.5) ** 2 - bend * length * 0.25
        x = (t - 0.5) * length
        rings.append([(x + math.cos(j / 7 * TAU) * r * 0.25, y + math.cos(j / 7 * TAU) * r,
                       math.sin(j / 7 * TAU) * r + 0.1 * length * (t - 0.5) * bend) for j in range(7)])
    add("wood", DRIFT, c.loft_rings("log", rings, 0))
    # 粗的那一頭開岔的樹根
    for k in range(3):
        a = rnd.uniform(0.5, 2.6) + k * 1.9
        end = Vector((-length / 2 - rnd.uniform(3, 7), thick * rnd.uniform(0.5, 1.4), math.sin(a) * thick * 2.4))
        start = Vector((-length / 2 + 1, thick * 0.6, 0))
        add("wood", DRIFT, c.capsule("root", start, end, thick * rnd.uniform(0.2, 0.34), 0, 5))
    # 斷掉的枝幹，散在旁邊
    for k in range(2):
        a = rnd.uniform(0, TAU)
        at = Vector((rnd.uniform(-length * 0.3, length * 0.5), thick * 0.3, rnd.uniform(-thick * 4, thick * 4)))
        add("wood", DRIFT, c.capsule("branch", at,
                                     at + Vector((math.cos(a), rnd.uniform(0, 0.3), math.sin(a))) * rnd.uniform(5, 11),
                                     thick * rnd.uniform(0.18, 0.3), 0, 5))


MODELS = {
    "headland-a": lambda: headland(0), "headland-b": lambda: headland(1), "headland-c": lambda: headland(2),
    "islet-a": lambda: islet(0), "islet-b": lambda: islet(1), "islet-c": lambda: islet(2),
    "reef-a": lambda: reef(0), "reef-b": lambda: reef(1), "reef-c": lambda: reef(2),
    "driftwood-a": lambda: driftwood(0), "driftwood-b": lambda: driftwood(1),
}

# 全部都會沿岸大量複製，一律用省面模式
sc.run(MODELS, lambda name: True)
