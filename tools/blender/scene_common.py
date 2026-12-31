"""場景模型的共用工具：零件收集、基本形狀、屋頂與窗、遮蔽烘焙、輸出。

座標和遊戲一樣（y 向上）。每個零件有「材質鍵」（和 kit.js 同一套：'*' 吃主色、'^' 吃輔色）與顏色。
"""
import math
import os
import random
import sys

import bmesh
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
        # 直接用 bmesh 倒角：零件有幾千個，用 bpy.ops 會每次更新整個場景，非常慢
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.normal_update()
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(50)]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True, material=-1)
        bm.to_mesh(ob.data)
        bm.free()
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


def tube(key, color, pts, r, seg=6, taper=None):
    """沿折線走的圓管，一整條是一個物件；taper 是末端粗細倍率。"""
    pts = [Vector(p) for p in pts]
    rings = []
    ref = None
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if ref is None:
            ref = d.orthogonal().normalized()
        u = (ref - d * ref.dot(d)).normalized()
        ref = u
        v = d.cross(u)
        k = r * (1 if taper is None else 1 + (taper - 1) * i / (len(pts) - 1))
        rings.append([p + (u * math.cos(j / seg * TAU) + v * math.sin(j / seg * TAU)) * k for j in range(seg)])
    return add(key, color, c.loft_rings("tube", rings, 0))


def beam(key, color, a, b, h, w):
    """水平的方樑，a、b 是底面中線兩端。"""
    a, b = Vector(a), Vector(b)
    d = b - a
    mid = (a + b) / 2
    return box(key, color, (w, h, d.length), tuple(mid), (0, math.atan2(d.x, d.z), 0), 0.25)


def lattice(face, x, y, w, h, cols, rows, wood=0x3A2418, depth=0.0, warm=0xFFC56A):
    """一扇亮著燈的格子窗：外框、直橫木條，後面是暖光。"""
    box("glow", warm, (w, h, 0.4), face.at(x, y, depth - 0.5), face.rot)
    for k in (-1, 1):
        box("wood", wood, (0.9, h, 1.3), face.at(x + k * (w / 2 - 0.3), y, depth), face.rot)
    for yy in (0, h - 0.9):
        box("wood", wood, (w, 0.9, 1.3), face.at(x, y + yy, depth), face.rot)
    for i in range(1, cols):
        box("wood", wood, (0.42, h, 0.6), face.at(x - w / 2 + i * w / cols, y, depth - 0.2), face.rot)
    for j in range(1, rows):
        box("wood", wood, (w, 0.42, 0.6), face.at(x, y + j * h / rows - 0.2, depth - 0.2), face.rot)


def disc(key, color, face, x, y, r, depth, thick, seg=20):
    """貼在牆面上的平圓片。"""
    seg = 10 if LITE else seg
    return slab(key, color, [(math.cos(i / seg * TAU) * r, math.sin(i / seg * TAU) * r) for i in range(seg)], thick, face.at(x, y, depth), face.rot)


def greenery(face, x, y, w, seed, depth=2.4):
    """窗台外的花槽，垂下來的綠葉夾幾朵花。"""
    rnd = random.Random(seed)
    box("wood", 0x5A3A26, (w, 1.6, 2.6), face.at(x, y, depth - 0.6), face.rot)
    n = int(w / (3.4 if LITE else 1.5))
    for i in range(n):
        px = x - w / 2 + (i + rnd.uniform(0.2, 0.8)) * w / n
        flower = rnd.random() < 0.18
        color = rnd.choice((0xD9486A, 0xE86A8A, 0xF2B632)) if flower else rnd.choice((0x4F7A36, 0x5C8A3C, 0x3F6A30, 0x6C9444, 0x456F32))
        r = rnd.uniform(0.7, 1.0) if flower else rnd.uniform(1.2, 2.1)
        at = Vector(face.at(px, y + rnd.uniform(0.2, 2.2), depth + rnd.uniform(-0.4, 0.9) + (0.7 if flower else 0)))
        add("smooth", color, c.capsule("leaf", at, at + Vector((rnd.uniform(-1, 1), rnd.uniform(-0.9, 0.3), rnd.uniform(-0.3, 0.3))) * r, r, 0, 5 if LITE else 7))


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
        me = ob.data
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
        me.calc_loop_triangles()
        normals = me.corner_normals
        # 顏色可以是函式 (位置, 法線) → 顏色，逐頂點上色（舊漆裂紋、石縫髒污）；一般零件整個同一色
        paint = color if callable(color) else None
        rgb = None if paint else ((color >> 16) & 255, (color >> 8) & 255, color & 255)
        flat = key == "glow" or ob.name.startswith("glyphs")  # 發光的東西和字不烘陰影
        for tri in me.loop_triangles:
            center = me.polygons[tri.polygon_index].center
            for li in tri.loops:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                n = Vector(normals[li].vector)
                sk = (ob.name, vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                i = bm_key["seen"].get(sk)
                if i is None:
                    # 從面的內側一點取樣：大面牆只有角落有頂點，直接在角上取樣會整面發灰
                    toward = center - co
                    probe = co + toward.normalized() * min(3.0, toward.length * 0.5) if toward.length > 0.01 else co
                    k = 1.0 if flat else occlusion(probe, n)
                    i = bm_key["seen"][sk] = len(bm_key["pos"]) // 3
                    bm_key["pos"].extend(round(v, 3) for v in co)
                    bm_key["nor"].extend(round(v, 4) for v in n)
                    tone = rgb or (lambda h: ((h >> 16) & 255, (h >> 8) & 255, h & 255))(paint(co, n))
                    bm_key["col"].extend(int(v * k) for v in tone)
                bm_key["index"].append(i)
    for v in out.values():
        del v["seen"]
    return out


def run(models, lite=lambda name: False):
    """逐一建模、烘焙，寫到命令列 -- 後面第一個參數指定的檔案。"""
    global LITE
    meshes = {}
    only = [n for n in os.environ.get("KART_ONLY", "").split(",") if n]  # 試做時只建這幾個，例如 KART_ONLY=temple,pagoda
    for name, build in models.items():
        if only and name not in only:
            continue
        c.reset()
        parts.clear()
        LITE = lite(name)
        build()
        total = 0
        for key, data in bake().items():
            meshes[f"{name}|{key}"] = data
            total += len(data["index"]) // 3
        print("面數", name, total)
    c.save(sys.argv[sys.argv.index("--") + 1], meshes)
