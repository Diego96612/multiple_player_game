"""森林S彎的建築：小木屋三款、瞭望樹屋、帳篷、水車磨坊與水車、木棧道模組、吊橋塔。

造型參考原木屋、板條牆林務站、樹屋、圓頂帳篷與吊橋鋼塔的實景照片（只看比例與做法，沒有放進專案）。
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
BARK, DARK_BARK, END_WOOD = 0x6A4A30, 0x4A3220, 0xD9B07A
PLANK, OLD_PLANK, MUD = 0x9A7A52, 0x7A5A3C, 0x6A5A46
try:  # forge 會把每條賽道的尺寸傳進來（foot 是橋塔外緣的半寬）；單獨試做時用森林的預設值
    import json
    with open(sys.argv[sys.argv.index("--") + 2], encoding="utf-8") as _f:
        SIZES = json.load(_f).get("trees", {})
except (ValueError, IndexError, OSError):
    SIZES = {}
ROCK = (0x9A958A, 0x8A857A, 0xA8A298, 0x7E7A70, 0xB0AA9C)


# ---------- 共用零件 ----------
def jit(rnd, k):
    return rnd.uniform(-k, k)


def log(a, b, r, color=BARK, rnd=None, seg=6, cap=END_WOOD, key="wood", taper=1.0):
    """一根圓木：粗細微微不均，兩端的切面是淺色的年輪色，往內縮一點。"""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    rnd = rnd or random.Random(1)
    seg = 5 if sc.LITE else seg
    mid = a.lerp(b, rnd.uniform(0.35, 0.65)) + Vector((jit(rnd, 0.1), jit(rnd, 0.1), jit(rnd, 0.1)))
    tube(key, color, [a + d * 0.5, mid, b - d * 0.5], r, seg, taper)
    if cap:
        tube(key, cap, [a - d * 0.05, a + d * 0.55], r * 0.97, seg)
        tube(key, cap, [b + d * 0.05, b - d * 0.55], r * 0.97 * taper, seg)


def stone_row(face, x0, x1, y, h, depth, rnd, thick=1.4, skip=(), step=(4.5, 8.5)):
    """牆面上一排大小不一的塊石，略微凸出；skip 是不要放的開口 (x0, x1, y0, y1)。"""
    x = x0
    while x < x1 - 1:
        w = min(rnd.uniform(*step), x1 - x)
        hh = h * rnd.uniform(0.82, 1.0)
        cx, cy = x + w / 2, y + hh / 2
        if not any(sx0 - 0.4 < cx + w / 2 and cx - w / 2 < sx1 + 0.4 and sy0 - 0.4 < cy + hh / 2 and cy - hh / 2 < sy1 + 0.4 for sx0, sx1, sy0, sy1 in skip):
            col = rnd.choice(ROCK)
            box("stone", col, (w * 0.94, hh * 0.94, thick * rnd.uniform(0.7, 1.3)), face.at(cx, y + (h - hh) / 2, depth), face.rot, 0.0 if sc.LITE else 0.18)
        x += w


def rubble_wall(w, d, y0, y1, seed, openings=None, depth_out=0.0):
    """四面石砌牆：核心方塊加一圈塊石，openings[side] 是開口。"""
    rnd = random.Random(seed)
    openings = openings or {}
    box("stone", 0x8A857A, (w - 1, y1 - y0, d - 1), (0, y0, 0))
    for side in range(4):
        face = Face(side, (w if side % 2 else d) / 2 - 0.3 + depth_out)
        span = (d if side % 2 else w) / 2
        y = y0
        while y < y1 - 1:
            h = min(rnd.uniform(3.4, 4.6), y1 - y)
            stone_row(face, -span, span, y, h, 0.0, rnd, 1.5, [(a, b, y_a, y_b) for a, b, y_a, y_b in openings.get(side, [])])
            y += h


def siding_wall(face, span, y0, y1, color, seed, bw=4.1, batten=True, key="wood", over=0.0):
    """直板加壓條的牆：板子寬窄不一，高低微差，板縫壓一條窄木條。"""
    rnd = random.Random(seed)
    x = -span
    while x < span - 0.5:
        w = min(bw * rnd.uniform(0.85, 1.15), span - x)
        sh = rnd.uniform(0.92, 1.05)
        box(key, shade(color, sh), (w - 0.25, y1 - y0 - rnd.uniform(0, 0.4), 0.6), face.at(x + w / 2, y0, 0.15 + over), face.rot)
        if batten:
            box(key, shade(color, 0.86 * sh), (0.9, y1 - y0 + 0.1, 0.5), face.at(x + w, y0, 0.55 + over), face.rot)
        x += w


def cabin_window(face, x, y, w, h, frame=0xF1EBDD, shutter=None, depth=0.0, lit=False):
    """木框窗：玻璃、十字窗格、外框、窗台，可加兩片板條百葉。depth 是牆面外緣。"""
    glow = "glow" if lit else "glass"
    box(glow, 0xFFC870 if lit else 0x4C6B82, (w, h, 0.3), face.at(x, y, depth - 0.8), face.rot)
    box("wood", frame, (0.7, h, 0.8), face.at(x, y, depth - 0.2), face.rot)
    box("wood", frame, (w, 0.7, 0.8), face.at(x, y + h / 2 - 0.35, depth - 0.2), face.rot)
    for k in (-1, 1):
        box("wood", frame, (1.2, h + 1.6, 1.3), face.at(x + k * (w / 2 + 0.6), y - 0.4, depth + 0.1), face.rot)
    box("wood", frame, (w + 2.8, 1.2, 1.4), face.at(x, y + h, depth + 0.1), face.rot)
    box("wood", frame, (w + 3.8, 1.1, 2.6), face.at(x, y - 1.4, depth + 0.7), face.rot, 0.15)
    if shutter is not None:
        for k in (-1, 1):
            sx = x + k * (w / 2 + w / 4 + 1.6)
            box("wood", shutter, (w / 2, h, 0.7), face.at(sx, y, depth + 0.3), face.rot)
            for j in range(0, max(1, int(h / 2.6))):
                box("wood", shade(shutter, 0.85), (w / 2 - 0.5, 0.5, 0.35), face.at(sx, y + 0.9 + j * 2.6, depth + 0.7), face.rot)


def plank_door(face, x, y, w, h, depth=0.0, color=0x5A3A24, frame=0xF1EBDD):
    """直板門：板條、Z 形橫撐、鐵把手與門框。"""
    rnd = random.Random(int(x * 7 + w))
    n = max(3, int(w / 2.2))
    for k in (-1, 1):
        box("wood", frame, (1.3, h + 1.6, 1.5), face.at(x + k * (w / 2 + 0.65), y, depth + 0.1), face.rot)
    box("wood", frame, (w + 3.2, 1.4, 1.6), face.at(x, y + h, depth + 0.1), face.rot)
    for i in range(n):
        box("wood", shade(color, rnd.uniform(0.85, 1.12)), (w / n - 0.15, h - rnd.uniform(0, 0.3), 0.9), face.at(x - w / 2 + (i + 0.5) * w / n, y, depth - 0.1), face.rot)
    for yy in (h * 0.18, h * 0.78):
        box("wood", shade(color, 0.8), (w - 0.8, 1.1, 0.5), face.at(x, y + yy, depth + 0.5), face.rot)
    box("metal", 0x2A2D31, (0.5, 2.6, 0.7), face.at(x + w * 0.34, y + h * 0.45, depth + 0.8), face.rot)


def porch_post(x, y, z, h, r=1.5, rnd=None):
    rnd = rnd or random.Random(3)
    tube("wood", 0x7A5230, [(x, y, z), (x + jit(rnd, 0.15), y + h * 0.5, z), (x, y + h, z)], r, 6, 0.9)
    box("stone", 0x8A857A, (r * 2.8, 1.2, r * 2.8), (x, y - 0.4, z))


def rail_run(x0, x1, y, z, h, color=0x7A5230, n=None, rustic=True, rnd=None, axis="x"):
    """欄杆：上下兩根橫木、一排粗細不一的直立小圓木。"""
    rnd = rnd or random.Random(5)
    n = n or max(3, int(abs(x1 - x0) / 3.2))
    p = (lambda t, yy: (t, yy, z)) if axis == "x" else (lambda t, yy: (z, yy, t))
    for yy, r in ((y + h, 0.7), (y + h * 0.42, 0.5)):
        tube("wood", color, [p(x0, yy), p(x1, yy)], r, 4)
    for i in range(n + 1):
        t = x0 + (x1 - x0) * i / n
        top = y + h - 0.3 + (jit(rnd, 0.25) if rustic else 0)
        tube("wood", shade(color, rnd.uniform(0.9, 1.1)), [p(t, y), p(t, top)], 0.42, 4)


def steps(x, z, w, y_top, n, face_dir=1, depth=2.4):
    """台階：每階一根半圓木（或木板），往外往下。"""
    for i in range(n):
        y = y_top - (i + 1) * (y_top / n)
        box("wood", PLANK if i % 2 else shade(PLANK, 0.92), (w, y_top / n * 0.95, depth), (x, y, z + face_dir * (i * depth * 0.9)), None, 0.12)
    for k in (-1, 1):
        beam("wood", OLD_PLANK, (x + k * (w / 2 - 0.5), 0, z + face_dir * n * depth * 0.9), (x + k * (w / 2 - 0.5), y_top - 0.5, z), 0.9, 0.9)


def gable_roof_w(W, D, y, rise, over, rake, th, color, kind="shingle", seed=1, trim=OLD_PLANK, tail=True):
    """人字屋頂，脊線沿 x：有厚度的屋面、一排排疊瓦（木瓦）或浪板的凸稜、封簷板、屋脊蓋、椽尾。"""
    rnd = random.Random(seed)
    s = D / 2 + over
    half = W / 2 + rake
    slope = rise / (D / 2)
    y0 = y - slope * over
    yr = y + rise
    key = "metal" if kind == "metal" else "tile"
    for k in (-1, 1):
        ring = lambda x, dy=0.0: [(x, y0 + dy, k * s), (x, yr + dy, 0.0), (x, yr + dy + th, 0.0), (x, y0 + dy + th, k * s)]
        # 屋面板（下層）
        add("wood", shade(trim, 0.8), c.loft_rings("deck", [ring(-half), ring(half)], 0))
        n = 8 if kind == "shingle" else 0
        if kind == "shingle":
            for j in range(n):
                t0, t1 = j / n, (j + 1) / n
                pa = lambda t, x, up: (x, y0 + (yr - y0) * t + up + th, k * s * (1 - t))
                segs = max(4, int(W / 6))
                for q in range(segs):
                    xa = -half + (2 * half) * q / segs + rnd.uniform(-0.3, 0.3)
                    xb = -half + (2 * half) * (q + 1) / segs - 0.15
                    col = shade(color, rnd.uniform(0.9, 1.08))
                    ringq = [pa(t0, xa, 0.0), pa(t1, xa, 0.0), pa(t1, xa, 0.5), pa(t0, xa, 0.9)]
                    ringr = [pa(t0, xb, 0.0), pa(t1, xb, 0.0), pa(t1, xb, 0.5), pa(t0, xb, 0.9)]
                    add("tile", col, c.loft_rings("sh", [ringq, ringr], 0))
        elif kind == "metal":
            add("metal", color, c.loft_rings("sheet", [[(-half, y0 + th, k * s), (-half, yr + th, 0), (-half, yr + th + 0.5, 0), (-half, y0 + th + 0.5, k * s)], [(half, y0 + th, k * s), (half, yr + th, 0), (half, yr + th + 0.5, 0), (half, y0 + th + 0.5, k * s)]], 0))
            rib = 2.6 if not sc.LITE else 3.6
            for i in range(int(2 * half / rib)):
                x = -half + 1.0 + i * rib
                add("metal", shade(color, 1.18 if i % 2 else 1.05), c.loft_rings("rib", [[(x, y0 + th + 0.45, k * s), (x, yr + th + 0.45, 0), (x, yr + th + 1.2, 0), (x, y0 + th + 1.2, k * s)], [(x + 0.7, y0 + th + 0.45, k * s), (x + 0.7, yr + th + 0.45, 0), (x + 0.7, yr + th + 1.2, 0), (x + 0.7, y0 + th + 1.2, k * s)]], 0))
        else:
            add("tile", color, c.loft_rings("slate", [ring(-half, 0.4), ring(half, 0.4)], 0))
        # 封簷板與椽尾
        box("wood", trim, (2 * half, 1.4, 0.9), (0, y0 - 0.8, k * (s + 0.2)))
        if tail:
            for i in range(int(2 * half / (4.0 if not sc.LITE else 7.0)) + 1):
                x = -half + 1.2 + i * (2 * half - 2.4) / max(1, int(2 * half / (4.0 if not sc.LITE else 7.0)))
                beam("wood", trim, (x, y - slope * (over - 0.3) - 0.8, k * (s - 0.2)), (x, y - slope * 2.0, k * (D / 2 - 2.0)), 0.9, 0.9)
        # 山牆封檐板（斜著壓在屋面邊緣）
        for ex in (-1, 1):
            x = ex * half
            tube("wood", trim, [(x, y0 + th + 0.9, k * s), (x, yr + th + 0.9, 0)], 0.85, 4)
    tube("wood", shade(trim, 0.75), [(-half - 0.6, yr + th + 1.0, 0), (half + 0.6, yr + th + 1.0, 0)], 1.5 if kind != "metal" else 1.3, 5)
    # 屋脊壓條與山牆頂端的小飾木
    for ex in (-1, 1):
        tube("wood", trim, [(ex * (half + 0.2), yr + th + 0.8, 0), (ex * (half + 0.2), yr + th + 4.2, 0)], 0.5, 4, 0.5)


def gable_fill(W, D, y, rise, color, seed, inset=1.2, boards=True):
    """山牆三角形：直板貼到屋面下，板子隨屋面高低變化；兩端各一片。"""
    rnd = random.Random(seed)
    for ex in (-1, 1):
        x = ex * (W / 2 - inset)
        n = max(5, int(D / 4.0))
        for i in range(n):
            u = -D / 2 + (i + 0.5) * D / n
            hh = rise * (1 - abs(u) / (D / 2)) - 0.3
            if hh <= 0.6:
                continue
            box("wood", shade(color, rnd.uniform(0.88, 1.1)), (0.9, hh, D / n - 0.2), (x + ex * 0.4, y, u))
    return


def stone_chimney(x, z, y0, top, w=11, d=14, seed=2, base=-6):
    """石砌煙囪：下寬上窄分三段，每段由大小不一的塊石疊成，頂端有石帽與煙囪口。"""
    rnd = random.Random(seed)
    tiers = [(w, d, base, top * 0.45), (w * 0.72, d * 0.64, base + top * 0.45, top * 0.62 + 2), (w * 0.55, w * 0.55, top * 0.45 + top * 0.17, top)]
    for tw, td, ya, yb in tiers:
        box("stone", 0x7E7A70, (tw - 0.8, yb - ya, td - 0.8), (x, ya, z))
        yy = ya
        while yy < yb - 0.5:
            h = min(rnd.uniform(2.6, 3.6), yb - yy)
            cx = -tw / 2
            while cx < tw / 2 - 0.5:
                ww = min(rnd.uniform(3, 5.4), tw / 2 - cx)
                for sgn in (-1, 1):
                    box("stone", rnd.choice(ROCK), (ww * 0.92, h * 0.9, 0.8 + rnd.random() * 1.0), (x + cx + ww / 2, yy, z + sgn * (td / 2 - 0.2)), None, 0 if sc.LITE else 0.15)
                cx += ww
            cz = -td / 2
            while cz < td / 2 - 0.5:
                ww = min(rnd.uniform(3, 5.4), td / 2 - cz)
                for sgn in (-1, 1):
                    box("stone", rnd.choice(ROCK), (0.8 + rnd.random() * 1.0, h * 0.9, ww * 0.92), (x + sgn * (tw / 2 - 0.2), yy, z + cz + ww / 2), None, 0 if sc.LITE else 0.15)
                cz += ww
            yy += h
    last_w = w * 0.55
    box("stone", 0x6E6A62, (last_w + 2.6, 1.8, last_w + 2.6), (x, top, z), None, 0.2)
    box("stone", 0x2A2926, (last_w - 1.6, 1.0, last_w - 1.6), (x, top + 1.7, z))
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("stone", 0x7E7A70, (1.4, 2.4, 1.4), (x + sx * (last_w / 2 + 0.4), top + 1.7, z + sz * (last_w / 2 + 0.4)))


def woodpile(x, z, rows, length, seed, along="z"):
    """柴堆：一層層疊起來的劈柴，斷面是淺色的，兩側有木樁擋著。"""
    rnd = random.Random(seed)
    r = 1.45
    for i in range(rows):
        for j in range(rows - i):
            p = (x + j * r * 2.05 + i * r, r * 0.95 + i * r * 1.75, z)
            a, b = (p[0], p[1] + jit(rnd, 0.1), p[2] - length / 2), (p[0], p[1], p[2] + length / 2)
            log(a, b, r * rnd.uniform(0.85, 1.05), shade(0xA07A4A, rnd.uniform(0.8, 1.1)), rnd, 5, shade(END_WOOD, rnd.uniform(0.9, 1.05)))
    for sx in (0, 1):  # 兩側各一根木樁擋住柴堆
        px = x - r * 1.2 + sx * (rows * r * 2.05 + r * 0.4)
        tube("wood", DARK_BARK, [(px, 0, z - length * 0.4), (px, rows * r * 1.9, z - length * 0.4)], 0.5, 4)
        tube("wood", DARK_BARK, [(px, 0, z + length * 0.4), (px, rows * r * 1.9, z + length * 0.4)], 0.5, 4)


def corner_log_walls(W, D, rows, r, color, seed, openings, top_y=None):
    """鞍形咬口的圓木牆：前後兩面的圓木與左右兩面的交疊，端頭突出；開口處圓木截短。
    openings: {side: [(x0, x1, y0, y1)]}，座標是該面的局部 x（朝外看，右為正）。"""
    rnd = random.Random(seed)
    pitch = r * 1.96
    ext = 3.6
    # 內部的泥縫核心（黑褐色），圓木間隙看到的就是它
    box("plaster", MUD, (W - 2.6, rows * pitch + 1.5, D - 2.6), (0, 0, 0))
    for i in range(rows):
        y = r + i * pitch
        lean = i % 2
        shadec = shade(color, 0.9 + 0.2 * rnd.random())
        # 前後面：沿 x
        for sgn in (-1, 1):
            z = sgn * (D / 2 - r * 0.25)
            side = 0 if sgn > 0 else 2
            ops = openings.get(side, [])
            xs = [-W / 2 - ext + lean * 1.6, W / 2 + ext - lean * 1.6]
            cuts = []
            for (a, b, y0, y1) in ops:
                if y1 + r > y - r and y0 < y + r:
                    cuts.append((a, b) if sgn > 0 else (-b, -a))
            cuts.sort()
            cur = xs[0]
            segs = []
            for a, b in cuts:
                segs.append((cur, a))
                cur = b
            segs.append((cur, xs[1]))
            for a, b in segs:
                if b - a < 1.0:
                    continue
                cap = shade(END_WOOD, rnd.uniform(0.9, 1.05))
                log((a, y + jit(rnd, 0.08), z + jit(rnd, 0.12)), (b, y + jit(rnd, 0.08), z + jit(rnd, 0.12)), r * rnd.uniform(0.93, 1.05), shadec, rnd, 6, cap)
        # 左右面：沿 z，與前後面錯開半層
        for sgn in (-1, 1):
            x = sgn * (W / 2 - r * 0.25)
            side = 1 if sgn > 0 else 3
            ops = openings.get(side, [])
            ys = y + pitch / 2
            zs = [-D / 2 - ext + (1 - lean) * 1.6, D / 2 + ext - (1 - lean) * 1.6]
            cuts = []
            for (a, b, y0, y1) in ops:
                if y1 + r > ys - r and y0 < ys + r:
                    cuts.append((-b, -a) if sgn > 0 else (a, b))
            cuts.sort()
            cur = zs[0]
            segs = []
            for a, b in cuts:
                segs.append((cur, a))
                cur = b
            segs.append((cur, zs[1]))
            for a, b in segs:
                if b - a < 1.0:
                    continue
                cap = shade(END_WOOD, rnd.uniform(0.9, 1.05))
                log((x + jit(rnd, 0.12), ys + jit(rnd, 0.08), a), (x + jit(rnd, 0.12), ys + jit(rnd, 0.08), b), r * rnd.uniform(0.93, 1.05), shadec, rnd, 6, cap)


# ---------- 小木屋 ----------
def cabin0():
    """圓木疊砌屋：鞍形咬口、端頭突出、泥縫、門廊、石砌煙囪、柴堆。"""
    rnd = random.Random(10)
    W, D, rows, r = 54, 40, 14, 1.72
    pitch = r * 1.96
    top = r + rows * pitch
    # 石基座：塊石砌，略比牆寬
    box("stone", 0x7E7A70, (W + 2, 5, D + 2), (0, -4, 0))
    openings = {0: [(-4.5, 4.5, 0, 21), (-22.5, -13.5, 7, 21), (13.5, 22.5, 7, 21)], 1: [(-12, -4, 7, 19), (4, 12, 7, 19)], 3: [(-12, -4, 7, 19), (4, 12, 7, 19)]}
    corner_log_walls(W, D, rows, r, 0xA8764A, 11, openings, top)
    for i in range(10 if not sc.LITE else 6):
        x0, z0 = rnd.uniform(-W / 2 - 2, W / 2 + 2), D / 2 + 2.6
        box("stone", rnd.choice(ROCK), (rnd.uniform(4, 8), 2.6, rnd.uniform(3, 5)), (-W / 2 - 1 + i * (W + 2) / 9, -4.4, D / 2 + 1.2), None, 0.2)
    front = Face(0, D / 2 - r * 0.25 + r)
    # 門和窗：門在前面中央，窗在兩側
    plank_door(front, 0, 1.6, 9, 20, 0.2)
    for x in (-18, 18):
        cabin_window(front, x, 11, 9, 11, 0xF1EBDD, 0x3F6F58, 0.0, lit=(x > 0))
    for side in (1, 3):
        f = Face(side, W / 2 - r * 0.25 + r)
        for x in (-8, 8):
            cabin_window(f, x, 9, 8, 10, 0xF1EBDD, 0x3F6F58 if x < 0 else None, 0.0)
    # 山牆（填板）、屋頂與屋脊
    gable_fill(W, D, top - 1.2, 20.6, 0xA8764A, 12)
    gable_roof_w(W, D, top, 21, 9, 5, 2.4, 0x6E4A32, "shingle", 13)
    # 屋脊外露的圓木檁條端頭，山牆頂的頂桁
    for ex in (-1, 1):
        for k in (-1, 1):
            log((ex * (W / 2 + 3.0), top + 7.5, k * 7.5), (ex * (W / 2 + 6.4), top + 7.5, k * 7.5), 1.1, BARK, rnd, 5)
    log((-W / 2 - 4, top + 11.5, 0), (W / 2 + 4, top + 11.5, 0), 1.2, DARK_BARK, rnd, 5)
    # 門廊：木地板、粗木柱、單坡雨庇、欄杆、台階
    pz = D / 2 + 6
    for i in range(7):
        box("wood", shade(PLANK, rnd.uniform(0.88, 1.08)), (W - 6, 1.6, 12 / 7 - 0.2), (0, 0, D / 2 + 0.9 + (i + 0.5) * 12 / 7))
    for x in (-W / 2 + 6, -8, 8, W / 2 - 6):
        porch_post(x, 1.6, D / 2 + 10.4, 30, 1.5, rnd)
    # 簷梁與斜撐
    log((-W / 2 + 3, 32.2, D / 2 + 10.4), (W / 2 - 3, 32.2, D / 2 + 10.4), 1.5, BARK, rnd, 6)
    for x in (-W / 2 + 6, -8, 8, W / 2 - 6):
        for k in (-1, 1):
            beam("wood", OLD_PLANK, (x + k * 6, 27, D / 2 + 10.4), (x, 32, D / 2 + 10.4), 0.9, 0.9) if abs(x) < 20 else None
    # 雨庇（單坡）：斜板 + 木瓦
    roof_y0 = 36.0
    for t in range(6):
        y0 = roof_y0 - t * 1.0
        zz = D / 2 + 13.2 - t * 2.35
        box("tile", shade(0x6E4A32, 0.88 + 0.08 * (t % 3)), (W - 1.0, 1.4, 4.3), (0, y0 - 0.2, zz), None, 0.1)
    # 欄杆和台階
    rail_run(-W / 2 + 6, -12, 1.6, D / 2 + 10.4, 7, 0x7A5230, 5, True, rnd)
    rail_run(12, W / 2 - 6, 1.6, D / 2 + 10.4, 7, 0x7A5230, 5, True, rnd)
    steps(0, D / 2 + 12.6, 12, 2.4 + 1.6, 3, 1, 2.4)
    # 石砌煙囪貼在 +x 山牆
    stone_chimney(W / 2 + 5, 0, 0, top + 12, 11, 14, 20)
    woodpile(-W / 2 - 9, -D / 2 + 6, 4, 12, 21)


def cabin1():
    """林務站：綠色直板加壓條、深綠鋼板屋頂、前廊、旗桿、無線電桁架桅桿。"""
    rnd = random.Random(30)
    W, D, fh = 50, 30, 28
    box("stone", 0x8A857A, (W + 2, 6, D + 2), (0, -6, 0))
    box("wood*", 0xFFFFFF, (W - 1, fh, D - 1), (0, 0, 0))
    faces = [Face(s, (W if s % 2 else D) / 2 - 0.3) for s in range(4)]
    for s in range(4):
        siding_wall(faces[s], (D if s % 2 else W) / 2 - 0.5, 0, fh, 0xFFFFFF, 31 + s, 4.2, True, "wood*")
    # 木角柱和腰帶
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("wood", 0xF1EBDD, (1.8, fh + 0.4, 1.8), (sx * (W / 2 - 0.4), 0, sz * (D / 2 - 0.4)), None, 0.12)
    for s in range(4):
        box("wood", 0xF1EBDD, ((D if s % 2 else W) - 0.4, 1.2, 1.5), faces[s].at(0, fh - 1.4, 0.9), faces[s].rot)
        box("wood", shade(0xF1EBDD, 0.9), ((D if s % 2 else W) - 0.4, 2.0, 1.2), faces[s].at(0, 0, 0.6), faces[s].rot)
    gable_fill(W, D, fh, 14, 0xFFFFFF, 32, 0.3)
    # 山牆也是直板綠色（用主色）
    for ex in (-1, 1):
        n = 8
        for i in range(n):
            u = -D / 2 + (i + 0.5) * D / n
            hh = 14 * (1 - abs(u) / (D / 2)) - 0.4
            if hh > 0.6:
                box("wood*", shade(0xFFFFFF, rnd.uniform(0.88, 1.05)), (0.7, hh, D / n - 0.25), (ex * (W / 2 - 0.4), fh, u))
    gable_roof_w(W, D, fh, 14, 6, 3, 1.6, 0x3F6B4C, "metal", 33, 0xD8D0C0)
    front = faces[0]
    plank_door(front, -10, 0, 8, 19, 0.4, 0x4A3220, 0xF1EBDD)
    for x in (4, 16):
        cabin_window(front, x, 10, 8, 11, 0xF1EBDD, 0xF1EBDD if x > 10 else None, 0.3, lit=(x == 16))
    for s in (1, 3):
        for x in (-7, 7):
            cabin_window(faces[s], x, 10, 7, 10, 0xF1EBDD, None, 0.3)
    # 前廊：地板、三根木柱、單坡鋼板雨庇、橫樑、斜撐
    for i in range(6):
        box("wood", shade(PLANK, rnd.uniform(0.9, 1.08)), (W, 1.6, 12 / 6 - 0.2), (0, 0, D / 2 + 0.5 + (i + 0.5) * 12 / 6))
    for x in (-22, 0, 22):
        porch_post(x, 1.6, D / 2 + 11, 26, 1.3, rnd)
    log((-W / 2 + 1, 27.4, D / 2 + 11), (W / 2 - 1, 27.4, D / 2 + 11), 1.3, BARK, rnd, 6)
    for x in (-22, 0, 22):
        for k in (-1, 1):
            beam("wood", OLD_PLANK, (x + k * 5.5, 22.5, D / 2 + 11), (x, 27, D / 2 + 11), 0.8, 0.9)
    for i in range(int(W / 2.7) + 1):
        x = -W / 2 + 0.4 + i * 2.7
        box("metal", shade(0x3F6B4C, 1.08 if i % 2 else 0.96), (1.4, 0.7, 15.4), (x, 28.0 + 0.0, D / 2 + 7.2), (0.14, 0, 0))
    box("metal", 0x3F6B4C, (W + 1.5, 0.8, 14.8), (0, 28.0, D / 2 + 7.2), (0.14, 0, 0))
    box("wood", OLD_PLANK, (W + 1.0, 1.2, 0.9), (0, 27.0, D / 2 + 14.9))
    steps(-10, D / 2 + 12, 11, 2.4, 2, 1, 2.2)
    # 煙囪（石砌）貼在 +x
    stone_chimney(W / 2 + 4.5, -4, 0, fh + 14 + 8, 9, 12, 34)
    # 旗桿與綠黃相間的三角旗
    tube("painted", 0xE2E4E6, [(-32, 0, 22), (-32, 64, 22)], 0.7, 6, 0.7)
    sphere = c.capsule("finial", (-32, 64, 22), (-32, 65, 22), 1.0, 0, 5)
    add("metal", 0xD8B040, sphere)
    for k, col in enumerate((0x2F7A4A, 0xE8C23A)):
        slab("painted", col, [(0, 0), (16, -2.0), (0, -2.4)] if k == 0 else [(0, -2.4), (16, -2.0), (0, -4.8)], 0.35, (-31.6, 62.4, 22.2))
    # 無線電桅桿：三角桁架
    base = Vector((30, 0, -6))
    h = 66
    legs = [Vector((math.cos(i * 2.094) * 4.6, 0, math.sin(i * 2.094) * 4.6)) for i in range(3)]
    for lg in legs:
        tube("metal", 0x9A9EA4, [base + lg, base + lg * 0.25 + Vector((0, h, 0))], 0.75, 4)
    n = 8
    for k in range(n):
        for i in range(3):
            def at(t, j):
                return base + legs[j] * (1 - t * 0.75) + Vector((0, h * t, 0))
            tube("metal", 0x9A9EA4, [at(k / n, i), at((k + 1) / n, (i + 1) % 3)], 0.35, 3)
            tube("metal", 0x9A9EA4, [at(k / n, i), at(k / n, (i + 1) % 3)], 0.3, 3)
    add("smooth", 0xD6422E, c.capsule("bulb", base + Vector((0, h + 1, 0)), base + Vector((0, h + 2, 0)), 1.5, 0, 5))
    # 站名木牌：淺色板上刻「森林小屋」，兩條鐵鍊吊在門廊前緣的屋簷下
    box("wood", 0x5A3A24, (23, 6.6, 1.2), (-6, 19.0, 29.0), None, 0.15)
    box("wood", 0xD9C9A0, (21.2, 5.0, 0.5), (-6, 19.8, 29.7))
    text("森林小屋", "song", 19.0, 4.2, (-6, 22.0, 30.0), 0, 0x3A2418, depth=0.5)
    for dx in (-9, 9):
        tube("metal", 0x2A2D31, [(-6 + dx, 25.6, 29.0), (-6 + dx, 26.9, 29.0)], 0.2, 3)
    # 窗下花槽與門邊的水桶
    cyl("wood", 0x7A5230, 3, 3.3, 5, (14, 1.6, D / 2 + 4), 7)
    cyl("metal", 0x6A6E74, 2.6, 2.6, 0.5, (14, 6.6, D / 2 + 4), 7)


def cabin2():
    """兩層林務站：粗石基座、二樓木板牆、陽台、披簷屋頂、石砌大煙囪。"""
    rnd = random.Random(40)
    W, D, fh = 58, 40, 26
    wood = 0xB48A5C
    # 一樓：塊石砌牆（門和窗留洞）
    front_ops = {0: [(-5.5, 5.5, 0, 22), (-22.5, -13.5, 7, 21), (13.5, 22.5, 7, 21)], 1: [(-9, -1, 7, 19), (3, 11, 7, 19)], 3: [(-9, -1, 7, 19), (3, 11, 7, 19)], 2: [(-9, -1, 7, 19), (3, 11, 7, 19)]}
    box("stone", 0x8A857A, (W + 2.4, 3, D + 2.4), (0, -3, 0))
    rubble_wall(W, D, 0, fh, 41, front_ops)
    # 二樓：板牆（橫向壓邊板，一片壓一片）
    box("wood", shade(wood, 0.8), (W - 1, fh, D - 1), (0, fh, 0))
    for s in range(4):
        f = Face(s, (W if s % 2 else D) / 2 - 0.3, (0, fh, 0))
        span = (D if s % 2 else W) / 2
        n = int(fh / 2.6)
        for i in range(n):
            box("wood", shade(wood, rnd.uniform(0.9, 1.1)), (span * 2 - 0.4, 2.6 * 0.98, 0.7), f.at(0, i * 2.6, 0.1 + (i % 2) * 0.12), f.rot)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("stone", 0x8F8A80, (3.2, 2 * fh + 0.6, 3.2), (sx * (W / 2 - 0.2), 0, sz * (D / 2 - 0.2)), None, 0.2)
    box("wood", 0xF1EBDD, (W + 1.6, 1.6, D + 1.6), (0, fh - 0.8, 0), None, 0.15)
    # 門窗
    ff = Face(0, D / 2 - 0.3)
    bf = Face(0, D / 2 - 0.3, (0, fh, 0))
    plank_door(ff, 0, 0, 10.5, 21, 0.6, 0x5A3A24, 0xD8D0C0)
    for x in (-18, 18):
        cabin_window(ff, x, 9, 9, 12, 0xD8D0C0, 0x7A3A2C, 0.9, lit=(x > 0))
    for x in (-18, 18):
        cabin_window(bf, x, 7, 9, 12, 0xD8D0C0, 0x7A3A2C, 0.6)
    for s in (1, 3, 2):
        f = Face(s, (W if s % 2 else D) / 2 - 0.3)
        up = Face(s, (W if s % 2 else D) / 2 - 0.3, (0, fh, 0))
        for x in (-5, 7):
            cabin_window(f, x, 9, 8, 10, 0xD8D0C0, 0x7A3A2C if s != 2 else None, 0.9)
        for x in (-5, 7):
            cabin_window(up, x, 7, 8, 10, 0xD8D0C0, None, 0.6)
    # 二樓陽台門
    plank_door(bf, 0, 0, 9, 19, 0.5, 0x5A3A24, 0xD8D0C0)
    # 陽台：出挑的樑、地板、欄杆、兩根立柱、小屋頂
    bw, bd = 34, 9
    for i in range(7):
        x = -bw / 2 + 1.5 + i * (bw - 3) / 6
        box("wood", OLD_PLANK, (1.6, 1.8, bd), (x, fh - 2.2, D / 2 + bd / 2 - 0.5))
        if i % 2 == 0:
            beam("wood", OLD_PLANK, (x, fh - 7.5, D / 2 + 0.2), (x, fh - 2.0, D / 2 + bd - 1.0), 0.9, 1.2)
    for i in range(9):
        box("wood", shade(PLANK, rnd.uniform(0.9, 1.08)), (bw, 0.6, bd / 9 + 0.1), (0, fh - 0.4, D / 2 + 0.6 + i * bd / 9))
    rail_run(-bw / 2 + 0.5, bw / 2 - 0.5, fh, D / 2 + bd - 0.5, 6.4, 0x6A4A2C, 9, True, rnd)
    for k in (-1, 1):
        tube("wood", 0x6A4A2C, [(k * (bw / 2 - 0.5), fh, D / 2 + 0.5), (k * (bw / 2 - 0.5), fh + 6.4, D / 2 + 0.5), (k * (bw / 2 - 0.5), fh + 6.4, D / 2 + bd - 0.5)], 0.7, 4)
        tube("wood", 0x6A4A2C, [(k * (bw / 2 - 0.5), fh + 2.7, D / 2 + 0.5), (k * (bw / 2 - 0.5), fh + 2.7, D / 2 + bd - 0.5)], 0.5, 4)
        for z in (D / 2 + 3, D / 2 + 6):
            tube("wood", 0x6A4A2C, [(k * (bw / 2 - 0.5), fh, z), (k * (bw / 2 - 0.5), fh + 6.2, z)], 0.4, 4)
        porch = (k * (bw / 2 - 0.6), fh, D / 2 + bd - 0.6)
        tube("wood", 0x6A4A2C, [porch, (porch[0], porch[1] + 22, porch[2])], 1.1, 5, 0.95)
    # 披簷：一樓上方的單坡雨檐
    for i in range(8):
        zz = D / 2 + 9.5 - i * 1.55
        box("tile", shade(0x5A3A2A, 0.9 + 0.08 * (i % 3)), (W + 2, 1.0, 2.0), (0, fh - 4.0 + 0.0 + i * 0.5 - 0.7, zz))
    box("tile", 0x5A3A2A, (W + 2, 0.8, 0.8), (0, fh - 3.9, D / 2 + 10.4))
    # 主屋頂：木瓦屋面、山牆填板
    top = 2 * fh
    gable_fill(W, D, top, 20, shade(wood, 0.9), 42, 0.6)
    gable_roof_w(W, D, top, 20, 8, 5, 2.4, 0x5A3A2A, "shingle", 43)
    # 陽台上方的突出小屋頂（擋雨）
    for t in range(5):
        box("tile", shade(0x5A3A2A, 0.9 + 0.08 * (t % 3)), (bw + 3, 0.9, 2.0), (0, top - 5.6 - t * 0.55, D / 2 + 1.0 + t * 2.3))
    # 門前台階（石）
    for i in range(3):
        box("stone", rnd.choice(ROCK), (14 - i * 1.6, 1.6, 4.2), (0, -0.4, D / 2 - 0.5 + (2 - i) * 3.4), None, 0.2)
    # 煙囪：石砌，爬過屋簷
    stone_chimney(W / 2 + 6, 0, 0, 66, 11, 14, 44)
    for i in range(3):
        for j in range(3 - i):
            log((-W / 2 - 8 + j * 3.1 + i * 1.5, 1.5 + i * 2.7, -D / 2 + 6), (-W / 2 - 8 + j * 3.1 + i * 1.5, 1.5 + i * 2.7, -D / 2 + 17), 1.45, 0xA07A4A, rnd, 5)




# ---------- 瞭望樹屋 ----------
def hip_roof_w(w, d, y, rise, over, color, key="metal", th=1.2, seed=1):
    """四坡小屋頂：有厚度的屋面、凸起的接縫條、封簷板與屋頂尖飾。"""
    hw, hd = w / 2 + over, d / 2 + over
    y0 = y - rise / (d / 2) * over
    lo = [(-hw, y0, hd), (hw, y0, hd), (hw, y0, -hd), (-hw, y0, -hd)]
    tp = [(-1.5, y + rise, 1.2), (1.5, y + rise, 1.2), (1.5, y + rise, -1.2), (-1.5, y + rise, -1.2)]
    add(key, color, c.loft_rings("hip", [[(x, yy - th, z) for x, yy, z in lo], lo, tp], 0))
    add("wood", OLD_PLANK, c.loft_rings("hipu", [[(x, yy - th * 1.6, z) for x, yy, z in lo], [(x, yy - th * 0.2, z) for x, yy, z in lo]], 0, False))
    for i in range(4):
        a, b, ta, tb = Vector(lo[i]), Vector(lo[(i + 1) % 4]), Vector(tp[i]), Vector(tp[(i + 1) % 4])
        n = max(3, int((b - a).length / (3.6 if not sc.LITE else 6)))
        for j in range(1, n):
            f = j / n
            tube(key, shade(color, 1.12), [a.lerp(b, f) + Vector((0, 0.5, 0)), ta.lerp(tb, f) + Vector((0, 0.5, 0))], 0.35, 3)
        tube("wood", OLD_PLANK, [a + Vector((0, -0.4, 0)), b + Vector((0, -0.4, 0))], 0.8, 4)
        tube("wood", shade(OLD_PLANK, 0.8), [a + Vector((0, 0.6, 0)), ta + Vector((0, 0.7, 0))], 0.7, 4)
    cyl("metal", 0x2A2D31, 0.3, 1.1, 2.4, (0, y + rise, 0), 5)


def lookout():
    """瞭望樹屋：大樹幹居中，四根斜腿與交叉斜撐把平台托住，之字樓梯、繩梯、欄杆與頂上的小木屋。"""
    rnd = random.Random(50)
    H, base, top = 96, 27, 12
    lerp = lambda a, b, t: a + (b - a) * t
    at = lambda k, sx, sz: (sx * lerp(base, top, k), k * H + 4, sz * lerp(base, top, k))
    # 大樹幹：粗而不整齊，底部有板根，表面有縱向的樹皮稜
    trunk = []
    n = 12 if not sc.LITE else 8
    for lv in range(14):
        t = lv / 13
        y = -4 + t * (H + 30)
        r = lerp(9.5, 5.2, t ** 0.8) * (1 + 0.25 * max(0, 1 - t * 9) ** 2) + math.sin(lv * 1.7) * 0.35
        cx, cz = math.sin(lv * 0.8) * 0.9, math.cos(lv * 0.6) * 0.8
        trunk.append([(cx + math.cos(j / n * TAU) * r * (1 + 0.07 * math.sin(j * 3 + lv)), y, cz + math.sin(j / n * TAU) * r * (1 + 0.07 * math.sin(j * 3 + lv))) for j in range(n)])
    add("wood", 0x5E4630, c.loft_rings("trunk", trunk, 0), 0.0)
    for j in range(5):
        a = j / 5 * TAU + 0.3
        rr = 9.5
        tube("wood", 0x4A3626, [(math.cos(a) * rr, -2, math.sin(a) * rr), (math.cos(a) * 17, 0.5, math.sin(a) * 17), (math.cos(a) * 26, -3, math.sin(a) * 26)], 2.6, 5, 0.3)  # 板根
    for j in range(7):
        a = j / 7 * TAU + 0.6
        pts = []
        for k in range(8):
            t = k / 7
            yy = 4 + t * (H + 16)
            r = lerp(9.6, 5.3, t ** 0.8) + 0.5
            pts.append((math.cos(a + math.sin(t * 5 + j) * 0.12) * r, yy, math.sin(a + math.sin(t * 5 + j) * 0.12) * r))
        tube("wood", 0x4F3A28, pts, 0.8, 4)
    # 石基與四根斜腿
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        box("stone", 0x8A857A, (11, 6, 11), (sx * base, 0, sz * base), None, 0.2)
        a, b = at(0, sx, sz), at(1, sx, sz)
        tube("wood", 0x7A5436, [a, ((a[0] + b[0]) / 2 + jit(rnd, 0.25), (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), b], 1.9, 6, 0.85)
    levels = 4
    for i in range(levels):
        ka, kb = i / levels, (i + 1) / levels
        for sx, sz, tx, tz in ((-1, -1, 1, -1), (1, -1, 1, 1), (1, 1, -1, 1), (-1, 1, -1, -1)):
            tube("wood", 0x6A4A2C, [at(ka, sx, sz), at(kb, tx, tz)], 0.8, 4)
            tube("wood", 0x6A4A2C, [at(ka, tx, tz), at(kb, sx, sz)], 0.8, 4)
            beam("wood", 0x6A4A2C, at(kb, sx, sz), at(kb, tx, tz), 1.8, 1.8)
            # 螺栓與榫接的鐵件
            p = Vector(at(kb, sx, sz))
            box("metal", 0x2A2D31, (2.8, 2.2, 2.8), (p.x - 1.4 * sx * 0, p.y - 0.5, p.z), None, 0.1)
    # 往樹幹頂撐起平台的斜撐（從腿斜向樹幹）
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        a = at(0.78, sx, sz)
        tube("wood", 0x6A4A2C, [(a[0], a[1], a[2]), (sx * 6, H + 0.5, sz * 6)], 1.0, 4)
    # 之字形樓梯
    for i in range(levels):
        a, b = at(i / levels, 1, 1), at((i + 1) / levels, 1, 1)
        d = 1 if i % 2 == 0 else -1
        frm = -d * lerp(base, top, i / levels) * 0.7
        to = d * lerp(base, top, (i + 1) / levels) * 0.7
        z = lerp(base, top, (i + 0.5) / levels) + 2.4
        st = 12 if not sc.LITE else 8
        for s_ in range(st):
            t = s_ / st
            box("wood", shade(0xA8845A, rnd.uniform(0.9, 1.1)), (abs(to - frm) / st + 0.3, 1.0, 6), (lerp(frm, to, t + 0.5 / st), lerp(a[1], b[1], t) + 0.1, z), None, 0.1)
        for dz in (-3, 3):
            tube("wood", 0x6A4A2C, [(frm, a[1] - 0.3, z + dz), (to, b[1] - 0.3, z + dz)], 0.7, 4)
            tube("wood", 0x6A4A2C, [(frm, a[1] + 6.4, z + dz), (to, b[1] + 6.4, z + dz)], 0.6, 4)
        box("wood", 0x9A7A52, (18, 1.4, 12), (to, b[1] - 0.7, z), None, 0.15)
        for dz in (-5.5, 5.5):
            for xx in (to - 8, to + 8):
                tube("wood", 0x6A4A2C, [(xx, b[1], z + dz), (xx, b[1] + 6, z + dz)], 0.55, 4)
    # 繩梯：兩條粗繩加橫木，掛在平台南邊垂到地面附近
    for dx in (-2.8, 2.8):
        tube("painted", 0xC8B48A, [(dx - 14, H + 4, 31), (dx - 14 + jit(rnd, 0.2), H * 0.5, 36), (dx - 14, 8, 38)], 0.45, 4)
    for k in range(18):
        yy = 10 + k * (H - 6) / 18
        sway = 36 + (1 - yy / H) * 2
        box("wood", 0x8A6A44, (5.6, 0.7, 0.9), (-14, yy, sway - (0.0)), (0, 0, jit(rnd, 0.04)))
    # 平台：粗樑、地板、環形欄杆
    deck = 40
    for i in range(10):
        box("wood", shade(PLANK, rnd.uniform(0.88, 1.08)), (deck, 1.0, deck / 10 - 0.15), (0, H + 2.2, -deck / 2 + (i + 0.5) * deck / 10))
    for k in (-1, 1):
        beam("wood", 0x5A3A24, (k * 17, H + 0.6, -deck / 2 - 2), (k * 17, H + 0.6, deck / 2 + 2), 2.2, 2.6)
        beam("wood", 0x5A3A24, (-deck / 2 - 2, H + 0.4, k * 17), (deck / 2 + 2, H + 0.4, k * 17), 2.0, 2.4)
    for sd in range(4):
        a = sd * math.pi / 2
        f = Face(sd, deck / 2 - 0.6, (0, H + 2.8, 0))
        for yy, r in ((7.4, 0.6), (3.2, 0.45)):
            tube("wood", 0x6A4A2C, [f.at(-deck / 2, yy), f.at(deck / 2, yy)], r, 4)
        for i in range(0, 13):
            xx = -deck / 2 + i * deck / 12
            top_ = 7.2 + jit(rnd, 0.2)
            tube("wood", 0x6A4A2C if i % 3 else 0x5A3A24, [f.at(xx, 0), f.at(xx, top_)], 0.5 if i % 3 else 0.75, 4)
    # 頂上小木屋與屋頂
    cw, cy = 28, H + 3.0
    cabin = box("wood", 0xC89A66, (cw - 1, 24, cw - 1), (0, cy, 0))
    for sd in range(4):
        f = Face(sd, cw / 2 - 0.3, (0, cy, 0))
        for i in range(int(24 / 2.4)):
            box("wood", shade(0xC89A66, rnd.uniform(0.9, 1.1)), (cw - 0.6, 2.3, 0.6), f.at(0, i * 2.4, 0.1 + (i % 2) * 0.15), f.rot)
        for xx in (-12.6, 12.6):
            box("wood", 0x6A4A2C, (1.6, 24, 1.6), f.at(xx, 0, 0.6), f.rot, 0.1)
        box("wood", 0xF1EBDD, (cw + 0.6, 1.3, 1.6), f.at(0, 22.6, 0.9), f.rot)
        for x in ((-6, 6) if sd != 2 else (0,)):
            cabin_window(f, x, 9, 7 if sd != 2 else 9, 9, 0xF1EBDD, 0x3F6B4C if sd == 0 else None, 0.4, lit=(sd == 1))
    hip_roof_w(cw, cw, cy + 24, 12, 5, 0x3F6B4C, "metal", 1.2)
    tube("metal", 0xB8BCC2, [(0, H + 38, 0), (0, H + 70, 0)], 0.45, 5, 0.6)
    box("painted", 0xD6422E, (8, 5, 0.4), (4.2, H + 62, 0))
    # 掛在樓梯平台下的吊燈與繩索包
    for sx in (-1, 1):
        box("glow", 0xFFC56A, (1.8, 2.4, 1.8), (sx * 20.2, H + 9.2, 20.2))


# ---------- 帳篷 ----------
def sphere_grid(key, color, A, B, C, cz, n_phi, n_th, phi0, phi1, th0=0.0, th1=math.pi / 2, gores=12, bulge=0.045, skip=None, name="fly"):
    """半橢圓球面的布料，被縫線分成 gores 片，每一片中間鼓起、縫線處繃緊。"""
    verts, faces = [], []
    cols = n_phi + 1
    for j in range(n_th + 1):
        th = th0 + (th1 - th0) * j / n_th
        for i in range(n_phi + 1):
            ph = phi0 + (phi1 - phi0) * i / n_phi
            f = (ph % (TAU / gores)) / (TAU / gores)
            k = 1 + bulge * math.sin(math.pi * f) * math.sin(th) ** 0.6
            verts.append((A * k * math.sin(th) * math.cos(ph), B * k * math.cos(th), cz + C * k * math.sin(th) * math.sin(ph)))
    for j in range(n_th):
        for i in range(n_phi):
            ph = phi0 + (phi1 - phi0) * (i + 0.5) / n_phi
            th = th0 + (th1 - th0) * (j + 0.5) / n_th
            if skip and skip(ph, th):
                continue
            a = j * cols + i
            faces.append([a, a + 1, a + 1 + cols, a + cols])
    return add(key, color, c.make(name, verts, faces, 0))


def patch(key, color, p00, p10, p11, p01, nu=4, nv=4, sag=0.0, name="tarp"):
    """四個角的一片布，中間往法線反方向（內凹）下垂 sag；雙面材質。"""
    P = [Vector(p) for p in (p00, p10, p11, p01)]
    n = (P[1] - P[0]).cross(P[3] - P[0]).normalized()
    verts, faces = [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            u, v = i / nu, j / nv
            q = P[0].lerp(P[1], u).lerp(P[3].lerp(P[2], u), v)
            verts.append(tuple(q - n * sag * math.sin(math.pi * u) * math.sin(math.pi * v)))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append([a, a + 1, a + nu + 2, a + nu + 1])
    return add(key, color, c.make(name, verts, faces, 0))


def tent():
    """登山圓頂帳：外穿的細營柱（兩根主柱交叉、一根前庭小弧柱）、柱間微微內凹的篷布、離地的裙邊、
    三角形前庭與半開的拉鍊門（一半捲起綁住）、透氣窗、拉繩地釘；旁邊有折疊椅和背包，都落在地上。"""
    rnd = random.Random(60)
    A, B, C = 14.0, 11.0, 11.0
    hem = 0.16  # 外帳下緣離地的角度，下面露出深色內帳
    box("painted", 0x4A4D52, (30, 0.3, 24), (0, 0, 0), None, 0.05)
    # 內帳：貼地的深色半球，從外帳下緣的縫隙看得到
    sphere_grid("painted", 0x2A2D31, A * 0.97, B * 0.97, C * 0.97, 0, 24, 3, 0, TAU, th0=math.pi / 2 - hem - 0.25, gores=8, bulge=0.0, name="inner")
    gp = 8
    cols = 24 if not sc.LITE else 12
    # 外帳：z > 0 主色、z < 0 輔色；八片裁片以營柱和縫線為界，片中央微微內凹
    sphere_grid("smooth/double*", 0xFFFFFF, A, B, C, 0, cols, 6, 0, math.pi, th1=math.pi / 2 - hem, gores=gp, bulge=-0.022, name="flyA")
    sphere_grid("smooth/double^", 0xFFFFFF, A, B, C, 0, cols, 6, math.pi, TAU, th1=math.pi / 2 - hem, gores=gp, bulge=-0.022, name="flyB")
    top_edge = math.pi / 2 - hem
    # 裙邊：外帳下緣往外翻出的一圈深色滾邊
    ring = [(A * 1.012 * math.sin(top_edge) * math.cos(i / 32 * TAU), B * math.cos(top_edge) * 1.0, C * 1.012 * math.sin(top_edge) * math.sin(i / 32 * TAU)) for i in range(33)]
    tube("painted", 0x2A2D31, ring, 0.28, 4)
    ring2 = [(x * 1.02, 0.5, z * 1.02) for x, _, z in ring]
    tube("painted", 0x33363A, ring2, 0.42, 4)
    # 縫線：細，沿每條裁片邊走
    if not sc.LITE:
        for g in range(gp):
            ph = (g + 0.5) * TAU / gp
            tube("painted", 0x2A2D31, [(A * math.sin(th) * math.cos(ph) * 1.002, B * math.cos(th) * 1.002, C * math.sin(th) * math.sin(ph) * 1.002) for th in (0.1 + t * (top_edge - 0.1) / 9 for t in range(10))], 0.06, 3)
    # 營柱：細、有弧度，貼在帳外；柱頭穿過套環固定
    for ang, (ra, rb) in ((0, (A, B)), (math.pi / 2, (C, B))):
        pts = [(math.cos(ang) * (ra * 1.03) * math.cos(t), rb * 1.03 * math.sin(t) - 0.15, math.sin(ang) * (ra * 1.03) * math.cos(t)) for t in (0.1 + k * (math.pi - 0.2) / 16 for k in range(17))]
        tube("metal", 0x3A3D42, pts, 0.24, 4)
        for t in (0.35, 0.8, 1.35, math.pi - 0.35, math.pi - 0.8, math.pi - 1.35):  # 套環
            x, y, z = math.cos(ang) * (ra * 1.03) * math.cos(t), rb * 1.03 * math.sin(t) - 0.15, math.sin(ang) * (ra * 1.03) * math.cos(t)
            box("painted", 0x2A2D31, (0.9, 0.9, 0.9), (x, y - 0.4, z), None, 0.05)
        for sg in (-1, 1):  # 柱腳墊片
            e = pts[0] if sg < 0 else pts[-1]
            box("metal", 0x6A6E74, (1.4, 0.4, 1.4), (e[0], 0.0, e[2]))
    # 三角形前庭：兩片側布從主帳往前下斜，前面是半開的門
    R0, R1 = 7.6, 6.0
    ridge0 = (0, 4.3, 10.2)
    ridge1 = (0, 5.4, 20.0)
    gl0, gr0 = (-R0, 0.4, 10.6), (R0, 0.4, 10.6)
    gl1, gr1 = (-R1, 0.4, 19.0), (R1, 0.4, 19.0)
    patch("smooth/double^", 0xFFFFFF, gl0, gl1, ridge1, ridge0, 4, 5, 0.35, "vestL")
    patch("smooth/double^", 0xFFFFFF, gr1, gr0, ridge0, ridge1, 4, 5, 0.35, "vestR")
    # 門：左半邊是關上的，有拉鍊；右半邊捲到右上方用帶子綁住，露出暗色的內帳門
    mid = (0, 0.4, 19.6)
    box("painted", 0x1A1C20, (2 * R1 - 1.2, 2.4, 0.2), (0, 0.4, 17.4), None, 0.0)
    add("painted", 0x1A1C20, c.make("indoor", [(-R1 + 0.6, 0.45, 17.4), (R1 - 0.6, 0.45, 17.4), (0, 4.4, 17.4)], [[0, 1, 2]], 0))
    patch("smooth/double^", 0xFFFFFF, gl1, mid, ridge1, ridge1, 3, 5, 0.12, "doorL")
    tube("painted", 0x2A2D31, [mid, ridge1], 0.06, 3)  # 拉鍊
    box("metal", 0xB0B4BA, (0.5, 0.9, 0.3), (0.2, 1.4, 19.9))
    tube("smooth", 0xE2872F, [ridge1, (R1 * 0.5, 3.4, 19.9), (R1 * 0.9, 1.6, 19.2)], 0.55, 5, 0.8)  # 捲起來的門片
    tube("painted", 0xD9D6CC, [(R1 * 0.5, 3.8, 20.0), (R1 * 0.5, 2.6, 20.0)], 0.09, 3)  # 綁帶
    for sg in (-1, 1):
        tube("painted", 0x2A2D31, [ridge0, (sg * R0 * 0.5, 2.0, 10.8)], 0.06, 3)
    # 後面的透氣窗：深色紗網加一片遮雨的小帽簷
        patch("smooth/double*", 0xFFFFFF, (-1.8, 9.0, -7.4), (1.8, 9.0, -7.4), (1.6, 9.9, -5.0), (-1.6, 9.9, -5.0), 3, 3, -0.15, "ventfly")
    # 拉繩與地釘
    for gx, gz, ax, ay, az in ((-20, -13, -9.0, 5.0, -6.0), (20, -13, 9.0, 5.0, -6.0), (-19, 18, -5.5, 2.6, 15.0), (19, 18, 5.5, 2.6, 15.0), (0, -22, 0, 7.6, -7.6)):
        tube("painted", 0xD9D6CC, [(ax, ay, az), ((ax + gx) / 2, (ay + 0.5) / 2 + 0.3, (az + gz) / 2), (gx, 0.5, gz)], 0.1, 3)
        box("painted", 0xE2872F, (0.9, 0.5, 0.5), ((ax + gx) / 2, (ay + 0.5) / 2 + 0.6, (az + gz) / 2))
        d = Vector((gx - ax, 0, gz - az)).normalized()
        tube("metal", 0x9A9EA4, [(gx, 0.5, gz), (gx + d.x * 1.8, -1.0, gz + d.z * 1.8)], 0.22, 4)
    # 折疊椅：座布略下垂、椅背微仰，四隻腳都踩在地上
    cx, cz = -23, 7
    for dx, dz in ((-2.4, -2.2), (2.4, -2.2), (-2.4, 2.2), (2.4, 2.2)):
        tube("metal", 0x9A9EA4, [(cx + dx, 0.0, cz + dz), (cx + dx * 0.9, 3.9, cz + dz * 0.85)], 0.22, 4)
    box("smooth", 0x3A5A7A, (5.8, 0.4, 5.0), (cx, 3.8, cz), (0.06, 0, 0), 0.05)
    box("smooth", 0x3A5A7A, (5.8, 4.6, 0.4), (cx, 4.0, cz - 2.6), (-0.22, 0, 0), 0.05)
    for dx in (-2.8, 2.8):
        tube("metal", 0x9A9EA4, [(cx + dx, 3.9, cz + 2.2), (cx + dx, 5.0, cz - 2.3), (cx + dx * 1.0, 8.4, cz - 3.2)], 0.2, 4)
    # 背包：靠著帳篷放在地上，主袋、上蓋、側袋與捲起的睡墊
    px, pz = 21.5, 8.0
    box("smooth", 0xC4542F, (4.6, 6.2, 3.2), (px, 0.0, pz), (0, 0.5, 0), 0.5)
    box("smooth", 0xA8452A, (4.8, 1.6, 3.6), (px, 5.6, pz), (0, 0.5, 0), 0.4)
    for sg in (-1, 1):
        a = 0.5
        box("smooth", 0x9A3F28, (1.2, 3.0, 1.6), (px + sg * 2.6 * math.cos(a), 0.0, pz - sg * 2.6 * math.sin(a)), (0, a, 0), 0.25)
    tube("smooth", 0x3A6A8A, [(px - 2.4 * math.cos(0.5) - 0.4, 7.9, pz + 2.4 * math.sin(0.5)), (px + 2.4 * math.cos(0.5) - 0.4, 7.9, pz - 2.4 * math.sin(0.5))], 1.15, 7)
    box("painted", 0x2A2D31, (4.2, 0.4, 0.3), (px + 0.9, 3.2, pz + 1.5), (0, 0.5, 0))


# ---------- 水車磨坊與水車 ----------
def mill():
    """水車磨坊：粗石砌一樓、半木構二樓、瓦屋頂，正面山牆有吊貨樑，右側木水槽通到水車頂。"""
    rnd = random.Random(70)
    W, D, fh = 48, 36, 26
    ops = {0: [(-5.5, 5.5, 0, 21), (-18, -11, 8, 18), (11, 18, 8, 18)], 1: [(-6, 6, 8, 18)], 3: [(-6, 6, 8, 18)], 2: [(-6, 6, 8, 18)]}
    box("stone", 0x8A857A, (W + 3, 3, D + 3), (0, -3, 0))
    rubble_wall(W, D, 0, fh, 71, ops)
    ff = Face(0, D / 2 - 0.3)
    plank_door(ff, 0, 0, 10, 20, 0.6, 0x4A3220, 0x6A4A2C)
    # 石拱門楣
    for i in range(7):
        a = i / 6 * math.pi
        box("stone", rnd.choice(ROCK), (2.6, 3.0, 2.2), (math.cos(a) * 6.4, 20.4 + math.sin(a) * 1.8 - 1.4, D / 2 + 0.9), (0, 0, a - math.pi / 2), 0.1)
    for x in (-14.5, 14.5):
        cabin_window(ff, x, 8, 7, 10, 0x6A4A2C, 0x5A7A52, 0.9, lit=(x > 0))
    for s, xs in ((1, (0,)), (3, (0,)), (2, (0,))):
        f = Face(s, (W if s % 2 else D) / 2 - 0.3)
        for x in xs:
            cabin_window(f, x, 8, 8, 10, 0x6A4A2C, None, 0.9)
    # 二樓：灰泥牆加外露的半木構（柱、樑、斜撐）
    box("plaster", 0xE9DFC8, (W - 1, fh, D - 1), (0, fh, 0))
    box("stone", 0x8F8A80, (W + 1.6, 1.4, D + 1.6), (0, fh - 0.7, 0), None, 0.15)  # 一二樓交界出挑的腰線
    for s in range(4):
        sp = (D if s % 2 else W) / 2
        f = Face(s, (W if s % 2 else D) / 2 - 0.2, (0, fh, 0))
        n = int(sp * 2 / 11.5)
        xs = [-sp + 0.8 + i * (2 * sp - 1.6) / n for i in range(n + 1)]
        for xx in xs:
            box("wood", 0x5A3A24, (1.6, fh - 1.2, 1.2), f.at(xx, 1.4, 0.55), f.rot, 0.1)
        box("wood", 0x5A3A24, (2 * sp, 1.6, 1.3), f.at(0, 1.0, 0.6), f.rot)
        box("wood", 0x5A3A24, (2 * sp, 1.6, 1.3), f.at(0, fh - 1.8, 0.6), f.rot)
        box("wood", 0x5A3A24, (2 * sp, 1.2, 1.1), f.at(0, fh * 0.5, 0.5), f.rot)
        for a_, b_ in zip(xs[:-1], xs[1:]):
            if s == 0 and abs((a_ + b_) / 2) < 6:
                continue
            m_ = (a_ + b_) / 2
            tube("wood", 0x5A3A24, [f.at(a_ + 0.8, 2.2, 0.7), f.at(m_ - 0.2, fh * 0.5 - 0.4, 0.7)], 0.55, 4)
            tube("wood", 0x5A3A24, [f.at(b_ - 0.8, 2.2, 0.7), f.at(m_ + 0.2, fh * 0.5 - 0.4, 0.7)], 0.55, 4)
        if s % 2 == 0:
            for x in ((-14, 14) if s == 0 else (-9, 9)):
                cabin_window(f, x, 8.6 + 0.0, 7, 9, 0x6A4A2C, 0x5A7A52, 1.0, lit=(s == 0 and x > 0))
    # 山牆與屋頂：瓦屋頂，山牆有半木構
    top = 2 * fh
    gable_fill(W, D, top, 20, 0xE9DFC8, 72, 0.8)
    for ex in (-1, 1):
        tube("wood", 0x5A3A24, [(ex * (W / 2 - 0.6), top, -D / 2 + 1), (ex * (W / 2 - 0.6), top + 19.4, 0)], 0.8, 4)
        tube("wood", 0x5A3A24, [(ex * (W / 2 - 0.6), top, D / 2 - 1), (ex * (W / 2 - 0.6), top + 19.4, 0)], 0.8, 4)
        box("wood", 0x5A3A24, (1.2, 10, 1.2), (ex * (W / 2 - 0.6), top, 0))
    gable_roof_w(W, D, top, 20, 6, 4, 2.2, 0x9A4A30, "shingle", 73, 0x5A3A24)
    # 煙囪（磚石）
    box("stone", 0x9A8F80, (6, 22, 6), (-12, top - 2, -6), None, 0.2)
    box("stone", 0x7E7A70, (8, 1.4, 8), (-12, top + 20, -6), None, 0.2)
    # 屋頂前坡的閣樓吊門：小山牆老虎窗，兩片木門敞開，門前伸出吊貨樑、滑輪與麻袋
    dz = 15.0
    roof_y = lambda z: top + 20 * (1 - z / (D / 2))
    wy = roof_y(dz) - 1.0
    wh = 10.0
    box("plaster", 0xE9DFC8, (9.6, wh, 1.0), (0, wy, dz))
    for sx in (-1, 1):
        box("wood", 0x5A3A24, (1.1, wh + 0.4, 1.3), (sx * 4.8, wy, dz + 0.2), None, 0.1)
        box("plaster", 0xE9DFC8, (0.8, wh, dz - 7.0), (sx * 4.6, wy, (dz + 7.0) / 2))
    box("wood", 0x5A3A24, (10.4, 1.2, 1.3), (0, wy + wh - 0.4, dz + 0.2))
    box("plaster", 0x1E1A16, (6.4, 7.2, 0.5), (0, wy + 1.0, dz + 0.6))  # 門洞裡面是暗的
    for sx in (-1, 1):  # 兩片敞開的門板，往外折
        beam("wood", 0x6A4A2C, (sx * 3.4, wy + 1.0, dz + 1.0), (sx * 5.8, wy + 1.0, dz + 3.6), 7.2, 0.8)
    yr = wy + wh + 3.6  # 小山牆屋頂（脊線沿 z）
    for k in (-1, 1):
        ring = lambda z: [(k * 6.2, wy + wh - 0.6, z), (0, yr, z), (0, yr + 1.0, z), (k * 6.2, wy + wh + 0.4, z)]
        add("tile", 0x9A4A30, c.loft_rings("dormer_roof", [ring(dz + 2.6), ring(7.0)], 0))
    add("plaster", 0xE9DFC8, c.loft_rings("dormer_gable", [[(-4.9, wy + wh, dz), (4.9, wy + wh, dz), (0, yr - 0.3, dz)], [(-4.9, wy + wh, dz - 0.8), (4.9, wy + wh, dz - 0.8), (0, yr - 0.3, dz - 0.8)]], 0))
    beam("wood", 0x5A3A24, (0, yr - 0.6, dz + 1.8), (0, yr - 0.6, dz + 12.0), 1.3, 1.6)
    tube("wood", 0x5A3A24, [(0, wy + wh - 1.0, dz + 1.4), (0, yr - 0.6, dz + 9.6)], 0.7, 4)
    tube("painted", 0xC8B48A, [(0, yr - 1.2, dz + 11.0), (0, wy - 8.0, dz + 11.0)], 0.3, 4)
    box("metal", 0x2A2D31, (1.4, 1.4, 1.4), (0, yr - 2.2, dz + 11.0))
    add("smooth", 0xE2D4B0, c.capsule("hook_sack", (0, wy - 12.2, dz + 11.0), (0, wy - 9.2, dz + 11.0), 2.2, 0, 7))
    for i in range(3):
        add("smooth", rnd.choice((0xE2D4B0, 0xD8C8A0)), c.capsule("sack", (-18 + i * 4.4 - 1, 3.6, D / 2 + 4 - (i % 2) * 2), (-18 + i * 4.4 + 1, 5.4, D / 2 + 4 - (i % 2) * 2), 2.4, 0, 7))
    for k in range(2):
        box("stone", rnd.choice(ROCK), (15 - k * 2.5, 1.1, 4.2 - k * 1.2), (0, -0.1 + k * 1.0, D / 2 + 3 - k * 1.1), None, 0.2)
    # 引水槽：從牆邊一路送到水車頂端，槽尾（x = 52）正好停在水車最高點的水斗上方
    tx0, tx1, ty = 24.5, 52.0, 46.4
    for i in range(5):
        box("wood", shade(0x7A5436, rnd.uniform(0.88, 1.1)), (tx1 - tx0, 0.9, 1.0 - 0.1), ((tx0 + tx1) / 2, ty - 0.9, -2.5 + (i + 0.5)))
    for z in (-2.7, 2.7):
        box("wood", 0x6A4A2C, (tx1 - tx0 + 0.6, 3.2, 0.8), ((tx0 + tx1) / 2, ty - 0.9, z))
    for x in (28.5, 34, 39.5, 45, 50.5):
        box("metal", 0x3A3D40, (0.8, 3.6, 6.2), (x, ty - 1.0, 0))
    box("wood", 0x5A3A24, (1.2, 0.9, 6.6), (tx1 + 0.3, ty - 1.2, 0))  # 槽尾的出水口擋板
    for x in (29, 40):
        for z in (-3.0, 3.0):
            tube("wood", 0x6A4A2C, [(x, -1, z * 1.25), (x, ty - 1.0, z)], 1.1, 5)
        beam("wood", 0x5A3A24, (x, ty - 12, -3.8), (x, ty - 12, 3.8), 1.3, 1.5)
        for z in (-3.0, 3.0):
            tube("wood", 0x5A3A24, [(x - 0.2, ty - 12, z * 1.1), (x + 4.4, ty - 4.5, z)], 0.6, 4)
            tube("wood", 0x5A3A24, [(x + 0.2, ty - 12, z * 1.1), (x - 4.4, ty - 4.5, z)], 0.6, 4)
    for z in (-3.0, 3.0):  # 槽尾往外伸，用斜撐托住（水車輪面在 z = ±5.4 以內，撐腳靠牆那側落地）
        tube("wood", 0x5A3A24, [(40.4, ty - 8, z), (47.5, ty - 1.6, z)], 0.6, 4)
    # 水車軸的石墩：落地，上面是木軸承座與鐵襯
    for z in (-11.8, 11.8):
        box("stone", 0x8A857A, (7.4, 22.0, 4.6), (49, -3, z), None, 0.3)
        box("wood", 0x4A3220, (6, 4.4, 4.8), (49, 18.6, z), None, 0.2)
        box("metal", 0x2A2D31, (6.6, 0.8, 5.2), (49, 23.0, z))
    # 牆上掛的小東西：木桶、吊燈
    for k in range(2):
        cyl("wood", 0x7A5436, 3.2, 3.2, 5.6, (-W / 2 + 6 + k * 7, 0, D / 2 + 3), 7)
        cyl("metal", 0x3A3D40, 3.3, 3.3, 0.5, (-W / 2 + 6 + k * 7, 1.3, D / 2 + 3), 7)
        cyl("metal", 0x3A3D40, 3.3, 3.3, 0.5, (-W / 2 + 6 + k * 7, 4.0, D / 2 + 3), 7)


def waterwheel():
    """水車：兩圈木輪緣夾著十六個直的木水斗（斗板在兩圈之間，外緣和輪緣齊平），
    四根貫穿的輻條在輪緣兩側錯開交疊榫接，粗軸上有鐵箍；青苔斑塊平均分布在整圈，轉到哪裡都一樣。"""
    rnd = random.Random(80)
    R = 22.0
    zr = 5.4
    moss = lambda base: base if rnd.random() > 0.3 else rnd.choice((0x56703E, 0x4A6636, 0x647A44))
    n_rim = 32
    for z in (-zr, zr):
        pts = [(math.cos(i / n_rim * TAU) * R, math.sin(i / n_rim * TAU) * R, z) for i in range(n_rim + 1)]
        tube("wood", 0x6A4A2C, pts, 1.35, 4)
        for i in range(0, n_rim, 4):  # 輪緣的接榫鐵件
            a = i / n_rim * TAU
            box("metal", 0x2A2D31, (0.8, 2.6, 3.0), (math.cos(a) * R, math.sin(a) * R, z), (0, 0, a))
        for i in range(n_rim):  # 青苔斑塊
            if rnd.random() < 0.28:
                a = i / n_rim * TAU
                a2 = a + TAU / n_rim * 0.9
                tube("wood", rnd.choice((0x56703E, 0x4A6636)), [(math.cos(a) * (R + 0.15), math.sin(a) * (R + 0.15), z), (math.cos(a2) * (R + 0.15), math.sin(a2) * (R + 0.15), z)], 1.42, 4)
    # 輻條：四根通過軸心的直木，兩側輪緣各錯開，交疊處用榫與鐵釘固定
    for k, z in enumerate((-zr, zr)):
        for i in range(4):
            a = i / 4 * math.pi + (math.pi / 8 if k else 0)
            dz = 0.55 if i % 2 else -0.55
            tube("wood", 0x7A5436, [(-math.cos(a) * (R - 0.6), -math.sin(a) * (R - 0.6), z + dz), (math.cos(a) * (R - 0.6), math.sin(a) * (R - 0.6), z + dz)], 0.85, 4)
        for i in range(8):  # 輻條與輪緣相接的鐵釘座
            a = i / 8 * TAU + (math.pi / 8 if k else 0)
            box("metal", 0x2A2D31, (0.9, 0.9, 0.5), (math.cos(a) * (R - 0.9), math.sin(a) * (R - 0.9), z + 1.3 * (1 if z > 0 else -1)))
    # 十六個水斗：背板沿徑向、底板斜接到前一塊；板子夾在兩圈輪緣之間，外緣只比輪緣高一點點
    n = 16
    for i in range(n):
        a = i / n * TAU
        ca, sa = math.cos(a), math.sin(a)
        tone = moss(shade(0x8A6440, rnd.uniform(0.85, 1.1)))
        r0, r1 = R - 1.8, R + 1.5
        p0, p1 = Vector((ca * r0, sa * r0, 0)), Vector((ca * r1, sa * r1, 0))
        nx, ny = -sa, ca
        ring = [(p0.x, p0.y, -zr), (p0.x, p0.y, zr), (p1.x, p1.y, zr), (p1.x, p1.y, -zr)]
        add("wood", tone, c.loft_rings("bk", [[(x + nx * 0.25, y + ny * 0.25, z) for x, y, z in ring], [(x - nx * 0.25, y - ny * 0.25, z) for x, y, z in ring]], 0))
        ao = a - 0.42
        q0 = Vector((math.cos(ao) * (R - 0.4), math.sin(ao) * (R - 0.4), 0))
        mx, my = (p1.x + q0.x) / 2, (p1.y + q0.y) / 2
        vx, vy = q0.x - p1.x, q0.y - p1.y
        ln = math.hypot(vx, vy)
        ux, uy = -vy / ln, vx / ln
        ring2 = [(p1.x, p1.y, -zr), (p1.x, p1.y, zr), (q0.x, q0.y, zr), (q0.x, q0.y, -zr)]
        add("wood", moss(shade(0x7A5436, rnd.uniform(0.85, 1.1))), c.loft_rings("fl", [[(x + ux * 0.25, y + uy * 0.25, z) for x, y, z in ring2], [(x - ux * 0.25, y - uy * 0.25, z) for x, y, z in ring2]], 0))
    # 軸、鐵箍、軸頸
    tube("wood", 0x4A3220, [(0, 0, -10.8), (0, 0, 10.8)], 2.2, 8)
    for z in (-9.0, -3.2, 3.2, 9.0):
        tube("metal", 0x2A2D31, [(0, 0, z - 0.45), (0, 0, z + 0.45)], 2.6, 8)
    box("wood", 0x5A3A24, (5.6, 5.6, 2.8), (0, -2.8, -zr), None, 0.2)
    box("wood", 0x5A3A24, (5.6, 5.6, 2.8), (0, -2.8, zr), None, 0.2)
    tube("metal", 0x2A2D31, [(0, 0, -11.4), (0, 0, -10.4)], 1.5, 6)
    tube("metal", 0x2A2D31, [(0, 0, 10.4), (0, 0, 11.4)], 1.5, 6)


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


MODELS = {"cabin0": cabin0, "cabin1": cabin1, "cabin2": cabin2, "lookout": lookout, "tent": tent, "mill": mill, "waterwheel": waterwheel, "boardwalk": boardwalk_module, "boardwalk-b": lambda: boardwalk_module(91), "bridgetower-trees": bridgetower}
# 會大量複製的（小木屋、木棧道、帳篷）用省面模式
sc.run(MODELS, lambda name: name.startswith("cabin") or name.startswith("boardwalk"))
