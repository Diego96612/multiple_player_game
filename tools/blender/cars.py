"""五台車身：切面放樣成一片曲面，燈與進氣口用布林挖出燈殼和凹槽，裡面再放燈條。

用法：blender -b --factory-startup --python tools/blender/cars.py -- <dump 資料夾> <輸出資料夾> [車名…]
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

PAINT, BRUSHED, CAST, POLISHED, TITANIUM, RUBBER, CARBON, LEATHER, LAMP, TAIL, AMBER, TRIM, GAP, PLATE, CAVITY, SHELL, GLASS = range(17)
GLOW = {LAMP, TAIL, AMBER}


def shell(data):
    """車身：半邊切面鏡射成封閉的環，沿車長放樣。"""
    rings, mats = [], []
    for r in data["rings"]:
        half = r["pts"]
        loop = [(r["x"], y, z) for z, y in half] + [(r["x"], y, -z) for z, y in reversed(half[1:-1])]
        rings.append(loop)
        mats.append(r["mats"] + list(reversed(r["mats"])))
    n = len(rings[0])
    verts = [v for ring in rings for v in ring]
    faces, face_mats = [], []
    for i in range(len(rings) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            faces.append([a, b, b + n, a + n])
            face_mats.append(mats[i][j])
    faces.append(list(range(n)))
    face_mats.append(data["caps"][0])
    faces.append([(len(rings) - 1) * n + j for j in range(n)])
    face_mats.append(data["caps"][1])
    return C.make("body", verts, faces, face_mats)


def surface_tree(ob):
    me = ob.data
    return C.BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [list(p.vertices) for p in me.polygons])


def outline(tris):
    """扇形三角形 → 外框點（扇心之後的兩點一段）。"""
    return [t[1] for t in tris]


def decal_axis(pts):
    """貼片朝哪個方向貼：高度起伏小的是車頂面（往下打），其他是側面（往內打）。"""
    c = sum((Vector(p) for p in pts), Vector()) / len(pts)
    normal = Vector((0, 0, 0))
    for i in range(len(pts)):
        a, b = Vector(pts[i]) - c, Vector(pts[(i + 1) % len(pts)]) - c
        normal += a.cross(b)
    if normal.length < 1e-6:
        return "y", c
    normal.normalize()
    return ("z" if abs(normal.z) > abs(normal.y) else "y"), c


def inset(pts2, k):
    cx = sum(p[0] for p in pts2) / len(pts2)
    cy = sum(p[1] for p in pts2) / len(pts2)
    return [(cx + (x - cx) * k, cy + (y - cy) * k) for x, y in pts2]


class Car:
    def __init__(self, data):
        self.data = data
        self.low = data["tier"] == "low"
        self.body = shell(data)
        self.tree = surface_tree(self.body)

    def hit_top(self, x, z):
        h = self.tree.ray_cast(Vector((x, 40, z)), Vector((0, -1, 0)))[0]
        return h.y if h else None

    def hit_side(self, x, y, s):
        h = self.tree.ray_cast(Vector((x, y, 40 * s)), Vector((0, 0, -s)))[0]
        return h.z if h else None

    def patch(self, pts2, axis, side, offset_out, offset_in, mat, name, steps=4):
        """順著車身表面的薄片實體：pts2 是外框（車頂用 (x,z)、側面用 (x,y)）。"""
        def surf(u, v, off):
            if axis == "y":
                y = self.hit_top(u, v)
                return (u, (y if y is not None else 8) + off, v)
            z = self.hit_side(u, v, side)
            return (u, v, (z if z is not None else 13 * side) + off * side)

        edge = []
        for i in range(len(pts2)):
            a, b = pts2[i], pts2[(i + 1) % len(pts2)]
            for k in range(steps):
                t = k / steps
                edge.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        cx = sum(p[0] for p in edge) / len(edge)
        cy = sum(p[1] for p in edge) / len(edge)
        levels = [1.0, 0.66, 0.33]
        n = len(edge)
        verts, faces = [], []
        for off in (offset_out, offset_in):
            for k in levels:
                verts += [surf(cx + (u - cx) * k, cy + (v - cy) * k, off) for u, v in edge]
            verts.append(surf(cx, cy, off))
        block = n * len(levels) + 1
        for b in (0, block):
            for lv in range(len(levels) - 1):
                for j in range(n):
                    p, q = b + lv * n + j, b + lv * n + (j + 1) % n
                    faces.append([p, q, q + n, p + n])
            last = b + (len(levels) - 1) * n
            for j in range(n):
                faces.append([last + j, last + (j + 1) % n, b + block - 1])
        for j in range(n):
            k = (j + 1) % n
            faces.append([j, k, block + k, block + j])
        return C.make(name, verts, faces, mat)

    def decal(self, part, order):
        """燈、側進氣口、飾板：車身色以外的一律先挖出凹槽，燈再放一條浮在槽底的燈條。"""
        pts = outline(part["tris"])
        mat = part["mat"]
        axis, c = decal_axis(pts)
        side = 1 if c.z >= 0 else -1
        pts2 = [(p[0], p[2]) if axis == "y" else (p[0], p[1]) for p in pts]
        if self.low:
            if mat in GLOW or mat == CAVITY:
                ob = self.patch(pts2, axis, side, 0.22, -0.1, mat, f"d{order}", steps=1)
                C.apply_boolean(self.body, ob, "UNION")
            return
        if mat in GLOW:
            # 燈條：槽底往上凸，比車身表面略低，外圈留給燈殼
            bar = self.patch(inset(pts2, 0.92), axis, side, -0.08, -0.75, mat, f"l{order}")
            C.apply_boolean(self.body, bar, "UNION")
        elif mat == PAINT:
            # 橫鰭：藏在進氣口裡面，不超出車身表面
            fin = self.patch(pts2, axis, side, -0.12, -1.5, PAINT, f"f{order}")
            C.apply_boolean(self.body, fin, "UNION")
        else:
            depth = 1.1 if mat == CAVITY else 0.55
            cut = self.patch(pts2, axis, side, 0.8, -depth, mat, f"c{order}")
            C.apply_boolean(self.body, cut, "DIFFERENCE")

    def groove(self, pts, order):
        """鈑件縫：細而淺。"""
        if self.low:
            return
        line = [Vector(p) for p in pts]
        vertical = abs(line[-1].y - line[0].y) > abs(line[-1].x - line[0].x)
        side = 1 if line[0].z >= 0 else -1
        rings = []
        for i, p in enumerate(line):
            d = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
            if vertical:
                z = self.hit_side(p.x, p.y, side)
                base = Vector((p.x, p.y, z if z is not None else p.z))
                out = Vector((0, 0, side))
            else:
                y = self.hit_top(p.x, p.z)
                base = Vector((p.x, y if y is not None else p.y, p.z))
                out = Vector((0, 1, 0))
            w = d.cross(out).normalized() * 0.07
            rings.append([base + w + out * 0.4, base - w + out * 0.4, base - w - out * 0.14, base + w - out * 0.14])
        C.apply_boolean(self.body, C.loft_rings(f"g{order}", rings, GAP), "DIFFERENCE")

    def shape(self, part, order):
        """平面外形零件（車頭格柵、車尾燈）：進氣口內面挖進去，燈做燈條，其他凸出。"""
        mat, pts = part["mat"], [tuple(p) for p in part["pts"]]
        d = max(0.3, part["depth"] + part["bevel"] * 2)
        pos, rot = part.get("pos"), part.get("rot")
        if mat == CAVITY:
            if self.low:
                return
            C.apply_boolean(self.body, C.prism(f"s{order}", pts, -2.5, d + 1.6, pos, rot, mat), "DIFFERENCE")
            return
        if self.low and mat not in GLOW and mat != PAINT:
            return
        C.apply_boolean(self.body, C.prism(f"s{order}", pts, 0, d, pos, rot, mat), "UNION")

    def solid(self, part, order):
        t, mat, name = part["type"], part["mat"], f"p{order}"
        if self.low:
            small = t in ("bar", "ring", "ball") or (t == "box" and min(part["size"]) < 0.5) or (t == "cyl" and mat != TAIL)
            if small or (t == "tube" and len(part["secs"]) > 6):
                return None
        if t == "box":
            return C.box(name, part["size"], part["pos"], part.get("rot"), mat)
        if t == "cyl":
            return C.cylinder(name, part["rt"], part["rb"], part["h"], part["pos"], part.get("rot"), mat, 6 if self.low else 18)
        if t == "bar":
            return C.capsule(name, part["a"], part["b"], max(0.22, part["r"]), mat)
        if t == "ring":
            seg, sides = 24, 8
            rings = []
            for i in range(seg + 1):
                a = i / seg * math.tau
                loop = []
                for j in range(sides):
                    b = j / sides * math.tau
                    r = part["r"] + math.cos(b) * max(0.18, part["tube"])
                    loop.append((math.cos(a) * r, math.sin(a) * r, math.sin(b) * max(0.18, part["tube"])))
                rings.append(C.place(loop, part["pos"], part.get("rot")))
            return C.loft_rings(name, rings, mat, cap=False)
        if t in ("tube", "sweepz"):
            seg = 4 if self.low else 12
            rings = []
            for q in part["secs"]:
                x, y, z, a, b = q[:5]
                loop = []
                for j in range(seg):
                    th = j / seg * math.tau
                    if t == "tube":
                        loop.append((x, y + math.sin(th) * max(0.2, b), z + math.cos(th) * max(0.2, a)))
                    else:
                        loop.append((x + math.cos(th) * max(0.2, a), y + math.sin(th) * max(0.2, b), z))
                rings.append(loop)
            return C.loft_rings(name, rings, mat)
        return None

    def build(self):
        parts = list(enumerate(self.data["parts"]))
        # 先接實體，再挖凹槽，最後放燈條
        for i, p in parts:
            if p["type"] in ("box", "cyl", "bar", "ring", "ball", "tube", "sweepz"):
                ob = self.solid(p, i)
                if ob:
                    C.apply_boolean(self.body, ob, "UNION")
        for i, p in parts:
            if p["type"] == "shape":
                self.shape(p, i)
        self.tree = surface_tree(self.body)
        for i, p in parts:
            if p["type"] == "sheet" and p["mat"] not in GLOW:
                self.decal(p, i)
        self.tree = surface_tree(self.body)
        for i, p in parts:
            if p["type"] == "groove":
                self.groove(p["pts"], i)
        for i, p in parts:
            if p["type"] == "sheet" and p["mat"] in GLOW:
                # 沒有燈殼的燈條（例如方向燈）先自己挖一個槽
                if not self.low:
                    pts = outline(p["tris"])
                    axis, c = decal_axis(pts)
                    side = 1 if c.z >= 0 else -1
                    pts2 = [(q[0], q[2]) if axis == "y" else (q[0], q[1]) for q in pts]
                    C.apply_boolean(self.body, self.patch(pts2, axis, side, 0.8, -0.5, SHELL if p["mat"] == TAIL else TRIM, f"h{i}"), "DIFFERENCE")
                self.decal(p, i)
        limit = 1080 if self.low else 25800
        self.limit(limit)
        # 倒角放得下才做；做完超過上限就退回不倒角，避免事後簡化把曲面壓皺
        keep = self.body.data.copy()
        C.finish(self.body, bevel=0 if self.low else 0.09, angle=40)
        if sum(len(p.vertices) - 2 for p in self.body.data.polygons) > limit + 100:
            print("倒角超過面數上限，改用不倒角")
            self.body.data = keep
            C.finish(self.body)
        return self.body

    def limit(self, target):
        """超過面數上限就收掉共面的多餘邊，還是超過才整體簡化（燈的面保留）。"""
        ob = self.body
        bpy.context.view_layer.objects.active = ob
        count = lambda: sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if count() <= target:
            return
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.5), verts=bm.verts, edges=bm.edges, delimit={"MATERIAL"})
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(ob.data)
        bm.free()
        for _ in range(8):
            have = count()
            if have <= target:
                return
            group = ob.vertex_groups.get("free") or ob.vertex_groups.new(name="free")
            lamp = {v for p in ob.data.polygons if p.material_index in GLOW for v in p.vertices}
            group.add([v.index for v in ob.data.vertices if v.index not in lamp], 1.0, "REPLACE")
            mod = ob.modifiers.new("dec", "DECIMATE")
            mod.ratio = max(0.05, target / have * 0.97)
            mod.vertex_group = "free"
            bpy.ops.object.modifier_apply(modifier=mod.name)


def glass_mesh(data):
    pos = data["glass"]
    n = len(pos) // 3
    return {"pos": pos, "nor": data["glassNormal"], "mat": [GLASS] * n, "ao": [255] * n, "wear": [0] * n, "index": list(range(n))}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    src, dst, only = argv[0], argv[1], argv[2:]
    os.makedirs(dst, exist_ok=True)
    for car in only or ["r8", "f458", "f488", "huracan", "nsx"]:
        for tier in ("high", "low"):
            with open(os.path.join(src, f"{car}-{tier}.json"), encoding="utf-8") as f:
                data = json.load(f)
            C.reset()
            body = Car(data).build()
            meshes = {car: C.export([body], rays=14 if tier == "high" else 8, wear_angle=40, wear_low=3.2)}
            if tier == "low":
                meshes[car]["wear"] = [0] * len(meshes[car]["mat"])  # 粗網格每個頂點都算凸邊，磨損會變成滿車雜點
            if tier == "high":
                meshes[f"{car}-glass"] = glass_mesh(data)
                bpy.ops.wm.save_as_mainfile(filepath=os.path.join(dst, f"{car}.blend"))
            C.save(os.path.join(dst, f"{car}-{tier}.mesh.json"), meshes)
            print(f"完成 {car} {tier}：{len(meshes[car]['index']) // 3} 面")


main()
