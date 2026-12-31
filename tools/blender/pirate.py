"""熱鬧的海盜港：海灣環道的跨路大招牌、船舵拱門、海盜船、港口小屋、燈塔與碼頭小物，打包成 models/pirate.bin。

風格和巨人的夜市是同一款遊戲（docs/CARTOON-STYLE.md）：又大又圓的玩具感、乾淨的大色塊、大圓角、平滑法線，
縮到很小也認得出輪廓；這張是晴朗的白天，顏色明亮清爽。全部原創：海盜旗是戴眼罩的章魚，不用骷髏頭。
船、燈塔、房子本來就大，做成圓胖的卡通比例就好，不把日常物品放大成巨物（那是夜市的特色）。

雕塑工具（隱函數、surface nets、減面、經緯球、烘遮蔽、去隱藏面）直接借用 nightmarket.py：
讀進它的程式碼但不執行它最後的 main()，所以夜市的模型完全不受影響。

座標和遊戲一樣（y 向上），單位是世界單位（車長約 45；這張路寬 510、半寬 255），正面朝 +z、x 是寬，原點在底部中央；例外：
- pr-sign：原點在路面中央、高度 0，沿 x 橫跨；桅杆柱子內側離中央 315（內側淨寬 630），牌面下緣 y≥160，柱腳到 y=-40
- pr-wheel-arch：原點在路面中央、高度 0；粗繩內緣半寬 300，內高約 300，腳到 y=-30，沿 z 厚約 40
- pr-ship：原點在水線，船頭朝 +x；水面下看不到的船底去掉
- pr-fish：原點在身體中心，頭朝 +x；全身白色 paint，遊戲端用 instanceColor 染兩種顏色（深藍的眼珠染了也還是深色）

零件（名稱｜大小｜面數上限：精細／手機）：
- pr-sign 跨路大招牌（木板招牌、一圈粗繩、兩個船錨、「海盜港」黃色圓胖立體字、兩根桅杆當柱子）｜寬約 720、高約 400｜20,000／2,400
- pr-wheel-arch 船舵拱門（扭紋粗繩拱、頂上一個大船舵、兩個木樁腳墩）｜寬約 712｜6,000／800
- pr-ship 海盜船（圓胖船身、三面鼓起的紅白條紋帆、章魚旗）｜長約 460、高約 420｜14,000／1,400
- pr-house-a 倒扣船身屋頂的小屋（沙色屋身、木船屋頂加龍骨、舷窗、門上魚圖案的圓牌）｜寬約 164、高約 170｜5,000／650
- pr-house-b 兩層的歪歪高屋（白屋身、珊瑚紅圓弧瓦簷尖屋頂、桅杆煙囪加瞭望籃、船錨圖案牌）｜寬約 136、高約 228｜同上
- pr-house-c 矮胖的酒館倉庫（黃屋身、海藍圓弧瓦簷圓拱屋頂、十字窗格大圓窗、貝殼圖案圓牌、歪煙囪）｜寬約 172、高約 213（含白煙）｜同上
- pr-tower 紅白條紋圓胖燈塔（燈室發光）｜寬約 150、高約 420｜6,000／800
- pr-chest 打開的藏寶箱（滿出來的金幣、圓潤的寶石、一串珍珠）｜寬約 130、高約 110｜5,000／650
- pr-barrels 一堆木桶與木箱｜寬約 120、高約 90｜2,500／350
- pr-crane 碼頭木吊臂（吊著一網貨物）｜高約 260｜5,000／650
- pr-dock 木棧道一段（寬 120、長 120，面高 y=0，樁腳到 y=-60，沿 z 接續排）｜900／180
- pr-palm 圓胖彎彎的椰子樹｜高約 190｜1,800／280
- pr-bush 圓球灌木加小花｜寬約 50｜900／180
- pr-lamp 木樁掛圓燈籠的路燈（燈籠發光）｜高約 90｜900／180
- pr-boat 小划艇｜長約 90｜900／180
- pr-buoy 紅白浮標（頂上一顆發光黃燈）｜高約 50｜900／180
- pr-fish 大眼圓胖魚｜長約 60｜900／180
- pr-isle 遠景小島（綠丘加兩棵椰子樹剪影）｜寬約 500、高約 200｜400，-low 就是同一個
名稱加 -low 的是手機版，只放在 <場景>.low.json（forge.js 打包成 pirate-low.bin），主檔只放精細版。

材質鍵只用兩種：paint（一般上色，顏色在頂點色，烘了淡淡的遮蔽）與 glow（自體發光，不烘遮蔽）。
顏色只有海藍 0x1e8fe0、深藍 0x123a7a、青綠 0x2fd0c0、珊瑚紅 0xff5a4d、黃 0xffd23a、白、沙 0xf6d99a、木色 0xc98345、深木 0x6e4226、葉綠 0x3fbf5a。

試做只建幾個：KART_ONLY=pr-ship,pr-ship-low 再直接用 Blender 跑這支（輸出到命令列 -- 後面第一個參數）。
"""
import math
import os
import sys
import types

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as c  # noqa: E402

# 借用夜市的雕塑工具：去掉最後一行 main()，夜市的輸出不會被執行到
_NM_FILE = os.path.join(HERE, "nightmarket.py")
_src = open(_NM_FILE, encoding="utf-8").read()
_src = _src[:_src.rindex("\nmain()")]
nm = types.ModuleType("nm_tools")
nm.__file__ = _NM_FILE
exec(compile(_src, _NM_FILE, "exec"), nm.__dict__)

field, ball, sheet, sdisc, emit, pipe = nm.field, nm.ball, nm.sheet, nm.sdisc, nm.emit, nm.pipe
extrude, rbox2, poly2, seg2, smin, smax = nm.extrude, nm.rbox2, nm.poly2, nm.seg2, nm.smin, nm.smax
rbox, ellipsoid, sphere, cone, torus, union, revolve = nm.rbox, nm.ellipsoid, nm.sphere, nm.cone, nm.torus, nm.union, nm.revolve
basis, local, lbox, yaw, V3, grad = nm.basis, nm.local, nm.lbox, nm.yaw, nm.V3, nm.grad
TAU = math.tau

# 調色盤（只有這些）
SEA = 0x1E8FE0
NAVY = 0x123A7A
TEAL = 0x2FD0C0
CORAL = 0xFF5A4D
YELLOW = 0xFFD23A
WHITE = 0xFFFFFF
SAND = 0xF6D99A
WOOD = 0xC98345
DARK = 0x6E4226
LEAF = 0x3FBF5A
PALETTE = (SEA, NAVY, TEAL, CORAL, YELLOW, WHITE, SAND, WOOD, DARK, LEAF)


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if nm.LOW else hi


# ================= 共用小工具 =================
def tube(key, color, path, r, n=None, up=(0, 0, 1), twist=0.0, amp=0.0, strands=3, closed=False, caps=True):
    """沿著密集的路徑點掃出圓管（粗繩、桅杆、樁腳），法線用網格算出（平滑）；
    twist>0 時加上扭紋（每 twist 長度轉一圈，strands 股），兩端是圓圓的帽子。up 是管子斷面的參考方向。"""
    n = n or Q(12, 6)
    path = np.asarray(path, float)
    if closed:
        T = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    else:
        T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    up = V3(up)
    Nn = np.cross(T, up)
    bad = np.linalg.norm(Nn, axis=1) < 1e-6
    Nn[bad] = np.cross(T[bad], V3((1, 0, 0)))
    Nn /= np.linalg.norm(Nn, axis=1)[:, None]
    B = np.cross(Nn, T)
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    if closed:
        L = s[-1] + np.linalg.norm(path[0] - path[-1])
        if twist > 0:
            twist = L / max(1, round(L / twist))
    ang = TAU * np.arange(n) / n
    rad = np.full(len(path), r) if np.isscalar(r) else np.asarray(r, float)
    m = len(path)
    k = np.ones((m, n))
    if twist > 0 and amp > 0:
        k = 1 + amp * np.cos(strands * ang[None, :] - TAU * s[:, None] / twist)
    dirs = np.cos(ang)[None, :, None] * Nn[:, None, :] + np.sin(ang)[None, :, None] * B[:, None, :]
    P = path[:, None, :] + dirs * (rad[:, None] * k)[:, :, None]
    # 法線：沿管子與沿圓周兩個方向的差分取外積
    if closed:
        dU = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    else:
        dU = np.gradient(P, axis=0)
    dV = np.roll(P, -1, 1) - np.roll(P, 1, 1)
    N = np.cross(dV, dU)
    N *= np.sign((N * dirs).sum(2))[:, :, None]
    N /= np.maximum(np.linalg.norm(N, axis=2), 1e-9)[:, :, None]
    Vs, Ns = list(P.reshape(-1, 3)), list(N.reshape(-1, 3))
    Fs = []
    for i in range(m if closed else m - 1):
        i2 = (i + 1) % m
        for j in range(n):
            jn = (j + 1) % n
            a, b, cc, d = i * n + j, i * n + jn, i2 * n + jn, i2 * n + j
            Fs += [(a, b, cc), (a, cc, d)]
    if not closed and caps:
        for end, sgn in ((0, -1.0), (m - 1, 1.0)):
            ring = end * n
            prev = list(range(ring, ring + n))
            K = Q(3, 1)
            rr = rad[end]
            for q in range(1, K + 1):
                ph = math.pi / 2 * q / (K + 0.0)
                if q == K:
                    tip = len(Vs)
                    Vs.append(path[end] + T[end] * sgn * rr)
                    Ns.append(T[end] * sgn)
                    for j in range(n):
                        Fs.append((prev[j], prev[(j + 1) % n], tip))
                    break
                cur = []
                for j in range(n):
                    o = dirs[end, j]
                    cur.append(len(Vs))
                    Vs.append(path[end] + o * rr * math.cos(ph) + T[end] * sgn * rr * math.sin(ph))
                    Ns.append(o * math.cos(ph) + T[end] * sgn * math.sin(ph))
                for j in range(n):
                    jn = (j + 1) % n
                    Fs += [(prev[j], prev[jn], cur[jn]), (prev[j], cur[jn], cur[j])]
                prev = cur
    Ns = np.asarray(Ns, float)
    Ns /= np.maximum(np.linalg.norm(Ns, axis=1), 1e-9)[:, None]
    emit(key, color, Vs, Ns, Fs)


def line(a, b, m):
    a, b = V3(a), V3(b)
    return [a + (b - a) * i / (m - 1) for i in range(m)]


def arc_pts(cen, R, a0, a1, m, plane="xy"):
    cen = V3(cen)
    out = []
    for i in range(m):
        a = a0 + (a1 - a0) * i / (m - 1)
        if plane == "xy":
            out.append(cen + V3((math.cos(a) * R, math.sin(a) * R, 0)))
        else:
            out.append(cen + V3((math.cos(a) * R, 0, math.sin(a) * R)))
    return out


def rrect_path(cx, cy, z, hw, hh, rr, m):
    """圓角長方形的周長（x、y 平面），逆時針、均勻取 m 點。"""
    a, b = hw - rr, hh - rr
    per = 4 * a + 4 * b + TAU * rr
    out = []
    for i in range(m):
        t = per * i / m
        # 依序：右邊、右上角、上邊、左上角、左邊、左下角、下邊、右下角
        segs = [("l", (hw, -b), (hw, b)), ("c", (a, b), 0.0), ("l", (a, hh), (-a, hh)), ("c", (-a, b), 0.5),
                ("l", (-hw, b), (-hw, -b)), ("c", (-a, -b), 1.0), ("l", (-a, -hh), (a, -hh)), ("c", (a, -b), 1.5)]
        for kind, p, q in segs:
            L = (abs(p[0] - q[0]) + abs(p[1] - q[1])) if kind == "l" else math.pi / 2 * rr
            if t <= L or (kind, p) == segs[-1][:2]:
                if kind == "l":
                    f = t / L if L else 0
                    x, y = p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f
                else:
                    ang = math.pi * (q + 0.5 * t / (math.pi / 2 * rr))
                    x, y = p[0] + math.cos(ang) * rr, p[1] + math.sin(ang) * rr
                break
            t -= L
        out.append((cx + x, cy + y, z))
    return out


def anchor2(x, y, s=1.0):
    """船錨的平面外形（中心在 0，高約 70×s）：上面一個圈、一根橫桿、一根直桿、下面圓圓的兩臂，臂尖是圓球。"""
    x, y = x / s, y / s
    ringd = np.abs(np.hypot(x, y - 27) - 7.0) - 3.4
    stock = seg2(x, y, -15, 15, 15, 15) - 3.8
    shank = seg2(x, y, 0, 21, 0, -24) - 4.4
    arm = np.maximum(np.abs(np.hypot(x, y - 4) - 26) - 4.2, y + 4 - 6)
    tips = np.minimum(np.hypot(x - 21.5, y + 10.5) - 6.5, np.hypot(x + 21.5, y + 10.5) - 6.5)
    d = smin(smin(smin(ringd, stock, 1.5), shank, 2.0), smin(arm, tips, 2.0), 2.0)
    return d * s


def fish2(x, y, s=1.0):
    """魚的圖案（頭朝 +x，長約 40×s）：圓胖身體、圓圓的尾巴、眼睛挖空。"""
    x, y = x / s, y / s
    body = (np.hypot(x / 15.0, y / 10.0) - 1) * 10.0
    tail = poly2(x, y, [(-11, 0), (-23, 10), (-23, -10)]) - 2.5
    d = smin(body, tail, 3.0)
    eye = np.hypot(x - 7, y - 2.5) - 2.6
    return np.maximum(d, -eye) * s


def shell2(x, y, s=1.0):
    """扇貝的圖案（高約 34×s）：五條放射的胖肋骨融成扇形，下面一個小底座。"""
    x, y = x / s, y / s
    d = None
    for k in range(5):
        a = math.radians(30 + 30 * k)
        e = seg2(x, y, 0, -10, math.cos(a) * 15, -10 + math.sin(a) * 19) - 4.4
        d = e if d is None else smin(d, e, 1.2)
    base = rbox2(x, y, 0, -12, 6, 4, 2.5)
    return smin(d, base, 1.5) * s


def wheel2(x, y, R, rim, spokes, hub, handle=0.0, hr=0.0, rot=0.0):
    """船舵的平面外形：外圈、輻條、中心軸；handle>0 時輻條伸出外圈當把手（圓頭）；rot 是整個轉幾弧度。"""
    rr = np.hypot(x, y)
    ringd = np.abs(rr - R) - rim
    th = np.arctan2(y, x) - rot
    k = np.round(th / (TAU / spokes))
    a = th - k * TAU / spokes
    sx, sy = rr * np.cos(a), rr * np.sin(a)
    reach = R + handle if handle > 0 else R
    spoke = seg2(sx, sy, 0, 0, reach, 0) - rim * 0.7
    if handle > 0:
        knob = np.hypot(sx - reach, sy) - hr
        spoke = smin(spoke, knob, 2.0)
    hubd = rr - hub
    return smin(smin(ringd, spoke, 2.0), hubd, 3.0)


# ================= pr-sign 跨路大招牌 =================
SIGN = {"mast_x": 344.0, "mast_r": (22.0, 15.0), "foot": -40.0, "top": 372.0, "yc": 266.0, "hw": 272.0, "hh": 80.0, "rope": 12.0}
SIGN_TEXT = "海盜港"


def sign():
    S = SIGN
    yc, hw, hh = S["yc"], S["hw"], S["hh"]
    # 木板：圓角大木板，兩道橫向的木板縫（前後兩面都有），背面一樣乾淨
    def board(P):
        d2 = rbox2(P[:, 0], P[:, 1], 0, yc, hw - 4, hh - 4, 34)
        d = extrude(d2, P[:, 2], 0.0, 9.0, 5.0)
        for yg in (yc - hh / 3, yc + hh / 3):
            d = d + 1.6 * np.exp(-((P[:, 1] - yg) / 2.4) ** 2)
        return d
    field(board, (-hw - 2, yc - hh - 2, -11), (hw + 2, yc + hh + 2, 11), 1.3, Q(2200, 260), ("paint", WOOD))
    # 一圈扭紋粗繩繞著木板邊
    loop = rrect_path(0, yc, 0, hw - 4, hh - 4, 34, Q(180, 48))
    tube("paint", SAND, loop, S["rope"], Q(12, 6), (0, 0, 1), twist=Q(34, 0), amp=Q(0.13, 0), closed=True)
    # 「海盜港」：圓胖的筆畫立體字，黃色，後面墊一圈深藍粗描邊
    cell = 116.0
    segs = nm.glyph_segments(SIGN_TEXT, cell, 0.0, yc, 1.07)
    r = cell * 0.062
    d2 = nm.strokes2(segs, r, 1.8)
    tlo, thi = (-200, yc - cell / 2 - 10, 4), (200, yc + cell / 2 + 10, 22)
    letters = lambda P: extrude(d2(P[:, 0], P[:, 1]), P[:, 2], 14.0, 5.0, 4.6)
    field(letters, tlo, thi, 0.75, Q(5200, 520), ("paint", YELLOW))
    outline = lambda P: extrude(d2(P[:, 0], P[:, 1]) - 3.6, P[:, 2], 10.5, 3.0, 2.6)
    field(outline, tlo, thi, 0.85, Q(2200, 190), ("paint", NAVY))
    # 兩個深藍船錨夾著字
    for sx in (-1, 1):
        ax = sx * 228
        an = lambda P, ax=ax: extrude(anchor2(P[:, 0] - ax, P[:, 1] - yc, 0.95), P[:, 2], 10.5, 3.4, 3.0)
        field(an, (ax - 34, yc - 42, 5), (ax + 34, yc + 42, 16), 0.65, Q(800, 110), ("paint", NAVY))
    # 兩根桅杆當柱子：往上收細，頂上一圈瞭望小台與黃色圓球；木板用兩根短橫木接到桅杆
    mx, (rb, rt) = S["mast_x"], S["mast_r"]
    top = S["top"]
    for sx in (-1, 1):
        x = sx * mx
        parts = [cone((x, S["foot"] + rb, 0), (x, top, 0), rb, rt),
                 (revolve(lambda rr, y: rbox2(rr, y, 0, 0, 30, 7, 6.5), (x, top - 30, 0)), 5.0)]
        for yy in (yc - 38, yc + 38):
            parts.append((cone((x, yy, 0), (sx * (hw - 20), yy, 0), 9.0, 8.0), 6.0))

        def mast(P, parts=parts):
            d = parts[0](P)
            for g, k in parts[1:]:
                d = smin(d, g(P), k)
            return d
        xa, xb = sorted((x + sx * 34, sx * (hw - 26)))
        field(mast, (xa, S["foot"] - 2, -34), (xb, top + 18, 34), 1.4, Q(1700, 180), ("paint", DARK))
        ball("paint", YELLOW, (x, top + 14, 0), 15.0, Q(18, 8), Q(10, 5))
        # 桅杆上綁的粗繩（兩圈）
        for yy in (150.0, 110.0):
            tube("paint", SAND, arc_pts((x, yy, 0), rb - 0.5 - (yy - S["foot"]) / (top - S["foot"]) * (rb - rt) + 3, 0, TAU, Q(28, 10), "xz")[:-1],
                 5.0, Q(8, 5), (0, 1, 0), closed=True)
        # 往外飄的珊瑚紅小旗
        def flag(P, x=x, sx=sx):
            u = (P[:, 0] - x) * sx
            wave = 3.0 * np.sin(u / 10.0)
            d2 = rbox2(u, P[:, 1], 40, top - 52, 30, 19, 9)
            return extrude(d2, P[:, 2] - wave, 0.0, 2.6, 2.4)
        xa, xb = sorted((x + sx * 6, x + sx * 74))
        field(flag, (xa, top - 75, -9), (xb, top - 29, 9), 0.9, Q(420, 50), ("paint", CORAL))


# ================= pr-wheel-arch 船舵拱門 =================
ARCH = {"inner": 300.0, "rope": 19.0, "amp": 0.1, "foot": -30.0, "post_x": 330.0, "post_r": 29.0}


def wheel_arch():
    A = ARCH
    r = A["rope"]
    rm = A["inner"] + r * (1 + A["amp"])
    # 扭紋粗繩：左腳往上、半圓、右腳往下（腳插進木樁裡）
    path = line((-rm, -14, 0), (-rm, 0, 0), 3)[:-1] + arc_pts((0, 0, 0), rm, math.pi, 0, Q(124, 28)) + line((rm, 0, 0), (rm, -14, 0), 3)[1:]
    tube("paint", SAND, path, r, Q(12, 6), (0, 0, 1), twist=Q(46, 0), amp=Q(A["amp"], 0))
    # 兩個圓胖木樁腳墩（內側面也在半寬 300 外）
    px, pr = A["post_x"], A["post_r"]
    for sx in (-1, 1):
        x = sx * px
        post = revolve(lambda rr, y: smin(rbox2(rr, y, 0, 30, pr - 1.0, 30, 14), rbox2(rr, y, 0, 58, pr, 6, 5.5), 3.0), (x, A["foot"], 0))
        field(post, (x - pr - 4, A["foot"] - 2, -pr - 4), (x + pr + 4, A["foot"] + 68, pr + 4), 1.3, Q(480, 50), ("paint", DARK))
        ball("paint", YELLOW, (x, A["foot"] + 66, 0), (12, 7, 12), Q(14, 6), Q(5, 3))
    # 頂上的大船舵：木色外圈與八根把手，黃色中心軸
    wy = rm + r + 54  # 把手轉半格（沒有一根朝正下方），最低的把手也在拱門內緣之上
    R = 64.0
    wheel = lambda P: extrude(wheel2(P[:, 0], P[:, 1] - wy, R, 8.0, 8, 13.0, 22.0, 8.5, math.pi / 8), P[:, 2], 0.0, 7.0, 5.5)
    field(wheel, (-R - 36, wy - R - 36, -9), (R + 36, wy + R + 36, 9), 1.0, Q(1700, 200), ("paint", WOOD))
    hub_f = local(lambda q: rbox2(np.hypot(q[:, 0], q[:, 1]), q[:, 2], 0, 0, 17, 11, 8), (0, wy, 0), np.eye(3))
    field(hub_f, (-19, wy - 19, -13), (19, wy + 19, 13), 0.8, Q(300, 30), ("paint", YELLOW))


# ================= pr-ship 海盜船 =================
def hull_f():
    def deck(x):
        return 66 + 34 * (x / 190.0) ** 2
    outer0 = ellipsoid((0, 22, 0), (192, 102, 86))
    castle = rbox((-138, 104, 0), (56, 46, 70), 28.0)

    def f(P):
        y = P[:, 1]
        o = smax(outer0(P), y - deck(P[:, 0]), 10.0)
        o = smin(o, castle(P), 18.0)
        cav = smax(ellipsoid((0, 22, 0), (178, 90, 72))(P), 54 - y, 4.0)
        cav = smax(cav, -(castle(P) - 10), 6.0)
        o = smax(o, -cav, 4.0)
        return smax(o, -26 - y, 6.0)
    return f


def sail(cen, R, w2, h, B, th, n_str, colors):
    """鼓起來的帆：參數曲面做成有厚度的軟墊（前後兩面加圓圓的邊），下寬上窄、中間往本地 +z 鼓 B；
    沿寬度分成 n_str 條直條紋輪流上色。法線用差分算出，前後兩面與邊接起來都是平滑的。"""
    cen, R = V3(cen), np.asarray(R, float)

    def S(u, v):
        half = w2 * (1 - 0.14 * v)
        return V3((u * half, v * h, B * (1 - u * u) * math.sin(math.pi * v)))

    def frame(u, v):
        e = 1e-3
        su = S(min(u + e, 1), v) - S(max(u - e, -1), v)
        sv = S(u, min(v + e, 1)) - S(u, max(v - e, 0))
        n = np.cross(su, sv)
        return S(u, v), n / np.linalg.norm(n), su / np.linalg.norm(su), sv / np.linalg.norm(sv)
    nu, nv, K = Q(3, 1), Q(12, 4), Q(4, 1)
    for k in range(n_str):
        us = np.linspace(-1 + 2 * k / n_str, -1 + 2 * (k + 1) / n_str, nu + 1)
        vs = np.linspace(0, 1, nv + 1)
        Vs, Ns, Fs = [], [], []

        def grid(rows, cols, pts, nrm):
            base = len(Vs)
            Vs.extend(pts)
            Ns.extend(nrm)
            for a in range(rows - 1):
                for b in range(cols - 1):
                    i00, i01, i10, i11 = base + a * cols + b, base + a * cols + b + 1, base + (a + 1) * cols + b, base + (a + 1) * cols + b + 1
                    Fs.extend([(i00, i10, i11), (i00, i11, i01)])
        for side in (1, -1):
            pts, nrm = [], []
            for u in us:
                for v in vs:
                    p, n, _, _ = frame(u, v)
                    pts.append(cen + R @ (p + side * n * th))
                    nrm.append(R @ (side * n))
            grid(len(us), len(vs), pts, nrm)
        phis = np.linspace(0, math.pi, K + 1)
        edges = [(us, [1.0], 3), (us, [0.0], -3)]  # 上緣、下緣（往外的方向沿 ±sv）
        if k == 0:
            edges.append(([-1.0], vs, -2))
        if k == n_str - 1:
            edges.append(([1.0], vs, 2))
        for eu, ev, o in edges:
            pts, nrm = [], []
            along = [(u, v) for u in eu for v in ev]
            for u, v in along:
                p, n, su, sv = frame(u, v)
                out = {3: sv, -3: -sv, 2: su, -2: -su}[o]
                out = out - n * (out @ n)
                out /= np.linalg.norm(out)
                for ph in phis:
                    d = n * math.cos(ph) + out * math.sin(ph)
                    pts.append(cen + R @ (p + d * th))
                    nrm.append(R @ d)
            grid(len(along), len(phis), pts, nrm)
        emit("paint", colors[k % 2], Vs, Ns, Fs)


def ship():
    hf = hull_f()
    cuts = [((0, 36, 0), (0, 1, 0)), ((0, 46, 0), (0, 1, 0))]
    pick = lambda C: np.where(C[:, 1] < 36, 0, np.where(C[:, 1] < 46, 1, 2))
    field(hf, (-200, -28, -92), (200, 156, 92), Q(2.0, 1.3), Q(4600, 260), [("paint", DARK), ("paint", YELLOW), ("paint", WOOD)], cuts, pick)
    # 兩邊各一排黃框深藍玻璃的舷窗；船尾樓也有兩扇
    wins = [(x, 14.0) for x in (-110, -55, 0, 55, 110)] + [(-166, 108.0), (-138, 108.0), (-110, 108.0)]
    if nm.LOW:
        wins = [wins[1], wins[3], wins[6]]
    for sz in (-1, 1):
        for x, y in wins:
            p0 = (x, y, sz * 100.0)
            r = 12.0 if y < 50 else 9.0
            sdisc("paint", YELLOW, hf, p0, (0, 0, sz), r, 1.2, Q(18, 8), Q(2, 1))
            sdisc("paint", NAVY, hf, p0, (0, 0, sz), r * 0.66, 2.2, Q(16, 8), 1)
    # 三根桅杆、三面紅白直條紋的鼓帆（轉 35 度，正面與側面都看得到），上下兩根橫桁
    masts = [(-128, 140, 336, 58, 150), (22, 66, 410, 76, 188), (140, 74, 322, 58, 150)]  # (x, 底, 頂, 半寬, 帆高)
    R = yaw(math.radians(35))
    for mx, y0, y1, w2, h in masts:
        tube("paint", DARK, line((mx, y0 - 10, 0), (mx, y1, 0), 4), np.linspace(13.0, 9.0, 4), Q(12, 6), (1, 0, 0))
        ball("paint", YELLOW, (mx, y1 + 6, 0), 10.0, Q(12, 6), Q(6, 3))
        sb = y1 - (42 if mx == 22 else 20) - h
        cen = V3((mx, sb, 0))
        sail(cen, R, w2, h, 44.0, 3.6, 7, (WHITE, CORAL))
        for v in (sb, sb + h):
            half = w2 * (1 - 0.14 * (v - sb) / h) + 8
            a, b = cen + R @ V3((-half, v - sb, 0)), cen + R @ V3((half, v - sb, 0))
            tube("paint", DARK, line(a, b, Q(3, 2)), 6.5, Q(8, 5), (0, 1, 0))
    # 船首斜桅
    tube("paint", DARK, line((176, 92, 0), (250, 128, 0), 3), np.linspace(9, 5.5, 3), Q(10, 6), (0, 0, 1))
    # 主桅頂上的章魚旗：深藍旗面，白色戴眼罩的章魚（兩面都看得到）
    fy, fx0 = 394.0, 22.0

    def flag(P):
        u = fx0 - P[:, 0]
        wave = 2.5 * np.sin(u / 11.0) * np.clip(u / 20, 0, 1)
        d2 = rbox2(u, P[:, 1], 44, fy, 40, 25, 7)
        return extrude(d2, P[:, 2] - wave, 0.0, 2.0, 1.9)
    field(flag, (fx0 - 90, fy - 30, -7), (fx0 + 2, fy + 30, 7), 0.7, Q(600, 60), ("paint", NAVY))

    def octo2(x, y):
        head = (np.hypot(x / 13.0, (y - 4) / 11.5) - 1) * 11.5
        d = head
        for k, ex in enumerate((-10.5, -3.5, 3.5, 10.5)):
            curl = 3.0 if k % 2 else -3.0
            t = seg2(x, y, ex * 0.7, -2, ex + curl, -15) - 3.0
            d = smin(d, t, 2.5)
        patch = np.hypot(x + 4.6, y - 5.5) - 3.6
        strap = seg2(x, y, -12, 11, 9, 1) - 1.1
        eye = np.hypot(x - 4.6, y - 5.5) - 2.2
        return np.maximum(d, -np.minimum(np.minimum(patch, strap), eye))

    def emblem(P):
        u = fx0 - P[:, 0]
        wave = 2.5 * np.sin(u / 11.0) * np.clip(u / 20, 0, 1)
        return extrude(octo2(u - 46, P[:, 1] - fy), P[:, 2] - wave, 0.0, 2.8, 1.2)
    field(emblem, (fx0 - 66, fy - 22, -8), (fx0 - 26, fy + 20, 8), 0.45, Q(900, 90), ("paint", WHITE))


# ================= 港口小屋 =================
def window(f, p, normal, r, glass=TEAL, ring=WHITE):
    """貼在牆上的圓舷窗：粗圓框加玻璃，兩片都投影到牆面上（正圓、不會有稜角）。"""
    sdisc("paint", ring, f, p, normal, r, 1.4, Q(26, 10), Q(2, 1))
    sdisc("paint", glass, f, p, normal, r * 0.68, 2.6, Q(24, 10), Q(2, 1))


def door(x, y0, w, h, z, color, rr=None):
    rr = w if rr is None else rr
    d = lambda P: extrude(rbox2(P[:, 0], P[:, 1], x, y0 + h / 2, w, h / 2, rr), P[:, 2], z, 4.0, 3.2)
    field(d, (x - w - 2, y0 - 2, z - 6), (x + w + 2, y0 + h + 2, z + 6), 0.8, Q(240, 30), ("paint", color))
    ball("paint", YELLOW, (x + w * 0.55, y0 + h * 0.42, z + 4.2), 2.6, Q(8, 5), Q(4, 3)) if not nm.LOW else None


def wall_sign(f, p, r, icon, color_board, color_icon, z_face):
    """釘在正面牆上的圓牌（只用圖案、不寫字）：圓牌投影到牆面上，圖案浮在圓牌上。"""
    x, y, _ = p
    sdisc("paint", color_board, f, p, (0, 0, 1), r, 1.6, Q(28, 12), Q(2, 1))
    zf = z_face + 2.4
    ic = lambda P: extrude(icon(P[:, 0] - x, P[:, 1] - y), P[:, 2], zf, 1.8, 1.4)
    field(ic, (x - r, y - r, zf - 4), (x + r, y + r, zf + 4), 0.45, Q(360, 40), ("paint", color_icon))


def house_a():
    # 沙色胖屋身（下面寬一點），屋頂是倒扣的木船身：龍骨朝上
    walls = rbox((0, 56, 0), (52, 56, 44), 24.0)
    wf = lambda P: walls(P) - 3.0 * np.clip(1 - P[:, 1] / 60, 0, 1)
    field(wf, (-60, -2, -52), (60, 116, 52), 1.2, Q(800, 76), ("paint", SAND))
    # 倒扣的船：平面是兩頭尖的梭形，每個斷面是半個橢圓（船底朝上），船緣兩頭往下彎
    L, W, H, y0 = 74.0, 60.0, 54.0, 106.0

    def shape(x):
        t = np.clip(np.abs(x) / L, 0, 1)
        tb = t
        w = W * np.sqrt(np.clip(1 - tb ** 2.2, 0, 1)) + 4
        hh = H * (1 - 0.3 * tb * tb) + 4
        return w, hh, y0 - 8 * t * t

    def roof(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        w, hh, gun = shape(x)
        q = np.hypot(z / w, (y - gun) / hh)
        d = (q - 1) * np.minimum(w, hh) * 0.8
        d = smax(d, gun - y, 4.0)
        d = smax(d, np.abs(x) - L - 2, 5.0)
        # 一道道船板的縫
        return d + 0.8 * np.exp(-((((y - gun) % 13.0) - 6.5) / 1.3) ** 2) * (y > gun + 5)
    cuts = [((0, 114, 0), (0, 1, 0)), ((0, 123, 0), (0, 1, 0))]
    pick = lambda C: np.where(C[:, 1] < 114, 0, np.where(C[:, 1] < 123, 1, 2))
    field(roof, (-80, 90, -68), (80, 168, 68), 1.2, Q(1600, 170), [("paint", DARK), ("paint", CORAL), ("paint", WOOD)], cuts, pick)
    # 龍骨：沿屋脊一條深木粗條
    keel = []
    for xx in np.linspace(-L + 2, L - 2, Q(22, 7)):
        w, hh, gun = shape(np.array([xx]))
        keel.append((xx, float(gun[0] + hh[0]) - 0.5, 0))
    tube("paint", DARK, keel, 6.0, Q(10, 6), (0, 0, 1))
    # 正面：珊瑚紅圓頂門、兩扇舷窗、門上的魚圖案圓牌；側面一扇大舷窗
    door(-20, 0, 16, 60, 43.0, CORAL)
    for x, y, r in ((24, 64, 13.0), (24, 28, 9.5)) if not nm.LOW else ((26, 56, 13.0),):
        window(walls, (x, y, 48), (0, 0, 1), r)
    window(walls, (52, 58, 0), (1, 0, 0), 13.0)
    wall_sign(walls, (-20, 84, 48), 16.0, lambda a, b: fish2(a, b, 0.6), WHITE, SEA, 44.0)


def house_b():
    # 兩層的歪歪高屋：上層往右偏一點，白屋身
    lower = rbox((0, 46, 0), (60, 46, 52), 20.0)
    upper = rbox((5, 124, -2), (54, 38, 47), 18.0)
    wall = lambda P: smin(lower(P), upper(P), 14.0)
    field(wall, (-64, -2, -56), (64, 166, 56), 1.2, Q(820, 100), ("paint", WHITE))
    # 中間一圈深木腰帶
    belt = rbox((2, 90, -1), (60, 5, 52), 5.0)
    field(belt, (-64, 82, -56), (66, 98, 56), 1.0, Q(300, 40), ("paint", DARK))
    # 珊瑚紅尖屋頂：圓鼓鼓的光滑錐形，屋簷是一片片的大圓弧瓦，尖端收成一顆圓頭
    cx, yb, ya = 5.0, 154.0, 214.0

    def roof(P):
        q = P - V3((cx, 0, -2))
        rr = np.hypot(q[:, 0], q[:, 2])
        t = np.clip((P[:, 1] - yb) / (ya - yb), 0, 1)
        R = 72 * (1 - t) ** 0.8 + 3
        ang = np.arctan2(q[:, 0], q[:, 2])
        eave = yb - 7.0 * np.abs(np.cos(4 * ang)) ** 0.7  # 屋簷一片片圓弧（八片）
        d = smax(rr - R, eave - P[:, 1], 4.0)
        d = smax(d, P[:, 1] - ya, 8.0)
        return smin(d, sphere((cx, ya + 3, -2), 8.0)(P), 6.0)
    field(roof, (cx - 80, yb - 12, -84), (cx + 80, ya + 14, 80), 1.0, Q(1600, 170), ("paint", CORAL))
    # 桅杆煙囪：從屋頂側邊立起一根小桅杆，上面一個瞭望籃與黃色小旗
    mx, mz = cx - 36, -10.0
    tube("paint", DARK, line((mx, 150, mz), (mx, 222, mz), 4), 5.0, Q(8, 5), (1, 0, 0))
    nest = revolve(lambda rr, y: rbox2(rr, y, 0, 0, 12, 7, 5), (mx, 200, mz))
    field(nest, (mx - 14, 191, mz - 14), (mx + 14, 209, mz + 14), 0.7, Q(260, 30), ("paint", WOOD))
    flagf = lambda P: extrude(rbox2(P[:, 0], P[:, 1], mx - 15, 216, 13, 8, 5), P[:, 2] - mz, 0.0, 2.0, 1.8)
    field(flagf, (mx - 32, 206, mz - 5), (mx, 226, mz + 5), 0.6, Q(160, 24), ("paint", YELLOW))
    # 正面：深藍圓頂門、上層兩扇舷窗、下層一扇；腰帶上方的船錨圖案牌
    door(-26, 0, 16, 60, 51.0, NAVY)
    for x, y, r in ((28, 46, 12.0), (-16, 128, 11.0), (26, 128, 11.0)) if not nm.LOW else ((28, 46, 12.0), (5, 128, 12.0)):
        window(wall, (x, y, 56), (0, 0, 1), r)
    sg = lambda P: extrude(rbox2(P[:, 0], P[:, 1], 30, 92, 20, 15, 12), P[:, 2], 53.5, 3.0, 2.6)
    field(sg, (8, 75, 48), (52, 109, 59), 0.6, Q(300, 40), ("paint", SAND))
    an = lambda P: extrude(anchor2(P[:, 0] - 30, P[:, 1] - 92, 0.36), P[:, 2], 57.0, 1.6, 1.3)
    field(an, (14, 77, 53), (46, 107, 61), 0.4, Q(380, 40), ("paint", NAVY))


def house_c():
    # 矮胖的酒館倉庫：黃屋身，海藍圓拱屋頂（沿 x 的半圓筒，兩頭圓圓的，光滑面、屋簷是一片片的大圓弧瓦）
    walls = rbox((0, 52, 0), (80, 52, 56), 22.0)
    field(walls, (-84, -2, -60), (84, 108, 60), 1.2, Q(900, 100), ("paint", YELLOW))
    yb = 96.0

    def roof(P):
        x, y, z = P[:, 0], P[:, 1] - yb, P[:, 2]
        rr = np.hypot(y, z)
        ex = np.maximum(np.abs(x) - 55, 0) * (66.0 / 30.0)
        eave = -8.0 * np.abs(np.cos(math.pi * x / 24.5)) ** 0.7  # 屋簷一片片圓弧（每邊七片）
        return smax((np.hypot(ex, rr) - 66) * 0.75, eave - y, 4.0)
    field(roof, (-92, yb - 12, -74), (92, yb + 74, 74), 1.0, Q(1600, 170), ("paint", SEA))
    # 歪歪的短煙囪，冒一朵白煙
    ch = cone((48, 134, -18), (56, 176, -22), 11.0, 9.0)
    chf = lambda P: smin(ch(P), torus((56, 176, -22), 9.0, 3.5)(P), 3.0)
    field(chf, (32, 120, -36), (72, 184, -6), 0.9, Q(300, 40), ("paint", DARK))
    for p, rr in (((62, 194, -24), 9.0), ((72, 206, -26), 7.0)):
        ball("paint", WHITE, p, rr, Q(12, 6), Q(6, 3))
    # 正面：深木圓頂大門、十字窗格的大圓窗、門上的貝殼圓牌
    door(-34, 0, 18, 56, 55.0, DARK)
    p = (30, 48, 60)
    sdisc("paint", WHITE, walls, p, (0, 0, 1), 22.0, 1.4, Q(32, 12), Q(2, 1))
    sdisc("paint", TEAL, walls, p, (0, 0, 1), 16.5, 2.4, Q(30, 12), Q(2, 1))
    if not nm.LOW:
        cross = lambda P: extrude(np.minimum(rbox2(P[:, 0], P[:, 1], 30, 48, 16.5, 2.4, 2.3), rbox2(P[:, 0], P[:, 1], 30, 48, 2.4, 16.5, 2.3)), P[:, 2], 62.6, 1.6, 1.4)
        field(cross, (12, 30, 59), (48, 66, 66), 0.5, 220, ("paint", WHITE))
    board = lambda P: extrude(np.hypot(P[:, 0] + 34, P[:, 1] - 74) - 15, P[:, 2], 60.0, 3.0, 2.6)
    field(board, (-52, 56, 54), (-16, 92, 66), 0.7, Q(260, 30), ("paint", WHITE))
    sh = lambda P: extrude(shell2(P[:, 0] + 34, P[:, 1] - 75, 0.75), P[:, 2], 63.0, 1.8, 1.4)
    field(sh, (-52, 58, 59), (-16, 92, 67), 0.45, Q(340, 36), ("paint", CORAL))
    window(walls, (-82, 56, 0), (-1, 0, 0), 12.0)


# ================= pr-tower 燈塔 =================
def tower():
    # 沙色圓圓的石座
    base = revolve(lambda rr, y: rbox2(rr, y, 0, 13, 74, 15, 13))
    field(base, (-78, -2, -78), (78, 30, 78), 1.4, Q(650, 80), ("paint", SAND))
    # 紅白條紋的胖塔身：下面粗、往上收，中間微微鼓起
    y0, y1 = 22.0, 300.0

    def R(y):
        t = np.clip((y - y0) / (y1 - y0), 0, 1)
        return 60 - 20 * t + 5 * np.sin(math.pi * t)
    body = revolve(lambda rr, y: smax(rr - R(y), np.abs(y - (y0 + y1) / 2) - (y1 - y0) / 2, 12.0))
    bands = [y0 + (y1 - y0) * i / 5 for i in range(1, 5)]
    cuts = [((0, b, 0), (0, 1, 0)) for b in bands]
    pick = lambda C: np.searchsorted(bands, C[:, 1]) % 2
    field(body, (-68, y0 - 2, -68), (68, y1 + 2, 68), 1.4, Q(1400, 100), [("paint", CORAL), ("paint", WHITE)], cuts, pick)
    # 深藍的瞭望台與矮矮的圍牆
    deck = revolve(lambda rr, y: smin(rbox2(rr, y, 0, 296, 64, 7, 6), rbox2(rr, y, 58, 312, 5, 12, 4.8), 4.0))
    field(deck, (-68, 287, -68), (68, 326, 68), 1.1, Q(1000, 90), ("paint", NAVY))
    # 發光的燈室（黃）與四根深藍窗框
    lamp_room = revolve(lambda rr, y: rbox2(rr, y, 0, 334, 34, 28, 10))
    field(lamp_room, (-36, 304, -36), (36, 364, 36), 1.2, Q(500, 70), ("glow", YELLOW))
    for k in range(4 if not nm.LOW else 0):
        a = TAU * k / 4 + math.pi / 4
        tube("paint", NAVY, line((math.sin(a) * 34, 306, math.cos(a) * 34), (math.sin(a) * 34, 362, math.cos(a) * 34), 3), 3.2, 6, (0, 0, 1), caps=False)
    # 珊瑚紅圓頂與頂上的黃球
    dome = revolve(lambda rr, y: smax(np.hypot(rr / 44.0, (y - 360) / 40.0) * 40 - 40, 360 - y, 4.0))
    field(dome, (-46, 358, -46), (46, 402, 46), 1.1, Q(650, 80), ("paint", CORAL))
    ball("paint", YELLOW, (0, 408, 0), 10.0, Q(14, 6), Q(7, 3))
    # 正面的深藍圓頂門與兩扇小舷窗
    door(0, 18, 17, 54, 60.5, NAVY)
    for y, a in ((140, 0.5), (226, -0.45)):
        out = (math.sin(a), 0, math.cos(a))
        rr = float(R(y))
        window(body, (out[0] * rr, y, out[2] * rr), out, 11.0, NAVY, WHITE)


# ================= pr-chest 藏寶箱 =================
def chest():
    box = rbox((0, 25, 0), (58, 25, 36), 12.0)
    field(box, (-62, -2, -40), (62, 54, 40), 1.0, Q(700, 80), ("paint", WOOD))
    # 深木的箍與黃色的鎖頭
    bands = lambda P: smax(rbox((0, 25, 0), (60.5, 27, 38.5), 13.0)(P), np.abs(np.abs(P[:, 0]) - 34) - 6, 2.0)
    field(bands, (-64, -4, -42), (64, 56, 42), 0.9, Q(500, 60), ("paint", DARK))
    lock = rbox((0, 36, 37), (10, 12, 4), 3.8)
    field(lock, (-12, 22, 30), (12, 50, 44), 0.5, Q(160, 24), ("paint", YELLOW))
    # 往後翻開的圓蓋：關起來時是箱子上面的半圓筒，繞箱子後上緣的轉軸翻開 118 度，內側是深木
    h = V3((0, 50, -36))
    th = math.radians(-118)
    Rx = np.array([[1, 0, 0], [0, math.cos(th), -math.sin(th)], [0, math.sin(th), math.cos(th)]])

    def lid_closed(q):
        dome = np.hypot(q[:, 1] * 36.0 / 26.0, q[:, 2]) - 36
        return smax(extrude(dome, q[:, 0], 0.0, 58, 10), -q[:, 1], 3.0)
    to_closed = lambda P: (P - h) @ Rx + V3((0, 0, -36))
    lid = lambda P: lid_closed(to_closed(P))
    bx = [((-40, 0, 0), (1, 0, 0)), ((-28, 0, 0), (1, 0, 0)), ((28, 0, 0), (1, 0, 0)), ((40, 0, 0), (1, 0, 0))]
    field(lid, (-62, 40, -100), (62, 136, -10), 1.0, Q(560, 46), [("paint", WOOD), ("paint", DARK)], bx,
          lambda C: ((np.abs(np.abs(C[:, 0]) - 34) < 6) & (to_closed(C)[:, 1] > 2.5)).astype(int))
    # 滿出來的金幣堆
    mound = lambda P: smin(ellipsoid((0, 50, 0), (54, 16, 34))(P), ellipsoid((-8, 56, 2), (30, 16, 22))(P), 10.0)
    field(mound, (-58, 36, -38), (58, 76, 38), 1.0, Q(500, 60), ("paint", YELLOW))
    rng = np.random.default_rng(7)
    coins = [(-30, 60, 16), (-6, 70, 8), (18, 62, 18), (34, 56, 6), (-38, 56, -8), (8, 66, -10), (-18, 66, -4), (26, 60, -14),
             (-44, 2.6, 50), (-28, 2.6, 56), (40, 2.6, 48), (52, 2.6, 38), (22, 2.6, 58)]
    if nm.LOW:
        coins = coins[::3]
    for p in coins:
        n = (rng.uniform(-0.6, 0.6), 1, rng.uniform(-0.2, 0.6)) if p[1] > 10 else (0, 1, 0)
        ball("paint", YELLOW, p, (9, 9, 2.6), Q(12, 6), Q(5, 3), basis(n, (1, 0, 0)))
    # 圓潤的寶石與一串珍珠
    for p, col, r in (((-16, 72, 14), CORAL, 9.0), ((20, 70, 4), TEAL, 8.0), ((-40, 64, 4), SEA, 7.0), ((4, 76, -6), CORAL, 6.5)):
        ball("paint", col, p, (r, r * 1.15, r * 0.9), Q(14, 6), Q(8, 4))
    if not nm.LOW:
        for i in range(9):
            t = i / 8
            ball("paint", WHITE, (-40 + 60 * t, 48 - 26 * math.sin(math.pi * t) * 0.8, 38.5 + 3 * math.sin(math.pi * t)), 4.0, 10, 6)


# ================= pr-barrels 木桶與木箱 =================
def barrel(cx, cz, y0, h, r):
    """直立的木桶：中間鼓起來的旋轉面（法線沿斷面平滑），兩頭各一道深木箍，頂上一圈桶緣與微凹的桶蓋。"""
    n = Q(18, 7)
    bands = [(0.0, 0.16, WOOD), (0.16, 0.27, DARK), (0.27, 0.73, WOOD), (0.73, 0.84, DARK), (0.84, 1.0, WOOD)]

    def ring(t):
        R = r * (0.84 + 0.16 * math.sin(math.pi * t))
        dR = r * 0.16 * math.pi * math.cos(math.pi * t) / h
        return R, -dR
    for t0, t1, col in bands:
        m = max(2, int(round((t1 - t0) * Q(14, 3))) + 1)
        prof = []
        for t in np.linspace(t0, t1, m):
            R, nyv = ring(t)
            prof.append((R, y0 + t * h, 1.0, nyv))
        Vs, Ns, Fs = [], [], []
        for a, (R, y, nr, ny) in enumerate(prof):
            ln = math.hypot(nr, ny)
            for j in range(n):
                ang = TAU * j / n
                Vs.append((cx + math.sin(ang) * R, y, cz + math.cos(ang) * R))
                Ns.append((math.sin(ang) * nr / ln, ny / ln, math.cos(ang) * nr / ln))
        for a in range(len(prof) - 1):
            for j in range(n):
                jn = (j + 1) % n
                Fs += [(a * n + j, (a + 1) * n + j, (a + 1) * n + jn), (a * n + j, (a + 1) * n + jn, a * n + jn)]
        emit("paint", col, Vs, Ns, Fs)
    # 桶緣（圓圓的一圈）與桶蓋
    Rt = ring(1.0)[0]
    yt = y0 + h
    Vs, Ns, Fs = [], [], []
    prof = [(Rt, yt, 1.0, 0.0), (Rt - 1.2, yt + 1.6, 0.3, 1.0), (Rt - 3.0, yt + 1.2, -0.6, 1.0), (Rt - 3.4, yt - 0.6, 0.0, 1.0)]
    if nm.LOW:
        prof = [(Rt, yt, 1.0, 0.0), (Rt - 2.4, yt + 1.2, 0.0, 1.0)]
    for R, y, nr, ny in prof:
        ln = math.hypot(nr, ny)
        for j in range(n):
            ang = TAU * j / n
            Vs.append((cx + math.sin(ang) * R, y, cz + math.cos(ang) * R))
            Ns.append((math.sin(ang) * nr / ln, ny / ln, math.cos(ang) * nr / ln))
    c0 = len(Vs)
    Vs.append((cx, yt - 0.6, cz))
    Ns.append((0, 1, 0))
    for a in range(len(prof) - 1):
        for j in range(n):
            jn = (j + 1) % n
            Fs += [(a * n + j, (a + 1) * n + j, (a + 1) * n + jn), (a * n + j, (a + 1) * n + jn, a * n + jn)]
    last = (len(prof) - 1) * n
    for j in range(n):
        Fs.append((last + j, last + (j + 1) % n, c0))
    emit("paint", WOOD, Vs, Ns, Fs)


def barrels():
    barrel(-34, 4, 0.0, 52, 24)
    barrel(-4, -22, 0.0, 46, 21)
    # 木箱：圓角方塊，每一面中間微微凹進去，邊框是深木
    cc = V3((34, 21, 6))
    crate = rbox(tuple(cc), (24, 21, 22), 6.0)
    lim = V3((18, 15, 16))

    def edges(C):
        return (np.abs(C - cc) > lim).sum(1)
    crf = lambda P: crate(P) + 1.0 * (edges(P) < 2)
    field(crf, (8, -2, -18), (60, 44, 30), 0.9, Q(460, 50), [("paint", WOOD), ("paint", DARK)], (), lambda C: (edges(C) >= 2).astype(int))
    barrel(32, 6, 42.0, 40, 17)


# ================= pr-crane 碼頭木吊臂 =================
def crane():
    base = revolve(lambda rr, y: rbox2(rr, y, 0, 10, 38, 11, 9))
    field(base, (-42, -2, -42), (42, 24, 42), 1.0, Q(400, 50), ("paint", DARK))
    tube("paint", WOOD, line((0, 14, 0), (0, 236, 0), Q(6, 2)), np.linspace(16, 12, Q(6, 2)), Q(14, 7), (1, 0, 0))
    ball("paint", YELLOW, (0, 244, 0), 11.0, Q(14, 6), Q(6, 3))
    for y in (60, 70):
        tube("paint", SAND, arc_pts((0, y, 0), 15.5 - y / 222 * 4, 0, TAU, Q(26, 10), "xz")[:-1], 3.6, Q(8, 5), (0, 1, 0), closed=True)
    # 斜伸出去的吊臂與斜撐
    tip = V3((118, 236, 0))
    tube("paint", WOOD, line((-16, 196, 0), tip, Q(5, 2)), np.linspace(10, 7.5, Q(5, 2)), Q(12, 6), (0, 0, 1))
    tube("paint", WOOD, line((0, 120, 0), (66, 215, 0), 4), 6.5, Q(10, 6), (0, 0, 1))
    # 吊臂尖端的黃色滑輪與往下的繩子
    pul = lambda P: extrude(np.hypot(P[:, 0] - tip[0], P[:, 1] - tip[1] + 4) - 11, P[:, 2], 0.0, 5.0, 3.0)
    field(pul, (tip[0] - 13, tip[1] - 17, -7), (tip[0] + 13, tip[1] + 9, 7), 0.7, Q(240, 30), ("paint", YELLOW))
    tube("paint", SAND, line((tip[0] + 11, tip[1] - 4, 0), (tip[0] + 11, 150, 0), 4), 2.6, Q(8, 5), (0, 0, 1), caps=False)
    # 一網貨物：沙色網袋、深木網繩，上面冒出幾顆彩色的貨物
    bx, by = tip[0] + 11, 104.0
    bag = lambda P: smin(ellipsoid((bx, by, 0), (36, 38, 34))(P), cone((bx, by + 30, 0), (bx, 152, 0), 10, 5)(P), 8.0)
    field(bag, (bx - 40, by - 40, -38), (bx + 40, 156, 38), 1.0, Q(1100, 100), ("paint", SAND))
    for a in (0.0, math.pi / 3, 2 * math.pi / 3)[:Q(3, 1)]:
        pts = []
        for i in range(Q(20, 5)):
            t = -math.pi / 2 + math.pi * i / (Q(20, 5) - 1) * 0.86
            pts.append((bx + math.cos(t) * 37.5 * math.cos(a), by + math.sin(t) * 39.5, math.cos(t) * 35.5 * math.sin(a)))
        pts2 = [(2 * bx - p[0], p[1], -p[2]) for p in pts]
        tube("paint", DARK, pts[::-1] + pts2[1:], 2.6, Q(6, 4), (0, 1, 0), caps=True)
    m = Q(30, 12)
    belt = [(bx + math.cos(TAU * i / m) * 37.4, by + 4, math.sin(TAU * i / m) * 35.3) for i in range(m)]
    tube("paint", DARK, belt, 2.6, Q(6, 4), (0, 1, 0), closed=True)
    for p, col in (((bx - 14, by + 34, 8), CORAL), ((bx + 12, by + 33, -4), TEAL), ((bx + 2, by + 36, 16), YELLOW)):
        ball("paint", col, p, 10.0, Q(14, 6), Q(7, 3))


# ================= 碼頭小物 =================
def dock():
    # 五片沿 x 的木板，沿 z 排；面高 y=0
    planks = union([rbox((0, -4, -48 + 24 * i), (60, 4, 11.4), 3.0) for i in range(5)])
    field(planks, (-62, -10, -62), (62, 2, 62), 1.0, Q(500, 70), ("paint", WOOD))
    for x in (-50, 50):
        for z in (-48, 48):
            tube("paint", DARK, line((x, -53.5, z), (x, 5, z), 2), 6.5, Q(8, 5), (1, 0, 0))


def palm():
    # 一根平滑的彎樹幹：下粗上細，四圈淺淺的環
    def axis(t):
        return V3((30 * t * t, 160 * t, 0))
    rings = (0.22, 0.42, 0.6, 0.77)

    def trunk(P):
        best = None
        for t in np.linspace(0, 1, 24):
            d = np.linalg.norm(P - axis(t), axis=1)
            best = d if best is None else np.minimum(best, d)
        # 用高度推回中線上的參數，算半徑與淺環
        t = np.clip(P[:, 1] / 160, 0, 1)
        r = 15 - 6 * t
        for tr in rings:
            r = r + 1.6 * np.exp(-((t - tr) / 0.022) ** 2)
        return smax(best - r, P[:, 1] - 166, 4.0)
    field(trunk, (-20, -4, -20), (50, 176, 20), 0.9, Q(640, 100), ("paint", WOOD))
    top = axis(1.0) + V3((0, 6, 0))
    # 五片又寬又厚的葉子：往外伸再往下垂，葉尖圓圓的
    leaves = []
    for k in range(5):
        a = TAU * k / 5 + 0.3
        d = V3((math.cos(a), 0, math.sin(a)))
        for j, (sd, w, dy) in enumerate(((14, 15, 8), (34, 18, 6), (54, 16, -6), (70, 12, -20))):
            c0 = top + d * sd + V3((0, dy, 0))
            tilt = d + V3((0, -0.3 * j + 0.15, 0))
            leaves.append(ellipsoid(tuple(c0), (w, 6.0, 16), basis(tuple(tilt), (0, 1, 0))))
    crown = union(leaves, 8.0)
    field(crown, tuple(top - V3((90, 44, 90))), tuple(top + V3((90, 22, 90))), 1.0, Q(850, 120), ("paint", LEAF))
    for k in range(3 if not nm.LOW else 2):
        a = TAU * k / 3 + 0.9
        ball("paint", DARK, tuple(top + V3((math.cos(a) * 10, -12, math.sin(a) * 10))), 8.0, Q(12, 6), Q(6, 3))


def bush():
    # 四個圓球融成的雲朵形（下面三顆、上面一顆），底部切平
    balls = union([sphere((-13, 15, 0), 14), sphere((13, 15, 0), 14), sphere((0, 14, 10), 13), sphere((0, 27, -1), 15)], 3.0)
    blob = lambda P: smax(balls(P), -P[:, 1], 2.0)
    field(blob, (-29, -2, -18), (29, 44, 25), 0.7, Q(560, 96), ("paint", LEAF))
    for p, n in (((-12, 22, 11), (-0.3, 0.4, 1)), ((12, 20, 11), (0.4, 0.3, 1)), ((2, 38, 6), (0, 1, 0.6)))[:Q(3, 2)]:
        R = basis(n, (0, 1, 0))
        ball("paint", CORAL, p, (8.5, 8.5, 2.6), Q(12, 6), Q(5, 3), R)
        ball("paint", YELLOW, tuple(V3(p) + R[:, 2] * 2.8), 3.2, Q(8, 4), Q(4, 3))


def lamp():
    base = revolve(lambda rr, y: smin(rbox2(rr, y, 0, 4, 11, 4, 3.5), np.maximum(rr - 5.5, np.abs(y - 42) - 42), 4.0))
    field(base, (-13, -2, -13), (13, 86, 13), 0.7, Q(260, 50), ("paint", DARK))
    tube("paint", DARK, [(0, 80, 0), (0, 84, 8), (0, 84, 18), (0, 80, 24)], 3.0, Q(8, 4), (1, 0, 0))
    ball("paint", WOOD, (0, 76, 24), (7, 3.5, 7), Q(10, 6), Q(5, 3))
    ball("glow", YELLOW, (0, 64, 24), 11.0, Q(20, 8), Q(9, 4))
    ball("paint", WOOD, (0, 52, 24), (6, 3, 6), Q(10, 6), Q(4, 3)) if not nm.LOW else None
    ball("paint", YELLOW, (0, 89, 0), 4.0, Q(8, 4), Q(4, 3))


def boat():
    outer = ellipsoid((0, 20, 0), (46, 22, 21))
    inner = ellipsoid((0, 22, 0), (41, 18, 16.5))

    def f(P):
        d = smax(outer(P), P[:, 1] - 20, 3.0)
        d = smax(d, -smax(inner(P), 8 - P[:, 1], 2.0), 2.0)
        return smax(d, -P[:, 1], 2.0)
    cuts = [((0, 12, 0), (0, 1, 0))]

    def pick(C):
        ins = np.abs(inner(C)) < np.abs(outer(C))
        return np.where(ins, 2, np.where(C[:, 1] > 12, 1, 0))
    field(f, (-48, -2, -23), (48, 22, 23), 0.8, Q(560, 86), [("paint", CORAL), ("paint", WHITE), ("paint", WOOD)], cuts, pick, thin=True)
    seat = rbox((8, 12, 0), (6, 2.4, 17.5), 2.2)
    field(seat, (0, 8, -20), (16, 16, 20), 0.6, Q(110, 30), ("paint", DARK))
    tube("paint", DARK, line((-30, 18, -14), (24, 21, 26), 3), 2.0, Q(6, 4), (0, 1, 0)) if not nm.LOW else None


def buoy():
    def prof(rr, y):
        flo = np.hypot(rr / 20.0, (y - 12) / 13.0) * 13 - 13
        tw = smax(rr - (12 - 6 * np.clip((y - 18) / 22, 0, 1)), np.abs(y - 28) - 14, 3.0)
        return smax(smin(flo, tw, 5.0), -y, 2.0)
    f = revolve(prof)
    hs = [14.0, 26.0, 34.0]
    cuts = [((0, h, 0), (0, 1, 0)) for h in hs]
    pick = lambda C: (np.searchsorted(hs, C[:, 1]) % 2).astype(int)
    field(f, (-22, -2, -22), (22, 44, 22), 0.6, Q(440, 62), [("paint", CORAL), ("paint", WHITE)], cuts, pick)
    ball("glow", YELLOW, (0, 46, 0), 5.5, Q(16, 6), Q(8, 3))


def fish():
    # 圓胖的蛋形身體（頭朝 +x，頭端較圓胖）、V 形圓尾、一片圓背鰭、兩片小側鰭
    egg = ellipsoid((2, 0, 0), (24, 17, 12.5))

    def f(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        k = 1 - 0.18 * np.clip(-(x - 2) / 24, 0, 1)  # 尾端稍微收細，頭端圓胖
        body = egg(P * np.stack([np.ones_like(x), 1 / k, 1 / k], 1)) * k
        tail = None
        for sy in (1, -1):  # V 形尾：兩片往後上、後下伸的圓頭鰭
            lobe = extrude(seg2(x, y, -21, 0, -35, sy * 11) - 5.0, z, 0.0, 2.6, 2.4)
            tail = lobe if tail is None else smin(tail, lobe, 2.0)
        dors = extrude(np.hypot((x + 1) / 9.0, (y - 14) / 7.0) * 7 - 7, z, 0.0, 2.4, 2.2)
        d = smin(smin(body, tail, 4.0), dors, 3.0)
        for sz in (-1, 1):
            fin = ellipsoid((-1, -6, sz * 11.5), (6.5, 2.2, 4.0), basis((0.3, -0.4, sz), (0, 1, 0)))(P)
            d = smin(d, fin, 1.5)
        return d
    field(f, (-42, -20, -16), (28, 24, 16), 0.45, Q(540, 78), ("paint", WHITE))
    # 兩側的大眼（深藍）加白色反光點，正面一張簡單的小嘴線（深藍）
    for sz in (-1, 1):
        R = basis((0.45, 0.2, sz), (0, 1, 0))
        cen = V3((14, 4, sz * 9.6))
        ball("paint", NAVY, tuple(cen), (6.2, 6.6, 3.0), Q(12, 6), Q(6, 3), R)
        ball("paint", WHITE, tuple(cen + R @ V3((1.8, 2.2, 2.3))), 1.9, Q(8, 4), Q(4, 3))
    pts = [(25.6 - 0.6 * abs(t), -4.0 - 1.2 * (1 - t * t), t * 4.2) for t in np.linspace(-1, 1, Q(7, 3))]
    tube("paint", NAVY, pts, 0.9, Q(6, 4), (0, 1, 0))


def hemi(key, color, cen, rad, seg, rings):
    """上半個橢球（沒有底），法線解析算出：遠景用，面數很少。"""
    cen, rad = V3(cen), V3(rad)
    U = []
    for i in range(rings):
        th = math.pi / 2 * i / rings
        for j in range(seg):
            ph = TAU * j / seg
            U.append((math.cos(th) * math.cos(ph), math.sin(th), math.cos(th) * math.sin(ph)))
    U.append((0, 1, 0))
    U = np.asarray(U, float)
    N = U / rad
    N /= np.linalg.norm(N, axis=1)[:, None]
    Fs = []
    for i in range(rings - 1):
        for j in range(seg):
            jn = (j + 1) % seg
            a, b = i * seg, (i + 1) * seg
            Fs += [(a + j, b + j, b + jn), (a + j, b + jn, a + jn)]
    top = len(U) - 1
    for j in range(seg):
        Fs.append(((rings - 1) * seg + j, top, (rings - 1) * seg + (j + 1) % seg))
    emit(key, color, U * rad + cen, N, Fs)


def isle():
    hemi("paint", SAND, (0, 0, 0), (250, 18, 150), 14, 2)
    hemi("paint", LEAF, (-50, 4, -10), (160, 150, 110), 14, 4)
    hemi("paint", LEAF, (100, 4, 10), (100, 100, 80), 12, 3)
    for x0, z0, h, lean in ((-160, 40, 150, -30), (170, 30, 130, 26)):
        top = V3((x0 + lean, h, z0))
        pipe("paint", WOOD, [(x0, 0, z0), (x0 + lean * 0.35, h * 0.55, z0), tuple(top)], 7.0, 5, cap=False)
        for k in range(3):
            a = TAU * k / 3 + 0.4
            ball("paint", LEAF, tuple(top + V3((math.cos(a) * 26, -6, math.sin(a) * 26))), (30, 7, 30), 6, 3,
                 basis((math.cos(a), 0, math.sin(a)), (0, 1, 0)))


BUILDS = {
    "pr-sign": sign,
    "pr-wheel-arch": wheel_arch,
    "pr-ship": ship,
    "pr-house-a": house_a,
    "pr-house-b": house_b,
    "pr-house-c": house_c,
    "pr-tower": tower,
    "pr-chest": chest,
    "pr-barrels": barrels,
    "pr-crane": crane,
    "pr-dock": dock,
    "pr-palm": palm,
    "pr-bush": bush,
    "pr-lamp": lamp,
    "pr-boat": boat,
    "pr-buoy": buoy,
    "pr-fish": fish,
    "pr-isle": isle,
}
# 遠景小島只有一個版本：-low 就是同一個
SAME_LOW = ("pr-isle",)
REACH = {"pr-sign": 22.0, "pr-wheel-arch": 14.0, "pr-ship": 24.0, "pr-tower": 18.0, "pr-isle": 30.0, "pr-dock": 6.0,
         "pr-bush": 6.0, "pr-lamp": 5.0, "pr-buoy": 5.0, "pr-fish": 5.0, "pr-boat": 6.0}
# 水面下看不到的部分（三個頂點都在這個高度以下的三角形）去掉
UNDERWATER = {"pr-ship": -8.0}


def drop_below(y):
    kept = []
    for key, color, Vs, Ns, Fs in nm.PARTS:
        Fs = Fs[~(Vs[Fs][:, :, 1] < y).all(1)]
        if not len(Fs):
            continue
        used, inv = np.unique(Fs.ravel(), return_inverse=True)
        kept.append((key, color, Vs[used], Ns[used], inv.reshape(-1, 3)))
    nm.PARTS[:] = kept


def main():
    """精細版寫到 -- 後面的 <場景>.scene.json，-low 版寫到 <場景>.low.json（forge.js 打包成 pirate-low.bin）。"""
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
                if base in UNDERWATER:
                    drop_below(UNDERWATER[base])
                nm.cull_hidden()
                data = nm.bake(REACH.get(base, 12.0))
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
