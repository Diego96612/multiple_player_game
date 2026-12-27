"""立體字：不用字型，照 strokes.py 的筆畫一筆一筆在 Blender 裡做出來。

三種筆法：kai 毛筆（起筆重、撇收尖、捺放寬）、song 刻字（橫細直粗、橫畫收筆有角）、hei 等寬圓頭。
tube > 0 時改成沿筆畫走的霓虹燈管。
"""
import math

import bpy
from mathutils import Vector

import common as c
from scene_common import add
from strokes import strokes

TAU = math.tau
LATIN = set("TURBOS")


def _smooth(pts):
    """轉角平緩的地方磨圓；直角和勾保留。"""
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, d = pts[i - 1], pts[i], pts[i + 1]
        u, v = (b[0] - a[0], b[1] - a[1]), (d[0] - b[0], d[1] - b[1])
        cos = (u[0] * v[0] + u[1] * v[1]) / (math.hypot(*u) * math.hypot(*v) or 1)
        if cos > 0.55:
            out += [(b[0] - u[0] * 0.3, b[1] - u[1] * 0.3), (b[0] - u[0] * 0.08 + v[0] * 0.08, b[1] - u[1] * 0.08 + v[1] * 0.08), (b[0] + v[0] * 0.3, b[1] + v[1] * 0.3)]
        else:
            out.append(b)
    return out + [pts[-1]]


def _widths(pts, style, w):
    """每個點的筆寬。"""
    n = len(pts)
    if style != "kai":
        return [w] * n
    dx, dy = pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1]
    out = [w] * n
    out[0] = w * 1.15
    if dy < 0 and dx < 0 and abs(dy) > abs(dx) * 0.35:  # 撇：收尖（座標 y 向上）
        out[-1], out[-2] = w * 0.3, w * 0.85 if n > 2 else out[-2]
    elif dy < 0 < dx and abs(dy) > abs(dx) * 0.35:  # 捺、點：收筆放寬
        out[-1] = w * 1.45
        out[0] = w * 0.75
    else:
        out[-1] = w * 1.1
    return out


def text(body, style, width, height, pos, turn, color, depth=0.6, tube=0.0, key="painted", spacing=1.12):
    """一行字置中放在 pos，放進 width×height 的框；turn 是字面朝向（繞 y 軸，0 朝 +z）。"""
    sizes = [0.55 if ch == " " or ch == "\u3000" else 0.68 if ch in LATIN else 1.0 for ch in body]
    cell = min(height, width / (sum(sizes) * spacing))
    cs, sn = math.cos(turn), math.sin(turn)

    def world(x, y, z):
        return (pos[0] + x * cs + z * sn, pos[1] + y, pos[2] - x * sn + z * cs)

    verts, faces, layer = [], [], 0

    def prism(poly, z0, z1):
        """平面多邊形擠成柱體（面朝外）；背面貼著牌子看不到，不做。"""
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))
        if area < 0:
            poly = poly[::-1]
        n, base = len(poly), len(verts)
        verts.extend((x_, y_, z0) for x_, y_ in poly)
        verts.extend((x_, y_, z1) for x_, y_ in poly)
        faces.append([base + n + i for i in range(n)])
        for i in range(n):
            j = (i + 1) % n
            faces.append([base + i, base + j, base + n + j, base + n + i])

    def tube_piece(a, b, r):
        """霓虹燈管的一段：五角形斷面，兩端收尖。"""
        d = Vector((b[0] - a[0], b[1] - a[1], 0))
        if d.length < 1e-4:
            return
        d.normalize()
        side, up = Vector((-d.y, d.x, 0)), Vector((0, 0, 1))
        base = len(verts)
        for end, out in ((a, -1), (b, 1)):
            p = Vector((end[0], end[1], 0))
            for i in range(5):
                t = i / 5 * TAU
                verts.append(tuple(p + (side * math.cos(t) + up * math.sin(t)) * r))
            verts.append(tuple(p + d * out * r))
        for i in range(5):
            j = (i + 1) % 5
            faces.append([base + i, base + j, base + 6 + j, base + 6 + i])
            faces.append([base + j, base + i, base + 5])
            faces.append([base + 6 + i, base + 6 + j, base + 11])

    x = -sum(sizes) * cell * spacing / 2
    for ch, k in zip(body, sizes):
        advance = k * cell * spacing
        if ch.strip():
            lines = strokes(ch)
            ox = x + (advance - k * cell) / 2
            # 筆畫多的字寫細一點，才不會糊成一團
            busy = sum(len(s) - 1 for s in lines)
            w = cell * (0.105 if busy <= 8 else 0.09 if busy <= 16 else 0.074 if busy <= 26 else 0.062)
            thin = tube * (1.0 if busy <= 8 else 0.85 if busy <= 16 else 0.68 if busy <= 26 else 0.55)
            for line in lines:
                pts = _smooth([(ox + px * k * cell, cell / 2 - py * cell) for px, py in line])
                if tube:
                    for a, b in zip(pts, pts[1:]):
                        tube_piece(a, b, thin)
                    continue
                widths = _widths(pts, style, w)
                for i, (a, b) in enumerate(zip(pts, pts[1:])):
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    length = math.hypot(dx, dy)
                    if length < 1e-4:
                        continue
                    wa, wb = widths[i], widths[i + 1]
                    if style == "song":
                        flat = abs(dy) < abs(dx) * 0.3
                        wa = wb = w * (0.62 if flat else 1.3 if abs(dx) < abs(dy) * 0.3 else 1.0)
                    nx, ny = -dy / length, dx / length
                    layer += 1
                    z = depth / 2 + (layer % 40) * 0.004  # 重疊處前後略錯開，避免閃爍
                    quad = [(a[0] + nx * wa / 2, a[1] + ny * wa / 2), (b[0] + nx * wb / 2, b[1] + ny * wb / 2), (b[0] - nx * wb / 2, b[1] - ny * wb / 2), (a[0] - nx * wa / 2, a[1] - ny * wa / 2)]
                    prism(quad, -depth / 2, z)
                    if style == "song" and abs(dy) < abs(dx) * 0.3 and i == len(pts) - 2:  # 橫畫收筆的三角
                        tri = [(b[0] - w * 1.25, b[1] + wb / 2), (b[0] - w * 0.3, b[1] + w * 1.25), (b[0] + w * 0.35, b[1] + wb / 2)]
                        prism(tri, -depth / 2, z + 0.01)
                if style != "song":
                    for i, (px, py) in enumerate(pts):
                        r = widths[i] / 2
                        ring = [(px + math.cos(j / 8 * TAU) * r, py + math.sin(j / 8 * TAU) * r) for j in range(8)]
                        prism(ring, -depth / 2, depth / 2 - 0.01)
        x += advance
    mesh = bpy.data.meshes.new("glyphs")
    mesh.from_pydata([world(*v) for v in verts], [], faces)
    for m in c.materials():
        mesh.materials.append(m)
    ob = bpy.data.objects.new("glyphs", mesh)
    bpy.context.scene.collection.objects.link(ob)
    return add(key, color, ob)
