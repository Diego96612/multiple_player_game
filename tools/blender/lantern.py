"""天燈山城的建築：老街房屋三款、寺廟、七層寶塔、六角涼亭（house_kit 擬真版），石燈籠、燈籠柱（舊流程）。

用法：blender -b --factory-startup --python lantern.py -- 輸出.scene.json
座標和遊戲一樣（y 向上、正面朝 +z），一個單位約 10 公分；名稱、原點、佔地、門面方向對齊舊版，擺放位置不用改。
老街房屋與三座地標用 house_kit.py 建，精緻版寫進 lantern.bin、-low 版寫進 lantern-low.bin（遠處與手機用）。
造型參考台灣與東亞老街、廟宇的實景照片（只看比例、構造與舊化，照片沒有放進專案，店名、字、商標都沒有照抄）。

材質鍵（遊戲端 house-materials.js 的 HOUSE_LOOKS.lantern 與 lantern-scape.js 的牆面鉤子換照片材質）：
    wall 白灰牆、ashlar 石作（窗框、柱珠、石雕、台階）、roof 灰瓦、timber 舊木、paint 油漆木作（深紅窗扇、彩繪）、
    brick 紅磚（照片材質）、oldtile 橘紅陶瓦（照片材質）、stone 粗石牆基（照片材質）、tile 琉璃瓦（寶塔、涼亭的綠瓦，程式材質）、
    iron 鎏金木雕、門釘、香爐裝飾（遊戲端是帶一點金屬感的油漆材質，金色靠頂點色）、glow 燈籠。照片材質本身有顏色，頂點色一律用接近中性的淺色加色差。
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import *  # noqa: E402,F401,F403
import common as c  # noqa: E402
import house_kit as hk  # noqa: E402
from lettering import text  # noqa: E402

TAU = math.tau
UP = Vector((0, 1, 0))
GOLD = 0xD8A83C
WARM = 0xFFC56A
STONE = 0xB0AA9C
# 照片材質的頂點色：接近中性的淺色，色差靠逐片明暗
NEUTRAL = 0xece6dc
BRICK_N = 0xf2e8e0       # 紅磚照片本身就是紅的，頂點色只給淺暖白
CLAY_N = hk.TILE_NEUTRAL  # 橘紅陶瓦
GREY_N = 0xf4f4f0        # 灰瓦（照片本身是灰的，頂點色給接近白的淺灰，暗了會整片發黑）
WOOD_N = 0xe6d8c6        # 舊木（照片是灰褐色木板）
GRANITE = 0xc4c0b8       # 花崗石（白灰牆照片縮小、偏灰）
DARK_RED = 0x6e2018      # 深紅木窗扇（油漆，程式材質）
LACQUER = 0xa62a1c       # 朱漆柱
MOSS = 0x8c9a6a


def low():
    return hk.is_low()


def seg(n):
    """看得到的圓弧段數：精緻版至少 24 段（小零件可以給少一點），-low 版大幅減少。"""
    return max(4, n // 4) if low() else n


# ---------- 小工具 ----------
def place(vf, pos=(0, 0, 0), yaw=0.0, tilt=None):
    """本地頂點繞 y 轉 yaw（0 時本地 +z 朝世界 +z）、平移到 pos。"""
    m = Matrix.Rotation(yaw, 3, "Y")
    if tilt is not None:
        m = m @ tilt
    return hk.transform(vf, m, pos)


def loft(path, section, scale=None, up=None, closed=True, caps=True):
    """沿路徑 path（世界座標）掃出斷面 section（[(側向, 上下)…]）；scale(t) 讓斷面沿路徑縮放。"""
    pts = [Vector(p) for p in path]
    n = len(pts)
    rings = []
    for i, p in enumerate(pts):
        a = pts[max(0, i - 1)]
        b = pts[min(n - 1, i + 1)]
        t = (b - a).normalized()
        u = up(i / max(1, n - 1)) if callable(up) else (up or UP)
        side = t.cross(u)
        if side.length < 1e-4:
            side = t.cross(Vector((1, 0, 0)))
        side.normalize()
        upv = side.cross(t).normalized()
        k = scale(i / max(1, n - 1)) if scale else 1.0
        rings.append([tuple(p + side * sx * k + upv * sy * k) for sx, sy in section])
    m = len(section)
    verts = [q for r in rings for q in r]
    faces = []
    last = m if closed else m - 1
    for i in range(n - 1):
        for j in range(last):
            a, b = i * m + j, i * m + (j + 1) % m
            faces.append([a, a + m, b + m, b])
    if caps and closed:
        faces.append(list(range(m))[::-1])
        faces.append([(n - 1) * m + j for j in range(m)])
    return verts, faces


def round_rect(w, h, r, n=3, y0=0.0):
    """圓角長方形斷面（中心在 (0, y0 + h/2)），逆時針。"""
    r = min(r, w / 2 - 0.01, h / 2 - 0.01)
    out = []
    for cx, cy, a0 in ((w / 2 - r, r, -math.pi / 2), (w / 2 - r, h - r, 0), (-w / 2 + r, h - r, math.pi / 2), (-w / 2 + r, r, math.pi)):
        for i in range(n + 1):
            a = a0 + math.pi / 2 * i / n
            out.append((cx + math.cos(a) * r, y0 + cy + math.sin(a) * r))
    return out


def circle(r, n, cx=0.0, cy=0.0):
    return [(cx + math.cos(i / n * TAU) * r, cy + math.sin(i / n * TAU) * r) for i in range(n)]


def disc(r, n, depth, back=True):
    """圓餅（本地：面朝 +z，前面在 z=depth）。"""
    return hk.extrude(circle(r, n), 0, depth, cap_back=back)


def lathe_at(profile, n, pos):
    v, f = hk.lathe(profile, n)
    return [(p[0] + pos[0], p[1] + pos[1], p[2] + pos[2]) for p in v], f


def closed_lathe(profile, n, pos):
    """車削體加上上下封口（柱珠、甕這種看得到頂的東西）。"""
    v, f = hk.lathe(profile, n)
    m = len(profile)
    f = list(f) + [list(range(n))[::-1], [(m - 1) * n + i for i in range(n)]]
    return [(p[0] + pos[0], p[1] + pos[1], p[2] + pos[2]) for p in v], f


def tone(color, rnd, spread=0.08):
    return hk.shade(color, 1 + rnd.uniform(-spread, spread))


def glyphs(body, style, width, height, pos, turn, color, depth=0.6, key="paint"):
    """立體字：沿用 lettering.py 的筆畫（不用字型檔），做好以後搬進 house_kit 的零件表。"""
    n0 = len(sc.parts)
    text(body, style, width, height, pos, turn, color, depth=depth, key=key)
    for k, col, ob in sc.parts[n0:]:
        me = ob.data
        hk.emit(k, col, ([tuple(v.co) for v in me.vertices], [list(p.vertices) for p in me.polygons]), solid=False, sharp=50)
        bpy.data.objects.remove(ob)
    del sc.parts[n0:]


def blob(elements, key, color, res=0.4, tris=2400, frame=None, sharp=75):
    """metaball 雕塑（石獅、龍身這種有機的形狀）：轉成網格再減面到 tris 個三角形左右。
    elements：[(種類, 中心, 半徑, (sx, sy, sz), 旋轉四元數或 None, 負的)…]，種類 BALL、ELLIPSOID、CAPSULE。"""
    mb = bpy.data.metaballs.new("blob")
    mb.resolution = res * (2.2 if low() else 1.0)
    mb.render_resolution = mb.resolution
    mb.threshold = 0.6
    for e in elements:
        kind, co, r = e[0], e[1], e[2]
        size = e[3] if len(e) > 3 and e[3] else (1, 1, 1)
        q = e[4] if len(e) > 4 else None
        neg = e[5] if len(e) > 5 else False
        el = mb.elements.new(type=kind)
        el.co = co
        el.radius = r
        el.size_x, el.size_y, el.size_z = size
        if q is not None:
            el.rotation = q
        el.use_negative = bool(neg)
    ob = bpy.data.objects.new("blob", mb)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    bpy.data.metaballs.remove(mb)
    have = sum(len(p.vertices) - 2 for p in me.polygons)
    want = max(60, tris // (12 if low() else 1))
    if have > want:
        o2 = bpy.data.objects.new("blobm", me)
        bpy.context.scene.collection.objects.link(o2)
        md = o2.modifiers.new("d", "DECIMATE")
        md.ratio = want / have
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(o2.evaluated_get(dg))
        bpy.data.objects.remove(o2)
        bpy.data.meshes.remove(me)
        me = me2
    vf = ([tuple(v.co) for v in me.vertices], [list(p.vertices) for p in me.polygons])
    bpy.data.meshes.remove(me)
    hk.emit(key, color, vf, frame, sharp=sharp)


def ball(co, r):
    return ("BALL", co, r)


def ell(co, r, size, q=None):
    return ("ELLIPSOID", co, r, size, q)


def cap(a, b, r):
    """兩點之間的膠囊（metaball 的 CAPSULE 沿本地 x，長度 2*size_x）。"""
    a, b = Vector(a), Vector(b)
    d = b - a
    q = Vector((1, 0, 0)).rotation_difference(d.normalized()) if d.length > 1e-4 else None
    return ("CAPSULE", tuple((a + b) / 2), r, (max(0.01, d.length / 2), 1, 1), q)


def red_lantern(pos, s=1.0, color=0xE8401F, frame=None):
    """紅燈籠：鼓形燈身（車削，有細細的竹骨）、上下金圈、流蘇、吊繩。"""
    x, y, z = pos
    n = 8 if low() else 24
    line = [(0.9, -2.3), (1.75, -1.95), (2.35, -1.2), (2.6, 0), (2.35, 1.2), (1.75, 1.95), (0.9, 2.3)]
    if low():
        line = line[::2]
    # 燈身：24 段，每隔一段往外鼓一點，就是一根根縱向的竹骨稜線（12 根）
    rib = 0.0 if low() else 0.045
    verts = []
    for r, h in line:
        bulge = 1 - abs(h) / 2.4
        for i in range(n):
            a = i / n * TAU
            rr = r * s * (1 + rib * bulge * (1 if i % 2 == 0 else -0.4))
            verts.append((x + math.cos(a) * rr, y + h * s, z + math.sin(a) * rr))
    m = len(line)
    faces = [[j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n] for j in range(m - 1) for i in range(n)]
    faces += [list(range(n))[::-1], [(m - 1) * n + i for i in range(n)]]
    hk.emit("glow", color, (verts, faces), frame, sharp=60)
    for h in (-2.5, 2.3):
        hk.emit("paint", GOLD, closed_lathe([(1.05 * s, 0), (1.05 * s, 0.5 * s)], seg(16), (x, y + h * s - 0.25 * s, z)), frame, sharp=50)
    if low():
        return
    hk.emit("paint", 0xc8282a, closed_lathe([(0.2 * s, 0), (0.45 * s, 2.2 * s), (0.05 * s, 2.3 * s)], 8, (x, y - 5.0 * s, z)), frame)
    hk.emit("timber", 0x3a2418, hk.tube([(x, y + 2.8 * s, z), (x, y + 4.6 * s, z)], 0.12 * s, 5), frame)


# ---------- 曲面瓦頂 ----------
def surface(P, nu, nv, u0=0.0, u1=1.0, v0=0.0, v1=1.0, want=UP):
    """參數曲面 P(u, v) 切成 nu × nv 格。"""
    verts = [tuple(P(u0 + (u1 - u0) * i / nu, v0 + (v1 - v0) * j / nv)) for j in range(nv + 1) for i in range(nu + 1)]
    faces = [[j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i] for j in range(nv) for i in range(nu)]
    return hk.orient((verts, faces), want)


def lay_tiles(P, cols, key, base, rnd, r=0.78, course=5.0, vmax=lambda u: 1.0, u0=0.0, u1=1.0, moss=0.0, caps=True,
              drip=True, cap_key=None, cap_color=None, cap_n=16, lift=0.45, tile_seg=6, tones=None):
    # r 是筒瓦半徑：真實的筒瓦約 12～15 公分寬、每壟間距約 25 公分，所以 r 約是間距的四分之一
    """在曲面 P 上一列列鋪筒瓦：每片有色差、錯位，簷口一排圓瓦當，瓦當之間掛滴水；moss 是長苔的機率。"""
    if low():
        return
    cap_key = cap_key or key
    du = 0.5 / max(cols, 1) / 4
    for i in range(cols):
        u = u0 + (u1 - u0) * (i + 0.5) / cols + rnd.uniform(-0.1, 0.1) * (u1 - u0) / cols
        top = vmax(u)
        if top < 0.06:
            continue
        # 沿 v 量弧長，切成一片片
        samples = [P(u, top * k / 24) for k in range(25)]
        acc = [0.0]
        for a, b in zip(samples, samples[1:]):
            acc.append(acc[-1] + (b - a).length)
        L = acc[-1]
        if L < 1.0:
            continue

        def at_len(s):
            for k in range(24):
                if acc[k + 1] >= s:
                    t = (s - acc[k]) / max(1e-6, acc[k + 1] - acc[k])
                    return top * (k + t) / 24
            return top

        s = -0.3
        j = 0
        while s < L - 0.6:
            ln = min(course + 0.5, L - s + 0.2)
            va, vb = at_len(max(0.0, s)), at_len(min(L, s + ln))
            p0, p1 = P(u, va), P(u, vb)
            along = p1 - p0
            if along.length < 0.2:
                break
            along.normalize()
            across = P(min(1, u + du), va) - P(max(0, u - du), va)
            across -= along * across.dot(along)
            if across.length < 1e-5:
                break
            across.normalize()
            nrm = across.cross(along)
            if nrm.y < 0:
                nrm, across = -nrm, -across
            k = rnd.uniform(0.84, 1.1)
            col = hk.shade(hk.mix(base, rnd.choice(tones or hk.TILE_TONES), rnd.uniform(0.1, 0.6)), k)
            if moss and rnd.random() < moss * (1.4 if j > 0 else 0.6):
                col = hk.mix(col, MOSS, rnd.uniform(0.3, 0.6))
            tv, tf = hk._tile((p1 - p0).length + 0.5, r * rnd.uniform(0.95, 1.05), 0.86, tile_seg, head=j == 0)
            o = p0 + nrm * (lift + 0.05 * (j % 2))
            basis = Matrix((across, along, nrm)).transposed()
            tw = Matrix.Rotation(rnd.uniform(-0.025, 0.025), 3, "Z")
            hk.emit(key, col, ([tuple(o + basis @ (tw @ Vector(q))) for q in tv], tf), None, sharp=70, solid=False, ao=0.4)
            if j == 0 and caps:
                # 瓦當：和筒瓦同寬的圓餅，面朝下坡，蓋住筒瓦的口
                cv, cf = disc(r * 0.96, cap_n, 0.35, back=False)
                cc = cap_color if cap_color is not None else hk.shade(col, 0.92)
                m = Matrix((across, nrm, -along)).transposed()
                cen = o + nrm * (r * 0.3) - along * 0.15
                hk.emit(cap_key, cc, ([tuple(cen + m @ Vector(q)) for q in cv], cf), None, sharp=50, ao=0.5)
                if drip:
                    # 滴水：瓦當之間往下垂的三角瓦片
                    gap = (u1 - u0) / cols * 0.5
                    q0, q1 = P(max(0, u - gap), va), P(min(1, u + gap), va)
                    mid = (p0 + P(min(1, u + gap * 2), va)) / 2
                    w = (q1 - q0).length * 0.42
                    side = across
                    tip = mid - along * 0.6 - UP * 0.9
                    dv = [mid - side * w + nrm * 0.15, mid + side * w + nrm * 0.15, tip + side * w * 0.35, tip - side * w * 0.35]
                    dv2 = [q - along * 0.25 for q in dv]
                    hk.emit(key, hk.shade(col, 0.85), ([tuple(q) for q in dv + dv2], [[0, 1, 2, 3], [7, 6, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]]), None, sharp=40, ao=0.5)
            s += course
            j += 1


def inset_edge(P, n, d=1.1, drop=0.25):
    """簷口線往屋內收 d、往下壓 drop 的一串點：封簷板（連簷）放在這裡，瓦當和滴水才會整個留在板子前面，
    不會從板子裡穿出來。"""
    out = []
    for i in range(n + 1):
        u = i / n
        step = (P(u, 0.05) - P(u, 0.0)).length / 0.05
        out.append(P(u, min(0.3, d / max(step, 1e-3))) - UP * drop)
    return out


def eave_under(P, nu, key="paint", color=0x6a4a34, depth=0.22, thick=1.4, rafters=True, rnd=None, r=0.55, step=2.4, fascia=0x4a3020, fascia_key="paint"):
    """簷口：屋面板底下的封板、一根根外露的圓椽頭、連簷板。
    簷下光線暗，貼木紋照片近看會是一粒粒白點，所以用上過油的深褐色油漆木作（程式材質，沒有照片雜點）。"""
    if low():
        return
    under = lambda u, v: P(u, v) - UP * thick
    hk.emit(key, color, surface(under, nu, 2, v1=depth, want=-UP), None, solid=False, sharp=60)
    # 連簷：簷口邊一道木條
    edge = inset_edge(P, nu)
    hk.emit(fascia_key, fascia, loft(edge, [(-0.35, -thick - 0.4), (0.35, -thick - 0.4), (0.35, 0.0), (-0.35, 0.0)], closed=True, caps=True), None, sharp=50)
    if not rafters:
        return
    L = sum((b - a).length for a, b in zip(edge, edge[1:]))
    n = max(2, int(L / step))
    for i in range(n):
        u = (i + 0.5) / n
        a = P(u, 0.0) - UP * (thick + 0.3)
        b = P(u, depth * 0.8) - UP * (thick + 0.3)
        d = (a - b).normalized()
        hk.emit("paint", hk.shade(0x6a4a30, rnd.uniform(0.85, 1.1) if rnd else 1.0), hk.tube([tuple(b), tuple(a + d * 0.6)], r, 12), None, sharp=60)


def ridge_line(path, body_key="ashlar", body=0xe8e2d6, cap_key="oldtile", cap_color=CLAY_N, w=2.2, h=2.6, scale=None):
    """屋脊：白灰脊身（圓角斷面）＋上面一道脊瓦。"""
    nr = 1 if low() else 2
    hk.emit(body_key, body, loft(path, round_rect(w, h, 0.5, nr, -h * 0.35), scale=scale), None, sharp=60)
    if not low():
        top = [Vector(p) + UP * (h * 0.65) for p in path]
        hk.emit(cap_key, cap_color, loft(top, [(math.cos(a) * w * 0.42, math.sin(a) * w * 0.32) for a in [i / 6 * math.pi for i in range(7)]] + [(-w * 0.42, -0.2), (w * 0.42, -0.2)], scale=scale), None, sharp=70, ao=0.6)


def swallow_tail(end, out, side, size=1.0, key="ashlar", color=0xe8e2d6, tip_key=None, tip_color=None, fork=True):
    """燕尾：屋脊尾端往上翹、往外分岔成兩支收尖的尾巴。end 是脊端、out 是往外的水平方向、side 是橫向。"""
    end, out, side = Vector(end), Vector(out).normalized(), Vector(side).normalized()
    tip_key = tip_key or key
    tip_color = tip_color if tip_color is not None else color
    n = 2 if low() else 7   # -low 版也做（簡化成一支），外框才和精緻版一樣大
    for k in ((0,) if low() else (-1, 1) if fork else (0,)):
        pts = []
        for i in range(n + 1):
            t = i / n
            pts.append(end + out * (7.5 * size * t) + UP * (size * (0.8 * t + 5.5 * t ** 2.4)) + side * k * (size * 1.4 * t ** 1.6))
        wide = 2.0 if fork else 2.6
        hk.emit(tip_key, tip_color, loft(pts, round_rect(wide * size, 2.0 * size, 0.7 * size, 1, -1.0 * size), scale=lambda t: 1 - 0.8 * t ** 1.3), None, sharp=70)


# ---------- 門、窗 ----------
def lattice_leaf(f, x, y, w, h, color, key="timber", seed=1, pattern="grid", room=True, lit=False, z=0.0, glass=True):
    """一扇格扇門：外框、上半格心（直櫺或方格）、中間縧環板、下半裙板（凸起門板），格心後面是紙或玻璃與室內。"""
    rnd = random.Random(seed)
    if low():
        hk.emit(key, color, hk.cuboid(x - w / 2, x + w / 2, y, y + h, z - 0.4, z, skip=("back",)), f)
        return
    fr = 0.75
    col = lambda: tone(color, rnd, 0.06)
    parts = [hk.bevel_box(fr, h, 0.8, 0.12, (x - w / 2 + fr / 2, y, z - 0.4)), hk.bevel_box(fr, h, 0.8, 0.12, (x + w / 2 - fr / 2, y, z - 0.4))]
    split = y + h * 0.38
    for yy in (y, split - 0.7, split + 2.4, y + h - fr):
        parts.append(hk.bevel_box(w - 2 * fr, fr, 0.75, 0.12, (x, yy, z - 0.4)))
    hk.emit(key, col(), hk.merge(*parts), f, sharp=40)
    # 裙板：凸起的門板，四邊斜面
    pw, ph = w - 2 * fr - 0.8, split - 0.7 - y - fr - 0.8
    if ph > 1:
        v = [(-pw / 2, 0, 0), (pw / 2, 0, 0), (pw / 2, ph, 0), (-pw / 2, ph, 0), (-pw / 2 + 0.6, 0.6, 0.35), (pw / 2 - 0.6, 0.6, 0.35), (pw / 2 - 0.6, ph - 0.6, 0.35), (-pw / 2 + 0.6, ph - 0.6, 0.35)]
        fc = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]]
        hk.emit(key, col(), ([(p[0] + x, p[1] + y + fr + 0.4, p[2] + z - 0.75) for p in v], fc), f, sharp=30)
    # 縧環板：小橫板
    hk.emit(key, col(), hk.bevel_box(w - 2 * fr - 0.6, 2.0, 0.4, 0.1, (x, split + 0.2, z - 0.7)), f)
    # 格心
    gy0, gy1 = split + 2.4 + fr, y + h - fr
    gx0, gx1 = x - w / 2 + fr, x + w / 2 - fr
    bars = []
    if pattern == "grid":
        nx, ny = 3, max(3, int((gy1 - gy0) / 2.2))
        for i in range(1, nx):
            xx = gx0 + (gx1 - gx0) * i / nx
            bars.append(hk.cuboid(xx - 0.16, xx + 0.16, gy0, gy1, z - 0.62, z - 0.25))
        for j in range(1, ny):
            yy = gy0 + (gy1 - gy0) * j / ny
            bars.append(hk.cuboid(gx0, gx1, yy - 0.16, yy + 0.16, z - 0.6, z - 0.27))
    else:   # 直櫺
        nx = max(4, int((gx1 - gx0) / 1.1))
        for i in range(1, nx):
            xx = gx0 + (gx1 - gx0) * i / nx
            bars.append(hk.cuboid(xx - 0.2, xx + 0.2, gy0, gy1, z - 0.65, z - 0.2))
        yy = (gy0 + gy1) / 2
        bars.append(hk.cuboid(gx0, gx1, yy - 0.2, yy + 0.2, z - 0.6, z - 0.3))
    hk.emit(key, col(), hk.merge(*bars), f, sharp=50)
    if glass:
        hk.emit("pane", 0x2b3a44, hk.fill([(gx0, gy0), (gx1, gy0), (gx1, gy1), (gx0, gy1)], z - 0.75), f, solid=False)
    if room:
        hk.emit("roomlit" if lit else "room", hk.mix(0x1c1a18, 0x3a2a1e, rnd.random()), hk.fill([(gx0, gy0), (gx1, gy0), (gx1, gy1), (gx0, gy1)], z - 4.0), f, solid=False)
        if rnd.random() < 0.7:
            # 紙糊格心後面半掩的布簾
            hk.emit("cloth/double", rnd.choice([0xe8dcc4, 0xd8c8a8, 0xc84a32]), hk.fill([(gx0 + 0.2, gy0 + (gy1 - gy0) * rnd.uniform(0.3, 0.6)), (gx1 - 0.2, gy0 + (gy1 - gy0) * 0.5), (gx1 - 0.2, gy1), (gx0 + 0.2, gy1)], z - 1.4), f, solid=False)


def lattice_door(f, x, y, w, h, leaves=4, color=WOOD_N, key="timber", frame_key="ashlar", frame=GRANITE, seed=3, lit=False, depth=3.0, ajar=1, pattern="grid"):
    """一樘格扇門：挖洞、石門框（或木框）、門檻、門楣，幾扇格扇門，其中一扇推開一點看得到室內。"""
    rnd = random.Random(seed)
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    hk.cut(f, pts, depth + 1.5)
    if low():
        hk.emit(key, color, hk.fill(pts, 0.15), f, solid=False)
        hk.emit(frame_key, frame, hk.fill([(x - w / 2 - 1.2, y + h), (x + w / 2 + 1.2, y + h), (x + w / 2 + 1.2, y + h + 1.4), (x - w / 2 - 1.2, y + h + 1.4)], 0.2), f, solid=False)
        return
    # 門框：方石條，外緣倒角
    sec = [(-0.15, -depth - 0.2), (-0.15, 0.25), (1.3, 0.25), (1.6, 0.0), (1.6, -0.3)]
    hk.emit(frame_key, frame, hk.sweep(pts, sec), f, sharp=40)
    hk.emit(frame_key, hk.shade(frame, 0.95), hk.bevel_box(w + 2.0, 1.1, depth + 1.2, 0.2, (x, y - 0.6, -depth / 2 + 0.3)), f, sharp=40)  # 門檻
    lw = w / leaves
    for i in range(leaves):
        lx = x - w / 2 + lw * (i + 0.5)
        if i == ajar:
            # 推開的那一扇：繞外側鉸鍊轉開
            vfh = len(hk.S.parts)
            lattice_leaf(f, lx, y + 0.1, lw - 0.15, h - 0.2, color, key, seed * 7 + i, pattern, room=False, z=-depth + 0.8)
            hinge = f.at(lx - lw / 2, 0, -depth + 0.8)
            m = Matrix.Rotation(f.yaw, 3, "Y") @ Matrix.Rotation(0.9, 3, "Y") @ Matrix.Rotation(-f.yaw, 3, "Y")
            for p in hk.S.parts[vfh:]:
                p["v"] = [hinge + m @ (q - hinge) for q in p["v"]]
        else:
            lattice_leaf(f, lx, y + 0.1, lw - 0.15, h - 0.2, color, key, seed * 7 + i, pattern, room=False, z=-depth + 0.8, glass=True)
    back = -depth - 6.0
    hk.emit("roomlit" if lit else "room", hk.mix(0x1c1a18, 0x30261c, rnd.random()), hk.fill(pts, back), f, solid=False)
    # 室內：一張供桌、一盞燈的剪影
    hk.emit("room", 0x3a2c20, hk.cuboid(x - 3, x + 3, y, y + 5, back + 0.3, back + 2.2), f)


def bar_window(f, x, y, w, h, frame_key="ashlar", frame=GRANITE, bars=5, bar_key="ashlar", bar_color=GRANITE, round_bars=True, seed=5,
               shutter=None, shutter_color=DARK_RED, lit=False, reveal=4.5, sill=True):
    """老屋的直櫺窗：挖洞、石窗框、一排直櫺（石條或木條），後面是半開的木窗扇與暗的室內。"""
    rnd = random.Random(seed)
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    if low():
        hk.emit(frame_key, frame, hk.fill(hk.offset_outline(pts, 1.2), 0.12), f, solid=False)
        hk.emit("roomlit" if lit else "glaze", 0x2e2a26, hk.fill(pts, 0.22), f, solid=False)
        return
    hk.cut(f, pts, reveal + 1)
    sec = [(-0.15, -reveal), (-0.15, 0.3), (1.2, 0.3), (1.45, 0.05), (1.45, -0.2)]
    hk.emit(frame_key, frame, hk.sweep(pts, sec), f, sharp=40)
    if sill:
        hk.emit(frame_key, hk.shade(frame, 0.96), hk.bevel_box(w + 3.4, 1.0, 2.2, 0.25, (x, y - 1.0, 0.4)), f, sharp=40)
        hk.S.sills.append((f.at(x, y - 1.0), w / 2 + 1.7, f.normal))
    n = bars
    for i in range(n):
        bx = x - w / 2 + w * (i + 0.5) / n
        if round_bars:
            v, fc = hk.lathe([(0.42, 0), (0.42, h)], 8)
            hk.emit(bar_key, tone(bar_color, rnd, 0.05), ([(p[0] + bx, p[1] + y, p[2] - reveal * 0.35) for p in v], fc), f, sharp=60)
        else:
            hk.emit(bar_key, tone(bar_color, rnd, 0.05), hk.transform(hk.bevel_box(0.8, h, 0.8, 0.12, (0, 0, 0)), Matrix.Rotation(math.pi / 4, 3, "Y"), (bx, y, -reveal * 0.35)), f, sharp=50)
    # 窗後的木窗扇：一扇關、一扇半開
    for k in (-1, 1):
        ang = 0.0 if k < 0 or rnd.random() < 0.3 else rnd.uniform(0.5, 1.2)
        leaf = hk.merge(hk.bevel_box(w / 2 - 0.2, h - 0.4, 0.5, 0.1, (0, 0, 0)))
        hx = x + k * (w / 2)
        m = Matrix.Rotation(-k * ang, 3, "Y")
        vv = [tuple(m @ Vector((p[0] - k * (w / 4), p[1], p[2])) + Vector((hx - k * 0.1, y + 0.2, -reveal + 0.8))) for p in leaf[0]]
        hk.emit("paint" if shutter is None else "paint", tone(shutter_color, rnd, 0.06), (vv, leaf[1]), f, sharp=40)
    hk.emit("roomlit" if lit else "room", hk.mix(0x1a1816, 0x2e2418, rnd.random()), hk.fill(pts, -reveal - 3), f, solid=False)


def flower_brick_window(f, x, y, w, h, color=0x4f8a6e, frame=GRANITE, seed=7, reveal=3.0):
    """綠色花磚窗：白灰牆上一格格綠釉花磚，每塊有圓環與十字花瓣，透過去是暗的。"""
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    if low():
        hk.emit("paint", color, hk.fill(pts, 0.15), f, solid=False)
        return
    rnd = random.Random(seed)
    hk.cut(f, pts, reveal + 1)
    hk.emit("ashlar", frame, hk.sweep(pts, [(-0.15, -reveal), (-0.15, 0.25), (1.0, 0.25), (1.2, 0.0)]), f, sharp=40)
    cell = 2.9
    nx, ny = max(1, round(w / cell)), max(1, round(h / cell))
    cw, ch = w / nx, h / ny
    for i in range(nx):
        for j in range(ny):
            cx, cy = x - w / 2 + cw * (i + 0.5), y + ch * (j + 0.5)
            col = hk.shade(hk.mix(color, 0x6aa88a, rnd.uniform(0, 0.4)), rnd.uniform(0.85, 1.1))
            # 外框格子
            rim = hk.offset_outline([(-cw / 2, -ch / 2), (cw / 2, -ch / 2), (cw / 2, ch / 2), (-cw / 2, ch / 2)], 0)
            ring_o = [(px + cx, py + cy) for px, py in rim]
            ring_i = hk.offset_outline(ring_o, -0.28)
            v = [(p[0], p[1], -reveal * 0.5) for p in ring_o] + [(p[0], p[1], -reveal * 0.5) for p in ring_i] + [(p[0], p[1], -reveal * 0.5 - 0.6) for p in ring_i]
            fc = [[k, (k + 1) % 4, 4 + (k + 1) % 4, 4 + k] for k in range(4)] + [[4 + k, 4 + (k + 1) % 4, 8 + (k + 1) % 4, 8 + k] for k in range(4)]
            hk.emit("paint", col, (v, fc), f, solid=False, sharp=40)
            # 中間的圓環（16 段）與四片花瓣
            r = min(cw, ch) * 0.3
            petals = [hk.tube([(cx + math.cos(a) * r, cy + math.sin(a) * r, -reveal * 0.5 - 0.2) for a in [q / 16 * TAU for q in range(16)]], 0.2, 4, closed=True)]
            for a in (math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4):
                L = min(cw, ch) * 0.48 - r
                petals.append(hk.transform(hk.cuboid(-0.2, 0.2, 0, L, -0.2, 0.2, skip=("back",)), Matrix.Rotation(a - math.pi / 2, 3, "Z"), (cx + math.cos(a) * r, cy + math.sin(a) * r, -reveal * 0.5 - 0.2)))
            hk.emit("paint", col, hk.merge(*petals), f, sharp=60)
    hk.emit("room", 0x1a1a18, hk.fill(pts, -reveal - 2.5), f, solid=False)


def interior(f, x, y, w, h, back, rnd, lit=False):
    """窗後的室內：比洞口大一圈的暖色內牆、一座矮櫃與櫃上的瓶罐、牆上的掛軸、一盞小燈，
    玻璃與窗簾後面才不會是一整塊死黑。back 是內牆離牆面多深（負的）。"""
    if low():
        return
    wall = hk.mix(0x9a8670, 0xb49c80, rnd.random())
    pts = [(x - w / 2 - 1.5, y - 1.0), (x + w / 2 + 1.5, y - 1.0), (x + w / 2 + 1.5, y + h + 1.0), (x - w / 2 - 1.5, y + h + 1.0)]
    # 內牆用 cloth 材質：room 不吃環境光，窗洞又照不到太陽，再亮的頂點色也是一塊死黑；遮蔽也烘淡一點
    # 內牆往前移到 house_kit 內建的暗家具剪影前面（那些是 room 材質，照不到光就是一塊黑）
    back += 1.8
    hk.emit("roomlit" if lit else "cloth", wall, hk.fill(pts, back + 0.05), f, solid=False, ao=0.25)
    cx = x + rnd.uniform(-w / 4, w / 4)
    hk.emit("cloth", hk.shade(wall, 0.6), hk.cuboid(cx - w * 0.28, cx + w * 0.28, y - 1.0, y + h * 0.35, back + 0.1, back + 1.2, skip=("back",)), f, ao=0.3)
    for k in range(2):
        px = cx + (k - 0.5) * w * 0.25
        hk.emit("cloth", rnd.choice([0x8a4a30, 0x4a6a6a, 0xb8a888]), hk.cuboid(px - 0.4, px + 0.4, y + h * 0.35, y + h * 0.35 + rnd.uniform(1.0, 1.8), back + 0.4, back + 1.0), f, ao=0.3)
    sx = x + (w * 0.3 if cx < x else -w * 0.3)
    hk.emit("cloth", rnd.choice([0xd8ccb0, 0xc8b898]), hk.cuboid(sx - 0.9, sx + 0.9, y + h * 0.45, y + h * 0.9, back + 0.06, back + 0.2, skip=("back",)), f, ao=0.3)
    hk.emit("glow" if lit else "cloth", 0xffd08a if lit else 0x8a7a60, hk.cuboid(x - 0.5, x + 0.5, y + h - 1.6, y + h - 0.6, back + 1.4, back + 2.2), f)


def casement(f, x, y, w, h, color=DARK_RED, frame=0x5a1c14, seed=9, lit=True, open_=(1.1, 0.4), reveal=4.0, sill=True, surround=None):
    """深紅木窗扇往外推開的窗：木框、每扇有直櫺格心，後面是窗簾或室內。"""
    rnd = random.Random(seed)
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    if low():
        hk.emit("paint", frame, hk.fill(hk.offset_outline(pts, 0.6), 0.12), f, solid=False)
        hk.emit("roomlit" if lit else "glaze", 0x3a2e26, hk.fill(pts, 0.24), f, solid=False)
        return
    hk.cut(f, pts, reveal + 1)
    if surround:
        hk.emit("ashlar", surround, hk.sweep(pts, [(0.0, -0.05), (1.4, -0.05), (1.4, 0.25), (0.2, 0.4)]), f, sharp=40)
    hk.emit("paint", frame, hk.sweep(pts, [(0.05, -reveal + 0.5), (0.05, 0.3), (-0.8, 0.3), (-0.8, -reveal + 0.5)]), f, sharp=40)
    if sill:
        hk.emit("ashlar", GRANITE, hk.bevel_box(w + 2.4, 0.9, 2.0, 0.2, (x, y - 0.9, 0.4)), f, sharp=40)
        hk.S.sills.append((f.at(x, y - 0.9), w / 2 + 1.2, f.normal))
    lw = (w - 1.6) / 2
    for k, ang in zip((-1, 1), open_):
        parts = [hk.bevel_box(0.6, h - 1.6, 0.6, 0.1, (lw / 2 - 0.3, 0, 0)), hk.bevel_box(0.6, h - 1.6, 0.6, 0.1, (-lw / 2 + 0.3, 0, 0)),
                 hk.cuboid(-lw / 2 + 0.6, lw / 2 - 0.6, 0, 0.6, -0.3, 0.3, skip=("left", "right")), hk.cuboid(-lw / 2 + 0.6, lw / 2 - 0.6, h - 2.2, h - 1.6, -0.3, 0.3, skip=("left", "right")),
                 hk.cuboid(-lw / 2 + 0.6, lw / 2 - 0.6, (h - 1.6) * 0.62, (h - 1.6) * 0.62 + 0.5, -0.25, 0.25, skip=("left", "right"))]
        for q in range(1, 4):
            parts.append(hk.cuboid(-lw / 2 + lw * q / 4 - 0.12, -lw / 2 + lw * q / 4 + 0.12, 0.5, h - 2.2, -0.2, 0.2, skip=("top", "bottom")))
        leaf = hk.merge(*parts)
        hx = x + k * (w / 2 - 0.8)
        m = Matrix.Rotation(-k * ang, 3, "Y")
        vv = [tuple(m @ Vector((p[0] - k * lw / 2, p[1], p[2])) + Vector((hx, y + 0.8, 0.6))) for p in leaf[0]]
        hk.emit("paint", tone(color, rnd, 0.07), (vv, leaf[1]), f, sharp=40, jitter=0.05)
    beh = rnd.choice(["curtains", "curtain-left", "sheer", "dark"])
    hk._behind(f, x, y, w, h, "flat", hk.outline(w, h, "flat"), -1.0, beh, lit, rnd, None, back=-reveal - 2.0)
    interior(f, x, y, w, h, -reveal - 2.0, rnd, lit)


def french_door(f, x, y, w, h, color=0xefe8dc, seed=1, lit=False, reveal=3.0):
    """通往陽台的木框玻璃門：門框、兩扇門各有下半門板與上半玻璃格，後面是室內與半掩的窗簾（比 house_kit 的門省面）。"""
    rnd = random.Random(seed)
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    if low():
        hk.emit("roomlit" if lit else "glaze", 0x34404a, hk.fill(pts, 0.2), f, solid=False)
        return
    hk.cut(f, pts, reveal + 1)
    hk.emit("paint", color, hk.sweep(pts, [(0.05, -reveal + 0.3), (0.05, 0.25), (-0.7, 0.25), (-0.7, -reveal + 0.3)]), f, sharp=40)
    z = -reveal + 0.9
    lw = (w - 1.4) / 2
    for k in (-1, 1):
        cx = x + k * (lw / 2 + 0.05)
        parts = [hk.cuboid(cx - lw / 2, cx - lw / 2 + 0.6, y + 0.7, y + h - 0.7, z - 0.3, z + 0.3, skip=("top", "bottom")),
                 hk.cuboid(cx + lw / 2 - 0.6, cx + lw / 2, y + 0.7, y + h - 0.7, z - 0.3, z + 0.3, skip=("top", "bottom")),
                 hk.bevel_box(lw, h * 0.36, 0.6, 0.12, (cx, y + 0.7, z)),
                 hk.cuboid(cx - lw / 2, cx + lw / 2, y + h - 1.3, y + h - 0.7, z - 0.3, z + 0.3, skip=("left", "right")),
                 hk.cuboid(cx - 0.12, cx + 0.12, y + 0.7 + h * 0.36, y + h - 1.3, z - 0.2, z + 0.2, skip=("top", "bottom"))]
        hk.emit("paint", tone(color, rnd, 0.05), hk.merge(*parts), f, sharp=40)
        hk.emit("pane", 0x2b3a44, hk.fill([(cx - lw / 2 + 0.6, y + 0.7 + h * 0.36), (cx + lw / 2 - 0.6, y + 0.7 + h * 0.36), (cx + lw / 2 - 0.6, y + h - 1.3), (cx - lw / 2 + 0.6, y + h - 1.3)], z - 0.1), f, solid=False)
    hk._behind(f, x, y, w, h, "flat", hk.outline(w, h, "flat"), z - 0.4, rnd.choice(["curtain-left", "blind", "dark"]), lit, rnd, None, back=-reveal - 3.0)
    interior(f, x, y, w, h, -reveal - 3.0, rnd, lit)


def hanging_sign(words, pos, w, back=0x9a241a, front=0xffe2a0, turn=0.0, arm=0.0):
    """直掛的木招牌：一個字一格，字是 lettering.py 的筆畫做的立體字（不用字型檔）；arm 是從牆伸出來的鐵臂長度。"""
    x, y, z = pos
    h = w * len(words) * 1.02 + 1.4
    rot = Matrix.Rotation(turn, 3, "Y")
    P = Vector(pos)
    T = lambda vf: hk.transform(vf, rot, tuple(P))
    hk.emit("timber", 0x5a3a26, T(hk.bevel_box(w + 1.6, h + 1.4, 1.2, 0.25, (0, -0.7, 0))), None, sharp=40)
    hk.emit("paint", back, T(hk.bevel_box(w + 0.5, h, 1.6, 0.2, (0, 0, 0))), None, sharp=40)
    if arm:
        hk.emit("iron", 0x2a2624, T(hk.tube([(0, h + 0.7, 0), (0, h + 2.4, 0), (0, h + 2.4, -arm)], 0.25, 8)), None)
    if low():
        return
    for i, ch in enumerate(words):
        cy = h - 0.7 - (i + 0.5) * w * 1.02
        c = P + rot @ Vector((0, cy, 0.85))
        glyphs(ch, "kai", w, w * 0.92, tuple(c), turn, front, depth=0.4, key="paint")


# ---------- 柱、梁、欄杆 ----------
def column(x, z, y0, h, r=1.3, key="timber", color=WOOD_N, base=GRANITE, n=24, square=False):
    """木柱或石柱：鼓形柱珠（石）、柱身（微收分）、柱頭。"""
    nn = seg(n)
    hk.emit("ashlar", base, closed_lathe([(r * 1.55, 0), (r * 1.75, 0.6), (r * 1.85, 1.4), (r * 1.6, 2.4), (r * 1.2, 2.9)], nn, (x, y0, z)), None, sharp=50)
    if square:
        hk.emit(key, color, hk.bevel_box(r * 1.8, h - 2.9, r * 1.8, 0.3, (x, y0 + 2.9, z)), None, sharp=40)
    else:
        hk.emit(key, color, closed_lathe([(r, 0), (r * 0.94, h - 2.9)], nn, (x, y0 + 2.9, z)), None, sharp=50, jitter=0.04)


def beam_x(x0, x1, y, z, h, d, key="timber", color=WOOD_N, r=0.2):
    hk.emit(key, color, hk.bevel_box(abs(x1 - x0), h, d, r, ((x0 + x1) / 2, y, z)), None, sharp=40)


def timber_rail(f, x, y, w, h=8.0, depth=0.0, color=WOOD_N, key="timber", step=1.5, seed=3, slats=True):
    """木欄杆：扶手、底檔、一排方木直條（有倒角），兩端柱。"""
    rnd = random.Random(seed)
    if low():
        hk.emit(key, color, hk.cuboid(x - w / 2, x + w / 2, y + h - 0.8, y + h, depth - 0.4, depth + 0.4, skip=("left", "right")), f)
        return
    hk.emit(key, tone(color, rnd), hk.bevel_box(w, 0.9, 1.3, 0.2, (x, y + h - 0.9, depth)), f, sharp=40)
    hk.emit(key, tone(color, rnd), hk.cuboid(x - w / 2, x + w / 2, y + 0.6, y + 1.3, depth - 0.5, depth + 0.5, skip=("left", "right")), f, sharp=40)
    for sx in (x - w / 2 + 0.5, x + w / 2 - 0.5):
        hk.emit(key, tone(color, rnd), hk.cuboid(sx - 0.55, sx + 0.55, y, y + h - 0.9, depth - 0.55, depth + 0.55, skip=("bottom", "top")), f, sharp=40)
    if slats:
        n = max(2, int(w / step))
        bars = [hk.cuboid(xx - 0.28, xx + 0.28, y + 1.3, y + h - 0.9, depth - 0.28, depth + 0.28, skip=("top", "bottom")) for xx in [x - w / 2 + 0.5 + (w - 1) * (i + 0.5) / n for i in range(n)]]
        hk.emit(key, tone(color, rnd), hk.merge(*bars), f, sharp=40)


def laundry(f, x0, x1, y, depth, seed=1, n=4):
    """晾衣：一根竹竿、幾件下垂的衣服（雙面布）。"""
    rnd = random.Random(seed)
    if low():
        return
    hk.emit("timber", 0xb8a070, hk.tube([(x0, y, depth), (x1, y - 0.3, depth)], 0.3, 8), f)
    for i in range(n):
        cx = x0 + (x1 - x0) * (i + 0.5) / n + rnd.uniform(-0.6, 0.6)
        cw, ch = rnd.uniform(2.6, 4.2), rnd.uniform(3.2, 5.6)
        cols = 6
        verts = []
        for j in range(4):
            t = j / 3
            for k in range(cols + 1):
                u = k / cols
                xx = cx - cw / 2 + cw * u
                zz = depth + 0.25 * math.sin(u * 3 * math.pi + i) * t + rnd.uniform(-0.05, 0.05)
                yy = y - 0.3 - ch * t - 0.4 * math.sin(u * math.pi) * t
                verts.append((xx, yy, zz))
        faces = [[j * (cols + 1) + k, j * (cols + 1) + k + 1, (j + 1) * (cols + 1) + k + 1, (j + 1) * (cols + 1) + k] for j in range(3) for k in range(cols)]
        hk.emit("cloth/double", rnd.choice([0xf2efe8, 0xd84a3a, 0x3a6aa8, 0xe8c84a, 0x6a9a5a, 0xe8e2d8]), (verts, faces), f, solid=False, sharp=80)


def gable_fill(f, half, top, profile, key, color, vol, thick=1.6):
    """山牆：照屋面實際的曲線補一片牆（直線的山牆會從凹曲的屋面穿出來）。profile(b) 是離屋脊 b 處屋面底的高度。"""
    n = 6 if low() else 24
    pts = [(-half, top), (half, top)] + [(half - 2 * half * i / n, profile(half - 2 * half * i / n) - 0.9) for i in range(n + 1)]
    pts = [pts[0], pts[1]] + pts[2:]
    hk.emit(key, color, hk.extrude(pts, -thick, 0.0), f, sharp=30, weather=vol)


class Gable:
    """凹曲的人字頂（台灣老屋與茶樓）：兩坡屋面，屋脊兩端與簷口兩端微微上翹。
    cx、cz 是中心；half 是半跨（牆到屋脊）；length 沿屋脊（含出山）；over 是前後出簷；along_x 屋脊沿 x。"""

    def __init__(self, cx, cz, top, half, rise, length, over=(6.0, 4.0), along_x=True, power=1.4, lift=1.6, ridge_lift=1.0, flare=0.02):
        self.cx, self.cz, self.top, self.half, self.rise, self.length = cx, cz, top, half, rise, length
        self.over, self.along_x, self.power, self.lift, self.ridge_lift, self.flare = over, along_x, power, lift, ridge_lift, flare
        self.ry = top + rise
        # 簷口高度：讓屋面在牆線那裡剛好壓在牆頂上
        self.ye = []
        for o in over:
            vw = o / (half + o)
            k = vw ** power
            self.ye.append((top + 0.6 - self.ry * k) / (1 - k))

    def w(self, a, b, y):
        return Vector((self.cx + a, y, self.cz + b)) if self.along_x else Vector((self.cx + b, y, self.cz - a))

    def P(self, side):
        """side 0 是前坡（+z 或 +x）、1 是後坡。"""
        k = 1 if side == 0 else -1
        o = self.over[side]
        ye = self.ye[side]

        def at(u, v):
            t = u * 2 - 1
            e = abs(t) ** 3
            a = t * self.length / 2
            b = (self.half + o) * (1 - v) * (1 + self.flare * e * (1 - v))
            ry = self.ry + self.ridge_lift * e
            y = ye + self.lift * e * (1 - v) ** 2 + (ry - ye - self.lift * e * 0) * v ** self.power
            return self.w(a, b * k * (1 if self.along_x else 1), y)
        return at

    def height(self, b, side=0, u=0.5):
        """離屋脊 b 處屋面的高度（山牆補牆用）。"""
        o = self.over[side]
        v = 1 - b / (self.half + o)
        return self.P(side)(u, v).y


def gable_roof_l(g, key, base, rnd, cols=None, moss=0.0, ridge=True, tails=True, tail_size=1.0, ridge_body="ashlar", ridge_color=0xe8e2d6,
                 cap_key=None, barge=True, rafters=True, fascia=0x4a3020, ridge_w=2.6, fork=True, course=5.0, drip=True, cap_n=16, tile_seg=6, ridge_n=None, deck_nv=6, bare=()):
    """把 Gable 鋪成屋頂：屋面板、筒瓦、瓦當滴水、簷下椽頭、屋脊、燕尾、山牆邊的排山瓦。"""
    nu, nv = (3, 2) if low() else (max(8, min(16, int(g.length / 3))), deck_nv)
    for side in (0, 1):
        P = g.P(side)
        hk.emit(key, base, surface(P, nu, nv), None, solid=False, sharp=50, ao=0.5)
        cols_ = cols or max(4, int(g.length / 2.7))
        if side not in bare:   # bare 裡的那一坡（看不到的背面）只鋪屋面板，照片材質本身就是瓦
            lay_tiles(P, cols_, key, base, rnd, moss=moss, u0=0.015, u1=0.985, course=course, drip=drip, cap_n=cap_n, tile_seg=tile_seg)
        eave_under(P, nu, rnd=rnd, rafters=rafters and side == 0, fascia=fascia, step=2.9)
    if barge and not low():
        for end in (0.0, 1.0):
            for side in (0, 1):
                P = g.P(side)
                pts = [P(end, v / 8) + UP * 0.7 for v in range(9)]
                hk.emit(key, hk.shade(base, 0.9), loft(pts, [(math.cos(a) * 1.2, math.sin(a) * 1.0) for a in [i / 4 * math.pi for i in range(5)]] + [(-1.2, -0.4), (1.2, -0.4)]), None, sharp=70, ao=0.6)
    if ridge:
        P = g.P(0)
        nr = 2 if low() else (ridge_n or max(6, min(16, int(g.length / 3))))
        path = [P(i / nr, 1.0) + UP * 0.6 for i in range(nr + 1)]
        ridge_line(path, ridge_body, ridge_color, cap_key or key, hk.shade(base, 0.9), w=ridge_w, h=ridge_w * 1.2)
        if tails:
            for i, end in ((0, path[0]), (-1, path[-1])):
                out = (path[i] - path[i + (1 if i == 0 else -1)]).normalized()
                out.y = 0
                side = out.cross(UP)
                swallow_tail(end + UP * 0.6, out, side, tail_size, ridge_body, ridge_color, cap_key or key, hk.shade(base, 0.9), fork)


def pent_roof(f, x0, x1, y, depth, rise, key="roof", base=GREY_N, rnd=None, moss=0.0, lift=1.2, power=1.25, caps=True, wall_key=None, rafters=True):
    """貼牆的單坡披簷（腰簷、門口雨庇）：凹曲、兩端微翹，筒瓦、瓦當、簷下椽頭，靠牆那邊一道壓頂。"""
    rnd = rnd or random.Random(int(x0 * 13 + y))

    def P(u, v):
        t = u * 2 - 1
        e = abs(t) ** 3
        return f.at(x0 + (x1 - x0) * u, y - rise + lift * e * (1 - v) ** 2 + rise * v ** power, (depth + 0.6 * e * (1 - v)) * (1 - v) + 0.2)
    nu, nv = (6, 2) if low() else (14, 4)
    hk.emit(key, base, surface(P, nu, nv), None, solid=False, sharp=50, ao=0.5)
    lay_tiles(P, max(3, int(abs(x1 - x0) / 2.9)), key, base, rnd, moss=moss, course=4.6, caps=caps, u0=0.01, u1=0.99)
    eave_under(P, nu, rnd=rnd, depth=0.5, rafters=rafters, step=3.2, r=0.45)
    if not low():
        top = [P(i / 12, 1.0) + UP * 0.4 for i in range(13)]
        hk.emit("ashlar", 0xdcd8d0, loft(top, round_rect(1.6, 1.2, 0.4, 2, -0.4)), None, sharp=60)
        # 兩端的封口板
        for u in (0.0, 1.0):
            pts = [P(u, v / 6) for v in range(7)]
            hk.emit("timber", 0x4a3424, loft(pts, [(-0.3, -1.4), (0.3, -1.4), (0.3, 0.2), (-0.3, 0.2)]), None, sharp=50)
    return P


# ---------- 老街房屋 ----------
def oldhouse0():
    """主參考 21f40a：閩南式紅磚老屋。橘紅筒瓦、白灰燕尾脊、凹曲的屋面，前面一道步口廊：舊木柱站在石柱珠上，
    整面舊木格扇門、石框直櫺窗、石裙堵；右邊接一間較低的護龍，山牆朝街。牆是紅磚（照片材質），頂點色只給淺色。"""
    rnd = random.Random(10)
    floor = 3.0
    # 台基：粗石牆基＋前埕紅磚鋪地
    hk.emit("stone", 0xe0dad0, hk.bevel_box(47, 12 + floor, 30.4, 0.5, (0, -12, -5)), None, sharp=40)
    hk.emit("brick", 0xe8dcd0, hk.bevel_box(46.4, 12 + floor - 0.4, 10, 0.4, (0, -12, 15)), None, sharp=40)
    for i in range(2):
        hk.emit("ashlar", hk.shade(GRANITE, 0.96 - i * 0.03), hk.bevel_box(14 - i * 2, 1.4, 2.4, 0.25, (-6, floor - 1.4 * (i + 1), 20.6 + i * 1.6)), None, sharp=40)
    # 正身：紅磚牆，山牆在左右
    a = hk.volume("brick*", 34, 27, 24, (-6, floor, -7), BRICK_N, fine_sides=(0, 3), round_r=0.3, below=6)
    fa = a.face(0)
    g = Gable(-6, -7, floor + 27, 12, 10.5, 34 + 5, over=(10.5, 3.5), along_x=True, power=1.3, lift=1.4, ridge_lift=1.3)
    for fx, sgn, u in ((a.face(3), 1, 0.064), (a.face(1), -1, 0.936)):
        gable_fill(fx, 12, 27, lambda b, sgn=sgn, u=u: g.height(abs(b), 0 if b * sgn >= 0 else 1, u) - floor, "brick*", BRICK_N, a)
    # 石裙堵：牆腳一道花崗石，左右兩格浮起的石板
    hk.emit("ashlar", GRANITE, hk.bevel_box(34.6, 5.5, 1.4, 0.25, (0, 0, 0.2)), fa, sharp=40, weather=a)
    if not low():
        for cx in (-12.5, 9.5):
            hk.emit("ashlar", hk.shade(GRANITE, 0.94), hk.bevel_box(7.5, 3.2, 0.5, 0.15, (cx, 1.1, 0.95)), fa, sharp=30)
    # 中門：四扇舊木格扇門；左右石框直櫺窗
    lattice_door(fa, 0, 0, 13, 21, leaves=4, seed=11, lit=True, depth=3.0, ajar=2)
    bar_window(fa, -12.5, 9, 6.5, 9, bars=5, seed=12, lit=True)
    bar_window(fa, 10.5, 9, 6.5, 9, bars=5, seed=13, lit=False, bar_key="timber", bar_color=WOOD_N, round_bars=False)
    # 門楣上的木匾（空白，不寫字）與一對紅聯（空白）
    hk.emit("timber", 0xc8b498, hk.bevel_box(11, 3.0, 0.8, 0.2, (0, 23.2, 0.4)), fa, sharp=40)
    for sx in (-8.2, 8.2):
        hk.emit("paint", hk.shade(0xb03026, rnd.uniform(0.8, 1.0)), hk.bevel_box(1.8, 14, 0.25, 0.05, (sx, 6, 0.25)), fa)
    # 步口廊：四根舊木柱、楣梁、雀替
    cz = 12.5
    xs = (-21.0, -8.5, 6.5)
    for x in xs:
        yb = g.P(0)((x + 6 + 19.5) / 39, 1 - (cz + 7) / (12 + 10.5)).y - 1.4
        column(x, cz, floor, yb - floor - 1.6, r=1.15, color=hk.shade(WOOD_N, rnd.uniform(0.9, 1.05)))
    yb = g.P(0)(0.5, 1 - (cz + 7) / 22.5).y - 1.4
    beam_x(-22.5, 8.0, yb - 2.2, cz, 2.2, 1.8)
    if not low():
        for x in xs:
            for k in (-1, 1):
                if (x == xs[0] and k < 0) or (x == xs[-1] and k > 0):
                    continue
                # 雀替：木雕托木，側面是渦卷曲線
                prof = [(0, 0), (k * 4.5, 0)] + [(k * 4.5 * (1 - t), -2.8 * t ** 0.7 - 0.3 * math.sin(t * math.pi * 3)) for t in [i / 10 for i in range(1, 11)]]
                v = [(x + px, yb - 2.2 + py, cz - 0.4) for px, py in prof] + [(x + px, yb - 2.2 + py, cz + 0.4) for px, py in prof]
                n = len(prof)
                fc = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n)), list(range(n, 2 * n))[::-1]]
                hk.emit("timber", 0xb89a78, (v, fc), None, sharp=40)
        for x in (-15, -2):
            red_lantern((x, yb - 6.4, cz), 0.85)
    # 立體字招牌：掛在步口廊最右邊那根柱子外側
    hanging_sign("小吃", (8.6, floor + 8.5, cz + 1.6), 4.6, turn=0.0)
    # 舊木長凳、水缸、盆栽
    if not low():
        hk.emit("timber", 0xc0aa8c, hk.merge(hk.bevel_box(9, 0.8, 2.2, 0.15, (12.5, floor + 3.6, 9.5)),
                                            *[hk.bevel_box(0.7, 3.6, 1.8, 0.1, (12.5 + k * 3.6, floor, 9.5)) for k in (-1, 1)]), None, sharp=40)
        hk.emit("ashlar", 0x8a6a4a, closed_lathe([(1.6, 0), (2.6, 1.2), (3.0, 3.0), (2.6, 4.6), (2.4, 5.0), (2.0, 5.0)], 24, (-17.5, floor, 10.5)), None, sharp=60)
        hk.emit("pane", 0x2a3a3a, hk.transform(hk.fill(circle(2.2, 24), 0), Matrix.Rotation(-math.pi / 2, 3, "X"), (-17.5, floor + 4.5, 10.5)), None, solid=False)
    hk.planter((-21.5, floor, 18.5), 1.6, 2.4, seed=14, color=0xa8583a, flowers=(0xe04a3a, 0xf2b632))
    hk.planter((9.5, floor, 18.8), 1.4, 2.0, seed=15, color=0x9a5a40)
    # 左側山牆：直櫺窗、山尖的白灰鳥踏與懸魚
    fl = a.face(3)
    bar_window(fl, 2, 9, 6, 8, bars=4, seed=16)
    if not low():
        hk.emit("ashlar", 0xeee8dc, hk.bevel_box(25, 0.9, 1.3, 0.2, (0, 27 - 0.3, 0.3)), fl, sharp=40)
        hk.emit("ashlar", 0xeee8dc, hk.transform(disc(2.4, 24, 0.6), None, (0, 27 + 7.5, 0.2)), fl, sharp=50)
        hk.emit("ashlar", 0xe2dccf, hk.transform(disc(1.4, 24, 0.5), None, (0, 27 + 7.5, 0.7)), fl, sharp=50)
        hk.pipe_run(fl, [(-11.4, 26.5, 0.4), (-11.4, 0.4, 0.4)], 0.35, 0x6a6c68)
    gable_roof_l(g, "oldtile", CLAY_N, rnd, tails=True, tail_size=0.62)
    # 護龍：右邊一間較矮的磚屋，山牆朝街、屋脊沿 z
    b = hk.volume("brick*", 12, 20, 26, (17, floor, -6), BRICK_N, fine_sides=(0, 1), round_r=0.3, below=6)
    fb = b.face(0)
    g2 = Gable(17, -6, floor + 20, 6, 6.5, 26 + 3, over=(2.0, 2.0), along_x=False, power=1.3, lift=0.8, ridge_lift=0.8)
    gable_fill(fb, 6, 20, lambda bb: g2.P(0 if bb >= 0 else 1)(0.052, 1 - abs(bb) / 8.0).y - floor, "brick*", BRICK_N, b)
    hk.emit("ashlar", GRANITE, hk.bevel_box(12.4, 4.5, 1.2, 0.2, (0, 0, 0.2)), fb, sharp=40, weather=b)
    casement(fb, 0, 8, 5.5, 7.5, color=hk.shade(DARK_RED, 1.1), seed=17, open_=(0.9, 0.0))
    if not low():
        hk.emit("ashlar", 0xeee8dc, hk.transform(disc(1.6, 24, 0.5), None, (0, 23.0, 0.2)), fb, sharp=50)
    laundry(fb, -6.5, 7.5, 18.0, 3.5, seed=18, n=3)
    fr = b.face(1)
    bar_window(fr, -4, 8, 5, 7, bars=4, seed=19)
    gable_roof_l(g2, "oldtile", CLAY_N, random.Random(21), tails=False, tail_size=0.7, rafters=False)
    # 背面看不清楚的窗
    fbk = a.face(2)
    for i, x in enumerate((-9, 7)):
        bar_window(fbk, x, 9, 5, 7, bars=4, seed=30 + i, sill=False)


def oldhouse1():
    """參考 04fdbc：灰瓦長苔、白灰牆的兩層茶樓。一樓退進去，整排深紅木格扇門當店面，樓上往前挑出、木梁頭外露；
    樓上是往外推開的深紅木窗扇與一扇綠色花磚窗，樓層之間一道灰瓦腰簷，兩端翹起；人字頂兩端的屋脊往上捲。
    牆吃主色（接近白的淺色做每棟色差），深紅木窗扇吃輔色。"""
    rnd = random.Random(20)
    floor = 3.0
    hk.emit("stone", 0xdcd6cc, hk.bevel_box(46.4, 12 + floor, 34, 0.5, (0, -12, -1)), None, sharp=40)
    for i in range(2):
        hk.emit("ashlar", hk.shade(GRANITE, 0.95 - i * 0.03), hk.bevel_box(18 - i * 2, 1.4, 2.4, 0.25, (0, floor - 1.4 * (i + 1), 16.6 + i * 1.6)), None, sharp=40)
    g = hk.volume("wall*", 42, 25, 26, (0, floor, -4), 0xf2efe8, fine_sides=(0, 1, 3), below=6)
    u = hk.volume("wall*", 44, 22, 30, (0, floor + 25, -2), 0xf2efe8, fine_sides=(0, 1, 3), below=0.5)
    fg, fu = g.face(0), u.face(0)
    # 一樓店面：整排深紅木格扇門（中間兩扇推開），兩側白牆上各一扇花磚窗
    lattice_door(fg, -2, 0, 24, 19, leaves=4, color=DARK_RED, key="paint^", frame_key="timber", frame=0x8a6a50, seed=21, lit=True, depth=2.0, ajar=2, pattern="bars")
    casement(fg, -17.5, 8, 5.0, 8.0, color=DARK_RED, seed=22, open_=(0.6, 0.0), lit=True)
    hk.emit("ashlar", GRANITE, hk.bevel_box(42.6, 3.6, 1.2, 0.2, (0, 0, 0.2)), fg, sharp=40, weather=g)
    casement(fg, 15.5, 8, 6, 9, color=DARK_RED, seed=23, open_=(0.0, 0.0), lit=True)
    # 樓上挑出：梁頭、兩根朱漆柱撐著
    if not low():
        for i in range(9):
            bx = -20 + i * 5
            hk.emit("timber", hk.shade(0x8a6448, rnd.uniform(0.85, 1.05)), hk.bevel_box(1.4, 1.8, 6.4, 0.2, (bx, floor + 25 - 1.8, 10.2)), None, sharp=40)
        hk.emit("timber", 0x7a5a40, hk.bevel_box(44, 1.6, 1.4, 0.2, (0, floor + 25 - 1.6, 12.6)), None, sharp=40)
    for x in (-20.5, 20.5):
        column(x, 11.5, floor, 25 - 1.8, r=1.0, key="paint", color=DARK_RED)
    # 樓層之間的灰瓦腰簷（樓上牆面往外伸）
    pent_roof(fu, -22.6, 22.6, 3.4, 5.0, 2.4, "roof", GREY_N, rnd, moss=0.28, lift=1.6)
    # 樓上：兩扇深紅木窗扇推開、中間一扇花磚窗
    casement(fu, -13.5, 7, 7, 9.5, color=DARK_RED, seed=24, open_=(1.25, 0.55), lit=True)
    flower_brick_window(fu, 0, 7.5, 7.2, 7.2, seed=25)
    casement(fu, 13.5, 7, 7, 9.5, color=DARK_RED, seed=26, open_=(0.3, 1.1), lit=True)
    # 立體字招牌「茶樓」：從樓上左邊牆角伸出鐵臂掛著
    hanging_sign("茶樓", tuple(fu.at(-19.5, 4.0, 7.2)), 5.0, turn=0.0, arm=6.6)   # 掛在腰簷外面，不被瓦簷切到
    # 茶旗：竹竿挑出一面布旗（不寫字）
    if not low():
        hk.emit("timber", 0xb89a68, hk.tube([tuple(fu.at(20.5, 2, 0.5)), tuple(fu.at(20.5, 2, 8.5))], 0.32, 8), None)
        verts = []
        for j in range(5):
            for k in range(4):
                tt, uu = j / 4, k / 3
                verts.append(tuple(fu.at(20.5 + 0.25 * math.sin(tt * 3 + uu), 1.6 - 9.5 * tt, 2.5 + 5.5 * uu)))
        faces = [[j * 4 + k, j * 4 + k + 1, (j + 1) * 4 + k + 1, (j + 1) * 4 + k] for j in range(4) for k in range(3)]
        hk.emit("cloth/double^", 0xc83a2a, (verts, faces), None, solid=False, sharp=80)
    for x in (-8, 6):
        red_lantern(tuple(fu.at(x, -2.6, 3.8)), 0.8)
    # 左側：山牆、窗、牆腳青苔
    fl = u.face(3)
    casement(fl, -6, 7, 6, 8.5, color=DARK_RED, seed=27, open_=(0.9, 0.0), lit=False)
    flower_brick_window(fl, 7, 8, 5, 5, seed=28)
    flg = g.face(3)
    casement(flg, 2, 8, 6, 8, color=DARK_RED, seed=29, open_=(0.0, 0.7))
    hk.pipe_run(flg, [(-12, 24, 0.5), (-12, 0.4, 0.5)], 0.35, 0x6a6c68)
    fr = u.face(1)
    casement(fr, 4, 7, 6, 8.5, color=DARK_RED, seed=30, open_=(0.0, 0.0), lit=True)
    hk.meter_box(g.face(1), -6, 9)
    for i, x in enumerate((-11, 11)):   # 背面看不清楚，只做平的窗
        hk.window(u.face(2), x, 7, 6, 8, "flat", frame=DARK_RED, surround=False, detail=False, seed=40 + i)
    # 人字頂：灰瓦長苔，屋脊兩端往上捲
    top = floor + 25 + 22
    rf = Gable(0, -2, top, 15, 10.0, 44 + 5, over=(5.0, 4.0), along_x=True, power=1.35, lift=2.6, ridge_lift=2.0, flare=0.04)
    for fx, sgn, uu in ((u.face(3), 1, 0.051), (u.face(1), -1, 0.949)):
        gable_fill(fx, 15, 22, lambda b, sgn=sgn, uu=uu: rf.height(abs(b), 0 if b * sgn >= 0 else 1, uu) - floor - 25, "wall*", 0xf2efe8, u)
    gable_roof_l(rf, "roof", GREY_N, rnd, moss=0.22, tails=True, tail_size=0.8, ridge_body="ashlar", ridge_color=0xd8d6d0, fork=False, fascia=0x3a2a20)


def timber_balcony(f, x, y, w, depth, seed=1, color=WOOD_N, planters=2, sides=True, rail_h=8.0, flowers=((0xd83a3a, 0xe85a6a), (0xe8a03a, 0xf2c84a), (0xc84a8a, 0xe86aa0))):
    """深出挑的木陽台：一片片木地板、底下外露的木梁頭、前面與兩側的木欄杆、扶手上的花盆。y 是地板面。"""
    rnd = random.Random(seed)
    if low():
        hk.emit("timber", color, hk.cuboid(x - w / 2, x + w / 2, y - 1.0, y, 0, depth, skip=("back",)), f)
        timber_rail(f, x, y, w, rail_h, depth - 0.4, color)
        return
    n = max(3, int(w / 2.6))
    for i in range(n):
        px = x - w / 2 + w * (i + 0.5) / n
        hk.emit("timber", tone(color, rnd, 0.1), hk.cuboid(px - w / n / 2 + 0.09, px + w / n / 2 - 0.09, y - 0.7, y, 0, depth, skip=("back",)), f, sharp=40)
    for i in range(max(2, int(w / 4.5)) + 1):
        bx = x - w / 2 + 0.9 + (w - 1.8) * i / max(2, int(w / 4.5))
        hk.emit("timber", hk.shade(0x8a6448, rnd.uniform(0.8, 1.0)), hk.bevel_box(1.0, 1.4, depth + 0.6, 0.18, (bx, y - 2.1, (depth + 0.6) / 2 - 0.3)), f, sharp=40)
    timber_rail(f, x, y, w, rail_h, depth - 0.5, color, step=1.7, seed=seed)
    if sides:
        for k in (-1, 1):
            side = hk.Facade(f.yaw + k * math.pi / 2, 0, tuple(f.at(x + k * (w / 2 - 0.5), 0, depth / 2)))
            timber_rail(side, 0, y, depth - 1.0, rail_h, 0, color, step=1.7, seed=seed + k, slats=True)
    for i in range(planters):
        px = x - w / 2 + w * (i + 0.5) / planters + rnd.uniform(-1.5, 1.5)
        pos = f.at(px, y + rail_h, depth - 0.5)
        hk.emit("ashlar", 0xb8684a, hk.bevel_box(4.2, 1.8, 1.6, 0.2, tuple(pos)), None, sharp=40)
        hk.foliage(tuple(pos + UP * 2.4), (2.4, 1.3, 1.0), 50, seed * 11 + i, flowers=rnd.choice(flowers), flower_ratio=0.45, leaf=0.6)


def street_unit(x0, x1, floors, fh, wall_key, wall_color, roof_key, roof_base, shutter, seed, balconies, z_front=11.0, depth=30.0, floor=3.0, lit=True, curtains=True):
    """一戶窄高街屋：石砌一樓店面、每層的木陽台或窗、山牆朝街的人字頂（前面出簷很深，木托架撐著）。"""
    rnd = random.Random(seed)
    w = x1 - x0
    cx = (x0 + x1) / 2
    cz = z_front - depth / 2
    h = floors * fh
    v = hk.volume(wall_key, w, h, depth, (cx, floor, cz), wall_color, fine_sides=(0,), below=6, round_r=0.4, grid=(5.5, 5.0))
    f = v.face(0)
    # 一樓：粗石砌的店面牆、木門與小櫥窗
    hk.emit("stone", 0xdcd6cc, hk.bevel_box(w + 0.6, 4.5, 1.2, 0.3, (0, -1, 0.3)), f, sharp=40, weather=v)
    for sx in (-w / 2 + 1.0, w / 2 - 1.0):
        hk.emit("stone", 0xd4cec4, hk.bevel_box(2.2, fh - 3.5, 1.4, 0.3, (sx, -1, 0.4)), f, sharp=40, weather=v)
    hk.door(f, -w * 0.18, 0, min(8.0, w * 0.45), 17, "flat", color=hk.shade(shutter, 0.9), frame=0x5a4030, glazed=True, surround=False, steps=1, seed=seed, lit=lit)
    hk.window(f, w * 0.3, 6, min(5.0, w * 0.24), 9, "flat", frame=0x5a4030, sash=0x5a4030, surround=False, behind="dark", seed=seed + 1, lit=lit, panes=(1, 2))
    hk.emit("paint", hk.shade(shutter, 0.8), hk.bevel_box(w - 1.0, 1.0, 1.6, 0.2, (0, fh - 3.8, 0.8)), f, sharp=40)
    for k in range(1, floors):
        y = k * fh
        kind = balconies[(k - 1) % len(balconies)]
        if kind == "full":
            timber_balcony(f, 0, y + 0.2, w - 1.2, rnd.uniform(5.0, 6.2), seed * 7 + k, planters=2 if w > 14 else 1)
            french_door(f, -w * 0.2, y + 0.2, 6.0, 15.5, seed=seed + 10 + k, lit=lit and k % 2 == 1)
            hk.window(f, w * 0.27, y + 6.5, 4.6, 8.5, "flat", frame=0xefe8dc, sash=0xefe8dc, surround=False, shutter=None, shutter_color=shutter, seed=seed + 20 + k, lit=lit, panes=(1, 2), sill=False, behind="sheer" if k % 2 else "blind-low")
        elif kind == "half":
            timber_balcony(f, -w * 0.18, y + 0.2, w * 0.55, rnd.uniform(4.0, 5.0), seed * 7 + k, planters=1, rail_h=7.5, sides=False)
            french_door(f, -w * 0.18, y + 0.2, 5.6, 15, color=hk.shade(shutter, 1.1), seed=seed + 10 + k, lit=lit)
            hk.window(f, w * 0.3, y + 7, 4.4, 8, "flat", frame=0xefe8dc, sash=0xefe8dc, surround=False, shutter="half", shutter_color=shutter, seed=seed + 20 + k, lit=False, panes=(1, 2), behind="blind-high")
        else:   # 兩扇窗、外面晾衣
            for j, xx in enumerate((-w * 0.24, w * 0.24)):
                hk.window(f, xx, y + 7, 4.4, 8.5, "flat", frame=0xefe8dc, sash=0xefe8dc, surround=False, shutter="open" if j == 0 and k == 1 else None, shutter_color=shutter, seed=seed + 30 + k * 2 + j, lit=lit and j == 0, panes=(1, 2), behind="blind" if j else "dark")
            laundry(f, -w / 2 + 1.0, w / 2 - 1.0, y + 18.5, 2.6, seed=seed + k, n=3)
    # 側牆看得到的窗（不細做，-low 版不做）
    for side in ((1,) if x1 > 20 else (3,) if x0 < -20 else ()) if not low() else ():   # 只有兩端露出來的側牆開窗
        fs = v.face(side)
        for k in range(1, floors, 2):
            hk.window(fs, (-6 if side == 1 else 6), k * fh + 7, 4, 7, "flat", surround=False, detail=False, seed=seed + 50 + k + side)
    # 屋頂：山牆朝街，前面出簷 7、後面 2
    rake_f, rake_b = 7.0, 2.0
    half = w / 2
    length = depth + rake_f + rake_b
    g = Gable(cx, cz + (rake_f - rake_b) / 2, floor + h, half, min(9.0, w * 0.5), length, over=(1.6, 1.6), along_x=False, power=1.25, lift=0.5, ridge_lift=0.4, flare=0.0)
    u_front = (rake_f) / length  # 前牆在屋頂長度上的位置（a 由前往後增加）
    # Gable 的 a 是沿 -z 增加：u=0 在前面
    gable_fill(f, half, h, lambda b: g.P(0 if b >= 0 else 1)(u_front, 1 - abs(b) / (half + 1.6)).y - floor, wall_key, wall_color, v)
    gable_roof_l(g, roof_key, roof_base, rnd, moss=0.1, ridge=True, tails=False, ridge_body="ashlar", ridge_color=0xd0ccc4, barge=True, rafters=False, fascia=0x3a2a20, ridge_w=1.8, cols=int(length / 3.4), course=7.5, drip=False, cap_n=10, ridge_n=7, deck_nv=4)
    if not low():
        # 前面出簷下的木托架與封簷板（山牆面）
        for k in (-1, 1):
            pts = [g.P(0 if k > 0 else 1)(0.0, t / 6) - UP * 1.2 for t in range(7)]
            hk.emit("timber", 0x5a4030, loft(pts, [(-0.4, -1.6), (0.4, -1.6), (0.4, 0.2), (-0.4, 0.2)]), None, sharp=50)
        for xx in (-half + 1.2, half - 1.2):
            yy = g.P(0 if xx >= 0 else 1)(u_front, 1 - abs(xx) / (half + 1.6)).y - floor - 1.6
            hk.emit("timber", 0x6a4a34, hk.bevel_box(1.1, 1.3, rake_f + 0.5, 0.18, (xx, yy - 1.3, (rake_f + 0.5) / 2 - 0.5)), f, sharp=40)
            strut = [(xx, yy - 7.0, 0.0), (xx, yy - 1.3, rake_f - 1.0)]
            hk.emit("timber", 0x6a4a34, hk.tube(strut, 0.45, 8), f, sharp=50)
    return v


def oldhouse2():
    """參考 001689：山腳下一排窄高的街屋，三戶連棟，高度、牆色、遮雨窗板的顏色都不一樣；
    每層有深出挑的木陽台、木欄杆、扶手上的花盆，有的樓層晾著衣服；山牆朝街、出簷很深，木托架撐著。
    左邊那戶的牆吃主色，三戶的窗板與門吃輔色以外的固定色。"""
    floor = 3.0
    hk.emit("stone", 0xd8d2c8, hk.bevel_box(46.4, 12 + floor, 34, 0.5, (0, -12, -4)), None, sharp=40)
    hk.emit("ashlar", 0xccc6ba, hk.bevel_box(46.4, 12 + floor - 0.3, 8, 0.4, (0, -12, 16)), None, sharp=40)
    street_unit(-23, -8.2, 4, 22.5, "wall*", 0xf2eee6, "oldtile", CLAY_N, 0x2f6a52, 41, ("full", "laundry", "half"))
    street_unit(-8.2, 6.4, 3, 23.5, "wall", 0xf0e2c4, "roof", GREY_N, 0x8a3428, 42, ("half", "full"), z_front=9.5)
    street_unit(6.4, 23, 3, 25.0, "wall", 0xe2e6e2, "oldtile", hk.shade(CLAY_N, 0.95), 0x2f5a86, 43, ("laundry", "full"), z_front=10.5)
    # 店門口：盆栽、一張小凳、門牌燈
    hk.planter((-19.5, floor, 15.0), 1.8, 2.6, seed=44, color=0xa85a3c, flowers=(0xe04a3a, 0xf2b632))
    hk.planter((20.5, floor, 14.5), 1.6, 2.4, seed=45, color=0x8a6a4a, plant="barrel")
    hanging_sign("芋圓", (-7.6, floor + 6.5, 12.6), 3.8, back=0x8a2a1c, turn=0.0)


# ---------- 廟宇構件 ----------
def poly_roof(low_pts, top_pts, y, rise, lift, key, base, rnd, power=1.45, pitch=3.6, course=6.5, hip_key="tile", hip_color=0x2f7a68,
              tile_seg=4, under=0x8a3a2a, tip=1.0, caps=True, ridge_top=True, cap_n=12, flare=0.05, hips=True, bare=(), nu=14, nv=6, tones=None,
              hip_n=10, r=1.05, hip_size=2.6, hip_round=2, ceiling=False):
    """多邊形翹角瓦頂（歇山、六角、八角）：low_pts 是簷口的角、top_pts 是屋頂上緣的角（(x, z)），
    屋面凹曲、四角往上翹，筒瓦垂直簷口往上鋪、碰到垂脊就停，簷口一排瓦當與滴水，垂脊尾端上揚。"""
    n = len(low_pts)
    L = [Vector((x, 0, z)) for x, z in low_pts]
    T = [Vector((x, 0, z)) for x, z in top_pts]

    def side_P(i):
        a, b = L[i], L[(i + 1) % n]
        ta, tb = T[i], T[(i + 1) % n]

        def P(u, v):
            e = abs(2 * u - 1) ** 3.2
            p = a.lerp(b, u).lerp(ta.lerp(tb, u), v)
            p = p * (1 + flare * e * (1 - v) ** 2)
            p.y = y + rise * v ** power + lift * e * (1 - v) ** 2
            return p
        return P

    def tile_P(i):
        """筒瓦用的參數：s 沿簷口（0～1）、v 往上，和簷口垂直；超出上緣的部分由 vmax 擋掉。"""
        a, b = L[i], L[(i + 1) % n]
        ta, tb = T[i], T[(i + 1) % n]
        axis = (b - a)
        half = axis.length / 2
        axis.normalize()
        mid, tmid = (a + b) / 2, (ta + tb) / 2

        def P(u, v):
            sx = (u * 2 - 1) * half
            e = abs(2 * u - 1) ** 3.2
            p = (mid + axis * sx).lerp(tmid + axis * sx, v)
            p = p * (1 + flare * e * (1 - v) ** 2)
            p.y = y + rise * v ** power + lift * e * (1 - v) ** 2
            return p
        thalf = (tb - ta).length / 2
        vmax = lambda u: 1.0 if abs((u * 2 - 1) * half) <= thalf else max(0.0, (half - abs((u * 2 - 1) * half)) / max(0.01, half - thalf))
        return P, vmax, half
    nu, nv = (2, 1) if low() else (nu, nv)
    for i in range(n):
        P = side_P(i)
        hk.emit(key, base, surface(P, nu, nv), None, solid=False, sharp=50, ao=0.5)
        if not low():
            # 簷下的封板（暗紅）；bare 裡的那幾面（看不到的背面）只鋪屋面板，照片材質本身就是瓦
            under_P = lambda u, v, P=P: P(u, v) - UP * 1.6
            # ceiling：亭子、塔簷從底下看得到整個屋頂底面，封板補滿，不然看得到瓦片的背面
            hk.emit("paint", under, surface(under_P, nu, 3 if ceiling else 2, v1=1.0 if ceiling else 0.32, want=-UP), None, solid=False, sharp=60)
            edge = inset_edge(P, nu)
            hk.emit("paint", hk.shade(under, 0.8), loft(edge, [(-0.35, -2.0), (0.35, -2.0), (0.35, 0.0), (-0.35, 0.0)]), None, sharp=50)
            tp, vmax, half = tile_P(i)
            cols = max(3, int(half * 2 / pitch))
            if i not in bare:
                lay_tiles(tp, cols, key, base, rnd, r=r, course=course, vmax=vmax, caps=caps, cap_n=cap_n, u0=0.01, u1=0.99, drip=True, tile_seg=tile_seg, tones=tones)
    if not hips:
        return side_P
    # 垂脊：沿角往下、尾端翹起
    for i in range(n):
        P = side_P(i)
        k = 3 if low() else hip_n
        pts = [P(0, 1 - q / k) + UP * 1.0 for q in range(k + 1)]
        out = Vector((pts[-1].x - pts[-2].x, 0, pts[-1].z - pts[-2].z)).normalized()
        pts += [pts[-1] + out * 2.4 * tip + UP * 1.4 * tip, pts[-1] + out * 4.0 * tip + UP * 4.6 * tip, pts[-1] + out * 4.6 * tip + UP * 6.4 * tip]
        hk.emit(hip_key, hip_color, loft(pts, round_rect(hip_size, hip_size, hip_size * 0.35, 1 if low() else hip_round, -hip_size / 2), scale=lambda t: 1 - 0.55 * max(0, t - 0.7) / 0.3), None, sharp=60)
    return side_P


def frustum(w0, w1, h, d0=None, d1=None):
    """上大下小的方斗（斗拱的斗）：底面中心在原點。"""
    d0 = d0 or w0
    d1 = d1 or w1
    v = [(-w0 / 2, 0, -d0 / 2), (w0 / 2, 0, -d0 / 2), (w0 / 2, 0, d0 / 2), (-w0 / 2, 0, d0 / 2),
         (-w1 / 2, h * 0.55, -d1 / 2), (w1 / 2, h * 0.55, -d1 / 2), (w1 / 2, h * 0.55, d1 / 2), (-w1 / 2, h * 0.55, d1 / 2),
         (-w1 / 2, h, -d1 / 2), (w1 / 2, h, -d1 / 2), (w1 / 2, h, d1 / 2), (-w1 / 2, h, d1 / 2)]
    f = [[0, 3, 2, 1]]
    for j in (0, 4):
        for i in range(4):
            f.append([j + i, j + (i + 1) % 4, j + 4 + (i + 1) % 4, j + 4 + i])
    f.append([8, 9, 10, 11])
    return v, f


def arm(L, h, d):
    """拱：一條橫木，兩端下緣捲殺成圓弧（沿本地 x，底面中心在原點，厚度沿 z）。"""
    n = 2 if low() else 3
    r = h * 0.85
    pts = [(-L / 2 + r, 0), (L / 2 - r, 0)]
    pts += [(L / 2 - r + r * math.sin(math.pi / 2 * i / n), r - r * math.cos(math.pi / 2 * i / n)) for i in range(1, n + 1)]
    pts += [(L / 2, h), (-L / 2, h)]
    pts += [(-L / 2 + r - r * math.sin(math.pi / 2 * (n - i) / n), r - r * math.cos(math.pi / 2 * (n - i) / n)) for i in range(0, n)]
    return hk.extrude(pts, -d / 2, d / 2)


def bracket(pos, yaw, s=1.0, c1=0x2f7a68, c2=0x2a5f9a, c3=LACQUER, out=True):
    """一朵斗拱：坐斗、兩層往兩側伸的拱、往外挑的翹，拱頭上各一個小斗；青綠、藍、朱紅相間，邊緣描金。"""
    rot = Matrix.Rotation(yaw, 3, "Y")
    P = Vector(pos)
    T = lambda vf, t=(0, 0, 0), m=None: hk.transform(vf, rot @ (m or Matrix.Identity(3)), tuple(P + rot @ Vector(t) * 1.0))
    sc = lambda vf: ([(p[0] * s, p[1] * s, p[2] * s) for p in vf[0]], vf[1])
    along_z = Matrix.Rotation(math.pi / 2, 3, "Y")
    hk.emit("paint", c1, T(sc(frustum(2.8, 3.8, 1.9)), (0, 0, 0)), None, sharp=40)
    if low():
        hk.emit("paint", c3, T(sc(hk.cuboid(-6, 6, 1.9, 4.6, -1, 1)), (0, 0, 0)), None)
        return
    hk.emit("paint", c3, T(sc(arm(10, 1.6, 1.4)), (0, 1.9 * s, 0)), None, sharp=40)
    if out:
        hk.emit("paint", c2, T(sc(arm(8.5, 1.6, 1.4)), (0, 1.9 * s, 0), along_z), None, sharp=40)
    for k in (-1, 1):
        hk.emit("paint", c1, T(sc(frustum(1.8, 2.5, 1.4)), (k * 4.2 * s, 3.5 * s, 0)), None, sharp=40)
        if out:
            hk.emit("paint", c1, T(sc(frustum(1.8, 2.5, 1.4)), (0, 3.5 * s, k * 3.4 * s)), None, sharp=40)
    hk.emit("paint", c2, T(sc(arm(15, 1.6, 1.4)), (0, 4.9 * s, 0)), None, sharp=40)
    if out:
        hk.emit("paint", c3, T(sc(arm(12, 1.6, 1.4)), (0, 4.9 * s, 0.6 * s), along_z), None, sharp=40)
    for k in (-1, 1):
        hk.emit("paint", c1, T(sc(frustum(1.8, 2.5, 1.4)), (k * 6.6 * s, 6.5 * s, 0)), None, sharp=40)
    # 描金：拱頭下緣一道金線
    hk.emit("iron", GOLD, T(sc(hk.cuboid(-7.5, 7.5, 4.85, 5.05, 0.72, 0.8, skip=("back",))), (0, 0, 0)), None)


def painted_beam(x0, x1, y, z, h, d, c_end=0x2a5f9a, c_mid=0x2f7a68, c_core=LACQUER, frame=None, panel=None):
    """彩繪額枋：兩端箍頭（藍綠色帶）、找頭、中間枋心，分界處凸起描金線；frame 是 Facade（None 就沿世界 x）。"""
    L = x1 - x0
    cx = (x0 + x1) / 2
    if low():
        hk.emit("paint", c_core, hk.bevel_box(L, h, d, 0, (cx, y, z)), frame)
        return
    segs = [(0.0, 0.07, c_end), (0.07, 0.11, GOLD), (0.11, 0.27, c_mid), (0.27, 0.73, c_core), (0.73, 0.89, c_mid), (0.89, 0.93, GOLD), (0.93, 1.0, c_end)]
    for a0, a1, col in segs:
        key = "iron" if col == GOLD else "paint"
        hk.emit(key, col, hk.bevel_box(L * (a1 - a0), h, d, 0.15, (x0 + L * (a0 + a1) / 2, y, z)), frame, sharp=40)
    # 枋心的描金框與找頭的旋花（金色小圓）
    for yy in (y + 0.35, y + h - 0.55):
        hk.emit("iron", GOLD, hk.cuboid(x0 + L * 0.27, x0 + L * 0.73, yy, yy + 0.2, z + d / 2, z + d / 2 + 0.15, skip=("back",)), frame)
    for k in (0.19, 0.81):
        hk.emit("iron", GOLD, hk.transform(disc(h * 0.3, 16, 0.2, back=False), None, (x0 + L * k, y + h / 2, z + d / 2)), frame, sharp=50)
        hk.emit("paint", 0xe8e0d0, hk.transform(disc(h * 0.17, 12, 0.3, back=False), None, (x0 + L * k, y + h / 2, z + d / 2)), frame, sharp=50)


def queti(pos, yaw, k=1, s=1.0, color=0x2f7a68):
    """雀替：柱頭兩側的鏤空木雕托木，側面是渦卷曲線，表面貼一層鎏金的捲草浮雕。k 是往哪邊伸。"""
    if low():
        return
    rot = Matrix.Rotation(yaw, 3, "Y")
    P = Vector(pos)
    L, H = 7.0 * s, 5.0 * s
    pts = [(0, 0), (k * L, 0)]
    for i in range(1, 13):
        t = i / 12
        x = k * L * (1 - t)
        yb = -H * (t ** 0.8) * (0.85 + 0.15 * math.cos(t * math.pi * 4))
        pts.append((x, yb))
    if k < 0:
        pts = pts[::-1]
    v, f = hk.extrude(pts, -0.6 * s, 0.6 * s)
    hk.emit("paint", color, hk.transform((v, f), rot, tuple(P)), None, sharp=40)
    # 鎏金捲草：兩面各一條螺旋
    for side in (-1, 1):
        spiral = []
        for i in range(10):
            a = i / 9 * TAU * 1.3
            r = (0.5 + 1.6 * i / 9) * s
            spiral.append((k * (L * 0.42 + math.cos(a) * r * 0.9), -H * 0.38 + math.sin(a) * r * 0.7, side * 0.75 * s))
        hk.emit("iron", GOLD, hk.transform(hk.tube(spiral, lambda t: 0.32 * s * (1 - 0.5 * t), 4), rot, tuple(P)), None, sharp=60)
        hk.emit("iron", GOLD, hk.transform(hk.tube([(k * 0.6 * s, -0.5 * s, side * 0.75 * s), (k * L * 0.75, -0.6 * s, side * 0.75 * s), (k * L * 0.92, -1.6 * s, side * 0.75 * s)], 0.3 * s, 5), rot, tuple(P)), None, sharp=60)


# ---------- 雕塑式隱函數（石獅、龍柱）：借用 pilots.py 的 SDF 工具（不改那支檔案） ----------
def _sdf():
    import numpy as np
    import pilots as pl
    return np, pl


def bounded(f, c, R):
    """小零件只在自己的外接球附近才真的算，其他地方回傳到外接球的距離（不會比真實距離大，平滑聯集照樣正確）。"""
    np, _ = _sdf()
    c = np.asarray(c, float)

    def g(P):
        d = np.linalg.norm(P - c, axis=1) - R
        m = d < 0.8
        if m.any():
            d = d.copy()
            d[m] = f(P[m])
        return d
    return g


def rbox(c, half, r, rot=None):
    """圓角方塊（大而方的獅頭、口鼻）；rot 是 3×3（本地到世界）。"""
    np, _ = _sdf()
    c = np.asarray(c, float)
    hf = np.asarray(half, float) - r
    R = None if rot is None else np.asarray(rot, float)

    def f(P):
        q = P - c
        if R is not None:
            q = q @ R
        q = np.abs(q) - hf
        return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - r
    return f


def sball(c, r):
    np, _ = _sdf()
    c = np.asarray(c, float)
    return lambda P: np.linalg.norm(P - c, axis=1) - r


def curl(c, n, r):
    """螺旋捲毛：一顆鼓起的毛團，表面刻一圈溝、中心一個小渦，遠看是一顆顆螺髮。n 是朝外的方向。"""
    np, pl = _sdf()
    c, n = Vector(c), Vector(n).normalized()
    knob = sball(tuple(c), r)
    groove = pl.torus(tuple(c + n * r * 0.72), tuple(n), r * 0.45, r * 0.17)
    return bounded(pl.carve(knob, [(groove, 0.12)], 0.12), tuple(c), r * 1.3)


def sculpt_emit(f, lo, hi, h, target, key, color, xf, sym=False):
    """隱函數 → surface nets → 減面 → 依 xf（本地點 → 世界點）放進 house_kit 的零件表。"""
    _, pl = _sdf()
    if low():
        h, target = h * 3.2, max(160, target // 14)
    ob = pl.sculpt(f, lo, hi, h, target, sym)
    me = ob.data
    verts = [tuple(xf(Vector(v.co))) for v in me.vertices]
    faces = [list(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)
    # surface nets 出來的面方向本來就一致；減面後可能有非流形邊，讓 house_kit 重算法線反而會翻錯一部分面，
    # 相鄰面夾角變大就成了一面面的硬邊，所以不重算（solid=False）
    hk.emit(key, color, (verts, faces), None, sharp=85, solid=False)


def lion_sdf(m=1):
    """石獅（本地：+x 朝前、y 向上、z 橫向，m 決定繡球在哪一邊）：蹲坐、胸口厚、頭大而方、寬口露齒、凸眼粗眉、扁鼻，
    頭頂與頸後一排排螺旋鬃毛，胸前項圈與鈴鐺，一隻前爪踩繡球、另一隻護著小獅，背脊與腿上的肌肉起伏。"""
    np, pl = _sdf()
    E, C, B = pl.ellipsoid, pl.cone, sball
    body = pl.union([
        E((-1.5, 3.0, 0), (2.9, 3.0, 3.0)),                # 臀
        E((0.0, 5.4, 0), (2.5, 3.1, 2.5)),                 # 腹
        E((1.35, 6.9, 0), (2.0, 3.0, 2.55)),               # 厚胸
        E((0.6, 9.4, 0), (2.2, 2.0, 2.4)),                 # 頸
    ], 1.2)
    adds = []
    for z in (-1, 1):
        adds += [(E((1.2, 7.6, 1.85 * z), (1.4, 2.0, 1.05)), 0.6),            # 肩肌
                 (E((-0.9, 3.6, 2.35 * z), (1.7, 1.9, 0.9)), 0.6),            # 後腿肌
                 (E((-0.1, 1.6, 2.5 * z), (2.2, 1.5, 1.0)), 0.5),             # 收起的後腿
                 (E((1.4, 0.55, 2.55 * z), (1.25, 0.55, 0.9)), 0.4)]          # 後爪
    # 前腳：繡球那一邊抬高踩在球上，另一邊護著小獅
    for z, top in ((m, 2.85), (-m, 1.95)):
        adds += [(C((1.7, 7.0, 1.7 * z), (2.75, top + 0.3, 1.8 * z), 1.2, 0.95), 0.5),
                 (E((3.05, top, 1.85 * z), (1.3, 0.7, 1.05)), 0.35)]
        for dz in (-0.42, 0.0, 0.42):   # 腳趾
            adds.append((B((4.05, top - 0.25, 1.85 * z + dz), 0.36), 0.15))
    # 背脊與尾巴（尾端幾顆捲毛）
    adds += [(pl.chain([(-0.6, 9.8, 0), (-2.0, 8.2, 0), (-3.0, 6.1, 0), (-3.5, 4.0, 0)], [0.6, 0.62, 0.55, 0.45]), 0.6),
             (pl.chain([(-4.1, 1.6, 0), (-4.7, 3.6, 0), (-4.5, 5.6, 0), (-3.8, 6.9, 0)], [0.7, 0.65, 0.6, 0.5]), 0.5)]
    # 頭：大而方，臉頰、口鼻、下顎、眉、鼻、耳
    adds += [(rbox((1.4, 11.7, 0), (2.3, 2.3, 2.65), 1.05), 0.6),
             (rbox((3.45, 10.8, 0), (0.95, 1.0, 1.75), 0.6), 0.35),
             (rbox((3.05, 9.25, 0), (1.05, 0.5, 1.55), 0.4), 0.3),
             (E((4.35, 11.55, 0), (0.55, 0.55, 1.1)), 0.2),
             (E((3.35, 13.2, 0), (0.6, 0.4, 0.9)), 0.25)]
    for z in (-1, 1):
        adds += [(E((2.55, 10.8, 1.85 * z), (1.2, 1.2, 1.0)), 0.4),           # 臉頰
                 (B((3.55, 12.35, 1.1 * z), 0.62), 0.15),                      # 凸眼
                 (C((3.45, 13.05, 0.3 * z), (3.1, 12.9, 2.15 * z), 0.55, 0.45), 0.25),   # 粗眉
                 (E((0.5, 13.7, 2.6 * z), (0.6, 0.85, 0.4)), 0.3)]             # 耳
    f = pl.blend(body, adds, 0.5)
    # 張開的嘴、鼻孔、瞳孔
    cuts = [(E((4.05, 9.95, 0), (1.25, 0.72, 1.45)), 0.25)]
    for z in (-1, 1):
        cuts += [(B((4.8, 11.45, 0.45 * z), 0.26), 0.08), (B((4.15, 12.4, 1.1 * z), 0.22), 0.05)]
    f = pl.carve(f, cuts, 0.2)
    # 嘴裡的舌頭、獠牙與門牙
    teeth = [(E((3.55, 9.65, 0), (0.85, 0.3, 0.8)), 0.1)]
    for z in (-1, 1):
        teeth += [(C((4.25, 10.6, 1.0 * z), (4.35, 9.85, 1.0 * z), 0.26, 0.05), 0.05),
                  (C((4.05, 9.45, 0.85 * z), (4.15, 10.1, 0.85 * z), 0.22, 0.05), 0.05)]
    for z in (-0.45, -0.15, 0.15, 0.45):
        teeth.append((E((4.4, 10.45, z), (0.15, 0.25, 0.13)), 0.03))
    f = pl.blend(f, teeth, 0.05)
    # 項圈與鈴鐺
    bell = pl.carve(B((3.05, 7.6, 0), 0.8), [(rbox((3.9, 7.4, 0), (0.15, 0.08, 0.6), 0.04), 0.03)], 0.03)
    f = pl.blend(f, [(pl.torus((1.05, 8.5, 0), (0.45, 1, 0), 2.45, 0.34), 0.15), (bell, 0.1), (pl.torus((3.0, 8.35, 0), (0, 0, 1), 0.3, 0.09), 0.05)], 0.1)
    # 鬃毛：頭頂、頭後兩側、頸後，一排排螺旋捲毛
    curls = []
    hc = Vector((0.7, 11.4, 0))
    for lat, cnt, rad in ((-0.5, 7, 0.95), (0.0, 8, 0.98), (0.48, 7, 0.95), (0.92, 4, 0.9)):
        for i in range(cnt):
            az = math.radians(70 + 220 * i / max(1, cnt - 1))
            d = Vector((math.cos(az) * math.cos(lat), math.sin(lat), math.sin(az) * math.cos(lat)))
            shell = Vector((3.0 * d.x, 3.25 * d.y, 3.55 * d.z))
            curls.append(curl(tuple(hc + shell), tuple(d), rad))
    for yy, cnt in ((9.0, 6), (7.7, 5)):   # 頸後到背上
        for i in range(cnt):
            az = math.radians(120 + 120 * i / max(1, cnt - 1))
            d = Vector((math.cos(az), 0.25, math.sin(az))).normalized()
            curls.append(curl(tuple(Vector((-0.2, yy, 0)) + Vector((2.45 * d.x, 0, 2.85 * d.z))), tuple(d), 0.85))
    for p in ((-3.6, 7.4, 0.3), (-3.1, 7.9, -0.3)):
        curls.append(curl(p, (-0.6, 0.8, 0), 0.6))
    f = pl.blend(f, [(cc, 0.3) for cc in curls], 0.3)
    # 繡球（絲帶刻溝）與小獅
    ball = pl.carve(B((3.0, 1.45, 1.9 * m), 1.45), [(pl.torus((3.0, 1.45, 1.9 * m), (1, 0, 0), 1.45, 0.12), 0.05), (pl.torus((3.0, 1.45, 1.9 * m), (0, 1, 1), 1.45, 0.12), 0.05)], 0.05)
    cub = pl.union([E((3.0, 0.85, -1.9 * m), (1.15, 0.85, 0.8)), B((3.85, 1.55, -1.6 * m), 0.72)], 0.4)
    cub = pl.blend(cub, [(curl((3.5, 2.05, -1.6 * m + k * 0.45), (0, 1, 0), 0.3), 0.1) for k in (-1, 0, 1)], 0.1)
    return pl.union([f, ball, cub], 0.3)


def stone_lion(x, z, facing, s=1.0, mirror=1, seed=1):
    """石獅：雕塑式隱函數雕出來（lion_sdf），站在有線腳的須彌座上。"""
    f = lion_sdf(mirror)
    rot = Matrix.Rotation(facing, 3, "Y")
    base_y = 4.6 * s
    # 本地 +x 朝前 → 世界 +z，本地 z → 世界 -x（繞 y 轉 90 度；直接對調 x、z 是鏡射，面會整個翻到裡面變全黑）
    xf = lambda v: rot @ Vector((-v.z * s, v.y * s + base_y, v.x * s)) + Vector((x, 0, z))
    sculpt_emit(f, (-5.6, -0.3, -4.1), (5.4, 15.4, 4.1), 0.12, 5000, "ashlar", 0xbdbab2, xf)
    base = [(4.8, 0), (4.8, 0.8), (4.2, 1.2), (3.9, 1.6), (3.9, 3.0), (4.4, 3.4), (4.6, 4.0), (4.6, 4.6)]
    v, fc = hk.lathe([(r * s, h * s) for r, h in base], 4)
    v = [tuple(Matrix.Rotation(facing + math.pi / 4, 3, "Y") @ Vector(p) + Vector((x, 0, z))) for p in v]
    hk.emit("ashlar", 0xb2aea4, (v, fc + [[4 * (len(base) - 1) + i for i in range(4)]]), None, sharp=40)


def dragon_sdf(spin=1, r=2.4, h=34.0):
    """盤柱龍（本地：柱軸在 y 軸上，柱半徑 r）：龍身由細尾到粗腹再收到頸，一圈圈刻溝的鱗甲，
    背上一排背鰭，四隻腳的爪抓住柱身，龍頭朝外（角、鬚、凸眼、張口露牙），柱身上幾朵淺浮雕的雲。"""
    np, pl = _sdf()
    k = 44
    turns = 2.1
    path, radii, outs, tans = [], [], [], []
    for i in range(k + 1):
        t = i / k
        a = spin * t * turns * TAU + 0.8
        rr = r + 1.0 + 0.3 * math.sin(t * 13.0)   # 身體一起一伏地離開柱面，不是貼死的一條管子
        path.append(Vector((math.sin(a) * rr, 4.5 + t * (h - 11.5) + 0.5 * math.sin(t * 9.0), math.cos(a) * rr)))
        radii.append((0.32 + 1.1 * math.sin(min(1.0, t / 0.6) * math.pi / 2) - 0.35 * max(0.0, (t - 0.78) / 0.22)) * (1 + 0.1 * math.sin(t * 17.0)))
        outs.append(Vector((math.sin(a), 0, math.cos(a))))
    for i in range(k + 1):
        tans.append((path[min(k, i + 1)] - path[max(0, i - 1)]).normalized())
    body = pl.chain([tuple(p) for p in path], radii)
    adds, cuts = [], []
    for i in range(3, k - 1):
        t = i / k
        o, tg, rad = outs[i], tans[i], radii[i]
        # 背鰭：朝外上方的三角鰭，收尖
        if i % 2 == 0:
            # 背鰭：沿背脊一片片有厚度的圓鰭（太薄的鰭減面後會碎成尖片）
            up_o = (o * 0.75 + UP * 0.66).normalized()
            sd = tg.cross(up_o).normalized()
            Rf = np.array([[tg.x, up_o.x, sd.x], [tg.y, up_o.y, sd.y], [tg.z, up_o.z, sd.z]])
            cen = path[i] + up_o * (rad * 0.85 + 0.25)
            adds.append((bounded(pl.ellipsoid(tuple(cen), (0.75, 0.5 + 0.3 * t, 0.36), Rf), tuple(cen), 1.2), 0.2))
        # 鱗甲：沿身體一圈圈淺溝
        cuts.append((bounded(pl.torus(tuple(path[i]), tuple(tg), rad * 1.04, 0.2), tuple(path[i]), rad + 0.6), 0.06))
    # 四隻腳：上臂往柱子那邊彎下去，三爪抓在柱面上
    for t in (0.3, 0.42, 0.7, 0.82):
        i = int(t * k)
        p, o, tg = path[i], outs[i], tans[i]
        side = 1 if i % 2 else -1
        elbow = p + o * 0.9 - UP * 1.9 + tg * side * 1.6
        grip_a = math.atan2(elbow.x, elbow.z) + side * 0.25
        grip = Vector((math.sin(grip_a) * (r + 0.35), elbow.y - 1.4, math.cos(grip_a) * (r + 0.35)))
        leg = pl.chain([tuple(p), tuple(elbow), tuple(grip)], [0.7, 0.55, 0.42])
        claws = []
        for dk in (-0.45, 0.0, 0.45):
            ca = grip_a + dk * 0.4
            tip = Vector((math.sin(ca) * (r + 0.1), grip.y - 1.2, math.cos(ca) * (r + 0.1)))
            claws.append(pl.chain([tuple(grip), tuple((grip + tip) / 2 + Vector((math.sin(ca), 0, math.cos(ca))) * 0.25), tuple(tip)], [0.28, 0.2, 0.06]))
        adds.append((bounded(pl.union([leg] + claws, 0.15), tuple(elbow), 4.5), 0.35))
    # 龍頭：朝外、微微往下看
    hp = path[-1]
    fwd = (outs[-1] * 0.92 - UP * 0.25).normalized()
    sd = fwd.cross(UP).normalized()
    up = sd.cross(fwd).normalized()
    Rm = np.array([[fwd.x, up.x, sd.x], [fwd.y, up.y, sd.y], [fwd.z, up.z, sd.z]])
    hc = hp + outs[-1] * 0.8 + UP * 0.6
    at = lambda a, b, c: tuple(hc + fwd * a + up * b + sd * c)
    head = [(pl.ellipsoid(at(0, 0, 0), (1.55, 1.25, 1.25), Rm), 0.5),
            (pl.ellipsoid(at(1.8, -0.15, 0), (1.45, 0.75, 0.95), Rm), 0.4),
            (pl.ellipsoid(at(1.55, -1.05, 0), (1.3, 0.32, 0.8), Rm), 0.25),
            (sball(at(3.05, 0.1, 0), 0.5), 0.2)]
    for z in (-1, 1):
        head += [(sball(at(0.9, 0.75, 0.8 * z), 0.42), 0.15),
                 (pl.cone(at(0.7, 1.05, 0.25 * z), at(1.1, 1.0, 1.0 * z), 0.3, 0.2), 0.15),
                 (pl.chain([at(0.0, 1.0, 0.5 * z), at(-1.2, 2.0, 0.9 * z), at(-2.4, 2.4, 1.3 * z)], [0.32, 0.22, 0.07]), 0.2),     # 角
                 (pl.chain([at(2.6, -0.4, 0.75 * z), at(3.4, -0.9, 1.9 * z), at(3.9, -2.1, 2.5 * z), at(3.8, -3.2, 2.7 * z)], [0.14, 0.11, 0.08, 0.05]), 0.08),  # 鬚
                 (pl.cone(at(2.75, -0.55, 0.55 * z), at(2.8, -1.15, 0.55 * z), 0.18, 0.04), 0.05)]   # 獠牙
        for j in range(4):   # 頸上的鬃
            head.append((pl.cone(at(-0.8 - j * 0.5, 0.6 - j * 0.3, 0.7 * z), at(-1.9 - j * 0.6, 1.1 - j * 0.4, 1.3 * z), 0.3, 0.05), 0.15))
    adds.append((bounded(pl.blend(pl.ellipsoid(at(0, 0, 0), (1.55, 1.25, 1.25), Rm), head, 0.3), tuple(hc), 7.0), 0.5))
    f = pl.blend(body, adds, 0.3)
    f = pl.carve(f, cuts + [(pl.ellipsoid(at(2.25, -0.62, 0), (1.15, 0.28, 0.85), Rm), 0.15)], 0.05)
    # 柱身上的雲：幾片貼著柱面的扁橢球，淺浮雕
    rnd = random.Random(7 if spin > 0 else 8)
    clouds = []
    for _ in range(8):
        a0 = rnd.uniform(0, TAU)
        yy = rnd.uniform(5, h - 7)
        for j, (da, dy, s0) in enumerate(((0, 0, 1.0), (0.25, 0.45, 0.75), (-0.22, 0.35, 0.7), (0.45, -0.2, 0.55))):
            a = a0 + da
            o = Vector((math.sin(a), 0, math.cos(a)))
            tg = Vector((math.cos(a), 0, -math.sin(a)))
            Rc = np.array([[o.x, 0, tg.x], [0, 1, 0], [o.z, 0, tg.z]])
            clouds.append(bounded(pl.ellipsoid(tuple(o * r + UP * (yy + dy)), (0.5, 0.65 * s0, 1.0 * s0), Rc), tuple(o * r + UP * (yy + dy)), 1.3))
        # 雲尾：一道捲起的細條
        a = a0 - 0.35
        clouds.append(bounded(pl.torus(tuple(Vector((math.sin(a), 0, math.cos(a))) * (r + 0.1) + UP * (yy - 0.3)), (math.sin(a), 0, math.cos(a)), 0.5, 0.26), tuple(Vector((math.sin(a), 0, math.cos(a))) * r + UP * yy), 1.0))
    return pl.blend(f, [(c, 0.25) for c in clouds], 0.25)


_DRAGONS = {}


def dragon_column(x, z, y0, h, spin=1, seed=1):
    """龍柱：圓石柱（32 段）、蓮花柱礎與柱頭，加上雕塑式隱函數雕出來的盤龍（dragon_sdf）。同一個方向的龍只雕一次。"""
    n = seg(32)
    r = 2.4
    hk.emit("ashlar", 0xb6b2a8, closed_lathe([(4.2, 0), (4.4, 1.2), (3.8, 2.2), (3.2, 2.8), (r * 1.08, 3.4)], n, (x, y0, z)), None, sharp=50)
    hk.emit("ashlar", 0xaeaaa0, closed_lathe([(r, 0), (r * 0.96, h - 3.4)], n, (x, y0 + 3.4, z)), None, sharp=60)
    hk.emit("ashlar", 0xb6b2a8, closed_lathe([(r * 1.02, 0), (3.3, 1.0), (3.4, 1.8)], n, (x, y0 + h - 1.8, z)), None, sharp=50)
    key = (spin, low())
    if key not in _DRAGONS:
        before = len(hk.S.parts)
        sculpt_emit(dragon_sdf(spin, r, h), (-8.0, 1.5, -8.0), (8.0, h - 1.5, 8.0), 0.13, 5800, "ashlar", 0xc2beb4, lambda v: v)
        _DRAGONS[key] = hk.S.parts[before:]
        del hk.S.parts[before:]
    for part in _DRAGONS[key]:
        q = dict(part)
        q["v"] = [Vector((v.x + x, v.y + y0, v.z + z)) for v in part["v"]]
        hk.S.parts.append(q)


def censer(x, z, y=0.0):
    """香爐：車削的爐身與爐蓋、三隻獸足、兩側的耳，裡面插著幾炷香。"""
    n = seg(32)
    hk.emit("ashlar", 0xb8b4aa, hk.bevel_box(11, 3.0, 11, 0.4, (x, y, z)), None, sharp=40)
    body = [(3.0, 0), (4.8, 1.2), (6.0, 3.4), (6.2, 5.6), (5.4, 7.4), (6.4, 8.0), (6.4, 8.8), (5.6, 9.0)]
    hk.emit("paint", 0x8a6a3a, closed_lathe(body, n, (x, y + 6.0, z)), None, sharp=60)
    if low():
        return
    for k in range(3):
        a = k / 3 * TAU + 0.5
        hk.emit("paint", 0x7a5a30, hk.tube([(x + math.sin(a) * 4.2, y + 7.4, z + math.cos(a) * 4.2), (x + math.sin(a) * 5.4, y + 4.4, z + math.cos(a) * 5.4), (x + math.sin(a) * 5.0, y + 3.0, z + math.cos(a) * 5.0)], lambda t: 1.1 - 0.4 * t, 10), None, sharp=60)
    for k in (-1, 1):
        hk.emit("paint", 0x8a6a3a, hk.tube([(x + k * 5.8, y + 13.2, z), (x + k * 8.2, y + 14.6, z), (x + k * 8.4, y + 17.0, z), (x + k * 6.4, y + 16.4, z)], 0.6, 10), None, sharp=60)
    lid = [(5.4, 0), (5.0, 1.0), (3.4, 2.6), (1.6, 3.4), (1.2, 4.4), (1.8, 5.2), (0.2, 6.6)]
    hk.emit("paint", 0x947240, closed_lathe(lid, n, (x, y + 15.0, z)), None, sharp=60)
    for k in range(5):
        hx = x - 2 + k
        hk.emit("paint", 0xb3301f, hk.tube([(hx, y + 14.0, z + (k % 2) * 0.6), (hx + 0.2, y + 21.0, z + (k % 2) * 0.6)], 0.14, 4), None)
        hk.emit("glow", 0xff7a30, hk.tube([(hx + 0.2, y + 21.0, z + (k % 2) * 0.6), (hx + 0.2, y + 21.6, z + (k % 2) * 0.6)], 0.2, 4), None)


def temple_door(f, x, y, w, h, seed=1):
    """廟門：石門框、兩扇朱漆門板，每扇一排排鎏金門釘、獸首門環，門檻高。"""
    rnd = random.Random(seed)
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    hk.cut(f, pts, 4.0)
    if low():
        hk.emit("paint", LACQUER, hk.fill(pts, 0.2), f, solid=False)
        return
    hk.emit("ashlar", 0xc0bcb2, hk.sweep(pts, [(-0.15, -3.9), (-0.15, 0.4), (1.8, 0.4), (2.2, 0.0)]), f, sharp=40)
    hk.emit("ashlar", 0xb8b4aa, hk.bevel_box(w + 2, 2.2, 4.0, 0.3, (x, y - 0.1, -1.6)), f, sharp=40)
    for k in (-1, 1):
        cx = x + k * w / 4
        hk.emit("paint", hk.shade(LACQUER, rnd.uniform(0.9, 1.0)), hk.bevel_box(w / 2 - 0.1, h - 2.4, 1.0, 0.2, (cx, y + 2.1, -2.0)), f, sharp=40)
        rows, cols = (5, 3) if h > 22 else (4, 3)
        studs = []
        for i in range(cols):
            for j in range(rows):
                px = cx + (i - (cols - 1) / 2) * (w / 2) * 0.24
                py = y + 4.0 + (h - 7.5) * j / (rows - 1)
                studs.append(hk.transform(hk.lathe([(0.55, 0), (0.05, 0.55)], 6), Matrix.Rotation(math.pi / 2, 3, "X"), (px, py, -1.5)))
        hk.emit("iron", GOLD, hk.merge(*studs), f, sharp=60)
        ring = [(cx - k * w * 0.18 + math.cos(a) * 1.1, y + h * 0.45 + math.sin(a) * 1.1, -1.0) for a in [i / 16 * TAU for i in range(16)]]
        hk.emit("iron", GOLD, hk.tube(ring, 0.18, 5, closed=True), f, sharp=60)
        hk.emit("iron", 0xb88a30, hk.transform(disc(1.0, 16, 0.4, back=False), None, (cx - k * w * 0.18, y + h * 0.45 + 1.2, -1.5)), f, sharp=50)


def round_stone_window(f, x, y, r, seed=1):
    """石雕圓窗：厚石框（32 段）、一排竹節石櫺，後面暗。"""
    n = seg(32)
    ring = circle(r, n, x, y)
    hk.cut(f, ring, 4.0)
    if low():
        hk.emit("ashlar", 0xc4beb0, hk.fill(circle(r + 1.5, 8, x, y), 0.15), f, solid=False)
        return
    hk.emit("ashlar", 0xc8c2b4, hk.sweep(ring, [(-0.15, -3.9), (-0.15, 0.5), (1.8, 0.5), (2.3, 0.0), (2.3, -0.3)]), f, sharp=40)
    for i in range(5):
        bx = x - r + 2 * r * (i + 0.5) / 5
        hh = math.sqrt(max(0.1, r * r - (bx - x) ** 2))
        prof = [(0.55, -hh), (0.55, -hh * 0.34), (0.75, -hh * 0.3), (0.55, -hh * 0.26), (0.55, hh * 0.3), (0.75, hh * 0.34), (0.55, hh * 0.38), (0.55, hh)]
        v, fc = hk.lathe(prof, 8)
        hk.emit("ashlar", 0xbcb6aa, ([(p[0] + bx, p[1] + y, p[2] - 1.8) for p in v], fc), f, sharp=60)
    hk.emit("room", 0x1a1614, hk.fill(ring, -3.8), f, solid=False)


def temple():
    """台灣廟宇：三層石台基、正面石階與石欄杆、一對石獅、香爐；正殿五開間，前廊中門兩側一對龍柱、其餘是方石柱，
    柱頭上斗拱、彩繪額枋、鎏金雀替；重簷歇山頂鋪橘紅筒瓦（照片材質），屋脊是燕尾脊，脊上一對龍與寶珠；
    兩側護龍是人字頂、燕尾脊。尺寸與方位對齊舊版（正殿 112 × 66、地坪高 12、前廊柱在 z = 43）。"""
    rnd = random.Random(70)
    # 台基：三層，最下層用一塊塊花崗石砌，石塊大小與顏色不一
    hk.emit("ashlar", 0xb8b4aa, hk.bevel_box(190, 24, 150, 0.8, (0, -20, 0)), None, sharp=40)
    if not low():
        x = -95.0
        row = 0
        for yy in (0.2,):
            x = -95.0 + (row % 2) * 5
            while x < 95:
                bw = rnd.uniform(8, 13)
                x1 = min(95.0, x + bw)
                hk.emit("ashlar", hk.shade(0xc0bcb2, rnd.uniform(0.86, 1.06)), hk.bevel_box(x1 - x - 0.35, 3.6, 1.0, 0.25, ((x + x1) / 2, yy, 75.2)), None, sharp=40)
                x = x1
            row += 1
    for i, (w, d) in enumerate(((172, 132), (154, 114))):
        hk.emit("ashlar", hk.shade(0xbcb8ae, 0.97 + i * 0.03), hk.bevel_box(w, 4, d, 0.5, (0, 4 + i * 4, 0)), None, sharp=40)
    # 石階：兩側踏步，中間一道御路石雕（浮雕雲龍）
    for i in range(6):
        for sx in (-1, 1):
            hk.emit("ashlar", hk.shade(0xb4b0a6, 0.94 + 0.02 * (i % 3)), hk.bevel_box(15, 2.0, 3.4, 0.25, (sx * 13.5, 2 * i, 76.5 - 3 * i)), None, sharp=40)
    hk.emit("ashlar", 0xc4c0b6, hk.transform(hk.bevel_box(12, 1.2, 21, 0.3, (0, 0, 0)), Matrix.Rotation(math.atan2(12, 18), 3, "X"), (0, 5.4, 69.5)), None, sharp=40)
    if not low():
        ang = math.atan2(12, 18)
        relief = []
        for i in range(16):
            t = i / 15
            relief.append(cap((math.sin(t * TAU * 1.5) * 3.0, 0.9, -9 + 18 * t), (math.sin((t + 1 / 15) * TAU * 1.5) * 3.0, 0.9, -9 + 18 * (t + 1 / 15)), 0.75 - 0.3 * t))
        relief.append(ell((math.sin(0) * 3.0, 1.2, -9.5), 1.3, (1.0, 0.6, 1.3)))
        rm = Matrix.Rotation(ang, 3, "X")
        relief = [(e[0], tuple(rm @ Vector(e[1]) + Vector((0, 5.4, 69.5))), e[2]) + tuple(e[3:4]) + ((rm.to_quaternion() @ e[4]) if len(e) > 4 and e[4] is not None else None,) for e in relief]
        blob(relief, "ashlar", 0xc8c4ba, res=0.35, tris=600)
    # 石欄杆：望柱（柱頭是蓮苞）、扶手、下面的雕花欄板
    for s in (-1, 1):
        n = 9
        for i in range(n + 1):
            x = s * (24 + i * 69 / n)
            hk.emit("ashlar", 0xc0bcb2, hk.bevel_box(2.4, 8.4, 2.4, 0.3, (x, 4, 73)), None, sharp=40)
            hk.emit("ashlar", 0xc8c4ba, closed_lathe([(1.3, 0), (1.5, 0.6), (1.1, 1.2), (1.4, 2.2), (0.9, 3.2), (0.1, 3.8)], seg(10), (x, 12.4, 73)), None, sharp=60)
            if i < n:
                mx = x + s * 69 / n / 2
                hw = (69 / n - 2.4) / 2
                hk.emit("ashlar", 0xbcb8ae, hk.cuboid(mx - hw, mx + hw, 10.2, 11.4, 72.2, 73.8, skip=("left", "right", "bottom")), None, sharp=40)
                hk.emit("ashlar", hk.shade(0xb4b0a6, rnd.uniform(0.95, 1.04)), hk.cuboid(mx - hw, mx + hw, 4.6, 9.2, 72.5, 73.5, skip=("left", "right", "bottom")), None, sharp=40)
                if not low():
                    hk.emit("ashlar", 0xa8a49a, hk.cuboid(mx - (69 / n - 4.6) / 2, mx + (69 / n - 4.6) / 2, 5.5, 8.3, 73.4, 73.8, skip=("back",)), None, sharp=40)
        stone_lion(s * 34, 92, 0.0, s=1.15, mirror=-s, seed=71 + s)
    censer(0, 100)

    # 正殿
    y0, front = 12, 43
    hall = hk.volume("wall", 112, 40, 66, (0, y0, 0), 0xa8321f, fine_sides=(1, 3), below=2, round_r=0.5, grid=(8, 7))
    face = hall.face(0)
    hk.emit("ashlar", 0xbcb8ae, hk.bevel_box(114, 6, 1.6, 0.3, (0, 0, 0.3)), face, sharp=40, weather=hall)
    temple_door(face, 0, 0, 22, 28, seed=72)
    for s in (-1, 1):
        temple_door(face, s * 26, 0, 14, 25, seed=73 + s)
        round_stone_window(face, s * 45, 20, 6.4, seed=75 + s)
    for side in (1, 3):
        f = hall.face(side)
        for x in (-16, 16):
            bar_window(f, x, 13, 9, 13, bars=4, seed=80 + side + x, frame_key="ashlar", frame=0xc8c2b4, sill=True)
    # 前廊：兩端方石柱、中間四根龍柱，柱頭斗拱、彩繪額枋、雀替
    for i in range(6):
        x = -50 + i * 20
        if i in (2, 3):   # 中門兩側一對龍柱（左右盤的方向相反），外側是方石柱
            dragon_column(x, front, y0, 34, 1 if x > 0 else -1, seed=100 + i)
        else:
            column(x, front, y0, 34, r=2.2, key="ashlar", color=0xb4b0a6, base=0xbcb8ae, square=True)
        bracket((x, 51.2, front), 0.0, 0.9)
        if i < 5:
            bracket((x + 10, 51.2, front), 0.0, 0.75, out=False)
        if 0 < i < 5:
            for k in (-1, 1):
                queti((x + k * 2.4, 44.6, front + 0.6), 0.0, k)
        elif i == 0:
            queti((x + 2.4, 44.6, front + 0.6), 0.0, 1)
        else:
            queti((x - 2.4, 44.6, front + 0.6), 0.0, -1)
    for s in (-1, 1):
        for k in range(1, 4):
            z = front - k * 19
            column(s * 60, z, y0, 34, r=2.0, key="paint", color=LACQUER, base=0xbcb8ae)
            bracket((s * 60, 51.2, z), math.pi / 2, 0.85)
    painted_beam(-62, 62, 45.0, front, 5.6, 3.6)
    if not low():
        for s in (-1, 1):
            painted_beam(-45 if s > 0 else -16, 16 if s > 0 else 45, 45.0, 0, 5.0, 3.0, frame=hk.Facade(s * math.pi / 2, 60, (0, 0, 0)))
    # 門楣大匾（立體筆畫字）
    hk.emit("iron", GOLD, hk.bevel_box(30, 12.6, 1.6, 0.5, (0, 43.4, 46.4)), None, sharp=40)
    hk.emit("paint", 0x1c2030, hk.bevel_box(27.6, 10.2, 2.0, 0.3, (0, 44.6, 46.5)), None, sharp=40)
    glyphs("天燈", "kai", 24, 8.6, (0, 49.7, 47.8), 0, 0xFFD46A, depth=0.6, key="iron")

    # 下簷、上層、上簷（重簷歇山）
    poly_roof(rect_pts(150, 108), rect_pts(80, 44), 57, 17, 10, "oldtile", CLAY_N, rnd, hip_color=0x2f7a68, pitch=4.9, course=9.0, cap_n=10, bare=(2,))
    upper = hk.volume("wall", 78, 22, 42, (0, 64, 0), 0xa8321f, fine_sides=(0,), below=1, round_r=0.4, grid=(9, 8))
    for side in (0,):
        f = upper.face(side)
        for x in (-27, -9, 9, 27):
            lattice_leaf(f, x, 5.0, 14, 12, LACQUER, "paint", seed=110 + x + side, pattern="grid", lit=True, z=0.4)
    for i in range(5):
        for z in (21.6, -21.6):
            if z > 0:   # 背面看不到，不做
                bracket((-34 + i * 17, 85.8, z), 0.0, 0.75)
    painted_beam(-40, 40, 82.6, 21.4, 3.2, 2.4)
    poly_roof(rect_pts(108, 72), rect_pts(54, 4), 92, 20, 10, "oldtile", CLAY_N, rnd, hip_color=0x2f7a68, pitch=4.9, course=9.0, cap_n=10, bare=(2,))
    # 正脊：燕尾脊，脊上一對龍與火焰寶珠
    temple_ridge(66, 112.5, (0, 0), True, 1.0, rnd)
    for s in (-1, 1):
        temple_ridge(30, 75.0, (s * 41, 0), False, 0.7, rnd, along_x=False)

    # 兩側護龍
    for s in (-1, 1):
        x = s * 112
        hk.emit("ashlar", 0xb4b0a6, hk.bevel_box(32, 34, 106, 0.6, (x, -22, 4)), None, sharp=40)
        wing = hk.volume("wall", 26, 30, 100, (x, 12, 4), 0xa8321f, fine_sides=(0, 3 if s < 0 else 1), below=1, round_r=0.4, grid=(9, 8))
        for side in ((3,) if s < 0 else (1,)):   # 朝正殿那一面看不到，不開窗
            f = wing.face(side)
            for k in (-24, 24):
                bar_window(f, k, 9, 8, 11, bars=4, seed=120 + k + side, frame=0xc8c2b4)
        temple_door(wing.face(0), 0, 0, 11, 21, seed=130 + s)
        g = Gable(x, 4, 12 + 30, 13, 12, 100 + 6, over=(5.5, 5.5), along_x=False, power=1.35, lift=1.8, ridge_lift=1.6)
        for fx, uu in ((wing.face(0), 3 / 106), (wing.face(2), 1 - 3 / 106)):
            gable_fill(fx, 13, 30, lambda b, uu=uu: g.P(0)(uu, 1 - abs(b) / 18.5).y - 12, "wall", 0xa8321f, wing)
        gable_roof_l(g, "oldtile", CLAY_N, rnd, tails=False, ridge=False, rafters=False, cols=int(106 / 4.4), course=9.0, cap_n=10, tile_seg=4, drip=False, bare=(0,) if s < 0 else (1,))
        P = g.P(0)
        path = [P(i / 12, 1.0) + UP * 0.6 for i in range(13)]
        ridge_line(path, "paint", 0x2f7a68, "oldtile", hk.shade(CLAY_N, 0.9), w=2.6, h=3.4)
        for i, end in ((0, path[0]), (-1, path[-1])):
            out = (path[i] - path[i + (1 if i == 0 else -1)]).normalized()
            out.y = 0
            swallow_tail(end + UP * 1.0, out, out.cross(UP), 0.9, "paint", 0x2f7a68, "paint", 0x2f7a68)
        for k in (-1, 1):
            red_lantern((x + k * 8, 34, 58), 1.2)


def rect_pts(w, d):
    return [(-w / 2, d / 2), (w / 2, d / 2), (w / 2, -d / 2), (-w / 2, -d / 2)]


def temple_ridge(length, y, pos, dragons, size, rnd, along_x=True):
    """廟的燕尾脊：中間低、兩端翹起分岔，脊身是綠色琉璃加一排剪黏花，正脊上一對龍與火焰寶珠。"""
    W = (lambda a, h, b=0.0: Vector((pos[0] + a, y + h, pos[1] + b))) if along_x else (lambda a, h, b=0.0: Vector((pos[0] + b, y + h, pos[1] + a)))
    half = length / 2
    curve = lambda t: 6.0 * size * abs(t) ** 3.2
    n = 4 if low() else 16
    path = [W((i / n * 2 - 1) * half, curve(i / n * 2 - 1)) for i in range(n + 1)]
    hk.emit("paint", 0x2f7a68, loft(path, round_rect(3.0 * size, 4.4 * size, 0.8 * size, 1 if low() else 2, -1.4 * size)), None, sharp=60)
    hk.emit("tile", 0xd8a040, loft([p + UP * 3.2 * size for p in path], [(math.cos(a) * 1.4 * size, math.sin(a) * 1.0 * size) for a in [i / 6 * math.pi for i in range(7)]] + [(-1.4 * size, -0.4), (1.4 * size, -0.4)]), None, sharp=60)
    for i, end in ((0, path[0]), (-1, path[-1])):
        out = (path[i] - path[i + (1 if i == 0 else -1)]).normalized()
        out.y = 0
        swallow_tail(end + UP * 1.5 * size, out, out.cross(UP), 1.25 * size, "paint", 0x2f7a68, "paint", 0x2f7a68)
    if low():
        return
    # 剪黏花：脊身兩面一排彩色瓷片花
    for i in range(int(length / 4.5)):
        t = -0.86 + i * 4.5 / half * 0.9
        if abs(t) > 0.88:
            continue
        p = W(t * half, curve(t) + 1.0 * size)
        col = rnd.choice((0xd9486a, 0xf2b632, 0x3f9a86, 0x3566b8, 0xe8e0d0))
        for side in (-1, 1):
            off = Vector((0, 0, side * 1.6 * size)) if along_x else Vector((side * 1.6 * size, 0, 0))
            m = Matrix.Rotation(0 if along_x else math.pi / 2, 3, "Y") @ (Matrix.Identity(3) if side > 0 else Matrix.Rotation(math.pi, 3, "Y"))
            hk.emit("paint", col, hk.transform(disc(1.0 * size, 10, 0.4, back=False), m, tuple(p + off)), None, sharp=50)
    if not dragons:
        return
    # 火焰寶珠
    hk.emit("glow", 0xffb040, closed_lathe([(0.3, 0), (2.2, 1.4), (2.6, 3.0), (1.6, 4.8), (0.2, 6.4)], 24, tuple(W(0, 4.2 * size))), None, sharp=60)
    for k in range(6):
        a = k / 6 * TAU
        hk.emit("iron", GOLD, hk.tube([tuple(W(0, 4.4 * size)), tuple(W(math.cos(a) * 3.2, 4.4 * size + 3.4 + math.sin(a) * 1.4, math.sin(a) * 0.8)), tuple(W(math.cos(a) * 4.0, 4.4 * size + 6.2, math.sin(a) * 1.2))], lambda t: 0.5 * (1 - t) + 0.05, 5), None)
    # 一對龍：身體一波波起伏，頭朝寶珠，背鰭與爪
    for s in (-1, 1):
        els = []
        body = [W(s * (7 + k * 2.3) * size, 4.6 * size + curve((7 + k * 2.3) * size / half) + 2.6 * size * (1 + math.sin(k * 1.2)), math.sin(k * 0.9) * 0.8) for k in range(11)]
        for k in range(10):
            els.append(cap(tuple(body[k]), tuple(body[k + 1]), (1.15 - 0.06 * k) * size))
            if k % 2 == 0:
                els.append(ball(tuple(body[k] + UP * 1.2 * size), 0.5 * size))
        head = body[0]
        toward = (W(-s, 0) - W(0, 0)).normalized()
        els += [ell(tuple(head + toward * 1.4 + UP * 0.6), 1.6 * size, (1.2, 0.8, 0.9)), ell(tuple(head + toward * 3.2 + UP * 0.3), 1.0 * size, (1.2, 0.7, 0.8))]
        for k in (3, 6):
            p = body[k]
            els.append(cap(tuple(p), tuple(p - UP * 2.4 + toward * 1.2), 0.5 * size))
        blob(els, "tile", 0x2f8a6a, res=0.3, tris=1000)
        for dz in (-1, 1):
            sd = (W(0, 0, dz) - W(0, 0)).normalized()
            hk.emit("iron", GOLD, hk.tube([tuple(head + sd * 0.8 + UP * 1.4), tuple(head + sd * 1.6 + UP * 3.6 - toward * 1.6)], 0.3, 5), None)
            hk.emit("iron", GOLD, hk.tube([tuple(head + toward * 3.6 + sd * 0.5), tuple(head + toward * 5.2 + sd * 1.4 + UP * 1.6)], 0.18, 5), None)


# ---------- 寶塔、涼亭 ----------
GREEN_TILE = 0x3f8a72
GREEN_TONES = (0x4f9a80, 0x2f7a62, 0x5aa08a, 0x3a7060, 0x6aa890)   # 琉璃綠瓦的逐片色差（程式材質，顏色就是頂點色）


class _Band:
    """八角塔身這種不是 house_kit 量體的抹灰牆也要風化：給它地面與頂的高度。"""

    def __init__(self, base, top):
        self.base, self.top = base, top


def ngon(n, r, turn=0.0):
    """正 n 邊形的角（x, z），第 0 個角在 turn 的方向。"""
    return [(math.sin(turn + i / n * TAU) * r, math.cos(turn + i / n * TAU) * r) for i in range(n)]


def prism_ring(n, r0, r1, y0, y1, turn=0.0):
    """n 角柱（可以上下不同大小），側面朝外、上下封口。"""
    a = ngon(n, r0, turn)
    b = ngon(n, r1, turn)
    v = [(x, y0, z) for x, z in a] + [(x, y1, z) for x, z in b]
    f = [[i, n + i, n + (i + 1) % n, (i + 1) % n] for i in range(n)] + [list(range(n)), [n + i for i in range(n)][::-1]]
    return v, f


def arch_window(f, x, y, w, h, lit=True, seed=1, frame=0xd8cdb4):
    """貼在實心塔身上的拱窗：凸出的石拱框（24 段）、退進去的窗洞底、兩道木窗櫺，夜裡透暖光。"""
    pts = hk.outline(w, h, "round")
    move = lambda vf: ([(p[0] + x, p[1] + y, p[2]) for p in vf[0]], vf[1])
    if low():
        hk.emit("roomlit" if lit else "glaze", 0x3a2a20, move(hk.fill(pts, 0.15)), f, solid=False)
        return
    hk.emit("ashlar", frame, move(hk.sweep(pts, [(0.0, 0.0), (1.2, 0.0), (1.2, 0.8), (0.0, 1.1)])), f, sharp=45)
    hk.emit("roomlit" if lit else "room", 0x2a2018, move(hk.fill(pts, 0.08)), f, solid=False)
    bars = [hk.cuboid(-0.2, 0.2, 0.4, h - w / 2 + w * 0.45, 0.1, 0.55, skip=("back", "top", "bottom")),
            hk.cuboid(-w / 2 + 0.3, w / 2 - 0.3, h * 0.45, h * 0.45 + 0.4, 0.1, 0.55, skip=("back", "left", "right"))]
    hk.emit("paint", 0x3a2418, move(hk.merge(*bars)), f)


def pagoda():
    """七層八角寶塔：石砌八角台基與石階、每層朱紅塔身、八面拱窗（石框、窗櫺、暖光），角柱、額枋、
    角上的斗拱，每層一圈綠琉璃翹角瓦簷（筒瓦、瓦當、滴水、垂脊上揚）與木欄杆，塔頂覆缽、相輪與寶珠。
    尺寸與方位對齊舊版（台基半徑 58、第一層半徑 28、每層高 29）。"""
    rnd = random.Random(90)
    turn = TAU / 16
    hk.emit("ashlar", 0xb8b2a6, prism_ring(8, 58, 53, -24, 4, turn), None, sharp=30)
    hk.emit("ashlar", 0xc0bab0, prism_ring(8, 50, 49, 4, 8, turn), None, sharp=30)
    hk.emit("ashlar", 0xc8c2b8, prism_ring(8, 46, 45, 8, 11, turn), None, sharp=30)
    if not low():
        # 台基外面一圈一塊塊的石板（大小、深淺不一）
        for k in range(8):
            a0, a1 = turn + k / 8 * TAU, turn + (k + 1) / 8 * TAU
            pa = Vector((math.sin(a0) * 57.6, 0, math.cos(a0) * 57.6))
            pb = Vector((math.sin(a1) * 57.6, 0, math.cos(a1) * 57.6))
            L = (pb - pa).length
            yaw = math.atan2((pb - pa).x, (pb - pa).z) - math.pi / 2
            f = hk.Facade(yaw, 0, tuple((pa + pb) / 2))
            x = -L / 2
            while x < L / 2 - 1:
                bw = min(L / 2 - x, rnd.uniform(7, 11))
                hk.emit("ashlar", hk.shade(0xc2bcb2, rnd.uniform(0.86, 1.05)), hk.bevel_box(bw - 0.4, 3.4, 0.9, 0.25, (x + bw / 2, 0.3, 0.2)), f, sharp=40)
                x += bw
    for i in range(4):
        hk.emit("ashlar", hk.shade(0xb4aea4, 0.95 + 0.02 * i), hk.bevel_box(18, 2.8, 4, 0.3, (0, i * 2.8 - 0.2, 55.5 - i * 3.2)), None, sharp=40)
    y = 11
    for i in range(7):
        r = 28 - 15 * i / 6
        ap = r * math.cos(math.pi / 8)
        side = 2 * r * math.sin(math.pi / 8)
        band = _Band(y, y + 24)
        hk.emit("wall", 0xa83a2a, prism_ring(8, r, r * 0.985, y, y + 24, turn), None, sharp=30, weather=band)
        hk.emit("ashlar", 0xc0bab0, prism_ring(8, r + 5.4, r + 5.2, y - 1, y + 0.8, turn), None, sharp=30)
        for k in range(8):
            a = k / 8 * TAU
            f = hk.Facade(a, ap - 0.1, (0, y, 0))
            w = side * 0.5
            if i == 0 and k == 0:
                temple_door(hk.Facade(a, ap + 2.3, (0, y, 0)), 0, 0.6, w * 1.15, 16, seed=91)
            else:
                arch_window(f, 0, 4.2, w, 14.5, lit=k % 2 == 0, seed=93 + i * 8 + k)
            # 額枋：朱紅底、藍綠色帶、描金
            if not low():
                hk.emit("paint", 0x23584c, hk.bevel_box(side, 2.4, 1.2, 0.2, (0, 20.4, 0.5)), f, sharp=40)
                hk.emit("iron", GOLD, hk.cuboid(-side / 2, side / 2, 22.8, 23.4, 0.0, 1.4, skip=("back",)), f)
                hk.emit("paint", 0x2a5f9a, hk.bevel_box(side * 0.3, 1.6, 1.4, 0.2, (0, 20.8, 0.6)), f, sharp=40)
            # 角柱與斗拱
            b = a + math.pi / 8
            cx, cz = math.sin(b) * r, math.cos(b) * r
            hk.emit("paint", LACQUER, closed_lathe([(1.35, 0), (1.25, 24)], seg(16), (cx, y, cz)), None, sharp=50)
            if i < 4:
                bracket((math.sin(b) * (r + 0.8), y + 21.0, math.cos(b) * (r + 0.8)), b, 0.42, out=False)
            # 欄杆（第一層正面是門，留空）
            if not (i == 0 and k == 0):
                rail = hk.Facade(a, ap + 4.2, (0, y, 0))
                rl = 2 * (ap + 4.2) * math.tan(math.pi / 8)
                timber_rail(rail, 0, 0.8, rl - 1.0, 5.6, 0, LACQUER, key="paint", step=3.4, seed=94 + k)
        low_ring = ngon(8, r + 14, turn)
        last = i == 6
        tr = 3 if last else r - 2.6
        top = ngon(8, tr, turn)
        poly_roof(low_ring, top, y + 25, 13 if last else 6.4, 4.2, "tile", GREEN_TILE if i % 2 else hk.shade(GREEN_TILE, 0.92), rnd,
                  power=1.3, pitch=4.4, course=8.0, hip_key="iron", hip_color=0xc79a3a, tip=0.6, nu=6, nv=4, tones=GREEN_TONES, hip_n=6,
                  r=0.95, hip_size=1.8, hip_round=1, cap_n=10, under=0x7a2a1c, ceiling=True)
        if i < 1:
            for q in range(8):
                red_lantern((low_ring[q][0] * 0.97, y + 21.6, low_ring[q][1] * 0.97), 0.7)
        y += 29
    # 塔剎：覆缽、相輪、寶珠
    top = y + 8
    n = seg(24)
    hk.emit("iron", GOLD, closed_lathe([(4.6, 0), (5.4, 2), (3.4, 5), (1.4, 6)], n, (0, top, 0)), None, sharp=50)
    for i in range(6):
        k = 4.6 - i * 0.55
        hk.emit("iron", hk.shade(GOLD, 0.95 + 0.02 * (i % 2)), closed_lathe([(k - 1, 0), (k, 0.6), (k, 1.4), (k - 1, 2)], n, (0, top + 6.6 + i * 3, 0)), None, sharp=50)
    hk.emit("iron", 0xc79a3a, closed_lathe([(0.9, 0), (1.2, 24)], seg(12), (0, top + 4, 0)), None, sharp=50)
    hk.emit("glow", 0xffc860, closed_lathe([(0.4, 0), (2.4, 1.6), (2.8, 3.2), (1.4, 5.6), (0.1, 9)], n, (0, top + 26, 0)), None, sharp=60)


def pavilion():
    """六角涼亭：三層六角石台基、六根朱漆柱站在石柱珠上，額枋彩繪描金、掛落回紋花格、雀替，
    三面美人靠（正面留入口），柱頭斗拱；綠琉璃六角攢尖頂（筒瓦、瓦當、滴水、垂脊翹角），頂上寶頂；
    亭中石桌與石鼓凳，簷角掛紅燈籠。尺寸對齊舊版（柱圈半徑 21、簷口半徑 37）。"""
    rnd = random.Random(60)
    n = 6
    corner = lambda r, i: (math.cos((i + 0.5) / n * TAU) * r, math.sin((i + 0.5) / n * TAU) * r)
    tn = math.pi / 2 - 0.5 / n * TAU   # 讓 ngon 的角對齊 corner()
    for col, r0, r1, y0, h in ((0xb0aa9e, 32, 30, -8, 9), (0xbcb6aa, 28.5, 28, 1, 3), (0xc6c0b4, 26.4, 26, 4, 3)):
        v, f = prism_ring(6, r0, r1, y0, y0 + h)
        v = [(math.cos((i % 6 + 0.5) / n * TAU) * (r0 if i < 6 else r1), p[1], math.sin((i % 6 + 0.5) / n * TAU) * (r0 if i < 6 else r1)) for i, p in enumerate(v)]
        hk.emit("ashlar", col, (v, f), None, sharp=30)
    for i in range(3):
        a = 2 / n * TAU   # 入口那一面（第 1、2 根柱子之間，沒有美人靠）
        hk.emit("ashlar", hk.shade(0xb8b2a6, 0.95 + 0.02 * i), hk.transform(hk.bevel_box(12 - i * 1.5, 1.8, 3.2, 0.3, (0, 0, 0)), Matrix.Rotation(math.pi / 2 - a, 3, "Y"), (math.cos(a) * (30 + 2.6 - i * 2.4), 5.2 - (i + 1) * 1.8 + 1.8, math.sin(a) * (30 + 2.6 - i * 2.4))), None, sharp=40)
    for i in range(n):
        (x, z), (x2, z2) = corner(21, i), corner(21, i + 1)
        column(x, z, 7, 29, r=1.9, key="paint", color=LACQUER, base=0xbcb6aa)
        a, b = Vector((x, 0, z)), Vector((x2, 0, z2))
        d = (b - a).normalized()
        mid = (a + b) / 2
        out = Vector((mid.x, 0, mid.z)).normalized()
        yaw = math.atan2(out.x, out.z)
        f = hk.Facade(yaw, mid.length, (0, 0, 0))
        L = (b - a).length
        painted_beam(-L / 2, L / 2, 32.0, 0.0, 3.2, 2.4, frame=f)
        if not low():
            hk.emit("iron", GOLD, hk.cuboid(-L / 2, L / 2, 35.4, 36.2, -1.4, 1.4, skip=("bottom",)), f)
            # 掛落：額枋下的回紋花格
            hk.emit("paint", LACQUER, hk.merge(hk.cuboid(-L / 2 + 1.9, L / 2 - 1.9, 31.0, 31.6, -0.3, 0.3), hk.cuboid(-L / 2 + 1.9, L / 2 - 1.9, 28.2, 28.8, -0.3, 0.3),
                                               *[hk.cuboid(-L / 2 + 1.9 + k * (L - 3.8) / 8 - 0.25, -L / 2 + 1.9 + k * (L - 3.8) / 8 + 0.25, 28.8 if 0 < k < 8 else 26.0, 31.0, -0.25, 0.25, skip=("top", "bottom")) for k in range(9)],
                                               *[hk.cuboid(-L / 2 + 1.9 + k * (L - 3.8) / 8, -L / 2 + 1.9 + (k + 1) * (L - 3.8) / 8, 29.7, 30.1, -0.22, 0.22) for k in range(0, 8, 2)]), f, sharp=40)
            for k in (-1, 1):
                queti(tuple(f.at(k * (L / 2 - 2.2), 27.6, 0.0)), yaw, -k, 0.7)
        # 美人靠，正面（第 1 面）留入口
        if i != 1:
            seat = hk.Facade(yaw, mid.length - 1.0, (0, 0, 0))
            hk.emit("timber", 0xc8a888, hk.bevel_box(L - 4, 1.0, 4.0, 0.2, (0, 11.4, 0)), seat, sharp=40)
            if not low():
                for k in (0.2, 0.8):
                    hk.emit("timber", 0xb89878, hk.bevel_box(1.0, 4.4, 3.0, 0.15, (-L / 2 + 2 + (L - 4) * k, 7.0, 0)), seat, sharp=40)
                backs = [hk.tube([(px, 12.2, 1.0), (px, 14.8, 2.4), (px, 17.4, 2.8)], 0.32, 6) for px in [-L / 2 + 2.6 + (L - 5.2) * q / 9 for q in range(10)]]
                hk.emit("paint", 0x8a2a1c, hk.merge(*backs, hk.tube([(-L / 2 + 2, 17.6, 2.9), (L / 2 - 2, 17.6, 2.9)], 0.5, 8)), seat, sharp=50)
        cb = math.atan2(x, z)
        bracket((x, 36.4, z), cb + math.pi / 2, 0.6)
        bracket(tuple(f.at(0, 36.4, 0.0)), yaw, 0.5, out=False)
    low_ring = [corner(37, i) for i in range(n)][::-1]
    top = [corner(2.2, i) for i in range(n)][::-1]
    poly_roof(low_ring, top, 42, 17, 7.5, "tile", GREEN_TILE, rnd, power=1.6, pitch=4.0, course=7.5, hip_key="iron", hip_color=0xc79a3a, tip=0.75,
              tones=GREEN_TONES, r=0.95, hip_size=2.0, cap_n=12, under=0x7a2a1c, nu=10, nv=6, ceiling=True)
    hk.emit("iron", GOLD, closed_lathe([(3.4, 0), (3.8, 1.4), (1.6, 3), (3, 5.6), (2.8, 7.4), (1, 9.6), (1.4, 10.6), (0.1, 14)], seg(24), (0, 58.4, 0)), None, sharp=50)
    for i in range(n):
        x, z = corner(35, i)
        red_lantern((x, 40.0, z), 0.75)
    red_lantern((0, 30, 0), 1.5)
    # 石桌與石鼓凳
    hk.emit("ashlar", 0xc4beb2, closed_lathe([(2.4, 0), (1.6, 1.4), (1.6, 4.4), (4.6, 5.2), (4.6, 6.2), (0.2, 6.2)], seg(24), (0, 7, 0)), None, sharp=50)
    for k in range(4):
        a = k / 4 * TAU + 0.4
        hk.emit("ashlar", 0xb4aea2, closed_lathe([(1.4, 0), (2.0, 1.0), (2.1, 1.8), (2.0, 2.6), (1.4, 3.6)], seg(24), (math.sin(a) * 8, 7, math.cos(a) * 8)), None, sharp=50)



# ---------- 紅燈籠老街（第一座牌樓前後的樣板段）：白牆黑瓦老屋、矮圍牆、石欄杆、木燈柱 ----------
# 遊戲端（lantern-street.js）把這些模型搬到世界座標、依材質鍵合併成幾個網格，繪圖呼叫才不會跟著棟數變多；
# 門邊的小紅燈籠由遊戲端掛（和燈籠串同一組），模型裡不做 glow。尺寸對齊 lantern-scape.js 的 STREET_HOUSES。
INK_TILE = 0x8c8e90      # 黑灰筒瓦（灰瓦照片乘上偏暗的頂點色）
INK_TONES = (0x9a9c9e, 0x7c7e80, 0x8a8c84, 0x6e7072, 0xa0a09a)
DARK_WOOD = 0x8a705c     # 深褐舊木（木紋照片乘上去）
CELADON = 0xa8f0d0       # 茶亭的綠琉璃瓦（灰瓦照片乘上綠色）
CELADON_TONES = (0xb0f4d8, 0x98e0c0, 0xb8f8dc, 0xa0e8c8, 0xc0f4e0)


def lattice_window(f, x, y, w, h, seed=1, reveal=3.0, color=DARK_WOOD, sill=True, fancy=False):
    """木格花窗：挖洞、木窗框、方格格心（fancy 時每格再套一個小菱形），後面是暗的室內。"""
    rnd = random.Random(seed)
    pts = [(x - w / 2, y), (x + w / 2, y), (x + w / 2, y + h), (x - w / 2, y + h)]
    if low():
        hk.emit("timber", color, hk.fill(hk.offset_outline(pts, 0.9), 0.12), f, solid=False)
        hk.emit("room", 0x1e1a16, hk.fill(pts, 0.2), f, solid=False)
        return
    hk.cut(f, pts, reveal + 1)
    hk.emit("timber", color, hk.sweep(pts, [(-0.15, -reveal), (-0.15, 0.3), (1.0, 0.3), (1.2, 0.05), (1.2, -0.2)]), f, sharp=40)
    if sill:
        hk.emit("ashlar", hk.shade(GRANITE, 0.95), hk.bevel_box(w + 2.6, 0.9, 1.8, 0.2, (x, y - 0.9, 0.3)), f, sharp=40)
        hk.S.sills.append((f.at(x, y - 0.9), w / 2 + 1.3, f.normal))
    z0, z1 = -reveal * 0.45 - 0.3, -reveal * 0.45 + 0.3
    bars = []
    nx, ny = max(2, round(w / 2.2)), max(2, round(h / 2.2))
    for i in range(1, nx):
        xx = x - w / 2 + w * i / nx
        bars.append(hk.cuboid(xx - 0.17, xx + 0.17, y, y + h, z0, z1, skip=("back",)))
    for j in range(1, ny):
        yy = y + h * j / ny
        bars.append(hk.cuboid(x - w / 2, x + w / 2, yy - 0.17, yy + 0.17, z0, z1, skip=("back",)))
    # 每一格裡一個小菱形，格子才不是單調的方格
    for i in range(nx if fancy else 0):
        for j in range(ny):
            cx, cy = x - w / 2 + w * (i + 0.5) / nx, y + h * (j + 0.5) / ny
            rx, ry = w / nx * 0.32, h / ny * 0.32
            ring = [(cx + rx, cy), (cx, cy + ry), (cx - rx, cy), (cx, cy - ry)]
            bars.append(hk.tube([(px, py, (z0 + z1) / 2) for px, py in ring], 0.13, 4, closed=True))
    hk.emit("timber", tone(color, rnd, 0.06), hk.merge(*bars), f, sharp=50)
    hk.emit("room", hk.mix(0x1c1a18, 0x32281e, rnd.random()), hk.fill(pts, -reveal - 2.0), f, solid=False)


def peel(f, vol, spots, seed=1):
    """白灰剝落：牆面上幾塊不規則的薄片露出底下的東西，邊緣有大彎也有小缺口。
    spots 是 (x, y, 大小, 露什麼)：'lime' 露出灰黃的底層灰泥，'brick' 再露出一排排紅磚（磚縫是灰泥底色）。"""
    if low():
        return
    rnd = random.Random(seed)
    for x, y, s, kind in spots:
        n = 30
        rx, ry = s * 1.5, s
        waves = [(m, rnd.uniform(0, TAU), 0.3 / m) for m in (2, 3, 5)]
        ring = []
        for k in range(n):
            a = k / n * TAU
            r = 0.85 + sum(h * math.sin(m * a + p) for m, p, h in waves) + rnd.uniform(-0.05, 0.05)
            ring.append((x + math.cos(a) * rx * r, y + math.sin(a) * ry * r))
        hk.emit("ashlar", hk.mix(0x9a8a78, 0xa89478, rnd.random()), hk.fill(ring, 0.06), f, solid=False, sharp=60)
        if kind != "brick":
            continue
        bricks = []
        for j in range(-4, 5):
            for i in range(-6, 7):
                bx, by = x + i * 2.5 + (1.25 if j % 2 else 0), y + j * 1.05
                if ((bx - x) / (rx * 0.62)) ** 2 + ((by - y) / (ry * 0.62)) ** 2 > 1:
                    continue
                bricks.append(hk.cuboid(bx - 1.1, bx + 1.1, by - 0.4, by + 0.4, 0.06, 0.3, skip=("back",)))
        if bricks:
            hk.emit("ashlar", hk.mix(0x8a4a36, 0xa8604a, rnd.random()), hk.merge(*bricks), f, sharp=40, jitter=0.12)


def tile_cap(path, w, key="roof", base=INK_TILE, tones=INK_TONES, seed=1, h=0.0, both=False):
    """牆頂的雙坡小瓦簷（圍牆、馬頭牆）：中間一道脊，筒瓦鋪在朝外（+side）的那一坡，瓦當朝外（both 時兩坡都鋪）；path 沿牆頂（世界座標）。"""
    rnd = random.Random(seed)
    pts = [Vector(p) for p in path]
    d = (pts[-1] - pts[0])
    L = d.length
    d.normalize()
    side = d.cross(UP).normalized()
    for k in (1, -1):
        def P(u, v, k=k):
            p = pts[0] + d * (L * u)
            return p + side * k * (w / 2) * (1 - v) + UP * (h + 1.6 * v ** 1.2)
        hk.emit(key, base, surface(P, 2 if low() else max(2, int(L / 4)), 1 if low() else 2), None, solid=False, sharp=50, ao=0.5)
        if not low():
            under = lambda u, v, P=P: P(u, v) - UP * 0.6
            hk.emit(key, hk.shade(base, 0.7), surface(under, max(2, int(L / 4)), 1, v1=0.4, want=-UP), None, solid=False, sharp=60)
            if k > 0 or both:
                lay_tiles(P, max(2, int(L / 3.0)), key, base, rnd, r=0.7, course=max(2.4, w / 2), u0=0.01, u1=0.99, tile_seg=4, cap_n=8, tones=tones, drip=False)
    ridge_line([pts[0] + UP * (h + 1.7), pts[-1] + UP * (h + 1.7)], key, hk.shade(base, 0.85), key, hk.shade(base, 0.8), w=1.4, h=1.5)


def horse_head(end, out, size=1.0, key="roof", color=INK_TILE):
    """馬頭牆每一階的收頭：瓦簷尾端往上翹起的一小截「座頭」。"""
    end, out = Vector(end), Vector(out).normalized()
    n = 2 if low() else 6
    pts = [end + out * (2.4 * size * i / n) + UP * (size * 1.6 * (i / n) ** 2) for i in range(n + 1)]
    hk.emit(key, color, loft(pts, round_rect(2.2 * size, 1.6 * size, 0.4 * size, 1, -0.4 * size), scale=lambda t: 1 - 0.35 * t), None, sharp=60)


def streethouse():
    """白灰牆黑瓦的兩層老屋（參考需求方的參考圖左側與 04fdbc）：高的白灰牆、石牆腳，一樓正中四扇深色木格扇門、
    兩側木格花窗，樓層之間一道黑瓦腰簷，樓上三扇木格花窗；凹曲人字頂鋪黑灰筒瓦，屋脊兩端微微翹起。
    牆有從簷口往下的雨痕、窗台下的水漬、牆腳髒污，幾處白灰剝落。寬 48、深 30，原點在量體中心的地面，正面朝 +z。"""
    rnd = random.Random(80)
    floor = 1.5
    hk.emit("ashlar", 0xd6d2ca, hk.bevel_box(49, 8 + floor, 31.4, 0.4, (0, -8, 0)), None, sharp=40)
    v = hk.volume("wall*", 46, 42, 28, (0, floor, -1), 0xf6f3ec, fine_sides=(0, 1, 3), below=6, round_r=0.4, grid=(7.0, 6.0))
    f = v.face(0)
    hk.emit("ashlar", GRANITE, hk.bevel_box(46.6, 3.4, 1.0, 0.2, (0, 0, 0.15)), f, sharp=40, weather=v)
    lattice_door(f, 0, 0, 13, 19, leaves=4, color=DARK_WOOD, key="timber", frame_key="ashlar", frame=GRANITE, seed=81, depth=2.6, ajar=1, pattern="grid")
    for x in (-15.5, 15.5):
        lattice_window(f, x, 8.5, 7, 8, seed=82 + int(x))
    # 腰簷
    pent_roof(f, -23.4, 23.4, 26.5, 4.2, 2.0, "roof", INK_TILE, rnd, moss=0.12, lift=1.0, rafters=False)
    for i, x in enumerate((-14.5, 0, 14.5)):
        lattice_window(f, x, 30.5, 6.5 if i != 1 else 8.5, 7.0, seed=85 + i, fancy=i == 1)
    peel(f, v, [(-19.5, 4.5, 2.6, "brick"), (19.0, 20.5, 1.8, "lime"), (7.0, 37.0, 1.3, "lime"), (-8.0, 13.0, 1.6, "lime"), (12.0, 5.0, 2.0, "brick")], seed=88)
    hk.pipe_run(f, [(22.0, 41.0, 0.5), (22.0, 0.4, 0.5)], 0.32, 0x5a5c5a)
    # 山牆朝向鄰居：一扇小窗（背面看不到，不開窗）
    lattice_window(v.face(3), 2, 30, 5, 6, seed=93)
    top = floor + 42
    rf = Gable(0, -1, top, 14, 10.0, 46 + 4, over=(5.0, 3.0), along_x=True, power=1.35, lift=1.6, ridge_lift=1.6, flare=0.03)
    for fx, sgn, uu in ((v.face(3), 1, 0.04), (v.face(1), -1, 0.96)):
        gable_fill(fx, 14, 42, lambda b, sgn=sgn, uu=uu: rf.height(abs(b), 0 if b * sgn >= 0 else 1, uu) - floor, "wall*", 0xf6f3ec, v)
    gable_roof_l(rf, "roof", INK_TILE, rnd, moss=0.12, tails=False, ridge_body="roof", ridge_color=hk.shade(INK_TILE, 0.8),
                 fascia=0x3a2e26, rafters=False, course=6.5, tile_seg=4, cap_n=10, bare=(1,), cols=11, drip=False, ridge_n=8, deck_nv=2)


def horsehouse():
    """馬頭牆老屋：山牆面朝路，正面是一道階梯狀往上收的白灰高牆（左右各兩階），每階壓一道黑瓦簷、尾端翹起；
    牆上石框大門加磚雕門罩、兩扇高窗，牆後露出人字頂。寬 42、深 50，原點在量體中心的地面，正面朝 +z。"""
    rnd = random.Random(100)
    floor = 1.5
    hk.emit("ashlar", 0xd6d2ca, hk.bevel_box(41, 8 + floor, 47, 0.4, (0, -8, -1)), None, sharp=40)
    v = hk.volume("wall*", 38, 34, 44, (0, floor, -1), 0xf6f3ec, fine_sides=(0, 1, 3), below=6, round_r=0.4, grid=(6.0, 5.0))
    f = v.face(0)
    # 正面的馬頭牆：比量體寬一點，左右兩階往上收
    front = hk.volume("wall*", 42, 34, 2.4, (0, floor, 21.2), 0xf6f3ec, fine_sides=(0,), below=6, round_r=0.3, grid=(4.0, 3.4))
    front.top = floor + 50   # 雨痕從最上面一階往下
    ff = front.face(0)
    # 上面兩階：實心多邊形擠出，和下面的量體同一個牆面
    steps = [(-14, 33.9), (14, 33.9), (14, 42), (6.5, 42), (6.5, 50), (-6.5, 50), (-6.5, 42), (-14, 42)]
    hk.emit("wall*", 0xf6f3ec, hk.extrude(steps, -2.4, 0.0), ff, sharp=30, weather=front)
    hk.emit("ashlar", GRANITE, hk.bevel_box(42.6, 3.4, 1.0, 0.2, (0, 0, 0.1)), ff, sharp=40, weather=front)
    # 每一階的黑瓦簷與翹起的座頭
    for k, (a, b, y) in enumerate(((-21, -14, 34), (14, 21, 34), (-14, -6.5, 42), (6.5, 14, 42), (-6.5, 6.5, 50))):
        p0, p1 = ff.at(a - 0.6, y, -1.2), ff.at(b + 0.6, y, -1.2)
        tile_cap([p0, p1], 4.2, seed=101 + k)
        if a < 0 and k < 4:
            horse_head(ff.at(a - 0.6, y + 0.6, -1.2), ff.vec(-1, 0, 0))
        if b > 0 and k < 4:
            horse_head(ff.at(b + 0.6, y + 0.6, -1.2), ff.vec(1, 0, 0))
    # 大門：石門框、兩扇深色木板門（門釘）、上面磚雕門罩加一道小瓦簷
    w, h = 9.0, 17.0
    pts = [(-w / 2, 0), (w / 2, 0), (w / 2, h), (-w / 2, h)]
    hk.cut(ff, pts, 5.0)
    hk.cut(f, pts, 6.0)   # 後面的量體也挖，門洞才看得到門扇
    if low():
        hk.emit("timber", 0x4a3a30, hk.fill(pts, 0.15), ff, solid=False)
    else:
        hk.emit("ashlar", GRANITE, hk.sweep(pts, [(-0.15, -2.6), (-0.15, 0.3), (1.6, 0.3), (1.9, 0.0), (1.9, -0.3)]), ff, sharp=40)
        for k in (-1, 1):
            leaf = hk.bevel_box(w / 2 - 0.2, h - 0.4, 0.8, 0.12, (k * w / 4, 0.2, -2.2))
            hk.emit("timber", hk.shade(0x4a3a30, rnd.uniform(0.9, 1.05)), leaf, ff, sharp=40)
            studs = [hk.transform(disc(0.3, 6, 0.25), None, (k * w / 4 + (i - 1) * 1.2, 3.5 + j * 4.5, -1.8)) for i in range(3) for j in range(3)]
            hk.emit("iron", 0x8a7040, hk.merge(*studs), ff, sharp=50)
        hk.emit("room", 0x1a1714, hk.fill(pts, -4.5), ff, solid=False)
        # 門罩：兩層磚雕線腳
        for i, (ww, yy) in enumerate(((15, h + 1.0), (17, h + 2.6))):
            hk.emit("ashlar", hk.shade(0xb8b0a4, 1 - i * 0.04), hk.bevel_box(ww, 1.4, 1.6 + i * 0.6, 0.25, (0, yy, 0.6)), ff, sharp=40)
        for i in range(5):
            hk.emit("ashlar", 0xa8a094, hk.bevel_box(1.8, 1.2, 1.0, 0.15, (-5.6 + i * 2.8, h + 1.1, 1.5)), ff, sharp=40)
    pent_roof(ff, -9.0, 9.0, h + 7.6, 3.2, 1.6, "roof", INK_TILE, rnd, lift=0.8, rafters=False)
    for x in (-12.5, 12.5):
        lattice_window(ff, x, 22, 5.5, 7, seed=110 + int(x), sill=False)
    peel(ff, front, [(-16.0, 5.5, 2.4, "brick"), (15.0, 29.0, 1.6, "lime"), (-3.0, 45.0, 1.1, "lime"), (10.0, 9.0, 1.8, "brick")], seed=114)
    # 兩側牆一兩扇小窗
    for side in (1, 3):
        lattice_window(v.face(side), -6, 22, 5, 6, seed=115 + side)
    # 牆後的人字頂（屋脊沿 z，前端藏在馬頭牆後面）
    rf = Gable(0, -2, floor + 34, 19, 9.0, 44 + 2, over=(2.0, 2.0), along_x=False, power=1.3, lift=0.8, ridge_lift=0.6)
    gable_fill(v.face(2), 19, 34, lambda b: rf.P(0 if b >= 0 else 1)(0.02, 1 - abs(b) / 21.0).y - floor, "wall*", 0xf6f3ec, v)
    gable_roof_l(rf, "roof", INK_TILE, rnd, moss=0.1, tails=False, ridge_body="roof", ridge_color=hk.shade(INK_TILE, 0.8),
                 fascia=0x3a2e26, rafters=False, tile_seg=4, cap_n=10, barge=False, bare=(0, 1), ridge_n=8)


def teahouse():
    """綠瓦紅柱的開放茶亭（參考需求方參考圖右側）：石台基、正面六根朱漆柱敞開，後牆與兩側是整面深色木格扇，
    柱間掛落、柱頭額枋，歇山式綠琉璃瓦頂翹角，亭中茶桌與長凳。寬 50、深 42，原點在台基中心的地面，正面朝 +z。"""
    rnd = random.Random(120)
    base = 3.0
    hk.emit("ashlar", 0xc8c2b6, hk.bevel_box(50, 9 + base, 42, 0.5, (0, -9, 0)), None, sharp=40)
    for i in range(2):
        hk.emit("ashlar", hk.shade(0xbcb6aa, 0.97 - 0.03 * i), hk.bevel_box(16 - i * 2, 1.5, 2.6, 0.25, (0, base - 1.5 * (i + 1), 22.2 + i * 1.8)), None, sharp=40)
    xs = [-21, -12.6, -4.2, 4.2, 12.6, 21]
    H = 26.0
    for z in (17.0, -17.0):
        for x in xs:
            column(x, z, base, H, r=1.25, key="paint", color=LACQUER, base=0xbcb6aa, n=12)
    for x in (-21, 21):
        column(x, 0.0, base, H, r=1.25, key="paint", color=LACQUER, base=0xbcb6aa, n=12)
    # 額枋（朱漆）＋掛落（深綠回紋）
    for z in (17.0, -17.0):
        beam_x(-22.5, 22.5, base + H - 3.0, z, 3.0, 2.0, key="paint", color=hk.shade(LACQUER, 0.85))
    for x in (-21, 21):
        hk.emit("paint", hk.shade(LACQUER, 0.85), hk.bevel_box(2.0, 3.0, 36, 0.2, (x, base + H - 3.0, 0)), None, sharp=40)
    if not low():
        f0 = hk.Facade(0, 17.0, (0, 0, 0))
        for i in range(len(xs) - 1):
            a, b = xs[i] + 1.4, xs[i + 1] - 1.4
            bars = [hk.cuboid(a, b, base + H - 3.6, base + H - 3.0, -0.3, 0.3), hk.cuboid(a, b, base + H - 6.0, base + H - 5.5, -0.25, 0.25)]
            for k in range(7):
                xx = a + (b - a) * k / 6
                bars.append(hk.cuboid(xx - 0.2, xx + 0.2, base + H - 5.5 - (2.2 if k in (0, 6) else 0), base + H - 3.6, -0.22, 0.22, skip=("top", "bottom")))
            hk.emit("paint", 0x2f5a48, hk.merge(*bars), f0, sharp=40)
    # 後牆與兩側：整面木格扇（後面暗的室內）
    for yaw, out, span, n in ((math.pi, 17.4, 42, 3), (math.pi / 2, 21.4, 34, 1), (-math.pi / 2, 21.4, 34, 1)):
        fw = hk.Facade(yaw, out, (0, 0, 0))
        lw = (span - 2) / (n * 2)
        for i in range(n * 2):
            lattice_leaf(fw, -span / 2 + 1 + lw * (i + 0.5), base, lw - 0.15, H - 6.5, DARK_WOOD, "timber", seed=130 + i + int(out), pattern="grid", room=False, glass=False)
        hk.emit("timber", hk.shade(DARK_WOOD, 0.9), hk.bevel_box(span, 3.0, 0.8, 0.15, (0, base + H - 6.5, -0.4)), fw, sharp=40)
        hk.emit("room", 0x1e1a16, hk.fill([(-span / 2, base), (span / 2, base), (span / 2, base + H - 6.5), (-span / 2, base + H - 6.5)], -2.0), fw, solid=False)
    # 茶桌、長凳
    if not low():
        for x in (-10, 10):
            hk.emit("timber", 0x7a5a44, hk.merge(hk.bevel_box(9, 0.8, 5, 0.15, (x, base + 6.0, 2)), *[hk.bevel_box(0.8, 6.0, 0.8, 0.1, (x + sx * 3.6, base, 2 + sz * 1.8)) for sx in (-1, 1) for sz in (-1, 1)]), None, sharp=40)
            for sz in (-1, 1):
                hk.emit("timber", 0x6a4c38, hk.merge(hk.bevel_box(9, 0.7, 1.8, 0.12, (x, base + 3.6, 2 + sz * 5.2)), *[hk.bevel_box(0.6, 3.6, 1.4, 0.1, (x + sx * 3.8, base, 2 + sz * 5.2)) for sx in (-1, 1)]), None, sharp=40)
            hk.emit("ashlar", 0xe8e2d8, closed_lathe([(0.9, 0), (1.2, 0.8), (0.7, 1.6), (0.3, 2.0)], seg(16), (x + 1.5, base + 6.8, 2)), None, sharp=50)
    # 歇山綠瓦頂：簷口四角翹起，上面一道正脊
    low_ring = [(-29, 23), (29, 23), (29, -23), (-29, -23)]
    top_ring = [(-14, 1.2), (14, 1.2), (14, -1.2), (-14, -1.2)]
    poly_roof(low_ring, top_ring, base + H + 1.5, 14, 4.5, "roof", CELADON, rnd, power=1.5, pitch=3.3, course=6.5, hip_key="roof", hip_color=hk.shade(CELADON, 0.8),
              tip=0.8, tones=CELADON_TONES, r=0.8, hip_size=1.8, cap_n=10, under=0x6a2a1e, nu=12, nv=5, ceiling=True, bare=(2,))
    ry = base + H + 1.5 + 14
    ridge_line([(-14.5, ry + 0.6, 0), (14.5, ry + 0.6, 0)], "roof", hk.shade(CELADON, 0.75), "roof", hk.shade(CELADON, 0.7), w=2.2, h=2.6)
    for k in (-1, 1):
        swallow_tail((k * 14.5, ry + 1.2, 0), (k, 0, 0), (0, 0, 1), 0.6, "roof", hk.shade(CELADON, 0.75), fork=False)


def street_wall(window=False):
    """白灰矮圍牆一段（沿 x 從 -10 到 10，正面朝 +z）：石牆腳、白灰牆身（雨痕、牆腳髒污）、上面壓一道雙坡黑瓦簷；
    window 時中間開一個圓形漏窗（瓦片疊成的魚鱗花格）。遊戲端沿房子之間的空隙一段段接起來，地面有坡就跟著彎。"""
    v = hk.volume("wall*", 20, 13, 3.0, (0, 0, 0), 0xf6f3ec, fine_sides=(0, 2), below=6, round_r=0.0, grid=(5.0, 4.5))
    hk.emit("ashlar", GRANITE, hk.bevel_box(20, 2.6, 3.6, 0.2, (0, -0.5, 0)), None, sharp=40, weather=v)
    tile_cap([(-10.2, 13, 0), (10.2, 13, 0)], 5.0, seed=140 + window)
    if not window:
        return
    f = v.face(0)
    ring = circle(3.4, 24 if not low() else 8, 0, 7.0)
    if low():
        hk.emit("ashlar", 0x8a8680, hk.fill(ring, 0.15), f, solid=False)
        return
    hk.cut(f, ring, 4.0)
    hk.emit("ashlar", GRANITE, hk.sweep(ring, [(-0.15, -3.2), (-0.15, 0.25), (0.8, 0.25), (1.0, 0.0)]), f, sharp=40)
    # 魚鱗花格：一片片半圓瓦片
    tiles = []
    for j in range(3):
        for i in range(-2, 3):
            cx, cy = i * 2.2 + (1.1 if j % 2 else 0), 4.8 + j * 2.0
            if math.hypot(cx, cy - 7.0) > 2.8:
                continue
            arc = [(cx + math.cos(a) * 1.1, cy + math.sin(a) * 1.1, -1.5) for a in [math.pi * k / 6 for k in range(7)]]
            tiles.append(hk.tube(arc, 0.16, 4))
    hk.emit("roof", INK_TILE, hk.merge(*tiles), f, sharp=50)
    hk.emit("room", 0x2a2a26, hk.fill(ring, -3.4), f, solid=False)


RAIL_STONE = 0xaeaaa2    # 欄杆的灰白花崗石：比窗框的花崗石暗一點，夕陽下才不會白成一排木柵欄


def stone_rail():
    """石欄杆一段（沿 x 從 0 到 20，正面朝 +z）：x=0 一根方形望柱（柱頭收成一顆方帽）、上下兩根橫石條、中間鏤空。
    灰白花崗石，接縫處較暗、下半段有泥污與零星青苔。遊戲端沿護欄的位置一段段接起來，路有坡就跟著彎。"""
    rnd = random.Random(150)
    w = 2.6
    hk.emit("ashlar", hk.shade(RAIL_STONE, rnd.uniform(0.95, 1.02)), hk.bevel_box(w, 10.0, w, 0.25, (0, -1.5, 0)), None, sharp=40, ao=0.6)
    # 柱頭：一道收腰線腳、上面方帽四面斜收成頂
    if not low():
        hk.emit("ashlar", hk.shade(RAIL_STONE, 0.92), hk.bevel_box(w + 0.5, 0.7, w + 0.5, 0.15, (0, 8.5, 0)), None, sharp=40)
        cap = [(-1.5, 9.2, -1.5), (1.5, 9.2, -1.5), (1.5, 9.2, 1.5), (-1.5, 9.2, 1.5), (-1.5, 10.6, -1.5), (1.5, 10.6, -1.5), (1.5, 10.6, 1.5), (-1.5, 10.6, 1.5), (0, 11.6, 0)]
        hk.emit("ashlar", hk.shade(RAIL_STONE, 1.02), (cap, [[0, 1, 2, 3][::-1], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 8], [5, 6, 8], [6, 7, 8], [7, 4, 8]]), None, sharp=30)
    else:
        hk.emit("ashlar", RAIL_STONE, hk.cuboid(-1.5, 1.5, 8.5, 11.0, -1.5, 1.5, skip=("bottom",)), None)
    # 橫石條：沿 x 切 4 段，遊戲端彎的時候才順
    for y, hh, dd in ((1.8, 1.8, 2.0), (6.6, 2.0, 2.2)):
        path = [(x, y, 0) for x in ((1.3, 18.7) if low() else (1.2, 10.0, 18.8))]
        hk.emit("ashlar", hk.shade(RAIL_STONE, rnd.uniform(0.93, 1.0)), loft(path, round_rect(dd, hh, 0.25 if not low() else 0.0, 2 if not low() else 1, -hh / 2), up=UP), None, sharp=40, ao=0.6)


def stone_rail_end():
    """欄杆的收尾石柱：比望柱粗高一點，柱頭一顆蓮苞，接回鋼板護欄的地方用。"""
    hk.emit("ashlar", hk.shade(RAIL_STONE, 0.98), hk.bevel_box(3.6, 12.0, 3.6, 0.3, (0, -2.0, 0)), None, sharp=40, ao=0.6)
    if not low():
        hk.emit("ashlar", hk.shade(RAIL_STONE, 0.92), hk.bevel_box(4.2, 0.8, 4.2, 0.2, (0, 10.0, 0)), None, sharp=40)
    hk.emit("ashlar", RAIL_STONE, closed_lathe([(1.5, 0), (1.6, 0.6), (1.4, 1.4), (0.8, 2.3), (0.1, 2.8)], seg(16), (0, 10.8, 0)), None, sharp=50)


POST_WOOD = 0xc89c78     # 燈柱的深褐木色：木紋照片乘上去是看得到紋路的深褐，不是一根黑柱子


def street_post():
    """老街的木燈柱：石墩（八角鼓形）、三道鐵箍箍住柱腳，深褐方木柱倒角、往上微收，柱頂壓一塊木帽，
    朝路（+z）伸出一支橫臂與斜撐，臂端的鐵鉤掛燈籠串（鉤子在 (0, 141, 12)）。"""
    rnd = random.Random(160)
    hk.emit("ashlar", hk.shade(RAIL_STONE, 0.95), closed_lathe([(4.2, -3), (4.2, 1.0), (3.9, 2.4), (3.2, 3.4), (2.6, 3.8)], 8, (0, 0, 0)), None, sharp=30, ao=0.6)
    path = [(0, 3.0, 0), (0, 143.0, 0)]   # 往上直線收分，兩圈斷面就夠
    sec = round_rect(3.2, 3.2, 0.5, 1 if low() else 2, -1.6)
    hk.emit("timber", hk.shade(POST_WOOD, rnd.uniform(0.92, 1.0)), loft(path, sec, scale=lambda t: 1 - 0.18 * t, up=Vector((0, 0, 1))), None, sharp=40)
    for y in ((4.2, 7.2, 10.2) if not low() else (5.0,)):
        hk.emit("iron", 0x3a3430, hk.bevel_box(3.6, 0.8, 3.6, 0.15, (0, y, 0)), None, sharp=40)
    hk.emit("timber", hk.shade(POST_WOOD, 0.85), hk.bevel_box(4.2, 1.4, 4.2, 0.3, (0, 143.0, 0)), None, sharp=40)
    # 橫臂與斜撐
    hk.emit("timber", hk.shade(POST_WOOD, 0.9), hk.bevel_box(1.8, 2.0, 15.0, 0.25, (0, 140.0, 6.6)), None, sharp=40)
    hk.emit("timber", hk.shade(POST_WOOD, 0.9), loft([(0, 128.0, 1.2), (0, 134.0, 4.8), (0, 139.6, 8.6)], round_rect(1.2, 1.2, 0.2, 1, -0.6), up=Vector((1, 0, 0))), None, sharp=40)
    if not low():
        hk.emit("iron", 0x3a3430, hk.merge(hk.bevel_box(2.2, 0.5, 2.2, 0.1, (0, 139.6, 13.0)), hk.tube([(0, 139.6, 12.0), (0, 137.8, 12.0), (0, 137.4, 12.6)], 0.2, 6)), None, sharp=50)
        hk.emit("iron", 0x3a3430, hk.bevel_box(3.2, 0.5, 2.4, 0.1, (0, 128.0, 1.6)), None, sharp=40)


STREET = {"streethouse": streethouse, "horsehouse": horsehouse, "teahouse": teahouse, "street-wall": street_wall, "street-wallwin": lambda: street_wall(True),
          "street-rail": stone_rail, "street-railend": stone_rail_end, "street-post": street_post}


HOUSES = {"oldhouse0": oldhouse0, "oldhouse1": oldhouse1, "oldhouse2": oldhouse2, "temple": temple, "pagoda": pagoda, "pavilion": pavilion, **STREET}
if os.environ.get("LANTERN_TEST"):   # 試做用：只建一隻石獅與一根龍柱
    HOUSES["liontest"] = lambda: stone_lion(0, 0, 0.0, s=1.15, mirror=1)
    HOUSES["dragontest"] = lambda: dragon_column(0, 0, 0, 34, 1)
# ---------- 路邊的小東西（沿用舊流程，只把折角改圓） ----------
def stone_lantern():
    """石燈籠：車削的柱身（24 段）、四根小石柱圍著的火袋、六角翹起的笠石、寶珠。"""
    lathe("stone", 0x9A958A, [(4.4, 0), (4.2, 1.2), (3, 2.2), (1.7, 3.2), (1.5, 8.4), (2.2, 9), (3.7, 9.8), (3.7, 10.8), (0.1, 10.8)], (0, 0, 0), 24)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("stone", 0xA8A398, (1.2, 5.2, 1.2), (sx * 2, 10.8, sz * 2), None, 0.2)
    box("glow", 0xFFC56A, (3.6, 4.8, 3.6), (0, 11, 0), None, 0.3)
    # 笠石：24 段，每 4 段一個翹起的角（六角）
    ring = lambda r, y, up=0: [(math.sin((i + 0.5) / 24 * TAU) * r, y + up * max(0.0, math.cos((i % 4) / 4 * TAU)) ** 3, math.cos((i + 0.5) / 24 * TAU) * r) for i in range(24)][::-1]
    add("stone", 0x8D877C, c.loft_rings("cap", [ring(4.4, 16), ring(6.4, 16.2, 1.2), ring(6.4, 17, 1.2), ring(3, 18.6), ring(1, 20)], 0))
    lathe("stone", 0xA8A398, [(0.7, 0), (1.4, 1), (1, 2.2), (0.05, 3.4)], (0, 19.6, 0), 24)


def lantern_pole():
    """燈籠柱：木柱（24 段、往上收分）、石柱礎、鐵箍、上面兩支掛燈籠的橫擔與斜撐、白瓷礙子。"""
    lathe("wood", 0x6A4A30, [(2.3, 0), (2.1, 40), (1.8, 90), (1.5, 140), (0.1, 140.4)], (0, 0, 0), 24)
    lathe("stone", 0x8F8A80, [(4, -2), (3.8, 2), (2.6, 3.4)], (0, 0, 0), 24)
    for y in (34, 86, 122):
        lathe("metal", 0x35302C, [(2.3, 0), (2.4, 0.5), (2.3, 1.4)], (0, y, 0), 24)
    for y, half in ((128, 6.4), (120, 4.4)):
        box("wood", 0x4A3220, (1.5, 1.6, half * 2), (0, y, 0), None, 0.2)
        for s in (-1, 1):
            tube("wood", 0x4A3220, [(0, y - 6, s * 0.8), (0, y, s * (half - 1.4))], 0.5, 8)
            cyl("stone", 0xE4DED0, 0.5, 0.8, 1.6, (0, y + 1.6, s * (half - 0.8)), 16)


OTHERS = {"stone-lantern": stone_lantern, "lantern-pole": lantern_pole}
hk.run(HOUSES, OTHERS)
