"""天燈山城「元宵燈會」：跨路大招牌、花燈拱門、山城老屋三款、小廟、五層圓塔、動物花燈（兔子、鯉魚、胖龍）、
大燈籠、燈籠串、蓮花燈、天燈、燈會小攤、大鼓、樹、灌木、路燈籠柱、矮圍牆、遠景圓山，打包成 models/festival.bin。

風格和巨人的夜市、海盜港、精靈村、礦車遊樂園是同一款遊戲（docs/CARTOON-STYLE.md）：又大又圓的玩具感、乾淨的大色塊、
大圓角、平滑法線；這張是元宵節的夜晚，紅金暖光、傳統山城與動物花燈。全部原創：動物花燈是自己設計的簡單造型，
不寫店名廟名，不把日常物品放大成巨物（那是夜市的特色）。瓦頂是寬而圓的瓦稜，簷口往外微翹。

雕塑工具（隱函數、surface nets、減面、經緯球、烘遮蔽、去隱藏面）借用 nightmarket.py，圓管、圓環借用 mine.py：
兩支都只讀進程式碼、不執行最後的 main()，所以夜市與礦車遊樂園的模型完全不受影響。

座標和遊戲一樣（y 向上），單位是世界單位（這張路寬 464、半寬 232），正面朝 +z、x 是寬，原點在底部中央；例外：
- lf-sign：原點在路面中央、高度 0，沿 x 橫跨；紅柱內側離中央約 304（內側淨寬 600 以上），x 在 ±300 內的東西都在 y≥160，柱腳到 y=-40
- lf-arch：原點在路面中央、高度 0，沿 x 橫跨；地面到 y=200 之間離中央 276 以內沒有東西，腳到 y=-60，沿 z 厚約 60
- lf-lantern-string：沿 x 長 160（-80～80），兩端掛點 y=0 可以接續，中間下垂約 24，燈籠往下掛
- lf-wall：沿 x 長 120（-60～60），兩端切平、可以無縫接續

名稱加 -low 的是手機版，只放在 <場景>.low.json（forge.js 打包成 festival-low.bin），主檔只放精細版。
材質鍵只用 paint（一般上色，烘淡淡的遮蔽）與 glow（自體發光，不烘遮蔽）。
顏色只有燈籠紅 0xe23b3b、暗紅 0xa82436、金黃 0xffc533、奶油 0xfff2d0、桃紅 0xff6fa3、白 0xffffff、深藍 0x1f3a7a、
靛青 0x2f62c9、青綠 0x2bb5a0、暖橘 0xff9a3c、木色 0xa8683a、深木 0x5b3626、葉綠 0x4fae5a。

試做只建幾個：KART_ONLY=lf-sign,lf-sign-low 再直接用 Blender 跑這支（輸出到命令列 -- 後面第一個參數）。
"""
import math
import os
import sys
import types

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as c  # noqa: E402

# 借用礦車遊樂園的圓管工具（它自己再借夜市的雕塑工具）：去掉最後一行 main()，兩張地圖的輸出都不會被執行到
_MN_FILE = os.path.join(HERE, "mine.py")
_src = open(_MN_FILE, encoding="utf-8").read()
_src = _src[:_src.rindex("\nmain()")]
mn = types.ModuleType("mn_tools")
mn.__file__ = _MN_FILE
exec(compile(_src, _MN_FILE, "exec"), mn.__dict__)
nm = mn.nm

field, ball, emit = nm.field, nm.ball, nm.emit
extrude, rbox2, seg2, smin, smax = nm.extrude, nm.rbox2, nm.seg2, nm.smin, nm.smax
rbox, ellipsoid, cone, union, revolve = nm.rbox, nm.ellipsoid, nm.cone, nm.union, nm.revolve
V3 = nm.V3
tube, line, bez, ptorus, placed = mn.tube, mn.line, mn.bez, mn.ptorus, mn.placed
TAU = math.tau

# 調色盤（只有這些）
RED = 0xE23B3B
DRED = 0xA82436
GOLD = 0xFFC533
CREAM = 0xFFF2D0
PINK = 0xFF6FA3
WHITE = 0xFFFFFF
NAVY = 0x1F3A7A
INDIGO = 0x2F62C9
TEAL = 0x2BB5A0
ORANGE = 0xFF9A3C
WOOD = 0xA8683A
DWOOD = 0x5B3626
LEAF = 0x4FAE5A
PALETTE = (RED, DRED, GOLD, CREAM, PINK, WHITE, NAVY, INDIGO, TEAL, ORANGE, WOOD, DWOOD, LEAF)


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if nm.LOW else hi


def unit(v):
    v = V3(v)
    return v / np.linalg.norm(v)


# ================= 共用小工具 =================
def onsurf(f, pts, lift=0.8):
    """把點投影到隱函數 f 的表面，再沿法線抬起 lift（燈骨線、貼在曲面上的小東西用）。"""
    P = np.asarray(pts, float)
    for _ in range(10):
        g = nm.grad(f, P, 0.4)
        P = P - (f(P) / np.maximum((g * g).sum(1), 1e-9))[:, None] * g
    g = nm.grad(f, P, 0.4)
    g /= np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]
    return P + g * lift


def ring_rib(f, cen, y, R, color=RED, r=1.6, n=None):
    """燈骨的橫圈：在高度 y 繞一圈的點投影到表面，掃成細圓管（閉合）。"""
    n = n or Q(40, 12)
    pts = [V3(cen) + V3((math.cos(TAU * k / n) * R, y - cen[1], math.sin(TAU * k / n) * R)) for k in range(n)]
    P = onsurf(f, pts)
    P = np.vstack([P, P[:1]])
    tube("paint", color, P, r, Q(6, 4), (0, 1, 0), caps=False)


def meridian_rib(f, cen, ang, y0, y1, R, color=RED, r=1.6, m=None):
    """燈骨的直線：沿經線方向由 y0 到 y1 的點投影到表面。"""
    m = m or Q(16, 6)
    d = V3((math.cos(ang), 0, math.sin(ang)))
    pts = [V3((cen[0], y0 + (y1 - y0) * i / (m - 1), cen[2])) + d * R for i in range(m)]
    tube("paint", color, onsurf(f, pts, r * 0.5), r, Q(6, 4), tuple(d))


def lantern(cen, rad, color=RED, cord=None, caps=True, ribs=True):
    """圓胖的小紅燈籠：發光燈身、金色上下蓋、燈骨細線；cord 是掛繩頂點的高度（None＝不掛）。"""
    x, y, z = cen
    rx, ry = rad
    ball("glow", color, cen, (rx, ry, rx), Q(12, 6), Q(6, 3))
    if caps and not nm.LOW:
        for sy in (1, -1):
            ball("paint", GOLD, (x, y + sy * ry * 0.9, z), (rx * 0.48, ry * 0.24, rx * 0.48), Q(8, 5), Q(3, 2))
    if ribs and not nm.LOW and rx >= 12:
        for k in range(4):
            a = TAU * k / 8 * 2 + TAU / 16
            pts = [(x + math.cos(a) * rx * math.sin(t) * 1.03, y + ry * math.cos(t) * 1.03, z + math.sin(a) * rx * math.sin(t) * 1.03)
                   for t in np.linspace(0.45, math.pi - 0.45, 7)]
            tube("paint", DRED, pts, max(0.7, rx * 0.06), 5, (math.cos(a), 0, math.sin(a)))
    if cord is not None:
        tube("paint", DWOOD, line((x, y + ry * 0.95, z), (x, cord, z), 2), max(0.8, rx * 0.07), Q(5, 3), (1, 0, 0), caps=False)
    # 底下一小撮金色流蘇
    if not nm.LOW:
        ball("paint", GOLD, (x, y - ry * 1.18, z), (rx * 0.16, ry * 0.3, rx * 0.16), 6, 3)


def roof_ys(a, b, hw, hd, H, lift):
    """瓦頂表面高度（相對簷口）：b 是離屋脊的距離（0～hd），a 是沿屋脊方向；坡面上陡下緩，四角往上翹。"""
    u = np.clip(np.abs(b) / hd, 0, 1)
    return H * (1 - u) ** 2 + lift * (np.abs(a) / hw) ** 4 * u ** 2


def slab_sheet(color, topf, botf, nu, nv, nub, nvb, wrap=False, edges=("v1", "u0", "u1")):
    """有厚度的參數曲面板（瓦頂、塔簷）：topf、botf(u, v) 給上、下表面的點（u、v 在 0～1），
    法線用偏微分算出（平滑，不會像揉皺的紙）；edges 列出要封起來的邊（v1＝v=1 那條，u0、u1＝兩端），邊條的法線往外圓滑過渡。"""
    def grid(f, nu_, nv_):
        us = np.linspace(0, 1, nu_ + (0 if wrap else 1), endpoint=not wrap)
        vs = np.linspace(0, 1, nv_ + 1)
        return us, vs, np.array([[f(u, v) for v in vs] for u in us])

    def normals(f, us, vs, P, other):
        e = 1e-3
        N = np.zeros_like(P)
        for i, u in enumerate(us):
            for j, v in enumerate(vs):
                du = (f(u + e, v) - f(u - e, v))
                dv = (f(u, min(v + e, 1)) - f(u, max(v - e, 0)))
                n = np.cross(du, dv)
                ln = np.linalg.norm(n)
                n = n / ln if ln > 1e-9 else V3((0, 1, 0))
                ref = P[i, j] - other(u, v)
                N[i, j] = n if n @ ref >= 0 else -n
        return N

    def faces(nu_, nv_, cols):
        Fs = []
        rows = nu_ if wrap else nu_
        for i in range(rows):
            i2 = (i + 1) % cols
            for j in range(nv_):
                a, b, cc, d = i * (nv_ + 1) + j, i * (nv_ + 1) + j + 1, i2 * (nv_ + 1) + j + 1, i2 * (nv_ + 1) + j
                Fs += [(a, b, cc), (a, cc, d)]
        return Fs
    us, vs, T = grid(topf, nu, nv)
    NT = normals(topf, us, vs, T, botf)
    emit("paint", color, T.reshape(-1, 3), NT.reshape(-1, 3), faces(nu, nv, len(us)))
    ub, vb, B = grid(botf, nub, nvb)
    NB = normals(botf, ub, vb, B, topf)
    emit("paint", color, B.reshape(-1, 3), NB.reshape(-1, 3), faces(nub, nvb, len(ub)))
    # 邊條：沿著邊用上表面的取樣，上下各一排頂點
    for edge in edges:
        if edge in ("v0", "v1"):
            v0 = 1.0 if edge == "v1" else 0.0
            prm = [(u, v0) for u in us] + ([(us[0], v0)] if wrap else [])
            inward = lambda u, v, v0=v0: (u, v - 0.02 if v0 == 1 else v + 0.02)
        else:
            u0 = 0.0 if edge == "u0" else 1.0
            prm = [(u0, v) for v in vs]
            inward = lambda u, v, u0=u0: (u + (0.02 if u0 == 0 else -0.02), v)
        Vs, Ns = [], []
        for u, v in prm:
            t, b = topf(u, v), botf(u, v)
            w = unit(t - b)
            d = t - topf(*inward(u, v))
            o = d - (d @ w) * w
            o = unit(o) if np.linalg.norm(o) > 1e-9 else w
            e = 1e-3
            vert = edge in ("v0", "v1")
            du = topf(u + e, v) - topf(u - e, v) if vert else topf(u, min(v + e, 1)) - topf(u, max(v - e, 0))
            nt = np.cross(du, (topf(u, min(v + e, 1)) - topf(u, max(v - e, 0))) if vert else (topf(min(u + e, 1), v) - topf(max(u - e, 0), v)))
            nt = unit(nt) if np.linalg.norm(nt) > 1e-9 else w
            nt = nt if nt @ w >= 0 else -nt
            Vs += [t, b]
            Ns += [unit(nt + o), unit(-nt + o)]
        Fs = []
        for k in range(len(prm) - 1):
            a = 2 * k
            Fs += [(a, a + 1, a + 3), (a, a + 3, a + 2)]
        emit("paint", color, Vs, Ns, Fs)


def roof(cx, cy, cz, hw, hd, H, color, ridge=None, lift=12.0, along="x", target=None, th=6.0, pitch=22.0, amp=2.4, flat_ends=False, ridge_r=4.6, nb=None):
    """弧形大瓦頂（參數曲面）：坡面上陡下緩、四角微翹，上面一條條寬而圓的瓦稜順著坡往下；屋脊是一根圓管，兩端往上捲。"""
    ripples = max(2, round(2 * hw / pitch))
    pitch = 2 * hw / ripples
    na = Q(ripples * 4, 8)
    nb = nb or Q(max(4, min(10, int(hd / 7))), 3)

    def to_world(a, y, b):
        return V3((cx + a, cy + y, cz + b)) if along == "x" else V3((cx + b, cy + y, cz + a))
    for s in (-1, 1):
        def top(u, v, s=s):
            a, b = (2 * u - 1) * hw, v * hd
            rip = amp * (0.5 + 0.5 * math.cos(TAU * a / pitch)) if not nm.LOW else amp * 0.5
            return to_world(a, float(roof_ys(a, b, hw, hd, H, lift)) + th * 0.5 + rip, s * b)

        def bot(u, v, s=s):
            a, b = (2 * u - 1) * hw, v * hd
            return to_world(a, float(roof_ys(a, b, hw, hd, H, lift)) - th * 0.5, s * b)
        slab_sheet(color, top, bot, na, nb, Q(8, 4), Q(4, 2))
    if ridge is False:
        return
    if ridge == "high" and nm.LOW:
        return
    m = Q(15, 7) if not flat_ends else 2
    pts = []
    for i in range(m):
        t = -1 + 2 * i / (m - 1)
        a = t * (hw if flat_ends else hw + 2)
        yy = H + th * 0.5 + amp * 0.6 + 1.5 + (0 if flat_ends else 9 * abs(t) ** 6)
        pts.append(to_world(a, yy, 0))
    tube("paint", color if ridge in (None, "high") else ridge, pts, ridge_r, Q(10, 4), (0, 1, 0), caps=not flat_ends)


def body_under_roof(cen, half, rr, cy, hw, hd, H, lift, along="x"):
    """牆身：圓角方塊往上延伸，被屋面切齊（山牆的三角形也包進來）。"""
    box = rbox(cen, half, rr)

    def f(P):
        if along == "x":
            a, b = P[:, 0] - cen[0], P[:, 2] - cen[2]
        else:
            a, b = P[:, 2] - cen[2], P[:, 0] - cen[0]
        top = cy + roof_ys(a, b, hw, hd, H, lift) - 1.5
        return smax(box(P), P[:, 1] - top, 2.0)
    return f


def panel(cx, cy, z, hw, hh, rr, th=2.0, arch=False):
    """貼在正面牆上的平板（窗、門）：arch 時上緣是半圓。"""
    def f(P):
        x, y = P[:, 0], P[:, 1]
        d = rbox2(x, y, cx, cy, hw, hh, rr)
        if arch:
            d = np.minimum(rbox2(x, y, cx, cy - hw * 0.5, hw, hh - hw * 0.5, 2.0), np.hypot(x - cx, y - (cy + hh - hw)) - hw)
        return extrude(d, P[:, 2], z, th, min(1.2, th))
    return f


def windows(items, z, glow=GOLD, frame=WOOD, target=None, frame_w=3.5):
    """一排暖光窗：items 是 [(cx, cy, hw, hh, arch)]；外面一圈木框，中間一根窗櫺（不會像眼睛）。"""
    if nm.LOW:
        # 手機版：隱函數減到十幾面會變成三角碎片，改成直接貼平面方片：木框底板、暖光窗片、中間一根窗櫺
        def quad(key, color, cx, cy, hw, hh, zz):
            Vs = [(cx - hw, cy - hh, zz), (cx + hw, cy - hh, zz), (cx + hw, cy + hh, zz), (cx - hw, cy + hh, zz)]
            emit(key, color, Vs, [(0, 0, 1)] * 4, [(0, 1, 2), (0, 2, 3)])
        for cx, cy, hw, hh, ar in items:
            quad("paint", frame, cx, cy, hw + frame_w, hh + frame_w, z + 1.0)
            quad("glow", glow, cx, cy, hw, hh, z + 1.6)
            quad("paint", frame, cx, cy, 1.4, hh, z + 2.0)
        return
    g = union([panel(cx, cy, z + 0.6, hw, hh, 3.0, 1.4, ar) for cx, cy, hw, hh, ar in items])
    fr = union([panel(cx, cy, z + 1.2, hw + frame_w, hh + frame_w, 4.0, 1.8, ar) for cx, cy, hw, hh, ar in items])

    def frame_f(P):
        out = fr(P)
        inner = union([panel(cx, cy, z + 1.2, hw - 0.2, hh - 0.2, 3.0, 4.0, ar) for cx, cy, hw, hh, ar in items])(P)
        bars = union([lambda P, cx=cx, cy=cy, hh=hh: rbox((cx, cy, z + 1.8), (1.4, hh, 1.6), 1.0)(P) for cx, cy, hw, hh, ar in items])(P)
        return np.minimum(smax(out, -inner, 0.8), bars)
    xs = [cx for cx, _, _, _, _ in items]
    ys = [cy for _, cy, _, _, _ in items]
    span = max(hw + hh for _, _, hw, hh, _ in items) + 8
    lo, hi = (min(xs) - span, min(ys) - span, z - 3), (max(xs) + span, max(ys) + span, z + 6)
    n = len(items)
    field(g, lo, hi, 0.9, Q(60 * n, 10 * n), ("glow", glow), thin=nm.LOW)
    field(frame_f, lo, hi, 0.8, Q(target or 220 * n, 14 * n), ("paint", frame), thin=nm.LOW)


# ================= lf-sign 跨路大招牌 =================
SIGN = {"inner": 304.0, "foot": -40.0, "yc": 272.0, "hw": 345.0, "hh": 86.0}
SIGN_TEXT = "元宵燈會"


def cloud(cen, s, color=WHITE, target=300):
    """3～5 顆圓球黏成的小雲，底部平。"""
    x, y, z = cen
    parts = [ellipsoid((x, y, z), (26 * s, 16 * s, 12 * s)), ellipsoid((x - 20 * s, y - 4 * s, z), (16 * s, 11 * s, 10 * s)),
             ellipsoid((x + 22 * s, y - 5 * s, z), (15 * s, 10 * s, 10 * s)), ellipsoid((x + 6 * s, y + 8 * s, z), (15 * s, 12 * s, 10 * s))]
    f = lambda P: smax(union(parts, 6 * s)(P), (y - 9 * s) - P[:, 1], 3 * s)
    field(f, (x - 40 * s, y - 12 * s, z - 14 * s), (x + 40 * s, y + 24 * s, z + 14 * s), 0.9, target, ("paint", color))


def sign():
    S = SIGN
    yc, hw, hh = S["yc"], S["hw"], S["hh"]
    px, pr = S["inner"] + 26.0, 26.0  # 紅柱中心、半徑
    # 兩根紅柱：圓柱從 y=-40 到 336，底下一圈金色柱珠、上面一道金箍
    def post(P):
        out = None
        for sx in (-1, 1):
            q = P - V3((sx * px, 0, 0))
            d = extrude(np.hypot(q[:, 0], q[:, 2]) - pr, q[:, 1], 165.0, 205.0, 6.0)
            out = d if out is None else np.minimum(out, d)
        return out
    bands = [20.0, 34.0, 186.0, 198.0]
    pick = lambda C: (np.searchsorted(bands, C[:, 1]) % 2).astype(int)
    field(post, (-px - pr - 2, -42, -pr - 2), (px + pr + 2, 372, pr + 2), 1.4, Q(2000, 170), [("paint", RED), ("paint", GOLD)],
          [((0, b, 0), (0, 1, 0)) for b in bands], pick)
    # 柱頂金色圓頂加小寶珠
    for sx in (-1, 1):
        cap = lambda P, sx=sx: smin(smax(ellipsoid((sx * px, 370, 0), (34, 30, 34))(P), 368 - P[:, 1], 3.0),
                                    ellipsoid((sx * px, 406, 0), (9, 11, 9))(P), 5.0)
        field(cap, (sx * px - 36, 364, -36), (sx * px + 36, 420, 36), 1.0, Q(520, 60), ("paint", GOLD))
    # 牌匾：暗紅圓角大牌，外圈金色粗框、內圈奶油細圈
    board = lambda P: extrude(rbox2(P[:, 0], P[:, 1], 0, yc, hw, hh, 40), P[:, 2], 0.0, 10.0, 6.0)
    field(board, (-hw - 2, yc - hh - 2, -12), (hw + 2, yc + hh + 2, 12), 1.4, Q(1300, 160), ("paint", DRED))  # 深紅底
    rim = lambda P: smax(np.abs(rbox2(P[:, 0], P[:, 1], 0, yc, hw, hh, 40)) - 9.0, np.abs(P[:, 2]) - 14.0, 7.0)
    field(rim, (-hw - 12, yc - hh - 12, -16), (hw + 12, yc + hh + 12, 16), 1.3, Q(2000, 200), ("paint", GOLD))
    ring = lambda P: smax(np.abs(rbox2(P[:, 0], P[:, 1], 0, yc, hw - 20, hh - 20, 24)) - 2.6, np.abs(P[:, 2] - 10.0) - 2.4, 2.2)
    field(ring, (-hw + 12, yc - hh + 12, 5), (hw - 12, yc + hh - 12, 15), 0.9, Q(1100, 130), ("paint", CREAM))
    # 「元宵燈會」：圓胖的筆畫立體字，金黃，後面墊一圈奶油色粗描邊
    # 字約 1.35 倍大，奶油黃，後面墊一圈金黃描邊，遠處一眼讀得到
    cell = 135.0
    segs = nm.glyph_segments(SIGN_TEXT, cell, 0.0, yc, 1.07)
    d2 = nm.strokes2(segs, cell * 0.046, 1.8)
    tlo, thi = (-305, yc - cell / 2 - 12, 4), (305, yc + cell / 2 + 12, 28)
    letters = lambda P: extrude(d2(P[:, 0], P[:, 1]), P[:, 2], 18.0, 6.0, 5.0)
    field(letters, tlo, thi, 0.8, Q(7000, 700), ("paint", CREAM))
    outline = lambda P: extrude(d2(P[:, 0], P[:, 1]) - 4.2, P[:, 2], 12.5, 3.2, 2.8)
    field(outline, tlo, thi, 0.9, Q(2400, 170), ("paint", GOLD))
    # 牌匾兩端：金色短臂各掛一顆大紅燈籠
    for sx in (-1, 1):
        tube("paint", GOLD, line((sx * (hw - 6), 320, 0), (sx * (hw + 44), 320, 0), 3), 4.0, Q(10, 6), (0, 1, 0))
        ball("paint", GOLD, (sx * (hw + 44), 320, 0), 6.0, Q(10, 6), Q(5, 3))
        lantern((sx * (hw + 42), 258, 0), (34, 30), RED, cord=318)
    # 頂上一輪金色圓月和兩朵小雲
    moon = lambda P: extrude(np.hypot(P[:, 0], P[:, 1] - 416) - 70, P[:, 2], -2.0, 9.0, 8.0)
    field(moon, (-72, 344, -13), (72, 488, 9), 1.2, Q(900, 90), ("glow", GOLD))
    cloud((-74, 382, 9), 1.25, WHITE, Q(360, 50))
    cloud((86, 404, 8), 1.0, WHITE, Q(300, 40))


# ================= lf-arch 花燈拱門 =================
ARCH = {"inner": 276.0, "clear": 200.0, "foot": -60.0}
ARCH_C, ARCH_RY, ARCH_T = 298.0, 150.0, 21.0  # 中心線半寬、拱的高度、半粗


def arch_path(n=None):
    n = n or Q(26, 12)
    pts = [(-ARCH_C, -60.0), (-ARCH_C, 200.0)]
    for i in range(1, n):
        a = math.pi - math.pi * i / n
        pts.append((ARCH_C * math.cos(a), 200 + ARCH_RY * math.sin(a)))
    pts += [(ARCH_C, 200.0), (ARCH_C, -60.0)]
    return pts


def arch():
    pts = arch_path(40)

    def d2(x, y):
        out = None
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            s = seg2(x, y, ax, ay, bx, by)
            out = s if out is None else np.minimum(out, s)
        return out - ARCH_T
    body = lambda P: smax(extrude(d2(P[:, 0], P[:, 1]), P[:, 2], 0.0, 28.0, 12.0), -60 - P[:, 1], 2.0)
    field(body, (-ARCH_C - 24, -62, -30), (ARCH_C + 24, 200 + ARCH_RY + 24, 30), 1.6, Q(1700, 260), ("paint", RED))
    # 前後兩面各一條金色滾邊（沿著中心線）
    path3 = [p for p in arch_path(Q(18, 8)) if p[1] > -60]
    path3[0], path3[-1] = (path3[0][0], -18.0), (path3[-1][0], -18.0)
    path3 = [path3[0]] + [(path3[0][0], y) for y in (60.0, 130.0)] + path3[1:-1] + [(path3[-1][0], y) for y in (130.0, 60.0)] + [path3[-1]]
    for sz in (-1, 1)[Q(0, 1):]:
        tube("paint", GOLD, [(x, y, sz * 28.5) for x, y in path3], 4.2, Q(8, 4), (0, 0, 1))
    # 腳下暗紅柱墩加金箍
    for sx in (-1, 1):
        base = lambda P, sx=sx: rbox((sx * (ARCH_C + 6), -20, 0), (34, 40, 36), 12.0)(P)  # 往外 6，內側離中央 270
        if nm.LOW:
            field(base, (sx * (ARCH_C + 6) - 36, -62, -38), (sx * (ARCH_C + 6) + 36, 22, 38), 1.2, 40, ("paint", DRED))
        else:
            field(base, (sx * (ARCH_C + 6) - 36, -62, -38), (sx * (ARCH_C + 6) + 36, 22, 38), 1.2, 260, [("paint", DRED), ("paint", GOLD)],
                  [((0, 0, 0), (0, 1, 0)), ((0, 10, 0), (0, 1, 0))], lambda C: ((C[:, 1] > 0) & (C[:, 1] < 10)).astype(int))
    # 拱頂正中一顆金色寶珠
    ball("paint", GOLD, (0, 200 + ARCH_RY + ARCH_T + 12, 0), (16, 16, 16), Q(14, 6), Q(7, 3))
    # 圓拱內緣掛一排彩色花燈（掛繩很短，最低點都在 y≥205）
    cols = (RED, GOLD, PINK, TEAL, ORANGE, PINK, GOLD, RED)
    n = Q(7, 3)
    for k in range(n):
        a = math.radians(28 + (180 - 56) * k / (n - 1))
        cx = ARCH_C * math.cos(a)
        top = 200 + ARCH_RY * math.sin(a) - ARCH_T + 2
        lantern((cx, top - 24, 0), (14, 13), cols[(k * 3) % len(cols)] if nm.LOW else cols[k], cord=top + 2, ribs=False)


# ================= 山城老屋 =================
def hang_lanterns(pts, rad=(9, 8), colors=(RED,)):
    for i, (x, top, z) in enumerate(pts):
        lantern((x, top - 6 - rad[1], z), rad, colors[i % len(colors)], cord=top)


def house_a():
    """紅磚一樓半：山牆朝前，暗紅弧形大瓦頂，閣樓一扇橢圓窗。"""
    cy, hw, hd, H, lift = 116.0, 74.0, 90.0, 66.0, 10.0  # 屋脊沿 z
    body = body_under_roof((0, 92, 0), (76, 92, 64), 10.0, cy, hw, hd, H, lift, along="z")
    cuts = [((0, 14, 0), (0, 1, 0))]
    if nm.LOW:
        field(body, (-80, -2, -68), (80, 186, 68), 1.4, 160, ("paint", RED))
    else:
        field(body, (-80, -2, -68), (80, 186, 68), 1.4, 1400, [("paint", CREAM), ("paint", RED)], cuts, lambda C: (C[:, 1] > 14).astype(int))
    roof(0, cy, 0, hw + 8, hd, H, DRED, GOLD, lift, along="z", target=Q(1800, 220))
    # 門偏左，右邊一扇寬窗；山牆一扇橢圓閣樓窗（不和門窗排成臉）
    door = panel(-36, 40, 64.6, 17, 40, 4.0, 2.0, arch=True)
    field(door, (-58, -2, 60), (-14, 84, 70), 0.8, Q(260, 40), ("paint", DWOOD))
    knob = (-26, 38, 67.4)
    ball("paint", GOLD, knob, 2.4, 6, 3)
    windows([(30, 52, 26, 18, False)], 64.0)
    attic = lambda P: extrude((np.hypot((P[:, 0] - 18) / 22, (P[:, 1] - 140) / 11) - 1) * 11, P[:, 2], 64.6, 1.4, 1.2)
    field(attic, (-6, 126, 61), (42, 154, 68), 0.8, Q(120, 24), ("glow", GOLD))
    ring = lambda P: extrude(np.abs((np.hypot((P[:, 0] - 18) / 25, (P[:, 1] - 140) / 14) - 1) * 13) - 2.2, P[:, 2], 65.4, 1.8, 1.2)
    field(ring, (-10, 122, 61), (46, 158, 69), 0.7, Q(260, 40), ("paint", WOOD))
    # 窗台花盒與屋簷角掛一顆燈籠
    field(rbox((30, 30, 70), (30, 4, 6), 2.5), (-2, 24, 62), (62, 36, 78), 0.8, Q(120, 24), ("paint", WOOD))
    for x in (12, 24, 36, 48)[:Q(4, 0)]:
        ball("paint", PINK if x % 24 else LEAF, (x, 37, 71), 4.5, Q(8, 5), Q(4, 3))
    hang_lanterns([(70, cy - 4, 92)], (10, 9))


def house_b():
    """兩層木造茶樓：一樓前面木柱撐起陽台，二樓三扇長窗，青綠瓦頂。"""
    cy, hw, hd, H, lift = 196.0, 96.0, 72.0, 50.0, 14.0
    body = lambda P: smin(rbox((0, 56, -8), (82, 56, 56), 9.0)(P), body_under_roof((0, 150, -8), (76, 50, 52), 9.0, cy, hw, hd, H, lift, "x")(P), 3.0)
    cuts = [((0, 112, 0), (0, 1, 0))]
    if nm.LOW:
        field(body, (-84, -2, -66), (84, 248, 50), 1.4, 120, ("paint", CREAM))
    else:
        field(body, (-84, -2, -66), (84, 248, 50), 1.4, 1000, [("paint", WOOD), ("paint", CREAM)], cuts, lambda C: (C[:, 1] > 112).astype(int))
    roof(0, cy, -8, hw, hd, H, TEAL, GOLD, lift, target=Q(1800, 220))
    # 陽台：深木樓板往前伸，四根木柱撐著，前緣一道紅欄杆
    field(rbox((0, 116, 64), (88, 5, 20), 3.5), (-90, 109, 42), (90, 123, 86), 1.0, Q(300, 30), ("paint", DWOOD))
    for x in (-80, -28, 28, 80)[::Q(1, 3)]:
        tube("paint", WOOD, line((x, 0, 78), (x, 112, 78), 2), 4.2, Q(8, 5), (1, 0, 0), caps=False)
    for x in np.linspace(-80, 80, Q(9, 0)):
        tube("paint", RED, line((x, 120, 80), (x, 140, 80), 2), 2.0, Q(6, 4), (1, 0, 0), caps=False)
    tube("paint", RED, line((-84, 141, 80), (84, 141, 80), 3), 3.0, Q(8, 5), (0, 1, 0))
    # 一樓：右邊門、左邊寬窗；二樓三扇長窗（一排三扇不會像臉）
    field(panel(46, 38, 48.6, 16, 38, 4.0, 2.0, arch=True), (26, -2, 44), (66, 80, 54), 0.8, Q(240, 40), ("paint", DWOOD))
    windows([(-30, 52, 30, 20, False)], 48.0)
    windows([(-46, 160, 13, 22, True), (0, 160, 13, 22, True), (46, 160, 13, 22, True)], 44.0, target=700)
    hang_lanterns([(-54, 109, 76), (0, 109, 76), (54, 109, 76)][:Q(3, 0)], (10, 9), (RED, GOLD, RED))


def house_c():
    """窄高三層：奶油牆配暗紅樓層帶，深藍瓦頂，窗戶錯開。"""
    cy, hw, hd, H, lift = 214.0, 80.0, 64.0, 52.0, 12.0
    body = body_under_roof((0, 134, 0), (66, 134, 50), 9.0, cy, hw, hd, H, lift, "x")
    bands = [70.0, 78.0, 142.0, 150.0]
    pick = lambda C: (np.searchsorted(bands, C[:, 1]) % 2).astype(int)
    if nm.LOW:
        field(body, (-70, -2, -54), (70, 272, 54), 1.4, 150, ("paint", CREAM))
    else:
        field(body, (-70, -2, -54), (70, 272, 54), 1.4, 1500, [("paint", CREAM), ("paint", DRED)], [((0, b, 0), (0, 1, 0)) for b in bands], pick)
    roof(0, cy, 0, hw, hd, H, NAVY, GOLD, lift, target=Q(1700, 220))
    # 一樓門偏左＋右邊小窗；二樓一扇橫長窗；三樓偏右一扇拱窗
    field(panel(-28, 36, 50.6, 15, 36, 4.0, 2.0, arch=True), (-46, -2, 46), (-10, 76, 56), 0.8, Q(240, 40), ("paint", DWOOD))
    windows([(30, 40, 14, 16, False)], 50.0)
    windows([(0, 110, 42, 16, False)], 50.0)
    windows([(22, 184, 15, 20, True)], 50.0)
    # 二樓窗下一排小花盒，屋簷右角掛兩顆燈籠
    field(rbox((0, 89, 56), (44, 4, 6), 2.5), (-46, 83, 48), (46, 95, 64), 0.8, Q(120, 24), ("paint", WOOD))
    for x in (-30, -10, 10, 30)[:Q(4, 0)]:
        ball("paint", PINK if x % 20 else GOLD, (x, 96, 57), 4.5, Q(8, 5), Q(4, 3))
    hang_lanterns([(62, cy - 2, 66), (-62, cy - 2, 66)], (10, 9), (RED, ORANGE))


# ================= lf-temple 小廟 =================
def temple():
    # 台基與正面台階（奶油色石作）
    field(rbox((0, 13, -6), (156, 13, 104), 8.0), (-158, -2, -112), (158, 28, 100), 1.6, Q(600, 80), ("paint", CREAM))
    for i, (y, z) in enumerate(((6, 112), (12, 106))):
        field(rbox((0, y - 3 + 3, z - 4), (56 - i * 6, 6 + i * 3, 12), 3.0), (-60, -2, z - 18), (60, y + 12, z + 10), 1.0, Q(160, 30), ("paint", CREAM))
    # 殿身（暗紅），正面四根紅柱
    field(rbox((0, 86, -20), (124, 62, 66), 10.0), (-126, 22, -88), (126, 150, 48), 1.6, Q(800, 100), ("paint", DRED))
    for x in (-108, -40, 40, 108):
        tube("paint", RED, line((x, 24, 66), (x, 146, 66), Q(3, 2)), 7.5, Q(12, 6), (1, 0, 0), caps=False)
        if not nm.LOW:
            ball("paint", GOLD, (x, 28, 66), (10, 5, 10), 10, 5)
    # 大門：金框深木門，門口兩盞燈籠
    field(panel(0, 62, 46.6, 34, 40, 6.0, 2.0, arch=True), (-40, 20, 42), (40, 106, 52), 0.8, Q(260, 40), ("paint", WOOD))
    field(panel(0, 60, 48.2, 28, 36, 6.0, 1.4, arch=True), (-32, 22, 45), (32, 100, 52), 0.8, Q(200, 30), ("paint", DWOOD))
    field(rbox((0, 52, 50), (1.6, 32, 2.0), 1.0), (-4, 18, 46), (4, 86, 54), 0.6, Q(40, 12), ("paint", GOLD))
    hang_lanterns([(-70, 138, 78), (70, 138, 78)], (14, 13))
    # 下層屋頂（大，翹角）與上層殿身、屋頂
    roof(0, 140, -14, 160, 106, 34, ORANGE, GOLD, 26, target=Q(2000, 260), pitch=24)
    field(rbox((0, 182, -16), (78, 30, 46), 8.0), (-80, 148, -64), (80, 214, 32), 1.4, Q(400, 60), ("paint", DRED))
    windows([(-36, 186, 14, 11, False), (36, 186, 14, 11, False)], 30.0, target=300)
    roof(0, 206, -16, 112, 72, 40, ORANGE, GOLD, 22, target=Q(1700, 220), pitch=24)
    # 屋脊中央一顆金寶珠，兩側小火焰狀捲雲（簡單圓球）
    ball("paint", GOLD, (0, 262, -16), (11, 11, 11), Q(14, 6), Q(6, 3))
    for sx in (-1, 1):
        ball("paint", GOLD, (sx * 18, 256, -16), (8, 5, 5), Q(10, 5), Q(4, 3))


# ================= lf-pagoda 五層圓塔 =================
PAGODA = [(24.0, 74.0, 62.0), (98.0, 68.0, 54.0), (166.0, 62.0, 47.0), (228.0, 56.0, 41.0), (284.0, 50.0, 35.0)]  # (底, 高, 半徑)


def pagoda():
    field(revolve(lambda r, y: rbox2(r, y, 0, 12, 96, 12, 8)), (-98, -2, -98), (98, 26, 98), 1.6, Q(500, 70), ("paint", CREAM))
    body = union([revolve(lambda r, y, y0=y0, h=h, rb=rb: rbox2(r, y, 0, y0 + h / 2, rb, h / 2 + 2, 6)) for y0, h, rb in PAGODA])
    field(body, (-64, 20, -64), (64, 338, 64), 1.6, Q(1500, 200), ("paint", RED))

    # 每層的圓形飛簷（參數曲面）：上陡下緩，簷口八個地方微微往上翹，上面十六道寬圓的瓦稜
    for y0, h, rb in PAGODA:
        re, Hh, top = rb + 30.0, 18.0, y0 + h + 6

        def ys(u, v, top=top, Hh=Hh):
            phi = TAU * u
            return top - Hh * (2 * v - v * v) + 7 * v ** 4 * (0.5 + 0.5 * math.cos(8 * phi)) ** 3

        def pt(u, v, y, rb=rb, re=re):
            r = rb * 0.6 + v * (re - rb * 0.6)
            return V3((r * math.cos(TAU * u), y, r * math.sin(TAU * u)))
        rip = lambda u, v: (2.2 * (0.5 + 0.5 * math.cos(16 * TAU * u)) * v) if not nm.LOW else 1.0
        slab_sheet(TEAL, lambda u, v, ys=ys, pt=pt: pt(u, v, ys(u, v) + 3 + rip(u, v)), lambda u, v, ys=ys, pt=pt: pt(u, v, ys(u, v) - 3),
                   Q(64, 12), Q(5, 2), Q(32, 8), 2, wrap=True, edges=("v1",))
    # 每層四扇發光拱窗（前、後、左、右），頂層屋頂上金色塔剎
    for y0, h, rb in PAGODA:
        items = []
        for k in range(4 if not nm.LOW else 2):
            a = TAU * k / 4 if not nm.LOW else (0, TAU / 4)[k]
            items.append(a)
        for a in items:
            R = nm.yaw(a)
            cen = V3((math.sin(a) * rb, y0 + h * 0.48, math.cos(a) * rb))
            w = nm.local(lambda q, h=h: extrude(np.minimum(rbox2(q[:, 0], q[:, 1], 0, -4, 9, h * 0.22, 2), np.hypot(q[:, 0], q[:, 1] - h * 0.22 + 9) - 9), q[:, 2], 0.0, 2.2, 1.2), cen, R)
            lo, hi = nm.lbox(cen, R, (-12, -h * 0.3 - 4, -4), (12, h * 0.3 + 4, 4))
            field(w, lo, hi, 0.8, Q(70, 16), ("glow", GOLD), thin=nm.LOW)
    sp = lambda P: smin(smin(cone((0, 330, 0), (0, 420, 0), 9, 3)(P), nm.torus((0, 362, 0), 10, 3.4)(P), 2.0),
                        smin(nm.torus((0, 386, 0), 8, 3.0)(P), ellipsoid((0, 432, 0), (11, 18, 11))(P), 3.0), 2.0)
    field(sp, (-16, 326, -16), (16, 452, 16), 0.9, Q(500, 70), ("paint", GOLD))


# ================= 動物花燈 =================
def plinth(hw, hd, h=30.0, color=DRED):
    """花燈的厚台座（圓角方塊，不是薄盤子），中間一道金箍。"""
    f = rbox((0, h / 2, 0), (hw, h / 2, hd), 10.0)
    field(f, (-hw - 2, -2, -hd - 2), (hw + 2, h + 2, hd + 2), 1.4, Q(500, 70), [("paint", color), ("paint", GOLD)],
          [((0, h * 0.42, 0), (0, 1, 0)), ((0, h * 0.62, 0), (0, 1, 0))], lambda C: ((C[:, 1] > h * 0.42) & (C[:, 1] < h * 0.62)).astype(int))


def beast_rabbit():
    plinth(66, 52)
    parts = [ellipsoid((0, 86, -4), (54, 56, 48)), ellipsoid((0, 148, 10), (40, 34, 36)),
             ellipsoid((-24, 36, 34), (17, 9, 20)), ellipsoid((24, 36, 34), (17, 9, 20)), ellipsoid((0, 70, -52), (14, 14, 12))]
    ear_R = [nm.basis((s * 0.16, 0.12, 1), (s * 0.22, 1, 0)) for s in (-1, 1)]
    ears = [ellipsoid((s * 18, 188, 4), (11, 30, 8), R) for s, R in zip((-1, 1), ear_R)]
    f = lambda P: smax(union(parts + ears, 9.0)(P), 29 - P[:, 1], 2.0)
    field(f, (-60, 27, -68), (60, 222, 58), 1.4, Q(2600, 320), ("glow", CREAM))
    # 粉紅內耳、腮紅、鼻子；深藍圓眼加白色亮點
    for s, R in zip((-1, 1), ear_R):
        inner = ellipsoid((s * 18, 190, 10), (6, 22, 3), R)
        field(inner, (s * 18 - 14, 164, 2), (s * 18 + 14, 216, 16), 0.8, Q(160, 30), ("glow", PINK))
    for s in (-1, 1):
        ball("paint", NAVY, (s * 15, 154, 43.5), (4.6, 5.4, 3.0), Q(10, 6), Q(5, 3))
        ball("paint", WHITE, (s * 15 + 1.4, 156.4, 46.2), (1.5, 1.5, 0.8), 6, 3)
        ball("glow", PINK, (s * 25, 140, 40.5), (6, 4, 2.4), Q(10, 6), Q(4, 3))
    ball("glow", PINK, (0, 145, 46.5), (3.4, 2.6, 2.2), 8, 4)
    # 燈骨分格線：身體三道橫圈、四條直線，頭一道橫圈
    # 燈骨分格線：只在身體上，金黃色，五條平滑的直線加兩道橫圈，貼著身體表面（頭、手、腳都沒有線）
    fb = ellipsoid((0, 86, -4), (54, 56, 48))
    for y in ((74, 106) if not nm.LOW else (90,)):
        ring_rib(fb, (0, y, -4), y, 80, GOLD, 1.5)
    for k in range(5 if not nm.LOW else 3):
        a = math.radians(30 + (60 if nm.LOW else 30) * k)
        meridian_rib(fb, (0, 0, -4), a, 52, 124, 80, GOLD, 1.5)


def beast_fish():
    """躍起的胖鯉魚花燈：圓短的身體彎成弧形，頭尾都往上翹，紅白橘三色大斑塊，大扇形尾巴、
    大背鰭與胸鰭，嘴巴圓張、兩條短鬚；底下一圈青藍色圓胖浪花托著魚肚。"""
    # 浪花台：一圈圓胖的青綠浪頭加中間隆起的水丘（頂到魚肚），浪頭上一點白浪花
    waves = [ellipsoid((math.cos(TAU * k / 7) * 62, 20, math.sin(TAU * k / 7) * 36), (30, 20, 24)) for k in range(7)]
    mound = ellipsoid((0, 30, 0), (52, 40, 34))
    wf = lambda P: smax(union(waves + [mound], 10.0)(P), -P[:, 1], 2.0)
    field(wf, (-96, -2, -64), (96, 74, 64), 1.4, Q(1100, 140), ("paint", TEAL))
    for k in range(Q(7, 3)):
        a = TAU * k / 7 if not nm.LOW else TAU * (k * 2 + 1) / 7
        ball("paint", WHITE, (math.cos(a) * 64, 37, math.sin(a) * 37), (13, 6, 10), Q(10, 6), Q(5, 3))
    # 身體：沿弧形脊椎的圓胖身體（側面扁一點）
    spine = bez([(-92, 148, 0), (-50, 96, 0), (40, 92, 0), (84, 140, 0)], 20)
    prof = lambda t: 12 + 34 * math.sin(math.pi * min(1.0, t / 0.55) * 0.5) ** 0.9 if t < 0.55 else 46 - 12 * ((t - 0.55) / 0.45) ** 2
    rads = [prof(i / 19) for i in range(20)]

    def body(P):
        q = P.copy()
        q[:, 2] = q[:, 2] / 0.8
        d = None
        for i in range(len(spine) - 1):
            s_ = cone(spine[i], spine[i + 1], rads[i], rads[i + 1])(q)
            d = s_ if d is None else smin(d, s_, 5.0)
        return d * 0.8
    # 三色斑塊：肚子白、背上幾塊紅、其他暖橘
    spots = [((-30, 140, 18), 22), ((26, 136, -10), 26), ((62, 150, 20), 14), ((-56, 132, -16), 16)]

    def pick(C):
        g = np.zeros(len(C), int)
        low_y = np.interp(C[:, 0], [-92, -40, 0, 40, 84], [150, 92, 84, 90, 128])
        g[C[:, 1] < low_y - 16] = 1
        for cen, r in spots:
            g[(np.linalg.norm(C - V3(cen), axis=1) < r) & (g == 0)] = 2
        return g
    field(body, (-110, 50, -42), (126, 192, 42), 1.3, Q(2400, 320), [("glow", ORANGE), ("glow", WHITE), ("glow", RED)], (), pick)
    head, hdir = spine[-1], unit(spine[-1] - spine[-3])
    # 大扇形尾巴往上翹（三片圓葉）、大背鰭、胸鰭：紅色發光
    tail = lambda P: extrude(union([lambda P, a=a: nm.ell2(P[:, 0], P[:, 1], -96 + math.cos(a) * 26, 150 + math.sin(a) * 26, 26, 14, a)
                                    for a in (math.radians(105), math.radians(145), math.radians(185))]
                                   + [lambda P: np.hypot(P[:, 0] + 96, P[:, 1] - 150) - 12], 6.0)(P), P[:, 2], 0.0, 4.2, 3.6)
    field(tail, (-150, 116, -6), (-70, 206, 6), 0.9, Q(500, 70), ("glow", RED), thin=nm.LOW)
    dorsal = lambda P: extrude(smax(nm.ell2(P[:, 0], P[:, 1], 0, 142, 46, 30, 0.05), 124 - P[:, 1], 2.0), P[:, 2], 0.0, 3.6, 3.2)
    field(dorsal, (-50, 120, -6), (50, 176, 6), 0.9, Q(400, 60), ("glow", RED), thin=nm.LOW)
    for s in (-1, 1):
        fin = lambda P, s=s: extrude(nm.ell2(P[:, 0], P[:, 1], 30, 76, 20, 10, -0.7), P[:, 2], s * 32.0, 3.0, 2.6)
        field(fin, (6, 56, s * 32 - 5), (54, 100, s * 32 + 5), 0.8, Q(200, 34), ("glow", RED), thin=nm.LOW)
        # 大圓眼
        e = onsurf(body, [head + V3((-12, 14, s * 40))], 0.0)[0]
        ball("paint", WHITE, e, (8.5, 8.5, 4.5), Q(10, 6), Q(5, 3))
        ball("paint", NAVY, e + V3((1.5, 0.5, s * 3)), (5.2, 5.6, 3), Q(10, 6), Q(5, 3))
    # 嘴巴：頭前端一圈圓張的暗紅嘴，旁邊兩條金色短鬚
    m = onsurf(body, [head + hdir * 60], 0.0)[0]
    R = nm.basis(tuple(hdir), (0, 1, 0))
    ball("paint", DRED, m - hdir * 1.5, (9, 9, 4), Q(12, 6), Q(5, 3), R=R)
    rim = lambda P: nm.torus(m, 9.0, 3.2, tuple(hdir))(P)
    field(rim, m - 14, m + 14, 0.7, Q(200, 40), ("paint", PINK))
    for s in (-1, 1):
        w0 = m + V3((-4, -6, s * 9))
        tube("paint", GOLD, bez([w0, w0 + V3((6, -8, s * 6)), w0 + V3((2, -18, s * 10)), w0 + V3((-6, -22, s * 10))], Q(6, 3)), 1.6, Q(6, 4), (0, 0, 1))


def catmull(pts, m):
    """Catmull-Rom 平滑曲線，每段取 m 點（點可以有第四個值當半徑）。"""
    P = np.asarray(pts, float)
    P = np.vstack([P[:1] * 2 - P[1:2], P, P[-1:] * 2 - P[-2:-1]])
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for t in np.linspace(0, 1, m, endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[-2])
    return np.asarray(out)


def dragon_path():
    """龍的身體中心線（每點第四個值是半徑）：尾巴尖端從右側捲成一個勾，接進底層往左繞一圈半、
    一邊往內縮一邊往上疊，最後從中央直直升起成 S 形的脖子，頂到頭。回傳 (點, 每點的背脊方向)。"""
    tail = [(112, 128, 0, 11), (128, 138, 0, 12), (148, 124, 2, 13), (154, 98, 6, 15), (142, 72, 12, 20), (124, 58, 36, 28)]
    coil = []
    m = Q(30, 16)
    a0 = math.pi / 4
    for i in range(m + 1):
        t = i / m
        a = a0 + 3 * math.pi * t
        R = 100 - 46 * np.clip((t - 0.42) / 0.58, 0, 1) ** 0.9
        s = np.clip((t - 0.40) / 0.45, 0, 1)
        y = 62 + 50 * s * s * (3 - 2 * s)
        r = 43 - 5 * t
        coil.append((R * math.cos(a), y, R * math.sin(a), r))
    neck = [(-18, 140, -26, 37), (-4, 166, -6, 35), (2, 190, 8, 33), (0, 210, 4, 32), (0, 224, 14, 32)]
    pts = catmull(tail[:-1] + coil + neck, Q(3, 2))
    # 背脊方向：盤起來的部分朝上偏內、脖子朝後（-z）；肚皮方向：盤起來的部分朝外偏下（看得到）、脖子朝前
    backs, bellies = [], []
    for i, p in enumerate(pts):
        q = pts[min(i + 1, len(pts) - 1)][:3] - pts[max(i - 1, 0)][:3]
        tg = unit(q)
        outw = V3((p[0], 0, p[2]))
        outw = outw / max(np.linalg.norm(outw), 1e-6)
        w = np.clip((p[1] - 120) / 40, 0, 1)
        b = (V3((0, 1, 0)) - outw * 0.25) * (1 - w) + V3((0, 0.25, -1)) * w
        b = b - tg * (b @ tg)
        backs.append(unit(b))
        e = (outw - V3((0, 0.35, 0))) * (1 - w) + V3((0, -0.2, 1)) * w
        e = e - tg * (e @ tg)
        bellies.append(unit(e))
    return pts, np.asarray(backs), np.asarray(bellies)


DRAGON_HEAD = (0, 232, 30)


def beast_dragon():
    """抬頭盤起來的胖龍花燈：粗胖的青綠發光身體在台座上盤一圈半往上疊成一球線圈，脖子從中央升起成 S 形，
    大頭朝前：圓鼻頭、微笑的嘴、兩個圓眼、一對短金角、兩頰圓潤的橘紅鬃毛、兩條往外彎的長鬚；
    背脊一排圓胖的橘紅背鰭、肚皮奶油色橫紋、尾巴從底層往右伸出捲成勾、尾端火焰形鬃毛；
    前面兩隻短爪，右爪捧著一顆發光的金珠。燈骨只有幾圈細金線。"""
    plinth(146, 156, 26, DRED)
    path, backs, bellies = dragon_path()
    hc = V3(DRAGON_HEAD)
    snout = hc + V3((0, -12, 52))

    def tube_d(P):
        d = None
        for i in range(len(path) - 1):
            s_ = cone(path[i][:3], path[i + 1][:3], path[i][3], path[i + 1][3])(P)
            d = s_ if d is None else np.minimum(d, s_)
        return d

    def head_d(P):
        return smin(ellipsoid(hc, (55, 45, 46))(P), ellipsoid(snout, (40, 30, 33))(P), 14.0)

    def body(P):
        return smax(smin(tube_d(P), head_d(P), 10.0), 25 - P[:, 1], 2.0)
    # 身體一律乾淨的青綠；鼻頭（臉的前半、眼睛以下）切開另成一塊，glow_shade 給它淺一階的亮度，臉才有立體感
    sz, sy = hc[2] + 30, hc[1] + 4
    field(body, (-150, 23, -150), (172, 280, 150), 2.0, Q(3400, 245), [("glow", TEAL), ("glow", TEAL)],
          [((0, 0, sz), (0, 0, 1)), ((0, sy, 0), (0, 1, 0))], lambda C: ((C[:, 2] > sz) & (C[:, 1] < sy) & (C[:, 1] > 160)).astype(int))
    # 奶油色肚皮：只在脖子正面，一整條邊緣平滑的長條（貼著脖子、鼓出 4，兩側用平面切齊）
    segs = []
    for i in range(len(path) - 1):
        p, q = path[i], path[i + 1]
        if p[1] < 124 or head_d(((p[:3] + q[:3]) / 2)[None])[0] < -6:
            continue
        e = unit(bellies[i] + bellies[i + 1])
        segs.append(lambda P, a=p[:3].copy(), b=q[:3].copy(), ra=p[3], rb=q[3], e=e:
                    smax(smax(cone(a, b, ra + 4, rb + 4)(P), (ra + rb) * 0.28 - (P - (a + b) / 2) @ e, 3.0),
                         -3.0 - cone(a, b, ra, rb)(P), 0.8))
    if segs:
        band = union(segs, 4.0)
        field(band, (-80, 100, -80), (80, 250, 120), 1.0, Q(500, 30), ("glow", CREAM))
    # 燈骨：只有幾圈細細的金線
    for t in ((0.30, 0.45, 0.60, 0.74, 0.88) if not nm.LOW else (0.60,)):
        i = int(t * (len(path) - 1))
        p, tg = path[i][:3], unit(path[i + 1][:3] - path[i - 1][:3])
        u = unit(np.cross(tg, backs[i]))
        v = backs[i]
        n = Q(28, 8)
        rr = path[i][3] + 0.6
        pts = [p + (u * math.cos(TAU * k / n) + v * math.sin(TAU * k / n)) * rr for k in range(n + 1)]
        pts = [q for q in pts if q[1] > 28]
        if len(pts) > 3:
            tube("paint", GOLD, pts, 1.8, Q(6, 3), tuple(tg), caps=False)
    # 背鰭：沿背脊一排圓胖的橘紅小鰭（尾巴、頭附近不放）
    fins = []
    step = Q(5, 9)
    for i in range(14, len(path) - 6, step):
        p, b = path[i], backs[i]
        tg = unit(path[i + 1][:3] - path[i - 1][:3])
        cen = p[:3] + b * (p[3] + 5)
        if head_d(cen[None])[0] < 10:
            continue
        fins.append(ellipsoid(cen, (10, 17, 15), nm.basis(tuple(np.cross(tg, b)), tuple(b))))
    field(union(fins, 0), (-150, 40, -150), (160, 250, 150), 1.2, Q(1000, 46), ("glow", ORANGE))
    # 尾端火焰形鬃毛：三片往上翹的圓尖瓣
    tip = path[0][:3]
    flame = [ellipsoid(tip + V3((dx, 14 + dy, dz)), (rx, 16, rx), nm.basis((0, 0, 1), unit((dx * 0.04, 1, 0))))
             for dx, dy, dz, rx in ((-8, 4, 0, 9), (6, 0, 0, 8), (-1, 12, 0, 7))]
    field(union(flame, 4.0), tip - V3((30, 4, 20)), tip + V3((30, 50, 20)), 1.0, Q(360, 30), ("glow", ORANGE))
    # 火焰形鬃毛：兩頰各三撮往後飛的尖瓣，頭頂到後頸再接一排，往下連到背鰭
    tufts = []
    for s in (-1, 1):
        for k, (dy, L) in enumerate(((16, 46), (-4, 52), (-24, 42))):
            a = hc + V3((s * 44, dy, 4 - 6 * k))
            tip = a + V3((s * 26, 10 - 4 * k, -L))
            tufts.append(cone(a, tip, 14 - k, 3.0))
    for k in range(4):
        a = hc + V3((0, 40 - 16 * k, -4 - 16 * k))
        tufts.append(cone(a, a + V3((0, 18 - 4 * k, -30)), 12 - k, 3.0))
    field(union(tufts, 5.0), hc - V3((110, 70, 110)), hc + V3((110, 70, 60)), 1.0, Q(1300, 52), ("glow", ORANGE))
    # 短短的金角：頭頂往後微彎
    for s in (-1, 1):
        a = hc + V3((s * 20, 38, -10))
        tube("paint", GOLD, bez([a, a + V3((s * 3, 12, -2)), a + V3((s * 7, 20, -8)), a + V3((s * 9, 22, -16))], Q(6, 3)),
             np.linspace(7.5, 4.5, Q(6, 3)), Q(8, 4), (1, 0, 0))
    # 圓眼：白底、深藍瞳孔加白亮點
    for s in (-1, 1):
        e = onsurf(head_d, [hc + V3((s * 24, 14, 50))], 0.0)[0]
        ball("paint", WHITE, e, (11, 12, 8), Q(12, 6), Q(6, 3))
        ball("paint", NAVY, e + V3((s * 0.5, -0.5, 5)), (6.2, 7.4, 4.5), Q(10, 6), Q(5, 3))
        if not nm.LOW:
            ball("paint", WHITE, e + V3((s * 1.5 + 1.5, 2.5, 9.2)), (2.0, 2.0, 1.0), 6, 3)
        # 鼻孔
        n2 = onsurf(head_d, [snout + V3((s * 13, 12, 30))], 0.0)[0]
        ball("paint", DRED, n2, (4.2, 3.4, 3.0), Q(8, 5), Q(4, 2))
    # 微笑的嘴：鼻頭下緣一道往上彎的暗紅弧線
    sm = onsurf(head_d, [snout + V3((x, -12 + 0.010 * x * x, 30)) for x in np.linspace(-24, 24, Q(9, 5))], 1.0)
    tube("paint", DRED, sm, 2.4, Q(6, 4), (0, 1, 0))
    # 兩條往外彎的長鬚：從鼻頭兩側往外、尾端往上捲
    for s in (-1, 1):
        w0 = snout + V3((s * 34, 2, 14))
        tube("paint", GOLD, bez([w0, w0 + V3((s * 34, -8, 8)), w0 + V3((s * 62, 4, 0)), w0 + V3((s * 76, 26, -12))], Q(12, 5)),
             np.linspace(3.2, 1.8, Q(12, 5)), Q(6, 3), (0, 1, 0))
    # 前面兩隻短爪：從底層前方伸出，右爪捧著發光的金珠，左爪按在台座上
    pearl = V3((38, 92, 170))
    for s, a, b in ((1, (40, 84, 112), (40, 74, 156)), (-1, (-44, 70, 116), (-46, 40, 142))):
        a, b = V3(a), V3(b)
        lo, hi = np.minimum(a, b) - 20, np.maximum(a, b) + 20
        lo[1] = max(lo[1], 24)
        field(lambda P, a=a, b=b: smax(smin(cone(a, b, 18, 15)(P), ellipsoid(b, (17, 13, 16))(P), 4.0), 26 - P[:, 1], 2.0),
              lo, hi, 1.2, Q(260, 24), ("glow", TEAL))
        for k in ((-1, 0, 1) if not nm.LOW else ()):
            ball("paint", GOLD, b + V3((k * 9, -2 if s < 0 else 8, 14)), (4.6, 4.0, 4.6), Q(8, 5), Q(4, 2))
    ball("glow", GOLD, pearl, (19, 19, 19), Q(16, 8), Q(8, 4))
    if not nm.LOW:
        ptorus("paint", ORANGE, pearl, 19.6, 1.6, 16, 4, "y")


# ================= 燈籠、蓮花、天燈 =================
def lantern_big():
    # 深木矮座、金色下蓋、發光的大紅燈身、金色上蓋與提環
    field(revolve(lambda r, y: rbox2(r, y, 0, 14, 40, 14, 7)), (-42, -2, -42), (42, 30, 42), 1.2, Q(160, 30), ("paint", DWOOD))
    body = ellipsoid((0, 104, 0), (72, 62, 72))
    ball("glow", RED, (0, 104, 0), (72, 62, 72), Q(18, 8), Q(9, 4))
    caps = lambda P: np.minimum(revolve(lambda r, y: rbox2(r, y, 0, 40, 36, 9, 5))(P), revolve(lambda r, y: rbox2(r, y, 0, 168, 34, 9, 5))(P))
    field(caps, (-40, 24, -40), (40, 180, 40), 1.0, Q(240, 40), ("paint", GOLD))
    ptorus("paint", GOLD, (0, 184, 0), 9, 3.2, Q(12, 6), Q(5, 3), "z")
    for k in range(Q(6, 3)):
        a = TAU * k / Q(6, 4) + TAU / 12
        meridian_rib(body, (0, 0, 0), a, 52, 156, 90, DRED, 2.4, Q(8, 4))


def lantern_string():
    n = Q(17, 7)
    pts = [(x, -24 * (1 - (x / 80) ** 2), 0) for x in np.linspace(-80, 80, n)]
    tube("paint", DWOOD, pts, 1.4, Q(6, 4), (0, 1, 0), caps=False)
    for i, x in enumerate((-64, -32, 0, 32, 64)):
        top = -24 * (1 - (x / 80) ** 2)
        lantern((x, top - 18, 0), (10, 9), (RED, GOLD, PINK, ORANGE, RED)[i], cord=top, ribs=False)


def lotus():
    field(revolve(lambda r, y: rbox2(r, y, 0, 8, 30, 8, 6)), (-32, -2, -32), (32, 18, 32), 1.0, Q(200, 30), ("paint", LEAF))

    def petal(phi, tilt, L, W):
        R = nm.basis((math.sin(phi), 0, math.cos(phi)), (0, 1, 0))  # 本地 z 朝外
        d = V3((math.sin(phi) * math.sin(tilt), math.cos(tilt), math.cos(phi) * math.sin(tilt)))
        up = unit(d)
        side = V3((math.cos(phi), 0, -math.sin(phi)))
        nrm = np.cross(side, up)
        M = np.stack([side, up, nrm], 1)
        base = V3((math.sin(phi) * 10, 12, math.cos(phi) * 10))
        cen = base + up * L

        def f(P):
            q = (P - cen) @ M
            t = np.clip((q[:, 1] + L) / (2 * L), 0, 1)
            xs = q[:, 0] / np.maximum(1 - 0.6 * t ** 2.5, 0.3)
            zz = q[:, 2] - 0.012 * q[:, 0] ** 2 * 4
            k0 = np.sqrt((xs / W) ** 2 + (q[:, 1] / L) ** 2 + (zz / 6.0) ** 2)
            return (k0 - 1) * min(W, 6.0)
        return f
    if nm.LOW:
        # 手機版：花瓣併成一圈圓潤的桃紅花杯，中間發光的花心
        nm.round_lathe("paint", PINK, [(12, 10, 0.2, -1), (34, 18, 0.8, -0.6), (52, 40, 0.9, 0.3), (40, 50, -0.2, 1), (26, 36, -0.8, 0.4)], 10)
        ball("glow", GOLD, (0, 36, 0), (20, 16, 20), 6, 3)
        return
    outer = union([petal(TAU * k / 8, math.radians(54), 30, 16) for k in range(8)], 2.0)
    field(outer, (-62, 4, -62), (62, 64, 62), 0.9, Q(800, 60), ("paint", PINK))
    inner = union([petal(TAU * (k + 0.5) / 6, math.radians(24), 25, 13) for k in range(6)], 2.0)
    field(inner, (-40, 6, -40), (40, 70, 40), 0.9, Q(450, 34), ("paint", CREAM))
    ball("glow", GOLD, (0, 36, 0), (17, 15, 17), Q(12, 6), Q(6, 3))


def sky():
    """天燈：圓胖的梯形紙罩（上寬下窄、頂圓），底下一圈深木框和發光的開口。"""
    n = Q(10, 6)
    prof = []
    for i in range(Q(5, 4)):
        t = i / (Q(5, 4) - 1)
        y = 6 + 46 * t
        r = 17 + 7 * math.sin(t * math.pi / 2) + 2.5 * math.sin(t * math.pi)
        dr = 7 * math.pi / 2 * math.cos(t * math.pi / 2) / 46 + 2.5 * math.pi * math.cos(t * math.pi) / 46
        prof.append((r, y, 1.0, -dr))
    for a in np.linspace(0.3, math.pi / 2, Q(3, 2)):
        prof.append((24 * math.cos(a), 52 + 8 * math.sin(a), math.cos(a), math.sin(a)))
    prof = [(r, y - 4.2, nr, ny) for r, y, nr, ny in prof]
    nm.round_lathe("glow", ORANGE, prof, n)
    # 四條暗紅竹骨（三角斷面的細管，省面數），讓紙罩看得出圓胖的形狀
    if not nm.LOW:
        for k in range(4):
            a = TAU * k / 4 + TAU / 8
            pts = [(math.sin(a) * (r + 0.6), y, math.cos(a) * (r + 0.6)) for r, y, _, _ in prof[:-1]]
            tube("paint", DRED, pts, 0.9, 3, (math.sin(a), 0, math.cos(a)), caps=False)
    ptorus("paint", DWOOD, (0, 1.8, 0), 17, 1.8, n, Q(4, 3), "y")
    nm.lathe("glow", CREAM, [(16, 3.3), (0.1, 5.3)], n)


# ================= lf-stall 燈會小攤 =================
def stall():
    # 木櫃台（正面暗紅板），四根深木柱，紅奶油條紋棚頂、前緣波浪邊，掛三顆小燈籠
    if nm.LOW:
        field(rbox((0, 30, 8), (58, 30, 26), 6.0), (-60, -2, -20), (60, 62, 36), 1.2, 60, ("paint", DRED))
    else:
        field(rbox((0, 30, 8), (58, 30, 26), 6.0), (-60, -2, -20), (60, 62, 36), 1.2, 500, [("paint", WOOD), ("paint", DRED)],
              [((0, 0, 30), (0, 0, 1))], lambda C: ((C[:, 2] > 30) & (C[:, 1] > 8) & (C[:, 1] < 52)).astype(int))
    for sx in (-1, 1):
        for z in (-26, 34):
            tube("paint", DWOOD, line((sx * 56, 0, z), (sx * 56, 128, z), 2), 3.4, Q(8, 5), (1, 0, 0), caps=False)

    if not nm.LOW:
        def canopy(P):
            x, y, z = P[:, 0], P[:, 1], P[:, 2]
            ys = 140 - 0.32 * z - 0.002 * x * x
            d = (np.abs(y - ys) - 3.0) * 0.9
            edge = 46 - 5 * (0.5 + 0.5 * np.cos(TAU * x / 22.0))
            d = smax(d, z - edge, 2.0)
            d = smax(d, -36 - z, 2.0)
            return smax(d, np.abs(x) - 66, 2.0)
        sw = 132 / Q(8, 4)
        cuts = [((-66 + i * sw, 0, 0), (1, 0, 0)) for i in range(1, Q(8, 4))]
        pick = lambda C: (np.floor((C[:, 0] + 66) / sw).astype(int) % 2)
        field(canopy, (-68, 118, -38), (68, 156, 48), 1.0, Q(900, 150), [("paint", RED), ("paint", CREAM)], cuts, pick)
    else:
        # 手機版的條紋棚頂改用參數曲面（同樣的形狀，省面）
        ys = lambda x, z: 140 - 0.32 * z - 0.002 * x * x
        edge = lambda x: 46 - 5 * (0.5 + 0.5 * math.cos(TAU * x / 22.0))
        for k in range(4):
            x0, x1 = -66 + 33 * k, -33 + 33 * k

            def pt(u, v, dy, x0=x0, x1=x1):
                x = x0 + (x1 - x0) * u
                z = -36 + (edge(x) + 36) * v
                return V3((x, ys(x, z) + dy, z))
            eds = ("v0", "v1") + (("u0",) if k == 0 else ()) + (("u1",) if k == 3 else ())
            slab_sheet((RED, CREAM)[k % 2], lambda u, v, pt=pt: pt(u, v, 3.0), lambda u, v, pt=pt: pt(u, v, -3.0), 3, 2, 1, 1, edges=eds)
    for i, x in enumerate((-40, 0, 40)):
        top = 140 - 0.32 * 40 - 0.002 * x * x - 2
        lantern((x, top - 16, 40), (8, 7.5), (GOLD, PINK, ORANGE)[i], cord=top)
    # 櫃台上擺兩顆圓燈籠（商品）
    lantern((-26, 74, 10), (12, 11), RED, ribs=False)
    lantern((18, 70, 14), (9, 8), PINK, ribs=False)


# ================= lf-drum 大鼓 =================
def flat_disc(color, cen, r, sz, n, rings=3):
    """朝 ±z 的平圓片（鼓面），法線一律朝外，邊緣平順。"""
    cen = V3(cen)
    Vs, Ns, Fs = [cen], [V3((0, 0, sz))], []
    for i in range(1, rings + 1):
        for j in range(n):
            a = TAU * j / n
            Vs.append(cen + V3((math.cos(a) * r * i / rings, math.sin(a) * r * i / rings, 0)))
            Ns.append(V3((0, 0, sz)))
    Fs += [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)]
    for i in range(rings - 1):
        a, b = 1 + i * n, 1 + (i + 1) * n
        for j in range(n):
            jn = (j + 1) % n
            Fs += [(a + j, b + j, b + jn), (a + j, b + jn, a + jn)]
    emit("paint", color, Vs, Ns, Fs)


def drum():
    yc = 70.0

    def barrel(P):
        x, y, z = P[:, 0], P[:, 1] - yc, P[:, 2]
        r = 44 + 7 * (1 - np.clip((z / 26) ** 2, 0, 1))
        return extrude(np.hypot(x, y) - r, z, 0.0, 26.0, 5.0)
    field(barrel, (-54, yc - 54, -28), (54, yc + 54, 28), 1.2, Q(340, 70), ("paint", RED))
    for sz in (-1, 1):
        flat_disc(CREAM, (0, yc, sz * 26.4), 41, sz, Q(32, 12), Q(3, 1))
        # 鼓面中央三片圓潤的金色花瓣（不是單一圓心）
        for k in range(3):
            a = TAU * k / 3 + math.pi / 2
            ball("paint", GOLD, (math.cos(a) * 8, yc + math.sin(a) * 8, sz * 27.0), (7.5, 7.5, 1.0), Q(12, 6), Q(4, 2),
                 R=nm.basis((0, 0, sz), (math.cos(a), math.sin(a), 0)))
        for k in range(Q(4, 0)):
            a = TAU * k / 4 + TAU / 8
            ball("paint", GOLD, (math.cos(a) * 46, yc + math.sin(a) * 46, sz * 23.5), 2.6, 6, 3)
    for sx in (-1, 1):
        x = sx * 60
        for z in (-28, 28):
            tube("paint", WOOD, line((x, 1.4, z), (x, 100, 0), 2), 4.2, Q(8, 4), (1, 0, 0), caps=False)
        tube("paint", WOOD, line((x, 26, -22), (x, 26, 22), 2), 3.2, Q(6, 4), (0, 1, 0), caps=not nm.LOW)
        if not nm.LOW:
            ball("paint", GOLD, (sx * 55, yc, 0), (5, 6, 6), 8, 5)
    tube("paint", WOOD, line((-60, 8, -26), (60, 8, -26), 2), 3.2, Q(6, 4), (0, 1, 0), caps=not nm.LOW)


# ================= 樹、灌木 =================
def tree_a():
    """圓胖松樹：微彎的樹幹，三層圓潤的針葉團平滑地連在一起，掛兩顆小燈籠。"""
    tube("paint", WOOD, bez([(0, 0.8, 0), (4, 30, 0), (-4, 60, 0), (0, 90, 0)], Q(6, 3)), np.linspace(13, 8, Q(6, 3)), Q(10, 6), (0, 0, 1), caps=False)
    parts = [ellipsoid((0, 86, 0), (72, 26, 62)), ellipsoid((4, 122, 4), (54, 24, 48)), ellipsoid((-2, 154, 0), (36, 22, 32)), ellipsoid((0, 174, 0), (17, 16, 16))]
    f = union(parts, 14.0)
    field(f, (-76, 56, -66), (76, 192, 66), 1.4, Q(1000, 150), ("paint", LEAF))
    if not nm.LOW:
        for x, z in ((-50, 30), (44, 34)):
            lantern((x, 56, z), (7, 6.5), RED, cord=80, ribs=False)


def tree_b():
    """桃紅花樹：彎彎的深木樹幹分兩枝，上面一大團圓胖的桃紅花冠，點幾朵白花。"""
    tube("paint", DWOOD, bez([(0, 0.8, 0), (-6, 34, 0), (10, 60, 0), (4, 90, 0)], Q(6, 3)), np.linspace(11, 7, Q(6, 3)), Q(8, 5), (0, 0, 1), caps=False)
    tube("paint", DWOOD, bez([(4, 62, 0), (20, 72, 4), (30, 86, 6), (36, 100, 6)], Q(4, 2)), np.linspace(6, 4, Q(4, 2)), Q(6, 4), (0, 0, 1))
    parts = [ellipsoid((0, 120, 0), (52, 38, 46)), ellipsoid((-38, 110, 8), (30, 26, 28)), ellipsoid((36, 112, -6), (32, 28, 30)), ellipsoid((6, 146, -2), (34, 24, 30))]
    f = union(parts, 12.0)
    field(f, (-72, 76, -52), (72, 172, 52), 1.3, Q(1000, 160), ("paint", PINK))
    if not nm.LOW:
        for p in onsurf(f, [(-40, 130, 40), (20, 150, 34), (48, 118, 30), (-10, 104, 50), (-56, 112, 20), (0, 168, 10), (30, 96, 40)], 0.0):
            ball("paint", WHITE, p, 4.2, 8, 4)


def bush():
    parts = [ellipsoid((0, 26, 0), (34, 26, 30)), ellipsoid((-26, 20, 4), (22, 19, 22)), ellipsoid((26, 20, -2), (22, 18, 22)), ellipsoid((4, 42, -2), (20, 16, 18))]
    f = lambda P: smax(union(parts, 8.0)(P), -P[:, 1], 2.0)
    field(f, (-50, -2, -34), (50, 60, 34), 1.0, Q(600, 120), ("paint", LEAF))
    if not nm.LOW:
        for p in onsurf(f, [(-20, 40, 30), (14, 52, 22), (32, 30, 26), (-38, 22, 22), (0, 30, 36)], 0.0):
            ball("paint", PINK, p, 3.6, 8, 4)


# ================= lf-lamp 路燈籠柱、lf-wall 矮圍牆 =================
def lamp():
    field(rbox((0, 9, 0), (13, 9, 13), 4.0), (-15, -2, -15), (15, 20, 15), 0.8, Q(160, 30), ("paint", DWOOD))
    tube("paint", DRED, line((0, 16, 0), (0, 72, 0), 2), 4.5, Q(10, 6), (1, 0, 0), caps=False)
    ball("glow", RED, (0, 84, 0), (15, 13, 15), Q(14, 8), Q(8, 4))
    ball("paint", GOLD, (0, 72.5, 0), (9, 3.5, 9), Q(12, 6), Q(5, 3))
    ball("paint", GOLD, (0, 97, 0), (11, 4, 11), Q(12, 6), Q(5, 3))
    ball("paint", GOLD, (0, 103, 0), (3.4, 3.4, 3.4), 8, 4)
    if not nm.LOW:
        for k in range(4):
            a = TAU * k / 4 + TAU / 8
            pts = [(math.cos(a) * 15.4 * math.sin(t), 84 + 13.4 * math.cos(t), math.sin(a) * 15.4 * math.sin(t)) for t in np.linspace(0.5, math.pi - 0.5, 6)]
            tube("paint", DRED, pts, 0.9, 5, (0, 1, 0))


def wall():
    body = lambda P: np.maximum(extrude(rbox2(P[:, 2], P[:, 1], 0, 31, 10, 31, 4), P[:, 0], 0.0, 200.0, 1.0), np.abs(P[:, 0]) - 60)
    if nm.LOW:
        field(body, (-61, -2, -12), (61, 64, 12), 1.0, 40, ("paint", CREAM))
    else:
        field(body, (-61, -2, -12), (61, 64, 12), 1.0, 200, [("paint", DRED), ("paint", CREAM)], [((0, 12, 0), (0, 1, 0))], lambda C: (C[:, 1] > 12).astype(int))
    roof(0, 60, 0, 60, 18, 9, DRED, "high", 0.0, th=4.0, pitch=Q(20.0, 30.0), amp=1.8, flat_ends=True, ridge_r=3.4, nb=Q(3, 2))


# ================= lf-hill 遠景圓山 =================
def hill():
    """面數很少的參數曲面：寬扁圓山，深藍與靛青的大色帶，坡上點點金色燈火；沒有底。"""
    Rx, Rz, seg = 350.0, 120.0, 20
    prof = [(1.0, 0), (0.96, 60), (0.86, 130), (0.7, 196), (0.48, 252), (0.24, 288), (0.0, 300)]
    cols = [NAVY, NAVY, NAVY, INDIGO, INDIGO, INDIGO]
    wob = lambda th: 1 + 0.05 * math.cos(4 * th) + 0.03 * math.cos(6 * th)

    def pt(s, y, th):
        return V3((s * Rx * wob(th) * math.cos(th), y, s * Rz * wob(th) * math.sin(th)))
    for i in range(len(prof) - 1):
        Vs, Ns, Fs = [], [], []
        for idx in (i, i + 1):
            s, y = prof[idx]
            for j in range(seg):
                th = TAU * j / seg
                p = pt(s, y, th)
                i0, i1 = max(idx - 1, 0), min(idx + 1, len(prof) - 1)
                dy = pt(prof[i1][0], prof[i1][1], th) - pt(prof[i0][0], prof[i0][1], th)
                dth = pt(max(s, 0.05), y, th + 0.01) - pt(max(s, 0.05), y, th - 0.01)
                n = unit(np.cross(dth, dy))
                if n[1] < -0.2 or (s > 0.2 and n @ V3((math.cos(th), 0, math.sin(th))) < 0):
                    n = -n
                Vs.append(p)
                Ns.append(V3((0, 1, 0)) if s == 0.0 else n)
        for j in range(seg):
            jn = (j + 1) % seg
            Fs += [(j, jn, seg + jn), (j, seg + jn, seg + j)]
        emit("paint", cols[i], Vs, Ns, Fs)
    # 坡上的燈火：小小的金色光點，散在正面
    rng = np.random.default_rng(7)
    for k in range(12):
        th = math.radians(20 + 140 * rng.random())
        lv = 0.08 + 0.75 * rng.random()
        ii = lv * (len(prof) - 1)
        i0 = int(ii)
        f = ii - i0
        s = prof[i0][0] * (1 - f) + prof[i0 + 1][0] * f
        y = prof[i0][1] * (1 - f) + prof[i0 + 1][1] * f
        p = pt(s, y, th) * V3((1, 1, 1)) + V3((math.cos(th), 0.25, math.sin(th))) * 2
        ball("glow", GOLD, p, (7, 6, 7), 4, 2)


BUILDS = {
    "lf-sign": sign,
    "lf-arch": arch,
    "lf-house-a": house_a,
    "lf-house-b": house_b,
    "lf-house-c": house_c,
    "lf-temple": temple,
    "lf-pagoda": pagoda,
    "lf-beast-rabbit": beast_rabbit,
    "lf-beast-fish": beast_fish,
    "lf-beast-dragon": beast_dragon,
    "lf-lantern-big": lantern_big,
    "lf-lantern-string": lantern_string,
    "lf-lotus": lotus,
    "lf-sky": sky,
    "lf-stall": stall,
    "lf-drum": drum,
    "lf-tree-a": tree_a,
    "lf-tree-b": tree_b,
    "lf-bush": bush,
    "lf-lamp": lamp,
    "lf-wall": wall,
    "lf-hill": hill,
}
# 遠景只有一個版本：-low 就是同一個
SAME_LOW = ("lf-hill",)
REACH = {"lf-sign": 22.0, "lf-arch": 18.0, "lf-temple": 16.0, "lf-pagoda": 16.0, "lf-hill": 30.0, "lf-beast-dragon": 14.0,
         "lf-lamp": 5.0, "lf-sky": 5.0, "lf-lantern-string": 5.0, "lf-lotus": 6.0, "lf-bush": 6.0, "lf-wall": 6.0}
# 不做去隱藏面的（沒有底、本來就很省的遠景；兩端要接續的燈籠串）
NO_CULL = ("lf-hill", "lf-lantern-string")


def glow_shade(base):
    """發光的燈體不要整塊死板的純色：大面積的燈體依法線與高度做明暗漸層（只調亮度，色相不變）。
    回傳 bake 之後 glow 頂點的亮度倍率（順序和 PARTS 裡 glow 零件的順序一致）。"""
    L = unit(V3((0.35, 0.75, 0.55)))
    ks = []
    for key, color, Vs, Ns, Fs in nm.PARTS:
        if key != "glow":
            continue
        k = np.ones(len(Vs))
        if len(Vs) > 40:
            y0, y1 = Vs[:, 1].min(), Vs[:, 1].max()
            t = (Vs[:, 1] - y0) / max(y1 - y0, 1e-6)
            lit = 0.5 + 0.5 * (Ns @ L)
            if base == "lf-sky" and color == ORANGE:
                k = 0.74 + 0.16 * t + 0.1 * lit  # 上淺下深
            elif base == "lf-beast-dragon" and color == TEAL and Vs[:, 1].mean() > 180 and Vs[:, 2].mean() > 40:
                k = 0.94 + 0.06 * lit  # 龍的鼻頭：比臉亮一階，臉才有前後
            else:
                band = 1 - (2 * t - 1) ** 2
                k = 0.72 + 0.16 * lit + 0.12 * band
        ks.append(k)
    return np.concatenate(ks) if ks else None


def main():
    """精細版寫到 -- 後面的 <場景>.scene.json，-low 版寫到 <場景>.low.json（forge.js 打包成 festival-low.bin）。"""
    out_path = sys.argv[sys.argv.index("--") + 1]
    low_path = out_path.replace(".scene.json", ".low.json")
    only = [n for n in os.environ.get("KART_ONLY", "").split(",") if n]
    meshes, lows = {}, {}
    for base, build in BUILDS.items():
        data = None
        for name in (base, base + "-low"):
            if only and name not in only:
                continue
            nm.LOW = name.endswith("-low")
            if not (nm.LOW and base in SAME_LOW and data is not None):
                c.reset()
                nm.PARTS.clear()
                if base in SAME_LOW:
                    nm.LOW = False
                build()
                if base not in NO_CULL:
                    nm.cull_hidden()
                shade = glow_shade(base)
                data = nm.bake(REACH.get(base, 12.0))
                if shade is not None and "glow" in data:
                    col = np.asarray(data["glow"]["col"], float).reshape(-1, 3)
                    data["glow"]["col"] = np.clip(np.round(col * shade[:, None]), 0, 255).astype(int).ravel().tolist()
            tris = 0
            allp = []
            for key, d in data.items():
                (lows if name.endswith("-low") else meshes)[f"{name}|{key}"] = d
                tris += len(d["index"]) // 3
                allp.append(np.asarray(d["pos"]).reshape(-1, 3))
            P = np.concatenate(allp)
            lo, hi = P.min(0), P.max(0)
            print(f"面數 {name} {tris}  範圍 x {lo[0]:.1f}～{hi[0]:.1f}  y {lo[1]:.1f}～{hi[1]:.1f}  z {lo[2]:.1f}～{hi[2]:.1f}", flush=True)
    c.save(out_path, meshes)
    if lows:
        c.save(low_path, lows)


main()
