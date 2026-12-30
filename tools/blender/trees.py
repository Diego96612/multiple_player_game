"""森林S彎的建築：小木屋三款、瞭望樹屋、帳篷、水車磨坊與水車、木棧道模組、吊橋塔。

造型參考原木屋、板條牆林務站、樹屋、圓頂帳篷與吊橋鋼塔的實景照片（只看比例與做法，沒有放進專案）。
尺寸與方位對齊 public/games/kart/buildings.js 的程式版，面朝 +z。
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import *  # noqa: F403
import common as c
from lettering import text

TAU = math.tau
BARK, DARK_BARK, END_WOOD = 0x6A4A30, 0x4A3220, 0xD9B07A
PLANK, OLD_PLANK, MUD = 0x9A7A52, 0x7A5A3C, 0x6A5A46
try:  # forge 會把每條賽道的尺寸傳進來（foot 是橋塔外緣的半寬）；單獨試做時用森林的預設值
    import json
    with open(sys.argv[sys.argv.index("--") + 2], encoding="utf-8") as _f:
        SIZES = json.load(_f).get("trees", {})
except (ValueError, IndexError, OSError):
    SIZES = {}
ROCK = (0x9A958A, 0x8A857A, 0xA8A298, 0x7E7A70, 0xB0AA9C)


# ---------- house_kit 版的共用零件（小木屋、樹屋、磨坊、帳篷共用） ----------
import house_kit as hk  # noqa: E402
from house_kit import cuboid, emit, merge, transform  # noqa: E402

LOG_SEG = 18      # 圓木斷面段數（任務規格至少 14；看得到的圓木用 18，切面才圓）
# 頂點色用接近中性的淺色加色差：木頭的顏色由照片材質決定，不然褐色會乘兩次
LOG_TONES = (0xd9c8ae, 0xcfbea2, 0xe0d0b6, 0xc4b498, 0xd4c2a4, 0xb9ae9a)   # 最後一個是灰化的老木頭
PLANK_TONES = (0xd8d0c2, 0xcbc2b2, 0xe0d8ca, 0xbdb4a6, 0xd2c8b8)
STONE_TONES = (0xd8d4cc, 0xc6c2ba, 0xe2ded6, 0xb8b4ac, 0xcfcac0, 0xbfc2b8)
SHAKE_TONES = (0xd6c6b0, 0xc4b49e, 0xb0a28e, 0xe0d2bc, 0xbaa88e, 0xa89c8a)
RING_LIGHT, RING_MID, RING_HEART, CRACK = 0xe9cf9e, 0xc99a5e, 0x9a6a38, 0x3a2412
UPV = Vector((0, 1, 0))


def _tau_pt(a, rr, cy=0.0, cz=0.0):
    return (cy + math.cos(a) * rr, cz + math.sin(a) * rr)


def log_vf(L, r, rnd, seg=LOG_SEG, taper=1.0, knots=1, sag=0.18, stations=None):
    """一根圓木沿 +x（0 到 L）：粗細沿長度起伏、有節瘤與木紋起伏、中間微微下垂。
    回傳 (本體, 兩端中心與半徑, 縱向裂紋條)；兩端的切面另外用 cap_vf 做。"""
    low = hk.is_low()
    seg = 6 if low else seg
    n = 2 if low else (stations or (3 if L < 40 else 4))
    ph, ph2 = rnd.uniform(0, math.tau), rnd.uniform(0, math.tau)
    ks = [(rnd.uniform(0.15, 0.85), rnd.uniform(0.05, 0.1), rnd.uniform(0, math.tau)) for _ in range(0 if low else knots)]
    verts, ends = [], []
    for i in range(n):
        t = i / (n - 1)
        ring = []
        rr = r * (1 + (taper - 1) * t) * (1 + 0.05 * math.sin(t * 4.2 + ph) + 0.025 * math.sin(t * 9 + ph2))
        cy = -sag * math.sin(t * math.pi) + rnd.uniform(-0.03, 0.03)
        cz = 0.12 * math.sin(t * 3 + ph)
        for j in range(seg):
            a = j / seg * math.tau
            k = 1.0 + 0.014 * math.sin(a * 3 + ph + t * 7)
            for kt, amp, ka in ks:
                k += amp * math.exp(-((t - kt) / 0.07) ** 2) * max(0.0, math.cos(a - ka)) ** 2
            y, z = _tau_pt(a, rr * k, cy, cz)
            verts.append((t * L, y, z))
            ring.append((y, z))
        ends.append((cy, cz, rr, ring))
    faces = []
    for i in range(n - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            faces.append([a, b, b + seg, a + seg])
    checks = None
    if not low and rnd.random() < 0.35:
        # 乾裂的縱向細縫：貼在表面上微微凸出的深色窄條
        j = rnd.randrange(seg)
        t0, t1 = rnd.uniform(0.05, 0.4), rnd.uniform(0.5, 0.95)
        cv, cf = [], []
        for t in (t0, (t0 + t1) / 2, t1):
            i = min(n - 1, int(round(t * (n - 1))))
            cy, cz, rr = ends[i][:3]
            for da in (0.0, 0.1):
                y, z = _tau_pt((j + da * seg) / seg * math.tau, rr * 1.012, cy, cz)
                cv.append((t * L, y, z))
        cf = [[0, 1, 3, 2], [2, 3, 5, 4]]
        checks = (cv, cf)
    return (verts, faces), ends, checks


SAP_TONES = (0xa89c82, 0x9c9078, 0xb2a68c, 0x90866e, 0xa49a86, 0x8c8470)     # 邊材：灰化的土黃褐
HEART_TONES = (0x7c6446, 0x6e5a40, 0x866c4a, 0x62503a, 0x74603f)               # 心材：深褐
MOSS_VERT = 0x86a05e                                                              # 青苔的頂點色（染在瓦與石頭上）


def cap_vfs(L, ends, rnd, seg=LOG_SEG, end=0):
    """圓木端面（年輪）：外圈直接用圓木本體端緣的那一圈頂點（所以和本體完全對齊，不突出也不露縫，段數一樣多、輪廓一樣圓滑），
    心材圈與髓心是同一個輪廓往內縮（各圈縮的比例、偏心、顏色都不同），再加一到三道長短寬窄不同的放射裂紋。"""
    low = hk.is_low()
    cy, cz, rr, ring = ends[0 if end == 0 else -1]
    x = 0.0 if end == 0 else L
    sgn = -1 if end == 0 else 1
    out = []
    age = rnd.uniform(0.6, 0.86)
    sap = shade(rnd.choice(SAP_TONES), age)
    heart = shade(rnd.choice(HEART_TONES), rnd.uniform(0.85, 1.05))
    rings = [(1.0, sap, 1)] if low else [(1.0, sap, 1), (rnd.uniform(0.5, 0.74), heart, 1), (rnd.uniform(0.14, 0.3), shade(heart, rnd.uniform(0.55, 0.75)), 2)]
    ox, oy = rnd.uniform(-0.08, 0.08) * rr, rnd.uniform(-0.08, 0.08) * rr     # 年輪的中心不在正中央
    for k, (scale, col, step) in enumerate(rings):
        pts = ring[::step]          # 外圈與心材圈用全部頂點（>= 18、>= 14），髓心隔一個取一個
        cyk, czk = cy + (oy if k else 0), cz + (ox if k else 0)
        v = [(x + sgn * 0.05 * k, cyk, czk)] + [(x + sgn * 0.05 * k, cy + (p[0] - cy) * scale + (oy if k else 0), cz + (p[1] - cz) * scale + (ox if k else 0)) for p in pts]
        n = len(pts)
        f = [[0, 1 + i, 1 + (i + 1) % n] if sgn > 0 else [0, 1 + (i + 1) % n, 1 + i] for i in range(n)]
        out.append((col, (v, f)))
    if not low:
        for _ in range(rnd.choice((1, 1, 2, 2, 3))):
            a = rnd.uniform(0, math.tau)
            w = rnd.uniform(0.05, 0.16)
            r0, r1 = rnd.uniform(0.04, 0.3), rnd.uniform(0.5, 0.95)
            xx = x + sgn * 0.16
            p0, p1 = _tau_pt(a, rr * r0, cy, cz), _tau_pt(a, rr * r1, cy, cz)
            q0, q1 = _tau_pt(a + w, rr * r0, cy, cz), _tau_pt(a + w * 0.2, rr * r1, cy, cz)
            v = [(xx, *p0), (xx, *p1), (xx, *q1), (xx, *q0)]
            out.append((shade(CRACK, rnd.uniform(0.9, 1.4)), (v, [[0, 1, 2, 3] if sgn > 0 else [3, 2, 1, 0]])))
    return out


def put_log(f, x, y, z, L, r, rnd, color=None, m=None, cap_a=True, cap_b=True, key="log", taper=1.0, seg=None, knots=1, sag=0.18, stations=None):
    """放一根圓木：起點 (x, y, z)（frame 本地座標），沿本地 +x 長 L；m 是旋轉（沒有就沿 x）。"""
    if hk.is_low() and r < 0.9:
        return    # 省面版：細的欄杆柱、橫木、椽尾都不做
    color = color if color is not None else rnd.choice(LOG_TONES)
    body, ends, checks = log_vf(L, r, rnd, seg or LOG_SEG, taper, knots, sag, stations)
    parts = [(key, color, body, True)]
    if checks:
        parts.append(("paint", 0x4a3322, checks, False))
    for end, on in ((0, cap_a), (1, cap_b)):
        if on and not hk.is_low():
            for col, vf in cap_vfs(L, ends, rnd, seg or LOG_SEG, end):
                parts.append(("paint", col, vf, False))
    for k, col, vf, solid in parts:
        emit(k, col, transform(vf, m, (x, y, z)), f, solid=solid, sharp=50)


def post_log(f, x, y, z, h, r, rnd, **kw):
    """立著的圓木柱（沿 +y）。"""
    put_log(f, x, y, z, h, r, rnd, m=hk.rot(rz=math.pi / 2), **kw)


def chunk(w, h, d, rnd, inset=0.16, jit=0.12):
    """一塊粗石或木塊：正面往內縮的倒角塊，頂點微微歪斜，不是方盒子（底與背面不做）。"""
    i = min(inset, w * 0.3, h * 0.3)
    j = lambda: rnd.uniform(-jit, jit)
    v = [(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, h, 0), (-w / 2, h, 0),
         (-w / 2 + i + j(), i + j(), d), (w / 2 - i + j(), i + j(), d), (w / 2 - i + j(), h - i + j(), d), (-w / 2 + i + j(), h - i + j(), d)]
    f = [[4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]]
    return v, f


def stone_course_face(f, x0, x1, y0, y1, rnd, depth=1.4, skip=(), step=(3.6, 7.0), z=0.0, tones=STONE_TONES, key="ashlar", rows=None, moss=0.0):
    """牆面上一片砌石：一層層高低不一的塊石，大小與色差明顯，skip 是洞口 (x0, x1, y0, y1)。"""
    if hk.is_low():
        emit(key, rnd.choice(tones), cuboid(x0, x1, y0, y1, z - 0.2, z + depth * 0.6, skip=("back", "bottom")), f)
        return
    y = y0
    while y < y1 - 0.8:
        h = min(rnd.uniform(*(rows or (2.8, 4.4))), y1 - y)
        x = x0 + rnd.uniform(0, 1.5)
        while x < x1 - 0.6:
            w = min(rnd.uniform(*step), x1 - x)
            cx = x + w / 2
            if not any(sx0 - 0.5 < x + w and x < sx1 + 0.5 and sy0 - 0.5 < y + h and y < sy1 + 0.5 for sx0, sx1, sy0, sy1 in skip):
                hh = h * rnd.uniform(0.86, 0.98)
                tone = rnd.choice(tones)
                if moss:     # 靠近牆腳的石塊染上青苔
                    tone = hk.mix(tone, MOSS_VERT, min(0.85, moss * max(0.0, 1 - (y - y0) / 9.0) * rnd.uniform(0.2, 1.0)))
                emit(key, tone, transform(chunk(w * 0.95, hh, depth * rnd.uniform(0.7, 1.2), rnd, 0.2 if not hk.is_low() else 0.0), None, (cx, y, z)), f, sharp=60)
            x += w
        y += h


# ---------- 圓木牆、窗、門、煙囪、柴堆 ----------
def wall_frame(side, W, D, base=0.0):
    """牆的座標系：x 沿牆、y 向上、z 往牆外，原點在牆心軸線上。"""
    return hk.Facade(side * math.pi / 2, (W if side % 2 else D) / 2, (0, base, 0))


def core_wall(f, span, y0, y1, openings, color, depth=2.6, key="wall"):
    """圓木牆的填縫牆心（泥灰）：窗洞門洞挖空，才看得到窗簾與室內。"""
    if hk.is_low():
        return
    ops = sorted(openings)
    # 沿 x 切成：實心段、洞口段（洞口上下各一塊）
    cur = -span
    for x0, x1, a, b in ops:
        if x0 > cur:
            emit(key, color, cuboid(cur, x0, y0, y1, -depth, -0.2, skip=("back", "bottom")), f, sharp=40)
        if a > y0:
            emit(key, color, cuboid(x0, x1, y0, a, -depth, -0.2, skip=("back", "bottom")), f, sharp=40)
        if b < y1:
            emit(key, color, cuboid(x0, x1, b, y1, -depth, -0.2, skip=("back", "bottom")), f, sharp=40)
        cur = x1
    if cur < span:
        emit(key, color, cuboid(cur, span, y0, y1, -depth, -0.2, skip=("back", "bottom")), f, sharp=40)


def log_wall(f, span, rows, r, pitch, y0, rnd, openings=(), ext=2.4, seg=LOG_SEG, tones=LOG_TONES, wobble=0.35, cap_corner=True, flat=False):
    """一面圓木牆：一根根疊起來，粗細不一，遇到洞口就截斷；兩端突出牆角（鞍形咬口），突出的端面有年輪。"""
    if hk.is_low():
        # 省面版：一整面鋸齒狀的牆（一道凸一道凹代表一根圓木），窗和門另外貼在上面
        xa, xb = -span - ext, span + ext
        prof = []
        for i in range(0, rows, 2):
            prof += [(y0 + i * pitch, r * 0.45), (y0 + i * pitch + pitch, r * 0.98)]
        prof += [(y0 + rows * pitch, r * 0.45), (y0 + rows * pitch, -r * 0.5), (y0, -r * 0.5)]
        if flat:
            prof = [(y0, r * 0.9), (y0 + rows * pitch, r * 0.9), (y0 + rows * pitch, -r * 0.5), (y0, -r * 0.5)]
        n = len(prof)
        v = [(xx, yy, zz) for xx in (xa, xb) for yy, zz in prof]
        fcs = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n))[::-1], list(range(n, 2 * n))]
        emit("timber", rnd.choice(tones), (v, fcs), f, sharp=50)
        return
    for i in range(rows):
        y = y0 + r + i * pitch
        rr = r * rnd.uniform(0.9, 1.1)
        yy = y + rnd.uniform(-0.12, 0.12)
        blocked = sorted((x0, x1) for x0, x1, a, b in openings if yy + rr > a and yy - rr < b)
        cur = -span - ext - rnd.uniform(0, 0.8)
        end = span + ext + rnd.uniform(0, 0.8)
        pieces = []
        for x0, x1 in blocked:
            pieces.append((cur, x0, cur < -span, False))
            cur = x1
        pieces.append((cur, end, False, end > span))
        # pieces 的第二、三格是「這一段的兩端是不是牆角端」
        for k, (a, b, left_corner, right_corner) in enumerate(pieces):
            first, last = (k == 0), (k == len(pieces) - 1)
            if b - a < 1.5:
                continue
            tone = rnd.choice(tones)
            put_log(f, a, yy, rnd.uniform(-wobble, wobble) * 0.3, b - a, rr, rnd, tone, cap_a=first and cap_corner, cap_b=last and cap_corner, taper=rnd.uniform(0.94, 1.05), seg=seg, knots=1)


def room_behind(f, x, y, w, h, z0, style, lit, rnd, curtain, back=-3.2):
    """窗後面看得懂的室內：木板後牆、一層擺著罐子的擱板、兩片有皺褶的窗簾（綁帶收窄）。"""
    move = lambda vf: ([(p[0] + x, p[1] + y, p[2]) for p in vf[0]], vf[1])
    wall = rnd.choice((0xc09a70, 0xb48e64, 0xcaa67a, 0xb8a080))     # 室內的牆刷得亮一點，窗後才讀得出是房間
    emit("roomlit" if lit else "glow", shade(wall, 0.5), move(hk.fill(hk.outline(w - 0.6, h - 0.6, "flat"), back)), f, solid=False)     # 白天也看得見的暖色後牆（不受牆外陰影影響）
    for i in range(1, 4):      # 後牆的板縫
        xx = -w / 2 + 0.3 + i * (w - 0.6) / 5
        emit("room", shade(wall, 0.7), move(cuboid(xx - 0.05, xx + 0.05, 0.3, h - 0.3, back + 0.01, back + 0.1, skip=("back", "bottom", "left", "right", "top"))), f)
    sh = h * rnd.uniform(0.38, 0.5)
    emit("room", shade(wall, 1.25), move(cuboid(-w / 2 + 0.6, w / 2 - 0.6, sh, sh + 0.35, back, back + 1.4)), f)
    for i in range(rnd.randint(2, 3)):     # 擱板上的罐子與杯子
        jx = -w / 2 + 1.2 + i * (w - 2.4) / 3 + rnd.uniform(-0.3, 0.3)
        v, fa = hk.lathe([(0.5, 0), (0.6, 0.8), (0.4, 1.4)], 6)
        emit("room", rnd.choice((0xb08a5a, 0x8aa07a, 0xc8b898, 0x9a6a4a)), ([(p[0] + jx + x, p[1] + sh + 0.35 + y, p[2] + back + 0.8) for p in v], fa), f, sharp=60)
    if style not in ("curtains", "curtain-left", "sheer"):
        return
    cloth = curtain or rnd.choice((0xefe6d4, 0xe8dcc6, 0xd9c9a8, 0xc8d6d8, 0xb04a3a, 0xe9e2d6))
    top = h - 0.6
    zc = z0 - 0.9
    for k in ((-1, 1) if style != "curtain-left" else (-1,)):
        span = w * (0.5 if style == "sheer" else rnd.uniform(0.26, 0.36))
        folds, cols, rows = 4, 8, 3
        verts, faces = [], []
        for j in range(rows + 1):
            t = j / rows
            yy = 0.5 + (top - 0.5) * t
            tie = 1 - 0.45 * math.exp(-((t - 0.35) / 0.12) ** 2) if style != "sheer" else 1.0
            for i in range(cols + 1):
                u = i / cols
                xx = k * (w / 2 - 0.5) - k * span * u * tie
                zz = zc - 0.4 * math.sin(u * folds * math.tau) * (0.6 + 0.4 * t) - 0.1 * rnd.random()
                verts.append((xx, yy, zz))
        for j in range(rows):
            for i in range(cols):
                a = j * (cols + 1) + i
                faces.append([a, a + 1, a + cols + 2, a + cols + 1])
        emit("cloth/double", cloth if style != "sheer" else 0xf2eee6, move((verts, faces)), f, solid=False, sharp=80)


def cabin_window(f, x, y, w, h, rnd, frame=0xb8ae9c, shutter=None, lit=False, curtain=None, behind=None, r=1.7, lintel=True, seed=1):
    """圓木牆上的窗：窗洞往牆裡縮，木框、窗櫺、玻璃（會反射）、窗後有窗簾或室內，上有過梁、下有窗台板，可加百葉板。"""
    low = hk.is_low()
    z0 = -r * 0.85            # 窗扇的位置（往牆裡縮）
    jt = 1.0
    if low:
        z0 = 0.0
    # 窗框四邊（貫穿牆厚，覆住圓木斷面）
    if not low:
        for sx in (-1, 1):
            emit("paint", frame, cuboid(x + sx * (w / 2 + jt / 2) - jt / 2, x + sx * (w / 2 + jt / 2) + jt / 2, y - 0.9, y + h + 0.9, -r * 1.0, r * 1.05), f, sharp=40)
        emit("paint", frame, cuboid(x - w / 2 - jt, x + w / 2 + jt, y + h, y + h + jt, -r * 1.0, r * 1.05), f)
        emit("timber", shade(0xcfc2aa, 0.9), cuboid(x - w / 2 - jt - 0.8, x + w / 2 + jt + 0.8, y - 1.1, y - 0.1, -r * 0.8, r * 1.6), f, sharp=40)   # 窗台板，挑出牆面
    if lintel and not low:
        emit("timber", shade(0xbfb29c, 0.95), cuboid(x - w / 2 - jt - 1.6, x + w / 2 + jt + 1.6, y + h + jt, y + h + jt + 1.1, -r * 0.6, r * 1.5), f, sharp=40)
    # 窗扇：外框、十字窗櫺、玻璃
    if low:
        zf = r + 0.25
        emit("paint", frame, hk.fill([(x - w / 2 - jt, y - 0.5), (x + w / 2 + jt, y - 0.5), (x + w / 2 + jt, y + h + jt), (x - w / 2 - jt, y + h + jt)], zf), f, solid=False)
        emit("roomlit" if lit else "glaze", 0x34444e, hk.fill([(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)], zf + 0.1), f, solid=False)
        if shutter is not None:
            for k in (-1, 1):
                sx = x + k * (w / 2 + jt + w / 4 + 0.3)
                emit("paint", shutter, hk.fill([(sx - w / 4, y - 0.4), (sx + w / 4, y - 0.4), (sx + w / 4, y + h - 0.3), (sx - w / 4, y + h - 0.3)], zf + 0.05), f, solid=False)
        return
    else:
        bar = 0.42
        for xx in (x - w / 2, x + w / 2 - bar):
            emit("paint", frame, cuboid(xx, xx + bar, y, y + h, z0 - 0.3, z0 + 0.3), f)
        for yy in (y, y + h - bar, y + h * 0.5 - bar / 2):
            emit("paint", frame, cuboid(x - w / 2, x + w / 2, yy, yy + bar, z0 - 0.3, z0 + 0.3), f)
        emit("paint", frame, cuboid(x - bar / 2, x + bar / 2, y, y + h, z0 - 0.25, z0 + 0.25), f)
        emit("pane", 0x2b3a44, hk.fill([(x - w / 2 + bar, y + bar), (x + w / 2 - bar, y + bar), (x + w / 2 - bar, y + h - bar), (x - w / 2 + bar, y + h - bar)], z0 + 0.05), f, solid=False)
        pts = hk.outline(w, h, "flat")
        style = behind or rnd.choice(("curtains", "curtain-left", "sheer", "curtains", "curtain-left"))
        room_behind(f, x, y, w, h, z0, style, lit, rnd, curtain, back=-3.2)
    if shutter is not None:
        # 有框的百葉窗（house_kit.shutters：外框、中橫檔、一片片斜葉片、鉸鏈），顏色褪過，再補上掉漆的露木痕
        f2 = hk.Facade(f.yaw, f.out + r * 0.95, f.o)
        faded = hk.mix(shutter, 0xb4ae9e, 0.28)
        hk.shutters(f2, x, y - 0.4, w, h + 0.8, "open", faded, seed)
        lw = w / 2 + 0.25
        for k in (-1, 1):
            hinge_x = x + k * (w / 2 + 0.25)
            for _ in range(rnd.randint(4, 7)):      # 掉漆：形狀不規則的露木小塊，主要在外框和下半部
                cx = hinge_x + k * rnd.uniform(0.2, lw)
                cy = y - 0.4 + rnd.uniform(0.1, 0.85) * (h + 0.8) * rnd.choice((0.6, 1.0))
                sz = rnd.uniform(0.3, 0.8)
                pts = [(cx + math.cos(i / 6 * math.tau) * sz * rnd.uniform(0.5, 1.2), cy + math.sin(i / 6 * math.tau) * sz * rnd.uniform(0.4, 1.0), 0.95) for i in range(6)]
                v = [(cx, cy, 0.95)] + pts
                emit("paint", hk.mix(0xa89a80, 0x7a6c56, rnd.random()), hk.orient((v, [[0, 1 + i, 1 + (i + 1) % 6] for i in range(6)]), Vector((0, 0, 1))), f2, solid=False)


def plank_door(f, x, y, w, h, rnd, color=0xcfc4b0, r=1.7, lit=False, seed=3, frame=0xb8ae9c):
    """厚木板門：凸起的直板、Z 形橫撐、鐵鉸鏈條、鐵門把、門框、門前石階板。"""
    low = hk.is_low()
    jt = 1.1
    if low:
        emit("paint", frame, hk.fill([(x - w / 2 - jt, y), (x + w / 2 + jt, y), (x + w / 2 + jt, y + h + jt), (x - w / 2 - jt, y + h + jt)], r + 0.25), f, solid=False)
        emit("timber", rnd.choice(PLANK_TONES), cuboid(x - w / 2, x + w / 2, y, y + h, r * 0.9, r + 0.5, skip=("back", "bottom")), f)
        return
    for sx in (-1, 1):
        emit("paint", frame, cuboid(x + sx * (w / 2 + jt / 2) - jt / 2, x + sx * (w / 2 + jt / 2) + jt / 2, y, y + h + jt, -r, r * 1.05), f, sharp=40)
    emit("paint", frame, cuboid(x - w / 2 - jt, x + w / 2 + jt, y + h, y + h + jt, -r, r * 1.05), f)
    n = max(4, int(w / 1.7))
    z0 = -r * 0.5
    for i in range(n):
        xa = x - w / 2 + i * w / n
        hh = h - rnd.uniform(0, 0.35)
        emit("timber", rnd.choice(PLANK_TONES), cuboid(xa + 0.06, xa + w / n - 0.06, y, y + hh, z0, z0 + 0.9 + rnd.uniform(0, 0.12)), f, sharp=40)
    if low:
        return
    for yy in (h * 0.14, h * 0.78):
        emit("timber", 0xbfb29c, cuboid(x - w / 2 + 0.3, x + w / 2 - 0.3, y + yy, y + yy + 1.1, z0 + 0.9, z0 + 1.35), f, sharp=40)
        # 鐵鉸鏈條（從左邊伸過去，尾端收尖）
        emit("iron", 0x6e6e72, cuboid(x - w / 2 + 0.1, x - w / 2 + w * 0.55, y + yy + 0.15, y + yy + 0.85, z0 + 1.35, z0 + 1.6), f)
    # Z 形的斜撐
    d = Vector((w - 1.2, h * 0.64, 0))
    m = Matrix.Rotation(math.atan2(-d.x, d.y), 3, "Z")
    emit("timber", 0xb8ab94, transform(cuboid(-0.5, 0.5, 0, d.length, 0, 0.45), m, (x - w / 2 + 0.6, y + h * 0.14 + 0.5, z0 + 0.9 + 0.45)), f)
    emit("iron", 0x6e6e72, hk.tube([(x + w * 0.32, y + h * 0.45, z0 + 1.2), (x + w * 0.32, y + h * 0.45, z0 + 1.9), (x + w * 0.32 - 0.8, y + h * 0.45 - 0.2, z0 + 2.2)], 0.22, 8), f)
    emit("iron", 0x6e6e72, cuboid(x + w * 0.3, x + w * 0.34, y + h * 0.4, y + h * 0.5, z0 + 1.2, z0 + 1.6), f)
    emit("ashlar", rnd.choice(STONE_TONES), transform(chunk(w + 3, 1.0, 3.2, rnd, 0.3), None, (x, y - 1.0, r)), f)


def hang_lantern(f, x, y, lit=False):
    """壁掛油燈：鐵支架、玻璃燈罩、頂蓋（夜裡燈罩會亮）。"""
    if hk.is_low():
        return
    emit("iron", 0x6e6e72, hk.tube([(x, y + 1.6, 0), (x, y + 1.6, 2.6), (x, y + 0.9, 3.6)], 0.17, 8), f)
    prof = [(0.45, 0), (0.7, 0.5), (0.7, 1.5), (0.4, 1.9)]
    v, fa = hk.lathe(prof, 24)
    emit("glow" if lit else "glaze", 0xffd890 if lit else 0x7a7458, ([(p[0] + x, p[1] + y - 0.4, p[2] + 3.6) for p in v], fa), f)
    v, fa = hk.lathe([(1.0, 0), (0.1, 0.8)], 24)
    emit("iron", 0x6e6e72, ([(p[0] + x, p[1] + y + 1.5, p[2] + 3.6) for p in v], fa), f)


def stone_stack(x, z, base, top, w, d, rnd, taper=0.34, tones=STONE_TONES, face=0, cap=True):
    """石砌煙囪：下寬上窄，一層層大小不一的塊石，轉角石交錯；頂有石帽和煙囪口，煙囪腳有一圈碎石。
    face 是貼牆的那一面（不做）。"""
    low = hk.is_low()
    if low:
        sw, sd = w * (1 - taper), d * (1 - taper * 0.7)
        v = [(x - w / 2, base, z - d / 2), (x + w / 2, base, z - d / 2), (x + w / 2, base, z + d / 2), (x - w / 2, base, z + d / 2),
             (x - sw / 2, top, z - sd / 2), (x + sw / 2, top, z - sd / 2), (x + sw / 2, top, z + sd / 2), (x - sw / 2, top, z + sd / 2)]
        emit("ashlar", rnd.choice(tones), (v, [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]]), None, sharp=50)
        emit("ashlar", 0xbab6ae, cuboid(x - sw / 2 - 1.2, x + sw / 2 + 1.2, top, top + 1.6, z - sd / 2 - 1.2, z + sd / 2 + 1.2, skip=("bottom",)), None)
        return
    emit("ashlar", shade(0x8a867e, 1.0), cuboid(x - w / 2 + 1, x + w / 2 - 1, base, top, z - d / 2 + 1, z + d / 2 - 1), None)
    y = base
    j = 0
    while y < top - 0.6:
        h = min(rnd.uniform(2.6, 3.8), top - y)
        k = (y - base) / max(1, top - base)
        sw, sd = w * (1 - taper * k), d * (1 - taper * k * 0.7)
        for side in range(4):
            if side == face:
                continue
            horiz = side in (0, 2)
            span = sw if horiz else sd
            c = -span / 2 - (rnd.uniform(0, 1.0) if j % 2 else 0)
            while c < span / 2 - 0.5:
                ww = min(rnd.uniform(3.0, 6.0) * (1.4 if low else 1.0), span / 2 + 0.3 - c)
                if ww < 1.2:
                    break
                cx = c + ww / 2
                ch = chunk(ww * 0.95, h * rnd.uniform(0.86, 0.98), rnd.uniform(1.0, 1.9), rnd, 0.0 if low else 0.22)
                if horiz:
                    zz = z + (sd / 2 if side == 0 else -sd / 2)
                    m = None if side == 0 else hk.rot(ry=math.pi)
                    emit("ashlar", rnd.choice(tones), transform(ch, m, (x + (cx if side == 0 else -cx), y, zz)), None, sharp=60)
                else:
                    zz = x + (sw / 2 if side == 1 else -sw / 2)
                    m = hk.rot(ry=math.pi / 2 if side == 1 else -math.pi / 2)
                    emit("ashlar", rnd.choice(tones), transform(ch, m, (zz, y, z + (-cx if side == 1 else cx))), None, sharp=60)
                c += ww
        y += h
        j += 1
    sw = w * (1 - taper)
    if cap:
        emit("ashlar", 0xbab6ae, transform(hk.bevel_box(sw + 2.4, 1.6, d * (1 - taper * 0.7) + 2.4, 0.35), None, (x, top, z)), None)
        emit("room", 0x1a1816, cuboid(x - sw / 2 + 0.9, x + sw / 2 - 0.9, top + 1.4, top + 1.7, z - 2, z + 2), None)
        # 煙燻：口邊一圈黑
        emit("paint", 0x3a342e, cuboid(x - sw / 2 + 0.7, x + sw / 2 - 0.7, top + 1.55, top + 1.72, z - 2.4, z + 2.4, skip=("back", "bottom")), None)


def woodpile(x, z, rows, length, rnd, y0=0.0):
    """柴堆：一層層疊的劈柴，粗細不一，端面是年輪；兩側有木樁擋住，上面蓋一塊舊木板。沿 z。"""
    r = 1.4
    if hk.is_low():
        v, f = [], []
        pw = rows * r * 2.05
        emit("timber", 0xc4b498, cuboid(x - 1.2, x - 1.2 + pw, y0, y0 + rows * r * 1.75, z - length / 2, z + length / 2, skip=("bottom", "back")), None)
        return
    for i in range(rows):
        for j in range(rows - i):
            rr = r * rnd.uniform(0.82, 1.05)
            p = (x + j * r * 2.05 + i * r + rnd.uniform(-0.1, 0.1), y0 + r * 0.95 + i * r * 1.72, z - length / 2 + rnd.uniform(-0.5, 0.5))
            put_log(hk.WORLD, p[0], p[1], p[2], length * rnd.uniform(0.92, 1.0), rr, rnd, rnd.choice(LOG_TONES[:5]), m=hk.rot(ry=-math.pi / 2), seg=10, knots=0, stations=2, sag=0.05)
    for sx in (0, 1):
        px = x - r * 1.2 + sx * (rows * r * 2.05 + r * 0.4)
        for zz in (z - length * 0.4, z + length * 0.4):
            post_log(hk.WORLD, px, y0, zz, rows * r * 1.9, 0.55, rnd, seg=8, cap_a=False, knots=0, stations=2)
    emit("timber", 0xa89c88, cuboid(x - 1.5, x + rows * r * 2.1, y0 + rows * r * 1.75, y0 + rows * r * 1.75 + 0.5, z - length * 0.5, z + length * 0.5), None, sharp=40)


def shingle_plane(top, bot, x0, x1, rnd, tones=SHAKE_TONES, wid=(3.8, 6.2), expo=3.4, th=0.5, moss=0.0, ragged=True):
    """一片屋面的木片瓦：從 top=(y, z) 排到 bot=(y, z)，一排排疊瓦，每片寬窄、長短、色差都不一樣，
    簷口參差、有的翹起，moss 是青苔量。沿 x 從 x0 到 x1。"""
    low = hk.is_low()
    d = Vector((0, bot[0] - top[0], bot[1] - top[1]))
    length = d.length
    d.normalize()
    nrm = Vector((0, d.z, -d.y))
    if nrm.y < 0:
        nrm = -nrm
    t = Vector((1, 0, 0))
    if low:
        # 省面版：一整片屋面，沿屋面往下階梯狀（一排排瓦的意思），簷口是厚的
        steps = 5
        pts = []
        for i in range(steps):
            a, b = length * i / steps, length * (i + 1) / steps
            pts += [(a, 0.0), (b - 0.1, 0.0 + 0.5), (b, 0.0)]
        for sgnx in (0,):
            v, f = [], []
            for i, (u, h) in enumerate(pts):
                for xx in (x0, x1):
                    v.append(tuple(Vector((xx, top[0], top[1])) + d * u + nrm * h))
            for i in range(len(pts) - 1):
                f.append([2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2])
            emit("roof", rnd.choice(tones), hk.orient((v, f), nrm), None, solid=False, ao=0.4)
        dv = [(x0, top[0] - 0.25, top[1]), (x1, top[0] - 0.25, top[1]), (x1, bot[0] - 0.25, bot[1]), (x0, bot[0] - 0.25, bot[1])]
        emit("wall", 0x9a8c78, (dv, [[0, 1, 2, 3], [3, 2, 1, 0]]), None, solid=False)
        return d, nrm
    M = Matrix(((t.x, nrm.x, d.x), (t.y, nrm.y, d.y), (t.z, nrm.z, d.z)))
    ex = 3.6 if low else expo
    courses = int(length / ex) + 1
    for ci in range(courses):
        v0 = max(0.0, length - (ci + 1) * ex)          # 這一排的頂邊，從脊往下算
        x = x0 - rnd.uniform(0, 1.0)
        while x < x1:
            w = rnd.uniform(*wid) * (1.7 if low else 1.0)
            xe = min(x + w, x1 + 0.4)
            if xe - x < 0.8:
                break
            ln = ex * rnd.uniform(1.65, 2.05)
            if ragged and ci == 0:
                ln *= rnd.uniform(0.8, 1.3)
                if rnd.random() < 0.1 and not low:     # 簷口偶爾缺一片
                    x = xe
                    continue
            ln = min(ln, length - v0)
            col = shade(rnd.choice(tones), rnd.uniform(0.92, 1.06))
            if moss and not low:      # 青苔染在瓦上：一片一片的深淺不同，靠簷口與背陰處比較多，成塊不成圈
                nz = hk.noise3(x * 0.09 + 3.0, ci * 0.5, 7.0) + 0.22 * (1 - v0 / length) + rnd.uniform(-0.08, 0.08)
                mk = hk.smooth(0.62 - moss * 0.35, 0.95, nz) * 0.9
                if mk > 0.04:
                    col = hk.mix(col, MOSS_VERT, mk)
            m = M @ hk.rot(rx=rnd.uniform(0.0, 0.06), rz=rnd.uniform(-0.05, 0.05))
            p = Vector((0, top[0], top[1])) + d * v0 + nrm * (0.35 * (ci % 2)) + t * ((x + xe) / 2)
            vf = cuboid(-(xe - x) / 2 + 0.06, (xe - x) / 2 - 0.06, 0, th * (1.0 if low else rnd.uniform(0.8, 1.4)), 0, ln, skip=("back", "bottom"))
            emit("roof", col, transform(vf, m, tuple(p)), None, sharp=50, ao=0.4)
            x = xe - rnd.uniform(0.0, 0.35)
    # 屋面底板（遮住縫隙，也讓簷口底下看得到板）
    dv = [(x0, top[0] - 0.25, top[1]), (x1, top[0] - 0.25, top[1]), (x1, bot[0] - 0.25, bot[1]), (x0, bot[0] - 0.25, bot[1])]
    emit("wall", 0x9a8c78, (dv, [[0, 1, 2, 3], [3, 2, 1, 0]]), None, solid=False)
    return d, nrm


def gable_roof(W, D, y, rise, over, rake, rnd, moss=0.0, trim_tone=0xb9ac96, tones=SHAKE_TONES, rafters=True):
    """人字屋頂（脊線沿 x）：兩片木片瓦屋面、封簷板與山牆封檐板、圓木脊檁、露出的椽尾。"""
    half = W / 2 + rake
    s_out = D / 2 + over
    slope = rise / (D / 2)
    y_eave = y - slope * over
    for sgn in (-1, 1):
        shingle_plane((y + rise, 0.0), (y_eave, sgn * s_out), -half, half, rnd, tones, moss=moss)
        # 封簷板
        emit("timber", trim_tone, cuboid(-half - 0.5, half + 0.5, y_eave - 1.5, y_eave + 0.4, sgn * s_out - 0.5, sgn * s_out + 0.5), None, sharp=40)
        if rafters and not hk.is_low():
            n = int(W / 4.5) + 1
            for i in range(n):
                xx = -W / 2 + i * W / (n - 1)
                emit("timber", shade(trim_tone, 0.85), cuboid(xx - 0.5, xx + 0.5, y_eave - 2.2, y_eave - 0.8, sgn * (s_out - 4.0), sgn * (s_out - 0.4)), None, sharp=40)
        # 山牆封檐板（斜著壓在屋面邊緣，兩片疊成厚度）
        for ex in (-1, 1):
            a = Vector((ex * half, y_eave + 0.4, sgn * s_out))
            b = Vector((ex * half, y + rise + 0.8, 0.0))
            dd = b - a
            # 沿 (dy, dz) 的斜板：用兩點之間的長方條
            emit("timber", trim_tone, _strip(a, b, 1.5, 0.9), None, sharp=40)
    put_log(hk.WORLD, -half - 1.6, y + rise + 0.9, 0.0, 2 * half + 3.2, 1.5, rnd, 0xc4b498, seg=12, knots=0, sag=0.0, stations=3)


def _strip(a, b, w, t):
    """兩點之間一條寬 w、厚 t 的板（板面朝上與外）。"""
    a, b = Vector(a), Vector(b)
    d = (b - a)
    L = d.length
    d.normalize()
    side = d.cross(Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 0, 1))).normalized()
    up = side.cross(d).normalized()
    v = []
    for p, k in ((a, 0), (b, 1)):
        for sw in (-w / 2, w / 2):
            for st in (0, t):
                v.append(tuple(p + side * sw + up * st))
    f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
    return v, f


def gable_boards(W, D, y, rise, rnd, tones=PLANK_TONES, key="timber", inset=0.6):
    """兩端山牆的三角形：直板貼到屋面下，板子高低隨屋面變化。"""
    for ex in (-1, 1):
        f = hk.Facade(math.pi / 2 if ex > 0 else -math.pi / 2, W / 2 - inset)
        if hk.is_low():
            emit(key, rnd.choice(tones), hk.fill([(-D / 2, y - 0.5), (D / 2, y - 0.5), (0, y + rise - 0.4)], 0.2), f, solid=False)
            continue
        n = max(6, int(D / 3.2))
        for i in range(n):
            u = -D / 2 + (i + 0.5) * D / n
            hh = rise * (1 - abs(u) / (D / 2)) - 0.4
            if hh < 0.7:
                continue
            emit(key, rnd.choice(tones), cuboid(u - D / n / 2 + 0.07, u + D / n / 2 - 0.07, y - 0.5, y + hh, -0.5, 0.45), f, sharp=40)


def cabin0():
    """圓木疊砌屋：粗細不一的圓木、鞍形咬口與年輪切口、泥縫、木片瓦屋頂（長青苔）、門廊、石砌煙囪、柴堆。"""
    rnd = random.Random(10)
    W, D, rows, r = 54, 40, 14, 1.72
    pitch = r * 1.96
    top = r + rows * pitch
    front_ops = [(-4.5, 4.5, 0, 21), (-22.5, -13.5, 7, 21), (13.5, 22.5, 7, 21)]
    side_ops = [(-12, -4, 7, 19), (4, 12, 7, 19)]
    ops = {0: front_ops, 1: side_ops, 3: side_ops, 2: []}
    # 石基座：塊石砌，略比牆寬
    emit("ashlar", 0xa8a49c, cuboid(-W / 2 - 1, W / 2 + 1, -6, 0.2, -D / 2 - 1, D / 2 + 1), None, sharp=40)
    for side in range(4):
        fb = hk.Facade(side * math.pi / 2, (W if side % 2 else D) / 2 + 1.0)
        span = (D if side % 2 else W) / 2 + 1
        stone_course_face(fb, -span, span, -5.6, 0.0, rnd, 1.5, rows=(2.2, 3.4), step=(4.0, 7.5))
    frames = [wall_frame(s, W, D) for s in range(4)]
    for s in range(4):
        span = (D if s % 2 else W) / 2
        core_wall(frames[s], span, 0, top, ops[s], 0xb0a690)
        pitch_off = 0.0 if s % 2 == 0 else pitch / 2
        log_wall(frames[s], span, rows if s % 2 == 0 else rows - 1, r, pitch, pitch_off, rnd, ops[s], seg=LOG_SEG if s != 2 else 8, flat=(s == 2), cap_corner=(s != 2))
    front = frames[0]
    plank_door(front, 0, 0, 9, 20, rnd, lit=False)
    for k, x in enumerate((-18, 18)):
        cabin_window(front, x, 7, 9, 11, rnd, 0xb8ae9c, 0x7a9a80 if x < 0 else None, lit=False, seed=k)
    for s in (1, 3):
        for k, x in enumerate((-8, 8)):
            cabin_window(frames[s], x, 7, 8, 11, rnd, 0xb8ae9c, 0x7a9a80 if (s == 1 and x < 0) else None, seed=s * 3 + k)
    # 山牆與屋頂
    gable_boards(W, D, top - 0.6, 21, rnd)
    gable_roof(W, D, top, 21, 9, 5, rnd, moss=0.35)
    for ex in (-1, 1):
        for k in (-1, 1):
            put_log(hk.WORLD, ex * (W / 2 + 2.6) - (0 if ex > 0 else 4.0), top + 7.5, k * 7.5, 4.0, 1.1, rnd, seg=10, cap_a=ex < 0, cap_b=ex > 0, knots=0, stations=2)
    # 門廊：木地板、粗木柱、單坡雨庇
    for i in range(1 if hk.is_low() else 7):
        n_pl = 1 if hk.is_low() else 7
        hk.emit("timber", rnd.choice(PLANK_TONES), cuboid(-W / 2 + 3, W / 2 - 3, 0, 1.6, D / 2 + 1.0 + i * 12 / n_pl, D / 2 + 1.0 + (i + 1) * 12 / n_pl - (0.22 if n_pl > 1 else 0)), None, sharp=40)
    pz = D / 2 + 10.4
    for x in (-W / 2 + 6, -8, 8, W / 2 - 6):
        post_log(hk.WORLD, x, 1.6, pz, 30.4, 1.5, rnd, taper=0.92, seg=LOG_SEG, cap_a=False, cap_b=False, knots=0, stations=3)
        emit("ashlar", rnd.choice(STONE_TONES), transform(chunk(5.0, 1.2, 2.6, rnd, 0.25), None, (x, 0.9, pz)), None)
    put_log(hk.WORLD, -W / 2 + 3, 32.2, pz, W - 6, 1.5, rnd, seg=LOG_SEG, stations=3)
    for x in (-8, 8):
        for k in (-1, 1):
            emit("timber", 0xb9ac96, _strip((x + k * 6, 27, pz), (x, 31.8, pz), 1.5, 1.2), None)
    # 雨庇：單坡木片瓦
    shingle_plane((36.0, D / 2 + 1.0), (31.4, D / 2 + 14.0), -W / 2 - 1.2, W / 2 + 1.2, rnd, moss=0.25, wid=(2.8, 4.4))
    emit("timber", 0xb9ac96, cuboid(-W / 2 - 1.5, W / 2 + 1.5, 29.9, 31.9, D / 2 + 13.8, D / 2 + 14.6), None)
    # 欄杆：上下橫木、一排粗細不一的小圓木
    for x0, x1 in ((-W / 2 + 6, -12), (12, W / 2 - 6)):
        for yy, rr in ((8.4, 0.75), (4.6, 0.5)):
            put_log(hk.WORLD, x0, yy, pz, x1 - x0, rr, rnd, seg=10, knots=0, stations=2, sag=0.05)
        n = int((x1 - x0) / 3.0)
        for i in range(n + 1):
            post_log(hk.WORLD, x0 + (x1 - x0) * i / n, 1.6, pz, rnd.uniform(6.6, 7.2), rnd.uniform(0.38, 0.5), rnd, seg=8, cap_a=False, knots=0, stations=2)
    # 台階：半圓木
    for i in range(2):
        put_log(hk.WORLD, -6, 0.2 + i * 0.9, D / 2 + 13.2 + (1 - i) * 2.4, 12, 1.2, rnd, seg=12, knots=0, stations=2, sag=0.0, cap_a=True, cap_b=True)
    # 石砌煙囪貼在 +x 山牆
    stone_stack(W / 2 + 5.5, 0, -6, top + 13, 11, 14, rnd, face=3)
    woodpile(-W / 2 - 12, -D / 2 + 10, 3, 12, rnd)
    hang_lantern(front, 10, 12, lit=True)




# ---------- 板牆、斜向圓木、金屬屋面 ----------
def rot_to(d):
    """把本地 +x 轉到方向 d 的旋轉矩陣（上方向盡量朝 +y）。"""
    d = Vector(d).normalized()
    up = UPV if abs(d.dot(UPV)) < 0.95 else Vector((0, 0, 1))
    side = d.cross(up).normalized()
    up2 = side.cross(d).normalized()
    # 本地 x→d、y→up2、z→side（左手也無妨，端面與表面都是依 solid 重算法線）
    return Matrix(((d.x, up2.x, side.x), (d.y, up2.y, side.y), (d.z, up2.z, side.z)))


def log_between(a, b, r, rnd, f=None, color=None, key="log", seg=10, caps=True, taper=1.0, knots=0, sag=0.05):
    """兩點之間的一根圓木（斜撐、椽、柱）。座標是 frame 本地。"""
    a, b = Vector(a), Vector(b)
    L = (b - a).length
    put_log(f, a.x, a.y, a.z, L, r, rnd, color, m=rot_to(b - a), cap_a=caps, cap_b=caps, key=key, taper=taper, seg=seg, knots=knots, sag=sag, stations=3 if L > 14 else 2)


def iron_plate(f, x, y, z, w, h, t=0.35, bolts=2, axis="z"):
    """鐵板接頭：一塊鐵板加幾顆六角螺栓頭（鎖在木頭接縫上）。axis 是板面朝向 z（正面）或 x（側面）。"""
    if hk.is_low():
        return
    if axis == "z":
        emit("iron", 0x6e6e72, cuboid(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z, z + t), f, sharp=40)
        if not hk.is_low():
            for i in range(bolts):
                bx = x + (i - (bolts - 1) / 2) * (w * 0.6 / max(1, bolts - 1)) if bolts > 1 else x
                v, fa = hk.lathe([(0.42, 0), (0.42, 0.3), (0.2, 0.42)], 6)
                v = [(p[0] + bx, p[2] + y, p[1] + z + t) for p in v]  # 軸向換成 z
                emit("iron", 0x5a5a5e, (v, fa), f, sharp=60)
    else:
        emit("iron", 0x6e6e72, cuboid(x, x + t, y - h / 2, y + h / 2, z - w / 2, z + w / 2), f, sharp=40)


def board_wall(f, span, y0, y1, openings, rnd, tones=PLANK_TONES, bw=(3.6, 5.0), batten=True, key="timber", warp=0.35, z=0.0, ground_dirt=True):
    """直板加壓條的牆：每塊板子寬窄不一、翹曲（中間凸出、上下往內）、顏色灰化深淺不同，板縫壓窄條，條上有釘頭；
    洞口處板子截斷。z 是板背面離軸線的距離。"""
    low = hk.is_low()
    if low:
        emit(key, rnd.choice(tones), cuboid(-span, span, y0, y1, z, z + 0.9, skip=("back", "bottom")), f, sharp=40)
        return
    x = -span
    nails = []
    while x < span - 0.4:
        w = min(rnd.uniform(*bw), span - x)
        x0, x1 = x, x + w
        # 板子的垂直段：避開洞口
        segs = [(y0, y1)]
        for ox0, ox1, oy0, oy1 in openings:
            if ox0 < x1 and ox1 > x0:
                new = []
                for a, b in segs:
                    if oy0 > a:
                        new.append((a, min(b, oy0)))
                    if oy1 < b:
                        new.append((max(a, oy1), b))
                segs = [(a, b) for a, b in new if b - a > 0.8]
        tone = rnd.choice(tones)
        cup = rnd.uniform(0.12, 0.45)
        for a, b in segs:
            n = 3
            v, fa = [], []
            for i in range(n + 1):
                t = i / n
                yy = a + (b - a) * t
                bow = warp * rnd.uniform(0.8, 1.0) * math.sin(t * math.pi) * (1 if (x0 * 7) % 2 > 1 else -0.6)
                for xx, cz in ((x0 + 0.1, 0.0), (x1 - 0.1, 0.0)):
                    v.append((xx, yy, z + bow + cup * 0.0))
                for xx, cz in ((x1 - 0.1, cup), (x0 + 0.1, cup)):
                    v.append((xx, yy, z + bow + 0.7 + cz * 0.5))
            for i in range(n):
                p, q = i * 4, (i + 1) * 4
                for j in range(4):
                    fa.append([p + j, p + (j + 1) % 4, q + (j + 1) % 4, q + j])
            fa.append([0, 3, 2, 1])
            fa.append([n * 4 + 0, n * 4 + 1, n * 4 + 2, n * 4 + 3])
            emit(key, shade(tone, rnd.uniform(0.94, 1.04)), (v, fa), f, sharp=45)
        if batten:
            bx = x1
            for a, b in segs:
                emit(key, shade(tone, 0.86), cuboid(bx - 0.45, bx + 0.45, a, b, z + 0.5, z + 1.15, skip=("back", "bottom")), f, sharp=40)
                for yy in (a + 1.2, (a + b) / 2, b - 1.2):
                    if a + 0.6 < yy < b - 0.6 and rnd.random() < 0.8:
                        nails.append((bx, yy))
        x = x1
    if nails:
        v, fa = [], []
        for nx_, ny_ in nails:
            k = len(v)
            v += [(nx_ - 0.17, ny_ - 0.17, z + 1.17), (nx_ + 0.17, ny_ - 0.17, z + 1.17), (nx_ + 0.17, ny_ + 0.17, z + 1.17), (nx_ - 0.17, ny_ + 0.17, z + 1.17)]
            fa.append([k, k + 1, k + 2, k + 3])
        emit("iron", 0x555558, (v, fa), f, solid=False)
        # 釘子鏽出的細水痕
        v, fa = [], []
        for nx_, ny_ in nails[::2]:
            k = len(v)
            ln = rnd.uniform(1.0, 3.0)
            v += [(nx_ - 0.07, ny_ - ln, z + 1.16), (nx_ + 0.07, ny_ - ln, z + 1.16), (nx_ + 0.12, ny_, z + 1.16), (nx_ - 0.12, ny_, z + 1.16)]
            fa.append([k, k + 1, k + 2, k + 3])
        emit("paint", 0x8a6a4a, (v, fa), f, solid=False)


def lap_siding(f, span, y0, y1, openings, rnd, tones=PLANK_TONES, h=2.7, z=0.0, key="timber"):
    """橫向壓邊板：一片壓一片，下緣微微挑出；洞口處截斷，顏色深淺不一。"""
    low = hk.is_low()
    if low:
        emit(key, rnd.choice(tones), cuboid(-span, span, y0, y1, z, z + 0.9, skip=("back", "bottom")), f, sharp=40)
        return
    y = y0
    while y < y1 - 0.5:
        hh = min(h, y1 - y)
        blocked = sorted((a, b) for a, b, oa, ob in openings if oa < y + hh and ob > y)
        cur = -span
        tone = rnd.choice(tones)
        for a, b in blocked + [(span, span)]:
            if a - cur > 1.0:
                x0, x1 = cur + rnd.uniform(0, 0.4), a
                prof = [(0.0, 0.0), (0.0, 0.85), (hh, 0.2), (hh, 0.0)]
                v = [(xx, y + yy, z + zz) for xx in (x0, x1) for yy, zz in prof]
                fa = [[i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i] for i in range(4)] + [[3, 2, 1, 0], [4, 5, 6, 7]]
                emit(key, shade(tone, rnd.uniform(0.94, 1.04)), (v, fa), f, sharp=40)
            cur = max(cur, b)
        y += h * 0.92


def metal_plane(top, bot, x0, x1, rnd, color=0x9fb09f, rib=2.9, rust=0.25):
    """波浪鐵皮屋面：一片片搭接的鐵皮，每片顏色略不同、凸稜一條條，邊緣微翹，帶幾道鏽水痕。"""
    low = hk.is_low()
    d = Vector((0, bot[0] - top[0], bot[1] - top[1]))
    length = d.length
    d.normalize()
    nrm = Vector((0, d.z, -d.y))
    if nrm.y < 0:
        nrm = -nrm
    t = Vector((1, 0, 0))
    M = Matrix(((t.x, nrm.x, d.x), (t.y, nrm.y, d.y), (t.z, nrm.z, d.z)))
    n_panel = max(2, int((x1 - x0) / 7.5))
    pw = (x1 - x0) / n_panel
    for i in range(n_panel):
        xa = x0 + i * pw
        col = shade(color, rnd.uniform(0.9, 1.08))
        if low:
            emit("paint", col, transform(cuboid(xa, xa + pw, 0, 0.5, 0, length, skip=("back", "bottom")), M, (0, top[0], top[1])), None, sharp=60)
            continue
        # 一片波浪板：斷面是三角波，沿屋面方向擠出
        k = max(2, int(pw / rib))
        prof = [(xa + pw * j / (2 * k), (0.55 if j % 2 else 0.0)) for j in range(2 * k + 1)]
        ln_p = length - rnd.uniform(0, 0.3)
        v = [(px, h, 0.0) for px, h in prof] + [(px, h, ln_p) for px, h in prof]
        m = len(prof)
        fa = [[j, j + 1, m + j + 1, m + j] for j in range(m - 1)]
        # 背面另外一份（往下偏 0.04，頂點才不會被合併）：鐵皮有厚度，從簷口下面看也看得到
        v = v + [(px, h - 0.04, z) for px, h, z in v]
        fa = fa + [[a + 2 * m for a in f[::-1]] for f in fa]
        # 下方封一道厚度（簷口看得到的鐵皮厚）
        emit("paint", col, transform((v, fa), M, (0, top[0], top[1])), None, solid=False, sharp=70, ao=0.5)
        # 鏽水痕：從螺絲釘往下
        if rnd.random() < rust:
            px = xa + rnd.uniform(0.2, 0.8) * pw
            ln = rnd.uniform(length * 0.2, length * 0.7)
            sv = [(px - 0.2, 0.6, length * 0.15), (px + 0.2, 0.6, length * 0.15), (px + 0.35, 0.6, length * 0.15 + ln), (px - 0.35, 0.6, length * 0.15 + ln)]
            emit("paint", 0x9a6a46, transform((sv, [[0, 1, 2, 3], [3, 2, 1, 0]]), M, (0, top[0] + 0.02, top[1])), None, solid=False)
    return d, nrm


def legacy_lettering(body, style, width, height, pos, turn, color, depth=0.5):
    """用舊的 lettering.text 做立體字，再把它的物件轉成 house_kit 的零件（key 一律 paint）。"""
    sc.parts.clear()
    text(body, style, width, height, pos, turn, color, depth=depth)
    for key, col, ob in sc.parts:
        me = ob.data
        mw = ob.matrix_world
        emit("paint", col, ([tuple(mw @ v.co) for v in me.vertices], [list(p.vertices) for p in me.polygons]), None, sharp=50)
        bpy.data.objects.remove(ob)
    sc.parts.clear()


def gable_metal_roof(W, D, y, rise, over, rake, rnd, color, trim=0xb9ac96):
    half = W / 2 + rake
    s_out = D / 2 + over
    slope = rise / (D / 2)
    y_eave = y - slope * over
    for sgn in (-1, 1):
        metal_plane((y + rise, 0.0), (y_eave, sgn * s_out), -half, half, rnd, color)
        emit("timber", trim, cuboid(-half - 0.5, half + 0.5, y_eave - 1.5, y_eave + 0.4, sgn * s_out - 0.5, sgn * s_out + 0.5), None, sharp=40)
        for ex in (-1, 1):
            emit("timber", trim, _strip((ex * half, y_eave + 0.4, sgn * s_out), (ex * half, y + rise + 0.8, 0.0), 1.5, 0.9), None, sharp=40)
    emit("paint", shade(color, 0.85), cuboid(-half - 0.4, half + 0.4, y + rise - 0.1, y + rise + 1.3, -1.6, 1.6, skip=("bottom",)), None, sharp=50)


def leaf_blade(base, d, side, length, width, rnd, droop=0.0):
    """一片葉子：沿著微彎的中脈（先挺後垂）、兩側往上折成淺 V 形、葉尖收尖；雙面材質。"""
    base, d, side = Vector(base), Vector(d).normalized(), Vector(side).normalized()
    up = side.cross(d).normalized()
    if up.y < 0:
        up = -up
    prof = ((0.0, 0.08), (0.3, 0.55), (0.62, 0.5), (0.86, 0.26), (1.0, 0.0))
    rows = []
    for t, wf in prof:
        c = base + d * (length * t) + Vector((0, -droop * length * t * t, 0))
        rows.append((c - side * width * wf + up * width * wf * 0.28, c + up * width * 0.05, c + side * width * wf + up * width * wf * 0.28))
    v, fa = [], []
    for L, C, R in rows:
        v += [tuple(L), tuple(C), tuple(R)]
    for i in range(len(rows) - 1):
        a, b = i * 3, (i + 1) * 3
        fa.append([a, a + 1, b + 1, b])
        fa.append([a + 1, a + 2, b + 2, b + 1])
    return v, fa


LEAF_GREENS = (0x3f6a30, 0x4f7a36, 0x5c8a3c, 0x456f32, 0x6c9444, 0x386028)


def leaf_plant(center, radius, rnd, n=9):
    """盆栽的葉叢：從盆土長出的彎莖，每根莖頂與莖中各長一圈細長的葉子；土面是一圈深色的土。"""
    cx, cy, cz = center
    ring = [(cx + math.cos(i / 12 * math.tau) * radius * 0.92, cy, cz + math.sin(i / 12 * math.tau) * radius * 0.92) for i in range(12)]
    emit("paint", 0x3a2c20, ([(cx, cy, cz)] + ring, [[0, 1 + (i + 1) % 12, 1 + i] for i in range(12)]), None, solid=False)
    for i in range(n):
        a = i / n * math.tau + rnd.uniform(-0.3, 0.3)
        out = Vector((math.cos(a), 0, math.sin(a)))
        lean = rnd.uniform(0.25, 0.8)
        L = rnd.uniform(3.2, 6.0)
        base = Vector((cx, cy, cz)) + out * rnd.uniform(0.2, radius * 0.5)
        pts = []
        for k in range(5):
            t = k / 4
            pts.append(tuple(base + out * (L * lean * t * 0.9) + Vector((0, L * (t - 0.35 * t * t) * (1 - lean * 0.45), 0))))
        emit("leaf/double", rnd.choice(LEAF_GREENS), hk.tube(pts, lambda t: 0.16 * (1 - t) + 0.07, 5), None)
        tip = Vector(pts[-1])
        side0 = Vector((-out.z, 0, out.x))
        for j in range(5):
            aj = j / 5 * math.tau + rnd.uniform(-0.3, 0.3)
            dj = (out * math.cos(aj) * 0.7 + side0 * math.sin(aj) * 0.7 + Vector((0, 0.45 + 0.25 * rnd.random(), 0))).normalized()
            sj = dj.cross(Vector((0, 1, 0)))
            if sj.length < 0.05:
                sj = side0
            emit("leaf/double", rnd.choice(LEAF_GREENS), leaf_blade(tip, dj, sj, rnd.uniform(2.2, 3.6), rnd.uniform(0.7, 1.1), rnd, rnd.uniform(0.15, 0.5)), None, solid=False, sharp=80)
        mid = Vector(pts[2])
        for j in range(2):
            dj = (out * 0.8 + side0 * (0.5 if j else -0.5) + Vector((0, 0.3, 0))).normalized()
            emit("leaf/double", rnd.choice(LEAF_GREENS), leaf_blade(mid, dj, dj.cross(Vector((0, 1, 0))), rnd.uniform(1.8, 2.8), 0.8, rnd, 0.3), None, solid=False, sharp=80)


def cabin1():
    """林務站：灰綠色直板加壓條（板子翹曲、釘頭與鏽痕）、鐵皮屋頂、前廊、站名木牌、旗桿、無線電桁架桅桿、石砌煙囪。"""
    rnd = random.Random(30)
    W, D, fh = 50, 30, 28
    green = (0xc2d6bc, 0xb6cfae, 0xcadcc4, 0xa8c4a6, 0xbcd0b4)
    base = hk.Facade(0, 0)
    emit("ashlar", 0xa8a49c, cuboid(-W / 2 - 1, W / 2 + 1, -6, 0.2, -D / 2 - 1, D / 2 + 1), None, sharp=40)
    for side in range(4):
        fb = hk.Facade(side * math.pi / 2, (W if side % 2 else D) / 2 + 1.0)
        stone_course_face(fb, -((D if side % 2 else W) / 2 + 1), (D if side % 2 else W) / 2 + 1, -5.6, 0.0, rnd, 1.5, rows=(2.2, 3.4), step=(4.0, 7.5))
    front_ops = [(-14, -6, 0, 19), (0, 8, 10, 21), (12, 20, 10, 21)]
    side_ops = [(-10, -3, 10, 20), (3, 10, 10, 20)]
    ops = {0: front_ops, 1: side_ops, 3: side_ops, 2: [(-4, 4, 10, 20)]}
    emit("wall", 0xb0a690, cuboid(-W / 2 + 3.2, W / 2 - 3.2, 0, fh, -D / 2 + 3.2, D / 2 - 3.2), None)
    frames = [hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 0.9) for s in range(4)]
    for s in range(4):
        sp = (D if s % 2 else W) / 2 - 0.3
        core_wall(frames[s], sp, 0, fh, ops[s], 0xb0a690, depth=2.4)
        board_wall(frames[s], sp, 0, fh, ops[s], rnd, green, bw=(3.6, 5.0))
        # 腰帶與角柱
        emit("timber", 0xb4ab99, cuboid(-sp - 1.2, sp + 1.2, fh - 1.8, fh - 0.3, 0.9, 2.3, skip=("bottom",)), frames[s], sharp=40)
        emit("timber", 0xb4ab9a, cuboid(-sp - 1.2, sp + 1.2, 0, 2.2, 0.8, 1.9, skip=("bottom",)), frames[s], sharp=40)
    for sx in (-1, 1):
        for sz in (-1, 1):
            post_log(hk.WORLD, sx * (W / 2 - 0.2), 0, sz * (D / 2 - 0.2), fh + 0.5, 1.2, rnd, seg=10, taper=0.98, cap_a=False, cap_b=False, knots=0)
    gable_boards(W, D, fh, 14, rnd, green, "timber", inset=0.2)
    gable_metal_roof(W, D, fh, 14, 6, 3, rnd, 0x7a8f80)
    front = frames[0]
    plank_door(front, -10, 0, 8, 19, rnd, frame=0xb4ab99, r=0.9)
    cabin_window(front, 4, 10, 8, 11, rnd, 0xb4ab99, None, r=0.9, seed=2)
    cabin_window(front, 16, 10, 8, 11, rnd, 0xb4ab99, 0x7a9a80, lit=False, r=0.9, seed=3)
    for s in (1, 3):
        for k, x in enumerate((-6.5, 6.5)):
            cabin_window(frames[s], x, 10, 7, 10, rnd, 0xb4ab99, None, r=0.9, seed=s + k)
    cabin_window(frames[2], 0, 10, 8, 10, rnd, 0xb4ab99, None, r=0.9, seed=7)
    # 前廊：地板、三根木柱、單坡鐵皮雨庇、橫樑、斜撐
    n_pl = 1 if hk.is_low() else 6
    for i in range(n_pl):
        emit("timber", rnd.choice(PLANK_TONES), cuboid(-W / 2, W / 2, 0, 1.6, D / 2 + 0.5 + i * 12 / n_pl, D / 2 + 0.5 + (i + 1) * 12 / n_pl - (0.2 if n_pl > 1 else 0)), None, sharp=40)
    pz = D / 2 + 11
    for x in (-22, 0, 22):
        post_log(hk.WORLD, x, 1.6, pz, 26, 1.3, rnd, seg=LOG_SEG, taper=0.92)
    put_log(hk.WORLD, -W / 2 + 1, 27.4, pz, W - 2, 1.3, rnd, seg=LOG_SEG)
    for x in (-22, 0, 22):
        for k in (-1, 1):
            log_between((x + k * 5.5, 22.5, pz), (x, 27, pz), 0.8, rnd, seg=8, caps=False)
    metal_plane((28.6, D / 2 + 1.0), (26.2, D / 2 + 14.5), -W / 2 - 0.8, W / 2 + 0.8, rnd, 0x7a8f80)
    emit("timber", 0xb9ac96, cuboid(-W / 2 - 1, W / 2 + 1, 25.4, 27.2, D / 2 + 14.2, D / 2 + 15.0), None)
    for i in range(2):
        put_log(hk.WORLD, -14.5, 0.3 + i * 0.9, D / 2 + 12 + (1 - i) * 2.2, 10, 1.1, rnd, seg=12, knots=0, stations=2, sag=0.0)
    stone_stack(W / 2 + 4.5, -4, -6, fh + 22, 9, 12, rnd, face=3)
    # 旗桿與兩色三角旗
    post_log(hk.WORLD, -32, 0, 22, 64, 0.7, rnd, seg=8, taper=0.6, cap_a=False, knots=0, stations=3, sag=0.0)
    emit("iron", 0xc8a040, hk.lathe([(0.1, 0), (1.0, 0.8), (0.1, 1.8)], 8)[0:2] and ([(p[0] - 32, p[1] + 63.5, p[2] + 22) for p in hk.lathe([(0.1, 0), (1.0, 0.8), (0.1, 1.8)], 8)[0]], hk.lathe([(0.1, 0), (1.0, 0.8), (0.1, 1.8)], 8)[1]), None)
    for k, col in enumerate((0x2f7a4a, 0xe8c23a)):
        pts = [(0, 0), (16, -2.0 - 0.7 * k), (0, -2.4 - 2.4 * k)] if k == 0 else [(0, -2.4), (16, -2.7), (0, -4.8)]
        v = [(-31.4 + p[0], 62.4 + p[1], 22.2 + math.sin(p[0] * 0.5) * 0.4) for p in pts]
        emit("cloth/double", 0xd8e0d0 if k == 0 else 0xe8d8a0, (v, [[0, 1, 2]]), None, solid=False)
    # 無線電桅桿：三角桁架
    base_p = Vector((30, 0, -6))
    h = 66
    if hk.is_low():
        emit("iron", 0x8a8a8e, cuboid(base_p.x - 1.2, base_p.x + 1.2, 0, h, base_p.z - 1.2, base_p.z + 1.2, skip=("bottom",)), None)
        legs = []
    else:
        legs = [Vector((math.cos(i * 2.094) * 4.6, 0, math.sin(i * 2.094) * 4.6)) for i in range(3)]
    for lg in legs:
        emit("iron", 0x8a8a8e, hk.tube([base_p + lg, base_p + lg * 0.25 + Vector((0, h, 0))], 0.75, 5), None)
    n = 6 if legs else 0
    at = lambda t, j: base_p + legs[j] * (1 - t * 0.75) + Vector((0, h * t, 0))
    for k in range(n):
        for i in range(3):
            emit("iron", 0x8a8a8e, hk.tube([at(k / n, i), at((k + 1) / n, (i + 1) % 3)], 0.32, 4), None)
            emit("iron", 0x8a8a8e, hk.tube([at(k / n, i), at(k / n, (i + 1) % 3)], 0.28, 4), None)
    emit("paint", 0xd6422e, hk.lathe([(0.1, 0), (1.5, 0.9), (0.1, 1.8)], 8)[0:2] and ([(p[0] + 30, p[1] + h, p[2] - 6) for p in hk.lathe([(0.1, 0), (1.5, 0.9), (0.1, 1.8)], 8)[0]], hk.lathe([(0.1, 0), (1.5, 0.9), (0.1, 1.8)], 8)[1]), None)
    # 站名木牌：深色板上淺色板，刻「森林小屋」，兩條鐵鍊吊在廊簷下
    emit("timber", 0x8a7a68, hk.bevel_box(23, 6.6, 1.2, 0.3, (-6, 19.0, 29.0)), None)
    emit("timber", 0xe0d4b4, cuboid(-6 - 10.6, -6 + 10.6, 19.8, 24.8, 29.6, 30.1), None)
    if not hk.is_low():
        legacy_lettering("森林小屋", "song", 19.0, 4.2, (-6, 22.0, 30.1), 0, 0x3a2418, 0.5)
    for dx in (-9, 9):
        emit("iron", 0x6e6e72, hk.tube([(-6 + dx, 25.6, 29.4), (-6 + dx, 26.9, 29.4)], 0.2, 4), None)
    hang_lantern(front, 20, 14, lit=True)
    # 木桶盆栽與水桶
    emit("timber", 0xc4b498, hk.lathe([(2.8, 0), (3.3, 2.5), (3.0, 5.0)], 14)[0:2] and ([(p[0] + 14, p[1] + 1.6, p[2] + D / 2 + 4) for p in hk.lathe([(2.8, 0), (3.3, 2.5), (3.0, 5.0)], 14)[0]], hk.lathe([(2.8, 0), (3.3, 2.5), (3.0, 5.0)], 14)[1]), None)
    if not hk.is_low():
        leaf_plant((14, 6.4, D / 2 + 4), 2.7, rnd)


def cabin2():
    """兩層林務站：粗石砌一樓、二樓橫向壓邊板、挑出的陽台（粗木梁頭、圓木欄杆）、披簷、木片瓦屋頂、石砌大煙囪、柴堆。"""
    rnd = random.Random(40)
    W, D, fh = 58, 40, 26
    wood = (0xd0c0a4, 0xc4b498, 0xd8c8ac, 0xb8aa92, 0xcabca0)
    front_ops = {0: [(-5.5, 5.5, 0, 22), (-22.5, -13.5, 7, 21), (13.5, 22.5, 7, 21)], 1: [(-9, -1, 7, 19), (3, 11, 7, 19)], 3: [(-9, -1, 7, 19), (3, 11, 7, 19)], 2: [(-9, -1, 7, 19), (3, 11, 7, 19)]}
    up_ops = {0: [(-19, -10, 6, 18), (10, 19, 6, 18), (-4.5, 4.5, 0, 19)], 1: [(-9, -1, 7, 17), (3, 11, 7, 17)], 3: [(-9, -1, 7, 17), (3, 11, 7, 17)], 2: [(-9, -1, 7, 17), (3, 11, 7, 17)]}
    emit("ashlar", 0xa8a49c, cuboid(-W / 2 - 1.2, W / 2 + 1.2, -4, 0.2, -D / 2 - 1.2, D / 2 + 1.2), None, sharp=40)
    emit("ashlar", 0xb0aca4, cuboid(-W / 2 + 3.4, W / 2 - 3.4, 0, fh, -D / 2 + 3.4, D / 2 - 3.4), None)
    emit("wall", 0xb8aa92, cuboid(-W / 2 + 3.4, W / 2 - 3.4, fh, 2 * fh, -D / 2 + 3.4, D / 2 - 3.4), None)
    for s in range(4):
        sp = (D if s % 2 else W) / 2
        fs = hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 0.9)
        core_wall(fs, sp - 0.4, 0, fh, front_ops[s], 0xb0aca4, depth=2.6, key="ashlar")
        core_wall(hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 0.9, (0, fh, 0)), sp - 0.4, 0, fh, up_ops[s], 0xb8aa92, depth=2.6)
        stone_course_face(fs, -sp + 0.2, sp - 0.2, 0.0, fh, rnd, 2.2, skip=front_ops[s], step=(4.0, 8.0), rows=(3.0, 4.8))
        fu = hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 0.9, (0, fh, 0))
        lap_siding(fu, sp - 0.4, 0, fh, up_ops[s], rnd, wood, 2.7, z=0.0)
    # 轉角大石
    for sx in (-1, 1):
        for sz in (-1, 1):
            y = 0.0
            while y < fh - 1:
                hh = rnd.uniform(3.0, 4.6)
                ch = chunk(rnd.uniform(4.2, 6.5), min(hh, fh - y), 3.0, rnd, 0.25)
                emit("ashlar", rnd.choice(STONE_TONES), transform(ch, None, (sx * (W / 2 - 2.0), y, sz * (D / 2 - 0.1))), None) if not hk.is_low() else None
                y += hh
    emit("timber", 0xcbbfa8, cuboid(-W / 2 - 0.8, W / 2 + 0.8, fh - 0.8, fh + 0.8, -D / 2 - 0.8, D / 2 + 0.8), None, sharp=40)
    ff = hk.Facade(0, D / 2 - 0.9)
    bf = hk.Facade(0, D / 2 - 0.9, (0, fh, 0))
    plank_door(ff, 0, 0, 10.5, 21, rnd, frame=0xb4ab99, r=1.0)
    for k, x in enumerate((-18, 18)):
        cabin_window(ff, x, 9, 9, 12, rnd, 0xb4ab99, 0x6e3c30 if x < 0 else None, lit=False, r=1.0, seed=k)
        cabin_window(bf, x, 7, 9, 11, rnd, 0xb4ab99, 0x6e3c30, r=1.0, seed=k + 10)
    for s in (1, 3, 2):
        f = hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 0.9)
        up = hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 0.9, (0, fh, 0))
        for k, x in enumerate((-5, 7)):
            cabin_window(f, x, 9, 8, 10, rnd, 0xb4ab99, 0x6e3c30 if s != 2 else None, r=1.0, seed=s * 3 + k)
            cabin_window(up, x, 7, 8, 10, rnd, 0xb4ab99, None, r=1.0, seed=s * 3 + k + 20)
    plank_door(bf, 0, 0, 9, 19, rnd, frame=0xb4ab99, r=1.0)
    # 陽台：出挑的粗樑、地板、圓木欄杆、兩根立柱、小屋頂
    bw, bd = 34, 9
    for i in range(2 if hk.is_low() else 7):
        x = -bw / 2 + 1.5 + i * (bw - 3) / 6 if not hk.is_low() else (-bw / 2 + 1.5 if i == 0 else bw / 2 - 1.5)
        emit("timber", 0xb4a58f, cuboid(x - 0.9, x + 0.9, fh - 3.2, fh - 1.4, D / 2 - 1.0, D / 2 + bd), None, sharp=40)
        if i % 2 == 0:
            log_between((x, fh - 8.5, D / 2 - 0.4), (x, fh - 2.2, D / 2 + bd - 1.4), 0.9, rnd, seg=8, caps=False)
    n_pl = 1 if hk.is_low() else 9
    for i in range(n_pl):
        emit("timber", rnd.choice(PLANK_TONES), cuboid(-bw / 2, bw / 2, fh - 1.4, fh - 0.2, D / 2 - 0.5 + i * bd / n_pl, D / 2 - 0.5 + (i + 1) * bd / n_pl - (0.15 if n_pl > 1 else 0)), None, sharp=40)
    for yy, rr in ((fh + 6.0, 0.7), (fh + 2.7, 0.5)):
        put_log(hk.WORLD, -bw / 2 + 0.5, yy, D / 2 + bd - 0.5, bw - 1.0, rr, rnd, seg=10, knots=0, stations=3, sag=0.05)
    for i in range(10):
        post_log(hk.WORLD, -bw / 2 + 0.5 + i * (bw - 1.0) / 9, fh - 0.2, D / 2 + bd - 0.5, rnd.uniform(6.0, 6.5), rnd.uniform(0.38, 0.5), rnd, seg=8, cap_a=False, knots=0, stations=2)
    for k in (-1, 1):
        post_log(hk.WORLD, k * (bw / 2 - 0.6), fh - 0.2, D / 2 + bd - 0.6, 22, 1.1, rnd, seg=LOG_SEG, taper=0.95)
    shingle_plane((fh + 20.6, D / 2 + 0.5), (fh + 16.4, D / 2 + bd + 3.0), -bw / 2 - 1.8, bw / 2 + 1.8, rnd, moss=0.3, wid=(3.0, 4.6))
    # 披簷：一樓上方的單坡雨檐
    shingle_plane((fh - 2.0, D / 2 - 0.5), (fh - 5.8, D / 2 + 5.5), -W / 2 - 1.5, W / 2 + 1.5, rnd, moss=0.3)
    # 主屋頂
    top = 2 * fh
    gable_boards(W, D, top - 0.6, 20, rnd, wood, "timber")
    gable_roof(W, D, top, 20, 8, 5, rnd, moss=0.5)
    # 門前台階
    for i in range(3):
        emit("ashlar", rnd.choice(STONE_TONES), transform(chunk(14 - i * 1.6, 1.6, 4.0, rnd, 0.3), None, (0, i * 1.4 - 1.0, D / 2 + 3.4 + (2 - i) * 3.2 - 1.0)), None)
    stone_stack(W / 2 + 6, 0, -4, 66, 11, 14, rnd, face=3)
    woodpile(-W / 2 - 14, -D / 2 + 8, 3, 12, rnd)
    hang_lantern(ff, 9, 14, lit=True)




# ---------- 瞭望樹屋 ----------
def iron_band(center, axis_dir, r, rnd, w=0.9):
    """圍住圓木的鐵箍（一圈扁環，加一顆鎖緊的螺栓頭）。center 在圓木軸線上，axis_dir 是圓木走向。"""
    if hk.is_low():
        return
    d = Vector(axis_dir).normalized()
    side = d.cross(UPV if abs(d.dot(UPV)) < 0.9 else Vector((1, 0, 0))).normalized()
    up = side.cross(d).normalized()
    c0 = Vector(center)
    n = 14
    pts = [tuple(c0 + (side * math.cos(i / n * math.tau) + up * math.sin(i / n * math.tau)) * (r + 0.18)) for i in range(n)]
    v, fa = [], []
    for k, off in enumerate((-w / 2, w / 2)):
        for p in pts:
            v.append(tuple(Vector(p) + d * off))
    for i in range(n):
        fa.append([i, (i + 1) % n, n + (i + 1) % n, n + i])
    emit("iron", 0x6e6e72, (v, fa), None, solid=False, sharp=60)
    bolt = c0 + side * (r + 0.4)
    emit("iron", 0x5a5a5e, cuboid(bolt.x - 0.35, bolt.x + 0.35, bolt.y - 0.35, bolt.y + 0.35, bolt.z - 0.35, bolt.z + 0.35), None)


def lookout():
    """瞭望樹屋：大樹幹居中（板根、樹皮稜、青苔），四根斜腿與交叉斜撐把平台托住，之字樓梯、繩梯、圓木欄杆，
    頂上是圓木小屋與木片瓦屋頂；接頭有鐵箍與鐵板，樹幹與木頭上有青苔和水漬。"""
    rnd = random.Random(50)
    low = hk.is_low()
    H, base, top = 96, 27, 12
    lerp = lambda a, b, t: a + (b - a) * t
    at = lambda k, sx, sz: (sx * lerp(base, top, k), k * H + 4, sz * lerp(base, top, k))
    # 大樹幹：粗而不整齊，底部有板根，表面有縱向的樹皮稜
    n = 8 if low else 16
    levels = 6 if low else 16
    rings = []
    for lv in range(levels):
        t = lv / (levels - 1)
        y = -4 + t * (H + 30)
        r = lerp(9.5, 5.2, t ** 0.8) * (1 + 0.25 * max(0, 1 - t * 9) ** 2) + math.sin(lv * 1.7) * 0.35
        cx, cz = math.sin(lv * 0.8) * 0.9, math.cos(lv * 0.6) * 0.8
        rings.append([(cx + math.cos(j / n * math.tau) * r * (1 + 0.06 * math.sin(j * 3 + lv) + 0.04 * math.sin(j * 7 + lv * 2)), y, cz + math.sin(j / n * math.tau) * r * (1 + 0.06 * math.sin(j * 3 + lv) + 0.04 * math.sin(j * 7 + lv * 2))) for j in range(n)])
    v = [p for rg in rings for p in rg]
    fa = []
    for i in range(levels - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            fa.append([a, b, b + n, a + n])
    fa.append([j for j in range(n)][::-1])
    fa.append([(levels - 1) * n + j for j in range(n)])
    # 樹幹下段染上青苔（頂點色，越靠近地面越綠），中段淡淡一層，上段是灰褐樹皮
    cut1, cut2 = max(1, levels // 4), max(2, levels // 2)
    bands = ((0, cut1 * n, hk.mix(0xa89c8c, MOSS_VERT, 0.5)), (cut1 * n, cut2 * n, hk.mix(0xa89c8c, MOSS_VERT, 0.2)), (cut2 * n, len(fa), 0xa89c8c))
    for lo_, hi_, col_ in bands:
        emit("log", col_, (v, fa[lo_:hi_]), None, sharp=50)
    if not low:
        for j in range(5):    # 板根
            a = j / 5 * math.tau + 0.3
            emit("log", 0x9a8e7e, hk.tube([(math.cos(a) * 8.5, 1, math.sin(a) * 8.5), (math.cos(a) * 15, 0.3, math.sin(a) * 15), (math.cos(a) * 25, -3, math.sin(a) * 25)], lambda t: 3.0 * (1 - t) ** 0.8 + 0.4, 10), None, sharp=60)
        for j in range(8):    # 樹皮稜
            a = j / 8 * math.tau + 0.6
            pts = []
            for k in range(8):
                t = k / 7
                yy = 4 + t * (H + 16)
                rr = lerp(9.6, 5.3, t ** 0.8) + 0.5
                pts.append((math.cos(a + math.sin(t * 5 + j) * 0.12) * rr, yy, math.sin(a + math.sin(t * 5 + j) * 0.12) * rr))
            emit("log", 0x8a7e70, hk.tube(pts, 0.8, 6), None, sharp=60)
    # 石基與四根斜腿
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        emit("ashlar", rnd.choice(STONE_TONES), hk.bevel_box(11, 6, 11, 0.6, (sx * base, -1.5, sz * base)), None, sharp=50)
        a, b = Vector(at(0, sx, sz)), Vector(at(1, sx, sz))
        log_between(a - Vector((0, 1.5, 0)), b, 1.9, rnd, seg=LOG_SEG, taper=0.85, caps=True, knots=1, sag=0.2)
        iron_band(a + (b - a) * 0.12, b - a, 1.9, rnd)
    for i in range(4):
        ka, kb = i / 4, (i + 1) / 4
        for sx, sz, tx, tz in ((-1, -1, 1, -1), (1, -1, 1, 1), (1, 1, -1, 1), (-1, 1, -1, -1)):
            log_between(at(ka, sx, sz), at(kb, tx, tz), 0.8, rnd, seg=8, caps=False)
            log_between(at(ka, tx, tz), at(kb, sx, sz), 0.8, rnd, seg=8, caps=False)
            log_between(at(kb, sx, sz), at(kb, tx, tz), 1.0, rnd, seg=10, caps=True)
            # 榫接處的鐵件
            p = Vector(at(kb, sx, sz))
            if not low:
                emit("iron", 0x6e6e72, cuboid(p.x - 1.6, p.x + 1.6, p.y - 1.4, p.y + 1.0, p.z - 1.6, p.z + 1.6), None, sharp=40)
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        a = at(0.78, sx, sz)
        log_between(a, (sx * 6, H + 0.5, sz * 6), 1.0, rnd, seg=8, caps=False)
    # 之字形樓梯
    for i in range(4):
        a, b = at(i / 4, 1, 1), at((i + 1) / 4, 1, 1)
        d = 1 if i % 2 == 0 else -1
        frm = -d * lerp(base, top, i / 4) * 0.7
        to = d * lerp(base, top, (i + 1) / 4) * 0.7
        z = lerp(base, top, (i + 0.5) / 4) + 2.4
        st = 0 if low else 12
        for s_ in range(st):
            t = s_ / st
            xc = lerp(frm, to, t + 0.5 / st)
            emit("timber", rnd.choice(PLANK_TONES), cuboid(xc - (abs(to - frm) / st + 0.3) / 2, xc + (abs(to - frm) / st + 0.3) / 2, lerp(a[1], b[1], t) - 0.4, lerp(a[1], b[1], t) + 0.7, z - 3, z + 3), None, sharp=40)
        for dz in (-3, 3):
            log_between((frm, a[1] - 0.3, z + dz), (to, b[1] - 0.3, z + dz), 0.7, rnd, seg=8, caps=False)
            log_between((frm, a[1] + 6.4, z + dz), (to, b[1] + 6.4, z + dz), 0.6, rnd, seg=8, caps=False)
        emit("timber", 0xc4b498, cuboid(to - 9, to + 9, b[1] - 1.4, b[1] - 0.1, z - 6, z + 6), None, sharp=40)
        for dz in (-5.5, 5.5):
            for xx in (to - 8, to + 8):
                post_log(hk.WORLD, xx, b[1], z + dz, 6, 0.55, rnd, seg=8, cap_a=False, knots=0, stations=2)
    # 繩梯：兩條粗繩加橫木
    if not low:
        for dx in (-2.8, 2.8):
            emit("cloth", 0x7a6a50, hk.tube([(dx - 14, H + 4, 31), (dx - 14 + rnd.uniform(-0.2, 0.2), H * 0.5, 36), (dx - 14, 8, 38)], 0.45, 6), None)
        for k in range(18):
            yy = 10 + k * (H - 6) / 18
            emit("timber", rnd.choice((0x988868, 0x8c7c60, 0xa09070)), cuboid(-16.8, -11.2, yy, yy + 0.7, 36 + (1 - yy / H) * 2 - 0.5, 36 + (1 - yy / H) * 2 + 0.5), None, sharp=40)
    # 平台：粗樑、地板、環形欄杆
    deck = 40
    n_pl = 1 if low else 10
    for i in range(n_pl):
        emit("timber", rnd.choice(PLANK_TONES), cuboid(-deck / 2, deck / 2, H + 1.7, H + 2.7, -deck / 2 + i * deck / n_pl, -deck / 2 + (i + 1) * deck / n_pl - (0.15 if n_pl > 1 else 0)), None, sharp=40)
    for k in (-1, 1):
        put_log(hk.WORLD, -deck / 2 - 2, H + 0.6, k * 17, deck + 4, 1.3, rnd, seg=LOG_SEG, knots=0, stations=3)
        put_log(hk.WORLD, k * 17, H + 0.4, deck / 2 + 2, deck + 4, 1.2, rnd, seg=LOG_SEG, knots=0, stations=3, m=hk.rot(ry=math.pi / 2))
    for sd in range(4):
        f = hk.Facade(sd * math.pi / 2, deck / 2 - 0.6, (0, H + 2.8, 0))
        for yy, rr in ((7.4, 0.6), (3.2, 0.45)):
            put_log(f, -deck / 2, yy, 0, deck, rr, rnd, seg=10, knots=0, stations=3, sag=0.06)
        for i in range(13):
            xx = -deck / 2 + i * deck / 12
            post_log(f, xx, 0, 0, 7.2 + rnd.uniform(-0.2, 0.2), 0.5 if i % 3 else 0.75, rnd, seg=8, cap_a=False, knots=0, stations=2)
    # 頂上小木屋：圓木牆，一面一個窗，屋頂木片瓦
    cw, cy = 28, H + 3.0
    cab = hk.Facade(0, 0, (0, cy, 0))
    rows_c = 7
    for s in range(4):
        fs = hk.Facade(s * math.pi / 2, cw / 2 - 1.2, (0, cy, 0))
        ops = [(-9, -3, 7, 16), (3, 9, 7, 16)] if s == 0 else [(-4.5, 4.5, 7, 16)] if s != 2 else [(-4, 4, 7, 16)]
        core_wall(fs, cw / 2, 0, rows_c * 3.4, ops, 0xb0a690, depth=2.4)
        log_wall(fs, cw / 2 - 0.2, rows_c if s % 2 == 0 else rows_c - 1, 1.7, 3.4, 0.0 if s % 2 == 0 else 1.7, rnd, ops, ext=2.0, seg=LOG_SEG if s != 2 else 8)
        for k, (a, b, c0, d0) in enumerate(ops):
            cabin_window(fs, (a + b) / 2, c0, b - a, d0 - c0, rnd, 0xb4ab99, 0x7a9a80 if s == 0 and k == 0 else None, lit=(s == 1), r=1.7, seed=s * 4 + k)
    gable_boards(cw, cw, cy + rows_c * 3.4 - 0.6, 12, rnd, PLANK_TONES, "timber", inset=1.4)
    gable_roof(cw, cw, cy + rows_c * 3.4, 12, 5, 3, rnd, moss=0.5)
    if low:
        emit("iron", 0x8a8a8e, cuboid(-0.4, 0.4, cy + rows_c * 3.4 + 14, cy + rows_c * 3.4 + 40, -0.4, 0.4), None)
        return
    emit("iron", 0x8a8a8e, hk.tube([(0, cy + rows_c * 3.4 + 14, 0), (0, cy + rows_c * 3.4 + 40, 0)], 0.4, 6), None)
    emit("cloth/double", 0xd8452e, ([(0.4, cy + rows_c * 3.4 + 38.0, 0), (9.0, cy + rows_c * 3.4 + 37.0, 0.2), (0.4, cy + rows_c * 3.4 + 33.5, 0)], [[0, 1, 2]]), None, solid=False)
    # 吊在樓梯平台下的燈
    for sx in (-1, 1):
        emit("glow", 0xffc56a, cuboid(sx * 20.2 - 0.9, sx * 20.2 + 0.9, H + 8.0, H + 10.4, 19.3, 21.1), None)
        emit("iron", 0x6e6e72, hk.tube([(sx * 20.2, H + 10.4, 20.2), (sx * 20.2, H + 12.4, 20.2)], 0.15, 4), None)


# ---------- 帳篷 ----------
def dome_cloth(key, color, A, B, C, phi0, phi1, th_end, cols, rows, gores=8, sag=0.03, wrinkle=0.012, rnd=None, hem_sag=0.35, bands=1, tones=None):
    """半橢圓球面的帳篷布：每一片裁片中間往內凹（縫線與營柱處繃緊）、細小的皺褶、下緣有扇形垂邊。
    th_end 是最下緣的天頂角；分成 bands 條橫帶，每條顏色略不同（下面髒一點）。"""
    out = []
    for bnd in range(bands):
        r0 = rows * bnd // bands
        r1 = rows * (bnd + 1) // bands
        verts, faces = [], []
        for j in range(r0, r1 + 1):
            th = 0.02 + (th_end - 0.02) * j / rows
            for i in range(cols + 1):
                ph = phi0 + (phi1 - phi0) * i / cols
                g = (ph * gores / math.tau) % 1.0
                dent = -sag * math.sin(g * math.pi) * min(1.0, th * 2.0)
                wr = wrinkle * math.sin(ph * 23 + th * 17) * math.sin(th * 5) + wrinkle * 0.6 * math.sin(ph * 41 - th * 9)
                scallop = 0.0
                if j >= rows - 1:
                    scallop = -hem_sag * (0.5 + 0.5 * math.cos(g * math.tau)) * 0.0 - hem_sag * math.sin(g * math.pi) * 0.5
                k = 1.0 + dent + wr
                y = B * math.cos(th) * k + (scallop if j == rows else 0.0)
                verts.append((A * math.sin(th) * math.cos(ph) * k, y, C * math.sin(th) * math.sin(ph) * k))
        for j in range(r1 - r0):
            for i in range(cols):
                a = j * (cols + 1) + i
                faces.append([a, a + 1, a + cols + 2, a + cols + 1])
        tone = (tones[bnd] if tones else color)
        out.append((key, tone, (verts, faces)))
    return out


def tent():
    """登山圓頂帳：外穿的細營柱、柱間微微內凹並有皺褶的篷布、縫線、下緣垂邊與離地的裙邊，
    三角形前庭與半開的拉鍊門（一半捲起綁住）、透氣窗、拉繩地釘；旁邊有折疊椅和背包。"""
    rnd = random.Random(60)
    low = hk.is_low()
    A, B, C = 14.0, 11.0, 11.0
    hem = 0.16
    cols = 16 if low else 48
    rows = 3 if low else 14
    gp = 8
    top_edge = math.pi / 2 - hem
    # 地布與內帳
    emit("paint", 0x5a5d62, hk.bevel_box(30, 0.3, 24, 0.1, (0, 0, 0)), None)
    if not low:
        for k, c_, vf in dome_cloth("paint", 0x3a3d42, A * 0.84, B * 0.84, C * 0.84, 0, math.tau, math.pi / 2, 24, 3, 8, 0.0, 0.0):
            emit(k, c_, vf, None, solid=False)
    # 外帳：z > 0 主色、z < 0 輔色（頂點色近白，顏色來自遊戲端的主色與輔色），下面幾圈稍微髒一點
    tones_a = [0xf6f6f6, 0xf0f0f0, 0xe6e4e0, 0xd6d2cc] if not low else [0xf2f2f2]
    for k, c_, vf in dome_cloth("cloth/double*", 0xf4f4f4, A, B, C, 0, math.pi, top_edge, cols // 2, rows, gp, 0.035, 0.016, rnd, bands=len(tones_a), tones=tones_a):
        emit(k, c_, vf, None, solid=False, sharp=80)
    for k, c_, vf in dome_cloth("cloth/double^", 0xf4f4f4, A, B, C, math.pi, math.tau, top_edge, cols // 2, rows, gp, 0.035, 0.016, rnd, bands=len(tones_a), tones=tones_a):
        emit(k, c_, vf, None, solid=False, sharp=80)
    ring = [(A * 1.012 * math.sin(top_edge) * math.cos(i / 36 * math.tau), B * math.cos(top_edge), C * 1.012 * math.sin(top_edge) * math.sin(i / 36 * math.tau)) for i in range(36)]
    emit("paint", 0x3a3d42, hk.tube(ring, 0.28, 5 if low else 8, True), None)
    if low:
        # 省面版：折疊椅與背包只留大形（外框要和精緻版一致）
        emit("cloth/double", 0x3a5a7a, cuboid(-26.0, -20.2, 0.0, 4.2, 4.4, 9.6), None)
        emit("cloth/double", 0xc4542f, transform(hk.bevel_box(4.6, 7.4, 3.2, 0.1), hk.rot(ry=0.5), (21.5, 0.0, 8.0)), None)
        emit("paint", 0x9a9ea4, cuboid(-0.3, 0.3, 0.0, 0.6, -23.9, -21.8), None)
        emit("paint", 0x9a9ea4, cuboid(-20.2, -19.6, 0.0, 0.6, -13.4, -12.6), None)
        emit("paint", 0x9a9ea4, cuboid(19.6, 20.2, 0.0, 0.6, -13.4, -12.6), None)
    if not low:
        # 縫線：沿每條裁片邊走，一排小針腳
        for g in range(gp):
            ph = g * math.tau / gp
            pts = [(A * math.sin(th) * math.cos(ph) * 1.003, B * math.cos(th) * 1.003, C * math.sin(th) * math.sin(ph) * 1.003) for th in (0.1 + t * (top_edge - 0.1) / 12 for t in range(13))]
            emit("paint", 0x4a4a4a, hk.tube(pts, 0.07, 4), None)
        # 營柱：細、有弧度，貼在帳外；柱頭穿過套環固定
        for ang, (ra, rb) in ((0, (A, B)), (math.pi / 2, (C, B))):
            pts = [(math.cos(ang) * (ra * 1.035) * math.cos(t), rb * 1.035 * math.sin(t) - 0.15, math.sin(ang) * (ra * 1.035) * math.cos(t)) for t in (0.1 + k * (math.pi - 0.2) / 16 for k in range(17))]
            emit("paint", 0x8a8a8e, hk.tube(pts, 0.26, 8), None)
            for t in (0.35, 0.8, 1.35, math.pi - 0.35, math.pi - 0.8, math.pi - 1.35):
                x, y, z = math.cos(ang) * (ra * 1.035) * math.cos(t), rb * 1.035 * math.sin(t) - 0.15, math.sin(ang) * (ra * 1.035) * math.cos(t)
                emit("paint", 0x3a3d42, hk.bevel_box(0.9, 0.9, 0.9, 0.15, (x, y - 0.4, z)), None)
    # 三角形前庭：兩片側布從主帳往前下斜，有皺褶與下垂
    R0, R1 = 7.6, 6.0
    ridge0 = Vector((0, 4.3, 10.2))
    ridge1 = Vector((0, 5.4, 20.0))
    gl0, gr0 = Vector((-R0, 0.4, 10.6)), Vector((R0, 0.4, 10.6))
    gl1, gr1 = Vector((-R1, 0.4, 19.0)), Vector((R1, 0.4, 19.0))

    def cloth_patch(key, color, p00, p10, p11, p01, nu=6, nv=6, sag=0.35, wr=0.12):
        P = [Vector(p) for p in (p00, p10, p11, p01)]
        nrm = (P[1] - P[0]).cross(P[3] - P[0]).normalized()
        nu, nv = (3, 3) if low else (nu, nv)
        v, fa = [], []
        for j in range(nv + 1):
            for i in range(nu + 1):
                u, w = i / nu, j / nv
                q = P[0].lerp(P[1], u).lerp(P[3].lerp(P[2], u), w)
                q = q - nrm * (sag * math.sin(math.pi * u) * math.sin(math.pi * w) + wr * math.sin(u * 17 + w * 5) * math.sin(math.pi * w) * 0.4)
                v.append(tuple(q))
        for j in range(nv):
            for i in range(nu):
                a = j * (nu + 1) + i
                fa.append([a, a + 1, a + nu + 2, a + nu + 1])
        emit(key, color, (v, fa), None, solid=False, sharp=80)

    cloth_patch("cloth/double*", 0xe8e8e8, gl0, gl1, ridge1, ridge0, 8, 8, 0.6, 0.3)
    cloth_patch("cloth/double*", 0xe8e8e8, gr1, gr0, ridge0, ridge1, 8, 8, 0.6, 0.3)
    mid = Vector((0, 0.4, 19.6))
    emit("paint", 0x1a1c20, ([(-R1 + 0.6, 0.45, 17.4), (R1 - 0.6, 0.45, 17.4), (0, 4.4, 17.4)], [[0, 1, 2], [2, 1, 0]]), None, solid=False)
    cloth_patch("cloth/double^", 0xeeeeee, gl1, mid, ridge1, ridge1 + Vector((-0.01, 0, 0)), 4, 6, 0.15, 0.1)
    if not low:
        emit("paint", 0x2a2d31, hk.tube([mid, ridge1], 0.07, 4), None)
        emit("paint", 0xb0b4ba, cuboid(-0.1, 0.5, 0.9, 1.8, 19.7, 20.0), None)
        emit("cloth/double*", 0xf0f0f0, hk.tube([ridge1, (R1 * 0.5, 3.4, 19.9), (R1 * 0.9, 1.6, 19.2)], lambda t: 0.8 - 0.3 * t, 8), None)
        emit("paint", 0xd9d6cc, hk.tube([(R1 * 0.5, 3.8, 20.0), (R1 * 0.5, 2.6, 20.0)], 0.1, 4), None)
        cloth_patch("cloth/double*", 0xeeeeee, (-1.8, 9.0, -7.4), (1.8, 9.0, -7.4), (1.6, 9.9, -5.0), (-1.6, 9.9, -5.0), 3, 3, -0.15, 0.05)
        # 拉繩與地釘
        for gx, gz, ax, ay, az in ((-20, -13, -9.0, 5.0, -6.0), (20, -13, 9.0, 5.0, -6.0), (-19, 18, -5.5, 2.6, 15.0), (19, 18, 5.5, 2.6, 15.0), (0, -22, 0, 7.6, -7.6)):
            emit("cloth", 0xd9d6cc, hk.tube([(ax, ay, az), ((ax + gx) / 2, (ay + 0.5) / 2 + 0.3, (az + gz) / 2), (gx, 0.5, gz)], 0.1, 4), None)
            emit("paint", 0xe2872f, cuboid((ax + gx) / 2 - 0.45, (ax + gx) / 2 + 0.45, (ay + 0.5) / 2 + 0.3, (ay + 0.5) / 2 + 0.8, (az + gz) / 2 - 0.25, (az + gz) / 2 + 0.25), None)
            d = Vector((gx - ax, 0, gz - az)).normalized()
            emit("paint", 0x9a9ea4, hk.tube([(gx, 0.5, gz), (gx + d.x * 1.8, -1.0, gz + d.z * 1.8)], 0.22, 6), None)
        # 折疊椅：座布略下垂、椅背微仰，四隻腳都踩在地上
        cx, cz = -23, 7
        for dx, dz in ((-2.4, -2.2), (2.4, -2.2), (-2.4, 2.2), (2.4, 2.2)):
            emit("paint", 0x9a9ea4, hk.tube([(cx + dx, 0.0, cz + dz), (cx + dx * 0.9, 3.9, cz + dz * 0.85)], 0.22, 6), None)
        emit("cloth/double", 0x3a5a7a, transform(hk.bevel_box(5.8, 0.4, 5.0, 0.12), hk.rot(rx=0.06), (cx, 3.8, cz)), None, solid=True)
        emit("cloth/double", 0x3a5a7a, transform(hk.bevel_box(5.8, 4.6, 0.4, 0.12), hk.rot(rx=-0.22), (cx, 4.0, cz - 2.6)), None, solid=True)
        for dx in (-2.8, 2.8):
            emit("paint", 0x9a9ea4, hk.tube([(cx + dx, 3.9, cz + 2.2), (cx + dx, 5.0, cz - 2.3), (cx + dx, 8.4, cz - 3.2)], 0.2, 6), None)
        # 背包：軟布袋（下半塌坐在地上、上半微微往後仰、表面有皺褶），有上蓋、扣帶、側袋、水壺與捲起的睡墊
        backpack(21.5, 8.0, 0.5, rnd)


def pillow(a, b, c, e, nu, nv, rnd, amp=0.0, seed=0, sag=0.0):
    """軟布袋的外形：超橢球（e 越小越方），表面用雜訊壓出皺褶；底面壓平坐在地上；sag 讓上半往下塌。"""
    spow = lambda t, k: math.copysign(abs(t) ** k, t)
    v = []
    for j in range(nv + 1):
        pv = -math.pi / 2 + math.pi * j / nv
        for i in range(nu):
            pu = math.tau * i / nu
            x = a * spow(math.cos(pv), e) * spow(math.cos(pu), e)
            y = b * spow(math.sin(pv), e)
            z = c * spow(math.cos(pv), e) * spow(math.sin(pu), e)
            n1 = hk.noise3(x * 0.5 + seed, y * 0.5, z * 0.5) - 0.5
            n2 = hk.noise3(x * 1.4, y * 1.4 + seed, z * 1.4) - 0.5
            k = 1.0 + amp * (n1 * 1.2 + n2)
            y2 = y - sag * max(0.0, y) ** 2 / max(b, 0.1) * 0.3
            v.append((x * k, max(-b * 0.82, y2 * k), z * k))
    f = []
    for j in range(nv):
        for i in range(nu):
            p, q = j * nu + i, j * nu + (i + 1) % nu
            f.append([p, q, q + nu, p + nu])
    return v, f


def backpack(px, pz, turn, rnd):
    """軟布背包（本地座標面朝 +z，整個轉 turn 再放到 (px, 0, pz)）。"""
    m = hk.rot(ry=turn)
    put = lambda key, col, vf, off, mm=None, **kw: emit(key, col, transform(vf, (m @ mm) if mm is not None else m, tuple(m @ Vector(off) + Vector((px, 0, pz)))), None, **kw)
    body, lid, pocket, strap, buckle, bottle = 0xb84a2c, 0x953a22, 0xa94328, 0x2a2c2e, 0x8a8e92, 0x6a8fa8
    # 主袋：高 6.4、寬 4.6、深 3.2，底坐在地上
    put("cloth/double", body, pillow(2.3, 3.2, 1.6, 0.55, 18, 12, rnd, 0.1, 3, 0.9), (0, 3.0, 0), solid=False, sharp=70)
    # 上蓋：蓋住袋口、往前垂下，前緣呈弧形
    put("cloth/double", lid, pillow(2.4, 0.9, 1.9, 0.5, 14, 8, rnd, 0.08, 9), (0, 6.1, 0.1), hk.rot(rx=0.22), solid=False, sharp=70)
    # 兩側的網袋：鼓鼓的，一邊插著水壺
    for sg in (-1, 1):
        put("cloth/double", pocket, pillow(0.75, 1.5, 0.95, 0.5, 10, 7, rnd, 0.1, 5 + sg), (sg * 2.35, 1.7, 0.2), hk.rot(rz=sg * 0.06), solid=False, sharp=70)
    v, fa = hk.lathe([(0.55, 0), (0.6, 0.5), (0.6, 2.3), (0.4, 2.8), (0.3, 3.1)], 10)
    put("paint", bottle, (v, fa), (-2.4, 2.4, 0.3), hk.rot(rz=0.08))
    # 扣帶：兩條從蓋子前緣垂下去扣在袋身上，加一條橫的壓縮帶；扣具是小塊的鐵灰
    for sx in (-0.95, 0.95):
        put("cloth/double", strap, hk.bevel_box(0.5, 3.5, 0.12, 0.04, (0, 0, 0)), (sx, 3.0, 1.85), hk.rot(rx=-0.1), solid=False)
        put("paint", buckle, hk.bevel_box(0.7, 0.55, 0.3, 0.08, (0, 0, 0)), (sx, 3.0, 2.0))
    put("cloth/double", strap, hk.bevel_box(4.4, 0.4, 0.12, 0.04, (0, 0, 0)), (0, 2.4, 1.8), solid=False)
    # 睡墊：捲在蓋子上面，兩端是圓的，中間一條帶子
    v, fa = hk.tube([(-2.2, 0, 0), (2.2, 0, 0)], 0.95, 12)
    put("cloth/double", 0x3a6a8a, (v, fa), (0, 7.4, 0.2))
    put("cloth/double", strap, hk.bevel_box(0.4, 2.1, 0.25, 0.05, (0, 0, 0)), (0.0, 7.4 - 1.0, 0.2))


# ---------- 水車磨坊與水車 ----------
def stain(f, x, y0, y1, w, rnd, z=0.0, color=0x6e6a5c):
    """牆上一道往下的水漬（細長、上寬下窄的深色薄片）。"""
    if hk.is_low():
        return
    v = [(x - w / 2, y1, z), (x + w / 2, y1, z), (x + w * 0.2, y0, z), (x - w * 0.2, y0, z)]
    emit("paint", color, hk.orient((v, [[0, 1, 2, 3]]), Vector((0, 0, 1))), f, solid=False)


def mill():
    """水車磨坊：粗石砌一樓（石縫長苔、牆腳濕黑）、半木構二樓（粗樑、斜撐、鐵件）、木片瓦屋頂，
    正面山牆有吊貨樑，右側木水槽（水漬、青苔、鐵箍）通到水車頂。"""
    rnd = random.Random(70)
    low = hk.is_low()
    W, D, fh = 48, 36, 26
    ops = {0: [(-5.5, 5.5, 0, 21), (-18, -11, 8, 18), (11, 18, 8, 18)], 1: [(-6, 6, 8, 18)], 3: [(-6, 6, 8, 18)], 2: [(-6, 6, 8, 18)]}
    emit("ashlar", 0xa8a49c, cuboid(-W / 2 - 1.5, W / 2 + 1.5, -4, 0.3, -D / 2 - 1.5, D / 2 + 1.5), None, sharp=40)
    emit("ashlar", 0xb0aca4, cuboid(-W / 2 + 3.4, W / 2 - 3.4, 0, fh, -D / 2 + 3.4, D / 2 - 3.4), None)
    for s in range(4):
        sp = (D if s % 2 else W) / 2
        fs = hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 1.0)
        core_wall(fs, sp - 0.4, 0, fh, ops[s], 0xb0aca4, depth=2.6, key="ashlar")
        stone_course_face(fs, -sp + 0.2, sp - 0.2, 0.0, fh, rnd, 2.4, skip=ops[s], step=(3.6, 8.0), rows=(2.8, 4.8), moss=0.9)
    ff = hk.Facade(0, D / 2 - 1.0)
    plank_door(ff, 0, 0, 10, 20, rnd, 0xb8ab94, frame=0xa89c88, r=1.0)
    # 石拱門楣：一塊塊楔形拱石
    for i in range(0 if low else 9):
        a0, a1 = math.pi * i / 9, math.pi * (i + 1) / 9
        am = (a0 + a1) / 2
        emit("ashlar", rnd.choice(STONE_TONES), transform(chunk(2.8, 3.2, 2.2, rnd, 0.2), hk.rot(rz=am - math.pi / 2), (math.cos(am) * 6.6, 20.4 + math.sin(am) * 2.0, D / 2 - 0.4)), None)
    for k, x in enumerate((-14.5, 14.5)):
        cabin_window(ff, x, 8, 7, 10, rnd, 0x8a7a66, 0x5a7a52, lit=False, r=1.0, seed=k)
    for s in (1, 3, 2):
        cabin_window(hk.Facade(s * math.pi / 2, (W if s % 2 else D) / 2 - 1.0), 0, 8, 8, 10, rnd, 0x8a7a66, None, r=1.0, seed=s)
    # 二樓：灰泥量體（雨痕、水漬、牆腳髒污烘進頂點色）加外露的半木構
    vol = hk.volume("wall", W - 0.6, fh, D - 0.6, (0, fh, 0), color=0xe6dcc2, round_r=0.5, below=0.0, grid=(5.0, 4.0), fine_sides=(0, 1, 2, 3))
    emit("ashlar", 0xb8b4ac, hk.bevel_box(W + 1.6, 1.4, D + 1.6, 0.3, (0, fh - 0.7, 0)), None)
    for s in range(4):
        sp = (D if s % 2 else W) / 2
        f = vol.face(s)
        n = int(sp * 2 / 11.5)
        xs = [-sp + 0.8 + i * (2 * sp - 1.6) / n for i in range(n + 1)]
        beam_tone = 0x9a8c78
        for xx in (xs if not low else xs[::2]):
            emit("timber", beam_tone, hk.bevel_box(1.6, fh - 1.2, 1.2, 0.2, (xx, 1.4, 0.55)), f, sharp=50)
        for yy, hh in (((1.0, 1.6), (fh - 1.8, 1.6), (fh * 0.5, 1.2)) if not low else ((fh * 0.5, 1.2),)):
            emit("timber", beam_tone, hk.bevel_box(2 * sp, hh, 1.3, 0.2, (0, yy, 0.6)), f, sharp=50)
        for a_, b_ in zip(xs[:-1], xs[1:]):
            if s == 0 and abs((a_ + b_) / 2) < 6:
                continue
            m_ = (a_ + b_) / 2
            for p0, p1 in (((a_ + 0.8, 2.2), (m_ - 0.2, fh * 0.5 - 0.4)), ((b_ - 0.8, 2.2), (m_ + 0.2, fh * 0.5 - 0.4))):
                log_between(f.at(*p0, 0.7), f.at(*p1, 0.7), 0.55, rnd, key="timber", seg=6, caps=False, color=beam_tone)
        # 榫接處的鐵釘板
        for xx in xs[1:-1:2]:
            iron_plate(f, xx, fh * 0.5, 1.2, 1.8, 2.4, 0.3, 2)
        if s % 2 == 0:
            for x in ((-14, 14) if s == 0 else (-9, 9)):
                hk.cut(f, [(px + x, py + 8.6) for px, py in hk.outline(7, 9, "flat")], 4.0)
                cabin_window(f, x, 8.6, 7, 9, rnd, 0x8a7a66, 0x5a7a52, lit=False, r=0.9, seed=s * 2 + (x > 0))
        else:
            hk.cut(f, [(px, py + 8.6) for px, py in hk.outline(8, 9, "flat")], 4.0)
            cabin_window(f, 0, 8.6, 8, 9, rnd, 0x8a7a66, None, r=0.9, seed=s)
        # 水漬：從木構交接與窗台往下
        for xx in xs[::2]:
            stain(f, xx + rnd.uniform(-1, 1), 2.0, rnd.uniform(fh * 0.6, fh - 2), rnd.uniform(0.8, 1.6), rnd, 0.65)
    top = 2 * fh
    gable_boards(W, D, top - 0.2, 20, rnd, (0xe0d6bc, 0xd8cdb2, 0xe4dac0), "wall", inset=0.8)
    for ex in (-1, 1):
        f = hk.Facade(math.pi / 2 if ex > 0 else -math.pi / 2, W / 2 - 0.6)
        for sgn in (-1, 1):
            log_between(f.at(sgn * (D / 2 - 1), top, 0.4), f.at(0, top + 19.4, 0.4), 0.8, rnd, seg=6, caps=False, color=0x9a8c78)
        log_between(f.at(0, top, 0.4), f.at(0, top + 10, 0.4), 0.6, rnd, seg=6, caps=False, color=0x9a8c78)
    gable_roof(W, D, top, 20, 6, 4, rnd, moss=0.5, tones=(0xc4b49e, 0xb0a28e, 0xa89c8a, 0xbaa88e))
    # 煙囪（磚石）
    stone_stack(-12, -6, top - 2, top + 22, 7, 7, rnd, taper=0.15, face=-1)
    # 屋頂前坡的閣樓吊門：小山牆老虎窗、吊貨樑、滑輪、麻袋
    dz = 15.0
    wy = top + 20 * (1 - dz / (D / 2)) - 1.0
    wh = 10.0
    emit("wall", 0xe0d6bc, cuboid(-4.8, 4.8, wy, wy + wh, dz - 0.5, dz + 0.5), None)
    for sx in (-1, 1):
        emit("timber", 0x9a8c78, hk.bevel_box(1.1, wh + 0.4, 1.3, 0.2, (sx * 4.8, wy, dz + 0.2)), None)
        emit("wall", 0xe0d6bc, cuboid(sx * 4.6 - 0.4, sx * 4.6 + 0.4, wy, wy + wh, 7.0, dz), None)
    emit("timber", 0x9a8c78, hk.bevel_box(10.4, 1.2, 1.3, 0.2, (0, wy + wh - 0.4, dz + 0.2)), None)
    emit("room", 0x1e1a16, cuboid(-3.2, 3.2, wy + 1.0, wy + 8.2, dz + 0.5, dz + 0.7), None, solid=False)
    for sx in (-1, 1):
        log_between((sx * 3.4, wy + 1.0, dz + 1.0), (sx * 5.8, wy + 8.2, dz + 3.6), 0.4, rnd, seg=6, caps=False, color=0x9a8c78) if not low else None
    yr = wy + wh + 3.6
    emit("timber", 0xb9ac96, hk.bevel_box(1.3, 1.6, 11.0, 0.2, (0, yr - 0.8, dz + 6.5)), None)
    log_between((0, wy + wh - 1.0, dz + 1.4), (0, yr - 0.6, dz + 9.6), 0.7, rnd, seg=8, caps=False)
    if not low:
        emit("cloth", 0xd8c8a0, hk.tube([(0, yr - 1.2, dz + 11.0), (0, wy - 8.0, dz + 11.0)], 0.3, 6), None)
        emit("iron", 0x6e6e72, hk.bevel_box(1.4, 1.4, 1.4, 0.2, (0, yr - 2.9, dz + 11.0)), None)
        emit("cloth/double", 0xe0d4b0, hk.lathe([(0.3, 0), (2.0, 1.2), (2.2, 2.6), (1.2, 4.0), (0.2, 4.3)], 12)[0:2] and ([(p[0], p[1] + wy - 13.0, p[2] + dz + 11.0) for p in hk.lathe([(0.3, 0), (2.0, 1.2), (2.2, 2.6), (1.2, 4.0), (0.2, 4.3)], 12)[0]], hk.lathe([(0.3, 0), (2.0, 1.2), (2.2, 2.6), (1.2, 4.0), (0.2, 4.3)], 12)[1]), None)
        for i in range(3):   # 門口的麻袋
            ox = -18 + i * 4.4
            emit("cloth/double", rnd.choice((0xe2d4b0, 0xd8c8a0)), hk.lathe([(0.5, 0), (2.2, 0.8), (2.4, 2.6), (1.6, 4.2), (0.3, 4.6)], 10)[0:2] and ([(p[0] + ox, p[1], p[2] + D / 2 + 4 - (i % 2) * 2) for p in hk.lathe([(0.5, 0), (2.2, 0.8), (2.4, 2.6), (1.6, 4.2), (0.3, 4.6)], 10)[0]], hk.lathe([(0.5, 0), (2.2, 0.8), (2.4, 2.6), (1.6, 4.2), (0.3, 4.6)], 10)[1]), None)
    for k in range(2):
        emit("ashlar", rnd.choice(STONE_TONES), transform(chunk(15 - k * 2.5, 1.1, 4.2 - k * 1.2, rnd, 0.3), None, (0, -0.1 + k * 1.0, D / 2 + 3 - k * 1.1)), None)
    # 引水槽：從牆邊一路送到水車頂端，槽尾（x = 52）正好停在水車最高點的水斗上方
    tx0, tx1, ty = 24.5, 52.0, 46.4
    for i in range(1 if low else 5):
        n_pl = 1 if low else 5
        emit("timber", hk.mix(rnd.choice(PLANK_TONES), MOSS_VERT, 0.0 if low else rnd.uniform(0.1, 0.4)), cuboid(tx0, tx1, ty - 1.4, ty - 0.4, -2.7 + i * 5.4 / n_pl, -2.7 + (i + 1) * 5.4 / n_pl - (0.08 if n_pl > 1 else 0)), None, sharp=40)
    for z in (-2.7, 2.7):
        emit("timber", 0xa89c88, hk.bevel_box(tx1 - tx0 + 0.6, 3.2, 0.8, 0.15, ((tx0 + tx1) / 2, ty - 2.5, z)), None)
    if not low:
        for x in (28.5, 34, 39.5, 45, 50.5):
            emit("iron", 0x6e6e72, cuboid(x - 0.4, x + 0.4, ty - 3.9, ty + 0.4, -3.3, 3.3), None, sharp=40)
    for x in (29, 40):
        for z in (-3.0, 3.0):
            log_between((x, -1, z * 1.25), (x, ty - 1.0, z), 1.1, rnd, seg=10, caps=False)
        emit("timber", 0xa89c88, cuboid(x - 0.7, x + 0.7, ty - 12.7, ty - 11.3, -3.8, 3.8), None, sharp=40)
        for z in (-3.0, 3.0):
            log_between((x - 0.2, ty - 12, z * 1.1), (x + 4.4, ty - 4.5, z), 0.6, rnd, seg=6, caps=False)
            log_between((x + 0.2, ty - 12, z * 1.1), (x - 4.4, ty - 4.5, z), 0.6, rnd, seg=6, caps=False)
    for z in (-3.0, 3.0):
        log_between((40.4, ty - 8, z), (47.5, ty - 1.6, z), 0.6, rnd, seg=6, caps=False)
    # 水車軸的石墩：落地，上面是木軸承座與鐵襯
    for z in (-11.8, 11.8):
        emit("ashlar", rnd.choice(STONE_TONES), hk.bevel_box(7.4, 22.0, 4.6, 0.5, (49, -3, z)), None, sharp=50)
        emit("timber", 0xa89c88, hk.bevel_box(6, 4.4, 4.8, 0.3, (49, 18.6, z)), None)
        emit("iron", 0x6e6e72, hk.bevel_box(6.6, 0.8, 5.2, 0.15, (49, 23.0, z)), None)
    # 牆邊的木桶（有鐵箍）
    if not low:
        for k in range(2):
            bx = -W / 2 + 6 + k * 7
            prof = [(2.8, 0), (3.3, 1.4), (3.4, 2.8), (3.3, 4.2), (2.8, 5.6)]
            v, fa = hk.lathe(prof, 14)
            emit("timber", 0xc4b498, ([(p[0] + bx, p[1], p[2] + D / 2 + 3) for p in v], fa), None, sharp=60)
            for yy, rr in ((1.1, 3.28), (4.5, 3.28)):
                v, fa = hk.lathe([(rr, 0), (rr, 0.45)], 14)
                emit("iron", 0x6e6e72, ([(p[0] + bx, p[1] + yy, p[2] + D / 2 + 3) for p in v], fa), None, solid=False)


def waterwheel():
    """水車：兩圈木輪緣夾著十六個直的木水斗，四根貫穿的輻條在輪緣兩側錯開交疊榫接，粗軸上有鐵箍；
    輪緣上有鐵板接頭、鐵釘，青苔斑塊與濕黑的水痕平均分布在整圈（轉到哪裡都一樣）。"""
    rnd = random.Random(80)
    low = hk.is_low()
    R = 22.0
    zr = 5.4
    n_rim = 12 if low else 40
    for z in (-zr, zr):
        pts = [(math.cos(i / n_rim * math.tau) * R, math.sin(i / n_rim * math.tau) * R, z) for i in range(n_rim)]
        if low:
            emit("log", 0xb8aa92, hk.tube(pts, 1.35, 5, True), None, sharp=60)
        else:
            per = n_rim // 8     # 輪緣分八段，各段的灰褐與青苔深淺不同（頂點色）
            for g in range(8):
                arc = [pts[(g * per + i) % n_rim] for i in range(per + 1)]
                tone = hk.mix(shade(0xb8aa92, rnd.uniform(0.82, 1.05)), MOSS_VERT, rnd.choice((0.0, 0.0, 0.25, 0.45, 0.6)))
                emit("log", tone, hk.tube(arc, 1.35, 10), None, sharp=60)
        if low:
            continue
        for i in range(0, n_rim, 5):    # 輪緣的接榫鐵板與鐵釘
            a = i / n_rim * math.tau
            emit("iron", 0x6e6e72, transform(cuboid(-0.4, 0.4, -1.5, 1.5, -1.9, 1.9), hk.rot(rz=a), (math.cos(a) * R, math.sin(a) * R, z)), None, sharp=40)
            for dz in (-1.1, 1.1):
                emit("iron", 0x5a5a5e, hk.bevel_box(0.5, 0.5, 0.5, 0.1, (math.cos(a) * R + 0.4 * math.cos(a), math.sin(a) * R + 0.4 * math.sin(a), z + dz - 0.25)), None)
    # 輻條：四根通過軸心的直木，兩側輪緣各錯開，交疊處用榫與鐵釘固定
    for k, z in enumerate((-zr, zr)):
        for i in range(4):
            a = i / 4 * math.pi + (math.pi / 8 if k else 0)
            dz = 0.55 if i % 2 else -0.55
            if low:
                emit("timber", 0xb8aa92, transform(cuboid(-(R - 0.6), R - 0.6, -0.7, 0.7, -0.7, 0.7), hk.rot(rz=a), (0, 0, z + dz)), None)
            else:
                put_log(hk.WORLD, -(R - 0.6) * math.cos(a), -(R - 0.6) * math.sin(a), z + dz, 2 * (R - 0.6), 0.9, rnd, rnd.choice(LOG_TONES), m=hk.rot(rz=a), cap_a=True, cap_b=True, seg=10, knots=0, stations=3, sag=0.0)
    # 十六個水斗：背板沿徑向、底板斜接到前一塊；板子夾在兩圈輪緣之間
    n = 8 if low else 16
    for i in range(n):
        a = i / n * math.tau
        ca, sa = math.cos(a), math.sin(a)
        wet = rnd.random() < 0.35
        tone = shade(rnd.choice(PLANK_TONES), 0.78 if wet else 1.0)
        r0, r1 = R - 1.8, R + 1.5
        emit("timber", tone, transform(cuboid(r0, r1, -0.25, 0.25, -zr, zr, skip=("back",) if low else ()), hk.rot(rz=a), (0, 0, 0)), None, sharp=40)
        ao = a - 0.42 * (16 / n)
        q0 = Vector((math.cos(ao) * (R - 0.4), math.sin(ao) * (R - 0.4), 0))
        p1 = Vector((ca * r1, sa * r1, 0))
        d = q0 - p1
        emit("timber", shade(tone, 0.92), transform(cuboid(0, d.length, -0.25, 0.25, -zr, zr), Matrix.Rotation(math.atan2(d.y, d.x), 3, "Z"), (p1.x, p1.y, 0)), None, sharp=40)
    # 軸、鐵箍、軸頸
    put_log(hk.WORLD, 0, 0, -10.8, 21.6, 2.2, rnd, 0xb0a28a, m=hk.rot(ry=-math.pi / 2), seg=LOG_SEG, knots=0, stations=3, sag=0.0)
    for z in (-9.0, -3.2, 3.2, 9.0):
        iron_band((0, 0, z), (0, 0, 1), 2.2, rnd, 0.9)
    if not low:
        for z in (-zr, zr):
            emit("timber", 0xa89c88, hk.bevel_box(5.6, 5.6, 2.8, 0.3, (0, -5.6, z)), None)


# ---------- 木棧道 ----------
def boardwalk_module(seed=90):
    """可重複的一段，長 20（z 從 -10 到 10）、寬 10；原點在桁條底面，木板面在 y = 1.2。
    木板寬窄不一、偶有缺角與翹起，下面有三根縱桁、成對的木樁，兩側有立柱與雙層扶手。"""
    rnd = random.Random(seed)
    L, Wd = 20.0, 10.0
    z = -L / 2
    i = 0
    while z < L / 2 - 0.4:
        w = min(rnd.choice((1.5, 1.8, 2.1, 2.4, 2.8)), L / 2 - z)
        if w < 0.9:
            break
        col = shade(PLANK, rnd.uniform(0.8, 1.12))
        wid = Wd - rnd.choice((0, 0, 0, 0.5, 0.9))
        lift = rnd.choice((0, 0, 0, 0.12, -0.1))
        box("wood", col, (wid, 1.1, w - 0.22), (rnd.uniform(-0.25, 0.25), 0.1 + lift, z + w / 2), (0, rnd.uniform(-0.012, 0.012), 0), 0.0 if sc.LITE else 0.12)
        if rnd.random() < 0.2:  # 缺角：板子一角被磨掉，露出下面的桁條
            box("wood", shade(OLD_PLANK, 0.7), (1.8, 0.5, w - 0.4), (wid / 2 - 1.2, 0.0, z + w / 2))
        for sx in (-1, 1):  # 釘頭
            if not sc.LITE:
                box("metal", 0x3A3D40, (0.34, 0.2, 0.34), (sx * 4.0, 1.2 + lift, z + w / 2))
        z += w
        i += 1
    for x in (-4.2, 0, 4.2):
        beam("wood", 0x5A3A24, (x, -1.5, -L / 2 - 0.2), (x, -1.5, L / 2 + 0.2), 1.6, 1.5)
    for zz in (-5, 5):
        beam("wood", 0x4A3220, (-5, -3.4, zz), (5, -3.4, zz), 1.8, 1.8)
        for x in (-4.4, 4.4):
            tube("wood", 0x4A3828, [(x, -16, zz + rnd.uniform(-0.2, 0.2)), (x + rnd.uniform(-0.1, 0.1), -4, zz), (x, 0.2, zz)], 1.15, 6, 1.0)
            tube("metal", 0x3A3D40, [(x, -3.6, zz), (x, -4.2, zz)], 1.45, 6)
        if zz == 5:
            for sx in (-1, 1):
                beam("wood", OLD_PLANK, (sx * 4.4, -9, zz - 4.5), (sx * 4.4, -2, zz - 0.4), 0.9, 0.9)
    # 兩側立柱（位置避開接縫）與雙層扶手，立柱上有圓帽，中間加斜撐
    for sx in (-1, 1):
        x = sx * 4.9
        for zz in (-9.2, 0.0, 9.2):
            h = 7.2 - (0.6 if zz == 0 else 0)
            tube("wood", 0x6A4A2C, [(x, -0.2, zz), (x + rnd.uniform(-0.1, 0.1), h * 0.5, zz), (x, h, zz)], 0.62, 5)
            box("wood", 0x4A3220, (1.3, 0.5, 1.3), (x, h, zz), None, 0.1)
            box("metal", 0x2A2D31, (0.3, 0.9, 1.0), (x - sx * 0.5, 1.9, zz))
        tube("wood", 0x6A4A2C, [(x, 6.5, -L / 2), (x, 6.55, 0), (x, 6.45, L / 2)], 0.55, 4)
        tube("wood", 0x6A4A2C, [(x, 3.5, -L / 2), (x, 3.5, 0), (x, 3.5, L / 2)], 0.42, 4)
        for k in range(1, 6):
            zz = -L / 2 + k * L / 6
            if abs(zz) < 1.2 or abs(zz) > 9.2:
                continue
            tube("wood", shade(0x6A4A2C, rnd.uniform(0.9, 1.1)), [(x, 0.8, zz), (x, 3.5, zz)], 0.3, 3)
        tube("wood", OLD_PLANK, [(x, 1.0, -9.2), (x, 5.2, -4.8)], 0.38, 3)
        tube("wood", OLD_PLANK, [(x, 1.0, 9.2), (x, 5.2, 4.8)], 0.38, 3)


# ---------- 吊橋塔 ----------
def bridgetower():
    """吊橋的塔：石砌塔基、四根往上收的鋼柱加交叉斜撐、兩道橫樑、頂上的纜索鞍座。
    座標：x 沿橋、z 橫跨橋，橋面在 y = 0，塔柱在 z = ±reach（半幅加 14，由 forge 傳進來的 foot 算）；橋面下的墩柱由程式產生。"""
    reach, high = SIZES.get("foot", 124) - 22, 104  # 塔柱在橋緣外 14：foot 是半幅加 36，所以是 foot - 22
    steel, stone = 0xA49D90, 0x8A857A
    for s in (-1, 1):
        zc = s * reach
        # 石砌塔基：三層往上收，塊石外貼
        rnd = random.Random(100 + s)
        for lv, (w, d, h0, h1) in enumerate(((17, 21, -6, 5), (14.5, 18, 5, 12), (12, 15.5, 12, 17))):
            box("stone", 0x7E7A70, (w - 0.8, h1 - h0, d - 0.8), (0, h0, zc))
            y = h0
            while y < h1 - 0.5:
                hh = min(rnd.uniform(2.2, 3.2), h1 - y)
                for sx in (-1, 1):
                    x = -d / 2
                    cx = -d / 2
                    while cx < d / 2 - 0.5:
                        ww = min(rnd.uniform(3, 5.2), d / 2 - cx)
                        box("stone", rnd.choice(ROCK), (0.9 + rnd.random() * 0.8, hh * 0.92, ww * 0.94), (sx * (w / 2 - 0.2), y, zc + cx + ww / 2), None, 0.0 if sc.LITE else 0.14)
                        cx += ww
                for sz in (-1, 1):
                    cx = -w / 2
                    while cx < w / 2 - 0.5:
                        ww = min(rnd.uniform(3, 5.2), w / 2 - cx)
                        box("stone", rnd.choice(ROCK), (ww * 0.94, hh * 0.92, 0.9 + rnd.random() * 0.8), (cx + ww / 2, y, zc + sz * (d / 2 - 0.2)), None, 0.0 if sc.LITE else 0.14)
                        cx += ww
                y += hh
            box("stone", 0x6E6A62, (w + 1.6, 1.4, d + 1.6), (0, h1 - 0.2, zc), None, 0.2)
        # 鋼柱：四根，往上收；每個節間有交叉斜撐與橫撐
        y0, y1 = 17, high
        half = lambda y: 4.2 - 1.6 * (y - y0) / (y1 - y0)   # x 向半距
        halfz = lambda y: 5.0 - 1.9 * (y - y0) / (y1 - y0)  # z 向半距
        corner = lambda sx, sz, y: (sx * half(y), y, zc + sz * halfz(y))
        for sx in (-1, 1):
            for sz in (-1, 1):
                pts = [corner(sx, sz, y0 + (y1 - y0) * k / 4) for k in range(5)]
                tube("metal", steel, pts, 1.35, 4, 0.8)
        n = 7
        for k in range(n):
            ya, yb = y0 + (y1 - y0) * k / n, y0 + (y1 - y0) * (k + 1) / n
            for sz in (-1, 1):  # 面向橋的兩面（x-y 平面）
                a, b = corner(-1, sz, ya), corner(1, sz, yb)
                tube("metal", steel, [a, b], 0.5, 3)
                tube("metal", steel, [corner(1, sz, ya), corner(-1, sz, yb)], 0.5, 3)
                tube("metal", steel, [corner(-1, sz, yb), corner(1, sz, yb)], 0.6, 3)
            for sx in (-1, 1):  # 沿橫跨方向的兩面（z-y 平面）
                tube("metal", steel, [corner(sx, -1, ya), corner(sx, 1, yb)], 0.5, 3)
                tube("metal", steel, [corner(sx, 1, ya), corner(sx, -1, yb)], 0.5, 3)
                tube("metal", steel, [corner(sx, -1, yb), corner(sx, 1, yb)], 0.6, 3)
            # 接合鋼板與鉚釘
            if k % 2 == 0:
                for sx in (-1, 1):
                    for sz in (-1, 1):
                        p = corner(sx, sz, yb)
                        box("metal", shade(steel, 0.78), (3.2, 1.2, 3.2), (p[0], p[1] - 0.6, p[2]), None, 0.1)
        # 纜索鞍座：纜索在 y = 100 經過兩柱之間，鞍座托在下面，兩側有擋板
        sy = 96
        box("metal", shade(steel, 0.7), (6.6, 3.0, 8.6), (0, sy - 1.5, zc), None, 0.3)
        add("metal", shade(steel, 0.62), c.loft_rings("saddle", [[(-3.6, sy + 1.5, zc - 3.6), (3.6, sy + 1.5, zc - 3.6), (3.6, sy + 1.5, zc + 3.6), (-3.6, sy + 1.5, zc + 3.6)], [(-2.0, sy + 3.0, zc - 3.0), (2.0, sy + 3.0, zc - 3.0), (2.0, sy + 3.0, zc + 3.0), (-2.0, sy + 3.0, zc + 3.0)]], 0), 0.0)
        for sx in (-1, 1):
            box("metal", shade(steel, 0.7), (0.9, 5.6, 7.6), (sx * 3.5, sy - 0.6, zc), None, 0.15)
        # 頂帽：兩柱之間的小橫樑加避雷針
        box("metal", shade(steel, 0.85), (half(y1) * 2 + 3.4, 3.4, halfz(y1) * 2 + 2), (0, y1 - 0.4, zc), None, 0.4)
        tube("metal", 0x6A6E74, [(0, y1 + 3.0, zc), (0, y1 + 10, zc)], 0.45, 4, 0.5)
        add("smooth", 0xD6422E, c.capsule("bulb", (0, y1 + 10.2, zc), (0, y1 + 10.9, zc), 0.9, 0, 5))
    # 橫樑：下面一道（y 84～90）、頂上一道（y 103～109），中間有交叉桁架
    for (ya, yb) in ((84.2, 90.4), (102.6, 108.6)):
        for sx in (-1, 1):
            tube("metal", steel, [(sx * 2.4, ya + 0.8, -reach), (sx * 2.4, ya + 0.8, reach)], 1.1, 4)
            tube("metal", steel, [(sx * 2.4, yb - 0.8, -reach), (sx * 2.4, yb - 0.8, reach)], 1.1, 4)
        m = 10
        for k in range(m):
            za, zb = -reach + 2 * reach * k / m, -reach + 2 * reach * (k + 1) / m
            for sx in (-1, 1):
                tube("metal", steel, [(sx * 2.4, ya + 0.8, za), (sx * 2.4, yb - 0.8, zb)], 0.38, 3)
                tube("metal", steel, [(sx * 2.4, yb - 0.8, za), (sx * 2.4, ya + 0.8, zb)], 0.38, 3)
            box("metal", steel, (5.0, yb - ya - 1.4, 0.5), (0, ya + 0.7, za), None, 0.0)
        box("metal", steel, (5.4, 0.9, 2 * reach), (0, ya - 0.1, 0))
        box("metal", steel, (5.4, 0.9, 2 * reach), (0, yb - 0.8, 0))
    # 柱腳往橫樑的斜撐（門架的膝撐）
    for s in (-1, 1):
        tube("metal", steel, [(0, 74, s * (reach - 4.0)), (0, 86, s * (reach - 16))], 0.9, 4)


HOUSES = {"cabin0": cabin0, "cabin1": cabin1, "cabin2": cabin2, "lookout": lookout, "tent": tent, "mill": mill, "waterwheel": waterwheel}
OTHERS = {"boardwalk": boardwalk_module, "boardwalk-b": lambda: boardwalk_module(91), "bridgetower-trees": bridgetower}
# 會大量複製的（木棧道）用省面模式
if os.environ.get("TREES_LOWPROF") and hk.PROFILE is not None:   # 除錯用：印出 -low 版每個工具用了幾面
    for _name in [n for n in os.environ["TREES_LOWPROF"].split(",") if n]:
        hk.PROFILE.clear()
        print("低面數", _name, hk.build(_name, HOUSES[_name], True)[1])
        for (_k, _who), _t in sorted(hk.PROFILE.items(), key=lambda kv: -kv[1])[:12]:
            print("  ", _k, _who, _t)
hk.run(HOUSES, OTHERS, lambda name: name.startswith("boardwalk"))
