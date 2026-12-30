"""道具改版的 Q 版模型：六種道具、能量晶片、道具箱，打包成 models/items.bin。

單位和遊戲一致（y 向上，車長約 56、車寬約 30），前方是 +x。每個零件有精細版與手機版（名稱加 -low），
手機版輪廓、顏色和精細版一樣，只是段數少、少了鉚釘這類小零件。
外形一律用放樣、旋轉輪廓與掃掠曲面做，不疊基本形狀；造型全部原創。

零件（名稱｜大小｜原點｜朝向）：
- item-rocket 渦輪火箭｜長 26（x −13.7～12.5）、機身直徑約 13，含尾翼 y、z 各 ±7.2｜機身軸心的中點（重心）｜鼻錐朝 +x，噴口朝 −x，左右舷窗朝 ±z
- item-magnet 磁力繩｜高 20（y 0～20）、長約 32（x −16.9～14.8）、厚 6｜U 形彎的圓心正下方再往前 6 的地面｜U 形開口與兩個銀色磁極朝 +x，繩圈握把在 −x
- item-turtle 烏龜殼｜長 20（x）、寬 17（z）、高約 8.5｜底部中心（腹甲貼地）｜頸盾（前緣中央那片緣盾）朝 +x
- item-drum 震波鼓｜鼓身直徑約 22（含兩側吊環 z ±13.5）、高 14.1｜底部中心｜鼓面朝 +y，兩側吊環在 ±z
- item-drumsticks 鼓棒兩支｜各長約 15.7（y 14～17）｜和 item-drum 同一個座標（交叉擱在鼓面上），疊上去就是放好的樣子｜棒頭朝 +x
- item-banana 香蕉皮｜直徑約 26、高約 10｜底部中心｜四瓣朝斜向攤開，蒂頭朝 +y
- item-shield 護盾泡泡（手拿的泡泡瓶加泡泡圈）｜高約 20｜底部中心（瓶底）｜泡泡圈朝 +x 吹
- item-coin 能量晶片｜直徑 17、厚 2.5｜中心｜直立，正反兩面朝 ±z，各有一個立體 $
- item-box 道具箱的玻璃體（圓角正方體，手機版是直角）｜邊長 24.8｜中心｜材質鍵 glass，要用高透明度材質
- item-box-trim 道具箱的圓角細邊框與六面問號（黑框是封閉實體，從玻璃裡看過去也完整）｜外緣約 26.6｜中心（和 item-box 疊在一起）｜每面的問號從外面看都是正的，上下兩面的問號頂端朝 +x
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
import common as c  # noqa: E402

TAU = math.tau


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if sc.LITE else hi


# ---------- 共用工具 ----------
def mk(name, verts, faces, hint=None, orient=None):
    """自己建網格：封閉的交給 Blender 統一法線，開放曲面用 hint(位置) 給的方向決定正面。"""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        try:
            bm.faces.new([vs[j] for j in f])
        except ValueError:
            continue
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.003)
    bm.normal_update()
    if orient is not None:
        # 面的方向一致，只看整體：加權後和 orient 反向就全部翻面
        if sum(f.normal.dot(orient) * f.calc_area() for f in bm.faces) < 0:
            bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    elif hint is None:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    else:
        for f in bm.faces:
            if f.normal.dot(hint(f.calc_center_median())) < 0:
                f.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def basis(d):
    d = Vector(d).normalized()
    u = d.orthogonal().normalized()
    return d, u, d.cross(u)


def lathe(key, color, prof, origin=(0, 0, 0), axis=(0, 1, 0), seg=16, phase=0.0, u_ref=None):
    """旋轉輪廓：prof 是 [(半徑, 沿軸距離)…]，繞 axis 一圈。"""
    d, u, v = basis(axis)
    if u_ref is not None:
        u = (Vector(u_ref) - d * Vector(u_ref).dot(d)).normalized()
        v = d.cross(u)
    o = Vector(origin)
    rings = []
    for r, h in prof:
        rings.append([o + d * h + (u * math.cos(phase + i / seg * TAU) + v * math.sin(phase + i / seg * TAU)) * max(r, 0.004) for i in range(seg)])
    return sc.add(key, color, c.loft_rings("l", rings, 0))


def catmull(pts, per):
    """折線控制點 → 平滑曲線（Catmull-Rom），每段 per 點。"""
    pts = [Vector(p) for p in pts]
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2 = pts[max(i - 1, 0)], pts[i], pts[i + 1]
        p3 = pts[min(i + 2, len(pts) - 1)]
        for k in range(per):
            t = k / per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return out


def sweep(key, color, path, section, normal, cap=True):
    """沿平面曲線掃掠斷面：section(i) 回傳 [(橫向, 沿 normal)…]；normal 是曲線所在平面的法向。"""
    path = [Vector(p) for p in path]
    B = Vector(normal).normalized()
    rings = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        n = B.cross(t).normalized()
        rings.append([p + n * a + B * b for a, b in section(i)])
    return sc.add(key, color, c.loft_rings("s", rings, 0, cap))


def relief(key, color, path, section, normal):
    """貼在平面上的浮雕筆畫：斷面是開口朝下的折線（埋進底面的那一邊不做面），兩端封口。"""
    path = [Vector(p) for p in path]
    B = Vector(normal).normalized()
    m = len(section)
    verts, faces = [], []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        n = B.cross(t).normalized()
        verts.extend(p + n * a + B * b for a, b in section)
    for i in range(len(path) - 1):
        for j in range(m - 1):
            a = i * m + j
            faces.append([a, a + 1, a + m + 1, a + m])
    faces.append(list(range(m)))
    faces.append([(len(path) - 1) * m + j for j in range(m)][::-1])
    return sc.add(key, color, mk("relief", verts, faces, orient=B))


def torus(key, color, center, axis, R, r, seg, tube, radius=None, u_ref=None):
    """圈環；radius(主角, 管角) 可以讓管徑起伏（繩子的股紋）。"""
    d, u, v = basis(axis)
    if u_ref is not None:
        u = (Vector(u_ref) - d * Vector(u_ref).dot(d)).normalized()
        v = d.cross(u)
    o = Vector(center)
    verts, faces = [], []
    for i in range(seg):
        a = i / seg * TAU
        radial = u * math.cos(a) + v * math.sin(a)
        for j in range(tube):
            b = j / tube * TAU
            rr = radius(a, b) if radius else r
            verts.append(o + radial * (R + math.cos(b) * rr) + d * math.sin(b) * rr)
    for i in range(seg):
        for j in range(tube):
            a, b = i * tube + j, i * tube + (j + 1) % tube
            a2, b2 = ((i + 1) % seg) * tube + j, ((i + 1) % seg) * tube + (j + 1) % tube
            faces.append([a, b, b2, a2])
    return sc.add(key, color, mk("t", verts, faces))


def dome(key, color, at, normal, r, h, seg, sink=0.25):
    """嵌在曲面上的小圓頂（鉚釘、鼓釘）。"""
    return lathe(key, color, [(r, -sink), (r, 0), (r * 0.7, h * 0.75), (0.004, h)], at, normal, seg)


def interp(prof, y):
    """[(半徑, 高度)…] 依高度插值半徑。"""
    for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
        if y0 <= y <= y1:
            return r0 + (r1 - r0) * (y - y0) / max(1e-6, y1 - y0)
    return prof[-1][0]


# ---------- 渦輪火箭 ----------
def rocket():
    seg = Q(24, 8)
    X = (1, 0, 0)
    RED, CREAM, SILVER, DARK = 0xD9412B, 0xF6C445, 0xD7DCE2, 0x4A4E56
    # 機身：圓胖的紅色主體（輪廓是 [半徑, x]）
    body = [(3.4, -10.6), (4.9, -10.3), (5.8, -9.3), (6.4, -7.4), (6.7, -4.4), (6.7, -0.6), (6.4, 2.8), (5.8, 5.4)]
    lathe("painted", RED, body if not sc.LITE else body[::2] + [body[-1]], (0, 0, 0), X, seg)
    # 鼻錐：奶油黃，接縫藏在飾條下
    nose = [(5.95, 4.9), (5.7, 6.4), (4.9, 8.2), (3.7, 9.9), (2.3, 11.2), (1.1, 12.1), (0.004, 12.5)]
    lathe("painted", CREAM, nose if not sc.LITE else nose[::2], (0, 0, 0), X, seg)
    # 兩道銀色飾條與中段白色腰帶
    for x0 in (4.75, -10.15):
        r = 6.0 if x0 > 0 else 5.55  # 飾條所在處的機身半徑
        lathe("metal", SILVER, [(r - 0.3, x0 - 0.1), (r + 0.38, x0), (r + 0.48, x0 + 0.4), (r + 0.38, x0 + 0.8), (r - 0.3, x0 + 0.9)], (0, 0, 0), X, seg)
        if not sc.LITE:
            for i in range(8):
                a = (i + 0.5) / 8 * TAU
                n = Vector((0, math.cos(a), math.sin(a)))
                dome("metal", 0xEEF1F4, Vector((x0 + 0.4, 0, 0)) + n * (r + 0.46), n, 0.32, 0.26, 6, 0.1)
    lathe("painted", 0xFAF4E8, [(6.55, -3.0), (6.85, -2.85), (6.85, -1.35), (6.55, -1.2)], (0, 0, 0), X, seg)
    # 噴口：鐘形，內壁看得到，最裡面是橘色火光
    bell = [(3.6, -9.6), (3.15, -10.9), (3.5, -12.2), (4.3, -13.4), (4.35, -13.7), (3.85, -13.6), (2.95, -12.3), (2.45, -11.2), (0.004, -11.0)]
    lathe("metal", DARK, bell, (0, 0, 0), X, seg)
    lathe("glow", 0xFF8A2A, [(2.5, -11.15), (1.6, -11.6), (0.004, -11.85)], (0, 0, 0), X, seg)
    # 四片後掠尾翼（X 形）：翼型斷面沿翼展放樣，翼尖收圓
    span = Q([4.4, 6.0, 7.6, 8.9, 9.5], [4.4, 7.4, 9.5])
    for k in range(4):
        a = (k + 0.5) / 4 * TAU
        rad = Vector((0, math.cos(a), math.sin(a)))
        tan = Vector((0, -math.sin(a), math.cos(a)))
        rings = []
        for s in span:
            f = (s - 4.4) / 5.1
            le, te = -4.6 - 4.2 * f, -10.4 - 2.6 * f ** 1.3
            if s == span[-1]:
                le, te = le - 0.8, te + 0.9
            th = 1.05 * (1 - 0.55 * f) * (0.55 if s == span[-1] else 1)
            mid, half = (le + te) / 2, (le - te) / 2
            m = Q(10, 6)
            ring = []
            for j in range(m):
                q = j / m * TAU
                x = mid + math.cos(q) * half
                w = math.sin(q) * th * (0.55 + 0.45 * (1 - (math.cos(q) * 0.5 + 0.5)))  # 前緣厚、後緣薄
                ring.append(rad * s + tan * w + Vector((x, 0, 0)))
            rings.append(ring)
        sc.add("painted", CREAM, c.loft_rings("fin", rings, 0))
    # 左右舷窗：銀框加藍色玻璃圓頂
    for side in (1, -1):
        n = Vector((0, 0.18, side)).normalized()
        at = n * 6.55 + Vector((-0.6, 0, 0))
        lathe("metal", SILVER, [(1.5, -0.6), (1.95, -0.1), (1.95, 0.25), (1.6, 0.42), (1.3, 0.3)] if not sc.LITE else [(1.95, -0.6), (1.95, 0.3), (1.3, 0.3)], at, n, Q(16, 8))
        lathe("glass", 0x7FC8F0, [(1.42, 0.2), (1.2, 0.45), (0.65, 0.6), (0.004, 0.64)], at, n, Q(16, 8))


# ---------- 磁力繩 ----------
def magnet():
    AX = 6.0  # U 形彎的圓心 x
    RED, SILVER, ROPE = 0xD8352A, 0xDCE1E6, 0xC9A26A
    R0, cy = 7.45, 10.0
    m = Q(14, 8)

    def squircle(hw, hd, k=1.0):
        out = []
        for j in range(m):
            q = j / m * TAU
            cq, sq = math.cos(q), math.sin(q)
            out.append((hw * k * math.copysign(abs(cq) ** 0.6, cq), hd * k * math.copysign(abs(sq) ** 0.6, sq)))
        return out

    # 紅色 U 形：上腿 → 半圓 → 下腿
    arc = [(AX + math.cos(a) * R0, cy + math.sin(a) * R0, 0) for a in [math.pi / 2 + i / Q(16, 6) * math.pi for i in range(Q(16, 6) + 1)]]
    legs = Q(3, 2)
    top = [(AX + 5.6 - i / legs * 5.6, cy + R0, 0) for i in range(legs)]
    bot = [(AX + (i + 1) / legs * 5.6, cy - R0, 0) for i in range(legs)]
    path = top + arc + bot
    sec = squircle(2.45, 2.9)
    end = squircle(2.3, 2.75)
    sweep("painted", RED, path, lambda i: end if i in (0, len(path) - 1) else sec, (0, 0, 1))
    # 兩端銀色磁極：比紅色稍大一圈，接縫留一道細溝，端面倒圓
    for y in (cy + R0, cy - R0):
        xs = [AX + 5.5, AX + 5.8, AX + 7.6, AX + 8.5, AX + 8.8]
        ks = [0.92, 1.04, 1.04, 1.0, 0.82]
        if sc.LITE:
            xs, ks = [AX + 5.5, AX + 8.4, AX + 8.8], [1.04, 1.04, 0.84]
        p = [(x, y, 0) for x in xs]
        sweep("metal", SILVER, p, lambda i: squircle(2.45, 2.9, ks[i]), (0, 0, 1))
    # 背後的吊環（水平圈）與連接短柱
    back = AX - R0 - 2.45
    lathe("metal", 0x8E959C, [(0.75, 0.6), (0.62, 0), (0.55, -1.4)], (back + 0.4, cy, 0), (-1, 0, 0), Q(10, 6))
    torus("metal", 0x8E959C, (back - 2.1, cy, 0), (0, 1, 0), 1.25, 0.38, Q(14, 8), Q(6, 4))
    # 繩圈握把：三股扭繩，穿過吊環
    RL, rr = 4.3, 1.0
    cx = back - 2.1 - 1.25 + 0.3 - RL
    torus("smooth", ROPE, (cx, cy, 0), (0, 0, 1), RL, rr, Q(56, 12), Q(9, 5),
          radius=(lambda a, b: rr * (1 + 0.2 * math.cos(3 * b - 9 * a))) if not sc.LITE else None)
    # 繩頭的綁紮（對面那一側）
    bx = cx - RL
    lathe("smooth", 0x8A6238, [(rr * 1.05, -1.1), (rr * 1.32, -0.85), (rr * 1.32, 0.85), (rr * 1.05, 1.1)], (bx, cy, 0), (0, 1, 0), Q(10, 6))


# ---------- 烏龜殼 ----------
SX, SZ = 10.0, 8.5
R0 = 0.85  # 中央盾區（椎盾、肋盾）占的半徑比例，外圈是緣盾


def shell_height(r):
    r = min(r, 1.0)
    return 1.0 + 7.0 * (1 - r ** 2.4) ** 0.55


def shell_pt(a, b, off=0.0):
    """殼面上的點：(a, b) 是橢圓正規化座標，off 沿殼面法向往外推。"""
    r = math.hypot(a, b)
    p = Vector((a * SX, shell_height(r), b * SZ))
    if r < 1e-6:
        return p + Vector((0, off, 0))
    rr, e = min(r, 0.985), 0.004
    dh = (shell_height(rr + e) - shell_height(rr - e)) / (2 * e)
    n = Vector((-dh * a / r / SX, 1, -dh * b / r / SZ)).normalized()
    return p + n * off


def resample(poly, n):
    """封閉多邊形（正規化座標）依殼面上的實際長度重新取 n 點。"""
    pts3 = [shell_pt(a, b) for a, b in poly]
    seglen = [(pts3[(i + 1) % len(poly)] - pts3[i]).length for i in range(len(poly))]
    total = sum(seglen)
    out, acc, i = [], 0.0, 0
    for k in range(n):
        target = k / n * total
        while acc + seglen[i] < target:
            acc += seglen[i]
            i += 1
        f = (target - acc) / max(1e-9, seglen[i])
        a0, b0 = poly[i]
        a1, b1 = poly[(i + 1) % len(poly)]
        out.append((a0 + (a1 - a0) * f, b0 + (b1 - b0) * f))
    cx = sum(p[0] * seglen[i] for i, p in enumerate(poly)) / total
    cz = sum(p[1] * seglen[i] for i, p in enumerate(poly)) / total
    return out, (cx, cz)


def scute(poly, n, bands, colors, raise_, groove):
    """一片盾：從中心往外一圈圈的生長紋（每圈一個零件、顏色漸深，交界壓一道淺紋），邊緣下凹成溝。

    相鄰兩圈共用同一排頂點位置，中間沒有縫，從哪個角度都不會透光。
    """
    pts, (cx, cz) = resample(poly, n)
    lines = {ts[0] for ts in bands if ts[0] > 0}

    def h(t):
        smooth = max(0.0, min(1.0, (t - 0.78) / 0.22))
        dip = 0.07 if any(abs(t - q) < 1e-6 for q in lines) else 0.0
        return raise_ * (1 - t * t) - groove * smooth * smooth * (3 - 2 * smooth) - dip

    def ring(t):
        return [shell_pt(cx + (a - cx) * t, cz + (b - cz) * t, h(t)) for a, b in pts]

    out_hint = lambda p: p - Vector((0, -6, 0))
    for k, ts in enumerate(bands):
        verts, faces = [], []
        if ts[0] == 0:
            verts.append(shell_pt(cx, cz, h(0)))
            rings = [ring(t) for t in ts[1:]]
            for r_ in rings:
                verts.extend(r_)
            for j in range(n):
                faces.append([0, 1 + j, 1 + (j + 1) % n])
            base = 1
        else:
            rings = [ring(t) for t in ts]
            for r_ in rings:
                verts.extend(r_)
            base = 0
        for i in range(len(rings) - 1):
            for j in range(n):
                a, b = base + i * n + j, base + i * n + (j + 1) % n
                faces.append([a, b, b + n, a + n])
        sc.add("painted", sc.shade(colors[k], 1.22), mk("scute", verts, faces, out_hint))


def strip_e(a):
    """椎盾帶的半寬（中央盾區座標）：肋盾分界處較寬，做出六角形的椎盾。"""
    knots = [(-1.0, 0.24), (-0.6, 0.22), (-0.4, 0.33), (-0.2, 0.22), (0.0, 0.33), (0.2, 0.22), (0.4, 0.33), (0.6, 0.22), (1.0, 0.24)]
    for (a0, e0), (a1, e1) in zip(knots, knots[1:]):
        if a0 <= a <= a1:
            return e0 + (e1 - e0) * (a - a0) / (a1 - a0)
    return 0.24


def clip(p):
    r = math.hypot(*p)
    return (p[0] / r, p[1] / r) if r > 1 else p


def seg_pts(p, q, n=8):
    return [(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n) for i in range(n)]


def turtle():
    rnd = random.Random(11)
    AMBER, BROWN, OLIVE, CHEST, DEEP = 0xC8963E, 0x8A6432, 0x6F6233, 0x7A5428, 0x4E3A1E
    # 底層殼（深褐）：盾與盾之間的溝看下去是它，也包住殼緣與底部
    segn = Q(24, 10)
    radii = Q([0.05, 0.3, 0.55, 0.72, 0.86, 0.95, 0.99], [0.05, 0.35, 0.6, 0.8, 0.92, 0.99])
    rings = [[shell_pt(r * math.cos(i / segn * TAU), r * math.sin(i / segn * TAU), Q(-0.42, -0.22)) for i in range(segn)] for r in radii]
    for r, y in ((0.97, 0.55), (0.86, 0.3)):
        rings.append([Vector((r * SX * math.cos(i / segn * TAU), y, r * SZ * math.sin(i / segn * TAU))) for i in range(segn)])
    sc.add("painted", Q(0x4A3820, 0x6A5030), c.loft_rings("base", rings, 0))
    # 腹甲：淡黃褐的平板，從側面看得到殼緣下的一圈
    pl = [[Vector((r * SX * math.cos(i / segn * TAU), y, r * SZ * math.sin(i / segn * TAU))) for i in range(segn)] for r, y in ((0.93, 0.42), (0.8, 0.02), (0.05, 0.0))]
    sc.add("painted", 0xD8BE86, c.loft_rings("plastron", pl, 0))

    big_n = Q(12, 6)
    big_bands = Q([(0, 0.35), (0.35, 0.6), (0.6, 0.8), (0.8, 0.93, 1.0)], [(0, 1.0)])
    small_n = Q(8, 4)
    small_bands = Q([(0, 0.5), (0.5, 0.85, 1.0)], [(0, 1.0)])

    def tones(base):
        if sc.LITE:
            return [sc.shade(base, 1.05)]
        return [AMBER if base != OLIVE else 0xB59A48, sc.shade(base, 1.12), base, sc.shade(base, 0.78)]

    def to_full(poly):
        return [(a * R0, b * R0) for a, b in poly]

    # 椎盾：中央一排五片（a 由前往後）
    cuts = [1.0, 0.6, 0.2, -0.2, -0.6, -1.0]
    for i in range(5):
        a0, a1 = cuts[i], cuts[i + 1]
        n = 8
        poly = [(a0 + (a1 - a0) * k / n, strip_e(a0 + (a1 - a0) * k / n)) for k in range(n)]
        poly += seg_pts((a1, strip_e(a1)), (a1, -strip_e(a1)))
        poly += [(a1 + (a0 - a1) * k / n, -strip_e(a1 + (a0 - a1) * k / n)) for k in range(n)]
        poly += seg_pts((a0, -strip_e(a0)), (a0, strip_e(a0)))
        poly = [clip(p) for p in poly]
        scute(to_full(poly), big_n, big_bands, tones(BROWN if i % 2 == 0 else CHEST), Q(0.55, 0.25), Q(0.3, 0.0))

    # 肋盾：兩側各四片，分界線從椎盾的角斜斜往外
    def meet(sign):  # 椎盾帶邊緣和中央盾區外圈的交點
        lo, hi = 0.5, 1.0
        for _ in range(30):
            mid = (lo + hi) / 2
            if mid * mid + strip_e(sign * mid) ** 2 > 1:
                hi = mid
            else:
                lo = mid
        return sign * lo

    ks = [meet(1), 0.4, 0.0, -0.4, meet(-1)]
    outer = {0.4: math.atan2(0.84, 0.54), 0.0: math.pi / 2, -0.4: math.atan2(0.84, -0.54)}
    for s in (1, -1):
        for j in range(4):
            k0, k1 = ks[j], ks[j + 1]
            n = 10
            poly = [(k0 + (k1 - k0) * q / n, s * strip_e(k0 + (k1 - k0) * q / n)) for q in range(n)]
            ang1 = outer.get(k1, math.atan2(strip_e(k1), k1))
            ang0 = outer.get(k0, math.atan2(strip_e(k0), k0))
            p_in = (k1, strip_e(k1))
            if k1 in outer:
                poly += seg_pts((p_in[0], s * p_in[1]), (math.cos(ang1), s * math.sin(ang1)))
            m = 10
            poly += [(math.cos(ang1 + (ang0 - ang1) * q / m), s * math.sin(ang1 + (ang0 - ang1) * q / m)) for q in range(m)]
            if k0 in outer:
                poly += seg_pts((math.cos(ang0), s * math.sin(ang0)), (k0, s * strip_e(k0)))
            poly = [clip(p) for p in poly]
            base = OLIVE if (j + (s > 0)) % 2 else BROWN
            scute(to_full(poly), big_n, big_bands, tones(base), Q(0.6, 0.25), Q(0.3, 0.0))

    # 緣盾：外圈 24 片，前緣中央是頸盾，後半圈外緣微微成鋸齒
    count = 24
    for i in range(count):
        t0, t1 = (i - 0.5) / count * TAU, (i + 0.5) / count * TAU
        rear = False  # 外緣不做鋸齒：鋸齒尖會伸出底層殼，從下面看得到背面
        n = 6
        inner = [(R0 * math.cos(t0 + (t1 - t0) * q / n), R0 * math.sin(t0 + (t1 - t0) * q / n)) for q in range(n + 1)]
        outer_r = lambda q: 1.0 + (0.035 * math.sin(q / n * math.pi) if rear else 0)
        outer_pts = [(outer_r(q) * math.cos(t1 + (t0 - t1) * q / n) * 0.999, outer_r(q) * math.sin(t1 + (t0 - t1) * q / n) * 0.999) for q in range(n + 1)]
        poly = inner + seg_pts(inner[-1], outer_pts[0], 3)[1:] + outer_pts + seg_pts(outer_pts[-1], inner[0], 3)[1:]
        base = 0x6A4E28 if i % 2 else 0x7E6434
        if i == 0:
            base = 0x5E4624
        scute(poly, small_n, small_bands, [sc.shade(base, 1.25), base] if not sc.LITE else [base], Q(0.32, 0.12), Q(0.26, 0.0))
    rnd.random()


# ---------- 震波鼓 ----------
def drum():
    seg = Q(32, 12)
    RED, GOLD, SKIN = 0xB52A1E, 0xD8A83C, 0xE8D2A0
    body = [(9.4, 0.6), (10.3, 2.2), (10.9, 4.6), (11.1, 7.0), (10.9, 9.4), (10.3, 11.8), (9.4, 13.4)]
    lathe("painted", RED, [(9.0, 0.6)] + body + [(9.0, 13.4)] if not sc.LITE else [(9.0, 0.6), (9.4, 0.6), (10.9, 4.0), (10.9, 10.0), (9.4, 13.4), (9.0, 13.4)], (0, 0, 0), (0, 1, 0), seg)
    # 鼓皮：上下兩面，皮緣包過鼓身邊緣，中間微鼓
    top = [(9.7, 12.6), (9.95, 13.3), (9.75, 13.75), (8.6, 13.9), (5.0, 14.05), (0.004, 14.1)]
    lathe("smooth", SKIN, top if not sc.LITE else [(9.9, 12.8), (9.7, 13.8), (0.004, 14.1)], (0, 0, 0), (0, 1, 0), seg)
    lathe("smooth", SKIN, [(r, 14 - h) for r, h in (top if not sc.LITE else [(9.9, 12.8), (9.7, 13.8), (0.004, 14.1)])], (0, 0, 0), (0, 1, 0), seg)
    # 腰間兩道金色細帶
    for y in (5.0, 9.0):
        r = interp([(rr, yy) for rr, yy in body], y)
        lathe("painted", GOLD, [(r - 0.2, y - 0.45), (r + 0.18, y - 0.35), (r + 0.18, y + 0.35), (r - 0.2, y + 0.45)], (0, 0, 0), (0, 1, 0), seg)
    # 鼓釘：上下各一圈
    if not sc.LITE:
        for y in (1.75, 12.25):
            r = interp(body, y)
            for i in range(18):
                a = (i + 0.5) / 18 * TAU
                n = Vector((math.cos(a), -0.35 if y < 7 else 0.35, math.sin(a))).normalized()
                dome("metal", GOLD, Vector((math.cos(a) * r, y, math.sin(a) * r)), n, 0.5, 0.45, 6)
    # 兩側吊環：底座加圓環
    for s in (1, -1):
        lathe("metal", GOLD, [(0.95, -0.5), (0.95, 0.2), (0.6, 0.6), (0.004, 0.7)] if not sc.LITE else [(0.9, -0.5), (0.6, 0.6), (0.004, 0.7)], (0, 8.6, s * 10.85), (0, 0, s), Q(10, 6))
        torus("metal", GOLD, (0, 6.8, s * 11.6), (1, 0, 0), 1.55, 0.3, Q(16, 8), Q(6, 4))


def drumsticks():
    WOOD, HEAD = 0x8A5A32, 0xC8302A
    for a, b in (((-7.4, 14.6, -4.2), (7.6, 15.0, 3.0)), ((-7.0, 15.55, 4.6), (7.8, 15.95, -2.0))):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        L = (b - a).length
        lathe("wood", WOOD, [(0.004, 0), (0.42, 0.12), (0.55, 0.6), (0.5, 4.0), (0.42, L - 3.0), (0.36, L - 2.2)] if not sc.LITE else [(0.004, 0), (0.55, 0.4), (0.4, L - 2.2)], a, d, Q(10, 5))
        lathe("painted", HEAD, [(0.3, L - 2.5), (0.6, L - 2.2), (0.95, L - 1.6), (1.05, L - 0.95), (0.85, L - 0.3), (0.004, L)] if not sc.LITE else [(0.3, L - 2.5), (1.0, L - 1.3), (0.004, L)], a, d, Q(10, 5))


# ---------- 香蕉皮 ----------
def banana():
    YEL, INNER = 0xF7C21A, 0xF6EBC0
    lathe("smooth", YEL, [(0.004, 3.4), (2.0, 3.6), (2.65, 4.8), (2.4, 6.0), (1.6, 7.2), (1.05, 8.2)] if not sc.LITE else [(0.004, 3.4), (2.6, 4.6), (1.6, 7.0), (1.05, 8.2)], (0, 0, 0), (0, 1, 0), Q(14, 6))
    lathe("smooth", 0xA8A642, [(1.05, 8.0), (0.95, 8.9), (1.0, 9.2)], (0, 0, 0), (0, 1, 0), Q(10, 6))
    lathe("smooth", 0x4A3018, [(1.0, 9.15), (1.12, 9.5), (0.85, 9.95), (0.004, 10.05)] if not sc.LITE else [(1.05, 9.15), (0.004, 10.0)], (0, 0, 0), (0, 1, 0), Q(10, 6))
    ctrl = [(1.5, 5.0), (3.2, 5.7), (5.6, 3.9), (7.9, 1.25), (10.4, 0.55), (12.0, 0.62), (12.9, 0.95), (13.25, 1.1)]
    widths = [1.9, 2.6, 3.3, 3.6, 3.2, 2.4, 1.2, 0.12]  # 瓣尖收成圓弧
    S = Q(13, 6)
    line = catmull(ctrl, 4)
    wline = [w for w in catmull([(w, 0, 0) for w in widths], 4)]
    thick = 0.45
    rnd = random.Random(5)
    for k in range(4):
        al = (k + 0.5) / 4 * TAU + rnd.uniform(-0.18, 0.18)
        R = Vector((math.cos(al), 0, math.sin(al)))
        T = Vector((-math.sin(al), 0, math.cos(al)))
        sc_len = rnd.uniform(0.92, 1.05)

        def at(s):
            idx = s * (len(line) - 1)
            i = min(int(idx), len(line) - 2)
            f = idx - i
            p = line[i].lerp(line[i + 1], f)
            w = wline[i].x + (wline[i + 1].x - wline[i].x) * f
            q = line[min(i + 1, len(line) - 1)] - line[max(i, 0)]
            tng = Vector((q.x, q.y)).normalized()
            nrm = Vector((-tng.y, tng.x))
            return p, w, nrm

        def P(s, t, off):
            p, w, nrm = at(s)
            rho, y = p.x * sc_len * 1.17, p.y  # 攤開直徑約 26
            lift = 0.65 * t * t
            nx, ny = nrm.x, nrm.y
            return R * (rho + nx * (lift + off)) + Vector((0, y + ny * (lift + off), 0)) + T * (t * w)

        tops = Q([-1, -0.5, 0, 0.5, 1], [-1, 0, 1])
        rings = []
        for i in range(S + 1):
            s = i / S
            rings.append([P(s, t, 0) for t in tops] + ([P(s, t * 0.92, -thick) for t in (0.6, 0, -0.6)] if not sc.LITE else [P(s, 0, -thick)]))
        sc.add("smooth", YEL, c.loft_rings("petal", rings, 0))
        # 內側淺色果皮：取在黃色上表面的同一批頂點之間（不會被黃色穿出來），往上浮一點，邊緣留一圈黃
        ts = Q([-0.5, -0.25, 0, 0.25, 0.5], [-0.5, 0, 0.5])  # 淺色只留中間一半，黃色外皮看得清楚

        def on_top(i, t):
            for k in range(len(tops) - 1):
                if tops[k] <= t <= tops[k + 1]:
                    f = (t - tops[k]) / (tops[k + 1] - tops[k])
                    s = i / S
                    return rings[i][k].lerp(rings[i][k + 1], f) + (P(s, 0, 0.12) - P(s, 0, 0))
        ss = range(1, S)
        verts = [on_top(i, t) for i in ss for t in ts]
        nt = len(ts)
        faces = [[i * nt + j, i * nt + j + 1, (i + 1) * nt + j + 1, (i + 1) * nt + j] for i in range(len(ss) - 1) for j in range(nt - 1)]
        sc.add("smooth", INNER, mk("inner", verts, faces, lambda p: Vector((0, 1, 0))))


# ---------- 護盾泡泡（手拿的泡泡瓶） ----------
def shield():
    seg = Q(24, 8)
    bottle = [(0.004, 0), (3.4, 0.05), (4.7, 0.7), (5.4, 2.8), (5.3, 5.6), (4.2, 7.8), (2.6, 9.0), (2.2, 9.6)]
    lathe("glass", 0xBFE8FF, bottle if not sc.LITE else [bottle[0], bottle[1], bottle[3], bottle[5], bottle[7]], (0, 0, 0), (0, 1, 0), seg)
    lathe("smooth", 0x5EC8F0, [(0.004, 0.25), (3.3, 0.3), (4.5, 0.9), (5.1, 2.8), (5.0, 5.0), (0.004, 5.0)] if not sc.LITE else [(0.004, 0.3), (3.3, 0.45), (4.9, 2.8), (4.5, 5.0), (0.004, 5.0)], (0, 0, 0), (0, 1, 0), seg)
    # 粉紅色標籤帶
    lathe("painted", 0xF06AA0, [(interp(bottle, y) + d, y) for y, d in ((2.6, -0.1), (2.8, 0.14), (4.9, 0.14), (5.1, -0.1))], (0, 0, 0), (0, 1, 0), seg)
    # 黃色瓶蓋，側面一圈防滑紋
    capn = Q(20, 8)
    rings = []
    for y, r in ((9.3, 2.5), (9.5, 2.85), (11.3, 2.85), (11.6, 2.5), (11.75, 1.0), (11.8, 0.004)):
        rings.append([Vector((math.cos(i / capn * TAU) * r * (1 + (0.04 * math.cos(i * math.pi) if 9.5 <= y <= 11.3 and not sc.LITE else 0)), y, math.sin(i / capn * TAU) * r)) for i in range(capn)])
    sc.add("painted", 0xF2B632, c.loft_rings("cap", rings, 0))
    # 吹泡泡棒：棒子、泡泡圈、圈裡的薄膜
    lathe("painted", 0xF06AA0, [(0.45, 11.0), (0.45, 14.2), (0.6, 14.6)], (0, 0, 0), (0, 1, 0), Q(8, 5))
    cy, Rr = 17.0, 2.6
    torus("painted", 0xF06AA0, (0, cy, 0), (1, 0, 0), Rr, 0.5, Q(24, 10), Q(8, 4))
    lathe("glass", 0xD9F4FF, [(Rr * 0.98, -0.06), (Rr * 0.7, 0.12), (0.004, 0.2)], (0, cy, 0), (1, 0, 0), Q(20, 8))
    lathe("glass", 0xD9F4FF, [(Rr * 0.98, 0.06), (Rr * 0.7, -0.12), (0.004, -0.2)], (0, cy, 0), (1, 0, 0), Q(20, 8))
    # 剛吹出來的兩顆小泡泡
    for (x, y, z), r in (((3.6, 16.2, 3.0), 1.5), ((2.6, 19.2, -2.4), 0.95)):
        ring_n = Q(7, 3)
        prof = [(max(0.004, math.sin(i / ring_n * math.pi) * r), -math.cos(i / ring_n * math.pi) * r) for i in range(ring_n + 1)]
        lathe("glass", 0xCFEFFF, prof, (x, y, z), (0, 1, 0), Q(12, 5))


# ---------- 能量晶片（金幣） ----------
def dollar_path(lo):
    """$ 的 S 筆畫中心線（高約 8.4）與直線（高 10.8）。"""
    rr = 2.05
    n1 = 3 if lo else 4
    up = [(math.cos(a) * rr, 2.1 + math.sin(a) * rr) for a in [math.radians(25 + (270 - 25) * i / n1) for i in range(n1 + 1)]]
    dn = [(math.cos(a) * rr, -2.1 + math.sin(a) * rr) for a in [math.radians(90 - (90 + 155) * i / n1) for i in range(1, n1 + 1)]]
    return up + dn, [(0, -5.3), (0, 5.3)]


def coin():
    """金幣：外圈是亮金色的圓潤厚邊，中間凹下去的底面是深琥珀色，上面浮著亮黃色的 $，遠看也分得出來。"""
    GOLD, FIELD, BRIGHT = 0xF6C431, 0x9A5A12, 0xFFE46A
    seg = Q(18, 8)
    rim = Q([(6.2, 0.72), (6.75, 1.25), (7.7, 1.32), (8.35, 0.95), (8.6, 0.3), (8.6, -0.3), (8.35, -0.95), (7.7, -1.32), (6.75, -1.25), (6.2, -0.72)],
            [(6.3, 0.72), (7.6, 1.2), (8.6, 0.4), (8.6, -0.4), (7.6, -1.2), (6.3, -0.72)])
    u, v = Vector((1, 0, 0)), Vector((0, 1, 0))
    rings = [[Vector((0, 0, h)) + (u * math.cos(i / seg * TAU) + v * math.sin(i / seg * TAU)) * r for i in range(seg)] for r, h in rim]
    # 外圈不封口：中間由兩片深色底面補上
    sc.add("metal", GOLD, c.loft_rings("rim", rings, 0, False))
    for z in (0.72, -0.72):
        disc = [Vector((math.cos(i / seg * TAU) * 6.3, math.sin(i / seg * TAU) * 6.3, z)) for i in range(seg)]
        sc.add("painted", FIELD, mk("field", disc, [list(range(seg))], hint=lambda p, z=z: Vector((0, 0, z))))
    s_path, bar = dollar_path(sc.LITE)
    for side in (1, -1):
        z0 = side * 0.62
        place = lambda u, v: Vector((u * side, v, z0))  # 背面左右對調，從背面看也是正的 $
        if sc.LITE:
            # 手機版：貼在面上的薄片
            for pts, w in ((s_path, 0.75), (bar, 0.45)):
                verts, faces = [], []
                P = [Vector(p) for p in pts]
                for i, p in enumerate(P):
                    t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
                    n = Vector((-t.y, t.x))
                    for k in (-1, 1):
                        q = p + n * w * k
                        verts.append(place(q.x, q.y) + Vector((0, 0, side * 0.25)))
                for i in range(len(P) - 1):
                    faces.append([2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2])
                sc.add("painted", BRIGHT, mk("ribbon", verts, faces, lambda p, s=side: Vector((0, 0, s))))
            continue
        path = [place(u, v) for u, v in catmull(s_path, 2)]
        tr = lambda w, h: [(-w, -0.08), (-w * 0.72, h), (w * 0.72, h), (w, -0.08)]
        # $ 和底面用不反光的漆面，不跟著金屬反射變暗，遠看才分得出來
        relief("painted", BRIGHT, path, tr(0.68, 0.6), (0, 0, side))
        relief("painted", BRIGHT, [place(u, v) for u, v in bar], tr(0.42, 0.6), (0, 0, side))


# ---------- 道具箱 ----------
def qmark_path(lo):
    """問號的鉤（中心線）與下面的點；整個問號高約 17.6、占面約七成，置中。"""
    n = 4 if lo else 7
    cy = 3.3 - 0.38
    arc = [(math.cos(a) * 3.5, cy + math.sin(a) * 3.5) for a in [math.radians(158 - 213 * i / n) for i in range(n + 1)]]
    tail = [(0.0, -2.55 - 0.38)] if lo else [(0.55, -1.15 - 0.38), (0.08, -2.0 - 0.38), (0.0, -2.6 - 0.38)]
    return arc + tail, (0.0, -6.0 - 0.38)


BOX_H, BOX_R = 12.4, 1.6  # 玻璃體半邊長、圓角半徑


def item_box():
    """圓角玻璃正方體：六面各一片網格，靠近邊的格子往外彎成圓角。"""
    h, r = BOX_H, BOX_R
    k = (h - r) / h
    us = Q([-1, -1 + (1 - k) * 0.4, -k, k, 1 - (1 - k) * 0.4, 1], [-1, 1])
    verts, faces = [], []
    for axis in range(3):
        for sgn in (-1, 1):
            base = len(verts)
            for a in us:
                for b in us:
                    p = [0.0, 0.0, 0.0]
                    p[axis] = sgn * h
                    p[(axis + 1) % 3] = a * h
                    p[(axis + 2) % 3] = b * h
                    p = Vector(p)
                    if not sc.LITE:
                        q = Vector([max(-(h - r), min(h - r, x)) for x in p])
                        if (p - q).length > 1e-6:
                            p = q + (p - q).normalized() * r
                    verts.append(p)
            m = len(us)
            for i in range(m - 1):
                for j in range(m - 1):
                    faces.append([base + i * m + j, base + i * m + j + 1, base + (i + 1) * m + j + 1, base + (i + 1) * m + j])
    sc.add("glass", 0xCFEFFF, mk("glass", verts, faces))


def item_box_trim():
    h, r = BOX_H, BOX_R
    WHITE, YEL, INK = 0xF4F6FA, 0xFFD21F, 0x151515
    rb = 0.62
    # 邊框：貼著玻璃圓角的十二根細管，兩端順著圓角彎進轉角，轉角再包一顆圓球
    e = h - r
    corner = lambda sx, sy, sz: Vector((sx, sy, sz)) * (e + r / math.sqrt(3))
    for axis in range(3):
        for s1 in (-1, 1):
            for s2 in (-1, 1):
                def at(x, w):
                    """沿 axis 走到 x，另外兩軸的方向在邊（w=0）與轉角（w=1）之間內插。"""
                    p = [0.0, 0.0, 0.0]
                    d = [0.0, 0.0, 0.0]
                    p[axis] = max(-e, min(e, x))
                    d[axis] = math.copysign(w, x)
                    p[(axis + 1) % 3], p[(axis + 2) % 3] = s1 * e, s2 * e
                    d[(axis + 1) % 3], d[(axis + 2) % 3] = s1, s2
                    return Vector(p) + Vector(d).normalized() * r
                if sc.LITE:
                    # 手機版的玻璃是直角方塊，邊框直接放在稜上
                    p0 = [0.0, 0.0, 0.0]
                    p0[(axis + 1) % 3], p0[(axis + 2) % 3] = s1 * h, s2 * h
                    p1 = list(p0)
                    p0[axis], p1[axis] = -h - rb, h + rb
                    pts = [Vector(p0), Vector(p1)]
                else:
                    pts = [at(-e, 1), at(-e, 0), at(e, 0), at(e, 1)]
                sc.tube("painted", WHITE, pts, rb, Q(5, 3))
    if not sc.LITE:
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    ring_n = 3
                    prof = [(max(0.004, math.sin(i / ring_n * math.pi) * rb * 1.2), -math.cos(i / ring_n * math.pi) * rb * 1.2) for i in range(ring_n + 1)]
                    lathe("painted", WHITE, prof, corner(sx, sy, sz), (sx, sy, sz), 5)
    # 六面的問號：黑色外框是封閉實體（從玻璃裡面看過去也是完整的黑色剪影），黃色筆畫疊在上面
    hook, dot = qmark_path(sc.LITE)
    faces = [((1, 0, 0), (0, 1, 0)), ((-1, 0, 0), (0, 1, 0)), ((0, 0, 1), (0, 1, 0)), ((0, 0, -1), (0, 1, 0)), ((0, 1, 0), (1, 0, 0)), ((0, -1, 0), (1, 0, 0))]
    YW, IW = 1.7, 2.45
    for n, v in faces:
        n, v = Vector(n), Vector(v)
        u = v.cross(n)
        o = n * h
        place = lambda p: o + u * p[0] + v * p[1]
        pts = [Vector(p) for p in hook]
        ext = pts if sc.LITE else [pts[0] + (pts[0] - pts[1]).normalized() * 0.55] + pts + [pts[-1] + (pts[-1] - pts[-2]).normalized() * 0.55]
        last = len(ext) - 1
        # 筆畫頭尾收窄一點，看起來是圓頭
        taper = lambda i, top: 0.82 if i in (0, top) else 1.0
        if sc.LITE:
            # 手機版斷面是三角形：黑框尖到 1.2，黃色尖到 1.5，兩邊都露出黑框
            ink = lambda i: [(-IW * taper(i, last), -0.3), (0, 1.2), (IW * taper(i, last), -0.3)]
            yel = [(-YW, 0.3), (0, 1.5), (YW, 0.3)]
        else:
            ink = lambda i: [(-IW * taper(i, last), -0.3), (-IW * 0.9 * taper(i, last), 0.42), (IW * 0.9 * taper(i, last), 0.42), (IW * taper(i, last), -0.3)]
            yel = [(-YW, 0.3), (-YW * 0.8, 0.85), (YW * 0.8, 0.85), (YW, 0.3)]
        sweep("painted", INK, [place(p) for p in ext], ink, n)
        relief("painted", YEL, [place(p) for p in pts], yel, n)
        lathe("painted", INK, [(1.7 + 0.75, -0.3), (1.7 + 0.75, 0.42), (0.004, 0.42)], place(dot), n, Q(10, 5))
        lathe("painted", YEL, [(1.7, 0.3), (1.7, 0.75), (0.004, 0.88)], place(dot), n, Q(10, 5))


# ---------- 暈眩的星星 ----------
def star():
    """繞頭轉的圓胖五角星：星形外框往兩面鼓起來收成圓頂，原點在中心，正反面朝 ±z。直徑約 7。"""
    # 半徑隨角度起伏（五個圓鈍的尖角），不是尖銳的折線
    m = Q(25, 10)
    outline = []
    for i in range(m):
        a = math.pi / 2 + i / m * TAU
        r = 2.0 + 1.5 * (0.5 + 0.5 * math.cos(5 * (a - math.pi / 2))) ** 1.25
        outline.append(Vector((math.cos(a) * r, math.sin(a) * r, 0)))
    layers = Q([(0.0, 1.0), (0.6, 0.9), (1.05, 0.66), (1.35, 0.34), (1.45, 0.04)], [(0.0, 1.0), (1.1, 0.5), (1.45, 0.04)])
    rings = []
    for z, k in [(-z, k) for z, k in layers[::-1]] + layers[1:]:
        rings.append([Vector((p.x * k, p.y * k, z)) for p in outline])
    sc.add("painted", 0xFFD23A, c.loft_rings("star", rings, 0))


# ---------- 食人花 ----------
# 參考捕蠅草、豬籠草、毛氈苔的實景：捕蟲葉外側綠、邊緣一圈偏黃，內側從邊緣的黃綠漸層到中間的珊瑚粉，
# 邊緣一排細長的睫毛刺上下交錯；莖是光滑的長管，底下幾片匙形葉。Q 版：葉片圓胖、刺短而鈍，不做嘴唇和斑點
TRAP_L, TRAP_W, TRAP_H, TRAP_T = 11.0, 4.7, 3.6, 0.55  # 捕蟲葉長、半寬、鼓起的高度、厚度
STEM_LEN = 20.0  # 莖在模型裡的長度（沿 +y）；遊戲裡依伸長的程度沿曲線變形


def trap_width(u):
    """捕蟲葉從樞紐（u=0）到葉尖（u=1）的半寬：樞紐收窄、中後段最寬、葉尖收圓。"""
    return TRAP_W * (0.32 + 0.68 * math.sin(math.pi * min(1.0, 0.12 + 0.95 * u)) ** 0.75) * (1 - u ** 6)


def trap_pt(u, v, side, inner):
    """捕蟲葉表面上的點：u 沿葉長、v 橫向 -1～1、side 上片 1 下片 -1；inner 為真是內側（凹面）。"""
    w = trap_width(u)
    x = u * TRAP_L
    # 兩片在樞紐處收成一條中肋（高度 0），張開時嘴巴後面是封住的
    bulge = (1 - v * v) ** 0.62 * (0.35 + 0.65 * math.sin(math.pi * min(1.0, 0.05 + u)) ** 0.5) * min(1.0, u / 0.22) ** 0.55
    y = TRAP_H * bulge
    if inner:
        y -= TRAP_T * (1 - v * v) ** 0.3 + 0.12
        y = max(y, 0.02)
    # 邊緣往外微翻一點，像真的葉緣
    return Vector((x, side * y, v * w * (1 + 0.04 * (1 - bulge))))


def trap_lobe(side):
    """一片捕蟲葉（上片 side=1、下片 -1）：樞紐沿 z 軸在原點，葉往 +x 長，閉合時邊緣落在 y=0 平面。"""
    nu, nv = Q(16, 7), Q(12, 6)
    us = [i / nu for i in range(nu + 1)]
    out_hint = lambda p: Vector((0, side, 0))
    in_hint = lambda p: Vector((0, -side, 0))

    def grid(fn, vs, hint, key, color):
        verts = [fn(u, v) for u in us for v in vs]
        m = len(vs)
        faces = [[i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j] for i in range(len(us) - 1) for j in range(m - 1)]
        sc.add(key, color, mk("trap", verts, faces, hint))

    # 外側：中間深綠，靠邊緣偏黃綠（兩條共用交界的頂點，不會有縫）
    edge = 0.78
    mid_vs = [-edge + 2 * edge * j / nv for j in range(nv + 1)]
    grid(lambda u, v: trap_pt(u, v, side, False), mid_vs, out_hint, "smooth", 0x5FA53A)
    for sgn in (1, -1):
        vs = [sgn * (edge + (1 - edge) * j / Q(3, 1)) for j in range(Q(3, 1) + 1)]
        grid(lambda u, v: trap_pt(u, v, side, False), vs if sgn > 0 else vs[::-1], out_hint, "smooth", 0x9DBE45)
    # 內側漸層：邊緣黃綠 → 杏黃 → 珊瑚 → 中間玫瑰粉，一圈一個零件
    bands = Q([(1.0, 0.88, 0xC8D35A), (0.88, 0.76, 0xE2CB5C), (0.76, 0.62, 0xF0B45E), (0.62, 0.46, 0xF0975E), (0.46, 0.28, 0xE67C66), (0.28, 0.0, 0xD9646C)],
              [(1.0, 0.8, 0xC8D35A), (0.8, 0.45, 0xF0A85E), (0.45, 0.0, 0xD9606A)])
    for hi, lo, col in bands:
        steps = max(1, round((hi - lo) * Q(8, 3)))
        for sgn in (1, -1):
            vs = [sgn * (lo + (hi - lo) * j / steps) for j in range(steps + 1)]
            if lo == 0.0 and sgn < 0:
                continue
            if lo == 0.0:
                vs = [-hi + 2 * hi * j / (2 * steps) for j in range(2 * steps + 1)]
            grid(lambda u, v: trap_pt(u, v, side, True), vs if sgn > 0 else vs[::-1], in_hint, "smooth", col)
    # 葉緣：外側與內側在邊上接起來的細圓邊（偏紅的葉緣線，真實捕蠅草邊緣常帶一點紅）
    for sgn in (1, -1):
        rim = [trap_pt(u, sgn, side, False) for u in us]
        sc.tube("smooth", 0xB86A3A, rim, 0.2, Q(5, 3))
    # 睫毛刺：沿葉緣一排，往外再往閉合的方向彎成圓滑的弧；下片錯開半格，閉合時上下交錯
    n = Q(10, 6)
    for sgn in (1, -1):
        for i in range(n):
            u = 0.1 + 0.84 * (i + (0.5 if side < 0 else 0.0)) / n
            base = trap_pt(u, sgn, side, False)
            du = 0.01
            tang = (trap_pt(u + du, sgn, side, False) - trap_pt(u - du, sgn, side, False)).normalized()
            outward = Vector((0, 0, sgn))
            outward = (outward - tang * outward.dot(tang)).normalized()
            length = 2.5 * (0.75 + 0.25 * math.sin(math.pi * u))
            down = Vector((0, -side, 0))
            ctrl = [base - outward * 0.25, base + outward * length * 0.45 + down * length * 0.04,
                    base + outward * length * 0.78 + down * length * 0.25, base + outward * length * 0.9 + down * length * 0.6]
            sc.tube("smooth", 0xBCD66C, catmull(ctrl, Q(2, 1)), Q(0.36, 0.4), Q(5, 4), 0.22)
    # 內側的感覺毛：每片三根短毛（只有精細版）
    if not sc.LITE:
        for u, v in ((0.38, -0.25), (0.55, 0.3), (0.72, -0.05)):
            p = trap_pt(u, v, side, True)
            sc.tube("smooth", 0xF6D3A0, [p, p + Vector((0.15, -side * 0.9, 0.05))], 0.11, 4, 0.4)


def flytrap_top():
    trap_lobe(1)


def flytrap_bottom():
    trap_lobe(-1)


def flytrap_head():
    """捕蟲葉的樞紐：圓潤的頭座包住莖頂（莖從 -x 方向接進來），外圍一圈往後翻的小萼片。原點是樞紐中心。"""
    seg = Q(18, 7)
    knob = [(0.004, -4.4), (1.2, -4.1), (1.8, -3.3), (2.0, -2.2), (1.7, -1.2), (1.0, -0.55), (0.004, -0.3)]
    lathe("smooth", 0x5A9E36, knob if not sc.LITE else [knob[0], knob[2], knob[4], knob[-1]], (0, 0, 0), (1, 0, 0), seg)
    # 萼片：幾片尖葉從頭座後方往後、往外翻
    count = Q(5, 3)
    for k in range(count):
        a = (k + 0.5) / count * TAU
        rad = Vector((0, math.cos(a), math.sin(a)))
        side = Vector((0, -math.sin(a), math.cos(a)))
        path = [Vector((-2.0, 0, 0)) + rad * 1.8, Vector((-3.6, 0, 0)) + rad * 3.0, Vector((-4.8, 0, 0)) + rad * 3.6]
        w = [1.3, 1.0, 0.05]
        m = Q(6, 4)
        rings = []
        for i, p in enumerate(path):
            th = 0.28 * (1 - i / 3)
            rings.append([p + side * w[i] * math.cos(q / m * TAU) + rad * th * math.sin(q / m * TAU) for q in range(m)])
        sc.add("smooth", 0x4E8F2E, c.loft_rings("sepal", rings, 0))


def flytrap_stem():
    """莖：沿 +y 長 STEM_LEN 的光滑長管，底粗上細；由下往上從深綠漸層到黃綠（一段一個零件）。"""
    seg, rows = Q(14, 8), Q(10, 2)
    # 顏色分很多段、每段差一點點，看起來是連續的漸層，不會像一節一節接起來的管子
    lo, hi = (0x3F, 0x7A, 0x28), (0x86, 0xC0, 0x4A)
    cols = [(lambda f: (round(lo[0] + (hi[0] - lo[0]) * f) << 16) | (round(lo[1] + (hi[1] - lo[1]) * f) << 8) | round(lo[2] + (hi[2] - lo[2]) * f))(b / max(1, rows - 1)) for b in range(rows)]
    # 細長、底部微微膨大像葉柄基部，往上收細；中段稍微鼓一點，不是粗細一致的水管
    radius = lambda y: 0.78 + 0.32 * (1 - y / STEM_LEN) + 0.08 * math.sin(math.pi * y / STEM_LEN) + 0.35 * max(0.0, 1 - y / 2.5) ** 2
    per = Q(2, 3)  # 每段幾圈：莖會沿曲線彎，圈要夠密才圓滑
    for b in range(rows):
        y0, y1 = STEM_LEN * b / rows, STEM_LEN * (b + 1) / rows
        rings = []
        for i in range(per + 1):
            y = y0 + (y1 - y0) * i / per
            r = radius(y)
            ring = []
            for j in range(seg):
                a = j / seg * TAU
                ring.append(Vector((math.cos(a) * r, y, math.sin(a) * r)))
            rings.append(ring)
        sc.add("smooth", cols[b], c.loft_rings("stem", rings, 0, cap=b in (0, rows - 1)))
    # 莖上兩片小托葉（往外、往上斜伸）：跟著莖一起彎，伸長時也連在莖上
    for yy, ang in ((6.0, 0.7), (11.5, 3.7)):
        out = Vector((math.cos(ang), 0, math.sin(ang)))
        side = Vector((-math.sin(ang), 0, math.cos(ang)))
        m = Q(6, 4)
        rings = []
        for i, (d, lift, w) in enumerate(((0.5, 0.0, 0.25), (1.8, 0.6, 1.0), (3.2, 1.4, 0.85), (4.3, 2.3, 0.05))):
            th = 0.16 * (1 - i / 4) + 0.02
            p = out * d + Vector((0, yy + lift, 0))
            rings.append([p + side * w * math.cos(q / m * TAU) + Vector((0, th * math.sin(q / m * TAU), 0)) for q in range(m)])
        sc.add("smooth", 0x5CA238, c.loft_rings("stipule", rings, 0))


def flytrap_leaves():
    """底下固定在車上的匙形葉：從中心的芽座往外攤開貼著車身，葉尖微微翹起；中間是包住莖底的芽座。原點在底部中心。"""
    seg = Q(14, 6)
    lathe("smooth", 0x4A8A2C, [(0.004, 0), (2.4, 0.1), (2.6, 0.9), (2.1, 2.0), (1.5, 2.6), (0.004, 2.9)] if not sc.LITE else [(0.004, 0), (2.5, 0.3), (1.6, 2.4), (0.004, 2.9)], (0, 0, 0), (0, 1, 0), seg)
    rnd = random.Random(11)
    count = Q(6, 5)
    S = Q(10, 5)
    for k in range(count):
        a = (k + 0.3) / count * TAU + rnd.uniform(-0.15, 0.15)
        R = Vector((math.cos(a), 0, math.sin(a)))
        T = Vector((-math.sin(a), 0, math.cos(a)))
        L = rnd.uniform(8.0, 9.5)
        rings = []
        for i in range(S + 1):
            s = i / S
            rho = 1.2 + s * L
            y = 0.35 + 2.2 * math.sin(s * math.pi * 0.5) * (1 - s) + 1.6 * s ** 3  # 從芽座斜下來貼平，葉尖翹起
            w = 0.5 + 2.2 * math.sin(math.pi * min(1.0, s * 0.85 + 0.08)) ** 1.4  # 葉柄窄、前段寬，像匙子
            th = 0.32 * (1 - 0.5 * s)
            cup = 0.5 * w * 0.25
            center = R * rho + Vector((0, y, 0))
            ring = []
            for q in range(Q(8, 6)):
                ang = q / Q(8, 6) * TAU
                cx, cy = math.cos(ang), math.sin(ang)
                ring.append(center + T * (cx * w) + Vector((0, cy * th + cup * cx * cx, 0)))
            rings.append(ring)
        col = 0x5CA238 if k % 2 else 0x4D9532
        sc.add("smooth", col, c.loft_rings("leaf", rings, 0))
        # 葉脈：淺色的中肋（只有精細版）
        if not sc.LITE:
            path = []
            for i in range(1, S):
                s = i / S
                rho = 1.2 + s * L
                y = 0.35 + 2.2 * math.sin(s * math.pi * 0.5) * (1 - s) + 1.6 * s ** 3
                path.append(R * rho + Vector((0, y + 0.32 * (1 - 0.5 * s) + 0.04, 0)))
            sc.tube("smooth", 0x9CCB5C, path, 0.16, 4, 0.5)


BUILDS = {
    "item-rocket": rocket, "item-magnet": magnet, "item-turtle": turtle, "item-drum": drum, "item-drumsticks": drumsticks,
    "item-banana": banana, "item-shield": shield, "item-coin": coin, "item-box": item_box, "item-box-trim": item_box_trim, "item-star": star,
    "item-flytrap-leaves": flytrap_leaves, "item-flytrap-stem": flytrap_stem, "item-flytrap-head": flytrap_head,
    "item-flytrap-top": flytrap_top, "item-flytrap-bottom": flytrap_bottom,
}
MODELS = {}
for _name, _build in BUILDS.items():
    MODELS[_name] = _build
    MODELS[_name + "-low"] = _build

sc.run(MODELS, lambda name: name.endswith("-low"))
