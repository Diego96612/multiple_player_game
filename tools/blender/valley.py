"""裂谷峭壁的模組：礦場（坑口、棧台木架、鐵軌、卸礦平台、井架、礦車）、營地（帆布帳、營火、長椅、獨木舟、雜物）、吊橋（原木塔、橋板）、天然砂岩拱。

造型參考礦坑口、木棧台、鄉間吊橋、帆布營帳和沙漠天然岩拱的實景照片（只看比例與構造，沒有放進專案）。
尺寸與方位對齊 public/games/kart/valley.js 的程式版：y 向上、正面朝 +z；會沿路複製的模組（鐵軌、木架、橋板）沿本地 x 延伸。
"""
import math
import os
import random
import sys

from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import add, box, cyl, lathe, shade, tube  # noqa: E402
import common as c  # noqa: E402

TAU = math.tau
OAK, PINE, GREY = 0x6B4C34, 0x7A5A3E, 0x8A7A66  # 舊原木、新一點的松木、曬到灰白的木頭
RUST, DARK_RUST, IRON = 0x8A4A2E, 0x5A3426, 0x3A302A
CANVAS = 0xD8C9A4


# ---------- 共用零件 ----------

def log(a, b, r, seed, color=OAK, seg=7, key="wood", knots=True):
    """不規則的原木：粗細不一、微微彎，兩端切口；回傳物件。"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    d = b - a
    n = max(2, min(8, int(d.length / 6) + 1))
    bend = d.orthogonal().normalized() * rnd.uniform(-0.04, 0.04) * d.length
    taper = rnd.uniform(0.82, 0.95)
    pts, radii = [], []
    for i in range(n + 1):
        t = i / n
        pts.append(a + d * t + bend * math.sin(t * math.pi))
        radii.append(r * (1 - (1 - taper) * t) * (1 + rnd.uniform(-0.06, 0.06)))
    u0 = d.normalized().orthogonal().normalized()
    rings = []
    for i, p in enumerate(pts):
        dd = d.normalized()
        u = (u0 - dd * u0.dot(dd)).normalized()
        v = dd.cross(u)
        ring = []
        for j in range(seg):
            k = radii[i] * (1 + 0.07 * math.sin(j * 2.3 + seed))
            ring.append(p + (u * math.cos(j / seg * TAU) + v * math.sin(j / seg * TAU)) * k)
        rings.append(ring)
    return add(key, shade(color, rnd.uniform(0.88, 1.08)), c.loft_rings("log", rings, 0))


def plank(size, pos, yaw=0.0, color=PINE, seed=0, roll=0.0, pitch=0.0, key="wood"):
    rnd = random.Random(seed)
    w, h, d = size
    return box(key, shade(color, rnd.uniform(0.82, 1.1)), (w * rnd.uniform(0.96, 1.0), h, d), pos, (pitch + rnd.uniform(-0.02, 0.02), yaw + rnd.uniform(-0.02, 0.02), roll + rnd.uniform(-0.025, 0.025)))


def lash(p, r, axis="y", color=0xB8A078, turns=3):
    """在接頭纏幾圈繩子。"""
    p = Vector(p)
    for k in range(turns):
        off = Vector((0, (k - (turns - 1) / 2) * 0.55, 0)) if axis == "y" else Vector(((k - (turns - 1) / 2) * 0.55, 0, 0))
        rot = None if axis == "y" else (0, 0, math.pi / 2)
        add("smooth", color, c.cylinder("lash", r + 0.32, r + 0.32, 0.45, tuple(p + off), rot, 0, 8))


def rock(pos, r, seed, color=0xB07050, key="rock", squash=0.7, lat=6, lon=9):
    """一塊不規則的石頭：球面放樣後用雜訊推出稜角。"""
    rnd = random.Random(seed)
    o = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
    rings = []
    for i in range(1, lat):
        phi = i / lat * math.pi
        ring = []
        for j in range(lon):
            th = j / lon * TAU
            dirv = Vector((math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)))
            k = 1 + 0.32 * noise.noise(dirv * 1.4 + o) + 0.12 * noise.noise(dirv * 3.1 + o)
            ring.append(Vector(pos) + Vector((dirv.x * r * k, dirv.y * r * k * squash, dirv.z * r * k * rnd.uniform(0.95, 1.05))))
        rings.append(ring)
    return add(key, shade(color, rnd.uniform(0.85, 1.1)), c.loft_rings("rock", rings, 0))


def sheet(key, color, grid, thick):
    """一片有厚度的布或鐵皮：grid 是一列列的點，沿法線往內長厚度。"""
    rows, cols = len(grid), len(grid[0])
    top = [Vector(p) for row in grid for p in row]
    nor = []
    for i in range(rows):
        for j in range(cols):
            a = Vector(grid[min(i + 1, rows - 1)][j]) - Vector(grid[max(i - 1, 0)][j])
            b = Vector(grid[i][min(j + 1, cols - 1)]) - Vector(grid[i][max(j - 1, 0)])
            n = a.cross(b)
            nor.append(n.normalized() if n.length > 1e-6 else Vector((0, 1, 0)))
    bottom = [p - n * thick for p, n in zip(top, nor)]
    verts = top + bottom
    m = rows * cols
    faces = []
    idx = lambda i, j: i * cols + j
    for i in range(rows - 1):
        for j in range(cols - 1):
            faces.append([idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)])
            faces.append([m + idx(i, j), m + idx(i + 1, j), m + idx(i + 1, j + 1), m + idx(i, j + 1)])
    edge = [idx(0, j) for j in range(cols)] + [idx(i, cols - 1) for i in range(1, rows)] + [idx(rows - 1, j) for j in range(cols - 2, -1, -1)] + [idx(i, 0) for i in range(rows - 2, 0, -1)]
    for k in range(len(edge)):
        a, b = edge[k], edge[(k + 1) % len(edge)]
        faces.append([a, m + a, m + b, b])
    return add(key, color, c.make("sheet", verts, faces, 0))


def rod(key, color, a, b, r, seg=6):
    return tube(key, color, [a, b], r, seg)


# ---------- 礦場 ----------

def mine_portal():
    """坑口：兩根粗原木立柱、頂樑和楔木，頂上壓一排橫木，兩旁碎石坡，坑內幾架越來越暗的支架和一盞掛燈。原點在坑口地面中心，正面朝 +z。"""
    # 坑道內襯：兩側、頂上和盡頭都是暗色，從門框看進去是一條黑的坑道，不會透出後面的岩壁
    add("smooth", 0x060404, c.box("hole", (36, 36, 2), (0, 17, -31.5), None, 0))
    for s in (-1, 1):
        add("smooth", 0x120D0A, c.box("wall", (1, 36, 32), (s * 17.6, 17, -15.5), None, 0))
    add("smooth", 0x120D0A, c.box("roof", (36, 1, 32), (0, 35.2, -15.5), None, 0))
    for k, z in enumerate((-4, -11, -18, -25)):
        dark = 0.85 - k * 0.2
        col = shade(OAK, max(0.18, dark))
        for s in (-1, 1):
            log((s * 14.5, -1, z), (s * 13.5, 31, z), 1.8 - k * 0.1, 40 + k * 2 + s, col)
        log((-16, 31.5, z), (16, 31.5, z), 1.9, 50 + k, col)
        for j in range(5):  # 頂上的背板
            plank((5.6, 0.8, 7), (-12 + j * 6, 33.3, z), 0, shade(PINE, max(0.2, dark)), 60 + k * 9 + j)
        for s in (-1, 1):  # 兩側擋土板
            for j in range(4):
                plank((0.8, 6.5, 7), (s * 15.8, j * 7.6, z), 0, shade(GREY, max(0.18, dark * 0.9)), 90 + k * 9 + j + s)
    # 洞內地面和延伸進去的軌道
    box("smooth", 0x2A1E16, (34, 0.6, 33), (0, -0.4, -15.5))
    for z in (-3.2, 3.2):  # 伸進坑道的鐵軌，越裡面越暗
        box("metal", 0x3A2A22, (0.9, 1.2, 30), (z, 0.2, -15))
    for k in range(5):
        box("wood", shade(0x5E4A38, 0.7 - k * 0.12), (11, 1, 2.4), (0, -0.1, -3 - k * 6))
    # 正面框架：粗立柱略往內斜（梯形框架）
    for s in (-1, 1):
        log((s * 18, -2, 1), (s * 16.2, 34, 1), 2.6, 3 + s, OAK)
        box("stone", 0x8A7A6A, (6.4, 3, 6.4), (s * 17.8, -1.5, 1), None, 0.4)  # 柱腳石
        # 楔木：頂樑和立柱之間打進去的木楔
        box("wood", shade(PINE, 1.15), (3.4, 1.6, 4.6), (s * 15.4, 33.8, 1), (0, 0, s * 0.25))
        # 斜撐
        log((s * 16.8, 22, 2.2), (s * 9, 34.5, 2.2), 1.1, 20 + s, GREY)
    log((-25, 36.4, 1), (25, 35.8, 1), 2.9, 7, shade(OAK, 0.92))
    for s in (-1, 1):  # 頂樑兩端的鐵扣和螺栓
        cyl("metal", RUST, 3.2, 3.2, 1.2, (s * 17, 35.8, 1), 10, (math.pi / 2, 0, 0))
        cyl("metal", IRON, 0.6, 0.6, 7, (s * 17, 36.4, -2.2), 6, (math.pi / 2, 0, 0))
    # 頂上壓一排橫木，伸出前面
    rnd = random.Random(11)
    for j in range(9):
        x = -21 + j * 5.2 + rnd.uniform(-0.4, 0.4)
        log((x, 39.6 + rnd.uniform(-0.3, 0.3), 6 + rnd.uniform(-1.5, 1.5)), (x + rnd.uniform(-1, 1), 39.2, -14), 1.5, 100 + j, rnd.choice((OAK, PINE, GREY)))
    # 掛燈：從頂樑垂下一根鉤子
    rod("metal", IRON, (6, 34, 3.2), (6, 30.5, 3.2), 0.18, 4)
    cyl("metal", IRON, 0.9, 1.3, 0.6, (6, 30, 3.2), 8)
    cyl("glow", 0xFFC46A, 0.9, 0.9, 2.2, (6, 27.8, 3.2), 8)
    for a in range(4):
        rod("metal", IRON, (6 + math.cos(a * 1.57) * 1.15, 27.5, 3.2 + math.sin(a * 1.57) * 1.15), (6 + math.cos(a * 1.57) * 1.15, 30.1, 3.2 + math.sin(a * 1.57) * 1.15), 0.14, 3)
    cyl("metal", IRON, 1.4, 1.4, 0.5, (6, 27.2, 3.2), 8)
    # 開挖出來的土石坡：坑口兩側、頂上和後方用一整片土石包住，往後一路接進岩壁（遊戲端依高度乘上岩層色）
    def top(x, z):
        base = 45 + max(0.0, -z - 1) * 0.32
        side = 1 - smooth(20, 40, abs(x))
        front = 1 - smooth(-2, 14, z)
        n = fbm(Vector((x / 16, z / 16, 0.5)) + Vector((3.3, 1.1, 0)), 3) * 6 + fbm(Vector((x / 5, z / 5, 2.5)), 2) * 1.5
        return max(-3.0, base * side * front + n * (side * front + 0.15))
    for x0, x1, z0, z1, bottom in ((-42, -19.5, -31.5, 15, -3), (19.5, 42, -31.5, 15, -3), (-42, 42, -60, -31.5, -3), (-19.5, 19.5, -31.5, -0.5, 35.6)):
        earth(x0, x1, z0, z1, top, bottom)
    rnd = random.Random(23)
    for i in range(30):  # 坡上和坡腳的岩塊
        s = -1 if i % 2 else 1
        x = s * rnd.uniform(21, 32)
        z = rnd.uniform(-6, 8)
        r = rnd.uniform(2, 5.5)
        rock((x, top(x, z) - r * 0.3, z), r, 300 + i, shade(0xFFFFFF, rnd.uniform(0.75, 1.0)))
    for i in range(8):
        x = rnd.uniform(-20, 20)
        z = rnd.uniform(-8, -2)
        rock((x, top(x, z) - 1, z), rnd.uniform(2.5, 4.5), 400 + i, shade(0xFFFFFF, rnd.uniform(0.75, 1.0)))
    for i in range(14):  # 坑口前散落的小碎石
        rock((rnd.uniform(-22, 22), 0, rnd.uniform(3, 16)), rnd.uniform(0.6, 1.8), 500 + i, 0xC8B8A8)


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def earth(x0, x1, z0, z1, top, bottom, step=3.0):
    """一塊土石：上面是高度函數，四邊垂直落到 bottom，用來把坑口和岩壁之間填滿。"""
    nx, nz = max(2, int((x1 - x0) / step)), max(2, int((z1 - z0) / step))
    grid = [[(x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz) for j in range(nz + 1)] for i in range(nx + 1)]
    cols = nz + 1
    up = [Vector((x, max(top(x, z), bottom + 0.5), z)) for row in grid for x, z in row]
    down = [Vector((x, bottom, z)) for row in grid for x, z in row]
    m = len(up)
    idx = lambda i, j: i * cols + j
    faces = []
    for i in range(nx):
        for j in range(nz):
            faces.append([idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)])
            faces.append([m + idx(i, j), m + idx(i + 1, j), m + idx(i + 1, j + 1), m + idx(i, j + 1)])
    edge = [idx(0, j) for j in range(cols)] + [idx(i, nz) for i in range(1, nx + 1)] + [idx(nx, j) for j in range(nz - 1, -1, -1)] + [idx(i, 0) for i in range(nx - 1, 0, -1)]
    for k in range(len(edge)):
        a, b = edge[k], edge[(k + 1) % len(edge)]
        faces.append([a, m + a, m + b, b])
    add("rock", 0xFFFFFF, c.make("earth", up + down, faces, 0))


def trestle_top():
    """木棧台木架的頂部：帽樑、短柱頭、角撐。原點在帽樑頂面中心（＝枕木底），木架橫跨本地 z。"""
    box("wood", OAK, (2.8, 2.6, 19), (0, -2.6, 0), None, 0.2)
    for s in (-1, 1):
        box("wood", shade(OAK, 0.95), (2.4, 2.6, 2.4), (0, -5.2, s * 7), None, 0.15)
        log((0, -9, s * 7.2), (0, -2.8, s * 3), 0.7, 70 + s, GREY, 5)
        for x in (-1.6, 1.6):  # 螺栓
            cyl("metal", IRON, 0.35, 0.35, 0.5, (x, -1.4, s * 7), 6, (0, 0, math.pi / 2))
    # 帽樑上的兩根縱樑頭（橋樑本身靠鐵軌模組的枕木）
    for s in (-1, 1):
        box("wood", shade(PINE, 0.9), (6, 1.4, 2.2), (0, -0.2, s * 3.4), None, 0.15)


def trestle_bay():
    """可以往下疊的一節木架（高 12）：兩根立柱、X 形斜撐、底部橫木，接頭用螺栓。原點在這節的頂面中心。"""
    for s in (-1, 1):
        box("wood", OAK, (2.4, 12, 2.4), (0, -12, s * 7), None, 0.15)
    for k, x in enumerate((-1.5, 1.5)):  # 前後兩面各一組 X 斜撐
        for s in (-1, 1):
            a, b = Vector((x, -11, s * 7.5)), Vector((x, -1, -s * 7.5))
            add("wood", shade(GREY, 0.9 + 0.1 * k), c.box("brace", (0.6, (b - a).length, 1.6), tuple((a + b) / 2), (math.atan2(b.z - a.z, b.y - a.y), 0, 0), 0))
        box("wood", shade(PINE, 0.85), (0.7, 1.6, 17), (x, -11.6, 0))
    for s in (-1, 1):
        cyl("metal", IRON, 0.35, 0.35, 4, (0, -6, s * 7), 6, (0, 0, math.pi / 2))


def track_span():
    """一段 12 長的鐵軌：兩根工字軌、兩根枕木、道碴、魚尾板與道釘。原點在枕木底面中心，沿本地 x。"""
    rnd = random.Random(5)
    for k, x in enumerate((-3, 3)):
        plank((2.4, 1.2, 11), (x, 0, 0), 0, shade(0x5E4A38, rnd.uniform(0.85, 1.05)), 600 + k)
    # 道碴：枕木之間壓實的碎石
    for i in range(18):
        rock((rnd.uniform(-6, 6), 0.05, rnd.uniform(-5.2, 5.2)), rnd.uniform(0.5, 0.9), 700 + i, rnd.choice((0x8A7A6A, 0x6E6258, 0x9A8A78)), "stone", 0.55, 4, 6)
    profile = [(-0.75, 0), (0.75, 0), (0.75, 0.18), (0.2, 0.3), (0.2, 0.75), (0.45, 0.85), (0.45, 1.1), (-0.45, 1.1), (-0.45, 0.85), (-0.2, 0.75), (-0.2, 0.3), (-0.75, 0.18)]
    for z in (-3.2, 3.2):
        add("metal", RUST, c.prism("rail", profile, -6.1, 6.1, (0, 1.2, z), (0, -math.pi / 2, 0), 0))
        for s in (-1, 1):  # 魚尾板與螺栓（接頭在這段的尾端）
            box("metal", DARK_RUST, (3, 0.55, 0.25), (6, 1.45, z + s * 0.38))
            for bx in (5, 7):
                cyl("metal", IRON, 0.2, 0.2, 0.3, (bx, 1.72, z + s * 0.58), 6, (math.pi / 2, 0, 0))
        for x in (-3, 3):  # 墊板與道釘
            box("metal", DARK_RUST, (1.8, 0.15, 2.4), (x, 1.2, z))
            for s in (-1, 1):
                box("metal", IRON, (0.3, 0.55, 0.3), (x + s * 0.5, 1.25, z + s * 0.75))
                box("metal", IRON, (0.6, 0.18, 0.55), (x + s * 0.5, 1.78, z + s * 0.6))


def tipple():
    """卸礦平台：板面、木漏斗、斜槽、扶手和一個鐵皮棚。原點在板面底（＝軌道高），軌道從 -x 進來。"""
    rnd = random.Random(31)
    # 主樑與板面
    for z in (-18, -6, 6, 18):
        box("wood", OAK, (36, 2.6, 2.6), (0, -2.6, z), None, 0.2)
    for k in range(9):
        plank((36, 1.3, 4.1), (0, 0, (k - 4) * 4.4), 0, rnd.choice((PINE, OAK, GREY)), 800 + k)
    # 漏斗：倒梯形的木箱，掛在平台尾端下面
    hop = [((-8, -1, -8), (8, -1, -8), (8, -1, 8), (-8, -1, 8)), ((-3, -14, -3), (3, -14, -3), (3, -14, 3), (-3, -14, 3))]
    rings = [[Vector(p) + Vector((10, 0, 0)) for p in r] for r in hop]
    add("wood", shade(OAK, 0.85), c.loft_rings("hopper", rings, 0))
    for j in range(6):  # 漏斗側板的橫條
        t = j / 5
        w = 8 - 5 * t
        y = -1.5 - 12 * t
        for s in (-1, 1):
            box("wood", shade(GREY, 0.95), (2 * w + 1, 0.7, 0.8), (10, y, s * (w + 0.3)))
    for s in (-1, 1):
        for zz in (-1, 1):
            log((10 + s * 8.5, 0, zz * 8.5), (10 + s * 3.4, -15, zz * 3.4), 0.6, 810 + s + zz * 3, IRON, 5, "metal")
    # 漏斗下面的斜槽與閘門
    add("metal", RUST, c.loft_rings("chute", [[Vector((10 + x, y, z)) for x, y, z in ((-2.6, -14, -2.6), (2.6, -14, -2.6), (2.6, -14, 2.6), (-2.6, -14, 2.6))], [Vector((22 + x, y, z)) for x, y, z in ((-2.6, -20, -2.6), (2.6, -20, -2.6), (2.6, -22, 2.6), (-2.6, -22, 2.6))]], 0))
    box("metal", DARK_RUST, (0.5, 5, 6.2), (10, -17, 0))
    rod("metal", IRON, (10, -12, 3.4), (10, -2, 3.4), 0.25, 4)
    # 平台上漏斗口的格柵
    for k in range(6):
        box("metal", IRON, (0.4, 0.5, 15), (4 + k * 2.4, 1.3, 0))
    # 車擋：軌道盡頭的枕木堆
    for k in range(3):
        plank((2.4, 1.4, 11), (-1, 1.3 + k * 1.4, 0), 0, OAK, 830 + k)
    # 扶手：兩側
    for s in (-1, 1):
        for k in range(5):
            x = -16 + k * 8
            box("wood", OAK, (1.4, 10.5, 1.4), (x, 1.3, s * 19))
        box("wood", GREY, (34, 1.2, 1.2), (0, 10.4, s * 19))
        box("wood", GREY, (34, 0.9, 0.9), (0, 5.8, s * 19))
    # 棚子：四根柱子、斜屋頂（鐵皮微微下垂）
    for x in (-16, 0):
        for z in (-18, 18):
            log((x, 1, z), (x, 20 + (x + 16) * 0.2, z), 1.1, 850 + x + z, OAK)
    for z in (-18, 18):
        log((-17.5, 19.5, z), (1.5, 23.5, z), 1.0, 870 + z, OAK)
    grid = []
    for i in range(7):
        t = i / 6
        x = -19 + t * 22
        row = []
        for j in range(11):
            z = -21 + j * 4.2
            sag = math.sin(j / 10 * math.pi) * 0.6 + math.sin(t * math.pi) * 0.3
            row.append((x, 20.8 + t * 4.6 - sag + 0.3 * (j % 2), z))
        grid.append(row)
    sheet("metal", 0x7A6A5C, grid, 0.3)
    for j in range(5):  # 鏽痕：屋頂上一條條較深的鐵皮
        z = -16 + j * 8 + rnd.uniform(-1, 1)
        add("metal", RUST, c.box("rust", (21, 0.15, 2.6), (-8, 23.4 + 0.05, z), (0, 0, math.atan2(4.6, 22)), 0))
    # 平台上的雜物：一堆礦石、鏟子
    for i in range(8):
        rock((rnd.uniform(5, 14), 1.4, rnd.uniform(-6, 6)), rnd.uniform(0.8, 1.6), 890 + i, 0x5A4A40, "stone")


def headframe():
    """小型木造井架：四根往上收的主柱、斜腿、頂上的天輪、爬梯和平台。原點在井口地面中心，鋼索往 -x 斜下去。"""
    H = 46
    for sx in (-1, 1):
        for sz in (-1, 1):
            log((sx * 7, -1, sz * 7), (sx * 3, H, sz * 3), 1.4, 900 + sx * 2 + sz, OAK)
    for k, y in enumerate((10, 22, 34)):
        w = 7 - 4 * y / H
        for sx in (-1, 1):
            box("wood", GREY, (2 * w + 2, 1.2, 1.2), (0, y, sx * w))
            box("wood", GREY, (1.2, 1.2, 2 * w + 2), (sx * w, y, 0))
        for sz in (-1, 1):  # 每一層的 X 斜撐
            w2 = 7 - 4 * (y + 12) / H
            a, b = Vector((-w, y, sz * w)), Vector((w2, min(y + 12, H - 2), sz * w2))
            log(tuple(a), tuple(b), 0.5, 920 + k * 4 + sz, PINE, 5)
    # 斜腿：往後撐住天輪受的拉力
    for sz in (-1, 1):
        log((-26, -1, sz * 6), (-2.5, H - 3, sz * 3), 1.3, 940 + sz, OAK)
        box("stone", 0x8A7A6A, (6, 3, 5), (-26, -1.5, sz * 6), None, 0.4)
        log((-15, 20, sz * 5), (-5, 20, sz * 5.5), 0.6, 945 + sz, GREY, 5)
    # 頂部平台與天輪
    box("wood", OAK, (9, 1.4, 9), (0, H, 0), None, 0.2)
    for sz in (-1, 1):
        box("wood", OAK, (3, 5.2, 1.4), (0, H + 1.4, sz * 2.6))  # 撐住軸承座的短柱
        box("metal", IRON, (3.2, 1.8, 1.8), (0, H + 6.1, sz * 2.6), None, 0.15)  # 軸承座
        for bx in (-1.1, 1.1):
            cyl("metal", DARK_RUST, 0.3, 0.3, 0.6, (bx, H + 7.9, sz * 2.6), 6)
    wheel_c = Vector((0, H + 7, 0))
    # 天輪：中間有溝槽的輪緣（兩邊高起的輪緣夾一條凹槽）、8 根輻條、輪轂，鋼索躺在溝裡繞過去
    groove = [(6.5, -0.75), (6.5, -0.45), (5.75, -0.12), (5.75, 0.12), (6.5, 0.45), (6.5, 0.75), (5.2, 0.6), (5.2, -0.6)]
    seg = 32
    rings = []
    for i in range(seg + 1):
        a = i / seg * TAU
        rings.append([wheel_c + Vector((math.cos(a) * r, math.sin(a) * r, z)) for r, z in groove])
    add("metal", RUST, c.loft_rings("sheave", rings, 0, cap=False))
    for k in range(8):
        a = (k + 0.5) / 8 * TAU
        for z in (-0.35, 0.35):
            rod("metal", RUST, tuple(wheel_c + Vector((math.cos(a) * 1.2, math.sin(a) * 1.2, z * 2.2))), tuple(wheel_c + Vector((math.cos(a) * 5.3, math.sin(a) * 5.3, z))), 0.2, 4)
    cyl("metal", DARK_RUST, 1.3, 1.3, 2.4, tuple(wheel_c), 10, (math.pi / 2, 0, 0))  # 輪轂
    cyl("metal", IRON, 0.5, 0.5, 6.6, tuple(wheel_c), 8, (math.pi / 2, 0, 0))  # 軸
    # 鋼索：從井口上來，順著溝槽繞過輪頂，再斜下去到捲揚機房
    rope = []
    winch = Vector((-29, 6, 0))
    leave = math.pi / 2 + 0.35  # 鋼索離開輪子的角度：輪頂再過去一點，切線大約朝向機房
    for i in range(13):
        a = leave * i / 12
        rope.append(wheel_c + Vector((math.cos(a) * 5.85, math.sin(a) * 5.85, 0)))
    rope.append(winch)
    tube("metal", 0x2A2622, [tuple(p) for p in rope], 0.22, 5)
    rod("metal", 0x2A2622, (5.85, 2, 0), tuple(rope[0]), 0.22, 4)
    box("wood", shade(GREY, 0.9), (9, 7, 9), (-31, 0, 0), None, 0.3)
    sheet("metal", 0x7A6A5C, [[(-37 + i * 3, 9 - i * 0.6 + 0.2 * (j % 2), -6 + j * 3) for j in range(5)] for i in range(5)], 0.25)
    # 爬梯：沿 +z 那一面
    for s in (-1, 1):
        rod("wood", PINE, (s * 1.4, 0, 8.2), (s * 1.4, H, 3.6), 0.35, 5)
    for k in range(int(H / 2.6)):
        t = k * 2.6 / H
        box("wood", GREY, (3, 0.35, 0.35), (0, k * 2.6 + 1, 8.2 - 4.6 * t))
    # 井口：石砌圈與木蓋
    for i in range(12):
        a = i / 12 * TAU
        rock((math.cos(a) * 5, 0, math.sin(a) * 5), 1.6, 960 + i, 0x8A7A6A, "stone", 0.6, 4, 7)
    for k in range(4):
        plank((10, 0.8, 2.2), (0, 0.8, -3.3 + k * 2.2), 0, GREY, 970 + k)


def ore_cart(full=False):
    """鉚釘鐵皮礦車：上寬下窄的車斗、槽鋼車架、四個有輪緣的鐵輪、前後掛鉤，整台生鏽。原點在輪底，沿 x 行駛。"""
    rnd = random.Random(41)
    top = [(-6.6, 10.4, -4.3), (6.6, 10.4, -4.3), (6.6, 10.4, 4.3), (-6.6, 10.4, 4.3)]
    bot = [(-5.4, 4.4, -3.3), (5.4, 4.4, -3.3), (5.4, 4.4, 3.3), (-5.4, 4.4, 3.3)]
    t = 0.35
    inner_top = [(x - math.copysign(t, x), y, z - math.copysign(t, z)) for x, y, z in top]
    inner_bot = [(x - math.copysign(t, x), y + t, z - math.copysign(t, z)) for x, y, z in bot]
    # 外殼與內殼接成一個開口的斗（環：外底→外頂→內頂→內底）
    rings = [[Vector(p) for p in r] for r in (bot, top, [(x, y + 0.01, z) for x, y, z in top], inner_top, inner_bot)]
    add("metal", RUST, c.loft_rings("tub", [rings[0], rings[1], rings[3], rings[4]], 0))
    # 上緣捲邊、轉角補強、鉚釘
    for i in range(4):
        a, b = Vector(top[i]), Vector(top[(i + 1) % 4])
        rod("metal", DARK_RUST, tuple(a + Vector((0, 0.15, 0))), tuple(b + Vector((0, 0.15, 0))), 0.38, 5)
        ba = Vector(bot[i])
        rod("metal", DARK_RUST, tuple(ba), tuple(a), 0.32, 4)
    for i in range(4):
        a, b = Vector(top[i]), Vector(top[(i + 1) % 4])
        ba, bb = Vector(bot[i]), Vector(bot[(i + 1) % 4])
        n = 8 if i % 2 == 0 else 5
        for k in range(1, n):
            f = k / n
            for h in (0.2, 0.55, 0.88):
                p = ba.lerp(bb, f).lerp(a.lerp(b, f), h)
                out = (p - Vector((0, 7.4, 0)))
                out.y = 0
                cyl("metal", DARK_RUST, 0.22, 0.22, 0.25, tuple(p + out.normalized() * 0.12), 5, (math.pi / 2, math.atan2(out.x, out.z), 0))
        # 中間一條補強帶
        add("metal", shade(RUST, 0.8), c.loft_rings("band", [[ba.lerp(a, 0.5) + (ba.lerp(a, 0.5) - Vector((0, 7.4, 0))).normalized() * k * 0.25 + Vector((0, dy, 0)) for k, dy in ((0, -0.4), (1, -0.4), (1, 0.4), (0, 0.4))], [bb.lerp(b, 0.5) + (bb.lerp(b, 0.5) - Vector((0, 7.4, 0))).normalized() * k * 0.25 + Vector((0, dy, 0)) for k, dy in ((0, -0.4), (1, -0.4), (1, 0.4), (0, 0.4))]], 0))
    # 車架：兩根槽鋼、橫樑
    for z in (-2.6, 2.6):
        box("metal", IRON, (13, 1.2, 0.8), (0, 3.3, z))
    for x in (-5.8, 5.8):
        box("metal", IRON, (1, 1.4, 6.6), (x, 3.2, 0))
    # 軸與輪：輪緣朝內
    for x in (-3.8, 3.8):
        cyl("metal", IRON, 0.45, 0.45, 8.2, (x, 2.1, 0), 8, (math.pi / 2, 0, 0))
        for z in (-3.3, 3.3):
            s = 1 if z > 0 else -1
            ob = lathe("metal", shade(IRON, 1.1), [(r, y + 2.1) for r, y in [(0.5, -0.5), (1.9, -0.5), (1.9, 0.2), (2.15, 0.3), (2.15, 0.55), (0.5, 0.55)]], (0, 0, 0), 14)
            # lathe 繞 y 軸：轉成繞 z 軸的輪子
            for v in ob.data.vertices:
                x0, y0, z0 = v.co.x, v.co.y - 2.1, v.co.z
                v.co = Vector((x + x0, 2.1 + z0, z + y0 * s))
            cyl("metal", DARK_RUST, 0.9, 0.9, 0.8, (x, 2.1, z + s * 0.5), 6, (math.pi / 2, 0, 0))
            box("metal", IRON, (2.2, 1.4, 0.5), (x, 2.6, s * 2.7))  # 軸承座
    # 掛鉤：前後各一
    for s in (-1, 1):
        box("metal", IRON, (2.2, 0.7, 1.2), (s * 7.2, 2.9, 0))
        rod("metal", IRON, (s * 8.3, 3.25, 0), (s * 9.2, 3.25, 0), 0.25, 5)
        tube("metal", IRON, [(s * 9.2, 3.25, -0.6), (s * 9.8, 3.25, -0.3), (s * 9.8, 3.25, 0.3), (s * 9.2, 3.25, 0.6)], 0.2, 4)
    # 斗身上的土和鏽斑
    for i in range(6):
        p = Vector(bot[i % 4]).lerp(Vector(top[i % 4]), rnd.uniform(0.1, 0.4)) + Vector((rnd.uniform(-3, 3) * (i % 2), 0, 0))
        out = Vector((p.x, 0, p.z)).normalized() * 0.18
        add("metal", 0x6A3A24, c.box("rust", (rnd.uniform(1.5, 3.5), rnd.uniform(1, 2), 0.1), tuple(p + out), (0, math.atan2(p.x, p.z) if abs(p.z) < 4 else 0, 0), 0))
    if full:
        # 堆得冒出車斗的礦石
        rock((0, 8.6, 0), 5.4, 990, 0x6A5A50, "stone", 0.55, 6, 12)
        for i in range(30):
            rock((rnd.uniform(-5, 5), 10.6 + rnd.uniform(0, 1.8) * (1 - abs(rnd.uniform(-1, 1))), rnd.uniform(-3.2, 3.2)), rnd.uniform(0.9, 1.7), 1000 + i, rnd.choice((0x5A4A40, 0x7A6A5A, 0x8A6A48, 0x4A4038)), "stone", 0.7, 4, 6)


# ---------- 營地 ----------

def camp_tent():
    """傳統帆布 A 字帳：帆布在兩根營柱之間微微下垂，門簾往兩邊掀開綁住，拉繩拉到地釘。屋脊沿 z，正面朝 +z，寬 18、高 13、長 22。"""
    L, W, H = 11, 9.4, 13
    rows, cols = 9, 7
    for s in (-1, 1):
        grid = []
        for i in range(rows):
            z = -L + i * 2 * L / (rows - 1)
            u = z / L
            row = []
            for j in range(cols):
                t = j / (cols - 1)  # 0 屋脊、1 下緣
                sag = (1 - u * u) * 0.9 * math.sin(t * math.pi) + 0.25 * math.sin(t * math.pi * 2) * (1 - u * u)
                x = s * (W * t + 0.15)
                y = H - H * t + 0.4 * t * t
                row.append((x - s * sag * 0.6, y - sag, z))
            grid.append(row if s > 0 else row[::-1])
        sheet("smooth*", CANVAS, grid, 0.22)
    # 後牆
    back = [[(x * (1 - t), H * t + 0.2 * (1 - t), -L - 0.05) for x in (-W, -W / 2, 0, W / 2, W)] for t in (0, 0.5, 0.98)]
    sheet("smooth*", CANVAS, [[(x, y, z) for x, y, z in row] for row in back][::1], 0.2)
    # 正面門簾：往兩邊捲起，沿著門邊用繩子綁住
    for s in (-1, 1):
        rod("smooth*", shade(CANVAS, 0.86), (s * 1.2, H - 1.6, L + 0.5), (s * (W - 1.2), 1.0, L + 0.9), 0.85, 7)
        for t in (0.3, 0.7):
            p = Vector((s * (1.2 + (W - 2.4) * t), H - 1.6 - (H - 2.6) * t, L + 0.7))
            add("smooth", 0xB8A078, c.cylinder("tie", 1.05, 1.05, 0.35, tuple(p), (0, 0, s * math.atan2(W - 2.4, H - 2.6)), 0, 7))
    # 裡面的地布和暗處
    box("smooth", 0x3A3228, (2 * W - 1.5, 0.2, 2 * L - 0.5), (0, 0, 0))
    add("smooth", 0x1A1612, c.prism("dark", [(-W + 1.6, 0.3), (W - 1.6, 0.3), (0, H - 1.8)], -L + 0.6, -L + 0.4, (0, 0, 0), None, 0))
    # 營柱與屋脊桿
    for z in (-L - 0.4, L + 0.3):
        log((0, 0, z), (0, H + 1.6, z), 0.42, int(z * 10) + 2000, PINE, 6)
        cyl("metal", IRON, 0.16, 0.16, 1.2, (0, H + 1.6, z), 4)
    log((0, H + 0.35, -L - 0.6), (0, H + 0.35, L + 0.6), 0.35, 2010, PINE, 6)
    # 拉繩和地釘：前後屋脊、兩側下緣
    stakes = [((0, H + 1.4, L + 0.3), (0, 0, L + 9)), ((0, H + 1.4, -L - 0.4), (0, 0, -L - 9))]
    for s in (-1, 1):
        for z in (-L + 1, 0, L - 1):
            stakes.append(((s * W * 0.72, H * 0.28, z), (s * (W + 5.5), 0, z * 1.1)))
        for z in (-L + 0.5, -L / 2, 0, L / 2, L - 0.5):  # 下緣的短地釘
            box("wood", GREY, (0.35, 1.2, 0.35), (s * (W + 0.5), -0.2, z), (0, 0, s * -0.4))
    for a, b in stakes:
        rod("smooth", 0xC8B48A, a, (b[0], b[1] + 0.9, b[2]), 0.12, 3)
        box("wood", GREY, (0.5, 2.2, 0.5), (b[0], -0.8, b[2]), (0.3 if b[2] > 0 else -0.3, 0, 0))


def campfire_ring():
    """營火：一圈石頭、交疊的柴、灰燼，三腳架吊一只鍋。原點在火堆中心地面（火焰動畫另外放在上面）。"""
    rnd = random.Random(51)
    for k in range(13):
        a = k / 13 * TAU + rnd.uniform(-0.1, 0.1)
        r = rnd.uniform(1.4, 2.2)
        rock((math.cos(a) * 6.3, 0.1, math.sin(a) * 6.3), r, 2100 + k, rnd.choice((0x8A8278, 0x7A7068, 0x9A8F80, 0x6E665C)), "stone", 0.62)
    box("smooth", 0x2A2420, (9, 0.3, 9), (0, 0, 0), (0, 0.4, 0))
    for k in range(6):  # 交疊的柴，一端燒黑
        a = k / 6 * math.pi + rnd.uniform(-0.15, 0.15)
        p = Vector((math.cos(a) * 3.6, 0.5 + (k % 2) * 0.9, math.sin(a) * 3.6))
        q = Vector((-math.cos(a) * 1.2, 1.6 + (k % 2) * 0.6, -math.sin(a) * 1.2))
        log(tuple(p), tuple(q), 0.55, 2120 + k, OAK, 6)
        log(tuple(q), tuple(q + (q - p).normalized() * 1.2), 0.5, 2130 + k, 0x1E1814, 6)
    # 三腳架與吊鍋
    apex = Vector((0, 17, 0))
    for k in range(3):
        a = k / 3 * TAU + 0.4
        log((math.cos(a) * 8.5, -0.5, math.sin(a) * 8.5), tuple(apex + Vector((math.cos(a) * 0.6, 0.8, math.sin(a) * 0.6))), 0.4, 2140 + k, GREY, 5)
    lash(apex + Vector((0, 0.3, 0)), 0.6)
    rod("metal", IRON, tuple(apex), (0, 12.6, 0), 0.12, 4)
    lathe("metal", 0x2A2624, [(0.3, 0), (2.0, 0.3), (2.4, 1.6), (2.3, 3.1), (2.5, 3.3), (2.2, 3.3)], (0, 9.3, 0), 14)
    tube("metal", IRON, [(-2.3, 12.4, 0), (-1.2, 13, 0), (0, 13.1, 0), (1.2, 13, 0), (2.3, 12.4, 0)], 0.12, 4)
    # 一旁備用的柴堆
    for k in range(5):
        log((9 + (k % 3) * 1.3, 0.6 + (k // 3) * 1.1, -4), (9 + (k % 3) * 1.3 + 0.2, 0.6 + (k // 3) * 1.1, 2), 0.6, 2150 + k, rnd.choice((OAK, PINE)), 6)


def log_bench():
    """原木長椅：剖半的原木當座面，架在兩段鑿了凹口的短原木上。長 18 沿 x，座面高約 4.4。"""
    prof = [(math.cos(a) * 2.3, math.sin(a) * 2.3) for a in [math.pi + i / 8 * math.pi for i in range(9)]]
    prof = [(x, y) for x, y in prof]
    ob = c.prism("seat", prof, -9, 9, (0, 4.4, 0), (0, math.pi / 2, 0), 0)
    rnd = random.Random(61)
    for v in ob.data.vertices:
        v.co.y += rnd.uniform(-0.08, 0.08)
    add("wood", shade(PINE, 1.05), ob)
    box("wood", shade(0xA07E58, 1.0), (17.6, 0.2, 4.3), (0, 4.35, 0))  # 刨平的座面
    for s in (-1, 1):
        log((s * 6.5, 1.6, -2.8), (s * 6.5, 1.6, 2.8), 1.7, 2160 + s, OAK, 8)
        for e in (-1, 1):  # 樹皮端面年輪色
            cyl("wood", 0xB89068, 1.5, 1.5, 0.15, (s * 6.5, 1.6, e * 2.85), 8, (math.pi / 2, 0, 0))


def canoe():
    """木造獨木舟：薄殼船身、船舷、肋骨、座板、一支槳靠在旁邊。長 30 沿 x，原點在船底，船身是主色。"""
    n, m = 15, 9
    def section(t, inset=0.0):
        x = -15 + 30 * t
        half = 3.4 * math.sin(math.pi * t) ** 0.7 - inset
        depth = 3.0 * math.sin(math.pi * t) ** 0.4 - inset * 0.8
        rise = 1.4 * ((2 * t - 1) ** 6)  # 船頭船尾翹起
        pts = []
        for j in range(m):
            a = j / (m - 1) * math.pi
            pts.append((x, 3.6 + rise - math.sin(a) * max(depth, 0.05), -math.cos(a) * max(half, 0.05)))
        return pts
    grid = [section(0.02 + 0.96 * i / (n - 1)) for i in range(n)]
    sheet("painted*", 0xC0482C, grid, 0.3)
    for s in (-1, 1):  # 船舷：上緣一圈木條
        rail = [(p[m - 1 if s > 0 else 0][0], p[m - 1 if s > 0 else 0][1] + 0.15, p[m - 1 if s > 0 else 0][2]) for p in grid]
        tube("wood", 0x8A5A34, rail, 0.32, 5)
    for i in range(2, n - 2):  # 肋骨
        sec = section(0.02 + 0.96 * i / (n - 1), 0.32)
        tube("wood", 0xB08458, sec, 0.16, 4)
    for t, y in ((0.28, 2.8), (0.5, 2.6), (0.72, 2.8)):  # 座板與橫樑
        x = -15 + 30 * t
        w = 3.4 * math.sin(math.pi * t) ** 0.7
        box("wood", 0xA07A50, (1.6 if t != 0.5 else 0.8, 0.35, 2 * w - 0.4), (x, y, 0))
    # 槳：靠在船邊
    tube("wood", 0xB89068, [(-4, 0.3, 4.6), (6, 4.2, 4.0)], 0.22, 5)
    add("wood", 0xB89068, c.prism("blade", [(-1.6, 0), (1.6, 0), (1.1, 2.4), (0, 2.8), (-1.1, 2.4)], -0.12, 0.12, (-4.4, 0.2, 4.7), (0, 0, math.pi / 2 + 0.37), 0))


def camp_gear():
    """營地雜物：木箱兩個疊著、掛著的提燈、鐵皮水桶、插在劈柴墩上的斧頭。原點在中心地面。"""
    rnd = random.Random(71)
    for k, (x, y, z, r) in enumerate(((0, 0, 0, 0.1), (0.4, 4.2, 0.3, -0.25))):
        sz = (6.4, 4.2, 4.2) if k == 0 else (5.2, 3.6, 3.8)
        box("wood", shade(PINE, 1.05 - k * 0.1), sz, (x, y, z), (0, r, 0), 0.15)
        for s in (-1, 1):
            box("wood", OAK, (sz[0] + 0.2, 0.6, sz[2] + 0.2), (x, y + (0.4 if s < 0 else sz[1] - 1), z), (0, r, 0))
    # 提燈（掛在木箱旁的短杆上）
    log((4.8, 0, -2), (4.8, 10, -2), 0.4, 2200, GREY, 5)
    rod("wood", GREY, (4.8, 9.6, -2), (7, 9.6, -2), 0.3, 4)
    rod("metal", IRON, (6.8, 9.6, -2), (6.8, 8.4, -2), 0.08, 3)
    cyl("metal", IRON, 0.5, 0.9, 0.5, (6.8, 7.9, -2), 8)
    cyl("glow", 0xFFC46A, 0.65, 0.65, 1.4, (6.8, 6.5, -2), 8)
    cyl("metal", IRON, 0.9, 0.9, 0.4, (6.8, 6.1, -2), 8)
    for a in range(3):
        rod("metal", IRON, (6.8 + math.cos(a * 2.1) * 0.85, 6.4, -2 + math.sin(a * 2.1) * 0.85), (6.8 + math.cos(a * 2.1) * 0.6, 7.95, -2 + math.sin(a * 2.1) * 0.6), 0.07, 3)
    # 鐵皮水桶與提把
    lathe("metal", 0x8D949A, [(1.5, 0), (1.55, 0.2), (1.9, 3.2), (2.0, 3.3), (1.8, 3.3), (1.4, 0.3)], (-5, 0, 2.5), 14)
    cyl("smooth", 0x4A6A78, 1.75, 1.75, 0.1, (-5, 2.8, 2.5), 12)
    tube("metal", IRON, [(-6.9, 3.2, 2.5), (-6.2, 4.6, 2.5), (-5, 5, 2.5), (-3.8, 4.6, 2.5), (-3.1, 3.2, 2.5)], 0.1, 3)
    # 劈柴墩與斧頭
    cyl("wood", OAK, 2.4, 2.6, 3, (-3, 0, -5), 10)
    cyl("wood", 0xB89068, 2.3, 2.3, 0.1, (-3, 3, -5), 10)
    rod("wood", 0xA07A50, (-3.2, 3.6, -5), (-3.9, 9.4, -6.2), 0.3, 5)
    add("metal", 0x5A5A5E, c.prism("axe", [(-0.6, -1), (0.6, -1), (1.6, -1.8), (1.6, 1.0), (0.6, 0.4), (-0.6, 0.4)], -0.2, 0.2, (-3.15, 3.3, -5), (0, -0.4, 0.12), 0))
    for k in range(4):  # 劈好的柴
        log((-6 + k * 0.9, 0.5, -7.5), (-6.2 + k * 0.9, 0.5 + rnd.uniform(0, 0.3), -3.2), 0.5, 2210 + k, rnd.choice((OAK, PINE)), 5)


# ---------- 吊橋 ----------

def footbridge_tower():
    """吊橋的原木門形塔：兩根立柱、上方橫樑、斜撐，接頭用繩子纏繞，柱腳是石堆。原點在橋頭地面，橋往 +x 延伸，柱子在 z = ±7.5。"""
    rnd = random.Random(81)
    for s in (-1, 1):
        log((0, -4, s * 7.5), (0, 21, s * 7.3), 1.6, 2300 + s, OAK, 8)
        lash((0, 18, s * 7.4), 1.5)
        lash((0, 6, s * 7.5), 1.6)
        # 往後拉的斜撐（承受主繩的拉力）
        log((-9, -2, s * 9), (-0.6, 15, s * 7.6), 0.9, 2310 + s, GREY, 6)
        # 和橫樑之間的角撐
        log((0, 12, s * 7.4), (0, 19, s * 3), 0.6, 2320 + s, PINE, 5)
        # 石堆基座
        for i in range(9):
            a = i / 9 * TAU
            rock((math.cos(a) * 3.2, rnd.uniform(-0.5, 1.5), s * 7.5 + math.sin(a) * 3.2), rnd.uniform(1.4, 2.4), 2330 + i + s * 20, rnd.choice((0x8A7A6A, 0x9A6A50, 0x7A6A5A)), "stone", 0.7)
        # 主繩的錨樁
        log((-16, -3, s * 9), (-15, 4, s * 9), 0.8, 2350 + s, OAK, 6)
        tube("smooth", 0xB8A078, [(-15.2, 3.2, s * 9), (-0.5, 20.6, s * 7.4)], 0.42, 5)
    log((0.3, 19.2, -10.5), (0.3, 19.4, 10.5), 1.25, 2360, OAK, 8)
    lash((0.3, 19.3, 7.4), 1.25, "x")
    lash((0.3, 19.3, -7.4), 1.25, "x")
    # 橋頭踏板
    for k in range(3):
        plank((2.8, 0.8, 12), (2 + k * 3.2, 1.2, 0), 0, GREY, 2370 + k)
    box("wood", OAK, (2, 1.6, 15), (0, 0, 0))


def footbridge_plank(variant):
    """橋板模組：一塊板（三款：完整、端部裂開、兩塊窄板拼成），兩端各有一圈綁繩。原點在板底中心，板長沿 z（橫跨橋面）。"""
    rnd = random.Random(90 + variant)
    if variant == 0:
        box("wood", 0x8A6A4A, (2.6, 0.7, 12), (0, 0, 0), (0, 0, 0.02), 0.15)
    elif variant == 1:
        box("wood", 0x7A5A3E, (2.6, 0.7, 10.6), (0, 0, -0.7), None, 0.15)
        add("wood", 0x6B4C34, c.prism("split", [(-1.3, 0), (0.2, 0), (-0.2, 0.7), (-1.3, 0.7)], 4.6, 6, (0, 0, 0), None, 0))
        add("wood", 0x6B4C34, c.prism("split", [(0.5, 0), (1.3, 0), (1.3, 0.7), (0.7, 0.7)], 4.6, 5.4, (0, 0, 0), None, 0))
    else:
        for s in (-1, 1):
            box("wood", shade(GREY, 0.85 + 0.1 * s), (1.25, 0.65, 12), (s * 0.68, 0, rnd.uniform(-0.3, 0.3)), (0, rnd.uniform(-0.03, 0.03), 0), 0.12)
    for z in (-5.4, 5.4):  # 綁在底繩上
        for k in range(2):
            box("smooth", 0xB8A078, (2.9, 0.95, 0.3), (0, -0.1, z + (k - 0.5) * 0.45))
    for x in (-0.7, 0.7):
        for z in (-3, 3):
            cyl("metal", IRON, 0.15, 0.15, 0.05, (x, 0.7, z), 4)


# ---------- 天然砂岩拱 ----------

def fbm(p, octaves=4):
    v, a, f = 0.0, 0.5, 1.0
    for _ in range(octaves):
        v += a * noise.noise(p * f)
        a *= 0.5
        f *= 2.03
    return v


def rock_arch():
    """天然砂岩拱：一條沿拱線掃出的岩體，切面拱腳粗、拱頂薄，再用岩層階梯（硬層突出、軟層凹進）、雜訊和裂隙雕出表面；拱腳埋進地面，周圍有崩落的石塊。
    顏色只烘遮蔽（白），遊戲端再乘上 strataColor 的岩層色，才會和旁邊的岩壁接得起來。原點與程式版一樣（拱腳中心往下 10）。"""
    U, V = 330, 128
    A, B = 64, 86  # 拱線（橢圓）的半寬、高
    pts = []
    # 拱線：左腳從地下往上，經拱頂到右腳；腳的部分往外撐
    for i in range(U + 1):
        u = i / U
        t = math.pi * (1 - u)
        x = math.cos(t) * A
        y = math.sin(t) * B
        pts.append(Vector((x * (1 + 0.12 * (1 - math.sin(t))), y - 14 * (1 - math.sin(t)) ** 2, 0)))
    verts = []
    o = Vector((13.1, 7.7, 3.3))
    for i in range(U + 1):
        p = pts[i]
        d = (pts[min(i + 1, U)] - pts[max(i - 1, 0)]).normalized()
        nrm = Vector((-d.y, d.x, 0))  # 拱線的法線（平面內，朝外）
        if nrm.dot(p - Vector((0, 20, 0))) < 0:
            nrm = -nrm
        h = max(0.0, min(1.0, p.y / B))  # 0 拱腳、1 拱頂
        top = h ** 3
        w = 27 - 19 * top  # 平面內的半厚（拱頂薄）
        dz = 30 - 15 * top  # 前後的半深
        w *= 1 + 0.35 * max(0, (10 - p.y) / 24)  # 拱腳在地面附近撐開
        dz *= 1 + 0.4 * max(0, (10 - p.y) / 24)
        for j in range(V):
            a = j / V * TAU
            ca, sa = math.cos(a), math.sin(a)
            # 切面是圓角方形（偏扁），不是圓：岩體的四個面比較平
            sq = (abs(ca) ** 3 + abs(sa) ** 3) ** (-1 / 3)
            q = p + nrm * (ca * w * sq) + Vector((0, 0, sa * dz * sq))
            verts.append(q)
    # 表面雕刻
    out = []
    center_line = pts
    for idx, q in enumerate(verts):
        i, j = divmod(idx, V)
        p = center_line[i]
        rad = q - p
        if rad.length < 1e-4:
            out.append(q)
            continue
        n = rad.normalized()
        y = q.y
        # 岩層：每層 6～9 高，層頂的硬砂岩突出，下面的軟層被風蝕凹進
        warp = fbm(Vector((q.x / 90, q.z / 90, 0.3)) + o, 2) * 6 + fbm(Vector((q.x / 11, q.z / 11, 4.1)), 2) * 1.6  # 小尺度的扭動讓層緣有缺口
        layer = (y + warp) / (6.4 + 2.5 * (fbm(Vector((0.2, y / 40, 0.7)) + o, 1) + 0.5))
        f = layer - math.floor(layer)
        # 每一層軟硬不同：硬層突出成簷、軟層幾乎平的，才不會像一疊一樣厚的餅
        hard = max(0.0, noise.noise(Vector((math.floor(layer) * 0.71, 0.3, 0.9))) + 0.25) * 2.2
        # 層頂的硬層突出成簷、簷下圓鈍地收回，簷下的軟層凹進；兩端都回到 0，層與層之間連續，不會出現鋸齒
        ledge = hard * (2.4 * smooth(0.15, 0.58, f) * (1 - smooth(0.66, 1.0, f)) - 0.6)  # 上升、下降各占約三圈頂點
        vertical = 1 - abs(n.y)  # 立面才有明顯的層，頂面、拱底比較圓滑
        under = max(0.0, -n.y)  # 拱的下緣：被磨圓、比較平滑
        disp = ledge * (0.4 + 0.8 * vertical) * (1 - 0.6 * under)
        disp += fbm(q / 30 + o, 4) * 11 + fbm(q / 9 + o * 2, 3) * 1.8 * (1 - 0.5 * under)
        # 拱頂上方有些被風吹圓的凸塊
        disp += max(0, n.y) * fbm(q / 14 + o * 3, 2) * 4
        # 裂隙：幾條近乎垂直的節理，往內切
        for cx, cz, width in ((-30, 4, 1.4), (22, -8, 1.2), (41, 10, 1.0), (-5, 15, 0.8)):
            dist = abs(q.x - cx - 0.08 * q.y + 2 * noise.noise(Vector((q.y / 9, cz, 0))))
            if dist < width * 2 and q.y < 95:
                disp -= (1 - dist / (width * 2)) * 4.5
        out.append(q + n * disp)
    faces = []
    for i in range(U):
        for j in range(V):
            a, b = i * V + j, i * V + (j + 1) % V
            faces.append([a, b, b + V, a + V])
    add("rock", 0xFFFFFF, c.make("arch", out, faces, 0))
    # 拱腳周圍崩落的石塊：大塊靠近岩壁、小塊滾得比較遠
    rnd = random.Random(101)
    for k in range(26):
        s = -1 if k % 2 else 1
        r = rnd.uniform(2.5, 9) if k < 12 else rnd.uniform(1.2, 3.5)
        dist = rnd.uniform(0, 1)
        x = s * (A + rnd.uniform(-30, 25))
        z = rnd.choice((-1, 1)) * (32 + dist * 30)
        rock((x, 9 + r * 0.3, z), r, 3000 + k, 0xFFFFFF, "rock", rnd.uniform(0.5, 0.8), 6, 10)
    # 真的大的崩落岩塊：從拱腳外側整片剝下來，稜角分明，半埋在地裡
    for k, (x, z, r) in enumerate(((-A - 22, 26, 15), (A + 18, -30, 13), (-A + 6, -40, 11), (A + 30, 22, 16), (-A - 34, -14, 12))):
        rock((x, 6 + r * 0.25, z), r, 3200 + k, 0xFFFFFF, "rock", 0.62, 4, 6)
    # 拱下也落了幾塊從拱頂剝落的板狀岩片
    for k in range(5):
        rock((rnd.uniform(-30, 30), 9.5, rnd.uniform(-14, 14)), rnd.uniform(2.5, 5), 3100 + k, 0xFFFFFF, "rock", 0.35, 5, 9)


MODELS = {
    "mine-portal": mine_portal, "trestle-top": trestle_top, "trestle-bay": trestle_bay, "track-span": track_span,
    "tipple": tipple, "headframe": headframe, "ore-cart": ore_cart, "ore-cart-full": lambda: ore_cart(True),
    "camp-tent": camp_tent, "campfire-ring": campfire_ring, "log-bench": log_bench, "canoe": canoe, "camp-gear": camp_gear,
    "footbridge-tower": footbridge_tower, "footbridge-plank0": lambda: footbridge_plank(0), "footbridge-plank1": lambda: footbridge_plank(1),
    "footbridge-plank2": lambda: footbridge_plank(2), "rock-arch": rock_arch,
}

# 沿路大量複製的模組開省面模式
sc.run(MODELS, lambda name: name in ("track-span", "trestle-bay", "trestle-top") or name.startswith("footbridge-plank"))
