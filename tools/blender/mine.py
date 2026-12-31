"""礦車遊樂園：裂谷峭壁的跨路大招牌、岩石隧道拱門、礦車、高架軌道、車站、井架觀景塔、礦斗摩天輪、小屋、大寶石、岩柱與路邊小物，打包成 models/mine.bin。

風格和巨人的夜市、海盜港、精靈村是同一款遊戲（docs/CARTOON-STYLE.md）：又大又圓的玩具感、乾淨的大色塊、大圓角、平滑法線，
縮到很小也認得出輪廓；這張是陽光燦爛的上午沙漠峽谷，暖橘紅的圓潤岩壁配七彩大寶石。全部原創：礦車與寶石沒有臉，
不用磚塊、水管、星星；不把日常物品放大成巨物（那是夜市的特色）。寶石是唯一刻意有稜角的東西，切面乾淨、每一面各自的法線。

雕塑工具（隱函數、surface nets、減面、經緯球、烘遮蔽、去隱藏面）直接借用 nightmarket.py：
讀進它的程式碼但不執行它最後的 main()，所以夜市、海盜港與精靈村的模型完全不受影響。

座標和遊戲一樣（y 向上），單位是世界單位（這張路寬 476、半寬 238），正面朝 +z、x 是寬，原點在底部中央；例外：
- mn-sign：原點在路面中央、高度 0，沿 x 橫跨；兩座木架塔柱內側離中央 300（內側淨寬 600），x 在 ±300 內的東西都在 y≥160，柱腳到 y=-40
- mn-arch：原點在路面中央、高度 0，沿 x 橫跨；地面到 y=200 之間離中央 282 以內沒有東西，腳到 y=-30，沿 z 厚約 70
- mn-rail：沿 x 長 120（-60～60），兩端切平、可以無縫接續；軌面 y=0，枕木底 y=-14
- mn-trestle：頂面 y=0、腳到 y=-120，可以往下疊
- mn-tower-wheel：原點在轉軸中心，輪子在 x、y 平面，繞 z 軸轉；裝在 mn-tower 的 TOWER_HUB
- mn-wheel-ring：原點在轉軸中心，輪圈在 x、y 平面，繞 z 軸轉；裝在 mn-wheel 的 WHEEL_HUB；礦斗做成往下垂的樣子

零件（名稱｜大小｜面數上限：精細／手機）：
- mn-sign 跨路大招牌（兩座木架塔柱、深藍膠囊牌、黃框粉圈、「礦車樂園」黃色圓胖立體字、燈泡邊框、頂上一台裝滿寶石的礦車）｜寬約 730、高約 400｜20,000／2,400
- mn-arch 岩石隧道口拱門（圓潤岩塊、紅橘大色帶、木框、頂上一叢大寶石）｜寬約 790、高約 350｜5,000／650
- mn-cart 胖胖的礦車（紅車身、黃腰帶、深藍輪子、滿滿的金砂與寶石）｜長約 96、高約 76｜2,500／350
- mn-rail 高架軌道一段（雙軌加粗枕木）｜長 120｜700／140
- mn-trestle 高架木支架（四根柱子加斜撐）｜寬約 70、高 120｜700／140
- mn-station 礦車站（條紋圓拱屋頂、月台、售票亭、旗子）｜寬約 270、高約 205｜9,000／1,100
- mn-tower 井架觀景塔（不含轉輪）｜高約 340｜和 mn-tower-wheel 合計 9,000／1,100
- mn-tower-wheel 井架的大轉輪｜直徑約 104
- mn-wheel 礦斗摩天輪的支架（不含輪圈）｜高約 250｜和 mn-wheel-ring 合計 9,000／1,100
- mn-wheel-ring 摩天輪輪圈加 8 個水桶造型的礦斗｜半徑約 176
- mn-shop-a 礦工帽屋頂的紀念品店｜寬約 150、高約 165｜5,000／650
- mn-shop-b 木桶形的果汁攤（條紋傘頂）｜寬約 150、高約 190｜同上
- mn-gem-a、-b、-c 大寶石叢｜高 220、130、70｜900／160
- mn-rock-a、-b 圓潤分層的紅橘岩柱｜高 420、230｜1,800／260
- mn-rock-c 路邊矮岩塊｜高約 80｜900／180
- mn-cactus-a、-b 圓胖仙人掌加花｜高 150、80｜900／180
- mn-crate 木箱與畫著火花的炸藥桶｜寬約 90｜900／180
- mn-lamp 木柱掛礦燈｜高約 95｜900／180
- mn-balloon 條紋熱氣球｜高約 220｜1,500／240
- mn-mesa 遠景平頂山｜寬約 700、高約 320｜400，-low 就是同一個
名稱加 -low 的是手機版，只放在 <場景>.low.json（forge.js 打包成 mine-low.bin），主檔只放精細版。

材質鍵只用兩種：paint（一般上色，顏色在頂點色，烘了淡淡的遮蔽）與 glow（自體發光，不烘遮蔽）。
顏色只有岩橘 0xf08a4b、岩紅 0xd9583b、沙黃 0xffd98a、奶油 0xfff2d0、青藍 0x27b4e8、深藍 0x20386e、寶石青 0x35e0d0、
寶石紫 0xa45cf5、寶石粉 0xff6fae、黃 0xffcf2e、木色 0xb8773c、深木 0x5f3a24、仙人掌綠 0x4fb35a。

試做只建幾個：KART_ONLY=mn-sign,mn-sign-low 再直接用 Blender 跑這支（輸出到命令列 -- 後面第一個參數）。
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

field, ball, sdisc, emit = nm.field, nm.ball, nm.sdisc, nm.emit
extrude, rbox2, seg2, smin, smax = nm.extrude, nm.rbox2, nm.seg2, nm.smin, nm.smax
rbox, ellipsoid, sphere, cone, torus, union, revolve = nm.rbox, nm.ellipsoid, nm.sphere, nm.cone, nm.torus, nm.union, nm.revolve
basis, local, V3 = nm.basis, nm.local, nm.V3
TAU = math.tau

# 調色盤（只有這些）
ROCK = 0xF08A4B
RRED = 0xD9583B
SAND = 0xFFD98A
CREAM = 0xFFF2D0
BLUE = 0x27B4E8
NAVY = 0x20386E
GTEAL = 0x35E0D0
GPURP = 0xA45CF5
GPINK = 0xFF6FAE
YEL = 0xFFCF2E
WOOD = 0xB8773C
DWOOD = 0x5F3A24
CACT = 0x4FB35A
PALETTE = (ROCK, RRED, SAND, CREAM, BLUE, NAVY, GTEAL, GPURP, GPINK, YEL, WOOD, DWOOD, CACT)


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if nm.LOW else hi


def unit(v):
    v = V3(v)
    return v / np.linalg.norm(v)


# ================= 共用小工具 =================
def tube(key, color, path, r, n=None, up=(0, 0, 1), caps=True):
    """沿著路徑點掃出圓管（柱子、斜撐、繩子），法線用網格算出（平滑），兩端是圓圓的帽子；r 可以每點不同。"""
    n = n or Q(10, 6)
    path = np.asarray(path, float)
    T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    Nn = np.cross(T, V3(up))
    bad = np.linalg.norm(Nn, axis=1) < 1e-6
    Nn[bad] = np.cross(T[bad], V3((1, 0, 0)))
    Nn /= np.linalg.norm(Nn, axis=1)[:, None]
    B = np.cross(Nn, T)
    ang = TAU * np.arange(n) / n
    rad = np.full(len(path), r) if np.isscalar(r) else np.asarray(r, float)
    m = len(path)
    dirs = np.cos(ang)[None, :, None] * Nn[:, None, :] + np.sin(ang)[None, :, None] * B[:, None, :]
    P = path[:, None, :] + dirs * rad[:, None, None]
    # 半徑沿路徑變化時法線要往細的那頭傾：用斜率修正
    dr = np.gradient(rad) / np.maximum(np.linalg.norm(np.gradient(path, axis=0), axis=1), 1e-9)
    N = dirs - (dr[:, None, None] * T[:, None, :])
    N /= np.linalg.norm(N, axis=2)[:, :, None]
    Vs, Ns = list(P.reshape(-1, 3)), list(N.reshape(-1, 3))
    Fs = []
    for i in range(m - 1):
        for j in range(n):
            jn = (j + 1) % n
            a, b, cc, d = i * n + j, i * n + jn, (i + 1) * n + jn, (i + 1) * n + j
            Fs += [(a, b, cc), (a, cc, d)]
    if caps:
        for end, sgn in ((0, -1.0), (m - 1, 1.0)):
            prev = list(range(end * n, end * n + n))
            K = Q(3, 1)
            rr = rad[end]
            for q in range(1, K + 1):
                ph = math.pi / 2 * q / K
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
    emit(key, color, Vs, Ns, Fs)


def line(a, b, m=3):
    a, b = V3(a), V3(b)
    return [a + (b - a) * i / (m - 1) for i in range(m)]


def bez(ctrl, m):
    """三次貝茲曲線取 m 點（ctrl 四個控制點）。"""
    p = [V3(q) for q in ctrl]
    out = []
    for i in range(m):
        t = i / (m - 1)
        out.append((1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t * t * p[2] + t ** 3 * p[3])
    return out


def ptorus(key, color, cen, R, r, nu, nv, axis="z", arc=None):
    """參數圓環（法線解析算出）：axis 是環的轉軸；arc=(起, 迄) 角度時只畫一段（沒有封口）。"""
    cen = V3(cen)
    full = arc is None
    a0, a1 = (0.0, TAU) if full else arc
    cols = nu if full else nu + 1
    Vs, Ns, Fs = [], [], []
    for i in range(cols):
        u = a0 + (a1 - a0) * i / nu
        if axis == "z":
            d, ax = V3((math.cos(u), math.sin(u), 0)), V3((0, 0, 1))
        elif axis == "y":
            d, ax = V3((math.cos(u), 0, math.sin(u))), V3((0, 1, 0))
        else:
            d, ax = V3((0, math.cos(u), math.sin(u))), V3((1, 0, 0))
        for j in range(nv):
            v = TAU * j / nv
            n = d * math.cos(v) + ax * math.sin(v)
            Vs.append(cen + d * R + n * r)
            Ns.append(n)
    for i in range(nu if full else nu):
        i2 = (i + 1) % cols
        for j in range(nv):
            jn = (j + 1) % nv
            a, b, cc, dd = i * nv + j, i * nv + jn, i2 * nv + jn, i2 * nv + j
            Fs += [(a, b, cc), (a, cc, dd)]
    emit(key, color, Vs, Ns, Fs)


def decal(surf, d2, th=3.0, sink=1.0, front=None):
    """貼在曲面上的平面圖案（門、火花）：表面往外 th 厚、往內 sink 的一層殼，用平面外形 d2(P) 裁出來，邊緣圓角。"""
    def f(P):
        s = surf(P)
        d = smax(np.abs(s - (th - sink) / 2) - (th + sink) / 2, d2(P), 1.2)
        if front is not None:
            d = smax(d, -front(P), 1.0)
        return d
    return f


def placed(fn, s=1.0, o=(0, 0, 0)):
    """先照原點建好一個零件，再整組等比縮放 s、搬到 o（招牌頂上的礦車用）。"""
    n0 = len(nm.PARTS)
    fn()
    o = V3(o)
    for i in range(n0, len(nm.PARTS)):
        k, col, Vs, Ns, Fs = nm.PARTS[i]
        nm.PARTS[i] = (k, col, Vs * s + o, Ns, Fs)


# ---------- 寶石：乾淨的切面，每一面各自的法線；側面中間一塊發光，像裡面透出光 ----------
def crystal(base, axis, r, L, color, sides=6, tip=0.34, rot=0.0, inset=None):
    """六角柱加尖頂的寶石：base 是柱底（埋進底座一點），axis 是朝向，r 是半徑，L 是全長。
    inset 是要加發光內面的側面（None＝精細版全部、手機版只有朝前的兩面）。"""
    a = unit(axis)
    ref = V3((0, 0, 1)) if abs(a[2]) < 0.9 else V3((1, 0, 0))
    u = unit(np.cross(a, ref))
    v = np.cross(a, u)
    base = V3(base)
    ring0 = [base + (math.cos(rot + TAU * k / sides) * u + math.sin(rot + TAU * k / sides) * v) * r for k in range(sides)]
    h1 = L * (1 - tip)
    ring1 = [base + a * h1 + (p - base) * 0.92 for p in ring0]
    apex = base + a * L
    tris = []  # (三個點, 材質鍵)
    glow_tris = []
    for k in range(sides):
        k2 = (k + 1) % sides
        quad = [ring0[k], ring0[k2], ring1[k2], ring1[k]]
        tris += [(quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])]
        tris.append((ring1[k], ring1[k2], apex))
        want = inset
        if want is None:
            mid = (ring0[k] + ring0[k2]) / 2 - base
            want = (not nm.LOW) or (mid @ V3((0, 0, 1)) > 0.2 * r)
        elif not isinstance(want, bool):
            want = k in want
        if want:
            cq = sum(quad) / 4
            n = np.cross(quad[1] - quad[0], quad[3] - quad[0])
            n = unit(n)
            if n @ (cq - base - a * (h1 / 2)) < 0:
                n = -n
            # 菱形的發光內面（四邊的中點往中心收），像切面裡透出來的光，不會像窗戶
            mids = [(quad[i] + quad[(i + 1) % 4]) / 2 for i in range(4)]
            qs = [cq + (p - cq) * 0.78 + n * 0.45 for p in mids]
            glow_tris += [(qs[0], qs[1], qs[2]), (qs[0], qs[2], qs[3])]

    def put(key, ts):
        Vs, Ns, Fs = [], [], []
        for p0, p1, p2 in ts:
            n = unit(np.cross(p1 - p0, p2 - p0))
            cen = (p0 + p1 + p2) / 3
            if n @ (cen - (base + a * (h1 * 0.5))) < 0:
                n = -n
            i = len(Vs)
            Vs += [p0, p1, p2]
            Ns += [n, n, n]
            Fs.append((i, i + 1, i + 2))
        emit(key, color, Vs, Ns, Fs)
    put("paint", tris)
    if glow_tris:
        put("glow", glow_tris)


GEM_COLORS = (GTEAL, GPURP, GPINK)


# ================= mn-cart 礦車 =================
def cart():
    # 胖胖的車身：下窄上寬的圓角桶，中間一圈黃腰帶
    def body(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        t = np.clip((y - 14) / 40, 0, 1)
        hx, hz, rr = 38 + 8 * t, 25 + 5 * t, 10.0
        d = np.stack([np.abs(x) - (hx - rr), np.abs(y - 34) - (20 - rr), np.abs(z) - (hz - rr)], 1)
        return (np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(1), 0) - rr) * 0.9
    cuts = [((0, 29, 0), (0, 1, 0)), ((0, 37, 0), (0, 1, 0))]
    pick = lambda C: ((C[:, 1] > 29) & (C[:, 1] < 37)).astype(int)
    field(body, (-50, 12, -33), (50, 56, 33), 1.0, Q(760, 90), [("paint", RRED), ("paint", YEL)], cuts, pick)
    # 車口一圈深藍的圓邊
    rim = lambda P: extrude(np.abs(rbox2(P[:, 0], P[:, 2], 0, 0, 45.5, 29.5, 12)) - 3.6, P[:, 1], 53.5, 4.0, 3.6)
    field(rim, (-52, 47, -36), (52, 60, 36), 0.9, Q(420, 50), ("paint", NAVY))
    # 滿滿的金砂（一整團圓圓的，不是碎片）
    heap = lambda P: smax(smin(ellipsoid((0, 52, 0), (40, 10, 24))(P), ellipsoid((-6, 55, 2), (22, 9, 15))(P), 8.0), 46 - P[:, 1], 3.0)
    field(heap, (-44, 44, -28), (44, 72, 28), 0.9, Q(280, 40), ("paint", YEL))
    # 寶石插在金砂上
    gems = (((-12, 52, 2), (-0.3, 1, 0.15), 10.5, 30.0, GTEAL), ((14, 52, -4), (0.4, 1, -0.1), 9.5, 27.0, GPURP),
            ((28, 50, 8), (0.6, 1, 0.35), 7.5, 20.0, GPINK), ((-32, 50, -4), (-0.6, 1, -0.2), 7.0, 18.0, GPINK))
    for b, ax, r, L, col in gems if not nm.LOW else gems[:3]:
        crystal(b, ax, r, L, col, 6, rot=0.3)
    # 四個深藍輪子，黃色輪轂
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * 25, sz * 27
            w = lambda P, cx=cx, cz=cz: extrude(np.hypot(P[:, 0] - cx, P[:, 1] - 12) - 12, P[:, 2], cz, 4.6, 3.4)
            field(w, (cx - 14, -1, cz - 6), (cx + 14, 26, cz + 6), 0.7, Q(110, 16), ("paint", NAVY))
            if not nm.LOW:
                ball("paint", YEL, (cx, 12, cz + sz * 4.4), (5, 5, 2.4), 10, 5)


# ================= mn-sign 跨路大招牌 =================
SIGN = {"inner": 300.0, "foot": -40.0, "yc": 256.0, "hw": 300.0, "hh": 72.0}
SIGN_TEXT = "礦車樂園"


def sign():
    S = SIGN
    yc, hw, hh = S["yc"], S["hw"], S["hh"]
    # 兩座木架塔柱：內側面固定在離中央 300，外側往上收；兩道深木箍，頂上一顆紅色圓頂
    def post(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        out = None
        for sx in (-1, 1):
            t = np.clip((y + 40) / 380, 0, 1)
            hx = 36 - 8 * t
            hz = 32 - 6 * t
            cx = sx * (300 + hx)
            d = rbox2(x, z, cx, 0, hx, hz, 13)
            d = smax(smax(d, -40 - y, 4.0), y - 346, 10.0)
            out = d if out is None else np.minimum(out, d)
        return out
    bands = [40.0, 54.0, 150.0, 164.0] if not nm.LOW else [150.0, 164.0]
    cuts = [((0, b, 0), (0, 1, 0)) for b in bands]
    pick = lambda C: (np.searchsorted(bands, C[:, 1]) % 2).astype(int)
    field(post, (-372, -42, -34), (372, 348, 34), 1.4, Q(2600, 170), [("paint", WOOD), ("paint", DWOOD)], cuts, pick)
    for sx in (-1, 1):
        cap = lambda P, sx=sx: smax(ellipsoid((sx * 328, 344, 0), (34, 26, 30))(P), 340 - P[:, 1], 3.0)
        field(cap, (sx * 328 - 36, 338, -32), (sx * 328 + 36, 372, 32), 1.0, Q(500, 60), ("paint", RRED))
        # 塔柱正面一串燈泡
        for y in (np.arange(10, 330, 40) if not nm.LOW else (60, 220)):
            ball("glow", CREAM, (sx * 330, float(y), 33.5 - 6 * (y + 40) / 380), 5.5, Q(10, 6), Q(5, 3))
    # 深藍膠囊牌，外圈黃色粗框、內圈粉紅細圈
    board = lambda P: extrude(rbox2(P[:, 0], P[:, 1], 0, yc, hw, hh, hh), P[:, 2], 0.0, 9.0, 6.0)
    field(board, (-hw - 2, yc - hh - 2, -11), (hw + 2, yc + hh + 2, 11), 1.4, Q(1400, 170), ("paint", NAVY))
    rim = lambda P: smax(np.abs(rbox2(P[:, 0], P[:, 1], 0, yc, hw, hh, hh)) - 9.0, np.abs(P[:, 2]) - 13.0, 7.0)
    field(rim, (-hw - 12, yc - hh - 12, -15), (hw + 12, yc + hh + 12, 15), 1.3, Q(2200, 200), ("paint", YEL))
    ring = lambda P: smax(np.abs(rbox2(P[:, 0], P[:, 1], 0, yc, hw - 20, hh - 20, hh - 20)) - 3.2, np.abs(P[:, 2] - 9.5) - 2.6, 2.4)
    field(ring, (-hw + 12, yc - hh + 12, 5), (hw - 12, yc + hh - 12, 14), 0.9, Q(1300, 150), ("paint", GPINK))
    # 黃框上一圈燈泡
    n = Q(30, 8)
    per = 2 * (2 * (hw - hh)) + TAU * hh
    for k in range(n):
        s = per * (k + 0.5) / n
        L = 2 * (hw - hh)
        if s < L:
            p = (-(hw - hh) + s, yc + hh)
        elif s < L + math.pi * hh:
            a = math.pi / 2 - (s - L) / hh
            p = ((hw - hh) + math.cos(a) * hh, yc + math.sin(a) * hh)
        elif s < 2 * L + math.pi * hh:
            p = ((hw - hh) - (s - L - math.pi * hh), yc - hh)
        else:
            a = -math.pi / 2 - (s - 2 * L - math.pi * hh) / hh
            p = (-(hw - hh) + math.cos(a) * hh, yc + math.sin(a) * hh)
        ball("glow", CREAM, (p[0], p[1], 13.5), (5.2, 5.2, 3.4), Q(10, 6), Q(5, 3))
    # 「礦車樂園」：圓胖的筆畫立體字，黃色，後面墊一圈粉紅粗描邊
    cell = 110.0
    segs = nm.glyph_segments(SIGN_TEXT, cell, 0.0, yc, 1.1)
    r = cell * 0.056
    d2 = nm.strokes2(segs, r, 1.6)
    tlo, thi = (-260, yc - cell / 2 - 12, 4), (260, yc + cell / 2 + 12, 26)
    letters = lambda P: extrude(d2(P[:, 0], P[:, 1]), P[:, 2], 17.0, 5.5, 5.0)
    field(letters, tlo, thi, 0.8, Q(7600, 700), ("paint", YEL))
    outline = lambda P: extrude(d2(P[:, 0], P[:, 1]) - 3.6, P[:, 2], 12.0, 3.2, 2.8)
    field(outline, tlo, thi, 0.9, Q(2600, 170), ("paint", GPINK))
    # 頂上一台裝滿寶石的礦車，坐在黃框上
    placed(cart, 0.95, (0, yc + hh + 7, 0))


# ================= mn-arch 岩石隧道口拱門 =================
ARCH = {"inner": 282.0, "clear": 200.0, "foot": -30.0}


def arch():
    opening = lambda x, y: rbox2(x, y, 0, 95, 282, 129, 24)  # y -34～224，200 以下全寬 282
    outer = lambda x, y: rbox2(x, y, 0, 140, 398, 170, 130)

    def rock(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        d = extrude(smax(outer(x, y), -opening(x, y), 8.0), z, 0.0, 31.0, 20.0)
        for cen, rad in (((-366, 50, 0), (60, 80, 38)), ((366, 50, 0), (60, 80, 38)), ((-362, 196, 0), (64, 70, 40)), ((362, 196, 0), (64, 70, 40)),
                         ((-236, 300, 0), (104, 54, 36)), ((236, 300, 0), (104, 54, 36)), ((0, 316, 0), (136, 50, 35)),
                         ((-112, 334, 0), (70, 38, 33)), ((118, 330, 0), (66, 36, 33))):
            d = smin(d, ellipsoid(cen, rad)(P), 16.0)
        return smax(d, -30 - y, 3.0)
    bands = [70.0, 150.0, 236.0, 300.0] if not nm.LOW else [110.0, 250.0]
    cuts = [((0, b, 0), (0, 1, 0)) for b in bands]
    pick = lambda C: (np.searchsorted(bands, C[:, 1]) % 2).astype(int)
    field(rock, (-430, -32, -40), (430, 372, 40), 1.9, Q(2500, 210), [("paint", ROCK), ("paint", RRED)], cuts, pick)
    # 木框：兩根柱子加一根橫梁，前後兩面都有，微微凸出岩面
    for sz in (-1, 1):
        parts = [rbox((sx * 294, 97, sz * 27), (12, 127, 8), 5.0) for sx in (-1, 1)] + [rbox((0, 214, sz * 27), (306, 12, 8), 5.0)]
        field(union(parts), (-310, -32, sz * 27 - 10), (310, 228, sz * 27 + 10), 1.1, Q(560, 50), ("paint", WOOD))
    # 橫梁正面一排燈泡
    for x in (np.linspace(-240, 240, 7) if not nm.LOW else (-160, 0, 160)):
        ball("glow", CREAM, (float(x), 214, 35.5), (5.5, 5.5, 3.2), Q(10, 6), Q(5, 3))
    # 頂上一叢大寶石
    gems = (((0, 340, 0), (0, 1, 0.05), 30.0, 96.0, GTEAL), ((-58, 334, 4), (-0.45, 1, 0.1), 23.0, 80.0, GPURP),
            ((60, 334, -2), (0.5, 1, 0.05), 24.0, 86.0, GPINK), ((-108, 344, 6), (-0.8, 1, 0.2), 14.0, 46.0, GPINK),
            ((112, 340, 6), (0.85, 1, 0.15), 14.0, 44.0, GTEAL))
    for b, ax, r, L, col in gems if not nm.LOW else gems[:3]:
        crystal(b, ax, r, L, col, 6, rot=0.25)


# ================= mn-rail 高架軌道、mn-trestle 木支架 =================
def rail():
    # 粗枕木：圓角木塊，間距 30，兩端各留半格，接起來間距一樣
    for x in (-45, -15, 15, 45):
        field(rbox((x, -9.5, 0), (8.5, 4.5, 32), 3.0), (x - 10, -15, -34), (x + 10, -4, 34), 0.8, Q(120, 22), ("paint", WOOD))
    # 雙軌：兩條深藍圓軌（兩端切平），軌面 y=0
    for z in (-20, 20):
        tube("paint", NAVY, line((-60, -3.2, z), (60, -3.2, z), 3), 3.2, Q(8, 5), (0, 1, 0), caps=False)
    # 軌道下一根縱向深木梁（接支架）
    tube("paint", DWOOD, line((-60, -11, 0), (60, -11, 0), 3), 3.0, Q(6, 4), (0, 1, 0), caps=False)


def trestle():
    # 四根柱子（頂面 y=0、腳到 y=-120），兩面交叉斜撐，頂上兩根橫梁
    for sx in (-1, 1):
        for sz in (-1, 1):
            tube("paint", WOOD, line((sx * 28, -120, sz * 28), (sx * 28, -6, sz * 28), 3), 5.5, Q(8, 5), (1, 0, 0), caps=False)
    for sx in (-1, 1):
        field(rbox((sx * 28, -4, 0), (6.5, 4, 36), 2.5), (sx * 28 - 8, -9, -38), (sx * 28 + 8, 1, 38), 0.8, Q(80, 14), ("paint", WOOD))
    for sz in (-1, 1):
        for a, b in (((-28, -112), (28, -64)), ((28, -112), (-28, -64)), ((-28, -58), (28, -12)), ((28, -58), (-28, -12))) if not nm.LOW else (((-28, -110), (28, -14)), ((28, -110), (-28, -14))):
            tube("paint", DWOOD, line((a[0], a[1], sz * 30), (b[0], b[1], sz * 30), 2), 2.8, Q(6, 4), (0, 0, 1))


# ================= mn-station 礦車站 =================
def station():
    # 月台：沙黃的圓角大平台，前緣一道黃線
    plat = rbox((0, 11, 0), (136, 11, 80), 9.0)
    field(plat, (-138, -1, -82), (138, 24, 82), 1.2, Q(700, 80), [("paint", SAND), ("paint", YEL)], [((0, 0, 66), (0, 0, 1))], lambda C: (C[:, 2] > 66).astype(int))
    # 四根木柱
    for sx in (-1, 1):
        for sz in (-1, 1):
            tube("paint", WOOD, line((sx * 112, 18, sz * 60), (sx * 112, 124, sz * 60), 3), 6.5, Q(10, 5), (1, 0, 0), caps=False)
    # 條紋圓拱屋頂：沿 x 的半圓殼，紅、奶油相間，兩端圓角
    def roof(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        eo = (np.hypot(z / 84.0, (y - 116) / 66.0) - 1) * 66
        ei = (np.hypot(z / 74.0, (y - 116) / 56.0) - 1) * 56
        d2 = smax(smax(eo, -ei, 3.0), 116 - y, 4.0)
        return extrude(d2, x, 0.0, 132.0, 8.0)
    nst = Q(7, 3)
    sw = 264.0 / nst
    cuts = [((-132 + i * sw, 0, 0), (1, 0, 0)) for i in range(1, nst)]
    pick = lambda C: (np.floor((C[:, 0] + 132) / sw).astype(int) % 2)
    field(roof, (-134, 110, -88), (134, 186, 88), 1.2, Q(1900, 150), [("paint", RRED), ("paint", CREAM)], cuts, pick)
    # 屋頂正中央一顆大寶石，兩端插旗子
    crystal((0, 174, 0), (0, 1, 0), 17.0, 46.0, GTEAL, 6, rot=0.5)
    for sx, col in ((-1, GPINK), (1, YEL)):
        x = sx * 112
        tube("paint", DWOOD, line((x, 176, 0), (x, 206, 0), 3), 1.8, Q(6, 4), (1, 0, 0))
        flag = lambda P, x=x: extrude(smax(seg2(P[:, 0], P[:, 1], x, 199, x + sx * 26, 194) - 6.0 + 3.2 * np.clip(np.abs(P[:, 0] - x) / 26, 0, 1), np.sign(sx) * (x - P[:, 0]), 1.0), P[:, 2], 0.0, 1.4, 1.2)
        field(flag, (min(x, x + sx * 30) - 2, 186, -3), (max(x, x + sx * 30) + 2, 208, 3), 0.5, Q(160, 30), ("paint", col), thin=nm.LOW)
    # 售票亭：月台右後方的青藍小亭，前面一扇發光的售票窗和小檯子（沒有門，不會像臉）
    booth = rbox((70, 56, -14), (38, 34, 30), 14.0)
    field(booth, (30, 20, -46), (110, 92, 18), 1.1, Q(800, 100), ("paint", BLUE))
    hood = lambda P: smax(ellipsoid((70, 88, -14), (44, 20, 36))(P), 88 - P[:, 1], 3.0)
    field(hood, (24, 84, -52), (116, 110, 24), 1.0, Q(500, 70), ("paint", RRED))
    field(rbox((70, 62, 16.5), (19, 17, 2.5), 6.0), (49, 43, 12), (91, 81, 20), 0.6, Q(240, 40), ("paint", WOOD))
    field(rbox((70, 63, 18.5), (14.5, 12.5, 1.5), 5.0), (54, 49, 16), (86, 77, 21), 0.5, Q(140, 24), ("glow", CREAM), thin=nm.LOW)
    field(rbox((70, 45, 22), (22, 2.5, 7), 2.2), (46, 41, 14), (94, 49, 30), 0.6, Q(120, 20), ("paint", WOOD))
    # 屋簷下一排燈泡
    for x in (np.linspace(-100, 100, 6) if not nm.LOW else ()):
        ball("glow", CREAM, (float(x), 116, 86), (4.5, 4.5, 3), 8, 5)


# ================= mn-tower 井架觀景塔、mn-tower-wheel 大轉輪 =================
TOWER_HUB = (0.0, 330.0, 0.0)  # mn-tower-wheel 的原點放在這裡


def tower():
    # 四根往上收的木柱（下粗上細），兩道深木橫箍、交叉斜撐
    feet = [(sx * 72, sz * 56) for sx in (-1, 1) for sz in (-1, 1)]
    for fx, fz in feet:
        path = line((fx, -2, fz), (fx * 0.48, 256, fz * 0.54), 6)
        tube("paint", WOOD, path, np.linspace(10, 7, 6), Q(10, 6), (0, 1, 0), caps=False)
    at = lambda f, y: (f[0] * (1 - 0.52 * (y + 2) / 258), y, f[1] * (1 - 0.46 * (y + 2) / 258))
    for y in (Q((80, 170), (110,))):
        pts = [at(f, y) for f in ((-72, -56), (72, -56), (72, 56), (-72, 56), (-72, -56))]
        for a, b in zip(pts, pts[1:]):
            tube("paint", DWOOD, line(a, b, 2), 4.2, Q(8, 5), (0, 1, 0))
    if not nm.LOW:
        for (f0, f1) in (((-72, 56), (72, 56)), ((-72, -56), (72, -56)), ((72, -56), (72, 56)), ((-72, -56), (-72, 56))):
            for y0, y1 in ((8, 80), (80, 170)):
                tube("paint", DWOOD, line(at(f0, y0), at(f1, y1), 2), 3.0, 6, (0, 1, 0))
                tube("paint", DWOOD, line(at(f1, y0), at(f0, y1), 2), 3.0, 6, (0, 1, 0))
    # 觀景台：深木圓台，外圈紅色圓欄杆
    deck = revolve(lambda rr, y: rbox2(rr, y, 0, 258, 80, 7, 6))
    field(deck, (-82, 249, -82), (82, 267, 82), 1.0, Q(700, 90), ("paint", DWOOD))
    ptorus("paint", RRED, (0, 290, 0), 76, 3.6, Q(48, 16), Q(8, 5), "y")
    for k in range(Q(10, 4)):
        a = TAU * (k + 0.5) / Q(10, 4)
        tube("paint", WOOD, line((math.cos(a) * 76, 264, math.sin(a) * 76), (math.cos(a) * 76, 290, math.sin(a) * 76), 2), 2.6, Q(6, 4), (1, 0, 0), caps=False)
    # 托住轉軸的兩根木柱與深藍轉軸，兩端黃色軸蓋
    hx, hy, hz = TOWER_HUB
    for sz in (-1, 1):
        field(rbox((0, 300, sz * 22), (9, 42, 6), 5.0), (-11, 256, sz * 22 - 8), (11, 344, sz * 22 + 8), 0.9, Q(300, 40), ("paint", WOOD))
    tube("paint", NAVY, line((0, hy, -30), (0, hy, 30), 3), 4.5, Q(10, 6), (1, 0, 0))
    for sz in (-1, 1):
        ball("paint", YEL, (0, hy, sz * 30), (6.5, 6.5, 4), Q(10, 6), Q(5, 3))
    # 觀景台下掛一圈燈泡
    for k in range(Q(12, 0)):
        a = TAU * k / 12
        ball("glow", CREAM, (math.cos(a) * 80, 249, math.sin(a) * 80), 4.2, 8, 5)


def tower_wheel():
    # 紅色輪圈（中間一道溝，前後兩圈）、六根輻條、黃色輪轂
    for z in ((-3.6, 3.6) if not nm.LOW else (0.0,)):
        ptorus("paint", RRED, (0, 0, z), 46, Q(4.6, 6.0), Q(44, 16), Q(8, 4), "z")
    if not nm.LOW:
        field(lambda P: extrude(np.abs(np.hypot(P[:, 0], P[:, 1]) - 43) - 3.0, P[:, 2], 0.0, 3.4, 1.6), (-48, -48, -5), (48, 48, 5), 0.8, 500, ("paint", RRED))
    for k in range(6):
        a = TAU * k / 6 + 0.26
        tube("paint", RRED, line((math.cos(a) * 8, math.sin(a) * 8, 0), (math.cos(a) * 42, math.sin(a) * 42, 0), 2), 2.6, Q(8, 4), (0, 0, 1), caps=False)
    ball("paint", YEL, (0, 0, 0), (12, 12, 7), Q(14, 8), Q(7, 4))


# ================= mn-wheel 礦斗摩天輪 =================
WHEEL_HUB = (0.0, 240.0, 0.0)  # mn-wheel-ring 的原點放在這裡
RING_R = 170.0


def wheel():
    hx, hy, hz = WHEEL_HUB
    # 兩組 A 字支架（前後各一），底下圓胖的沙黃墩座，中間深藍轉軸
    for sz in (-1, 1):
        for sx in (-1, 1):
            tube("paint", WOOD, line((sx * 118, 4, sz * 46), (sx * 4, hy, sz * 36), Q(6, 3)), np.linspace(10, 7, Q(6, 3)), Q(10, 5), (0, 0, 1), caps=False)
            field(rbox((sx * 118, 8, sz * 46), (18, 9, 18), 8.0), (sx * 118 - 20, -2, sz * 46 - 20), (sx * 118 + 20, 18, sz * 46 + 20), 0.9, Q(120, 20), ("paint", SAND))
        tube("paint", DWOOD, line((-78, 84, sz * 43), (78, 84, sz * 43), 2), 4.2, Q(8, 5), (0, 1, 0))
        if not nm.LOW:
            tube("paint", DWOOD, line((-40, 162, sz * 40), (40, 162, sz * 40), 2), 3.6, 8, (0, 1, 0))
    tube("paint", NAVY, line((0, hy, -44), (0, hy, 44), 3), 6.0, Q(12, 6), (1, 0, 0))
    for sz in (-1, 1):
        ball("paint", YEL, (0, hy, sz * 44), (9, 9, 5), Q(12, 6), Q(6, 3))


def bucket(cx, cy, col):
    """水桶造型的礦斗：下窄上寬的圓桶、黃色桶口、提把往上掛在轉軸上（pivot 在 (cx, cy)）。"""
    top = cy - 14
    body = revolve(lambda rr, y: smax(smax(rr - (14 + 5 * np.clip((y - (top - 34)) / 34, 0, 1)), (top - 34) - y, 5.0), y - top, 3.0), (cx, 0, 0))
    field(body, (cx - 21, top - 36, -21), (cx + 21, top + 2, 21), 0.9, Q(170, 34), ("paint", col))
    if nm.LOW:
        tube("paint", NAVY, line((cx, top, 0), (cx, cy, 0), 2), 2.0, 4, (1, 0, 0), caps=False)
        return
    ptorus("paint", YEL, (cx, top, 0), 19, 2.6, 16, 5, "y")
    arc = [(cx + math.cos(t) * 19, top + math.sin(t) * 14, 0) for t in np.linspace(0, math.pi, 6)]
    tube("paint", NAVY, arc, 1.8, 5, (0, 0, 1), caps=False)
    tube("paint", NAVY, line((cx, cy - 1, 0), (cx, cy - 12, 0), 2), 1.8, 5, (1, 0, 0), caps=False)
    tube("paint", NAVY, line((cx, cy, -26), (cx, cy, 26), 2), 2.6, 6, (1, 0, 0), caps=False)


def wheel_ring():
    # 前後兩圈：外圈紅、內圈黃，八根輻條，正面一圈燈泡
    for z in (-24, 24):
        ptorus("paint", RRED, (0, 0, z), RING_R, 5.5, Q(64, 18), Q(7, 4), "z")
        if not nm.LOW:
            ptorus("paint", YEL, (0, 0, z), 140, 3.6, 48, 5, "z")
        for k in range(8):
            a = TAU * k / 8 + TAU / 16
            tube("paint", CREAM, line((math.cos(a) * 12, math.sin(a) * 12, z), (math.cos(a) * RING_R, math.sin(a) * RING_R, z), 2), 2.6, Q(6, 3), (0, 0, 1), caps=False)
    # 輪轂：黃色圓餅，兩面中間發光
    field(lambda P: extrude(np.hypot(P[:, 0], P[:, 1]) - 20, P[:, 2], 0.0, 30.0, 8.0), (-22, -22, -32), (22, 22, 32), 1.0, Q(360, 40), ("paint", YEL))
    for sz in (-1, 1):
        ball("glow", CREAM, (0, 0, sz * 30.5), (9, 9, 3), Q(12, 6), Q(4, 2))
    for k in range(Q(16, 0)):
        a = TAU * k / 16
        ball("glow", CREAM, (math.cos(a) * RING_R, math.sin(a) * RING_R, 30.5), 4.6, 6, 4)
    # 八個礦斗：轉軸穿過前後兩圈，礦斗吊在中間
    cols = (BLUE, GPINK, GTEAL, GPURP)
    for k in range(8):
        a = TAU * k / 8
        bucket(math.cos(a) * RING_R, math.sin(a) * RING_R, cols[k % 4])


# ================= 小屋 =================
def shop_a():
    # 紀念品店：奶油色圓胖屋身（底下一圈岩紅腳）、礦工帽屋頂（黃色圓頂、沙黃帽脊、帽簷）、側邊一盞礦燈
    body = rbox((0, 48, 0), (58, 48, 50), 22.0)
    field(body, (-60, -2, -52), (60, 98, 52), 1.2, Q(1100, 130), [("paint", RRED), ("paint", CREAM)], [((0, 14, 0), (0, 1, 0))], lambda C: (C[:, 1] > 14).astype(int))

    def hat(P):
        dome = smax(ellipsoid((0, 90, 0), (64, 60, 58))(P), 90 - P[:, 1], 5.0)
        ridge = smax(ellipsoid((0, 90, 0), (12, 69, 64))(P), 96 - P[:, 1], 4.0)
        brim = revolve(lambda rr, y: rbox2(rr, y, 0, 94, 76, 5.5, 5.0))(P)
        return smin(smin(dome, ridge, 6.0), brim, 6.0)
    cuts = [((-11, 0, 0), (1, 0, 0)), ((11, 0, 0), (1, 0, 0))]
    pick = lambda C: ((np.abs(C[:, 0]) < 11) & (C[:, 1] > 104)).astype(int)
    field(hat, (-78, 86, -78), (78, 162, 78), 1.2, Q(1500, 180), [("paint", YEL), ("paint", SAND)], cuts, pick)
    # 礦燈轉向右前方的側面（不放在正面門窗上方，免得像臉）
    a, e = math.radians(62), math.radians(30)
    u = V3((math.sin(a) * math.cos(e), math.sin(e), math.cos(a) * math.cos(e)))
    p = V3((0, 90, 0)) + u * V3((64, 60, 58))
    n = unit(u / V3((64, 60, 58)))
    field(cone(tuple(p - n * 6), tuple(p + n * 9), 12, 11), tuple(p - 22), tuple(p + 22), 0.7, Q(300, 40), ("paint", NAVY))
    ball("glow", CREAM, tuple(p + n * 9.5), (9.5, 9.5, 3.2), Q(14, 8), Q(5, 3), basis(tuple(n), (0, 1, 0)))
    # 正面：門偏左、右邊一扇圓窗（同高度並排）；左邊帽簷上插一小叢寶石
    door = decal(body, lambda P: rbox2(P[:, 0], P[:, 1], -24, 32, 17, 32, 15), 3.4, 2.0, lambda P: P[:, 2] - 20)
    field(door, (-44, -2, 20), (-4, 66, 58), 0.8, Q(320, 60), ("paint", DWOOD), thin=nm.LOW)
    sdisc("paint", WOOD, body, (26, 46, 50), (0, 0, 1), 16.0, 1.2, Q(26, 10), Q(2, 1))
    sdisc("glow", CREAM, body, (26, 46, 50), (0, 0, 1), 12.0, 2.4, Q(24, 10), Q(2, 1))
    sdisc("paint", WOOD, body, (58, 48, -10), (1, 0, 0), 13.0, 1.2, Q(22, 8), Q(2, 1))
    sdisc("glow", CREAM, body, (58, 48, -10), (1, 0, 0), 9.5, 2.4, Q(20, 8), Q(2, 1))
    for b, ax, r, L, col in (((-52, 96, 34), (-0.3, 1, 0.3), 7.0, 22.0, GPINK), ((-40, 96, 46), (0.1, 1, 0.5), 5.5, 16.0, GTEAL))[:Q(2, 1)]:
        crystal(b, ax, r, L, col, 6)


def shop_b():
    # 果汁攤：鼓鼓的木桶屋身、深木桶箍；正面一扇發光的點餐窗，上面粉紅條紋小雨棚，下面小檯子；頂上條紋大傘
    def barrel(P):
        rr, y = np.hypot(P[:, 0], P[:, 2]), P[:, 1]
        a = np.arctan2(P[:, 2], P[:, 0])
        t = np.clip(y / 122, 0, 1)
        r = 58 + 9 * np.sin(math.pi * t) + 0.9 * np.cos(18 * a)
        return smax(smax(rr - r, -y, 3.0), y - 122, 6.0)
    field(barrel, (-70, -2, -70), (70, 124, 70), 1.2, Q(1300, 150), ("paint", WOOD))
    for y in (16, 106):
        rr = 58 + 9 * math.sin(math.pi * y / 122)
        ptorus("paint", DWOOD, (0, y, 0), rr + 0.4, 3.6, Q(44, 14), Q(6, 3), "y")
    win = decal(barrel, lambda P: rbox2(P[:, 0], P[:, 1], 0, 66, 30, 20, 10), 2.6, 2.0, lambda P: P[:, 2] - 30)
    field(win, (-34, 44, 30), (34, 90, 72), 0.8, Q(300, 50), ("glow", CREAM), thin=nm.LOW)
    field(rbox((0, 44, 66), (34, 3, 9), 2.5), (-36, 39, 55), (36, 49, 77), 0.7, Q(200, 30), ("paint", DWOOD))
    cuts, look, pickx = nm.stripes_by_x(36, 6, (GPINK, CREAM))
    look = [("paint", GPINK), ("paint", CREAM)]
    field(nm.awning(36, (58, 96), (82, 84), 2.6, 6, 4.0), (-38, 78, 54), (38, 100, 90), 0.7, Q(420, 40), look, cuts, pickx)
    # 桶蓋、傘柄與條紋大傘
    field(revolve(lambda rr, y: rbox2(rr, y, 0, 125, 56, 4, 3.5)), (-58, 119, -58), (58, 131, 58), 1.0, Q(260, 40), ("paint", DWOOD))
    tube("paint", DWOOD, line((0, 126, 0), (0, 186, 0), 3), 3.0, Q(8, 5), (1, 0, 0))

    def umb(P):
        rr, y = np.hypot(P[:, 0], P[:, 2]), P[:, 1]
        a = np.arctan2(P[:, 2], P[:, 0])
        R = 76 + 4 * np.abs(np.cos(4 * a))
        t = np.clip(rr / R, 0, 1.2)
        top = 182 - 34 * t ** 1.4
        return smax(np.abs(y - top + 2) - 3.0, rr - R, 3.0)
    sec = Q(8, 4)
    cutsu = [((0, 0, 0), (math.cos(TAU * k / sec + 0.4), 0, math.sin(TAU * k / sec + 0.4))) for k in range(sec // 2)]
    picku = lambda C: (np.floor(((np.arctan2(C[:, 2], C[:, 0]) - 0.4 + math.pi / 2) % TAU) / (TAU / sec)).astype(int) % 2)
    field(umb, (-82, 140, -82), (82, 188, 82), 1.0, Q(1100, 90), [("paint", GPINK), ("paint", CREAM)], cutsu, picku, thin=nm.LOW)
    ball("paint", YEL, (0, 188, 0), 5.5, Q(10, 6), Q(5, 3))


# ================= 大寶石叢 =================
def gem_cluster(h, crystals, base):
    # 底座是一顆矮胖的圓岩塊（不是扁盤子），寶石從岩塊裡長出來
    (bc, brad) = base
    mound = lambda P: smax(smin(ellipsoid(bc, brad)(P), ellipsoid(V3(bc) + V3((brad[0] * 0.45, 0, -brad[2] * 0.3)), V3(brad) * 0.7)(P), brad[1] * 0.4), -P[:, 1], 3.0)
    lo, hi = V3(bc) - V3(brad) - 3, V3(bc) + V3(brad) + 3
    lo[1] = -2
    field(mound, tuple(lo), tuple(hi), max(0.6, brad[1] / 18), Q(300, 50), ("paint", ROCK))
    for b, ax, r, L, col in crystals if not nm.LOW else crystals[:3]:
        crystal(b, ax, r, L, col, 6, rot=0.4)


def gem_a():
    gem_cluster(220, (((0, 10, 0), (0.05, 1, 0.08), 34.0, 212.0, GTEAL), ((-40, 8, 12), (-0.55, 1, 0.2), 25.0, 140.0, GPURP),
                      ((42, 8, 6), (0.5, 1, 0.15), 26.0, 150.0, GPINK), ((14, 6, 36), (0.2, 1, 0.8), 17.0, 84.0, GPURP),
                      ((-24, 6, -30), (-0.3, 1, -0.6), 19.0, 96.0, GPINK), ((64, 4, -18), (0.9, 1, -0.3), 13.0, 62.0, GTEAL)),
                (((0, 0, 0), (52, 40, 40))))


def gem_b():
    gem_cluster(130, (((0, 6, 0), (0.1, 1, 0.05), 22.0, 124.0, GPURP), ((-26, 5, 8), (-0.6, 1, 0.2), 16.0, 80.0, GTEAL),
                      ((26, 5, 4), (0.55, 1, 0.1), 16.0, 86.0, GPINK), ((6, 4, 24), (0.15, 1, 0.9), 11.0, 48.0, GTEAL),
                      ((-14, 4, -20), (-0.3, 1, -0.7), 11.0, 52.0, GPINK)),
                (((0, 0, 0), (33, 25, 26))))


def gem_c():
    gem_cluster(70, (((0, 3, 0), (0.1, 1, 0.05), 13.0, 67.0, GPINK), ((-15, 3, 4), (-0.6, 1, 0.2), 9.5, 42.0, GTEAL),
                     ((15, 3, 2), (0.6, 1, 0.1), 9.5, 46.0, GPURP), ((3, 2, 14), (0.15, 1, 0.9), 7.0, 26.0, GPURP)),
                (((0, 0, 0), (19, 14, 15))))


# ================= 岩柱與岩塊 =================
def pillar(H, R0, ntier, seed):
    """圓潤分層的岩柱：一層一層鼓起來（層與層之間收一道溝），色帶剛好落在溝上，整齊的水平大帶；頂上平平圓圓。"""
    Ht = H / ntier

    def f(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        a = np.arctan2(z, x)
        rr = np.hypot(x, z / 0.82)
        s = np.clip(y, 0, H) / Ht
        fr = s - np.floor(s)
        tier = np.floor(s)
        R = R0 * (1 - 0.2 * y / H) * (1 + 0.05 * np.cos(2 * a + seed + tier * 0.9) + 0.035 * np.cos(3 * a - seed))
        R = R + 0.09 * R0 * np.sin(math.pi * fr) ** 0.7 - 0.05 * R0
        R = R + 0.12 * R0 * np.exp(-np.maximum(y, 0) / (0.06 * H))
        return smax(smax((rr - R) * 0.72, -y, 4.0), y - H, 0.14 * R0)
    bands = [Ht * k for k in range(1, ntier)]
    cuts = [((0, b, 0), (0, 1, 0)) for b in bands]
    cols = [("paint", RRED), ("paint", ROCK), ("paint", SAND)]

    def pick(C):
        t = np.searchsorted(bands, C[:, 1])
        return np.where(t >= ntier - 1, 2, t % 2)
    return f, cuts, cols, pick


def rock_a():
    f, cuts, cols, pick = pillar(420.0, 88.0, 6, 0.7)
    field(f, (-112, -2, -94), (112, 422, 94), 2.0, Q(1650, 240), cols, cuts, pick)


def rock_b():
    f, cuts, cols, pick = pillar(230.0, 66.0, 4, 2.1)
    field(f, (-86, -2, -72), (86, 232, 72), 1.6, Q(1650, 240), cols, cuts, pick)


def rock_c():
    def f(P):
        d = smin(smin(ellipsoid((-10, 34, 0), (52, 46, 40))(P), ellipsoid((40, 22, 8), (34, 28, 28))(P), 12.0), ellipsoid((-48, 16, 12), (26, 20, 22))(P), 10.0)
        return smax(d, -P[:, 1], 4.0)
    field(f, (-78, -2, -44), (78, 82, 44), 1.1, Q(820, 160), [("paint", ROCK), ("paint", RRED)], [((0, 30, 0), (0, 1, 0))], lambda C: (C[:, 1] < 30).astype(int))


# ================= 仙人掌 =================
def flower(cen, r):
    cen = V3(cen)
    pet = [ellipsoid(tuple(cen + V3((math.cos(TAU * k / 5) * r * 0.62, 0, math.sin(TAU * k / 5) * r * 0.62))), (r * 0.5, r * 0.22, r * 0.5)) for k in range(5)]
    field(union(pet, 2.0), tuple(cen - r - 3), tuple(cen + r + 3), max(0.45, r / 16), Q(200, 40), ("paint", GPINK))
    ball("paint", YEL, tuple(cen + V3((0, r * 0.18, 0))), (r * 0.34, r * 0.2, r * 0.34), Q(10, 6), Q(5, 3))


def cactus_a():
    trunk = cone((0, 0, 0), (0, 124, 0), 24, 21)
    arms = [nm.chain([V3((0, 52, 0)), V3((34, 56, 0)), V3((40, 68, 0)), V3((40, 100, 0))], 13.0, 6.0),
            nm.chain([V3((0, 72, 0)), V3((-32, 74, 2)), V3((-38, 86, 2)), V3((-38, 112, 2))], 12.0, 6.0)]
    body = union([trunk] + arms, 9.0)

    def f(P):
        a = np.arctan2(P[:, 2], P[:, 0])
        return smax(body(P) - 0.9 * np.cos(10 * a), -P[:, 1], 3.0)
    field(f, (-56, -2, -28), (58, 148, 28), 1.0, Q(700, 140), ("paint", CACT))
    flower((0, 145, 0), 15.0)


def cactus_b():
    def f(P):
        a = np.arctan2(P[:, 2], P[:, 0])
        return smax(ellipsoid((0, 34, 0), (34, 38, 34))(P) - 1.3 * np.cos(9 * a), -P[:, 1], 4.0)
    field(f, (-38, -2, -38), (38, 74, 38), 0.8, Q(700, 140), ("paint", CACT))
    flower((0, 71, 0), 12.0)


# ================= 木箱、炸藥桶、礦燈、熱氣球 =================
def crate():
    # 木箱：圓角方塊，十二條邊上一圈凸起的深木框
    c0, half = V3((-18, 22, -2)), V3((24, 22, 24))
    field(rbox(tuple(c0), tuple(half), 5.0), (-44, -2, -28), (8, 46, 24), 0.8, Q(260, 50), ("paint", WOOD))

    def frame(P):
        q = np.sort(np.abs(P - c0) - half, axis=1)
        return smax(rbox(tuple(c0), tuple(half + 1.6), 5.5)(P), -(q[:, 1] + 5.0), 1.2)
    field(frame, (-45, -2, -29), (9, 47, 25), 0.7, Q(300, 50), ("paint", DWOOD))
    # 炸藥桶：紅桶、上下黃箍，正面一道黃色鋸齒火花；桶頂一條捲捲的引信，尾端發光
    surf = revolve(lambda rr, y: smax(smax(rr - (19 + 2.5 * np.sin(math.pi * np.clip(y / 50, 0, 1))), -y, 3.0), y - 50, 4.0), (24, 0, 6))
    field(surf, (2, -2, -16), (46, 52, 28), 0.8, Q(300, 50), [("paint", YEL), ("paint", RRED)],
          [((0, 9, 0), (0, 1, 0)), ((0, 41, 0), (0, 1, 0))], lambda C: ((C[:, 1] > 9) & (C[:, 1] < 41)).astype(int))
    zig = [(14, 24), (21, 32), (25, 20), (30, 30), (35, 19)]
    spark = decal(surf, lambda P: np.min([seg2(P[:, 0], P[:, 1], *zig[i], *zig[i + 1]) for i in range(4)], 0) - 2.4, 2.0, 1.5, lambda P: P[:, 2] - 14)
    field(spark, (8, 14, 14), (40, 36, 32), 0.5, Q(160, 30), ("paint", YEL), thin=nm.LOW)
    tube("paint", DWOOD, bez([(24, 49, 6), (24, 60, 6), (34, 62, 10), (32, 70, 12)], Q(8, 4)), 1.8, Q(6, 4), (1, 0, 0))
    ball("glow", YEL, (32, 72, 12), 4.0, Q(10, 6), Q(5, 3))


def lamp():
    # 木柱（底部微微外擴）、往前伸的橫臂、吊著一盞深藍帽的礦燈
    post = revolve(lambda rr, y: smax(smax(rr - (5.2 + 4 * np.exp(-np.maximum(y, 0) / 6)), -y, 2.0), y - 92, 3.0))
    field(post, (-11, -2, -11), (11, 94, 11), 0.6, Q(240, 50), ("paint", WOOD))
    tube("paint", WOOD, line((0, 86, 0), (0, 86, 26), 3), 3.0, Q(8, 5), (1, 0, 0))
    tube("paint", DWOOD, line((0, 86, 24), (0, 76, 24), 2), 1.2, Q(6, 4), (1, 0, 0), caps=False)
    lantern = revolve(lambda rr, y: smax(smax(rr - 7.5, 54 - y, 3.0), y - 74, 3.0), (0, 0, 24))
    field(lantern, (-10, 52, 14), (10, 76, 34), 0.5, Q(200, 40), [("paint", NAVY), ("glow", YEL), ("paint", NAVY)],
          [((0, 58, 0), (0, 1, 0)), ((0, 70, 0), (0, 1, 0))], lambda C: np.searchsorted([58.0, 70.0], C[:, 1]))
    if not nm.LOW:
        ball("paint", NAVY, (0, 75, 24), (9.5, 3, 9.5), 12, 4)


def balloon():
    # 條紋熱氣球：圓胖的淚滴形球皮（八條粉紅、黃相間的直條），底下木色籃子與四條繩
    env = union([sphere((0, 152, 0), 68), cone((0, 64, 0), (0, 118, 0), 16, 52)], 26.0)
    sec = 8
    cuts = [((0, 0, 0), (math.cos(TAU * k / sec), 0, math.sin(TAU * k / sec))) for k in range(sec // 2)]
    pick = lambda C: (np.floor((np.arctan2(C[:, 2], C[:, 0]) % TAU) / (TAU / sec)).astype(int) % 2)
    field(env, (-72, 46, -72), (72, 222, 72), 1.4, Q(1000, 150), [("paint", GPINK), ("paint", YEL)], cuts, pick)
    ptorus("paint", BLUE, (0, 62, 0), 15, 2.6, Q(20, 8), Q(6, 4), "y")
    field(rbox((0, 13, 0), (17, 13, 17), 5.0), (-19, -2, -19), (19, 28, 19), 0.7, Q(200, 30), ("paint", WOOD))
    for k in range(4):
        a = TAU * k / 4 + TAU / 8
        tube("paint", DWOOD, line((math.cos(a) * 15, 25, math.sin(a) * 15), (math.cos(a) * 14, 62, math.sin(a) * 14), 2), 1.1, Q(5, 3), (1, 0, 0), caps=False)


# ================= mn-mesa 遠景平頂山 =================
def mesa():
    """面數很少的參數曲面：橢圓斷面往上收、頂上平平的，紅、橘相間的水平色帶，頂蓋沙黃；沒有底。"""
    Rx, Rz, seg = 350.0, 150.0, 20
    prof = [(1.0, 0), (0.95, 64), (0.9, 128), (0.85, 192), (0.79, 254), (0.72, 300), (0.6, 318), (0.0, 322)]
    cols = [RRED, ROCK, RRED, ROCK, RRED, SAND, SAND]

    def pt(s, y, th):
        return V3((s * Rx * math.cos(th), y, s * Rz * math.sin(th)))

    def nrm(i, th):
        i0, i1 = max(i - 1, 0), min(i + 1, len(prof) - 1)
        ds = (prof[i1][0] - prof[i0][0]) / max(prof[i1][1] - prof[i0][1], 1e-6)
        dth = V3((-Rx * math.sin(th), 0, Rz * math.cos(th)))
        dy = V3((ds * Rx * math.cos(th), 1, ds * Rz * math.sin(th)))
        n = np.cross(dy, dth)
        n = unit(n)
        if n @ V3((math.cos(th), 0, math.sin(th))) < 0 and prof[i][0] > 0.3:
            n = -n
        return n
    for i in range(len(prof) - 1):
        Vs, Ns, Fs = [], [], []
        for k, idx in enumerate((i, i + 1)):
            s, y = prof[idx]
            for j in range(seg):
                th = TAU * j / seg
                Vs.append(pt(s, y, th))
                n = nrm(idx, th)
                if s == 0.0:
                    n = V3((0, 1, 0))
                Ns.append(n)
        for j in range(seg):
            jn = (j + 1) % seg
            Fs += [(j, jn, seg + jn), (j, seg + jn, seg + j)]
        emit("paint", cols[i], Vs, Ns, Fs)


BUILDS = {
    "mn-sign": sign,
    "mn-arch": arch,
    "mn-cart": cart,
    "mn-rail": rail,
    "mn-trestle": trestle,
    "mn-station": station,
    "mn-tower": tower,
    "mn-tower-wheel": tower_wheel,
    "mn-wheel": wheel,
    "mn-wheel-ring": wheel_ring,
    "mn-shop-a": shop_a,
    "mn-shop-b": shop_b,
    "mn-gem-a": gem_a,
    "mn-gem-b": gem_b,
    "mn-gem-c": gem_c,
    "mn-rock-a": rock_a,
    "mn-rock-b": rock_b,
    "mn-rock-c": rock_c,
    "mn-cactus-a": cactus_a,
    "mn-cactus-b": cactus_b,
    "mn-crate": crate,
    "mn-lamp": lamp,
    "mn-balloon": balloon,
    "mn-mesa": mesa,
}
# 遠景只有一個版本：-low 就是同一個
SAME_LOW = ("mn-mesa",)
REACH = {"mn-sign": 22.0, "mn-arch": 18.0, "mn-station": 16.0, "mn-tower": 16.0, "mn-wheel": 16.0, "mn-wheel-ring": 12.0, "mn-mesa": 30.0,
         "mn-rock-a": 24.0, "mn-rock-b": 18.0, "mn-lamp": 5.0, "mn-crate": 6.0, "mn-cart": 7.0, "mn-rail": 5.0, "mn-trestle": 6.0,
         "mn-gem-c": 6.0, "mn-cactus-b": 6.0, "mn-tower-wheel": 6.0}
# 不做去隱藏面的（沒有底、本來就很省的遠景）
NO_CULL = ("mn-mesa",)


def main():
    """精細版寫到 -- 後面的 <場景>.scene.json，-low 版寫到 <場景>.low.json（forge.js 打包成 mine-low.bin）。"""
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
