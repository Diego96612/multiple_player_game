"""裂谷峭壁的模組：礦場（坑口、棧台木架、鐵軌、卸礦平台、井架、礦車）、營地（帆布帳、營火、長椅、獨木舟、雜物）、吊橋（原木塔、橋板）、天然砂岩拱。

礦場與營地的建築（坑口、卸礦平台、井架、鐵軌、木架、帆布帳、營地雜物、吊橋塔與橋板）用 house_kit 重畫成擬真版：
木料是灰化的舊木，看得出裂縫、倒角、切口年輪，接頭有螺栓、鐵片與鐵釘，下面染出鏽水痕；鐵皮棚是真的波浪鐵皮
（有波形斷面、厚度、鏽斑、釘子、捲起的邊）；帳篷帆布有縫線、皺褶與下垂。造型參考礦坑口、木棧台、浪板棚屋、
鄉間吊橋與帆布營帳的實景照片（只看比例與構造，沒有放進專案）。
尺寸與方位對齊 public/games/kart/valley.js 的程式版：y 向上、正面朝 +z；會沿路複製的模組（鐵軌、木架、橋板）沿本地 x 延伸。
同一支建模函式產出精緻版與 -low 版（hk.is_low() 時自動省面）；礦車、營火、長椅、獨木舟與天然石拱沿用舊流程，
石拱只烘陰影，岩層顏色在遊戲端依高度上色，才接得上旁邊的岩壁。
輸出：<場景>.scene.json（精緻版，含舊流程的模型）與 <場景>.low.json（-low 版，forge.js 打包成 valley-low.bin）。
"""
import json
import math
import os
import random
import sys
from types import SimpleNamespace

import bmesh
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import add, box, cyl, lathe, shade, tube  # noqa: E402
import common as c  # noqa: E402
import house_kit as hk  # noqa: E402

TAU = math.tau
OAK, PINE, GREY = 0x6B4C34, 0x7A5A3E, 0x8A7A66  # 舊原木、新一點的松木、曬到灰白的木頭（舊流程的模型用）
RUST, DARK_RUST, IRON = 0x8A4A2E, 0x5A3426, 0x3A302A


# ---------- 舊流程的共用零件（礦車、營火、長椅、獨木舟、石拱用） ----------

def old_log(a, b, r, seed, color=OAK, seg=7, key="wood", knots=True):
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




def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)



def fbm(p, octaves=4):
    v, a, f = 0.0, 0.5, 1.0
    for _ in range(octaves):
        v += a * noise.noise(p * f)
        a *= 0.5
        f *= 2.03
    return v





# ================= 擬真木構、鐵皮與帆布的工具（建在 house_kit 之上，只給這張地圖用） =================
# 一個單位約 10 公分。精緻版與 -low 版用同一支函式建，hk.is_low() 時每個工具自動省面。
# 材質鍵（遊戲端 house-materials.js 的 HOUSE_LOOKS.valley 換成照片材質）：
#   paint 原木樹皮（pinebark）、timber 鋸過的舊木料（woodplank）、roof 浪板鐵皮（corrugated）、
#   iron 生鏽鐵件（rustmetal）、ashlar 毛石與碎石（stonewall）、cloth 帆布與繩子、room 原木斷面（純頂點色）、
#   pane／glow 提燈玻璃與燈火。頂點色一律用接近中性的淺色加色差，顏色由照片決定，不然會乘兩次變得太飽和。
WOOD = (0xb4aa98, 0xa89e8c, 0x9a8f7c, 0xbdb3a1, 0x8c8270, 0xb0a590, 0xa29a8a, 0x7e7464)   # 灰化的舊木板：偏灰、偏褐、偏白
BARK = (0xc4bcb0, 0xb4ac9c, 0xcdc5b8, 0xa89e8e, 0xbcb09e)
RUSTY = (0xe8dcd0, 0xd8c8b8, 0xcfc0b0, 0xe2d2bf, 0xc8b8a8)
TIN = (0xe6e4de, 0xd8d6d0, 0xcfccc4, 0xdfd9cc, 0xc9c6bd)
STONE = (0xe2ded6, 0xd2cdc3, 0xc4beb3, 0xdad4c6, 0xb8b2a6)
CANVAS_TONES = (0xf0ead8, 0xe8e0cb, 0xe2dac4, 0xece4d0)
LOG_ENDS = (0x9a7f58, 0x8a7656, 0x7e7260, 0x766e5e, 0x8c7654)    # 切口：新鋸的偏暖、放久的灰褐
UP = Vector((0, 1, 0))
SWAP = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))   # lathe 繞 y 軸，把 y 轉成螺栓突出的方向 z
STAINS = []   # 鏽水痕與水漬的起點：(位置, 面朝向, 半寬, 長度, 強度)，烘焙頂點色時往下流


def low():
    return hk.is_low()


def tone(tones, rnd, k=0.06):
    return hk.shade(rnd.choice(tones), 1 + rnd.uniform(-k, k))


def stain(p, n, hw=0.7, length=8.0, power=1.0):
    """在 p 這一點登記一條往下流的鏽水痕（螺栓、鐵釘下面）；n 是這個面的朝向。"""
    n = Vector(n)
    if n.length > 1e-6:
        STAINS.append((Vector(p), n.normalized(), hw, length, power))


def _stains(co, n, k, warm):
    for p, sn, hw, length, power in STAINS:
        if sn.dot(n) < 0.3:
            continue
        d = co - p
        if abs(d.dot(sn)) > 2.2:
            continue
        dy = -d.y
        if dy < -hw * 1.2 or dy > length:
            continue
        lat = d - sn * d.dot(sn)
        lat.y = 0
        a = lat.length
        if a > hw * 2.5:
            continue
        s = power * (1 - max(dy, 0) / length) ** 1.3 * hk.smooth(hw * 2.5, hw * 0.6, a)
        k -= 0.14 * s
        warm += 3.2 * s
    return k, warm


def _wood(co, n, v):
    """舊木料：頂面曬白、雨痕、牆腳泥污、一塊塊深淺，再加上鏽水痕。"""
    k, warm = 1.0, 0.0
    if n.y > 0.55:
        k += 0.05
        warm -= 0.25
    along = co.x * 0.37 + co.z * 0.53
    if abs(n.y) < 0.6:
        k -= 0.24 * hk.noise3(along * 0.9, co.y * 0.03, 3.3) * math.exp(-max(0.0, v.top - co.y) / 30)
    dirt = hk.smooth(9.0, 0.0, co.y - v.base) * (0.6 + 0.4 * hk.noise3(co.x * 0.3, co.z * 0.3, 5))
    k -= 0.28 * dirt
    warm += 1.0 * dirt
    k += 0.28 * (hk.noise3(co.x * 0.35, co.y * 0.35, co.z * 0.35) - 0.5)
    return _stains(co, n, k, warm)


def _iron(co, n, v):
    """鏽鐵：一塊塊鏽蝕深淺不同，下面較暗（照片本身已經是鏽色，頂點色只加深淺，不再染鏽水痕）。"""
    b = hk.noise3(co.x * 0.22, co.y * 0.22, co.z * 0.22)
    patch = hk.smooth(0.48, 0.64, hk.noise3(co.x * 0.15 + 7, co.y * 0.15, co.z * 0.15))   # 一片片鏽斑
    return 1.0 + 0.3 * (b - 0.5) - 0.12 * hk.smooth(6.0, 0.0, co.y - v.base) - 0.12 * patch, 0.6 * b + 0.9 * patch


def _tin(co, n, v):
    """浪板：縱向雨痕、一片片鏽斑（低處較多）、鐵釘下面的鏽水痕。"""
    k, warm = 1.0, 0.0
    k -= 0.16 * hk.noise3(co.x * 0.5 + co.z * 0.5, 0.7, co.y * 0.05) * hk.noise3(co.x * 0.13, co.z * 0.13, 9.0)
    patch = hk.smooth(0.54, 0.68, hk.noise3(co.x * 0.09, co.y * 0.09, co.z * 0.09) + 0.12 * hk.smooth(10, 0, co.y - v.base))
    k -= 0.25 * patch
    warm += 1.7 * patch
    for p in v.nails:
        d = co - p
        along = d.dot(v.down)
        if along < -0.4 or along > 12:
            continue
        lat = (d - v.down * along).length
        if lat > 1.8:
            continue
        s = (1 - max(along, 0) / 12) * hk.smooth(1.8, 0.2, lat)
        k -= 0.12 * s
        warm += 1.7 * s
    return _stains(co, n, k, warm)


def _canvas(co, n, v):
    """帆布：縫線處顏色較深、下緣沾泥、被柴煙薰出的淡淡髒色。"""
    k, warm = 1.0, 0.0
    k -= 0.4 * v.seam(co)
    k *= v.panel(co)   # 每塊布的深淺略有不同
    dirt = hk.smooth(2.6, 0.0, co.y - v.base) * (0.6 + 0.4 * hk.noise3(co.x * 0.5, co.z * 0.5, 2))
    k -= 0.3 * dirt
    warm += 1.2 * dirt
    k += 0.26 * (hk.noise3(co.x * 0.22, co.y * 0.22, co.z * 0.22) - 0.5)
    k -= 0.1 * hk.smooth(0.55, 0.64, hk.noise3(co.x * 0.12, co.y * 0.6, co.z * 0.12))   # 雨水乾掉留下的橫向水漬
    return k, warm


def _stone(co, n, v):
    k = 1.0 + 0.2 * (hk.noise3(co.x * 0.3, co.y * 0.3, co.z * 0.3) - 0.5) - 0.2 * hk.smooth(5, 0, co.y - v.base)
    return k, 0.3


_KINDS = {"wood": _wood, "iron": _iron, "tin": _tin, "canvas": _canvas, "stone": _stone}
_house_weathering = hk.weathering


def _weathering(co, n, vol):
    fn = _KINDS.get(getattr(vol, "kind", None))
    return fn(co, n, vol) if fn else _house_weathering(co, n, vol)


hk.weathering = _weathering   # 烘焙頂點色時用這裡的風化（不改 house_kit 本身）


def W(kind, base=0.0, top=60.0, **extra):
    return SimpleNamespace(kind=kind, base=base, top=top, **extra)


def fine(vf, step):
    """把太大的面切細（鏽水痕、髒污要有頂點才染得出來）。"""
    v, f = vf
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in v]
    for face in f:
        try:
            bm.faces.new([vs[i] for i in face])
        except ValueError:
            pass
    for _ in range(3):
        edges = [e for e in bm.edges if e.calc_length() > step]
        if not edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1, use_grid_fill=True)
    bm.verts.index_update()
    out = ([tuple(x.co) for x in bm.verts], [[x.index for x in fc.verts] for fc in bm.faces])
    bm.free()
    return out


def _tube_faces(rings, m, caps=True):
    f = [[i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j] for i in range(rings - 1) for j in range(m)]
    if caps:
        f.append(list(range(m))[::-1])
        f.append([(rings - 1) * m + j for j in range(m)])
    return f


def _axes(a, b, up=UP):
    d = Vector(b) - Vector(a)
    dn = d.normalized()
    wa = up - dn * up.dot(dn)
    if wa.length < 1e-3:
        wa = Vector((1, 0, 0)) - dn * dn.x
    wa.normalize()
    return d, dn, wa, dn.cross(wa)


def _band(c, ax, ay, o, i):
    """一圈環帶：外框（半寬 o）與內框（半寬 i）之間的四邊形，ax、ay 是兩個軸（含各自的長度）。"""
    pts = lambda s: [c + ax * s[0] * sx + ay * s[1] * sy for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    po, pi = pts(o), pts(i)
    v = po + pi
    return v, [[j, (j + 1) % 4, 4 + (j + 1) % 4, 4 + j] for j in range(4)]


def end_grain_rect(c, wa, ta, hw, ht, rnd):
    """鋸斷的方木切口：由外往內一圈圈年輪，深淺相間，圓心略偏。"""
    base = rnd.choice(LOG_ENDS)
    fr = (1.0, 0.62, 0.3)
    cols = (0.82, 1.1, 0.8)
    for k in range(len(fr) - 1):
        v, f = _band(c, wa * hw * 0.985, ta * ht * 0.985, (fr[k], fr[k]), (fr[k + 1], fr[k + 1]))
        hk.emit("room", hk.shade(base, cols[k] * rnd.uniform(0.92, 1.05)), (v, f), solid=False, ao=0.6)
    v, f = _band(c, wa * hw * 0.3, ta * ht * 0.3, (1, 1), (0, 0.0001))
    hk.emit("room", hk.shade(base, cols[-1]), (v, f), solid=False, ao=0.6)


def beam(a, b, w, t, seed, tones=WOOD, key="timber", weather=None, n=None, cham=None, up=UP, warp=0.4, step=3.6, end=True, color=None):
    """鋸過的方木，從 a 到 b，寬 w（朝 up）、厚 t：四邊倒角、手鋸的微彎與微扭，兩端有年輪切口。"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    d, dn, wa, ta = _axes(a, b, up)
    L = d.length
    lo = low()
    n = n or (1 if lo else max(2, round(L / 7)))
    cham = 0.0 if lo else (min(w, t) * 0.1 if cham is None else cham)
    hw, ht = w / 2, t / 2
    prof = [(-hw, -ht), (hw, -ht), (hw, ht), (-hw, ht)] if cham <= 0 else [
        (-hw + cham, -ht), (hw - cham, -ht), (hw, -ht + cham), (hw, ht - cham), (hw - cham, ht), (-hw + cham, ht), (-hw, ht - cham), (-hw, -ht + cham)]
    bw, bt = rnd.uniform(-1, 1) * warp * L * 0.012, rnd.uniform(-1, 1) * warp * L * 0.012
    tw = rnd.uniform(-0.03, 0.03)
    verts = []
    for i in range(n + 1):
        s = i / n
        sb = math.sin(math.pi * s)
        ctr = a + d * s + wa * bw * sb + ta * bt * sb
        ca, sa = math.cos(tw * s), math.sin(tw * s)
        for px, py in prof:
            j = 0.0 if lo else 0.02
            verts.append(ctr + wa * (px * ca - py * sa + rnd.uniform(-j, j)) + ta * (px * sa + py * ca + rnd.uniform(-j, j)))
    vf = (verts, _tube_faces(n + 1, len(prof)))
    if not lo and step:
        vf = fine(vf, step)
    hk.emit(key, color or tone(tones, rnd), vf, weather=weather, ao=0.7, ao_range=6.0, sharp=35)
    if end and not lo and min(w, t) >= 1.0:
        for s, sign in ((0.0, -1), (1.0, 1)):
            end_grain_rect(a + d * s + dn * sign * 0.03, wa, ta, hw, ht, rnd)


def _ring_scale(th, t, seed, crack):
    """圓木表面的半徑倍率：樹皮縱向溝紋、疙瘩、一條裂縫。"""
    k = 1 + 0.045 * math.cos(6 * th + 3 * t + seed) + 0.05 * (hk.noise3(math.cos(th) * 2 + seed, math.sin(th) * 2, t * 4) - 0.5)
    k += 0.11 * math.exp(-(((th - crack[0] + math.pi) % TAU - math.pi) / 0.35) ** 2 - ((t - crack[1]) / 0.12) ** 2) * crack[3]
    k -= 0.1 * math.exp(-(((th - crack[2] + math.pi) % TAU - math.pi) / 0.1) ** 2 - ((t - 0.5) / 0.32) ** 2) * crack[3]
    return k


def log(a, b, r, seed, tones=BARK, seg=None, n=None, taper=0.9, weather=None, bend=0.03, cap=True, grain=(True, True)):
    """原木：16 段圓周、樹皮縱溝、疙瘩與一條乾裂的縫、微彎、兩端有年輪的切口。"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    d, dn, ua, va = _axes(a, b, Vector((0, 0, 1)) if abs(dn_y(a, b)) > 0.9 else UP)
    L = d.length
    lo = low()
    seg = seg or (8 if lo else 16)
    n = n or (1 if lo else max(2, round(L / 6)))
    bd = ua * rnd.uniform(-bend, bend) * L
    taper_k = rnd.uniform(taper, min(1.0, taper + 0.06))
    crack = (rnd.uniform(0, TAU), rnd.uniform(0.2, 0.8), rnd.uniform(0, TAU), 1.0 if rnd.random() < 0.7 else 0.0)
    ph = rnd.uniform(0, TAU)
    verts, radii = [], []
    for i in range(n + 1):
        s = i / n
        ctr = a + d * s + bd * math.sin(math.pi * s)
        rr = r * (1 - (1 - taper_k) * s)
        radii.append(rr)
        for j in range(seg):
            th = j / seg * TAU
            k = 1.0 if lo else _ring_scale(th, s, ph, crack)
            verts.append(ctr + (ua * math.cos(th) + va * math.sin(th)) * rr * k)
    hk.emit("paint", tone(tones, rnd), (verts, _tube_faces(n + 1, seg, cap)), weather=weather, ao=0.7, ao_range=6.0, sharp=40)
    if cap:
        for (end_i, sign), want in zip(((0, -1), (n, 1)), grain):
            if not want:
                continue
            ring = verts[end_i * seg:(end_i + 1) * seg]
            ctr = sum(ring, Vector()) / seg
            end_grain_disc(ctr + dn * sign * 0.03, ring, rnd)


def dn_y(a, b):
    return (Vector(b) - Vector(a)).normalized().y


def end_grain_disc(c, ring, rnd):
    """圓木切口：圓心偏一點，由外往內五圈年輪（外緣深色樹皮邊、淺色邊材、深色年輪、心材），有一條放射狀乾裂。"""
    base = rnd.choice(LOG_ENDS)
    off = Vector((rnd.uniform(-0.08, 0.08), rnd.uniform(-0.08, 0.08), rnd.uniform(-0.08, 0.08)))
    c = c + off * (ring[0] - c).length
    m = len(ring)
    if low():
        hk.emit("room", hk.shade(base, 0.95), ([c + (p - c) * 0.97 for p in ring] + [c], [[j, (j + 1) % m, m] for j in range(m)]), solid=False, ao=0.6)
        return
    fr = (0.97, 0.86, 0.58, 0.3, 0.0)
    cols = (0.52, 1.02, 0.84, 1.1)
    for k in range(len(fr) - 1):
        o = [c + (p - c) * fr[k] for p in ring]
        i2 = [c + (p - c) * fr[k + 1] for p in ring]
        if fr[k + 1] == 0.0:
            hk.emit("room", hk.shade(base, cols[k]), (o + [c], [[j, (j + 1) % m, m] for j in range(m)]), solid=False, ao=0.6)
        else:
            hk.emit("room", hk.shade(base, cols[k] * rnd.uniform(0.94, 1.04)), (o + i2, [[j, (j + 1) % m, m + (j + 1) % m, m + j] for j in range(m)]), solid=False, ao=0.6)
    if not low():
        j0 = rnd.randrange(m)
        p0, p1 = ring[j0], ring[(j0 + 1) % m]
        hk.emit("room", hk.shade(base, 0.35), ([c + (p0 - c) * 0.97, c + (p1 - c) * 0.97, c + (p0 - c) * 0.18], [[0, 1, 2]]), solid=False, ao=0.6)


def bolt(p, n, r=0.55, seed=0, stained=True):
    """六角頭螺栓加墊圈，朝 n 突出；下面登記鏽水痕。-low 版只留水痕的登記。"""
    r *= 0.62     # 螺栓頭約拳頭大就好，太大會像玩具
    n = Vector(n).normalized()
    if stained and abs(n.y) < 0.5:
        stain(Vector(p), n, hw=r * 0.9, length=6 + r * 4, power=0.9)
    if low():
        return
    m = n.to_track_quat("Z", "Y").to_matrix()
    verts, faces = hk.merge(hk.lathe([(r * 1.7, 0.0), (r * 1.7, 0.12), (r * 1.5, 0.14)], 12), hk.lathe([(r * 1.0, 0.14), (r * 1.0, 0.56), (r * 0.8, 0.62), (0.05, 0.62)], 6, 0.0))
    vf = hk.transform((verts, faces), m @ SWAP, p)
    hk.emit("iron", hk.shade(rnd_pick(RUSTY, seed), 0.95), vf, weather=W("iron", base=-99), ao=0.8, sharp=30)


def rnd_pick(tones, seed):
    return random.Random(seed).choice(tones)


def nail(p, n, seed=0, stained=True):
    """鐵釘頭：小圓錐帽，朝 n 突出。"""
    n = Vector(n).normalized()
    if stained and abs(n.y) < 0.5:
        stain(Vector(p), n, hw=0.35, length=5.0, power=0.7)
    if low():
        return
    m = n.to_track_quat("Z", "Y").to_matrix()
    vf = hk.transform(hk.lathe([(0.42, 0.0), (0.4, 0.08), (0.12, 0.2)], 6), m @ SWAP, p)
    hk.emit("iron", hk.shade(rnd_pick(RUSTY, seed), 0.8), vf, weather=W("iron", base=-99), ao=0.8, sharp=30)


def strap(a, b, w, seed, bolts=2, n=(0, 0, 1), key="iron"):
    """鐵片（扁鐵）：從 a 到 b，面朝 n，兩端與中間打螺栓。"""
    a, b = Vector(a), Vector(b)
    nn = Vector(n).normalized()
    beam(a + nn * 0.2, b + nn * 0.2, 0.4, w, seed, RUSTY, key, W("iron", base=-99), up=nn, warp=0.2, cham=0.04, step=3.0, end=False)
    for k in range(bolts):
        t = (k + 0.5) / bolts if bolts > 1 else 0.5
        if bolts > 1:
            t = 0.08 + 0.84 * k / (bolts - 1)
        bolt(a.lerp(b, t) + nn * 0.4, nn, 0.5, seed + k)


def boulder(c, r, seed, tones=STONE, key="ashlar", squash=0.7, lat=None, lon=None, weather=None):
    """石頭：球面放樣，兩層雜訊推出稜角與凹凸；key=rock 時給白色（遊戲端依高度上岩層色）。"""
    rnd = random.Random(seed)
    lat = lat or (4 if low() else 6)
    lon = lon or (6 if low() else 10)
    o = rnd.uniform(0, 50)
    rings = []
    for i in range(1, lat):
        phi = i / lat * math.pi
        ring = []
        for j in range(lon):
            th = j / lon * TAU
            dv = Vector((math.sin(phi) * math.cos(th), math.cos(phi), math.sin(phi) * math.sin(th)))
            k = 1 + 0.3 * (hk.noise3(dv.x * 1.4 + o, dv.y * 1.4, dv.z * 1.4) - 0.5) + 0.12 * (hk.noise3(dv.x * 3.1 + o, dv.y * 3.1, dv.z * 3.1) - 0.5)
            ring.append(Vector(c) + Vector((dv.x * r * k, dv.y * r * k * squash, dv.z * r * k * rnd.uniform(0.95, 1.05))))
        rings.append(ring)
    verts = [p for ring in rings for p in ring]
    faces = [[i * lon + j, i * lon + (j + 1) % lon, (i + 1) * lon + (j + 1) % lon, (i + 1) * lon + j] for i in range(len(rings) - 1) for j in range(lon)]
    faces.append(list(range(lon))[::-1])
    faces.append([(len(rings) - 1) * lon + j for j in range(lon)])
    color = hk.shade(0xffffff, rnd.uniform(0.75, 1.0)) if key == "rock" else tone(tones, rnd, 0.1)
    hk.emit(key, color, (verts, faces), weather=weather, ao=0.8, sharp=45)


def tin_sheet(o, along, across, length, width, seed, pitch=1.5, amp=0.34, thick=0.2, sag=0.0, rise=0.0, roll=0.0, nail_rows=(), nail_skip=0.12, base=0.0, torn=0.0, facing=None):
    """真的波浪鐵皮：波形斷面沿 along（順著坡）掃出，上下兩面都有、有厚度；
    sag 是兩根檁條之間的下垂、rise 是整片的微彎、roll 是 along 盡頭的邊往上捲起的高度、torn 是盡頭一個角缺掉的大小。
    nail_rows 是釘在哪幾道檁條上（沿 along 的比例），每隔一個波峰一支鐵釘，有幾支掉了；
    鐵釘下面順著波谷往下染出鏽色。回傳這片的上表面法線。"""
    rnd = random.Random(seed)
    o, al, ac = Vector(o), Vector(along).normalized(), Vector(across).normalized()
    nrm = ac.cross(al).normalized()
    if (nrm.dot(facing) < 0) if facing is not None else (nrm.y < 0):
        nrm = -nrm
    lo = low()
    ppw = 3 if lo else 6
    pitch = pitch * (4.0 if lo else 1.0)
    waves = max(2, round(width / pitch))
    cols = waves * ppw + 1
    rows = 2 if lo else max(4, round(length / 6) + 1)
    dent = rnd.uniform(0, 9)

    def surf(s, w, crest=False):
        lift = amp * (1.0 if crest else math.sin(w * waves * TAU))
        lift *= 1 + 0.18 * (hk.noise3(s * 3 + dent, w * 9, 1.0) - 0.5)
        lift += -sag * math.sin(math.pi * s) * (0.6 + 0.4 * math.sin(w * math.pi)) + rise * math.sin(w * math.pi)
        if roll and s > 0.9:
            lift += roll * ((s - 0.9) / 0.1) ** 2
        return o + al * (s * length) + ac * (w * width) + nrm * lift

    top, bot = [], []
    for i in range(rows):
        for j in range(cols):
            p = surf(i / (rows - 1), j / (cols - 1))
            top.append(p)
            bot.append(p - nrm * thick)
    m = rows * cols
    idx = lambda i, j: i * cols + j
    gap = max(1, int(cols * torn / width)) if torn else 0
    faces = []
    for i in range(rows - 1):
        for j in range(cols - 1):
            if gap and i >= rows - 2 and j >= cols - 1 - gap:
                continue
            faces.append([idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)])
            faces.append([m + idx(i, j), m + idx(i, j + 1), m + idx(i + 1, j + 1), m + idx(i + 1, j)])
    for i in range(rows - 1):
        for j in (0, cols - 1):
            faces.append([idx(i, j), m + idx(i, j), m + idx(i + 1, j), idx(i + 1, j)])
    for j in range(cols - 1):
        for i in (0, rows - 1):
            if gap and i == rows - 1 and j >= cols - 1 - gap:
                continue
            faces.append([idx(i, j), idx(i, j + 1), m + idx(i, j + 1), m + idx(i, j)])
    nails = []
    if not lo:
        for s in nail_rows:
            for k in range(0, waves, 2):
                if rnd.random() > nail_skip:
                    nails.append(surf(s, (k + 0.25) / waves, True))
    w = W("tin", base=base, nails=nails, down=al.copy())
    hk.emit("roof", tone(TIN, rnd, 0.05), (top + bot, faces), weather=w, solid=True, ao=0.7, ao_range=6.0, sharp=50)
    for p in nails:
        nail(p, nrm, seed, stained=False)
    return nrm


def tin_wall(a, b, height, seed, out, piece=3.0, gaps=(), pitch=1.0, base=0.0):
    """一面浪板牆：沿著水平線 a→b 立一片片直條浪板（每片約 piece 寬，一片壓一個波），門洞 gaps 留空；
    height(p) 給那一片的高度（屋頂是斜的，牆頂跟著斜），out 是牆朝外的方向。"""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    dn = d / L
    cuts = [0.0]
    for g0, g1 in sorted(gaps):
        cuts += [g0, g1]
    cuts.append(L)
    seg = 0
    for i in range(0, len(cuts), 2):
        s0, s1 = cuts[i], cuts[i + 1]
        n = 1 if low() else max(1, round((s1 - s0) / piece))
        for k in range(n):
            u0 = s0 + (s1 - s0) * k / n
            u1 = s0 + (s1 - s0) * (k + 1) / n + (0.0 if k == n - 1 else 0.5)
            mid = a + dn * (u0 + u1) / 2
            h = height(mid)
            tin_sheet(a + dn * u0 + Vector((0, h, 0)), (0, -1, 0), dn, h, u1 - u0, seed + seg, pitch=pitch, thick=0.18, nail_rows=(0.2, 0.8), nail_skip=0.3, base=base, facing=out)
            seg += 1


def tube_line(key, color, pts, r, seg=8, weather=None, ao=0.8):
    hk.emit(key, color, hk.tube(pts, r, seg), weather=weather, ao=ao)


# ---------- 沿路大量複製的模組：鐵軌、木棧台木架 ----------

def rail_profile():
    """工字軌的斷面：寬底、細腰、圓頂的軌頭（軌頭頂面用橢圓弧 16 段）。"""
    head = [(0.5 * math.cos(i / 16 * math.pi), 0.86 + 0.26 * math.sin(i / 16 * math.pi)) for i in range(17)]
    return [(-0.8, 0), (0.8, 0), (0.8, 0.16), (0.22, 0.3), (0.22, 0.7)] + head + [(-0.22, 0.7), (-0.22, 0.3), (-0.8, 0.16)]


RAIL_TO_WORLD = Matrix(((0, 0, 1), (0, 1, 0), (1, 0, 0)))   # 斷面的 x → 世界 z，擠出的 z → 世界 x（鐵軌沿 x）


def rail(z, x0, x1, y, seed):
    pts = rail_profile() if not low() else [(-0.8, 0), (0.8, 0), (0.22, 0.4), (0.22, 0.7), (0.5, 0.9), (0.4, 1.12), (-0.4, 1.12), (-0.5, 0.9), (-0.22, 0.7), (-0.22, 0.4)]
    vf = hk.transform(hk.extrude(pts, x0, x1), RAIL_TO_WORLD, (0, y, z))
    hk.emit("iron", hk.shade(rnd_pick(RUSTY, seed), 0.92), fine(vf, 3.0) if not low() else vf, weather=W("iron", base=0.0), ao=0.8, sharp=30)


def track_span():
    """一段 12 長的鐵軌：兩根鋸過的舊枕木（有裂、有切口年輪）、兩根圓頂工字軌、墊板、道釘、魚尾板與螺栓、壓實的道碴。原點在枕木底面中心，沿本地 x。"""
    rnd = random.Random(5)
    wd = W("wood", base=0.0, top=2.0)
    for k, x in enumerate((-3, 3)):
        a = (x, 0.6, -5.5 + rnd.uniform(-0.1, 0.1))
        beam(a, (x + rnd.uniform(-0.05, 0.05), 0.6, 5.5), 1.2, 2.4, 600 + k, WOOD, "timber", wd, warp=0.6)
    for z in (-3.2, 3.2):
        rail(z, -6.1, 6.1, 1.2, int(z * 10))
        for x in (-3, 3):   # 墊板與道釘
            if low():
                continue
            hk.emit("iron", 0x9a8a7c, hk.cuboid(x - 0.9, x + 0.9, 1.2, 1.35, z - 1.2, z + 1.2), weather=W("iron", base=0.0), ao=0.8)
            for s in (-1, 1):
                hk.emit("iron", 0x8a7060, hk.cuboid(x + s * 0.5 - 0.16, x + s * 0.5 + 0.16, 1.35, 1.8, z + s * 0.8 - 0.16, z + s * 0.8 + 0.16), weather=W("iron", base=0.0), ao=0.8)
                hk.emit("iron", 0x8a7060, hk.cuboid(x + s * 0.5 - 0.3, x + s * 0.5 + 0.3, 1.78, 1.92, z + s * 0.8 - 0.28, z + s * 0.8 + 0.28), weather=W("iron", base=0.0), ao=0.8)
        for s in (-1, 1):   # 魚尾板與螺栓（接頭在這段的尾端）
            hk.emit("iron", 0x9a8878, hk.bevel_box(3.2, 0.55, 0.22, 0.05, (6, 1.45, z + s * 0.4)), weather=W("iron", base=0.0), ao=0.8)
            for bx in (5, 7):
                bolt((bx, 1.72, z + s * 0.52), (0, 0, s), 0.2, int(bx * 10 + z))
    for i in range(3 if low() else 12):   # 枕木之間壓實的道碴
        boulder((rnd.uniform(-6, 6), 0.1, rnd.uniform(-5.2, 5.2)), rnd.uniform(0.5, 0.95), 700 + i, STONE, "ashlar", 0.55, weather=W("stone", base=0.0))


def trestle_top():
    """木棧台木架的頂部：帽樑、短柱頭、角撐，接頭有鐵片和螺栓。原點在帽樑頂面中心（＝枕木底），木架橫跨本地 z。"""
    wd = W("wood", base=-12.0, top=2.0)
    beam((0, -1.3, -9.5), (0, -1.3, 9.5), 2.6, 2.8, 650, WOOD, "timber", wd, warp=0.5)
    for s in (-1, 1):
        beam((0, -5.2, s * 7), (0, -2.6, s * 7), 2.4, 2.4, 655 + s, WOOD, "timber", wd, up=Vector((1, 0, 0)), n=1)
        beam((0, -9, s * 7.2), (0, -2.8, s * 3), 1.3, 1.5, 660 + s, WOOD, "timber", wd, warp=0.3)
        for x in (-1, 1):   # 帽樑兩側各一塊鐵片壓住柱頭，螺栓穿過
            strap((x * 1.45, -0.4, s * 7), (x * 1.45, -4.6, s * 7), 1.6, 670 + x + s * 4, 2, (x, 0, 0))
    for s in (-1, 1):   # 帽樑上的兩根縱樑頭（橋樑本身靠鐵軌模組的枕木）
        beam((-3, 0.5, s * 3.4), (3, 0.5, s * 3.4), 1.4, 2.2, 680 + s, WOOD, "timber", wd, warp=0.3)


def trestle_bay():
    """可以往下疊的一節木架（高 12）：兩根立柱、前後 X 形斜撐、底部橫木，接頭用螺栓與鐵片。原點在這節的頂面中心。"""
    wd = W("wood", base=-12.0, top=0.0)
    for s in (-1, 1):
        beam((0, -12, s * 7), (0, 0, s * 7), 2.4, 2.4, 690 + s, WOOD, "timber", wd, up=Vector((1, 0, 0)), warp=0.3)
    for k, x in enumerate((-1.5, 1.5)):
        for s in (-1, 1):
            beam((x, -11, s * 7.5), (x, -1, -s * 7.5), 1.6, 0.6, 700 + k * 2 + s, WOOD, "timber", wd, warp=0.4)
        beam((x, -11.6, -8.5), (x, -11.6, 8.5), 1.6, 0.7, 710 + k, WOOD, "timber", wd, up=UP, warp=0.3)
    for s in (-1, 1):
        for x in (-1, 1):
            bolt((x * 1.85, -6.0, s * 7), (x, 0, 0), 0.5, 720 + x + s * 4)
            bolt((x * 1.85, -11.6, s * 7), (x, 0, 0), 0.5, 730 + x + s * 4)
            strap((x * 1.9, -10.0, s * 7), (x * 1.9, -12.0, s * 7), 1.4, 740 + x + s * 4, 1, (x, 0, 0))


# ---------- 礦場：坑口 ----------

def earth(x0, x1, z0, z1, top, bottom, step=3.0):
    """一塊土石：上面是高度函數，四邊垂直落到 bottom，把坑口和岩壁之間填滿（遊戲端依高度乘上岩層色，所以是白的）。"""
    step = step * (3.2 if low() else 1.0)
    nx, nz = max(2, int((x1 - x0) / step)), max(2, int((z1 - z0) / step))
    cols = nz + 1
    up = [Vector((x0 + (x1 - x0) * i / nx, 0, z0 + (z1 - z0) * j / nz)) for i in range(nx + 1) for j in range(cols)]
    for p in up:
        p.y = max(top(p.x, p.z), bottom + 0.5)
    down = [Vector((p.x, bottom, p.z)) for p in up]
    m = len(up)
    idx = lambda i, j: i * cols + j
    faces = [[idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)] for i in range(nx) for j in range(nz)]
    edge = [idx(0, j) for j in range(cols)] + [idx(i, nz) for i in range(1, nx + 1)] + [idx(nx, j) for j in range(nz - 1, -1, -1)] + [idx(i, 0) for i in range(nx - 1, 0, -1)]
    for k in range(len(edge)):
        a, b = edge[k], edge[(k + 1) % len(edge)]
        faces.append([a, b, m + b, m + a])
    hk.emit("rock", 0xFFFFFF, (up + down, faces), solid=False, ao=0.8, sharp=60)


def lantern(p, seed):
    """礦工的掛燈：鉤子、帽蓋、四根立柱的燈籠框，玻璃罩（會反射）和裡面發光的燈芯。"""
    x, y, z = p
    if low():
        hk.emit("pane", 0x9ab0b8, hk.lathe([(0.05, -3.0), (1.1, -2.6), (1.1, -0.4), (0.05, 0.0)], 8, y), solid=True, ao=1.0)
        hk.emit("glow", 0xffc46a, hk.lathe([(0.05, 0.0), (0.45, 0.6), (0.05, 1.8)], 6, y - 2.7), solid=True, ao=1.0)
        return
    tube_line("iron", 0x8a7a6a, [(x, y + 4, z), (x, y + 0.6, z)], 0.18, 8, W("iron"))
    hk.emit("iron", 0x8a7e72, hk.lathe([(1.5, 0), (1.5, 0.15), (0.9, 0.55), (0.3, 0.8)], 24, y), weather=W("iron"), ao=0.8)
    for a in range(4):
        q = (x + math.cos(a * math.pi / 2 + 0.78) * 1.15, z + math.sin(a * math.pi / 2 + 0.78) * 1.15)
        tube_line("iron", 0x8a7e72, [(q[0], y - 3.0, q[1]), (q[0], y, q[1])], 0.1, 6, W("iron"))
    hk.emit("pane", 0x9ab0b8, hk.lathe([(0.05, -3.0), (1.0, -3.0), (1.2, -2.0), (1.2, -0.8), (1.0, 0.0), (0.05, 0.0)], 24, y), solid=True, ao=1.0)
    hk.emit("glow", 0xffc46a, hk.lathe([(0.35, 0.0), (0.5, 0.5), (0.35, 1.4), (0.05, 1.8)], 12, y - 2.7), solid=True, ao=1.0)
    hk.emit("iron", 0x6a5e54, hk.lathe([(1.2, 0), (1.2, 0.3)], 24, y - 3.3), weather=W("iron"), ao=0.8)


def mine_portal():
    """坑口：兩根粗原木立柱（16 段圓周，柱腳壓在毛石上）、頂樑和楔木，頂上壓一排原木，兩根斜撐，鐵扣與螺栓下有鏽水痕；
    坑內是越來越暗的原木支架、擋土板和鐵軌，掛一盞反光玻璃的提燈。兩旁土石坡接進岩壁。原點在坑口地面中心，正面朝 +z。"""
    lo = low()
    wl = W("wood", base=0.0, top=45.0)
    # 坑道內襯：兩側、頂上和盡頭都是暗色，從門框看進去是一條黑的坑道，不會透出後面的岩壁
    hk.emit("room", 0x060404, hk.cuboid(-18, 18, -2, 36, -33, -31), solid=True, ao=1.0)
    for s in (-1, 1):
        hk.emit("room", 0x120D0A, hk.cuboid(s * 17.6 - 0.5, s * 17.6 + 0.5, -1, 36, -32, 0), solid=True, ao=1.0)
    hk.emit("room", 0x120D0A, hk.cuboid(-18, 18, 34.7, 35.7, -32, 0), solid=True, ao=1.0)
    # 坑內的支架：越裡面越暗，兩側擋土板是一塊塊不同寬度的舊板
    frames = (-6,) if lo else (-4, -11, -18, -25)
    for k, z in enumerate(frames):
        dark = 0.85 - k * (0.2 if not lo else 0.4)
        col = lambda tones, sd: hk.shade(random.Random(sd).choice(tones), max(0.2, dark))
        for s in (-1, 1):
            log((s * 14.5, -1, z), (s * 13.5, 31, z), 1.8 - k * 0.1, 40 + k * 2 + s, (col(BARK, 40 + k),), weather=wl, grain=(False, False))
        log((-16, 31.5, z), (16, 31.5, z), 1.9, 50 + k, (col(BARK, 50 + k),), weather=wl, cap=False)
        if not lo:
            rnd = random.Random(60 + k)
            for j in range(5):   # 頂上的背板
                x0 = -14 + j * 6
                beam((x0, 33.3, z - 3.4), (x0 + rnd.uniform(-0.2, 0.2), 33.3, z + 3.4), 0.8, 5.6, 60 + k * 9 + j, (col(WOOD, 60 + k * 9 + j),), "timber", wl, step=0)
            for s in (-1, 1):
                for j in range(4):
                    beam((s * 15.8, j * 7.6 + 0.4, z - 3.4), (s * 15.8, j * 7.6 + 0.4, z + 3.4), 6.6, 0.8, 90 + k * 9 + j + s, (col(WOOD, 90 + k * 9 + j + s),), "timber", wl, up=UP, step=0)
    # 洞內地面和延伸進去的軌道、枕木
    hk.emit("room", 0x2A1E16, hk.cuboid(-17, 17, -1.0, -0.2, -32, 1), solid=True, ao=1.0)
    for z in (-3.2, 3.2):
        hk.emit("iron", 0x3a2e26, hk.cuboid(z - 0.45, z + 0.45, -0.2, 1.0, -30, 0), weather=W("iron"), ao=1.0)
    for k in range(1 if lo else 5):
        beam((-5.5, 0.4, -3 - k * 6), (5.5, 0.4, -3 - k * 6), 0.8, 2.4, 80 + k, (hk.shade(0xc8c0b0, 0.7 - k * 0.12),), "timber", wl, step=0)
    # 正面框架：粗立柱略往內斜，柱腳壓在毛石上，柱腳有泥污
    rnd = random.Random(7)
    for s in (-1, 1):
        log((s * 18, -2, 1), (s * 16.2, 34, 1), 2.6, 3 + s, weather=wl, grain=(False, False))
        for k in range(1 if lo else 3):
            boulder((s * 17.8 + rnd.uniform(-2.6, 2.6), 0.4, 1 + rnd.uniform(-2.2, 2.2)), rnd.uniform(1.6, 2.6), 810 + k + s * 10, weather=W("stone"))
        # 楔木：頂樑和立柱之間打進去的木楔
        beam((s * 15.4, 33.0, 1), (s * 15.4, 34.6, 1), 3.4, 4.6, 830 + s, WOOD, "timber", wl, up=Vector((1, 0, 0)), n=1)
        # 斜撐：兩端各有鐵片和螺栓
        log((s * 16.8, 22, 2.8), (s * 9, 34.5, 2.8), 1.1, 20 + s, weather=wl, grain=(False, False))
        bolt((s * 16.2, 22.4, 4.0), (0, 0, 1), 0.55, 840 + s)
        bolt((s * 9.4, 34.1, 4.0), (0, 0, 1), 0.55, 845 + s)
    log((-25, 36.4, 1), (25, 35.8, 1), 2.9, 7, weather=wl)
    for s in (-1, 1):   # 頂樑兩端的鐵扣和螺栓
        strap((s * 17.2, 33.4, 3.7), (s * 17.2, 38.6, 3.7), 5.4, 850 + s, 3, (0, 0, 1))
        for k in range(4):
            bolt((s * 17.2 + (k - 1.5) * 1.2, 36.0, 3.95), (0, 0, 1), 0.5, 860 + k + s * 8)
    # 頂上壓一排原木，伸出前面
    for j in range(3 if lo else 9):
        x = -21 + j * (21 if lo else 5.2) + rnd.uniform(-0.4, 0.4)
        log((x, 39.6 + rnd.uniform(-0.3, 0.3), 6 + rnd.uniform(-1.5, 1.5)), (x + rnd.uniform(-1, 1), 39.2, -14), 1.5, 100 + j, weather=wl, grain=(True, False))
    lantern((6, 33.4, 3.2), 5)
    # 開挖出來的土石坡：坑口兩側、頂上和後方用一整片土石包住，往後一路接進岩壁
    def top(x, z):
        base = 45 + max(0.0, -z - 1) * 0.32
        side = 1 - smooth(20, 40, abs(x))
        front = 1 - smooth(-2, 14, z)
        n = fbm(Vector((x / 16, z / 16, 0.5)) + Vector((3.3, 1.1, 0)), 3) * 6 + fbm(Vector((x / 5, z / 5, 2.5)), 2) * 1.5
        return max(-3.0, base * side * front + n * (side * front + 0.15))
    for x0, x1, z0, z1, bottom in ((-42, -19.5, -31.5, 15, -3), (19.5, 42, -31.5, 15, -3), (-42, 42, -60, -31.5, -3), (-19.5, 19.5, -31.5, -0.5, 35.6)):
        earth(x0, x1, z0, z1, top, bottom)
    rnd = random.Random(23)
    for i in range(2 if lo else 16):   # 坡上和坡腳的岩塊
        s = -1 if i % 2 else 1
        x, z, r = s * rnd.uniform(21, 32), rnd.uniform(-6, 8), rnd.uniform(2, 5.5)
        boulder((x, top(x, z) - r * 0.3, z), r, 300 + i, key="rock")
    for i in range(0 if lo else 4):
        x, z = rnd.uniform(-20, 20), rnd.uniform(-8, -2)
        boulder((x, top(x, z) - 1, z), rnd.uniform(2.5, 4.5), 400 + i, key="rock")
    for i in range(0 if lo else 8):   # 坑口前散落的碎石
        boulder((rnd.uniform(-22, 22), 0, rnd.uniform(3, 16)), rnd.uniform(0.6, 1.8), 500 + i, STONE, "ashlar", weather=W("stone"))


# ---------- 礦場：卸礦平台 ----------

ORE = tuple(hk.shade(t, 0.62) for t in STONE)   # 礦石：偏暗


def roof_y(x):
    """卸礦平台鐵皮棚的屋面高度（往 +x 升高）。"""
    return 20.8 + 4.6 * (x + 19) / 22


def tipple():
    """卸礦平台：疊著補丁的舊木板面（釘子、翹起、換過的新板）、縱橫的大樑、木漏斗加鐵箍、生鏽的斜槽、車擋、扶手，
    和一個真的波浪鐵皮棚（三片搭接的浪板，有鏽斑、釘子、下垂與捲起的邊、缺角）。原點在板面底（＝軌道高），軌道從 -x 進來。"""
    lo = low()
    rnd = random.Random(31)
    wd = W("wood", base=-30.0, top=26.0)
    # 主樑與橫樑
    for z in (-18, -6, 6, 18):
        beam((-18, -1.3, z), (18, -1.3, z), 2.6, 2.6, 800 + z, WOOD, "timber", wd, warp=0.5)
    for x in ((0,) if lo else (-15, 0, 15)):
        beam((x, -3.9, -20.5), (x, -3.9, 20.5), 2.6, 2.4, 810 + x, WOOD, "timber", wd, warp=0.4)
    # 板面：一塊塊寬窄不同、翹起的木板，有一塊是新換的、一塊斷成兩截，釘子打在大樑上
    for k in range(3 if lo else 9):
        zc = (k - 1) * 13.2 if lo else (k - 4) * 4.4
        wdt = 13.2 if lo else rnd.choice((3.7, 3.9, 4.1, 4.3))
        tones = (0xf4ecda,) if k == 6 else WOOD
        if k == 2 and not lo:
            beam((-18, 0.65, zc), (-1.5, 0.65, zc), 1.3, wdt, 820 + k, tones, "timber", wd, warp=0.6, step=0)
            beam((1.5, 0.62, zc + 0.1), (18, 0.66, zc), 1.3, wdt, 830 + k, tones, "timber", wd, warp=0.6, step=0)
        else:
            beam((-18, 0.65, zc), (18, 0.65, zc), 1.3, wdt, 820 + k, tones, "timber", wd, warp=0.7, step=0)
        if not lo:
            for x in (-15, 0, 15):
                for dz in (-1.1, 1.1):
                    if k == 2 and abs(x) < 3:
                        continue
                    nail((x + rnd.uniform(-0.3, 0.3), 1.3, zc + dz), (0, 1, 0), 840 + k)
    # 漏斗：倒梯形的木箱，掛在平台尾端下面，板子一片片，外面箍三道鐵箍
    segs = 1 if lo else 6
    for j in range(segs):
        t0, t1 = j / segs, (j + 1) / segs
        t = (t0 + t1) / 2
        w = 8 - 5 * t
        y = -1 - 13 * t
        slope = 13 / 5
        for s in (-1, 1):
            beam((10 - w, y, s * w), (10 + w, y, s * w), 14.6 / segs, 0.8, 850 + j * 3 + s, WOOD, "timber", wd, up=Vector((0, slope, -s)), warp=0.3, step=0)
            beam((10 + s * w, y, -w), (10 + s * w, y, w), 14.6 / segs, 0.8, 870 + j * 3 + s, WOOD, "timber", wd, up=Vector((-s, slope, 0)), warp=0.3, step=0)
    for t in () if lo else (0.2, 0.55, 0.88):
        w = 8 - 5 * t + 0.55
        y = -1 - 13 * t
        for s in (-1, 1):
            strap((10 - w, y, s * w), (10 + w, y, s * w), 1.1, 890 + int(t * 10) + s, 3, (0, 0.35, s * 0.94))
            strap((10 + s * w, y, -w), (10 + s * w, y, w), 1.1, 895 + int(t * 10) + s, 3, (s * 0.94, 0.35, 0))
    for s in (-1, 1):
        for zz in (-1, 1):
            tube_line("iron", 0x8a7a6a, [(10 + s * 8.5, 0, zz * 8.5), (10 + s * 3.4, -15, zz * 3.4)], 0.6, 6 if lo else 16, W("iron", base=-15.0))
    # 漏斗下面的斜槽（生鏽的鐵板槽）與閘門
    beam((10, -14.5, 0), (22, -21, 0), 0.3, 5.6, 910, RUSTY, "iron", W("iron", base=-22.0), warp=0.2, cham=0.05, step=2.8, end=False)
    for s in () if lo else (-1, 1):
        beam((10, -13.4, s * 2.7), (22, -19.9, s * 2.7), 2.4, 0.3, 912 + s, RUSTY, "iron", W("iron", base=-22.0), warp=0.2, cham=0.05, step=2.8, end=False)
    hk.emit("iron", 0x9a8878, hk.bevel_box(0.5, 5, 6.2, 0.1, (10, -19.5, 0)), weather=W("iron", base=-22.0), ao=0.8)
    tube_line("iron", 0x8a7a6a, [(10, -12, 3.4), (10, -2, 3.4)], 0.25, 6 if lo else 12, W("iron"))
    # 平台上漏斗口的鐵格柵
    for k in range(3 if lo else 6):
        hk.emit("iron", hk.shade(rnd_pick(RUSTY, k), 0.9), hk.bevel_box(0.5, 0.6, 15, 0.1, (4 + k * (4.8 if lo else 2.4), 1.3, 0)), weather=W("iron", base=-30.0), ao=0.8)
    # 車擋：軌道盡頭的枕木堆
    for k in range(1 if lo else 3):
        beam((-1, 2.0 + k * 1.4, -5.5), (-1, 2.0 + k * 1.4, 5.5), 1.4, 2.4, 930 + k, WOOD, "timber", wd, warp=0.4)
    # 扶手：兩側的舊木柱與兩道橫木，其中一側有一段橫木掉下來
    for s in (-1, 1):
        for k in range(5):
            x = -16 + k * 8
            if lo and k % 4:
                continue
            beam((x, 1.3, s * 19), (x, 11.8, s * 19), 1.4, 1.4, 940 + k + s * 7, WOOD, "timber", wd, up=Vector((1, 0, 0)), warp=0.4)
        beam((-17, 11.0, s * 19.4), (17, 11.0, s * 19.4), 1.2, 1.2, 950 + s, WOOD, "timber", wd, warp=0.5)
        if lo:
            continue
        if s > 0:
            beam((-17, 6.2, s * 19.4), (-1, 6.2, s * 19.4), 0.9, 0.9, 955, WOOD, "timber", wd, warp=0.5)
            beam((1, 6.0, s * 19.4), (17, 3.4, s * 19.8), 0.9, 0.9, 956, WOOD, "timber", wd, warp=0.5)   # 一端脫釘、垂下來
        else:
            beam((-17, 6.2, s * 19.4), (17, 6.2, s * 19.4), 0.9, 0.9, 957 + s, WOOD, "timber", wd, warp=0.5)
        for k in range(5):
            nail((-16 + k * 8, 11.0, s * 20.1), (0, 0, s), 960 + k)
    # 棚子：四根粗原木柱、側邊斜梁與檁條
    for x in (-16, 0):
        for z in (-18, 18):
            log((x, 1, z), (x, roof_y(x) - 1.6, z), 1.1, 850 + x + z, weather=wd, grain=(False, False))
    for z in (-18, 18):
        log((-18.5, roof_y(-18.5) - 1.8, z), (2.5, roof_y(2.5) - 1.8, z), 1.0, 870 + z, weather=wd, n=2, grain=(True, False))
    for x in (-17.5, -7.5, 1.5):
        beam((x, roof_y(x) - 0.9, -20.5), (x, roof_y(x) - 0.9, 20.5), 1.4, 1.8, 880 + x, WOOD, "timber", wd, warp=0.4)
    for x, z in () if lo else ((-16, -18), (0, 18)):   # 柱頭的斜撐
        beam((x, roof_y(x) - 8, z * 0.8), (x, roof_y(x) - 1.6, z), 1.0, 1.2, 890 + x + z, WOOD, "timber", wd)
    # 三片搭接的浪板：順著屋面往下（-x），每片寬約 14、搭接約一個波；一片下緣捲起、一片缺一個角
    down = Vector((-22.5, -roof_y(3) + roof_y(-19), 0)).normalized()
    for k in range(3):
        z0 = -21 + k * 13.7
        o = Vector((3.0, roof_y(3.0) + 0.2 * (k % 2), 0)) + Vector((0, 0, z0))
        tin_sheet(o, down, (0, 0, 1), 22.6, 15.0, 900 + k, sag=0.35 + 0.2 * k, rise=0.12 * k, roll=(1.1 if k == 0 else 0.0), nail_rows=(0.05, 0.5, 0.95), torn=(3.2 if k == 2 else 0.0), base=-40.0)
    # 平台上的雜物：一堆礦石
    for i in range(1 if lo else 6):
        boulder((rnd.uniform(5, 14), 1.4, rnd.uniform(-6, 6)), rnd.uniform(0.8, 1.7), 890 + i, ORE, "ashlar", weather=W("stone", base=0.0))


# ---------- 礦場：井架 ----------

def rope_wrap(cx, cz, y0, y1, r, turns, seed, rr=0.2):
    """繩子一圈圈纏在直立的柱子上（螺旋）。-low 版省略。"""
    if low():
        return
    n = turns * 10
    pts = [(cx + math.cos(i / 10 * TAU) * r, y0 + (y1 - y0) * i / n, cz + math.sin(i / 10 * TAU) * r) for i in range(n + 1)]
    tube_line("cloth", hk.shade(0xc8b48a, 0.8 + 0.2 * random.Random(seed).random()), pts, rr, 6, W("wood", base=-99), 0.8)


WHEEL_AXIS = Matrix(((1, 0, 0), (0, 0, 1), (0, 1, 0)))   # lathe 繞 y 軸，把它轉成繞 z 軸（天輪的輪軸）


def sheave(center, seed):
    """天輪：兩邊高起的輪緣夾一條凹槽，8 組輻條，輪轂、輪軸與軸承。圓周 32 段。"""
    lo = low()
    seg = 12 if lo else 32
    rim = [(6.5, -0.75), (6.5, -0.45), (5.75, -0.12), (5.75, 0.12), (6.5, 0.45), (6.5, 0.75), (5.2, 0.6), (5.2, -0.6), (6.5, -0.75)]
    if lo:
        rim = [(6.5, -0.75), (5.6, 0.0), (6.5, 0.75), (5.2, 0.6), (5.2, -0.6), (6.5, -0.75)]
    wi = W("iron", base=-99)
    hk.emit("iron", hk.shade(rnd_pick(RUSTY, seed), 0.9), hk.transform(hk.lathe(rim, seg), WHEEL_AXIS, center), weather=wi, solid=True, ao=0.8, sharp=40)
    for k in range(2 if lo else 8):
        a = (k + 0.5) / (2 if lo else 8) * TAU * (1 if lo else 1) / (2 if lo else 1)
        for z in (0.0,) if lo else (-0.35, 0.35):
            beam(Vector(center) + Vector((math.cos(a) * 1.2, math.sin(a) * 1.2, z * 2.2)), Vector(center) + Vector((math.cos(a) * 5.4, math.sin(a) * 5.4, z)), 0.5, 0.55, seed + k, RUSTY, "iron", wi, up=Vector((0, 0, 1)), cham=0.06, step=0, end=False)
    if lo:
        return
    hk.emit("iron", 0x6a5a50, hk.transform(hk.lathe([(0.1, -1.2), (1.3, -1.2), (1.3, 1.2), (0.1, 1.2)], 24), WHEEL_AXIS, center), weather=wi, solid=True, ao=0.8)
    tube_line("iron", 0x6a5e54, [Vector(center) + Vector((0, 0, -3.3)), Vector(center) + Vector((0, 0, 3.3))], 0.5, 6 if lo else 12, wi)


def headframe():
    """小型木造井架：四根往上收的鋸木主柱加 X 形斜撐與鐵螺栓、往後撐住天輪的斜腿（腳下壓毛石）、頂上平台與 32 段的天輪、爬梯，
    井口有石砌圈與木蓋，後面的捲揚機房是直板牆加浪板屋頂。原點在井口地面中心，鋼索往 -x 斜下去。"""
    lo = low()
    H = 46
    wd = W("wood", base=0.0, top=H)
    X = Vector((1, 0, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            beam((sx * 7, -1, sz * 7), (sx * 3, H, sz * 3), 3.0, 3.0, 900 + sx * 2 + sz, WOOD, "timber", wd, up=X, warp=0.3)
    for k, y in enumerate((22,) if lo else (10, 22, 34)):
        w = 7 - 4 * y / H
        w2 = 7 - 4 * (y + 12) / H
        yt = min(y + 12, H - 2)
        for s in (-1, 1):
            beam((-w, y, s * w), (w, y, s * w), 1.4, 1.4, 910 + k * 4 + s, WOOD, "timber", wd, warp=0.3)
            beam((s * w, y, -w), (s * w, y, w), 1.4, 1.4, 914 + k * 4 + s, WOOD, "timber", wd, warp=0.3)
            beam((-w, y, s * w), (w2, yt, s * w2), 1.0, 1.0, 920 + k * 4 + s, WOOD, "timber", wd, warp=0.3)
            if not lo:
                beam((w, y, s * w), (-w2, yt, s * w2), 1.0, 1.0, 930 + k * 4 + s, WOOD, "timber", wd, warp=0.3)
                beam((s * w, y, -w), (s * w2, yt, w2), 1.0, 1.0, 935 + k * 4 + s, WOOD, "timber", wd, warp=0.3)
                for sz in (-1, 1):
                    bolt((s * w, y, sz * (w + 0.75)), (0, 0, sz), 0.55, 940 + k * 4 + s + sz * 2)
    # 斜腿：往後撐住天輪受的拉力，腳下壓毛石
    for sz in (-1, 1):
        beam((-26, -1, sz * 6), (-2.5, H - 3, sz * 3), 2.6, 2.6, 950 + sz, WOOD, "timber", wd, up=Vector((0, 0, 1)), warp=0.3)
        for k in range(1 if lo else 3):
            boulder((-26 + (k - 1) * 2.4, 0.6, sz * 6 + (k % 2 - 0.5) * 2), 2.8 - 0.4 * k, 960 + k + sz * 5, weather=W("stone"))
        if not lo:
            beam((-15, 20, sz * 5), (-5, 20, sz * 5.5), 1.2, 1.2, 970 + sz, WOOD, "timber", wd)
            bolt((-15.2, 20, sz * 5 + sz * 0.7), (0, 0, sz), 0.55, 975 + sz)
    # 頂部平台：舊木板鋪面、承梁，軸承座（鐵）架在短柱上
    for k in range(2 if lo else 5):
        z = (-2.0 + k * 4.0) if lo else (-3.6 + k * 1.8)
        beam((-4.5, H + 0.7, z), (4.5, H + 0.7, z), 1.4, 3.6 if lo else 1.7, 980 + k, WOOD, "timber", wd, warp=0.4, step=0)
    for s in (-1, 1):
        if not lo:
            beam((-4.5, H - 0.6, s * 3.5), (4.5, H - 0.6, s * 3.5), 1.2, 1.4, 990 + s, WOOD, "timber", wd, step=0)
        beam((0, H + 1.4, s * 2.6), (0, H + 6.6, s * 2.6), 3.0, 1.4, 992 + s, WOOD, "timber", wd, up=X, n=1)
        hk.emit("iron", 0x6a5e54, hk.bevel_box(3.2, 1.8, 1.8, 0.2, (0, H + 6.1, s * 2.6)), weather=W("iron", base=-99), ao=0.8)
        for bx in (-1.1, 1.1):
            bolt((bx, H + 7.9, s * 2.6), (0, 1, 0), 0.4, 995 + s)
    wc = Vector((0, H + 7, 0))
    sheave(wc, 1000)
    # 鋼索：從井口上來，順著溝槽繞過輪頂，再斜下去到捲揚機房
    leave = math.pi / 2 + 0.35
    steps = 4 if lo else 12
    rope = [wc + Vector((math.cos(leave * i / steps) * 5.85, math.sin(leave * i / steps) * 5.85, 0)) for i in range(steps + 1)] + [Vector((-29, 6, 0))]
    tube_line("iron", 0x3a322c, rope, 0.22, 6 if lo else 8, W("iron", base=-99))
    tube_line("iron", 0x3a322c, [Vector((5.85, 2, 0)), rope[0]], 0.22, 6 if lo else 8, W("iron", base=-99))
    # 捲揚機房：直板牆、橫向壓條、半開的板門，浪板屋頂往井架這邊傾斜
    def roof_h(x):
        return 9.0 - (x + 37) * 0.2
    wh = W("wood", base=0.0, top=9.0)
    # 牆是直條浪板（一片壓一個波）：背面、兩側（側牆的頂跟著屋頂斜）、正面（朝 +z 的一側開門洞）
    top_of = lambda p: roof_h(p.x) - 0.3
    tin_wall((-35.6, 0, -4.6), (-35.6, 0, 4.6), top_of, 1010, Vector((-1, 0, 0)), base=0.0)
    tin_wall((-26.4, 0, -4.6), (-26.4, 0, 4.6), top_of, 1020, Vector((1, 0, 0)), base=0.0)
    tin_wall((-35.6, 0, -4.6), (-26.4, 0, -4.6), top_of, 1030, Vector((0, 0, -1)), base=0.0)
    tin_wall((-35.6, 0, 4.6), (-26.4, 0, 4.6), top_of, 1040, Vector((0, 0, 1)), gaps=((2.8, 6.4),), base=0.0)
    for x, z in () if lo else ((-35.6, -4.6), (-35.6, 4.6), (-26.4, -4.6), (-26.4, 4.6)):   # 轉角的木柱
        beam((x, 0, z), (x, roof_h(x) - 0.1, z), 0.9, 0.9, 1050 + int(x + z), WOOD, "timber", wh, up=X, n=1, step=0, end=False)
    if not lo:
        for y in (2.2, 5.0):
            beam((-35.6, y, -4.8), (-35.6, y, 4.8), 0.5, 0.9, 1060 + int(y), WOOD, "timber", wh, up=UP, n=1)
        # 半開的板門：三塊直板加兩道橫條，繞右側門軸轉開約 60 度
        hx, hz, ang = -29.2, 4.6, 1.05
        for k in range(3):
            lx = -(k * 1.2 + 0.6)
            a0 = Vector((hx + lx * math.cos(ang), 0, hz + lx * math.sin(ang)))
            beam(a0, a0 + Vector((0, 5.3, 0)), 1.2, 0.7, 1070 + k, WOOD, "timber", wh, up=Vector((math.cos(ang), 0, math.sin(ang))), warp=0.3, n=1)
        for y in (1.0, 4.2):
            a0 = Vector((hx, y, hz))
            b0 = Vector((hx - 3.6 * math.cos(ang), y, hz - 3.6 * math.sin(ang)))
            strap(a0 + (b0 - a0) * 0.02 + Vector((0, 0, 0.3)), b0 + Vector((0, 0, 0.3)), 0.8, 1080 + int(y), 2, (math.sin(ang), 0, -math.cos(ang)))
    hk.emit("room", 0x0a0806, hk.cuboid(-35.0, -27.0, 0.1, 6.5, -4.0, 4.0), solid=True, ao=1.0)
    for i in range(0 if lo else 7):
        boulder((-35.8 + i * (9.4 if lo else 1.6), 0.5, 5.0 if i % 2 else -5.0), 1.1, 1090 + i, weather=W("stone"))
    for z in (0,) if lo else (-4.0, 0, 4.0):
        beam((-37.2, roof_h(-37.2) - 0.6, z), (-25.4, roof_h(-25.4) - 0.6, z), 1.0, 1.2, 1100 + int(z), WOOD, "timber", wh, n=2, step=0)
    tin_sheet((-37.5, 9.2, -5.6), (12.5, -2.5, 0), (0, 0, 1), 12.7, 11.2, 1110, sag=0.3, roll=0.9, nail_rows=(0.08, 0.5, 0.92), base=0.0)
    # 爬梯：沿 +z 那一面
    for s in () if lo else (-1, 1):
        beam((s * 1.4, 0, 8.2), (s * 1.4, H, 3.6), 0.8, 0.8, 1120 + s, WOOD, "timber", wd, up=X, warp=0.2)
    for k in range(0 if lo else int(H / 2.6)):
        t = k * (15 if lo else 2.6) / H
        beam((-1.5, k * (15 if lo else 2.6) + 1, 8.2 - 4.6 * t), (1.5, k * (15 if lo else 2.6) + 1, 8.2 - 4.6 * t), 0.55, 0.55, 1130 + k, WOOD, "timber", wd, step=0, n=1, end=False)
    # 井口：石砌圈與木蓋
    for i in range(0 if lo else 12):
        a = i / 12 * TAU
        boulder((math.cos(a) * 5, 0.2, math.sin(a) * 5), 1.6, 1140 + i, weather=W("stone"))
    for k in range(0 if lo else 4):
        beam((-5, 1.2, -3.3 + k * 2.2), (5, 1.2, -3.3 + k * 2.2), 0.8, 2.0, 1150 + k, WOOD, "timber", wd, warp=0.5, step=0)


# ---------- 吊橋 ----------

def rect_loop(x0, x1, y0, y1, z, r, seed):
    """繞著橋板斷面一圈的繩圈（四個圓角，各 4 點）。"""
    cr = 0.3
    pts = []
    for cx, cy, a0 in ((x1 - cr, y1 - cr, 0), (x0 + cr, y1 - cr, math.pi / 2), (x0 + cr, y0 + cr, math.pi), (x1 - cr, y0 + cr, 3 * math.pi / 2)):
        pts += [(cx + math.cos(a0 + i / 3 * math.pi / 2) * cr, cy + math.sin(a0 + i / 3 * math.pi / 2) * cr, z) for i in range(4)]
    hk.emit("cloth", hk.shade(0xc8b48a, 0.8 + 0.2 * random.Random(seed).random()), hk.tube(pts, r, 6, closed=True), ao=0.8)


def footbridge_tower():
    """吊橋的原木門形塔：兩根樹皮粗糙的原木立柱、上方橫樑、斜撐，接頭用繩子一圈圈纏緊，鐵片與螺栓下有鏽水痕，柱腳是毛石堆。
    原點在橋頭地面，橋往 +x 延伸，柱子在 z = ±7.5。"""
    lo = low()
    rnd = random.Random(81)
    wd = W("wood", base=-4.0, top=21.0)
    for s in (-1, 1):
        log((0, -4, s * 7.5), (0, 21, s * 7.3), 1.6, 2300 + s, weather=wd, grain=(False, True))
        rope_wrap(0, s * 7.4, 17.0, 19.6, 1.72, 6, 2301 + s)
        rope_wrap(0, s * 7.5, 5.0, 7.0, 1.72, 5, 2303 + s)
        log((-9, -2, s * 9), (-0.6, 15, s * 7.6), 0.9, 2310 + s, weather=wd, grain=(False, False))
        log((0, 12, s * 7.4), (0, 19, s * 3), 0.6, 2320 + s, weather=wd, grain=(False, False))
        for i in range(2 if lo else 7):
            a = i / (2 if lo else 7) * TAU
            boulder((math.cos(a) * 3.2, rnd.uniform(-0.5, 1.5), s * 7.5 + math.sin(a) * 3.2), rnd.uniform(1.4, 2.4), 2330 + i + s * 20, weather=W("stone", base=-1.0))
        log((-16, -3, s * 9), (-15, 4, s * 9), 0.8, 2350 + s, weather=wd, grain=(False, True))
        tube_line("cloth", 0xa89470, [(-15.2, 3.2, s * 9), (-9.0, 11.0, s * 8.4), (-0.5, 20.6, s * 7.4)], 0.3, 6 if lo else 10, None)
        strap((-0.4, 8.6, s * 9.1 + s * 0.2), (-0.4, 11.4, s * 9.1 + s * 0.2), 1.4, 2360 + s, 2, (-1, 0, 0))
        bolt((-0.7, 14.2, s * 8.2), (-1, 0, 0), 0.5, 2365 + s)
    log((0.3, 19.2, -10.5), (0.3, 19.4, 10.5), 1.25, 2360, weather=wd)
    for z in () if lo else (-7.4, 7.4):   # 橫樑與立柱相交處：繩子沿橫樑方向纏
        tube_line("cloth", 0xb8a078, [(0.3 + math.cos(i / 10 * TAU) * 1.5, 19.3 + math.sin(i / 10 * TAU) * 1.5, z + (i - 20) * 0.1) for i in range(41)], 0.2, 6, None, 0.8)
    for k in range(3):   # 橋頭踏板
        beam((2 + k * 3.2, 1.2, -6), (2 + k * 3.2, 1.2, 6), 0.8, 2.8, 2370 + k, WOOD, "timber", wd, warp=0.6, step=0)
    beam((0, 0.8, -7.5), (0, 0.8, 7.5), 1.6, 2.0, 2380, WOOD, "timber", wd, warp=0.4, step=0)


def footbridge_plank(variant):
    """橋板模組：一塊舊板（三款：完整、端部裂開成兩片木刺、兩塊窄板拼成），兩端各有一圈繩圈，釘子下有鏽痕。原點在板底中心，板長沿 z（橫跨橋面）。"""
    rnd = random.Random(90 + variant)
    lo = low()
    wd = W("wood", base=-99.0, top=1.0)
    if variant == 0:
        beam((0, 0.35, -6), (0, 0.35, 6), 0.7, 2.6, 90, WOOD, "timber", wd, warp=0.8, step=0, n=1 if lo else 4)
    elif variant == 1:
        beam((0, 0.35, -6), (0.1, 0.33, 4.4), 0.7, 2.6, 91, (0xd8d0c0, 0xc6bcaa), "timber", wd, warp=0.6, step=0, n=1 if lo else 3)
        beam((-0.7, 0.36, 4.3), (-1.0, 0.4, 5.9), 0.7, 1.0, 92, WOOD, "timber", wd, warp=0.0, step=0, cham=0.05, n=1)
        beam((0.7, 0.3, 4.7), (0.8, 0.32, 5.3), 0.7, 0.8, 93, WOOD, "timber", wd, warp=0.0, step=0, cham=0.05, n=1)
    else:
        for s in (-1, 1):
            beam((s * 0.68, 0.33, -6 + rnd.uniform(-0.3, 0.3)), (s * 0.68, 0.35, 6 + rnd.uniform(-0.3, 0.3)), 0.65, 1.22, 94 + s, WOOD, "timber", wd, warp=0.8, step=0, n=1 if lo else 4)
    if lo:
        return
    for z in (-5.4, 5.4):   # 綁在底繩上的繩圈
        rect_loop(-1.5, 1.5, -0.2, 0.95, z, 0.14, int(z * 10) + variant)
        for x in (-0.7, 0.7):
            nail((x, 0.7, z + 0.7), (0, 1, 0), variant, stained=False)


# ---------- 營地：帆布帳 ----------

def camp_tent():
    """傳統帆布 A 字帳：每片帆布由幾塊布縫起來（縫線凸起、顏色較深），布面有皺褶，兩根營柱之間下垂，下緣有捲邊和扇形的垂擺；
    門簾往兩邊掀開綁住，拉繩拉到木地釘。屋脊沿 z，正面朝 +z，寬 18、高 13、長 22。主色吃實例的色（遊戲端 tint）。"""
    lo = low()
    L, Wd, H = 11, 9.4, 13
    PANEL = 4.4
    seams = [-L + k * PANEL for k in range(6)]
    rnd = random.Random(2000)
    wv = W("canvas", base=0.0, top=H, seam=lambda co: max(smooth(0.5, 0.05, abs(co.z - zs)) for zs in seams),
           panel=lambda co: 0.92 + 0.14 * hk._hash(int((co.z + L) // PANEL) + 3, 11))
    rows_z = []
    if lo:
        rows_z = [-L, -L / 2, 0.0, L / 2, L]
    else:
        for k, zs in enumerate(seams):
            rows_z += [zs - 0.35, zs, zs + 0.35] if 0 < k else [zs, zs + 0.35]
            if k < len(seams) - 1:
                rows_z += [zs + PANEL * f for f in (0.3, 0.55, 0.8)]
        rows_z.append(L)
        rows_z = sorted(set(round(z, 3) for z in rows_z if -L <= z <= L))
    cols = 4 if lo else 22
    hem_pts = {1: [], -1: []}
    for s in (-1, 1):
        grid = []
        for z in rows_z:
            u = z / L
            row = []
            for j in range(cols):
                t = j / (cols - 1)   # 0 屋脊、1 下緣
                sag = (1 - u * u) * 0.9 * math.sin(t * math.pi) + 0.25 * math.sin(t * math.pi * 2) * (1 - u * u)
                x = s * (Wd * t + 0.15)
                y = Wd * 0 + H - H * t + 0.4 * t * t
                p = Vector((x - s * sag * 0.6, y - sag, z))
                if not lo:
                    # 皺褶：沿坡的長條折痕（拉繩處往兩邊放射），下緣在兩支地釘之間垂成扇形
                    fold = (hk.noise3(z * 0.9 + s * 5, t * 3.0, 1.7) - 0.5) * 1.5 * (0.4 + t)
                    fold += 0.18 * math.sin(z * 2.1 + t * 4) * t + (hk.noise3(z * 2.4 + s * 3, t * 7.0, 8.8) - 0.5) * 0.6 * (0.3 + t)
                    p += Vector((s * 0.35, 1.0, 0)).normalized() * fold
                    scallop = math.sin((z + L) / 5.5 * math.pi) ** 2
                    p.y += (0.55 - 0.55 * scallop) * smooth(0.78, 1.0, t) - 0.25 * smooth(0.78, 1.0, t)
                    if min(abs(z - zs) for zs in seams) < 0.001:
                        p += Vector((s * 0.35, 1.0, 0)).normalized() * 0.16   # 縫線凸起
                row.append(p)
            grid.append(row)
        hem_pts[s] = [row[-1] for row in grid]
        v = [p for row in grid for p in row]
        f = [[i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1] for i in range(len(grid) - 1) for j in range(cols - 1)]
        vf = hk.orient((v, f), Vector((s, 1.2, 0)))
        hk.emit("cloth/double*", tone(CANVAS_TONES, rnd, 0.03), vf, weather=wv, solid=False, ao=0.8, ao_range=5.0, sharp=70)
        if not lo:   # 下緣的捲邊（一圈縫起來的布），沿著垂擺起伏
            hk.emit("cloth*", hk.shade(0xe0d6bf, 0.92), hk.tube([p + Vector((0, 0.1, 0)) for p in hem_pts[s]], 0.17, 8), weather=wv, ao=0.8)
    # 後牆：往下垂的一片布，有縫線與皺褶
    cb = 5 if lo else 9
    grid = []
    for i in range(3 if lo else 9):
        t = i / (2 if lo else 8)
        grid.append([Vector((x * (1 - t * 0.98), H * t + 0.2 * (1 - t) + (0 if lo else 0.18 * math.sin(x * 1.3 + t * 5) * (1 - t)), -L - 0.05 + (0 if lo else (hk.noise3(x * 0.4, t * 3, 4.4) - 0.5) * 0.5)))
                     for x in [-Wd + 2 * Wd * j / (cb - 1) for j in range(cb)]])
    v = [p for row in grid for p in row]
    f = [[i * cb + j, i * cb + j + 1, (i + 1) * cb + j + 1, (i + 1) * cb + j] for i in range(len(grid) - 1) for j in range(cb - 1)]
    hk.emit("cloth/double*", tone(CANVAS_TONES, rnd, 0.03), hk.orient((v, f), Vector((0, 0, -1))), weather=wv, solid=False, ao=0.8, sharp=70)
    # 正面門簾：兩片帆布往兩邊掀開，在中段用繩子綁住，布往下垂成一道道皺褶
    for s in (-1, 1):
        n_t, n_u = (3, 3) if lo else (10, 9)
        grid = []
        for i in range(n_t):
            t = i / (n_t - 1)
            e = Vector((s * (Wd * t * 0.97 + 0.2), H - H * t + 0.35 * t * t, L + 0.05))
            g = Vector((s * (1.3 + (Wd - 2.6) * t * 0.55), H - 1.4 - (H - 2.6) * t * 0.85, L + 0.9))
            row = []
            for j in range(n_u):
                u = j / (n_u - 1)
                p = e.lerp(g, u)
                if not lo:
                    p.z += 0.55 * math.sin(u * math.pi * 3 + t * 2 + s) * (0.3 + u) + (hk.noise3(u * 4, t * 3, 6.1 + s) - 0.5) * 0.4
                    p.y -= 0.9 * math.sin(u * math.pi) * t * 0.5
                row.append(p)
            grid.append(row)
        v = [p for row in grid for p in row]
        f = [[i * n_u + j, i * n_u + j + 1, (i + 1) * n_u + j + 1, (i + 1) * n_u + j] for i in range(n_t - 1) for j in range(n_u - 1)]
        hk.emit("cloth/double*", hk.shade(tone(CANVAS_TONES, rnd, 0.03), 0.95), hk.orient((v, f), Vector((0, 0, 1))), weather=wv, solid=False, ao=0.8, sharp=70)
        if not lo:   # 綁帶：從掀開的門簾邊緣拉一條繩子綁在屋面邊上
            e = Vector((s * (Wd * 0.5 * 0.97 + 0.2), H - H * 0.5 + 0.35 * 0.25, L + 0.05))
            g = Vector((s * (1.3 + (Wd - 2.6) * 0.5 * 0.55), H - 1.4 - (H - 2.6) * 0.5 * 0.85, L + 0.9))
            hk.emit("cloth", 0xb8a078, hk.tube([g, g.lerp(e, 0.5) + Vector((s * 0.4, -0.5, 0.45)), e + Vector((0, -0.05, 0.1))], 0.15, 6), ao=0.8)
            hk.emit("cloth", 0xa89268, hk.tube([g + Vector((0.5, 0.2, 0.0)), g + Vector((-0.5, -0.2, 0.1)), g + Vector((0.4, -0.5, 0.2))], 0.2, 6), ao=0.8)
    # 裡面的地布、暗處與一捲鋪蓋
    hk.emit("room", 0x3a3228, hk.cuboid(-Wd + 0.75, Wd - 0.75, 0, 0.2, -L + 0.25, L - 0.25), solid=True, ao=1.0)
    hk.emit("room", 0x14100c, hk.transform(hk.extrude([(-Wd + 1.6, 0.3), (Wd - 1.6, 0.3), (0, H - 1.8)], 0, 0.2), Matrix.Identity(3), (0, 0, -L + 0.4)), solid=True, ao=1.0)
    if not lo:
        bed = [(-3.5 + i / 16 * 7.0, 0.9 + math.sin(i / 16 * math.pi) * 0.0, -L + 3.0) for i in range(17)]
        hk.emit("cloth", 0x6a5a48, hk.tube(bed, 0.9, 12), ao=0.8)
        for x in (-2.0, 1.4):
            hk.emit("cloth", 0x3a2a1e, hk.tube([(x, 0.2, -L + 3.0 + 0.95), (x, 1.9, -L + 3.0), (x, 0.2, -L + 3.0 - 0.95)], 0.12, 6), ao=0.8)
    # 營柱與屋脊桿
    wd = W("wood", base=0.0, top=H)
    for z in (-L - 0.4, L + 0.3):
        log((0, 0, z), (0, H + 1.6, z), 0.42, int(z * 10) + 2000, weather=wd, grain=(False, True))
        if not lo:
            hk.emit("iron", 0x7a6a5e, hk.transform(hk.lathe([(0.1, 0), (0.28, 0.0), (0.28, 0.9), (0.12, 1.2)], 12), Matrix.Identity(3), (0, H + 1.55, z)), weather=W("iron", base=-99), ao=0.8)
    log((0, H + 0.35, -L - 0.6), (0, H + 0.35, L + 0.6), 0.35, 2010, weather=wd, grain=(True, True))
    # 拉繩與地釘：前後屋脊、兩側下緣
    stakes = [((0, H + 1.4, L + 0.3), (0, 0, L + 9)), ((0, H + 1.4, -L - 0.4), (0, 0, -L - 9))]
    for s in (-1, 1):
        for z in (-L + 1, 0, L - 1):
            stakes.append(((s * Wd * 0.72, H * 0.28, z), (s * (Wd + 5.5), 0, z * 1.1)))
        if not lo:
            for z in (-L + 0.5, -L / 2, 0, L / 2, L - 0.5):   # 下緣的短地釘
                beam((s * (Wd + 0.9), 0.7, z), (s * (Wd + 0.5), -0.5, z), 0.45, 0.45, 2020 + int(z * 3) + s, WOOD, "timber", wd, up=Vector((0, 0, 1)), n=1, step=0, end=False)
    for a, b in stakes:
        tube_line("cloth", 0xcdb892, [a, Vector(a).lerp(Vector((b[0], b[1] + 0.9, b[2])), 0.5) + Vector((0, -0.25, 0)), (b[0], b[1] + 0.9, b[2])], 0.12, 5 if lo else 7, None, 0.8)
        beam((b[0], 1.1, b[2]), (b[0] + (0.3 if b[2] > 0 else -0.3), -1.6, b[2]), 0.5, 0.5, 2050 + int(b[0] + b[2]), WOOD, "timber", wd, up=Vector((1, 0, 0)), n=1, step=0, end=False)
        if not lo:
            hk.emit("iron", 0x8a7a6e, hk.transform(hk.lathe([(0.34, 0), (0.34, 0.15), (0.2, 0.2)], 12), Matrix.Identity(3), (b[0], 0.9, b[2])), weather=W("iron", base=-99), ao=0.8)


# ---------- 營地：雜物 ----------

def crate(c, size, yaw, seed):
    """舊木箱：四根角柱、三道橫板、蓋板，正面斜撐，釘子下有鏽痕。c 是底面中心，yaw 繞 y 軸轉。"""
    lo = low()
    sx, sy, sz = size
    rnd = random.Random(seed)
    cy, sn = math.cos(yaw), math.sin(yaw)
    P = lambda x, y, z: Vector((c[0] + x * cy + z * sn, c[1] + y, c[2] - x * sn + z * cy))
    wd = W("wood", base=0.0, top=12.0)
    if lo:
        hk.emit("timber", tone(WOOD, rnd), hk.transform(hk.bevel_box(sx, sy, sz, 0.2), hk.rot(0, yaw, 0), c), weather=wd, ao=0.7)
        return
    for x in (-1, 1):
        for z in (-1, 1):
            beam(P(x * (sx / 2 - 0.3), 0, z * (sz / 2 - 0.3)), P(x * (sx / 2 - 0.3), sy, z * (sz / 2 - 0.3)), 0.6, 0.6, seed + x + z * 3, WOOD, "timber", wd, up=Vector((cy, 0, -sn)), n=1, step=0, end=False)
    h = (sy - 0.4) / 3
    for k in range(3):
        y = 0.2 + k * h + h / 2
        for z in (-1, 1):
            beam(P(-sx / 2 + 0.05, y, z * sz / 2), P(sx / 2 - 0.05, y, z * sz / 2), h - 0.15, 0.4, seed + 10 + k * 2 + z, WOOD, "timber", wd, up=UP, warp=0.3, step=0, n=2, end=False)
        for x in (-1, 1):
            beam(P(x * sx / 2, y, -sz / 2 + 0.05), P(x * sx / 2, y, sz / 2 - 0.05), h - 0.15, 0.4, seed + 20 + k * 2 + x, WOOD, "timber", wd, up=UP, warp=0.3, step=0, n=2, end=False)
    for k in range(4):   # 蓋板
        z = -sz / 2 + (k + 0.5) * sz / 4
        beam(P(-sx / 2 - 0.1, sy + 0.2, z), P(sx / 2 + 0.1, sy + 0.2, z), 0.4, sz / 4 - 0.08, seed + 30 + k, WOOD, "timber", wd, up=UP, warp=0.4, step=0, n=2)
    beam(P(-sx / 2 + 0.6, 0.6, sz / 2 + 0.25), P(sx / 2 - 0.6, sy - 0.6, sz / 2 + 0.25), 0.6, 0.3, seed + 40, WOOD, "timber", wd, up=Vector((0, 0, 1)), n=1, step=0, end=False)
    for x in (-1, 1):
        for k in range(3):
            y = 0.2 + k * h + h / 2
            nail(P(x * (sx / 2 - 0.3), y, sz / 2 + 0.2), Vector((sn, 0, cy)), seed + k)


def bucket(c):
    """鍍鋅鐵皮水桶：24 段圓周、兩道加強箍、捲邊的桶口、半圓提把，桶裡有一汪會反光的水。"""
    lo = low()
    seg = 8 if lo else 24
    prof = [(1.45, 0), (1.5, 0.15), (1.52, 0.3), (1.6, 1.0), (1.66, 1.1), (1.64, 1.2), (1.72, 2.0), (1.78, 2.1), (1.76, 2.2), (1.9, 3.2), (2.02, 3.3), (2.06, 3.4), (2.0, 3.5), (1.92, 3.4), (1.9, 3.1)]
    if lo:
        prof = [prof[0], prof[3], prof[9], prof[11], prof[13]]
    hk.emit("iron", 0xcfc6bc, hk.transform(hk.lathe(prof, seg), Matrix.Identity(3), c), weather=W("iron", base=0.0), solid=True, ao=0.8, sharp=40)
    hk.emit("pane", 0x4a6a78, hk.transform(hk.lathe([(0.05, 0), (1.75, 0)], seg), Matrix.Identity(3), (c[0], c[1] + 2.75, c[2])), solid=False, ao=1.0)
    arc = [(c[0] + math.cos(math.pi * i / 16) * 1.95, c[1] + 3.2 + math.sin(math.pi * i / 16) * 1.9, c[2]) for i in range(17)]
    tube_line("iron", 0x8a7a6a, arc, 0.1, 5 if lo else 8, W("iron", base=0.0))


def bedroll(a, b, r, seed):
    """一捲帆布鋪蓋：圓周 14 段，布面一道道皺褶、兩端收口，兩條皮帶繞過去，帶扣下有垂下來的帶尾。"""
    rnd = random.Random(seed)
    a, b = Vector(a), Vector(b)
    d, dn, ua, va = _axes(a, b, UP)
    seg, n = (6, 2) if low() else (14, 8)
    verts = []
    for i in range(n + 1):
        s = i / n
        pinch = 1 - 0.55 * (abs(2 * s - 1) ** 6)
        for j in range(seg):
            th = j / seg * TAU
            k = pinch * (1 + 0.08 * math.sin(th * 3 + s * 7 + seed) + 0.07 * (hk.noise3(math.cos(th) * 2, s * 5, seed) - 0.5) * 2)
            verts.append(a + d * s + (ua * math.cos(th) + va * math.sin(th)) * r * k)
    hk.emit("cloth", hk.shade(0x5a5440, rnd.uniform(0.9, 1.1)), (verts, _tube_faces(n + 1, seg, True)), ao=0.8, sharp=55)
    if low():
        return
    for s in (0.25, 0.72):
        ring = [a + d * s + (ua * math.cos(j / 14 * TAU) + va * math.sin(j / 14 * TAU)) * r * 1.07 for j in range(15)]
        hk.emit("cloth", 0x4a3424, hk.tube(ring, 0.13, 6), ao=0.8)
        hk.emit("cloth", 0x4a3424, hk.tube([ring[3], ring[3] + va * 0.0 + ua * 0.9 + Vector((0, -1.2, 0)), ring[3] + ua * 1.1 + Vector((0, -2.0, 0))], 0.1, 5), ao=0.8)
        hk.emit("iron", 0x8a7a6a, hk.bevel_box(0.8, 0.5, 0.35, 0.05, tuple(ring[3] + Vector((0, -0.25, 0.0)))), weather=W("iron", base=-99), ao=0.8)


def camp_gear():
    """營地雜物：兩個疊著的舊木箱（板縫、釘子、鏽水痕）、掛著提燈的木桿、鍍鋅鐵桶、劈柴墩上的斧頭、劈好的柴和一捲帆布鋪蓋。原點在中心地面。"""
    lo = low()
    rnd = random.Random(71)
    wd = W("wood", base=0.0, top=12.0)
    crate((0, 0, 0), (6.4, 4.2, 4.2), 0.1, 2200)
    crate((0.4, 4.2, 0.3), (5.2, 3.6, 3.8), -0.25, 2240)
    # 提燈（掛在木桿的橫臂下）
    log((4.8, 0, -2), (4.8, 10, -2), 0.4, 2200, weather=wd, grain=(False, True))
    beam((4.8, 9.5, -2), (7.1, 9.5, -2), 0.6, 0.6, 2201, WOOD, "timber", wd, n=1, step=0)
    lantern((6.8, 5.6, -2), 7)
    bucket((-5, 0, 2.5))
    # 劈柴墩：24 段圓周，頂面有年輪、斧頭砍過的缺口，斧頭卡在上面
    log((-3, 0, -5), (-3, 3, -5), 2.5, 2210, seg=8 if lo else 24, n=1, taper=1.0, weather=wd, grain=(False, True))
    beam((-3.2, 3.6, -5), (-3.9, 9.4, -6.2), 0.8, 0.6, 2211, (0xc8b090, 0xb89c78), "timber", wd, up=Vector((0, 0, 1)), n=1, step=0, cham=0.1)
    head = hk.transform(hk.extrude([(-0.6, -1), (0.6, -1), (1.6, -1.8), (1.6, 1.0), (0.6, 0.4), (-0.6, 0.4)], -0.2, 0.2), hk.rot(0, -0.4, 0.12), (-3.15, 3.3, -5))
    hk.emit("iron", 0x9a8a7e, fine(head, 1.2) if not lo else head, weather=W("iron", base=0.0), ao=0.8)
    for k in range(2 if lo else 5):   # 劈好的柴
        log((-6 + k * 0.9, 0.5, -7.5), (-6.2 + k * 0.9, 0.5 + rnd.uniform(0, 0.3), -3.2), 0.5, 2212 + k, weather=wd, grain=(False, True))
    bedroll((-1.0, 1.1, 5.4), (4.2, 1.1, 5.4 + 0.6), 1.1, 2220)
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
        old_log(tuple(p), tuple(q), 0.55, 2120 + k, OAK, 6)
        old_log(tuple(q), tuple(q + (q - p).normalized() * 1.2), 0.5, 2130 + k, 0x1E1814, 6)
    # 三腳架與吊鍋
    apex = Vector((0, 17, 0))
    for k in range(3):
        a = k / 3 * TAU + 0.4
        old_log((math.cos(a) * 8.5, -0.5, math.sin(a) * 8.5), tuple(apex + Vector((math.cos(a) * 0.6, 0.8, math.sin(a) * 0.6))), 0.4, 2140 + k, GREY, 5)
    lash(apex + Vector((0, 0.3, 0)), 0.6)
    rod("metal", IRON, tuple(apex), (0, 12.6, 0), 0.12, 4)
    lathe("metal", 0x2A2624, [(0.3, 0), (2.0, 0.3), (2.4, 1.6), (2.3, 3.1), (2.5, 3.3), (2.2, 3.3)], (0, 9.3, 0), 14)
    tube("metal", IRON, [(-2.3, 12.4, 0), (-1.2, 13, 0), (0, 13.1, 0), (1.2, 13, 0), (2.3, 12.4, 0)], 0.12, 4)
    # 一旁備用的柴堆
    for k in range(5):
        old_log((9 + (k % 3) * 1.3, 0.6 + (k // 3) * 1.1, -4), (9 + (k % 3) * 1.3 + 0.2, 0.6 + (k // 3) * 1.1, 2), 0.6, 2150 + k, rnd.choice((OAK, PINE)), 6)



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
        old_log((s * 6.5, 1.6, -2.8), (s * 6.5, 1.6, 2.8), 1.7, 2160 + s, OAK, 8)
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





# ---------- 輸出 ----------
HOUSES = {
    "mine-portal": mine_portal, "tipple": tipple,
    "headframe": headframe, "camp-tent": camp_tent, "camp-gear": camp_gear,
    "footbridge-tower": footbridge_tower, "footbridge-plank0": lambda: footbridge_plank(0),
    "footbridge-plank1": lambda: footbridge_plank(1), "footbridge-plank2": lambda: footbridge_plank(2),
    "track-span": track_span, "trestle-top": trestle_top, "trestle-bay": trestle_bay,
}
MOBILE_OTHERS = ("ore-cart", "ore-cart-full", "campfire-ring", "log-bench", "canoe")
OTHERS = {
    "ore-cart": ore_cart, "ore-cart-full": lambda: ore_cart(True),
    "campfire-ring": campfire_ring, "log-bench": log_bench, "canoe": canoe, "rock-arch": rock_arch,
}


def prepared(fn):
    def run():
        STAINS.clear()
        fn()
    return run


def main():
    """精緻版寫到 <場景>.scene.json、-low 版寫到 <場景>.low.json（forge.js 打包成 valley.bin 與 valley-low.bin）。"""
    path = sys.argv[sys.argv.index("--") + 1]
    only = [n for n in os.environ.get("KART_ONLY", "").split(",") if n]
    high, lows = {}, {}
    for name, fn in HOUSES.items():
        if only and name not in only:
            continue
        m, n = hk.build(name, prepared(fn), False)
        high.update(m)
        if hk.PROFILE is not None:   # HK_PROFILE=1：印出每個工具各用了多少面
            for (k, who), t in sorted(hk.PROFILE.items(), key=lambda kv: -kv[1])[:14]:
                print("  ", name, k, who, t)
            hk.PROFILE.clear()
        hk.PROFILE and hk.PROFILE.clear()
        m2, n2 = hk.build(name, prepared(fn), True)
        if hk.PROFILE is not None:
            for (k, who), t in sorted(hk.PROFILE.items(), key=lambda kv: -kv[1])[:10]:
                print("  低", name, k, who, t)
            hk.PROFILE.clear()
        lows.update(m2)
        print("面數", name, n, f"{name}-low", n2)
    high.update(hk.legacy(OTHERS))
    # 沒重畫的舊模型（礦車、營火、長椅、獨木舟）手機也要有 -low 版：用舊流程的省面做法，模型名稱加 -low
    for key, mesh in hk.legacy({n: OTHERS[n] for n in MOBILE_OTHERS}, lambda name: True).items():
        lows[key.replace("|", "-low|", 1)] = mesh
    c.save(path, high)
    if lows:
        with open(path.replace(".scene.json", ".low.json"), "w", encoding="utf-8") as fh:
            json.dump(lows, fh, separators=(",", ":"))


main()
