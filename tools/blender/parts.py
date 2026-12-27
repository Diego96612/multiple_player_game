"""六種一體鍛造輪圈、六種鑄鐵鑄鋁引擎。

用法：blender -b --factory-startup --python tools/blender/parts.py -- <dump 資料夾> <輸出資料夾>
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

PAINT, BRUSHED, CAST, POLISHED, TITANIUM = range(5)
CARBON, SHELL = 6, 15
WHEEL_R = 4.55
RIM_LIMIT = 2700
ENGINE_LIMIT = 6000


def revolve_z(name, profile, mat, seg=28):
    """斷面 [(半徑, z)…]（封閉）繞 z 軸轉一圈。"""
    rings = [[(math.cos(i / seg * math.tau) * r, math.sin(i / seg * math.tau) * r, z) for r, z in profile] for i in range(seg)]
    n = len(profile)
    verts = [v for ring in rings for v in ring]
    faces = []
    for i in range(seg):
        k = (i + 1) % seg
        for j in range(n):
            a, b = j, (j + 1) % n
            faces.append([i * n + a, k * n + a, k * n + b, i * n + b])
    return C.make(name, verts, faces, mat)


def spoke(name, pts, mat):
    """一支輻條：pts 每點 (半徑, 角度, z, 寬, 厚)，斷面是切角矩形。"""
    xyz = [Vector((math.cos(a) * r, math.sin(a) * r, z)) for r, a, z, _, _ in pts]
    rings = []
    for i, (_, _, _, w, t) in enumerate(pts):
        d = xyz[min(i + 1, len(pts) - 1)] - xyz[max(i - 1, 0)]
        u = Vector((-d.y, d.x, 0)).normalized()
        v = Vector((0, 0, 1))
        sec = [(0.5, 0.15), (0.28, 0.5), (-0.28, 0.5), (-0.5, 0.15), (-0.5, -0.5), (0.5, -0.5)]
        rings.append([xyz[i] + u * (w * a) + v * (t * b) for a, b in sec])
    return C.loft_rings(name, rings, mat)


def radial(a, r0, r1, z0, z1, w, t, twist=0.0, steps=3):
    out = []
    for i in range(steps + 1):
        f = i / steps
        out.append((r0 + (r1 - r0) * f, a + twist * f, z0 + (z1 - z0) * f ** 1.5, w[0] + (w[1] - w[0]) * f, t[0] + (t[1] - t[0]) * f))
    return out


def rim(kind, t):
    """輪圈：桶身、外唇、輻條、輪轂和螺絲融成一塊鍛鋁。外側朝 +z。"""
    C.reset()
    r, h = WHEEL_R * t["rim"], t["w"] / 2
    deep = 2.3 if t["spoke"] == "dish" else 0
    lip_mat = {"aero": TITANIUM, "lock": PAINT}.get(t["spoke"], POLISHED)
    body = revolve_z("lip", [(r + 0.12, h - 1.5), (r + 0.3, h - 0.7), (r + 0.15, h - 0.2), (r - 0.35, h - 0.1), (r - 0.7, h - 0.45), (r - 0.7, h - 1.5)], lip_mat)
    add = lambda ob: C.apply_boolean(body, ob, "UNION")
    add(revolve_z("barrel", [(r - 0.1, h - 1.1), (r - 0.1, -h + 0.9), (r - 0.55, -h + 0.9), (r - 0.55, h - 1.1)], BRUSHED))
    rt = r - 0.35
    zt = h - (deep + 0.2 if deep else 0.95)
    kindname = t["spoke"]
    hub_z, size, bolts, bolt = h - 1.5, 1.9, 5, 1.2
    spokes = []
    if kindname == "y":
        hub_z = h - 1.7
        for i in range(5):
            a = i / 5 * math.tau
            spokes.append(radial(a, 1.2, 2.8, hub_z, hub_z + 0.5, (1.9, 1.3), (1.1, 0.9), steps=1))
            spokes += [radial(a, 2.4, rt, hub_z + 0.45, zt, (1.0, 0.75), (0.8, 0.65), s * 0.2, 2) for s in (-1, 1)]
    elif kindname == "lock":
        hub_z, bolts = h - 1.6, 0
        spokes = [radial(i / 5 * math.tau, 1.2, rt, hub_z, zt, (2.0, 2.3), (1.2, 0.9), steps=2) for i in range(5)]
    elif kindname == "aero":
        hub_z, size, bolts = h - 1.25, 1.5, 0
        for i in range(12):
            a = i / 12 * math.tau
            spokes.append([(1.2 + (rt - 1.2) * f, a + 0.95 * f ** 0.9, h - 1.3 + 0.35 * math.sin(f * 2.2) - 0.1 * f, 0.4 * (1.2 + (rt - 1.2) * f) + 0.05, 0.42) for f in (0, 1 / 3, 2 / 3, 1)])
    elif kindname == "cross":
        size, bolt = 1.7, 1.1
        spokes = [radial(i / 5 * math.tau, 1.3, rt, hub_z, zt, (0.85, 0.65), (0.6, 0.5), s * 0.9, 3) for i in range(5) for s in (-1, 1)]
    elif kindname == "six":
        bolts, bolt = 6, 1.25
        spokes = [radial(i / 6 * math.tau, 1.2, rt, hub_z, zt, (2.3, 2.7), (1.5, 1.1), steps=2) for i in range(6)]
    else:
        hub_z, bolt = zt - 0.1, 1.15
        spokes = [radial(i / 8 * math.tau, 1.2, rt, hub_z, zt + 0.4, (1.6, 1.3), (1.0, 0.7), steps=2) for i in range(8)]
    add(revolve_z("hub", [(0.05, hub_z - 0.7), (size + 0.3, hub_z - 0.7), (size + 0.3, hub_z + 0.2), (size, hub_z + 0.65), (size * 0.5, hub_z + 0.5), (0.05, hub_z + 0.5)], PAINT, 18))
    for i, s in enumerate(spokes):
        add(spoke(f"s{i}", s, PAINT))
    for i in range(bolts):
        a = i / bolts * math.tau + math.pi / 2
        add(C.cylinder(f"b{i}", 0.2, 0.34, 0.55, (math.cos(a) * bolt, math.sin(a) * bolt, hub_z + 0.65), (math.pi / 2, 0, 0), POLISHED, 6))
    if kindname == "lock":
        add(C.cylinder("nut", 1.0, 1.35, 1.0, (0, 0, hub_z + 0.9), (math.pi / 2, 0, 0), SHELL, 6))
    add(C.cylinder("cap", 0.45, 0.7, 0.6, (0, 0, hub_z + 0.65), (math.pi / 2, 0, 0), POLISHED, 10))
    if kindname == "six":
        for i in range(9):
            a = (i + 0.5) / 9 * math.tau
            add(C.cylinder(f"r{i}", 0.16, 0.26, 0.4, (math.cos(a) * (r - 0.4), math.sin(a) * (r - 0.4), h - 0.1), (math.pi / 2, 0, 0), BRUSHED, 6))
    return finish_within(body, [], RIM_LIMIT, 0.09)


def soup(name, part):
    """三角形湯 → 焊接成網格（開口的喇叭口不補洞）。"""
    pos = part["pos"]
    verts = [pos[i:i + 3] for i in range(0, len(pos), 3)]
    ob = C.make(name, verts, [[i, i + 1, i + 2] for i in range(0, len(verts), 3)], part["mat"])
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def manifold(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    ok = len(bm.faces) > 3 and all(e.is_manifold for e in bm.edges)
    bm.free()
    return ok


def engine(parts):
    """引擎：零件融成一塊鑄件；開口的薄件（喇叭口內側）保留原樣。"""
    C.reset()
    body, loose = None, []
    for i, p in enumerate(parts):
        t, mat, name = p["type"], p["mat"], f"e{i}"
        if t == "box":
            ob = C.box(name, p["size"], p["pos"], p.get("rot"), mat)
        elif t == "cyl":
            ob = C.cylinder(name, p["rt"], p["rb"], p["h"], p["pos"], p.get("rot"), mat, min(12, p.get("seg") or 10))
        elif t == "bar":
            ob = C.capsule(name, p["a"], p["b"], max(0.16, p["r"]), mat, 6)
        elif t == "soup":
            ob = soup(name, p)
        else:
            continue
        if not manifold(ob):
            loose.append(ob)
        elif body is None:
            body = ob
        else:
            C.apply_boolean(body, ob, "UNION")
    return finish_within(body, loose, ENGINE_LIMIT, 0.07)


def count(obs):
    return sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons)


def finish_within(body, loose, limit, bevel):
    """倒角放得下才做；還是超過就簡化後再算法線。"""
    obs = [body] + loose
    if count(obs) > limit:
        bpy.context.view_layer.objects.active = body
        ratio = max(0.2, (limit - count(loose)) / count([body]))
        mod = body.modifiers.new("dec", "DECIMATE")
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)
    keep = body.data.copy()
    C.finish(body, bevel=bevel, angle=40)
    for ob in loose:
        C.finish(ob)
    if count(obs) > limit:
        body.data = keep
        C.finish(body)
    return obs


def main():
    src, dst = sys.argv[sys.argv.index("--") + 1:][:2]
    with open(os.path.join(src, "parts.json"), encoding="utf-8") as f:
        data = json.load(f)
    meshes = {}
    for kind, t in data["tyres"].items():
        obs = rim(kind, t)
        meshes[f"rim-{kind}"] = C.export(obs, rays=8)
        meshes[f"rim-{kind}"]["wear"] = [0] * len(meshes[f"rim-{kind}"]["mat"])  # 小面上的磨損會變成斑點
        print(f"完成 輪圈 {kind}：{len(meshes[f'rim-{kind}']['index']) // 3} 面")
    for kind, parts in data["engines"].items():
        obs = engine(parts)
        meshes[f"eng-{kind}"] = C.export(obs, rays=10)
        print(f"完成 引擎 {kind}：{len(meshes[f'eng-{kind}']['index']) // 3} 面")
    C.save(os.path.join(dst, "parts-high.mesh.json"), meshes)


main()
