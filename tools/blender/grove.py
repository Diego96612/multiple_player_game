"""森林S彎的林地：蕨類、倒木兩款、長苔石頭兩款、溪邊墊腳石兩款。

針葉樹、闊葉樹、灌木改用遊戲端 plants.js 既有的卡片式植物（跟遊戲裡其他地圖同一套：真正的小葉簇卡片，
alpha 裁切、貼 Canvas 畫的葉子剪影，樹幹另外貼 Poly Haven 的照片材質），不是這支腳本的低面數多面體
疙瘩——疙瘩拿來做樹冠會變成一塊塊有稜角的石頭感，不是真的葉子。這支腳本只負責本來就該是「渾圓石塊」
「一截木頭」的東西：
  - 蕨類是林下的矮叢，從地面放射出去的彎葉。
  - 倒木、長苔石頭鋪在林地上，溪邊另外有墊腳石——這幾樣低面數沒關係，因為它們本來就是圓潤的石頭、
    粗糙的木頭，不需要銳利的稜角，`blob()` 用了夠多段數加兩層噪聲，表面是連續的起伏而不是切面。

座標與遊戲一致：y 向上，原點在根部（倒木）或底部中心（石頭）。模型名目高度／半徑都是 100，
遊戲端（forest-scape.js）依實際大小縮放，所以這裡的比例要抓對。
材質鍵只用 bark（倒木本體）、smooth（苔蘚塊）、rock（石頭本體），顏色只把遮蔽烘進去，
照片材質（樹皮、卵石、苔蘚）在遊戲端另外用三向投影疊上去（見 photo-triplanar.js）。
"""
import math
import os
import random
import sys

from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import add, shade, tube  # noqa: E402
import common as c  # noqa: E402

TAU = math.tau
GOLDEN = 2.39996  # 黃金角：一圈一圈排東西不會對齊成放射狀的條紋

DEAD_BARK = 0x6F675C
SHRUB_LEAF = (0x3D5A30, 0x34502A, 0x466538, 0x3A552E)
MOSS = (0x5A6E3E, 0x4F6235, 0x637A47, 0x45582E)
ROCK = (0x8A8578, 0x7D796D, 0x938E80, 0x716D62)


def jit(rnd, k):
    return rnd.uniform(-k, k)


def bend(start, direction, length, segs, rnd, up=0.08, droop=0.0, wob=0.22):
    """一條折線：起點、方向出發，每段方向都加一點隨機擾動與下垂。"""
    pts = [Vector(start)]
    d = Vector(direction).normalized()
    p = Vector(start)
    for i in range(segs):
        k = (i + 1) / segs
        d = (d + Vector((jit(rnd, wob), up - droop * k + jit(rnd, wob * 0.6), jit(rnd, wob)))).normalized()
        p = p + d * (length / segs)
        pts.append(p.copy())
    return pts


def blob(key, color, center, r, seed, squash=1.0, spikes=0.18, seg=(9, 13)):
    """一塊圓潤的疙瘩：噪聲變形的球，壓扁成需要的比例（苔蘚塊、石頭都靠這個）。段數夠多、
    noise 振幅壓低，表面是連續起伏的圓石感，不會看起來像切面明顯的低面數多面體。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 60), rnd.uniform(0, 60), rnd.uniform(0, 60)))
    lat, lon = seg
    rings = []
    for i in range(1, lat):
        phi = i / lat * math.pi
        ring = []
        for j in range(lon):
            th = j / lon * TAU
            d = Vector((math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)))
            k = 1 + spikes * noise.noise(d * 1.6 + o) + spikes * 0.45 * noise.noise(d * 3.6 + o) + spikes * 0.22 * noise.noise(d * 7.5 + o)
            ring.append((center[0] + d.x * r * k, center[1] + d.y * r * k * squash, center[2] + d.z * r * k))
        rings.append(ring)
    add(key, color, c.loft_rings("blob", rings, 0))


def fern():
    """蕨類：從地面一點放射出去的彎葉，薄薄一片片朝外垂、尾端下垂。"""
    rnd = random.Random(910)
    H = 100.0
    fronds = 12
    for i in range(fronds):
        az = i * GOLDEN
        el = math.radians(12 + rnd.uniform(0, 16))
        dir3 = Vector((math.cos(az) * math.cos(el), math.sin(el), math.sin(az) * math.cos(el)))
        length = H * rnd.uniform(0.68, 0.98)
        pts = bend((0, 3, 0), dir3, length, 4, random.Random(911 + i), up=-0.1, droop=0.5, wob=0.1)
        radii = [max(0.35, 2.3 * (1 - t / (len(pts) - 1)) ** 0.7) for t in range(len(pts))]
        for k in range(len(pts) - 1):
            tube("smooth", shade(SHRUB_LEAF[i % len(SHRUB_LEAF)], 0.8 + 0.3 * k / len(pts)), pts[k:k + 2], (radii[k] + radii[k + 1]) / 2, seg=4, taper=None)


# ---------- 倒木、長苔石頭、墊腳石 ----------

def deadlog(variant):
    """一根倒在地上的枯木：粗細不均、微彎，斷口參差，上面蓋幾塊苔。"""
    rnd = random.Random(960 + variant * 33)
    length = 100.0
    bendY = 6 if variant == 0 else 10
    pts = [(i / 6 * length, math.sin(i / 6 * math.pi) * bendY * 0.3, jit(rnd, 3) * (i / 6)) for i in range(7)]
    r0 = 7.5 if variant == 0 else 6.0
    tube("bark", DEAD_BARK, pts[:4], r0, seg=8, taper=0.9)
    tube("bark", shade(DEAD_BARK, 0.9), pts[3:], r0 * 0.9, seg=7, taper=0.55 if variant == 0 else 0.3)
    # 斷裂的一端：幾根參差的木刺
    tip = Vector(pts[-1])
    for i in range(5):
        a = i * 1.3
        shard = Vector((math.cos(a) * r0 * 0.3, rnd.uniform(2, 9), math.sin(a) * r0 * 0.3))
        tube("bark", shade(DEAD_BARK, 0.7), [tip, tip + shard], 1.1, seg=3, taper=0.2)
    # 苔蘚：沿著上緣鋪幾塊
    for i in range(7):
        t = (i + 0.5) / 7
        idx = min(5, int(t * 6))
        p = Vector(pts[idx]).lerp(Vector(pts[min(6, idx + 1)]), (t * 6) % 1)
        blob("smooth", rnd.choice(MOSS), (p.x, p.y + r0 * 0.78, p.z), r0 * rnd.uniform(0.5, 0.85), 970 + variant * 20 + i, squash=0.42, spikes=0.2, seg=(6, 8))


def moss_rock(variant, squash=0.74):
    """一塊長苔的圓石：噪聲變形的石塊，渾圓有細節（段數夠多、噪聲振幅壓低），頂面蓋著不規則的苔蘚塊。"""
    rnd = random.Random(1040 + variant * 27)
    r = 100.0
    blob("rock", rnd.choice(ROCK), (0, r * squash * 0.5, 0), r * 0.5, 1041 + variant, squash=squash, spikes=0.16, seg=(10, 15))
    for i in range(4 + variant):
        a = rnd.uniform(0, TAU)
        d = r * rnd.uniform(0, 0.3)
        y = r * squash * rnd.uniform(0.55, 0.92)
        blob("smooth", rnd.choice(MOSS), (math.cos(a) * d, y, math.sin(a) * d), r * rnd.uniform(0.18, 0.32), 1080 + variant * 11 + i, squash=0.4, spikes=0.22, seg=(6, 8))


def stepping_stone(variant):
    """溪邊墊腳石：頂面比較平、可以踩的扁石頭，邊緣不規則、渾圓，只有邊角沾一點苔。"""
    rnd = random.Random(1140 + variant * 19)
    r = 100.0
    squash = 0.3 if variant == 0 else 0.24
    blob("rock", rnd.choice(ROCK), (0, r * squash * 0.5, 0), r * 0.5, 1141 + variant, squash=squash, spikes=0.13, seg=(10, 16))
    for i in range(3):
        a = rnd.uniform(0, TAU)
        d = r * rnd.uniform(0.3, 0.46)
        blob("smooth", rnd.choice(MOSS), (math.cos(a) * d, r * squash * 0.86, math.sin(a) * d), r * rnd.uniform(0.1, 0.16), 1170 + variant * 7 + i, squash=0.3, spikes=0.2, seg=(5, 6))


MODELS = {
    "fern": fern,
    "deadlog-a": lambda: deadlog(0), "deadlog-b": lambda: deadlog(1),
    "mossrock-a": lambda: moss_rock(0), "mossrock-b": lambda: moss_rock(1, squash=0.62),
    "stone-a": lambda: stepping_stone(0), "stone-b": lambda: stepping_stone(1),
}

# 全部都會大量複製，一律用省面模式
sc.run(MODELS, lambda name: True)
