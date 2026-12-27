"""Blender 建模共用工具：基本形狀、布林、法線與環境遮蔽、輸出網格資料。

座標沿用遊戲的系統（車頭朝 +x、y 向上、z 向右），在 Blender 裡不轉軸，輸出時不用換算。
"""
import json
import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

MAT_COUNT = 18
_materials = []


def materials():
    """每個材質編號一個材質槽，布林運算後面的編號才會跟著走。"""
    if not _materials:
        for i in range(MAT_COUNT):
            _materials.append(bpy.data.materials.new(f"m{i:02d}"))
    return _materials


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _materials.clear()


def make(name, verts, faces, mats):
    """由頂點與面建立物件；法線統一朝外。mats 是單一編號或每面一個。"""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for i, f in enumerate(faces):
        try:
            face = bm.faces.new([vs[j] for j in f])
        except ValueError:
            continue
        face.material_index = mats if isinstance(mats, int) else mats[i]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.02)
    bmesh.ops.dissolve_degenerate(bm, dist=0.01, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in materials():
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def rot_matrix(rot):
    """three.js 的 XYZ 尤拉角。"""
    if not rot:
        return Matrix.Identity(3)
    rx, ry, rz = rot
    return Matrix.Rotation(rx, 3, "X") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rz, 3, "Z")


def place(verts, pos, rot):
    m = rot_matrix(rot)
    p = Vector(pos or (0, 0, 0))
    return [m @ Vector(v) + p for v in verts]


def loft_rings(name, rings, mat, cap=True):
    """一串同點數的封閉環放樣成實體。"""
    n = len(rings[0])
    verts = [v for r in rings for v in r]
    faces = []
    for i in range(len(rings) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            faces.append([a, b, b + n, a + n])
    if cap:
        faces.append(list(range(n)))
        faces.append([(len(rings) - 1) * n + j for j in range(n)])
    return make(name, verts, faces, mat)


def prism(name, pts, z0, z1, pos, rot, mat):
    """平面外形 [[u, v]…] 沿本地 z 擠出。"""
    a = place([(u, v, z0) for u, v in pts], pos, rot)
    b = place([(u, v, z1) for u, v in pts], pos, rot)
    return loft_rings(name, [a, b], mat)


def box(name, size, pos, rot, mat):
    x, y, z = (max(0.2, s) / 2 for s in size)
    return prism(name, [(-x, -y), (x, -y), (x, y), (-x, y)], -z, z, pos, rot, mat)


def cylinder(name, rt, rb, h, pos, rot, mat, seg=16):
    def ring(r, y):
        return place([(math.cos(i / seg * math.tau) * r, y, math.sin(i / seg * math.tau) * r) for i in range(seg)], (0, 0, 0), None)

    rings = [place(ring(max(0.15, rb), -h / 2), pos, rot), place(ring(max(0.15, rt), h / 2), pos, rot)]
    return loft_rings(name, rings, mat)


def capsule(name, a, b, r, mat, seg=8):
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    ring = lambda c, k: [c + (u * math.cos(i / seg * math.tau) + v * math.sin(i / seg * math.tau)) * k for i in range(seg)]
    return loft_rings(name, [ring(a - d * r * 0.7, r * 0.5), ring(a, r), ring(b, r), ring(b + d * r * 0.7, r * 0.5)], mat)


def apply_boolean(target, tool, op):
    """布林運算：先用 MANIFOLD（封閉網格最穩），失敗再用 EXACT，都失敗就保留原本的網格。"""
    before = target.data.copy()
    bpy.context.view_layer.objects.active = target
    ok = False
    for solver in ("MANIFOLD", "EXACT"):
        mod = target.modifiers.new("b", "BOOLEAN")
        mod.operation = op
        mod.object = tool
        mod.solver = solver
        if solver == "EXACT":
            mod.use_self = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        ok = len(target.data.polygons) > len(before.polygons) * 0.8
        if ok:
            break
        target.data = before.copy()
    if not ok:
        print("布林失敗", op, tool.name)
    bpy.data.meshes.remove(before)
    bpy.data.objects.remove(tool)
    return ok


def finish(ob, bevel=0.0, angle=35.0, sharp=42.0):
    """倒角、銳邊、面積加權法線、三角化。"""
    view = bpy.context.view_layer
    view.objects.active = ob
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    if bevel > 0:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(angle)
        mod.use_clamp_overlap = True
        mod.harden_normals = False
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.normal_update()
    for e in bm.edges:
        if len(e.link_faces) == 2:
            a, b = e.link_faces
            e.smooth = a.material_index == b.material_index and e.calc_face_angle(0) < math.radians(sharp)
    bm.to_mesh(ob.data)
    bm.free()
    mod = ob.modifiers.new("wn", "WEIGHTED_NORMAL")
    mod.keep_sharp = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    mod = ob.modifiers.new("tri", "TRIANGULATE")
    mod.keep_custom_normals = True
    bpy.ops.object.modifier_apply(modifier=mod.name)


def export(obs, rays=14, extra_occluders=(), wear_angle=28.0, wear_low=None):
    """一個或多個物件合成一份網格資料：位置、法線、材質、遮蔽、磨損、索引。

    磨損只記在夠銳利的凸稜上（wear_angle 度以上）；wear_low 是車身的高度上限，
    比它低的凸稜（側裙下緣）和進氣口下緣即使沒那麼銳利也算，磨損值依稜線角度漸強。
    """
    verts, tris = [], []
    for ob in list(obs) + list(extra_occluders):
        base = len(verts)
        verts.extend(v.co.copy() for v in ob.data.vertices)
        tris.extend([base + i for i in p.vertices] for p in ob.data.polygons)
    bvh = BVHTree.FromPolygons(verts, tris)
    rnd = random.Random(7)
    dirs = []
    while len(dirs) < 64:
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < d.length <= 1:
            dirs.append(d.normalized())
    ao_cache = {}

    def occlusion(co, n):
        key = (round(co.x, 1), round(co.y, 1), round(co.z, 1), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if key not in ao_cache:
            hit = total = 0
            for d in dirs:
                k = d.dot(n)
                if k < 0.2:
                    continue
                total += 1
                if bvh.ray_cast(co + n * 0.06, d, 3.5)[0] is not None:
                    hit += 1
                if total >= rays:
                    break
            ao_cache[key] = int(255 * (1 - 0.65 * hit / max(1, total)))
        return ao_cache[key]

    pos, nor, mat, ao, wear, index, seen = [], [], [], [], [], [], {}
    for ob in obs:
        me = ob.data
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        convex = {}
        for e in bm.edges:
            if len(e.link_faces) != 2 or not e.is_convex:
                continue
            ang = math.degrees(e.calc_face_angle(0))
            limit = wear_angle
            if wear_low is not None:
                low = all(v.co.y < wear_low for v in e.verts)
                intake = any(f.material_index == 14 for f in e.link_faces) and any(f.normal.y > 0.5 for f in e.link_faces)
                if low or intake:
                    limit = min(limit, 30.0)
            if ang > limit:
                k = min(1.0, 0.45 + 0.55 * (ang - limit) / 35.0)
                for v in e.verts:
                    convex[v.index] = max(convex.get(v.index, 0), k)
        bm.free()
        normals = me.corner_normals
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                n = Vector(normals[li].vector)
                key = (ob.name, vi, poly.material_index, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                i = seen.get(key)
                if i is None:
                    i = seen[key] = len(mat)
                    pos.extend(round(c, 4) for c in co)
                    nor.extend(round(c, 4) for c in n)
                    mat.append(poly.material_index)
                    ao.append(occlusion(co, n))
                    wear.append(int(255 * convex.get(vi, 0)))
                index.append(i)
    return {"pos": pos, "nor": nor, "mat": mat, "ao": ao, "wear": wear, "index": index}


def save(path, meshes):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(meshes, f, separators=(",", ":"))
