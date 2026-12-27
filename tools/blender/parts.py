"""六種一體鍛造輪圈（含打孔碟盤）、六種輪胎、六種鑄鐵鑄鋁引擎。

用法：blender -b --factory-startup --python tools/blender/parts.py -- <dump 資料夾> <輸出資料夾>
環境變數 KART_ONLY=rim-y,eng-v8 可以只做幾個（試做用，輸出檔裡就只有這幾個）。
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

PAINT, BRUSHED, CAST, POLISHED, TITANIUM, RUBBER, CARBON = range(7)
TRIM, CAVITY, SHELL = 11, 14, 15
WRINKLE = 17  # 引擎的縐紋烤漆（用引擎代表色）
WHEEL_R = 4.55
DISC_IN = 3.3  # 碟盤離輪子外側面多深，跟 car-wheels.js 一樣
RIM_LIMIT = 5000
TYRE_LIMIT = 4200
ENGINE_LIMIT = 16000
TAU = math.tau


# ---------- 共用造型 ----------

def lathe(name, profile, mats, seg):
    """封閉斷面 [(半徑, z)…] 繞 z 軸轉一圈；mats 是單一材質或每一段斷面一個。"""
    n = len(profile)
    verts = [(math.cos(i / seg * TAU) * r, math.sin(i / seg * TAU) * r, z) for i in range(seg) for r, z in profile]
    faces, fm = [], []
    for i in range(seg):
        k = (i + 1) % seg
        for j in range(n):
            a, b = j, (j + 1) % n
            faces.append([i * n + a, k * n + a, k * n + b, i * n + b])
            fm.append(mats if isinstance(mats, int) else mats[j])
    return C.make(name, verts, faces, fm)


def solids(name, parts, mat):
    """很多個小實體（每個是 (頂點, 面)）合成一個物件，布林一次做完。"""
    verts, faces = [], []
    for vs, fs in parts:
        base = len(verts)
        verts += [tuple(v) for v in vs]
        faces += [[base + i for i in f] for f in fs]
    return C.make(name, verts, faces, mat)


def cyl_data(center, axis, r0, r1, length, seg, rot=0.0):
    """沿 axis 的截錐（r0 在底、r1 在頂），回傳 (頂點, 面)。"""
    c, ax = Vector(center), Vector(axis).normalized()
    u = ax.orthogonal().normalized()
    v = ax.cross(u)
    ring = lambda r, z: [c + ax * z + (u * math.cos(i / seg * TAU + rot) + v * math.sin(i / seg * TAU + rot)) * r for i in range(seg)]
    vs = ring(r0, 0) + ring(r1, length)
    fs = [[i, (i + 1) % seg, seg + (i + 1) % seg, seg + i] for i in range(seg)]
    fs += [list(range(seg))[::-1], list(range(seg, 2 * seg))]
    return vs, fs


def stack(center, axis, prof, seg):
    """沿 axis 疊起來的一體旋轉件：prof 是 [(半徑, 高度)…]，頭尾封口。"""
    c, ax = Vector(center), Vector(axis).normalized()
    u = ax.orthogonal().normalized()
    v = ax.cross(u)
    return loft_data([[c + ax * z + (u * math.cos(i / seg * TAU) + v * math.sin(i / seg * TAU)) * r for i in range(seg)] for r, z in prof])


def loft_data(rings, cap=True):
    n = len(rings[0])
    vs = [v for r in rings for v in r]
    fs = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(len(rings) - 1) for j in range(n)]
    if cap:
        fs += [list(range(n))[::-1], [(len(rings) - 1) * n + j for j in range(n)]]
    return vs, fs


def smooth(f):
    return f * f * (3 - 2 * f)


# ---------- 輪圈 ----------

# 輻條斷面（寬向 a、厚向 b，前面 +b）：前緣倒角、正面中間一道柔和的稜線、背面一道減重凹槽（g 是凹槽深度 0～1）
def spoke_section(g):
    return [(0.5, -0.5), (0.5, 0.2), (0.3, 0.48), (0.0, 0.62), (-0.3, 0.48), (-0.5, 0.2), (-0.5, -0.5),
            (-0.2, -0.5 + 0.5 * g), (0.2, -0.5 + 0.5 * g)]


def spoke(st):
    """一支輻條：st 每站 (半徑, 角度, z, 寬, 厚, 凹槽)，連續放樣，回傳 (頂點, 面)。"""
    xyz = [Vector((math.cos(a) * r, math.sin(a) * r, z)) for r, a, z, *_ in st]
    rings = []
    for i, (_, _, _, w, t, g) in enumerate(st):
        d = (xyz[min(i + 1, len(st) - 1)] - xyz[max(i - 1, 0)]).normalized()
        u = Vector((-d.y, d.x, 0)).normalized()
        v = d.cross(u).normalized()
        if v.z < 0:
            v = -v
        rings.append([xyz[i] + u * (w * a) + v * (t * b) for a, b in spoke_section(g)])
    return loft_data(rings)


def arm(a0, a1, r0, r1, z0, z1, w0, w1, t0, t1, steps=5, bow=0.0):
    """從輪轂連續長到筒壁裡面的一支：角度 a0→a1、寬 w0→w1，最後 15% 再漸寬融進筒壁，中段凹槽最深。"""
    st = []
    fs = [0, 0.5, 1] if steps <= 2 else [0, 0.22, 0.45, 0.68, 0.85, 0.93, 1]
    for f in fs:
        e = smooth(f)
        w = w0 + (w1 - w0) * f ** 1.5
        if steps > 2 and f > 0.85:
            w *= 1 + 0.7 * ((f - 0.85) / 0.15) ** 1.5  # 末端漸寬，像鍛造時融進輪唇
        z = z0 + (z1 - z0) * e + bow * math.sin(f * math.pi)
        g = math.sin(min(1, max(0, (f - 0.12) / 0.72)) * math.pi) ** 0.6
        st.append((r0 + (r1 - r0) * f, a0 + (a1 - a0) * e, z, w, t0 + (t1 - t0) * f, g))
    return spoke(st)


def rim_profile(r, h, kind):
    """桶身＋外唇：唇面倒圓角，唇內壁三層車削階梯，桶身內側收回。"""
    if kind == "dish":
        # 深唇：寬平的唇面一路斜進去，輻條在很裡面
        face = [(r - 0.05, h - 0.02), (r - 0.35, h - 0.06), (r - 0.55, h - 0.25), (r - 0.62, h - 0.55), (r - 0.7, h - 0.6), (r - 0.74, h - 1.1), (r - 0.82, h - 1.15), (r - 0.86, h - 1.7)]
    else:
        face = [(r - 0.05, h - 0.02), (r - 0.32, h - 0.08), (r - 0.44, h - 0.3), (r - 0.52, h - 0.34), (r - 0.56, h - 0.55), (r - 0.63, h - 0.6), (r - 0.64, h - 0.95)]
    return [(r - 0.58, -h + 0.9), (r - 0.1, -h + 0.9), (r - 0.1, h - 1.3), (r + 0.33, h - 0.85), (r + 0.3, h - 0.3), (r + 0.18, h - 0.06)] + face


def spoke_mesh(path, n, pts, mat):
    """一根輻條：沿 path(f) → (半徑, 角度, z, 寬, 厚) 放樣的規則四邊形網格（n 段、斷面 pts 點的圓角梯形），
    法線由斷面解析算出；兩端不封口，直接埋進輪轂和筒壁裡。回傳網格資料。"""
    def center(f):
        rr, a, z, _, _ = path(f)
        return Vector((math.cos(a) * rr, math.sin(a) * rr, z))

    pos, nor, index = [], [], []
    for k in range(n + 1):
        f = k / n
        c = center(f)
        d = (center(min(1, f + 0.01)) - center(max(0, f - 0.01))).normalized()
        u = Vector((-d.y, d.x, 0)).normalized()
        v = d.cross(u).normalized()
        if v.z < 0:
            v, u = -v, -u
        _, _, _, w, t = path(f)
        sec = []
        for j in range(pts):
            th = j / pts * TAU
            cs, sn = math.cos(th), math.sin(th)
            x = math.copysign(abs(cs) ** 0.5, cs) * 0.5
            y = math.copysign(abs(sn) ** 0.5, sn) * 0.5
            x *= 1 - 0.22 * (y + 0.5)  # 前窄後寬的梯形
            if y > 0:
                y += 0.1 * (1 - abs(2 * x))  # 正面中間一道柔和的稜線
            sec.append((x * w, y * t))
        for j in range(pts):
            a, b = sec[j - 1], sec[(j + 1) % pts]
            nx, ny = b[1] - a[1], -(b[0] - a[0])  # 斷面逆時針，外法線
            L = math.hypot(nx, ny) or 1
            p3 = c + u * sec[j][0] + v * sec[j][1]
            n3 = (u * (nx / L) + v * (ny / L)).normalized()
            pos.extend(round(q, 4) for q in p3)
            nor.extend(round(q, 4) for q in n3)
    for k in range(n):
        for j in range(pts):
            a, b = k * pts + j, k * pts + (j + 1) % pts
            quad = [a, b, b + pts, a + pts]
            P = [Vector(pos[i * 3:i * 3 + 3]) for i in quad]
            N = Vector(nor[a * 3:a * 3 + 3])
            if (P[1] - P[0]).cross(P[2] - P[0]).dot(N) < 0:
                quad = quad[::-1]
            index += [quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]]
    cnt = len(pos) // 3
    return {"pos": pos, "nor": nor, "mat": [mat] * cnt, "ao": [235] * cnt, "wear": [0] * cnt, "index": index}


def bar_path(a0, a1, r0, r1, z0, z1, w0, w1, t0, t1, bow=0.0, flare0=0.35):
    """輻條路徑：角度和高度用平滑曲線，寬厚沿長度平順變化，兩端圓滑變寬（埋進輪轂和筒壁的地方）。"""
    def path(f):
        e = smooth(f)
        flare = flare0 * math.exp(-(f / 0.14) ** 2) + 0.55 * math.exp(-((1 - f) / 0.15) ** 2)
        w = (w0 + (w1 - w0) * f) * (1 + flare)
        t = (t0 + (t1 - t0) * f) * (1 + 0.3 * flare)
        return (r0 + (r1 - r0) * f, a0 + (a1 - a0) * e, z0 + (z1 - z0) * e + bow * math.sin(f * math.pi), w, t)
    return path


def split_path(a, s, r0, r1, z0, z1):
    """Y 形的半邊（s = ±1）：先貼著中線往外走，過了中段再平滑往旁邊分開，外端漸寬融進筒壁。"""
    def path(f):
        rr = r0 + (r1 - r0) * f
        part = smooth(min(1, max(0, (f - 0.3) / 0.7)))
        flare = 0.45 * math.exp(-((1 - f) / 0.12) ** 2)
        w = 0.5 + 0.1 * math.sin(f * math.pi)
        return (rr, a + s * (0.23 / rr + 0.19 * part), z0 + (z1 - z0) * smooth(f), w * (1 + flare), 0.62 - 0.1 * f)
    return path


def rim(kind, t):
    """輪圈：桶身＋外唇是一個旋轉體，輻條是直接產生的放樣網格（不做布林），輪轂、螺帽、氣嘴、配重塊各自是乾淨的小零件；
    後面是打孔碟盤。外側朝 +z。回傳網格資料。"""
    C.reset()
    r, h = WHEEL_R * t["rim"], t["w"] / 2
    sp = t["spoke"]
    lip_mat = {"aero": TITANIUM, "lock": PAINT}.get(sp, POLISHED)
    prof = rim_profile(r, h, sp)
    mats = [BRUSHED] * len(prof)
    for j in range(3, 9):
        mats[j] = lip_mat
    body = lathe("rim", prof, mats, 64)
    rin = r - 0.05  # 輻條末端埋進筒壁（唇內壁在 r-0.6 左右，埋 0.5 以上）
    zf = h - 0.3  # 輻條外端的中心高度，前緣藏在唇面底下
    hub_z, hub_r, bolts, bolt_r = h - 0.9, 1.25, 5, 0.85
    r0 = 0.7  # 輻條從輪轂裡面長出來
    spokes = []  # (路徑, 段數, 斷面點數)
    if sp == "y":
        # 五輻 Y 形：每組兩根從輪轂並排長出來（中間留一道減重溝），到中段平滑分開；整根都是連續放樣，沒有接合處
        for i in range(5):
            for s in (-1, 1):
                spokes.append((split_path(i / 5 * TAU, s, r0, rin, hub_z, zf), 10, 8))
    elif sp == "lock":
        bolts, hub_z, hub_r = 0, h - 1.0, 1.2
        for i in range(5):
            a = i / 5 * TAU
            spokes.append((bar_path(a, a + 0.06, r0, rin, hub_z, zf, 0.95, 1.15, 0.7, 0.6), 10, 12))
    elif sp == "aero":
        # 渦輪葉片：八片薄葉往同一方向平滑掃過去（沿長度 14 段）
        bolts, hub_z, hub_r = 0, h - 0.8, 1.25
        for i in range(8):
            a = i / 8 * TAU
            spokes.append((bar_path(a, a + 0.85, r0, rin, hub_z, zf - 0.1, 0.38, 0.58, 0.4, 0.3), 14, 8))
    elif sp == "cross":
        # 十根細長輻條兩兩一組成 V 形，從輪轂同一點分開
        for i in range(5):
            a = (i + 0.5) / 5 * TAU
            for s in (-1, 1):
                spokes.append((bar_path(a + s * 0.02, a + s * 0.24, r0, rin, hub_z, zf, 0.38, 0.42, 0.48, 0.4, flare0=0), 10, 8))
    elif sp == "six":
        bolts, hub_r = 6, 1.3
        for i in range(6):
            a = (i + 0.5) / 6 * TAU
            spokes.append((bar_path(a, a, r0, rin, hub_z, zf, 0.95, 1.1, 0.8, 0.62), 10, 12))
    else:
        # 甩尾深唇五輻：輻條在深處
        hub_z, zf = h - 1.7, h - 1.55
        for i in range(5):
            a = (i + 0.5) / 5 * TAU
            spokes.append((bar_path(a, a + 0.08, r0, r - 0.25, hub_z, zf, 0.9, 1.05, 0.72, 0.58), 10, 12))
    hub = lathe("hub", [(0.05, hub_z - 0.6), (hub_r + 0.25, hub_z - 0.6), (hub_r + 0.25, hub_z + 0.05), (hub_r, hub_z + 0.42), (hub_r * 0.62, hub_z + 0.55), (0.05, hub_z + 0.55)], PAINT, 24)
    nuts = []
    for i in range(bolts):
        a = i / bolts * TAU + math.pi / 2
        p = (math.cos(a) * bolt_r, math.sin(a) * bolt_r, hub_z + 0.35)
        nuts.append(stack(p, (0, 0, 1), [(0.27, 0), (0.25, 0.38), (0.12, 0.5)], 6))  # 六角螺帽，錐形帽頂（底埋進輪轂）
    if sp == "lock":
        nuts.append(stack((0, 0, hub_z + 0.4), (0, 0, 1), [(0.85, 0), (0.78, 0.65), (0.52, 0.83)], 6))
        nuts.append(cyl_data((0.55, 0, hub_z + 0.85), (0, 1, 0), 0.08, 0.08, 0.8, 8))  # 保險銷
    else:
        nuts.append(stack((0, 0, hub_z + 0.4), (0, 0, 1), [(0.42, 0), (0.42, 0.25), (0.34, 0.32)], 16))
    if sp == "six":
        # 鎖胎環螺絲：底埋進唇面
        for i in range(8):
            a = (i + 0.5) / 8 * TAU
            nuts.append(stack((math.cos(a) * (r + 0.04), math.sin(a) * (r + 0.04), h - 0.2), (0, 0, 1), [(0.15, 0), (0.15, 0.22), (0.1, 0.28)], 6))
    # 氣嘴：插在唇面上，往外斜
    va = 1.1
    nuts.append(stack((math.cos(va) * (r - 0.2), math.sin(va) * (r - 0.2), h - 0.25), (math.cos(va) * 0.25, math.sin(va) * 0.25, 1), [(0.1, 0), (0.09, 0.38), (0.06, 0.44)], 8))
    small = [solids(f"n{i}", [q], SHELL if sp == "lock" else POLISHED) for i, q in enumerate(nuts)]
    # 配重塊：貼在桶身內壁（外面埋進壁裡一點）
    weights = []
    for wa in (2.6, 2.75, 2.9):
        c = Vector((math.cos(wa) * (r - 0.66), math.sin(wa) * (r - 0.66), h - 1.6))
        n = Vector((math.cos(wa), math.sin(wa), 0))
        tng = Vector((-n.y, n.x, 0))
        weights.append(([c + tng * x + n * y + Vector((0, 0, zz)) for zz in (-0.25, 0.25) for x, y in ((-0.12, 0.15), (0.12, 0.15), (0.12, -0.05), (-0.12, -0.05))], [[0, 1, 2, 3][::-1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]))
    small += [solids(f"w{i}", [q], BRUSHED) for i, q in enumerate(weights)]
    obs = [body, hub] + disc(r, h) + small
    for o in obs:
        C.finish(o, sharp=42)
    mesh = C.export(obs, rays=8)
    for path, nseg, npts in spokes:
        mesh = merge(mesh, spoke_mesh(path, nseg, npts, PAINT))
    mesh["wear"] = [0] * len(mesh["mat"])
    return mesh


def disc(r, h):
    """打孔通風碟盤：摩擦環中間一圈暗色的通風道，表面兩圈錯開的鑽孔；鐘罩蓋住 JS 那片碟盤。"""
    zd = h - DISC_IN
    rd = r - 0.55 + 0.06
    prof = [(1.1, zd + 0.45), (1.1, zd + 0.85), (2.0, zd + 0.85), (2.42, zd + 0.33), (rd, zd + 0.33), (rd, zd + 0.09), (rd, zd - 0.09), (rd, zd - 0.33), (2.2, zd - 0.33), (2.2, zd + 0.1), (1.95, zd + 0.45)]
    mats = [CAST, CAST, CAST, BRUSHED, BRUSHED, CAVITY, BRUSHED, BRUSHED, CAST, CAST, CAST]
    ob = lathe("disc", prof, mats, 24)
    # 鑽孔：碟面上一圈暗色的淺圓片（不做布林，免得挖出碎面）
    holes = []
    for i in range(10):
        a = i / 10 * TAU
        rr = (2.42 + rd) / 2 + (0.28 if i % 2 else -0.22)
        holes.append(stack((math.cos(a) * rr, math.sin(a) * rr, zd + 0.3), (0, 0, 1), [(0.17, 0), (0.17, 0.05)], 8))
    return [ob, solids("holes", holes, CAVITY)]


# ---------- 輪胎 ----------

TYRE_SEG = 64  # 胎體一圈幾格（外緣 64 段）


def tread_cols(kind):
    """胎面橫向切幾格（光頭胎沒有花紋，不用切那麼細）。"""
    return {"slick": 4, "rally": 2, "aero": 7}.get(kind, 8)


def cell_depth(kind, i, c, n):
    """第 i 格（圓周）、第 c 欄（胎面橫向，0～n-1）往內凹多深；溝都對齊格子，排得整整齊齊。"""
    m = c - (n - 1) / 2  # 離中線幾欄（負的是內側）
    if kind == "aero":
        # 街胎：三條不對稱的直溝，外側肩部每四格一道淺細縫
        if c in (1, 3, 5):
            return 0.3
        if c == n - 1 and i % 8 == 0:
            return 0.14
        return 0
    if kind == "forged":
        # 半熱熔：兩條直溝，其他是大塊的光面
        return 0.26 if c in (2, n - 3) else 0
    if kind == "rain":
        # 雨胎：中央兩欄是直溝，兩側 V 形導水溝每欄往後錯一格
        if c in (3, 4):
            return 0.32
        if (i - int(abs(m))) % 6 == 0:
            return 0.28
        return 0
    if kind == "drift":
        # 甩尾：兩條直溝，中間斜溝、外側肩部大塊
        if c in (2, 5):
            return 0.3
        if c in (3, 4) and (i + c) % 5 == 0:
            return 0.24
        if c in (0, n - 1) and i % 6 == 3:
            return 0.2
        return 0
    return 0  # 光頭胎、越野胎的胎體：完全平滑


def knob(R, base, th, z0, z1, wu, tilt, top=None, root=None):
    """一塊越野胎塊：根部外擴像圓角、頂面收窄倒角，平面是斜的平行四邊形（人字的一半）。"""
    top = top or R
    root = root or base
    def ring(rad, grow):
        pts = []
        for cu, cz in [(-0.42, 0.0), (0.42, 0.0), (0.5, 0.5), (0.42, 1.0), (-0.42, 1.0), (-0.5, 0.5)]:
            z = z0 + (z1 - z0) * cz + (grow if cz > 0.5 else -grow if cz < 0.5 else 0)
            u = cu * (wu + 2 * grow) + tilt * (z - (z0 + z1) / 2)
            a = th + u / R
            pts.append(Vector((math.cos(a) * rad, math.sin(a) * rad, z)))
        return pts

    return loft_data([ring(root - 0.06, 0.13), ring(top - 0.06, -0.04), ring(top, -0.12)])


def knobs(R, h, base):
    """越野胎面：中央兩排人字交錯，胎肩方塊往外延伸到胎壁上緣，十組排得整整齊齊。"""
    out = []
    pitch = TAU / 10
    for i in range(10):
        th = i * pitch
        out.append(knob(R, base, th, -0.44 * h, -0.05 * h, 1.15, 0.35))
        out.append(knob(R, base, th + pitch / 2, 0.05 * h, 0.44 * h, 1.15, -0.35))
        for s in (-1, 1):
            z0, z1 = (0.52 * h, h + 0.05) if s > 0 else (-h - 0.05, -0.52 * h)
            out.append(knob(R - 0.05, base - 0.35, th + (pitch / 2 if s < 0 else 0), z0, z1, 1.3, 0.0, top=R - 0.12, root=base - 0.3))
    return out


def tyre_profile(kind, R, r, h):
    """輪胎斷面（封閉）：[(半徑, z, 種類)…]，種類 t 是胎面欄、w 是胎壁；由外側胎唇繞過胎面到內側胎唇。"""
    knobby = kind == "rally"
    base = R - 0.42 if knobby else R
    bul = 0.16 if knobby else 0.1

    def side(s):
        """一側：胎唇、護圈、平滑的胎壁（一道同心細紋）、圓角胎肩；由胎唇往胎面。"""
        pts = [(r - 0.05, s * (h - 0.55), "w"), (r + 0.18, s * (h - 0.5), "w"), (r + 0.4, s * (h - 0.16), "w"), (r + 0.62, s * (h - 0.2), "w")]
        span = (base - 0.9) - (r + 0.62)
        for f in (0.3, 0.36, 0.42):
            fine = 0.03 if f == 0.36 else 0  # 同心細紋：胎壁上一道淺淺的環
            pts.append((r + 0.62 + span * f, s * (h - 0.12 + bul * math.sin(f * math.pi) - fine), "w"))
        pts += [(base - 0.62, s * (h - 0.05), "w"), (base - 0.3, s * (h - 0.2), "w"), (base - 0.08, s * (h - 0.48), "w")]
        return pts

    n = tread_cols(kind)
    zt = h - 0.72
    tread = [(base, -zt + 2 * zt * c / n, "t") for c in range(n + 1)]
    return side(-1) + tread + side(1)[::-1]


def tyre_mesh(kind, t):
    """輪胎：規則的「斷面×圓周」四邊形網格，法線由斷面解析算出（不經過 Blender 平均），
    胎壁完全平滑；花紋是整格往內推，溝壁另外做成獨立頂點的牆面，溝邊是硬的。"""
    R, r, h = WHEEL_R, WHEEL_R * t["rim"], t["w"] / 2
    prof = tyre_profile(kind, R, r, h)
    m = len(prof)
    seg = TYRE_SEG
    n = tread_cols(kind)
    first_t = next(k for k, p in enumerate(prof) if p[2] == "t")
    # 每個斷面點的 2D 法線：相鄰兩段的外法線平均（斷面是逆時針繞，外法線 = 切線轉 -90 度）
    def seg_n(a, b):
        dr, dz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dr, dz) or 1
        return (dz / L, -dr / L)

    out_sign = 1
    # 確認方向：胎面那段的法線要朝外（半徑變大）
    if seg_n(prof[first_t], prof[first_t + 1])[0] < 0:
        out_sign = -1
    pn = []
    for k in range(m):
        a = seg_n(prof[k - 1], prof[k])
        b = seg_n(prof[k], prof[(k + 1) % m])
        x, y = (a[0] + b[0]) * out_sign, (a[1] + b[1]) * out_sign
        L = math.hypot(x, y) or 1
        pn.append((x / L, y / L))
    pos, nor, ao, index, seen = [], [], [], [], {}

    def vert(key, p, nv, shade):
        i = seen.get(key)
        if i is None:
            i = seen[key] = len(ao)
            pos.extend(round(v, 4) for v in p)
            nor.extend(round(v, 4) for v in nv)
            ao.append(shade)
        return i

    def quad(vs, want):
        """四個頂點索引，依想要的朝向排繞序。"""
        P = [Vector(pos[i * 3:i * 3 + 3]) for i in vs]
        if (P[1] - P[0]).cross(P[2] - P[0]).dot(Vector(want)) < 0:
            vs = vs[::-1]
        index.extend([vs[0], vs[1], vs[2], vs[0], vs[2], vs[3]])

    def depth(i, k):
        k %= m
        if prof[k][2] != "t" or k - first_t >= n:
            return 0
        return cell_depth(kind, i % seg, k - first_t, n)

    def at(i, k, d):
        th = i / seg * TAU
        rad, z, _ = prof[k % m]
        return (math.cos(th) * (rad - d), math.sin(th) * (rad - d), z)

    def nrm(i, k):
        th = i / seg * TAU
        a, b = pn[k % m]
        return (math.cos(th) * a, math.sin(th) * a, b)

    for i in range(seg):
        for k in range(m):
            d = depth(i, k)
            shade = 150 if d else (120 if k == m - 1 else 255)
            ids = [vert((ii % seg, kk % m, d), at(ii, kk, d), nrm(ii, kk), shade) for ii, kk in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
            quad(ids, nrm(i + 0.5, k))
            # 圓周方向的溝壁：這格和下一格深度不同
            d2 = depth(i + 1, k)
            if d != d2:
                th = (i + 1) / seg * TAU
                tang = Vector((-math.sin(th), math.cos(th), 0)) * (1 if d2 > d else -1)
                w = [vert(("wc", i, k, j), at(i + 1, kk, dd), tuple(tang), 185) for j, (kk, dd) in enumerate(((k, d), (k + 1, d), (k + 1, d2), (k, d2)))]
                quad(w, tuple(tang))
            # 胎寬方向的溝壁：這格和隔壁欄深度不同
            d3 = depth(i, k + 1)
            if d != d3:
                a, b = prof[k % m], prof[(k + 1) % m]
                along = Vector((0, 0, 1)) * (1 if d3 > d else -1)
                th = (i + 0.5) / seg * TAU
                w = [vert(("wz", i, k, j), at(ii, k + 1, dd), tuple(along), 185) for j, (ii, dd) in enumerate(((i, d), (i + 1, d), (i + 1, d3), (i, d3)))]
                quad(w, tuple(along))
    count = len(ao)
    return {"pos": pos, "nor": nor, "mat": [RUBBER] * count, "ao": ao, "wear": [0] * count, "index": index}


DIAG = {"aero": (1.2, [(-0.45, -0.3), (0.2, 0.35)]), "rain": (2.0, [(-0.07, 0.07)]), "drift": (1.6, [(-0.45, -0.32), (0.32, 0.45)])}


def tyre_diag(kind, t):
    """街胎、雨胎、甩尾胎：胎面 96 格、胎壁 48 格。胎面的經線依寬度位置加上角度位移，
    每隔一條經線往內推，就是一圈 48 道連續的斜溝（不是一格一格的階梯）；直溝在溝邊多放一圈，溝壁是硬的。
    胎面用面法線（溝線銳利），胎壁用斷面解析法線（完全平滑）。"""
    R, r, h = WHEEL_R, WHEEL_R * t["rim"], t["w"] / 2
    skew_k, grooves = DIAG[kind]
    zt = h - 0.72
    side = [p for p in tyre_profile(kind, R, r, h) if p[2] == "w"]
    half = len(side) // 2
    left, right = side[:half], side[half:]  # 由外側胎唇到胎面、由胎面到內側胎唇
    tread = []  # (z, 直溝深度)
    base = [-zt + 2 * zt * c / 4 for c in range(5)]
    for z in base:
        q = z / h
        if not any(a - 0.04 < q < b + 0.04 for a, b in grooves):
            tread.append((z, 0.0))
    for a, b in grooves:
        tread += [((a - 0.02) * h, 0.0), ((a + 0.01) * h, 0.3), ((b - 0.01) * h, 0.3), ((b + 0.02) * h, 0.0)]
    tread.sort()

    def skew(z):
        """這條緯線的格線往前偏移幾格：兩邊緣是 0（接得回胎壁），往中間越偏越多。"""
        f = 1 - abs(z) / zt
        if kind == "drift":
            return skew_k * math.sin(math.pi * z / zt) * 1.5
        if kind == "aero":
            return skew_k * f * (1.5 if z > 0 else 0.8)
        return skew_k * f * 2.2  # 雨胎：V 形，從中線往兩側斜向後

    seg_t, seg_w = 96, 48
    rings = [(rr, z, seg_w, None) for rr, z, _ in left] + [(R, z, seg_t, d) for z, d in tread] + [(rr, z, seg_w, None) for rr, z, _ in right]
    m = len(rings)
    # 胎壁的解析法線（沿用斷面）
    prof2 = [(rr, z) for rr, z, *_ in rings]

    def n2(k):
        a, b, c = prof2[k - 1], prof2[k], prof2[(k + 1) % m]
        x, y = (c[1] - a[1]), -(c[0] - a[0])
        L = math.hypot(x, y) or 1
        return (x / L, y / L)

    sgn = 1 if n2(half + 1)[0] > 0 else -1
    pos, nor, ao, index, tread_seen = [], [], [], [], {}

    def point(k, i):
        rr, z, seg, d = rings[k % m]
        th = (i + (skew(z) if d is not None else 0)) / seg * TAU
        dep = 0.0
        if d is not None:
            dep = d if d else (0.18 if i % 2 == 0 and abs(z) < zt - 0.05 else 0.0)
        return Vector((math.cos(th) * (rr - dep), math.sin(th) * (rr - dep), z)), th

    def add_tri(P, N, shade):
        base_i = len(ao)
        face = (P[1] - P[0]).cross(P[2] - P[0])
        want = N[0] + N[1] + N[2]
        order = (0, 1, 2) if face.dot(want) >= 0 else (0, 2, 1)
        for o in order:
            pos.extend(round(c, 4) for c in P[o])
            nor.extend(round(c, 4) for c in N[o])
            ao.append(shade)
        index.extend([base_i, base_i + 1, base_i + 2])

    def smooth_n(k, th):
        a, b = n2(k % m)
        return Vector((math.cos(th) * a * sgn, math.sin(th) * a * sgn, b * sgn))

    def sv(k, i):
        """胎壁的頂點：法線由斷面解析算出，同一個位置只放一次。"""
        k %= m
        i %= rings[k][2]
        key = ("w", k, i)
        j = tread_seen.get(key)
        if j is None:
            P, th = point(k, i)
            j = tread_seen[key] = len(ao)
            pos.extend(round(c, 4) for c in P)
            nor.extend(round(c, 4) for c in smooth_n(k, th))
            ao.append(255)
        return j

    def tri_ids(ids):
        P = [Vector(pos[q * 3:q * 3 + 3]) for q in ids]
        N = sum((Vector(nor[q * 3:q * 3 + 3]) for q in ids), Vector())
        if (P[1] - P[0]).cross(P[2] - P[0]).dot(N) < 0:
            ids = [ids[0], ids[2], ids[1]]
        index.extend(ids)

    for k in range(m):
        k2 = (k + 1) % m
        sa, sb = rings[k][2], rings[k2][2]
        tread_band = rings[k][3] is not None and rings[k2][3] is not None
        if sa == sb:
            for i in range(sa):
                (p0, t0), (p1, t1), (p2, t2), (p3, t3) = point(k, i), point(k, i + 1), point(k2, i + 1), point(k2, i)
                if tread_band:
                    # 胎面：每一格一個面法線；同一條斜面帶上下相鄰、角度相近的格子共用頂點，溝壁轉角分開，溝線是銳利的
                    def qn(kk, ii):
                        a0, b0, c0 = point(kk, ii)[0], point(kk, ii + 1)[0], point((kk + 1) % m, ii + 1)[0]
                        fn = (b0 - a0).cross(c0 - a0).normalized()
                        out = Vector((a0.x, a0.y, 0)).normalized()
                        return fn if fn.dot(out) >= 0 else -fn

                    me = qn(k, i)
                    ids = []
                    for kk, ii, P in ((k, i, p0), (k, i + 1, p1), (k2, i + 1, p2), (k2, i, p3)):
                        other = k - 1 if kk == k else k2
                        nn = me
                        if rings[other % m][3] is not None and rings[(other + 1) % m][3] is not None:
                            o = qn(other % m, i)
                            if o.dot(me) > 0.85:
                                nn = (o + me).normalized()
                        key = ("t", kk % m, ii % sa, i, round(nn.x, 2), round(nn.y, 2), round(nn.z, 2))
                        j = tread_seen.get(key)
                        if j is None:
                            j = tread_seen[key] = len(ao)
                            pos.extend(round(c, 4) for c in P)
                            nor.extend(round(c, 4) for c in nn)
                            ao.append(170 if Vector((P.x, P.y, 0)).length < R - 0.1 else 255)
                        ids.append(j)
                    if (p1 - p0).cross(p2 - p0).dot(me) < 0:
                        ids = ids[::-1]
                    index.extend([ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]])
                else:
                    tri_ids([sv(k, i), sv(k, i + 1), sv(k2, i + 1)])
                    tri_ids([sv(k, i), sv(k2, i + 1), sv(k2, i)])
        else:
            # 胎壁 48 格接胎面 96 格：每一格胎壁接兩格胎面
            lo, hi = (k, k2) if sa < sb else (k2, k)
            for j in range(rings[lo][2]):
                A, B = sv(lo, j), sv(lo, j + 1)
                P0, P1, P2 = sv(hi, 2 * j), sv(hi, 2 * j + 1), sv(hi, 2 * j + 2)
                for ids in ((A, P0, P1), (A, P1, B), (B, P1, P2)):
                    tri_ids(list(ids))
    cnt = len(ao)
    return {"pos": pos, "nor": nor, "mat": [RUBBER] * cnt, "ao": ao, "wear": [0] * cnt, "index": index}


def merge(a, b):
    base = len(a["mat"])
    return {k: a[k] + (b[k] if k != "index" else [i + base for i in b[k]]) for k in a}


def tyre(kind, t):
    """輪胎網格資料；越野胎再加上從胎體長出來的胎塊（胎塊之間的胎體是平滑的）。"""
    mesh = tyre_diag(kind, t) if kind in DIAG else tyre_mesh(kind, t)
    if kind == "rally":
        C.reset()
        R, h = WHEEL_R, t["w"] / 2
        ob = solids("knobs", knobs(R, h, R - 0.42), RUBBER)
        C.finish(ob, sharp=38)
        km = C.export([ob], rays=8)
        km["wear"] = [0] * len(km["mat"])
        mesh = merge(mesh, km)
    return mesh


# ---------- 引擎 ----------

def soup(name, part, mat):
    """三角形湯 → 焊接成網格（開口的喇叭口不補洞）。"""
    pos = part["pos"]
    verts = [pos[i:i + 3] for i in range(0, len(pos), 3)]
    ob = C.make(name, verts, [[i, i + 1, i + 2] for i in range(0, len(verts), 3)], mat)
    return ob


def manifold(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    ok = len(bm.faces) > 3 and all(e.is_manifold for e in bm.edges)
    bm.free()
    return ok


# 引擎室標準尺寸（跟 dump.js 的 BAY 一樣）：cx=0、底 y0=0、頂 top=4.2、半寬 7.2
BAY = {"x0": -5.4, "x1": 5.4, "W": 7.2, "top": 4.2}
# 缸排（跟 car-engines.js 一樣）：gap, n, pitch, lean, cy, cw, ch
BANKS = {"v6": (2.55, 3, 3, 0.42, 2.7, 2, 1.5), "v8": (2.9, 4, 2.4, 0.5, 2.5, 2.3, 1.6), "hybrid": (2.6, 3, 2.0, 0.45, 2.6, 2, 1.5), "v10": (3.2, 5, 2.2, 0.5, 2.4, 2.1, 1.5), "turbo": (2.8, 4, 2.05, 0.45, 2.6, 2.1, 1.6)}


def bank_frame(kind, s):
    gap, n, pitch, lean, cy, cw, ch = BANKS[kind]
    phi = -s * lean
    c, sn = math.cos(phi), math.sin(phi)
    to = lambda lx, ly, lz: Vector((s * gap + lx * c - ly * sn, cy + lx * sn + ly * c, lz))
    return to, Vector((-sn, c, 0)), n * pitch, cw, ch, n, pitch


def box_data(center, ax, ay, az, sx, sy, sz):
    c = Vector(center)
    vs = [c + ax * (sx * x) + ay * (sy * y) + az * (sz * z) for z in (-0.5, 0.5) for y in (-0.5, 0.5) for x in (-0.5, 0.5)]
    fs = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
    return vs, fs


def valve_covers(kind):
    """氣門蓋：頂面三條縱向散熱肋、兩側一排螺栓凸台，左排有加油蓋。"""
    ribs, bosses = [], []
    for s in (-1, 1):
        to, up, length, cw, ch, n, pitch = bank_frame(kind, s)
        ax = (to(1, 0, 0) - to(0, 0, 0)).normalized()
        az = Vector((0, 0, 1))
        for k in (-0.28, 0, 0.28):
            ribs.append(box_data(to(k * cw, ch / 2 + 0.05, 0), ax, up, az, 0.12, 0.24, length - 0.9))
        for i in range(n + 1):
            z = (i - n / 2) * pitch * 0.92
            for e in (-1, 1):
                p = to(e * (cw / 2 - 0.05), ch * 0.18, z)
                bosses.append(cyl_data(p - up * 0.1, up, 0.2, 0.17, 0.35 + ch * 0.32, 8))
        if s < 0:
            p = to(-0.25 * cw, ch / 2, -length / 2 + 1.2)
            bosses.append(stack(p, up, [(0.42, 0), (0.42, 0.32), (0.3, 0.44)], 16))  # 加油蓋
    return ribs, bosses


def clamp(p, d, r):
    """管夾：薄環加一顆螺絲。"""
    return [cyl_data(Vector(p) - Vector(d).normalized() * 0.08, d, r + 0.07, r + 0.07, 0.16, 10), cyl_data(Vector(p) + Vector(d).orthogonal().normalized() * (r + 0.05), Vector(d).orthogonal(), 0.07, 0.07, 0.18, 6)]


def volute(cx, cy, cz, s):
    """渦輪蝸殼：管徑跟著角度漸大的螺旋，最後收成出口；中央是壓縮機進氣口。"""
    rings = []
    turns = 30
    for k in range(turns + 1):
        f = k / turns
        a = f * TAU * 0.95
        tube = 0.18 + 0.45 * f
        rc = 0.62 + tube + 0.1 * f  # 管子貼著中心體外面繞，越繞越粗
        c = Vector((cx + math.cos(a) * rc, cy, cz + s * math.sin(a) * rc))
        tng = Vector((-math.sin(a), 0, s * math.cos(a))).normalized()
        out = Vector((math.cos(a), 0, s * math.sin(a)))
        rings.append([c + (out * math.cos(j / 12 * TAU) + Vector((0, 1, 0)) * math.sin(j / 12 * TAU)) * tube for j in range(12)])
    # 出口：沿最後的切線伸直
    last = rings[-1]
    c_last = sum(last, Vector()) / len(last)
    tng = (c_last - sum(rings[-2], Vector()) / 12).normalized()
    for d in (0.8, 1.6):
        rings.append([v + tng * d for v in last])
    parts = [loft_data(rings)]
    # 蝸殼中心體往上收成壓縮機進氣口，口緣一圈加厚
    parts.append(stack((cx, cy - 0.45, cz), (0, 1, 0), [(0.7, 0), (0.7, 0.9), (0.55, 0.95), (0.5, 1.6), (0.6, 1.62), (0.6, 1.75), (0.42, 1.75)], 24))
    return parts


def engine_extra(kind):
    """在 car-engines.js 的造型上補細節：(融進鑄件的實體清單, 材質)。"""
    out = []
    x0, x1, W, top = BAY["x0"], BAY["x1"], BAY["W"], BAY["top"]
    # 引擎室底部的隔熱層：鋁箔板加一排壓紋
    plate = [box_data((0, 0.86, 0), Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)), 10.4, 0.12, 2 * W - 1.6)]
    plate += [box_data((x, 0.94, 0), Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)), 0.16, 0.08, 2 * W - 2.2) for x in [-4.6 + i * 0.92 for i in range(11)]]
    out.append((plate, POLISHED))
    # 撐桿的車削接頭：桿端的球頭座和鎖緊螺帽
    z = W - 1
    joints = []
    for x in (x0 + 0.9, x1 - 0.9):
        for s in (-1, 1):
            joints.append(cyl_data((x, top - 0.2, z * s), (0, 1, 0), 0.38, 0.38, 0.4, 12))
            joints.append(cyl_data((x, 1.0, z * s), (0, 1, 0), 0.45, 0.36, 0.45, 12))
            joints.append(cyl_data((x, 1.6, z * s), (0, 1, 0), 0.34, 0.34, 0.25, 6))
    out.append((joints, POLISHED))
    if kind in BANKS:
        ribs, bosses = valve_covers(kind)
        head = WRINKLE if kind == "v8" else CAST
        out.append((ribs, head))
        out.append((bosses, BRUSHED))
    clamps = []
    if kind in ("v6", "hybrid"):
        clamps += clamp((x1 - 1, 1.8, W - 1.4), (-0.4, 1, -1), 0.25)
    if kind == "v8":
        clamps += clamp((x0 + 1, 1.6, -W + 1.6), (0.4, 1, 0.6), 0.3)
        clamps += clamp((-0.6, top - 0.9, -4.4), (1, 0, 0.6), 0.3)
    if kind == "flat":
        clamps += clamp((x1 - 1, 1.6, -1), (-0.3, 1, -1), 0.25)
        for s in (-1, 1):
            clamps += clamp((0, top - 1.75, s * 2.85), (0, -0.4, s), 0.45)
    if kind == "hybrid":
        # 橘色高壓線兩端的接頭
        conns = []
        for p, d in (((0.4, top - 0.8, 2.9), (0.5, 0.3, 0.5)), ((0.2, top - 0.4, 5.3 - 1.3), (0, 0, 1)), ((-0.8, top - 1.1, -2.9), (-0.4, 0.3, -0.5)), ((-0.6, 3.4, -5.3 + 1.4), (0, 0, -1))):
            conns.append(cyl_data(Vector(p) - Vector(d).normalized() * 0.25, d, 0.42, 0.42, 0.5, 10))
        out.append((conns, 10))  # 方向燈那格是橘色
        # 馬達外殼的散熱環
        fins = [cyl_data((0, 2.1, -5.3 - 1.0 + i * 0.32), (0, 0, 1), 1.62, 1.62, 0.12, 24) for i in range(7)]
        out.append((fins, BRUSHED))
    if kind == "turbo":
        vol = []
        for s in (-1, 1):
            vol += volute(-0.3, 2.4, 5.45 * s, s)
        out.append((vol, WRINKLE))
    if kind == "v10":
        # 喇叭口的濾網：口上一片淺圓頂加十字細線
        screens = []
        for s in (-1, 1):
            for i in range(5):
                # 濾網縮在喇叭口裡：淺圓頂＋十字細線，薄邊的口緣還看得到
                p = Vector((s * 1.15, top - 2.1 + 1.6, (i - 2) * 2.2))
                screens.append(stack(p, (0, 1, 0), [(0.7, 0), (0.62, 0.12), (0.3, 0.2)], 16))
                for ang in (0, math.pi / 2):
                    d = Vector((math.cos(ang), 0, math.sin(ang)))
                    screens.append(cyl_data(p + Vector((0, 0.18, 0)) - d * 0.68, d, 0.035, 0.035, 1.36, 4))
        out.append((screens, BRUSHED))
    if clamps:
        out.append((clamps, POLISHED))
    return out


def engine(kind, parts):
    """引擎：零件融成一塊鑄件；開口的薄件（喇叭口內側）保留原樣。"""
    C.reset()
    body, loose = None, []
    for i, p in enumerate(parts):
        t, mat, name = p["type"], p["mat"], f"e{i}"
        if mat == PAINT:
            mat = WRINKLE  # 引擎的代表色是縐紋烤漆，不是車身那種亮面
        if kind == "turbo" and t == "soup" and p["mat"] == PAINT:
            continue  # 蝸殼改成這裡做的真正漸縮螺旋
        if t == "box":
            ob = C.box(name, p["size"], p["pos"], p.get("rot"), mat)
        elif t == "cyl":
            ob = C.cylinder(name, p["rt"], p["rb"], p["h"], p["pos"], p.get("rot"), mat, max(12, min(32, p.get("seg") or 12)))
        elif t == "bar":
            ob = C.capsule(name, p["a"], p["b"], max(0.16, p["r"]), mat, 8)
        elif t == "soup":
            ob = soup(name, p, mat)
        else:
            continue
        if not manifold(ob):
            loose.append(ob)
        elif body is None:
            body = ob
        else:
            C.apply_boolean(body, ob, "UNION")
    for k, (pieces, mat) in enumerate(engine_extra(kind)):
        C.apply_boolean(body, solids(f"x{k}", pieces, mat), "UNION")
    return finish_within([body] + loose, ENGINE_LIMIT, 0.05)


def count(obs):
    return sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons)


def finish_within(obs, limit, bevel, sharp=42.0):
    """倒角放得下才做（超過就不倒角），不做事後簡化，免得面被壓皺出現三角形陰影。"""
    keeps = [o.data.copy() for o in obs]
    for o in obs:
        C.finish(o, bevel=bevel if manifold(o) else 0, angle=40, sharp=sharp)
    if count(obs) > limit:
        for o, k in zip(obs, keeps):
            o.data = k
            C.finish(o, sharp=sharp)
    if count(obs) > limit:
        print(f"超過面數上限 {count(obs)} > {limit}")
    return obs


def main():
    src, dst = sys.argv[sys.argv.index("--") + 1:][:2]
    only = [s for s in os.environ.get("KART_ONLY", "").split(",") if s]
    want = lambda name: not only or name in only
    with open(os.path.join(src, "parts.json"), encoding="utf-8") as f:
        data = json.load(f)
    meshes = {}
    for kind, t in data["tyres"].items():
        if want(f"rim-{kind}"):
            m = meshes[f"rim-{kind}"] = rim(kind, t)
            print(f"完成 輪圈 {kind}：{len(m['index']) // 3} 面")
        if want(f"tyre-{kind}"):
            m = meshes[f"tyre-{kind}"] = tyre(kind, t)
            print(f"完成 輪胎 {kind}：{len(m['index']) // 3} 面")
    for kind, parts in data["engines"].items():
        if want(f"eng-{kind}"):
            m = meshes[f"eng-{kind}"] = C.export(engine(kind, parts), rays=10, wear_angle=62)
            print(f"完成 引擎 {kind}：{len(m['index']) // 3} 面")
    C.save(os.path.join(dst, "parts-high.mesh.json"), meshes)


main()
