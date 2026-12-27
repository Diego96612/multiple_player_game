"""海灣環道的建築模型：房子三款、海灘小店、陽傘、碼頭、燈塔、修道院。

用法：blender -b --factory-startup --python bay.py -- 輸出.json
座標和遊戲一樣（y 向上、正面朝 +z），尺寸對齊 buildings.js 的原版，擺放位置不用改。
每個零件有「材質鍵」（和 kit.js 同一套：'*' 吃主色、'^' 吃輔色）與顏色；
做完倒角後用光線投射把遮蔽陰影烘進頂點色。
"""
import math
import os
import random
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402

TAU = math.tau
parts = []  # (材質鍵, 顏色, 物件)
LITE = False  # 房子會大量複製：省掉倒角、瓦壟和拱石做疏一點


def add(key, color, ob, bevel=0.0):
    if bevel and not LITE:
        view = bpy.context.view_layer
        view.objects.active = ob
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(50)
        mod.use_clamp_overlap = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    parts.append((key, color, ob))
    return ob


def box(key, color, size, pos, rot=None, bevel=0.0):
    """底面中心在 pos 的方塊。"""
    w, h, d = size
    return add(key, color, c.box("b", size, (pos[0], pos[1] + h / 2, pos[2]), rot, 0), bevel)


def cyl(key, color, rt, rb, h, pos, seg=10, rot=None, bevel=0.0):
    return add(key, color, c.cylinder("c", rt, rb, h, (pos[0], pos[1] + h / 2, pos[2]), rot, 0, seg), bevel)


def lathe(key, color, line, pos=(0, 0, 0), seg=20, bevel=0.0):
    """[半徑, 高度] 曲線由下往上繞一圈。"""
    rings = [[(pos[0] + math.cos(i / seg * TAU) * max(r, 0.05), pos[1] + y, pos[2] + math.sin(i / seg * TAU) * max(r, 0.05)) for i in range(seg)] for r, y in line]
    return add(key, color, c.loft_rings("l", rings, 0), bevel)


def slab(key, color, pts, thick, pos=(0, 0, 0), rot=None, bevel=0.0):
    """xy 平面的外形沿 z 擠出（往 -z 長）。"""
    return add(key, color, c.prism("p", pts, -thick, 0, pos, rot, 0), bevel)


def arch_pts(w, h, arch=True, seg=8):
    """底邊中心在原點的窗洞外形。"""
    seg = 4 if LITE else seg
    r = w / 2
    if not arch:
        return [(-r, 0), (r, 0), (r, h), (-r, h)]
    top = [(math.cos(i / seg * math.pi) * r, h - r + math.sin(i / seg * math.pi) * r) for i in range(seg + 1)]
    return [(-r, 0), (r, 0)] + top


class Face:
    """一面牆：side 0 正面、1 右、2 後、3 左；out 是牆面到中心的距離。"""

    def __init__(self, side, out, origin=(0, 0, 0)):
        a = side * math.pi / 2
        self.cos, self.sin, self.out, self.o = math.cos(a), math.sin(a), out, origin
        self.rot = (0, a, 0)

    def at(self, x, y, depth=0.0):
        z = self.out + depth
        return (self.o[0] + x * self.cos + z * self.sin, self.o[1] + y, self.o[2] - x * self.sin + z * self.cos)


def window(wall, face, x, y, w, h, arch=True, shutter=None, lit=False, trim=0xf3ede0, door=False):
    """在牆上挖出壁龕，放玻璃（或木門）、窗框、窗格、窗台與百葉。"""
    hole = c.prism("h", arch_pts(w, h, arch), -2.2, 1.5, face.at(x, y), face.rot, 0)
    c.apply_boolean(wall, hole, "DIFFERENCE")
    if door:
        slab("wood", 0x6a452a, arch_pts(w - 0.8, h - 0.6, arch), 0.8, face.at(x, y, -1.2), face.rot, 0.25)
        box("metal", 0xd0b060, (0.7, 0.7, 0.7), face.at(x + w * 0.22, y + h * 0.45, -0.8), face.rot)
    else:
        slab("glow" if lit else "glass", 0xffc870 if lit else 0x3c5b72, arch_pts(w - 0.4, h - 0.2, arch), 0.3, face.at(x, y + 0.1, -1.7), face.rot)
        box("painted", trim, (0.55, h - (w / 2 if arch else 0), 0.55), face.at(x, y, -1.45), face.rot)
        box("painted", trim, (w - 0.6, 0.55, 0.55), face.at(x, y + h * 0.5, -1.45), face.rot)
    # 立體窗框：左右兩條加上拱（或橫楣）
    r = w / 2
    side_h = h - (r if arch else 0)
    for k in (-1, 1):
        box("stone", trim, (1.1, side_h, 1.3), face.at(x + k * (r + 0.4), y, 0.2), face.rot, 0.2)
    if arch:
        n = 4 if LITE else 9
        for i in range(n):
            a = (i + 0.5) / n * math.pi
            px, py = x + math.cos(a) * (r + 0.4), y + side_h + math.sin(a) * (r + 0.4)
            add("stone", trim, c.box("v", (math.pi * (r + 0.8) / n * 0.96, 1.15, 1.3), face.at(px, py, 0.2), (0, face.rot[1], 0) if False else euler(face.rot[1], a - math.pi / 2), 0))
    else:
        box("stone", trim, (w + 2.6, 1.2, 1.6), face.at(x, y + h - 0.1, 0.3), face.rot, 0.2)
    if not door:
        box("stone", 0xe9e2d2, (w + 3, 1.1, 2.8), face.at(x, y - 1.1, 0.7), face.rot, 0.25)
    if shutter is not None:
        for k in (-1, 1):
            sx = x + k * (r + 2.9)
            box("painted", shutter, (3, side_h, 0.7), face.at(sx, y, 0.35), face.rot, 0.2)
            step = 4.4 if LITE else 2.2
            for j in range(int(side_h / step)):
                box("painted", shade(shutter, 1.25), (2.3, 0.8, 0.4), face.at(sx, y + 1.4 + j * step, 0.8), face.rot)


def euler(yaw, roll):
    """先在牆面內轉 roll，再轉到那一面牆（three.js 的 XYZ 順序）。"""
    m = c.rot_matrix((0, yaw, 0)) @ c.rot_matrix((0, 0, roll))
    e = m.to_euler("ZYX")
    return (e.x, e.y, e.z)


def shade(color, k):
    return sum(min(255, int(((color >> s) & 255) * k)) << s for s in (16, 8, 0))


def block(key, color, w, h, d, pos=(0, 0, 0)):
    """牆體（之後挖窗）。"""
    return add(key, color, c.box("w", (w, h, d), (pos[0], pos[1] + h / 2, pos[2]), None, 0))


def gable_roof(w, d, y, rise, over, color, pos=(0, 0, 0), along_x=True, rows=True, rows_step=3.2):
    """人字屋頂：兩片坡板、一排排筒瓦、屋脊瓦。"""
    length, span = (w, d) if along_x else (d, w)
    turn = 0 if along_x else math.pi / 2
    s = span / 2 + over
    slope = rise / (span / 2)
    y0 = y - slope * over
    m = c.rot_matrix((0, turn, 0))
    p = lambda x, yy, z: tuple(m @ Vector((x, yy, z)) + Vector(pos))
    for k in (-1, 1):
        half = length / 2 + 2.5
        ring = lambda x: [p(x, y0, k * s), p(x, y + rise, 0), p(x, y + rise + 1.4, 0), p(x, y0 + 1.4, k * s)]
        add("tile", color, c.loft_rings("r", [ring(-half), ring(half)], 0), 0.25)
        if rows:
            n = max(3, int(length / (rows_step * (2 if LITE else 1))))
            for i in range(n + 1):
                x = -half + 0.8 + i / n * (2 * half - 1.6)
                add("tile", shade(color, 0.9 + (i % 3) * 0.08), c.capsule("t", p(x, y0 + 1.7, k * (s - 0.3)), p(x, y + rise + 1.5, k * 0.6), 1.0 if LITE else 0.75, 0, 3 if LITE else 5))
    add("tile", shade(color, 0.85), c.capsule("ridge", p(-length / 2 - 2.6, y + rise + 1.9, 0), p(length / 2 + 2.6, y + rise + 1.9, 0), 1.25, 0, 4 if LITE else 7))
    # 山牆
    for k in (-1, 1):
        tri = [p(k * length / 2, y, -span / 2), p(k * length / 2, y, span / 2), p(k * length / 2, y + rise, 0)]
        inner = [p(k * (length / 2 - 2), y, -span / 2), p(k * (length / 2 - 2), y, span / 2), p(k * (length / 2 - 2), y + rise, 0)]
        add("plaster*", 0xf6f1e6, c.loft_rings("g", [tri, inner], 0))


def hip_roof(w, d, y, rise, over, color):
    """四坡屋頂，屋脊沿 x，加瓦壟。"""
    hw, hd, rl = w / 2 + over, d / 2 + over, max(1.0, w - d)
    y0 = y - rise / (d / 2) * over + 1.6
    low = [(-hw, y0, hd), (hw, y0, hd), (hw, y0, -hd), (-hw, y0, -hd)]
    top = [(-rl / 2, y + rise + 1.6, 0.4), (rl / 2, y + rise + 1.6, 0.4), (rl / 2, y + rise + 1.6, -0.4), (-rl / 2, y + rise + 1.6, -0.4)]
    add("tile", color, c.loft_rings("hip", [[(x, yy - 1.4, z) for x, yy, z in low], low, top], 0), 0.2)
    for i in range(4):
        a, b = Vector(low[i]), Vector(low[(i + 1) % 4])
        ta, tb = Vector(top[i]), Vector(top[(i + 1) % 4])
        n = max(3, int((b - a).length / (6.8 if LITE else 3.4)))
        for j in range(1, n):
            f = j / n
            add("tile", shade(color, 0.9 + (j % 3) * 0.08), c.capsule("t", a.lerp(b, f) + Vector((0, 0.4, 0)), ta.lerp(tb, f) + Vector((0, 0.3, 0)), 1.0 if LITE else 0.7, 0, 3 if LITE else 5))
        add("tile", shade(color, 0.82), c.capsule("edge", a + Vector((0, 0.5, 0)), ta + Vector((0, 0.5, 0)), 1.05, 0, 4 if LITE else 6))
    add("tile", shade(color, 0.82), c.capsule("ridge", (-rl / 2, y + rise + 2.1, 0), (rl / 2, y + rise + 2.1, 0), 1.2, 0, 4 if LITE else 7))


def balcony(face, x, y, w):
    box("stone", 0xe9e2d2, (w, 1.8, 6.4), face.at(x, y - 1.4, 2.8), face.rot, 0.35)
    box("painted", 0x2a2f36, (w, 0.7, 0.7), face.at(x, y + 8, 5.6), face.rot)
    for i in range(int(w / (4 if LITE else 2.4)) + 1):
        box("painted", 0x2a2f36, (0.4, 7.8, 0.4), face.at(x - w / 2 + 0.4 + i * (w - 0.8) / int(w / (4 if LITE else 2.4)), y + 0.3, 5.6), face.rot)
    for k in (-1, 1):
        box("stone", 0xd8cfbc, (1.6, 3.4, 4.6), face.at(x + k * (w / 2 - 2), y - 4.8, 2), face.rot, 0.5)


def base_course(w, d, pos=(0, 0, 0)):
    box("stone", 0xb0a595, (w + 2, 16, d + 2), (pos[0], pos[1] - 12, pos[2]), None, 0.6)


def chimney(x, z, y, h):
    box("plaster*", 0xf6f1e6, (5.4, h, 5.4), (x, y, z), None, 0.4)
    box("stone", 0xc4bcae, (7.4, 1.4, 7.4), (x, y + h, z), None, 0.3)
    cyl("tile", 0xb4552f, 1.5, 1.9, 3.2, (x, y + h + 1.4, z), 8)


def flower_box(face, x, y, seed):
    rnd = random.Random(seed)
    box("wood", 0x8a5a3a, (8, 1.8, 2.4), face.at(x, y - 3, 1.6), face.rot, 0.3)
    for i in range(6):
        color = rnd.choice([0xd9486a, 0xf2b632, 0xe8604a, 0x5c8a3c, 0x5c8a3c])
        add("smooth", color, c.capsule("f", face.at(x - 3 + i * 1.2, y - 1.2, 1.6), face.at(x - 3 + i * 1.2, y - 0.4, 1.8), 0.95, 0, 3))


def pipe(x, z, h):
    cyl("painted", 0x8d949a, 0.55, 0.55, h, (x, 0, z), 6)


# ---------- 房子 ----------
def villa0():
    w, d, fh = 54, 42, 27
    base_course(w, d)
    for f in range(2):
        wall = block("plaster*", 0xf6f1e6, w, fh, d, (0, f * fh, 0))
        for side in range(4):
            face = Face(side, (w if side % 2 else d) / 2, (0, f * fh, 0))
            xs = [-12, 12] if side % 2 else [-17, 0, 17]
            for x in xs:
                if f == 0 and side == 0 and x == 0:
                    window(wall, face, 0, 0.2, 10, 19, True, door=True)
                else:
                    window(wall, face, x, 7, 8, 14, True, 0x3f7f93 if side in (0, 1) else None)
            if f == 0 and side == 0:
                flower_box(face, -17, 7, 1)
                flower_box(face, 17, 7, 2)
        box("stone", 0xe9e2d0, (w + 1.6, 1.6, d + 1.6), (0, (f + 1) * fh - 1, 0), None, 0.3)
    balcony(Face(0, d / 2, (0, fh, 0)), 0, 6, 20)
    for sx in (-1, 1):
        for sz in (-1, 1):
            for j in range(6):
                box("stone", 0xe2dac8, (4.6 if j % 2 else 3.4, 7, 3.4 if j % 2 else 4.6), (sx * (w / 2 - 1), j * 9, sz * (d / 2 - 1)), None, 0.35)
    hip_roof(w, d, 2 * fh, 17, 5, 0xb4552f)
    chimney(-14, -6, 2 * fh, 26)
    pipe(27.2, 14, 2 * fh)
    box("painted", 0xd8d8d4, (6, 4.5, 3), (16, fh + 4, -d / 2 - 1.4), None, 0.4)


def villa1():
    w, d, fh = 40, 36, 27
    base_course(w, d)
    for f in range(3):
        wall = block("plaster*", 0xf6f1e6, w, fh, d, (0, f * fh, 0))
        for side in range(4):
            face = Face(side, (w if side % 2 else d) / 2, (0, f * fh, 0))
            for x in [-9, 9]:
                if f == 0 and side == 0 and x < 0:
                    window(wall, face, x, 0.2, 10, 18, True, door=True)
                else:
                    window(wall, face, x, 7, 8, 13, f == 0, 0x4f7a58 if side != 2 else None)
    balcony(Face(0, d / 2, (0, 2 * fh, 0)), 0, 6, 34)
    top = 3 * fh
    box("stone", 0xc9c3b6, (w - 3, 0.8, d - 3), (0, top, 0))
    for side in range(4):
        face = Face(side, (w if side % 2 else d) / 2)
        box("plaster*", 0xf6f1e6, (d if side % 2 else w, 5, 2), face.at(0, top, -1), face.rot, 0.3)
        box("stone", 0xe9e2d0, ((d if side % 2 else w) + 2, 1.2, 3.2), face.at(0, top + 5, -1), face.rot, 0.3)
    # 木棚架、水塔、太陽能板
    for x in (-16, 4):
        for z in (-9, 7):
            box("wood", 0x7a5232, (1.2, 14, 1.2), (x, top, z))
    for i in range(7):
        box("wood", 0x7a5232, (0.9, 1, 19), (-16 + i * 20 / 6, top + 14, -1))
    for z in (-9, 7):
        box("wood", 0x7a5232, (23, 1.4, 1.4), (-6, top + 13, z))
    cyl("painted", 0x8d949a, 4.2, 4.2, 9, (11, top + 2, -10), 12, bevel=0.6)
    lathe("painted", 0x6f767c, [(4.4, 0), (3, 1.6), (0, 2.4)], (11, top + 11, -10), 12)
    box("painted", 0x2d3540, (7, 0.6, 6), (10, top + 5, 7), (-0.5, 0, 0), 0.2)
    pipe(-20.2, -8, top)


def villa2():
    w, d, fh = 46, 38, 27
    base_course(w, d)
    for f in range(2):
        wall = block("plaster*", 0xf6f1e6, w, fh, d, (0, f * fh, 0))
        for side in (0, 2, 3, 1):
            if side == 1 and f == 0:
                continue
            face = Face(side, (w if side % 2 else d) / 2, (0, f * fh, 0))
            for x in [-12, 12] if side != 3 else [0]:
                if f == 0 and side == 0 and x < 0:
                    window(wall, face, x, 0.2, 10, 19, True, door=True)
                else:
                    window(wall, face, x, 7, 8, 13, True, 0x8a4a34 if side == 0 else None)
            if f == 1 and side == 0:
                flower_box(face, -12, 7, 3)
                flower_box(face, 12, 7, 4)
        box("stone", 0xe9e2d0, (w + 1.4, 1.4, d + 1.4), (0, (f + 1) * fh - 0.9, 0), None, 0.3)
    gable_roof(w, d, 2 * fh, 15, 5, 0xc45f36)
    chimney(12, -8, 2 * fh, 24)
    # 側翼：露台與矮石牆
    base_course(24, 24, (35, 0, 6))
    wing = block("plaster*", 0xf6f1e6, 24, fh, 24, (35, 0, 6))
    for side in (0, 1, 2):
        window(wing, Face(side, 12, (35, 0, 6)), 0, 7, 8, 13, True, 0x8a4a34)
    for side in (0, 1, 2):
        face = Face(side, 12, (35, 0, 6))
        box("plaster*", 0xf6f1e6, (24, 4, 2), face.at(0, fh, -1), face.rot, 0.3)
        box("stone", 0xe9e2d0, (26, 1, 3), face.at(0, fh + 4, -1), face.rot, 0.3)
    rnd = random.Random(5)
    for i in range(10):
        box("stone", shade(0xb9b09f, 0.9 + rnd.random() * 0.2), (2.6, 3.6 + rnd.random() * 1.6, 2.6), (23.4 + i * 2.6, 0, 21), None, 0.7)
    pipe(-23.2, 8, 2 * fh)


# ---------- 海灘小店 ----------
def shop():
    for i in range(12):
        box("wood", shade(0xa8855a, 0.9 + (i % 3) * 0.08), (3.7, 1.4, 34), (-21.1 + i * 3.84, 4.6, 0), None, 0.3)
    box("wood", 0x8a6a44, (46, 1.4, 34), (0, 3.2, 0), None, 0.3)
    for x in (-20, -7, 7, 20):
        for z in (-14, 14):
            cyl("wood", 0x7b5d3c, 1.3, 1.6, 12, (x, -6, z), 8, bevel=0.3)
    wall = block("wood*", 0xffffff, 34, 27, 24, (-2, 6, -2))
    for side in (1, 2, 3):
        face = Face(side, 17 if side % 2 else 12, (-2, 6, -2))
        window(wall, face, 0, 9, 8, 11, False, 0x3f6f86)
    front = Face(0, 12, (-2, 6, -2))
    window(wall, front, -1, 13, 18, 11, False)
    for k in (-1, 1):
        for i in range(8):
            box("wood*", 0xd8d2c6, (0.9, 27, 0.9), (-2 + k * 17, 6, -12 + i * 2.85 + 0.2), None, 0.2)
    box("wood", 0x6c4a2c, (22, 1.6, 6), (-2, 17.4, 12.6), None, 0.4)
    gable_roof(34, 24, 33, 10, 5, 0xffffff, (-2, 0, -2), rows=False)
    # 屋瓦和條紋遮陽棚吃輔色
    for i in range(len(parts)):
        key, color, ob = parts[i]
        if key == "tile":
            parts[i] = ("tile^", color, ob)
        elif key == "plaster*":
            parts[i] = ("wood*", color, ob)
    n = 8
    for i in range(n):
        x = -13 + (i + 0.5) * 22 / n
        key, color = ("smooth^", 0xffffff) if i % 2 == 0 else ("smooth", 0xf4f1e8)
        add(key, color, c.box("awn", (22 / n, 0.5, 9), (x, 29.4, 14.6), (0.55, 0, 0), 0))
        add(key, color, c.cylinder("sc", 22 / n / 2, 22 / n / 2, 0.5, (x, 26.9, 18.4), (math.pi / 2, 0, 0), 0, 10))
    for x in (-13.4, 9.4):
        cyl("wood", 0x7b5d3c, 0.6, 0.7, 21, (x, 6, 19.6), 6)
    box("wood", 0xfaf6ea, (20, 5.6, 1.2), (-2, 34.4, 13), None, 0.5)
    box("painted^", 0xffffff, (16, 1, 0.6), (-2, 36.6, 13.8), None, 0.2)
    for i, color in enumerate([0xf0c542, 0xe8604a, 0x4aa6c8, 0xf4f1e8]):
        z = -10 + i * 3.4
        line = [(0.2, -11), (1.6, -8), (2.4, -2), (2.3, 4), (1.4, 8.6), (0.2, 11)]
        rings = [[(23.6 + math.cos(k / 8 * TAU) * r * 0.3 - y * 0.12, 17 + y, z + math.sin(k / 8 * TAU) * r * 0.62) for k in range(8)] for y, r in [(a[1], a[0]) for a in line]]
        add("painted", color, c.loft_rings("surf", rings, 0))
    box("wood", 0x6c4a2c, (1, 3, 15), (24.6, 9, -5), None, 0.3)


# ---------- 陽傘 ----------
def parasol():
    cyl("wood", 0xc9b48a, 0.7, 0.9, 31, (0, 0, 0), 8)
    profile = [(15.8, 0), (12.4, 3.2), (7.8, 5.8), (2.4, 8.2), (0.2, 9)]
    for i in range(8):
        rings = []
        for r, y in profile:
            out = []
            for k in range(4):
                a = (i + k / 3) / 8 * TAU
                dip = -1.6 * math.sin(k / 3 * math.pi) * (r / 15.8)
                out.append((math.cos(a) * r, 23.4 + y + dip * 0.5, math.sin(a) * r))
            rings.append(out + [(x, yy - 0.35, z) for x, yy, z in reversed(out)])
        add("smooth*" if i % 2 else "smooth^", 0xffffff, c.loft_rings("cloth", rings, 0))
        a = i / 8 * TAU
        add("wood", 0xb99a6a, c.capsule("rib", (0, 29, 0), (math.cos(a) * 15.6, 23.2, math.sin(a) * 15.6), 0.3, 0, 4))
    cyl("painted", 0xd9d4c8, 0.3, 0.9, 3.4, (0, 31.8, 0), 6)
    for z in (-11, 11):
        for x in (-3.4, 3.4):
            box("wood", 0xb99a6a, (0.8, 0.9, 18), (x, 2.2, z), None, 0.2)
            for dz in (-7, 7):
                box("wood", 0x9a7c50, (0.8, 2.4, 0.8), (x, 0, z + dz))
        add("smooth", 0xf3efe6, c.box("seat", (6.2, 0.6, 12), (0, 3.2, z + 2.4), None, 0), 0.2)
        add("smooth", 0xf3efe6, c.box("back", (6.2, 0.6, 7), (0, 5.2, z - 6.4), (0.62, 0, 0), 0), 0.2)


# ---------- 碼頭 ----------
def pier():
    rnd = random.Random(11)
    for i in range(31):
        box("wood", shade(0x9a7a52, 0.86 + rnd.random() * 0.22), (14 + rnd.random() * 0.6, 1.2, 3), (0, 6.4, 1.8 + i * 3.2), None, 0.25)
    for x in (-5, 5):
        box("wood", 0x6e5236, (1.6, 1.8, 100), (x, 4.6, 50), None, 0.2)
    for z in range(4, 100, 11):
        for x in (-6.4, 6.4):
            cyl("wood", 0x6e5236, 1.2, 1.4, 17, (x, -8, z), 8, bevel=0.3)
        box("wood", 0x5e452c, (15, 1.2, 1.6), (0, 3.4, z), None, 0.2)
    for z in range(10, 100, 30):
        for x in (-7.4, 7.4):
            lathe("painted", 0x2a2d31, [(1.4, 0), (1, 1), (1.1, 2.4), (1.7, 2.8), (1.2, 3.4), (0.1, 3.6)], (x, 7.6, z), 8)
    for z in (20, 62):
        cyl("painted", 0x3a3d42, 0.45, 0.65, 22, (6.6, 7.6, z), 6)
        box("painted", 0x3a3d42, (2.6, 0.5, 0.5), (5.6, 29, z))
        lathe("glow", 0xfff1c0, [(0.5, 0), (1.2, 0.3), (1.2, 2), (0.5, 2.4)], (4.6, 26.4, z), 8)
        lathe("painted", 0x3a3d42, [(1.8, 0), (0.2, 1.4)], (4.6, 28.8, z), 8)
    for x, z, s in [(-2, 42, 6), (2.4, 46.5, 4.6)]:
        box("wood", 0xb08a58, (s, s * 0.85, s), (x, 7.6, z), None, 0.45)
    for x, z in [(-4.6, 84), (-2, 86.6), (4, 74)]:
        lathe("painted", 0x2f6f9a, [(1.6, 0), (2.1, 1.4), (2.1, 3.6), (1.6, 5)], (x, 7.6, z), 10, 0.2)
    wall = block("wood", 0xe9e4d6, 30, 24, 22, (0, 4, -16))
    for side in (1, 2, 3):
        window(wall, Face(side, 15 if side % 2 else 11, (0, 4, -16)), 0, 8, 7, 10, False, 0x4a5a46)
    window(wall, Face(0, 11, (0, 4, -16)), 0, 2.4, 12, 18, False, door=True)
    gable_roof(30, 22, 28, 9, 4, 0x55705a, (0, 0, -16), along_x=False)
    for k in (-1, 1):
        for p in range(len(parts)):
            if parts[p][0] == "plaster*":
                parts[p] = ("wood", 0xe9e4d6, parts[p][2])


# ---------- 燈塔 ----------
def lighthouse():
    height = 118
    radius = lambda y: 15.5 + (9.4 - 15.5) * ((y - 10) / height) ** 0.85 if y > 10 else 15.5
    ys = [10 + i / 16 * height for i in range(17)]
    tower = lathe("plaster", 0xf5f1e8, [(radius(y), y) for y in ys], seg=24)
    # 兩道紅色色帶
    for y0 in (46, 86):
        lathe("plaster", 0xc4453a, [(radius(y0) + 0.25, y0), (radius(y0 + 14) + 0.25, y0 + 14)], seg=24)
    lathe("stone", 0xa8a396, [(26, -30), (24, 0), (20, 7), (17.5, 11), (0.1, 11)], seg=20, bevel=0.6)
    rnd = random.Random(3)
    for row, (r, y) in enumerate([(24.4, -3), (21.4, 3)]):
        for i in range(20):
            a = (i + row * 0.5) / 20 * TAU
            add("stone", shade(0xb4ae9f, 0.85 + rnd.random() * 0.25), c.box("s", (6.6, 5, 2.6), (math.sin(a) * r, y + 1, math.cos(a) * r), (0, a, 0), 0), 0.7)
    for i in range(9):
        y, a = 28 + i * 11, i * 1.9
        face = Face(0, radius(y) - 0.2)
        face.cos, face.sin, face.rot = math.cos(a), math.sin(a), (0, a, 0)
        box("painted", 0x232b33, (2.6, 6, 1.4), face.at(0, y - 3), face.rot)
        box("stone", 0xc4beb0, (4.6, 1.1, 2.6), face.at(0, y - 4.2, 0.3), face.rot, 0.3)
        box("stone", 0xc4beb0, (4.2, 1.1, 1.8), face.at(0, y + 3, 0.2), face.rot, 0.3)
    front = Face(0, 15.2)
    slab("wood", 0x5a3a24, arch_pts(7, 15), 1.4, front.at(0, 11, 0.8), front.rot, 0.3)
    for i in range(9):
        a = (i + 0.5) / 9 * math.pi
        add("stone", 0xc4beb0, c.box("v", (1.9, 1.8, 2.6), front.at(math.cos(a) * 4.4, 22.5 + math.sin(a) * 4.4, 0.2), (0, 0, a - math.pi / 2), 0), 0.3)
    for k in (-1, 1):
        box("stone", 0xc4beb0, (1.8, 11.5, 2.6), front.at(k * 4.4, 11, 0.2), None, 0.4)
    gy = 10 + height
    lathe("stone", 0xb4aea2, [(9.4, -4), (15.4, -1), (16.6, 0), (16.6, 1.2), (0.1, 1.2)], (0, gy, 0), 24, 0.25)
    for i in range(24):
        a = i / 24 * TAU
        box("metal", 0x25282c, (0.55, 8, 0.55), (math.cos(a) * 15.8, gy + 1.2, math.sin(a) * 15.8))
        if i % 2 == 0:
            add("stone", 0xa8a294, c.box("corbel", (2.2, 4.4, 4.4), (math.sin(a) * 11.6, gy - 2.4, math.cos(a) * 11.6), (0, a, 0), 0), 0.8)
    for i in range(24):
        a, b = i / 24 * TAU, (i + 1) / 24 * TAU
        for h in (5.2, 9.2):
            add("metal", 0x25282c, c.capsule("rail", (math.cos(a) * 15.8, gy + h, math.sin(a) * 15.8), (math.cos(b) * 15.8, gy + h, math.sin(b) * 15.8), 0.38, 0, 4))
    lathe("glass", 0x9fc4d8, [(7, 1.2), (7, 14.2)], (0, gy, 0), 12)
    for i in range(12):
        a = i / 12 * TAU
        box("metal", 0x2b2e33, (0.7, 13.4, 0.7), (math.cos(a) * 7.15, gy + 1.2, math.sin(a) * 7.15))
    lathe("glow", 0xfff1b8, [(1.2, 0), (2.8, 1.6), (2.8, 4.4), (1.2, 6)], (0, gy + 4.6, 0), 10)
    lathe("metal", 0x8a3a2c, [(8.6, 0), (7.6, 1.2), (5, 5), (2, 9), (0.6, 11), (0.1, 12)], (0, gy + 14.2, 0), 16, 0.2)
    lathe("metal", 0xc9a24a, [(0.1, 0), (1.2, 1), (0.1, 2.2)], (0, gy + 22.6, 0), 8)
    cyl("metal", 0x25282c, 0.25, 0.3, 9, (0, gy + 26, 0), 5)
    return tower


# ---------- 修道院 ----------
def tile_cone(x, z, y, r, h, color, seg=16):
    lathe("tile", color, [(r, 0), (r * 0.82, h * 0.14), (r * 0.45, h * 0.55), (0.1, h)], (x, y, z), seg)
    for i in range(seg):
        a = i / seg * TAU
        add("tile", shade(color, 0.86), c.capsule("rib", (x + math.cos(a) * r, y + 0.3, z + math.sin(a) * r), (x + math.cos(a) * r * 0.45, y + h * 0.55, z + math.sin(a) * r * 0.45), 0.55, 0, 4))
    lathe("metal", 0x2a2d31, [(0.7, 0), (1.1, 1), (0.1, 3.4)], (x, y + h - 0.6, z), 6)


def hall(w, d, h, pos, along_x, rise, color, roof, floors, pitch, skip=()):
    wall = block("stone", color, w, h, d, pos)
    fh = h / floors
    for side in range(4):
        face = Face(side, (w if side % 2 else d) / 2, pos)
        span = d if side % 2 else w
        n = max(1, int((span - 6) / pitch))
        for f in range(floors):
            for i in range(n):
                if side not in skip:
                    window(wall, face, (i - (n - 1) / 2) * pitch, f * fh + fh * 0.28, 7 if floors > 1 else 8, fh * (0.52 if floors > 1 else 0.46), True, trim=0xf3ecdc)
    for f in range(1, floors + 1):
        box("stone", 0xf0e8d6, (w + 2, 1.6, d + 2), (pos[0], pos[1] + f * fh - 1.2, pos[2]), None, 0.35)
    gable_roof(w, d, pos[1] + h, rise, 4, roof, (pos[0], 0, pos[2]), along_x, rows_step=4.6)
    # 山牆改成石材
    for i in range(len(parts)):
        if parts[i][0] == "plaster*":
            parts[i] = ("stone", color, parts[i][2])


def monastery():
    stone, warm = 0xcfc4ae, 0xe3d8c0
    rnd = random.Random(9)
    # 崖頂岩盤：不規則的多邊形層層往下
    rings = []
    seg = 28
    wob = [0.92 + rnd.random() * 0.16 for _ in range(seg)]
    for r, y in [(98, -60), (93, -40), (97, -26), (89, -10), (87, 4)]:
        rings.append([(math.cos(i / seg * TAU) * r * wob[i] * (1 + rnd.random() * 0.05), y, math.sin(i / seg * TAU) * r * wob[i]) for i in range(seg)])
    add("rock", 0x9a8c78, c.loft_rings("cliff", rings, 0), 1.6)
    for x, z, w, d in [(0, 56, 148, 5), (0, -56, 148, 5), (74, 0, 5, 112), (-74, 0, 5, 112)]:
        box("stone", 0xd2c7b0, (w, 22, d), (x, 4, z), None, 0.7)
        box("stone", 0xbfb49e, (w + 1.4, 3, d + 1.4), (x, 4, z), None, 0.5)
        box("stone", 0xe2d8c4, (w + 1.2, 1.4, d + 1.2), (x, 25, z), None, 0.4)
        n = round(max(w, d) / 9)
        for i in range(n + 1):
            k = -0.5 + i / n
            box("stone", 0xd2c7b0, (4.4 if w > d else d, 5, d if w > d else 4.4), (x + (k * w if w > d else 0), 26.4, z + (0 if w > d else k * d)), None, 0.6)
    for x, z in [(-74, -56), (74, -56), (74, 56), (-74, 56)]:
        lathe("stone", warm, [(12, 0), (10.4, 6), (9.4, 34), (11.6, 37), (11.6, 42), (0.1, 42)], (x, 4, z), 16, 0.4)
        lathe("stone", 0xf0e8d6, [(9.9, 0), (10.3, 0.8), (9.9, 1.6)], (x, 24, z), 16)
        for i in range(12):
            a = i / 12 * TAU
            add("stone", warm, c.box("merlon", (3.4, 3.6, 2.2), (x + math.sin(a) * 10.8, 47.6, z + math.cos(a) * 10.8), (0, a, 0), 0), 0.4)
        tile_cone(x, z, 46, 11.2, 19, 0xb4552f, 14)
        for k in range(4):
            a = k * math.pi / 2 + 0.6
            add("glass", 0x1d2a36, c.box("slit", (2, 7, 1), (x + math.sin(a) * 9.6, 31, z + math.cos(a) * 9.6), (0, a, 0), 0))
    gate = block("stone", 0xd8cdb5, 26, 36, 12, (0, 4, 56))
    face = Face(0, 62)
    window(gate, face, 0, 4, 12, 19, True, trim=0xf3ecdc, door=True)
    window(gate, face, 0, 26, 6, 8, True, trim=0xf3ecdc)
    box("stone", stone, (30, 3, 15), (0, 40, 56), None, 0.6)
    for i in range(5):
        box("stone", stone, (4, 4, 15), (-12 + i * 6, 43, 56), None, 0.6)
    hall(92, 28, 56, (-6, 4, -26), True, 15, warm, 0xb4552f, 2, 18)
    hall(38, 58, 46, (40, 4, 6), False, 18, 0xe9e0cb, 0xa8482a, 1, 16)
    # 半圓後殿
    lathe("stone", 0xe9e0cb, [(18, 0), (18, 40), (19, 42)], (40, 4, -23), 20, 0.3)
    tile_cone(40, -23, 46, 20, 16, 0xa8482a, 18)
    # 鐘樓
    x, z = 12, 28
    shaft = block("stone", 0xe2d8c2, 20, 82, 20, (x, 4, z))
    for side in range(4):
        face = Face(side, 10, (x, 4, z))
        window(shaft, face, 0, 58, 8, 17, True, trim=0xf3ecdc)
        window(shaft, face, 0, 34, 4, 8, True, trim=0xf3ecdc)
        lathe("painted", 0xf6f1e6, [(0.1, 0), (3.2, 0.1), (3.2, 0.6), (0.1, 0.7)], (0, -200, 0), 8)
        parts.pop()
    for y in (22, 40, 56, 82):
        box("stone", stone, (22.4, 1.6, 22.4), (x, y, z), None, 0.5)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("stone", stone, (3, 80, 3), (x + sx * 9.6, 4, z + sz * 9.6), None, 0.5)
    ring = lambda r, y: [(x + sx * r, y, z + sz * r) for sx, sz in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    add("tile", 0xa8482a, c.loft_rings("spire", [ring(12.5, 85), ring(10, 89), ring(0.5, 112)], 0), 0.6)
    cyl("metal", 0x2a2d31, 0.6, 0.6, 12, (x, 110, z), 5)
    box("metal", 0x2a2d31, (5, 0.9, 0.9), (x, 117, z))
    # 迴廊：一排石拱
    for i in range(7):
        ax = -44 + i * 11
        arch = block("stone", warm, 11.2, 16, 3, (ax, 4, -10))
        c.apply_boolean(arch, c.prism("h", arch_pts(7, 13), -4, 4, (ax, 3.8, -10), None, 0), "DIFFERENCE")
        cyl("stone", 0xf0e8d6, 1, 1.1, 16, (ax - 5.5, 4, -8.2), 8)
    box("stone", 0xd8cdb5, (80, 1.6, 7), (-11, 20, -10), None, 0.4)
    gable_roof(80, 7, 21.6, 3.4, 1.6, 0xb4552f, (-11, 0, -10), rows_step=3.6)
    for i in range(len(parts)):
        if parts[i][0] == "plaster*":
            parts[i] = ("stone", warm, parts[i][2])
    # 柏樹
    for tx, tz in [(-58, 30), (-58, 14), (-48, 38), (62, 40), (-30, 34)]:
        cyl("wood", 0x6a4a2c, 0.9, 1.3, 7, (tx, 4, tz), 6)
        lathe("smooth", 0x3f6436, [(2, 0), (5, 5), (4.4, 15), (2.4, 24), (0.1, 31)], (tx, 9, tz), 9)


MODELS = {"villa0": villa0, "villa1": villa1, "villa2": villa2, "shop": shop, "parasol": parasol, "pier": pier, "lighthouse": lighthouse, "monastery": monastery}


def bake():
    """遮蔽陰影烘進顏色，依材質鍵合併。"""
    verts, tris = [], []
    for _, _, ob in parts:
        base = len(verts)
        verts.extend(v.co.copy() for v in ob.data.vertices)
        tris.extend([base + i for i in p.vertices] for p in ob.data.polygons)
    bvh = BVHTree.FromPolygons(verts, tris)
    rnd = random.Random(7)
    dirs = []
    while len(dirs) < 80:
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < d.length <= 1:
            dirs.append(d.normalized())
    cache = {}

    def occlusion(co, n):
        key = (round(co.x, 1), round(co.y, 1), round(co.z, 1), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key not in cache:
            hit = total = 0
            for d in dirs:
                if d.dot(n) < 0.25:
                    continue
                total += 1
                if bvh.ray_cast(co + n * 0.15, d, 7)[0] is not None:
                    hit += 1
                if total >= 16:
                    break
            cache[key] = 1 - 0.3 * hit / max(1, total)
        return cache[key]

    out = {}
    for key, color, ob in parts:
        bm_key = out.setdefault(key, {"pos": [], "nor": [], "col": [], "index": [], "seen": {}})
        view = bpy.context.view_layer
        view.objects.active = ob
        me = ob.data
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
        mod = ob.modifiers.new("tri", "TRIANGULATE")
        mod.keep_custom_normals = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        me = ob.data
        normals = me.corner_normals
        rgb = ((color >> 16) & 255, (color >> 8) & 255, color & 255)
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                n = Vector(normals[li].vector)
                # 從面的內側一點取樣：大面牆只有角落有頂點，直接在角上取樣會整面發灰
                toward = poly.center - co
                probe = co + toward.normalized() * min(3.0, toward.length * 0.5) if toward.length > 0.01 else co
                k = 1.0 if key == "glow" else occlusion(probe, n)
                shaded = tuple(int(v * k) for v in rgb)
                sk = (ob.name, vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                i = bm_key["seen"].get(sk)
                if i is None:
                    i = bm_key["seen"][sk] = len(bm_key["pos"]) // 3
                    bm_key["pos"].extend(round(v, 3) for v in co)
                    bm_key["nor"].extend(round(v, 4) for v in n)
                    bm_key["col"].extend(shaded)
                bm_key["index"].append(i)
    for v in out.values():
        del v["seen"]
    return out


meshes = {}
for name, build in MODELS.items():
    c.reset()
    LITE = name.startswith("villa")
    parts.clear()
    build()
    total = 0
    for key, data in bake().items():
        meshes[f"{name}|{key}"] = data
        total += len(data["index"]) // 3
    print("面數", name, total)
c.save(sys.argv[sys.argv.index("--") + 1], meshes)
