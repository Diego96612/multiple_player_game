"""會發光的蘑菇精靈村：森林 S 彎的跨路大招牌、蘑菇拱門、精靈小屋、樹屋、磨坊、發光蘑菇與林間小物，打包成 models/fairy.bin。

風格和巨人的夜市、海盜港是同一款遊戲（docs/CARTOON-STYLE.md）：又大又圓的玩具感、乾淨的大色塊、大圓角、平滑法線，
縮到很小也認得出輪廓；這張是黃昏剛入夜的魔法森林，蘑菇和小燈會發光。全部原創：蘑菇不用紅底白點、沒有眼睛和臉，
傘面一律寬扁（寬大於高）、柄短胖、下寬上窄；不把日常物品放大成巨物（那是夜市的特色）。

雕塑工具（隱函數、surface nets、減面、經緯球、烘遮蔽、去隱藏面）直接借用 nightmarket.py：
讀進它的程式碼但不執行它最後的 main()，所以夜市與海盜港的模型完全不受影響。

座標和遊戲一樣（y 向上），單位是世界單位（車長約 45；這張路寬 440、半寬 220），正面朝 +z、x 是寬，原點在底部中央；例外：
- fv-sign：原點在路面中央、高度 0，沿 x 橫跨；兩棵樹幹柱子內側離中央 280（內側淨寬 560），x 在 ±280 內的東西都在 y≥160，柱腳到 y=-40
- fv-arch：原點在路面中央、高度 0，沿 x 橫跨；地面到 y=190 之間離中央 262 以內沒有東西，腳到 y=-30，沿 z 厚約 60
- fv-bridge-tower：原點在橋面中央、高度 0，沿 x 橫跨；兩根樹幹內側離中央 256，腳到 y=-120，橫梁下緣在 y≥180
- fv-mill-blades：原點在轉軸中心，葉片在 x、y 平面，繞 z 軸轉；裝在 fv-mill 的 MILL_HUB（轉軸頭）上

零件（名稱｜大小｜面數上限：精細／手機）：
- fv-sign 跨路大招牌（兩棵彎彎的胖樹幹、相連的樹枝、深紫圓角牌、「精靈村」黃色圓胖立體字、發光果實）｜寬約 720、高約 400｜20,000／2,400
- fv-arch 兩朵大蘑菇相靠的拱門（藤蔓相連、傘下發光、掛發光花苞）｜寬約 650、高約 330｜6,000／800
- fv-house-a 蘑菇屋（奶油色圓胖屋身、青綠波浪大傘屋頂、發光淡黃小點）｜寬約 176、高約 165｜5,000／650
- fv-house-b 橡實屋（橘色蛋形高屋身、木色橡實帽屋頂加捲捲的蒂頭）｜寬約 140、高約 220｜同上
- fv-house-c 樹墩屋（矮胖的樹墩屋身加樹根、六片大葉子屋頂、小煙囪）｜寬約 180、高約 180｜同上
- fv-tree-house 大胖樹上的樹屋（繞樹的階梯、圓陽台、粉紅傘頂小屋、掛燈）｜寬約 270、高約 420｜12,000／1,400
- fv-mill 花瓣風車磨坊的塔身（不含葉片）｜高約 270｜和 fv-mill-blades 合計 6,000／800
- fv-mill-blades 五片花瓣葉片與發光花心｜直徑約 210
- fv-shroom-a 寬帽緣的尖帽大蘑菇（紫傘粉環紋）｜高 260｜3,000／400
- fv-shroom-b 三層扁平層疊的蘑菇（青綠）｜高 150｜1,800／280
- fv-shroom-c 圓鐘形小蘑菇（橘傘、發光淡黃小點）｜高 70｜1,800／280
- fv-shroom-group 一叢小蘑菇｜寬約 80｜900／180
- fv-tree-a、fv-tree-b 圓球樹冠的卡通樹｜高 240、170｜1,800／280
- fv-pine 三層圓胖的卡通松樹｜高約 230｜1,800／280
- fv-flower 會發光的大花｜高約 90｜900／180
- fv-bush 雲朵形灌木｜寬約 60｜900／180
- fv-stump 樹墩與圓石｜寬約 70｜900／180
- fv-lamp 藤蔓彎成的路燈，掛鈴蘭燈｜高約 95｜900／180
- fv-bridge-tower 吊橋塔柱一組（兩根胖樹幹加橫梁）｜寬約 640、高約 265｜6,000／800
- fv-hill 遠景圓丘加樹影｜寬約 600、高約 180｜400，-low 就是同一個
名稱加 -low 的是手機版，只放在 <場景>.low.json（forge.js 打包成 fairy-low.bin），主檔只放精細版。

材質鍵只用兩種：paint（一般上色，顏色在頂點色，烘了淡淡的遮蔽）與 glow（自體發光，不烘遮蔽）。
顏色只有青綠 0x2fd0b0、葉綠 0x46b85a、深綠 0x1f6b52、紫 0x8a5cf0、深紫 0x3a2470、粉 0xff8ac0、橘 0xff9a3c、
奶油 0xfff0c8、木色 0xb9793f、深木 0x5e3a26、發光黃 0xffe66b。

試做只建幾個：KART_ONLY=fv-sign,fv-sign-low 再直接用 Blender 跑這支（輸出到命令列 -- 後面第一個參數）。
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
basis, local, yaw, V3 = nm.basis, nm.local, nm.yaw, nm.V3
TAU = math.tau

# 調色盤（只有這些）
TEAL = 0x2FD0B0
LEAF = 0x46B85A
DGREEN = 0x1F6B52
PURPLE = 0x8A5CF0
DPURPLE = 0x3A2470
PINK = 0xFF8AC0
ORANGE = 0xFF9A3C
CREAM = 0xFFF0C8
WOOD = 0xB9793F
DWOOD = 0x5E3A26
GLOW = 0xFFE66B
PALETTE = (TEAL, LEAF, DGREEN, PURPLE, DPURPLE, PINK, ORANGE, CREAM, WOOD, DWOOD, GLOW)


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if nm.LOW else hi


# ================= 共用小工具 =================
def tube(key, color, path, r, n=None, up=(0, 0, 1), closed=False, caps=True):
    """沿著密集的路徑點掃出圓管（藤蔓、吊繩），法線用網格算出（平滑），兩端是圓圓的帽子；r 可以每點不同。"""
    n = n or Q(12, 6)
    path = np.asarray(path, float)
    T = (np.roll(path, -1, 0) - np.roll(path, 1, 0)) if closed else np.gradient(path, axis=0)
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
    dU = (np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else np.gradient(P, axis=0)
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
    Ns = np.asarray(Ns, float)
    Ns /= np.maximum(np.linalg.norm(Ns, axis=1), 1e-9)[:, None]
    emit(key, color, Vs, Ns, Fs)


def bez(ctrl, m):
    """三次貝茲曲線取 m 點（ctrl 四個控制點）。"""
    p = [V3(q) for q in ctrl]
    out = []
    for i in range(m):
        t = i / (m - 1)
        out.append((1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t * t * p[2] + t ** 3 * p[3])
    return out


def limb(pts, r0, r1):
    """沿著密集路徑的圓管隱函數（樹幹、樹枝）：半徑從 r0 漸變到 r1，段與段接得很順，不會一節一節。"""
    pts = [V3(p) for p in pts]
    n = len(pts)
    rs = [r0 + (r1 - r0) * i / (n - 1) for i in range(n)]
    segs = [cone(pts[i], pts[i + 1], rs[i], rs[i + 1]) for i in range(n - 1)]

    def f(P):
        d = segs[0](P)
        for g in segs[1:]:
            d = np.minimum(d, g(P))
        return d
    return f


def blend(parts):
    """[(隱函數, 平滑量)] 依序平滑聯集。"""
    def f(P):
        d = parts[0][0](P)
        for g, k in parts[1:]:
            d = smin(d, g(P), k)
        return d
    return f


def bounds(lo, hi):
    return tuple(lo), tuple(hi)


# ---------- 蘑菇 ----------
def cap_local(R, H, lobes=0, amp=0.0, under=0.3, droop=0.14, zs=1.0, peak=1.0, thin=False):
    """蘑菇傘（本地座標，原點在傘底中心、y 向上）：寬扁的圓頂，傘緣圓圓往下收，傘底微微往上凹；
    lobes>0 時傘緣是波浪邊；zs>1 時沿 z 壓扁（拱門用）；peak>1 時頂端尖一點（尖帽）。回傳 (傘, 傘底高度函數)。"""
    def ring(q):
        x, y, z = q[:, 0], q[:, 1], q[:, 2] * zs
        rr = np.hypot(x, z)
        Re = R * (1 + amp * np.cos(lobes * np.arctan2(z, x))) if lobes else np.full_like(rr, R)
        return rr, Re, y

    def ybot(t):
        return H * under * (1 - t * t) - H * droop * t * t

    def f(q):
        rr, Re, y = ring(q)
        t = rr / Re
        if peak > 1:
            # 尖帽：側面微微內凹地往上收，頂端由平滑聯集收圓
            prof = (1 - np.clip(t, 0, 1)) ** peak
            dome = smax((y - H * prof) * 0.7, (t - 1) * R, H * 0.12)
        else:
            dome = (np.hypot(t, y / H) - 1) * min(R, H)
        return smax(dome, ybot(np.minimum(t, 1.2)) - y, H * 0.16)

    def under_f(q):
        # 傘底發光的那一層：實心的一塊，下面比傘底低一點點露出來，上面藏在傘裡（去隱藏面會拿掉）
        rr, Re, y = ring(q)
        t = rr / Re
        if thin:  # 薄薄的一層（層疊蘑菇的小傘用）
            return smax(np.abs(y - ybot(t) + 0.8) - 2.2, rr - 0.86 * Re, 2.0)
        d = smax(rr - 0.84 * Re, ybot(np.minimum(t, 1)) - 2.6 - y, 2.0)
        return smax(d, y - H * under * 0.8, 2.0)
    return f, under_f


def stalk_local(rb, rt, h, flare=0.0):
    """蘑菇柄（本地座標，原點在底部中心）：短胖、下寬上窄，底部圓圓地往外鼓。"""
    def f(q):
        rr, y = np.hypot(q[:, 0], q[:, 2]), q[:, 1]
        t = np.clip(y / h, 0, 1)
        r = rt + (rb - rt) * (1 - t) ** 1.6 + flare * np.exp(-np.maximum(y, 0) / (0.14 * h))
        return smax(smax((rr - r) * 0.9, -y, 4.0), y - h, 4.0)
    return f


def dots_on(f, seeds, r, key="glow", color=GLOW, lift=0.9):
    """曲面上的小圓點：每個種子點先沿梯度投影到 f 的表面，再用那裡的法線貼一片正圓。"""
    for p in seeds:
        P = np.asarray([p], float)
        for _ in range(8):
            g = nm.grad(f, P, 0.05)
            P -= (f(P) / np.maximum((g * g).sum(1), 1e-9))[:, None] * g
        g = nm.grad(f, P, 0.05)[0]
        sdisc(key, color, f, tuple(P[0]), tuple(g / np.linalg.norm(g)), r, lift, Q(16, 8), Q(2, 1))


def glow_dots(key, color, f, cen, R, H, pts, r):
    """傘面上發光的淡黃小圓點：pts 是 (角度, 0～1 的高度比例)，從傘的上方外側投影貼到傘面上。"""
    cen = V3(cen)
    seeds = [cen + V3((math.cos(a) * R * (1 - s) * 1.05, H * (s + 0.25), math.sin(a) * R * (1 - s) * 1.05)) for a, s in pts]
    dots_on(f, seeds, r, key, color)


def decal(surf, d2, th=3.0, sink=1.0, front=None):
    """貼在曲面上的平面圖案（門、樹皮紋）：表面往外 th 厚、往內 sink 的一層殼，用平面外形 d2(P) 裁出來，邊緣圓角。"""
    def f(P):
        s = surf(P)
        d = smax(np.abs(s - (th - sink) / 2) - (th + sink) / 2, d2(P), 1.2)
        if front is not None:
            d = smax(d, -front(P), 1.0)
        return d
    return f


def window(f, p, normal, r, frame=WOOD, cross=True):
    """發光的圓窗：木框加發光淡黃玻璃，都投影到牆面上（正圓、不會有稜角）；cross 時加一副十字窗格（手機版省略）。"""
    sdisc("paint", frame, f, p, normal, r + 3.2, 1.2, Q(26, 10), Q(2, 1))
    sdisc("glow", GLOW, f, p, normal, r, 2.2, Q(24, 10), Q(2, 1))
    if cross and not nm.LOW:
        p, n = V3(p), V3(normal) / np.linalg.norm(normal)
        t = np.cross((0, 1, 0), n)
        t /= np.linalg.norm(t)
        b = np.cross(n, t)

        def d2(P):
            q = P - p
            u, v = q @ t, q @ b
            return np.maximum(np.minimum(np.abs(u) - 1.8, np.abs(v) - 1.8), np.hypot(u, v) - r - 0.6)
        fc = decal(f, d2, 3.8, 0.4, lambda P: (P - p) @ n + 14)
        field(fc, tuple(p - (r + 7)), tuple(p + (r + 7)), 0.45, 200, ("paint", frame))


def door(surf, x, y0, w, h, color, zmin=0.0, knob=True):
    """圓拱門：貼在屋身正面（+z）的曲面上；門把是一顆小圓球。"""
    d2 = lambda P: rbox2(P[:, 0], P[:, 1], x, y0 + h / 2, w, h / 2, w * 0.98)
    f = decal(surf, d2, 3.4, 2.0, lambda P: P[:, 2] - zmin)
    # 門是薄薄貼在牆上的一層：手機版也用細格子取，不然會破成碎片
    field(f, (x - w - 3, y0 - 3, zmin - 2), (x + w + 3, y0 + h + 3, zmin + 140), 0.8, Q(320, 60), ("paint", color), thin=nm.LOW)
    if knob and not nm.LOW:
        p = V3((x + w * 0.5, y0 + h * 0.42, zmin + 200))
        # 門把：從前面往回找到門的表面
        z = zmin + 200
        for _ in range(60):
            if f(np.array([[p[0], p[1], z]]))[0] < 0:
                break
            z -= 3.5
        ball("paint", GLOW, (p[0], p[1], z + 3.4), 2.8, Q(8, 5), Q(4, 3))


def glow_ball(p, r, seg=None, rings=None):
    ball("glow", GLOW, p, r, seg or Q(14, 6), rings or Q(8, 4))


def hang(p_top, length, r, vine=DGREEN, seg=None, rings=None):
    """一條細藤吊著一顆發光果實（燈）。"""
    p_top = V3(p_top)
    tube("paint", vine, [p_top, p_top - V3((0, length * 0.5, 0)), p_top - V3((0, length, 0))], 1.8, Q(6, 4), (1, 0, 0), caps=False)
    glow_ball(tuple(p_top - V3((0, length + r * 0.85, 0))), r, seg, rings)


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


# ================= fv-sign 跨路大招牌 =================
SIGN = {"inner": 280.0, "foot": -40.0, "yc": 266.0, "hw": 206.0, "hh": 58.0}
SIGN_TEXT = "精靈村"


def sign_trunk(sx):
    """一棵彎彎的胖樹幹：下粗上細、往外彎一點再往內彎進樹枝。"""
    return bez([(sx * 326, -40, 0), (sx * 318, 150, 0), (sx * 336, 280, 0), (sx * 282, 345, 0)], 26)


def sign():
    S = SIGN
    yc, hw, hh = S["yc"], S["hw"], S["hh"]
    # 兩棵樹幹、相連的大樹枝、樹根，全部融成一塊（接合處長出圓角）
    parts = []
    for sx in (-1, 1):
        parts.append((limb(sign_trunk(sx), 40.0, 22.0), 0.0))
        for dz, dx in ((-1, 0.4), (1, 0.4), (0, 1.0)):
            parts.append((cone((sx * 326, 10, 0), (sx * (326 + 34 * dx), -38, dz * 34), 17, 10), 12.0))
    branch = bez([(-288, 340, 0), (-130, 396, 0), (130, 396, 0), (288, 340, 0)], 30)
    parts.append((limb(branch, 21.0, 21.0), 16.0))
    wood = blend(parts)
    field(wood, (-375, -42, -72), (375, 420, 72), 1.6, Q(6200, 760), ("paint", WOOD))
    # 樹頂兩團圓胖的葉子，樹枝中央一小團
    leaves = []
    for sx in (-1, 1):
        leaves += [sphere((sx * 300, 360, 0), 46), sphere((sx * 262, 378, 14), 32), sphere((sx * 342, 350, -6), 34), sphere((sx * 318, 388, -14), 30)]
    leaves += [ellipsoid((0, 398, 0), (40, 20, 26)), ellipsoid((-30, 392, 8), (24, 15, 18)), ellipsoid((30, 392, 8), (24, 15, 18))]
    lf = union(leaves, 12.0)
    field(lf, (-385, 300, -60), (385, 440, 60), 1.5, Q(3200, 420), ("paint", LEAF))
    # 深紫圓角牌，用兩條藤吊在樹枝下；牌邊一圈青綠粗邊
    board = lambda P: extrude(rbox2(P[:, 0], P[:, 1], 0, yc, hw - 4, hh - 4, 40), P[:, 2], 0.0, 8.0, 6.0)
    field(board, (-hw - 2, yc - hh - 2, -10), (hw + 2, yc + hh + 2, 10), 1.3, Q(1100, 140), ("paint", DPURPLE))
    rim = lambda P: smax(np.abs(rbox2(P[:, 0], P[:, 1], 0, yc, hw - 4, hh - 4, 40)) - 7.5, np.abs(P[:, 2]) - 10.5, 6.0)
    field(rim, (-hw - 6, yc - hh - 6, -13), (hw + 6, yc + hh + 6, 13), 1.2, Q(1600, 220), ("paint", TEAL))
    for sx in (-1, 1):
        x = sx * 160
        tube("paint", DGREEN, bez([(x, yc + hh - 6, 0), (x + sx * 6, yc + hh + 14, 3), (x - sx * 4, 360, -3), (x, 392, 0)], Q(10, 4)), 4.0, Q(8, 5), (1, 0, 0))
    # 「精靈村」：圓胖的筆畫立體字，發光黃，後面墊一圈紫色粗描邊
    cell = 98.0
    segs = nm.glyph_segments(SIGN_TEXT, cell, 0.0, yc, 1.12)
    r = cell * 0.058
    d2 = nm.strokes2(segs, r, 1.6)
    tlo, thi = (-185, yc - cell / 2 - 10, 4), (185, yc + cell / 2 + 10, 22)
    letters = lambda P: extrude(d2(P[:, 0], P[:, 1]), P[:, 2], 14.5, 5.0, 4.6)
    field(letters, tlo, thi, 0.75, Q(5600, 560), ("paint", GLOW))
    outline = lambda P: extrude(d2(P[:, 0], P[:, 1]) - 3.4, P[:, 2], 10.5, 3.0, 2.6)
    field(outline, tlo, thi, 0.85, Q(2200, 200), ("paint", PURPLE))
    # 發光果實：樹枝下吊著，樹冠上也長幾顆
    for sx in (-1, 1):
        hang((sx * 236, 372, 0), 26, 10.5)
        for p in ((sx * 330, 336, 32), (sx * 268, 352, 38), (sx * 300, 398, 30)):
            glow_ball(p, 8.5)
    if not nm.LOW:
        for x in (-80, 80):
            glow_ball((x, 399, 18), 6.5)


# ================= fv-arch 蘑菇拱門 =================
ARCH = {"inner": 262.0, "clear": 190.0, "foot": -30.0}


def arch_stalk(sx):
    """拱門的蘑菇柄：粗胖的橢圓斷面（沿 z 半厚約 29），下寬上窄、底部鼓起；
    內側面固定在離中央 264，到 y=190 以上才往內彎，一路接進傘底。"""
    def f(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        t = np.clip((y + 30) / 350, 0, 1)
        rx = 56 - 20 * t + 10 * np.exp(-(y + 30) / 16)
        rz = 29 - 4 * t + 1.0 * np.exp(-(y + 30) / 16)
        bend = 112 * np.clip((y - 190) / 125, 0, 1.2) ** 1.6
        cx = sx * (264 + rx - bend)
        d = (np.hypot((x - cx) / rx, z / rz) - 1) * np.minimum(rx, rz) * 0.85
        return smax(smax(d, -30 - y, 4.0), y - 330, 6.0)
    return f


def arch():
    for sx, top, band, yc in ((-1, PURPLE, PINK, 300.0), (1, ORANGE, CREAM, 314.0)):
        # 寬大的傘：兩片在路中央上方相靠重疊（右邊那片高一點疊在上面），往內側微微傾斜，沿 z 壓扁成厚 60
        cen = V3((sx * 168, yc, 0))
        R = basis((0, 0, 1), (sx * math.sin(math.radians(-6)), math.cos(math.radians(6)), 0))
        Rc = 196.0
        cf, uf = cap_local(Rc, 84.0, 0, 0.0, under=0.3, droop=0.18, zs=Rc / 30.0)
        capw = local(cf, cen, R)
        stalk = arch_stalk(sx)
        # 柄和傘是同一塊實體（平滑聯集，接合處長出圓角）；顏色照離誰近分：柄奶油色、傘主色加外圈一道淺色環
        solid = lambda P, capw=capw, stalk=stalk: smin(capw(P), stalk(P), 16.0)
        loc = lambda C, cen=cen, R=R: (C - cen) @ R

        def pick(C, capw=capw, stalk=stalk, loc=loc):
            rim = loc(C)[:, 1] < 20.0
            return np.where(capw(C) < stalk(C) - 2.0, 1 + rim.astype(int), 0)
        xa, xb = sorted((sx * -40, sx * 400))
        cut = [(tuple(cen + R @ V3((0, 20.0, 0))), tuple(R @ V3((0, 1, 0))))]
        field(solid, (xa, -32, -36), (xb, 420, 36), 1.3, Q(1850, 190), [("paint", CREAM), ("paint", top), ("paint", band)], cut, pick)
        field(local(uf, cen, R), (xa, 250, -34), (xb, 340, 34), 1.4, Q(200, 30), ("glow", GLOW))
        # 傘緣下掛的小燈
        for x, y, L in (((113, yc + 30, 40), (40, yc + 4, 22)) if not nm.LOW else ()):
            hang((sx * x, y, 0), L, 7.0, DGREEN, 10, 5)
    # 藤蔓：兩根柄之間垂下一條，掛發光花苞（最低點也在 190 以上）
    vine = bez([(-226, 284, 22), (-80, 236, 27), (80, 236, 27), (226, 284, 22)], Q(22, 7))
    tube("paint", DGREEN, vine, 4.5, Q(8, 4), (0, 1, 0))
    for t in ((0.3, 0.5, 0.7) if not nm.LOW else (0.5,)):
        p = vine[int(round(t * (len(vine) - 1)))]
        hang((p[0], p[1] - 2, p[2]), 10, 7.0, DGREEN, Q(10, 6), Q(5, 3))
    for i in range(2, len(vine) - 2, 4) if not nm.LOW else ():
        p = vine[i]
        ball("paint", LEAF, (p[0], p[1] + 5, p[2] + 2), (9, 4, 6), 8, 4, basis((0.2, 1, 0.3), (1, 0, 0)))


# ================= 精靈小屋 =================
def house_a():
    # 奶油色圓胖屋身（下寬上窄的圓桶），頂上一把青綠波浪大傘
    body = revolve(lambda rr, y: smax(smax(rr - (60 - 9 * np.clip(y / 100, 0, 1) + 5 * np.exp(-y / 10)), -y, 4.0), y - 104, 10.0))
    field(body, (-68, -2, -68), (68, 106, 68), 1.2, Q(1100, 140), ("paint", CREAM))
    cf, uf = cap_local(86.0, 60.0, 9, 0.055, under=0.3, droop=0.2)
    capw = local(cf, (0, 100, 0), np.eye(3))
    field(capw, (-96, 80, -96), (96, 168, 96), 1.2, Q(1400, 170), ("paint", TEAL))
    field(local(uf, (0, 100, 0), np.eye(3)), (-80, 76, -80), (80, 124, 80), 1.2, Q(260, 40), ("glow", GLOW))
    pts = [(a, s) for a, s in ((0.3, 0.32), (1.4, 0.5), (2.4, 0.3), (3.6, 0.45), (4.6, 0.3), (5.5, 0.5), (0.9, 0.72), (3.0, 0.75), (5.0, 0.78))]
    glow_dots("glow", GLOW, capw, (0, 100, 0), 86, 60, pts if not nm.LOW else pts[:4], 7.0)
    # 正面：門偏左、右邊一扇十字窗；另一扇窗在右側面
    door(body, -24, 0, 18, 58, DWOOD, 30)
    a = math.atan2(30, 50)
    window(body, (math.sin(a) * 58, 52, math.cos(a) * 58), (math.sin(a), 0, math.cos(a)), 13.0)
    window(body, (55, 58, -26), (0.9, 0, -0.42), 11.0)


def house_b():
    # 橘色蛋形高屋身：底部切平、中段最胖，往上收
    def body(P):
        y = P[:, 1]
        k = 1 + 0.08 * np.clip((y - 70) / 80, 0, 1)
        e = ellipsoid((0, 78, 0), (64, 92, 60))(P * np.stack([k, np.ones_like(y), k], 1))
        return smax(e, -y, 6.0)
    field(body, (-70, -2, -66), (70, 172, 66), 1.2, Q(1200, 150), ("paint", ORANGE))
    # 木色橡實帽：圓頂加一圈胖胖的捲邊，帽頂一根捲捲的深木蒂頭
    cap = revolve(lambda rr, y: smin(smax((np.hypot(rr / 70.0, (y - 140) / 46.0) - 1) * 44, 132 - y, 6.0),
                                     np.hypot(rr - 64, y - 136) - 10.5, 6.0))
    field(cap, (-80, 120, -80), (80, 190, 80), 1.2, Q(1300, 160), ("paint", WOOD))
    tube("paint", DWOOD, bez([(0, 182, 0), (2, 200, 0), (14, 212, 2), (24, 206, 4)], Q(10, 4)), np.linspace(7, 4.5, Q(10, 4)), Q(10, 6), (0, 0, 1))
    # 正面：門偏左、右邊一扇十字窗；兩側面各一扇（高度不同）
    door(body, -24, 0, 18, 60, DWOOD, 30)
    a = math.atan2(30, 58)
    window(body, (math.sin(a) * 60, 88, math.cos(a) * 60), (math.sin(a), 0.1, math.cos(a)), 12.0)
    window(body, (62, 64, -12), (1, 0, -0.2), 10.0)
    window(body, (-60, 112, -18), (-1, 0.15, -0.3), 10.0)


def house_c():
    # 矮胖的樹墩屋身：幾道寬寬的樹皮溝，底部四條樹根往外伸
    def bark(P):
        rr, y = np.hypot(P[:, 0], P[:, 2]), P[:, 1]
        a = np.arctan2(P[:, 2], P[:, 0])
        r = 70 + 2.2 * np.cos(9 * a) + 9 * np.exp(-np.maximum(y, 0) / 12)
        return smax(smax(rr - r, -y, 4.0), y - 112, 8.0)
    roots = [cone((math.cos(a) * 60, 14, math.sin(a) * 60), (math.cos(a) * 92, -2, math.sin(a) * 92), 15, 8) for a in (0.5, 2.0, 3.6, 5.2)]
    body = blend([(bark, 0)] + [(g, 10.0) for g in roots])
    field(body, (-100, -2, -100), (100, 114, 100), 1.3, Q(1300, 160), ("paint", WOOD))
    # 六片大葉子屋頂：從中央往外往下垂，葉尖圓圓的，中間一顆圓頂
    leaves = [ellipsoid((0, 130, 0), (50, 24, 50))]
    for k in range(6):
        a = TAU * k / 6 + 0.25
        d = V3((math.cos(a), 0, math.sin(a)))
        # 每片葉子：根部窄、中段寬、葉尖圓，往外往下垂
        leaves.append(ellipsoid(tuple(V3((0, 126, 0)) + d * 56 + V3((0, -10, 0))), (48, 8.0, 27), basis(tuple(d + V3((0, -0.42, 0))), (0, 1, 0))))
    roof = union(leaves, 5.0)
    field(roof, (-104, 88, -104), (104, 158, 104), 1.2, Q(1300, 170), ("paint", LEAF))
    # 小煙囪：矮胖的深木圓管（頂上一圈厚邊），冒兩朵奶油色的煙
    ch = revolve(lambda rr, y: smin(smax(smax(rr - 13.0, 136 - y, 3.0), y - 166, 3.0), rbox2(rr, y, 0, 163, 16.5, 5.0, 4.5), 3.0), (32, 0, -27))
    field(ch, (12, 130, -47), (52, 170, -7), 0.9, Q(300, 40), ("paint", DWOOD))
    for p, rr in (((36, 180, -28), 8.5), ((46, 192, -30), 6.5)) if not nm.LOW else (((38, 182, -28), 8.5),):
        ball("paint", CREAM, p, rr, Q(12, 6), Q(6, 3))
    # 正面：門偏左、右邊一扇十字窗；另一扇窗在左後方的側面
    door(body, -26, 0, 20, 60, DWOOD, 30)
    a = math.atan2(36, 66)
    window(body, (math.sin(a) * 70, 60, math.cos(a) * 70), (math.sin(a), 0, math.cos(a)), 13.0)
    window(body, (-64, 64, -30), (-0.9, 0, -0.42), 11.0)


# ================= fv-tree-house 樹屋 =================
def tree_house():
    trunk_path = bez([(0, -2, 0), (6, 120, 0), (-8, 220, 0), (0, 330, 0)], 24)
    parts = [(limb(trunk_path, 56.0, 34.0), 0)]
    for a in (0.6, 2.2, 3.8, 5.3):
        parts.append((cone((math.cos(a) * 40, 22, math.sin(a) * 40), (math.cos(a) * 84, -2, math.sin(a) * 84), 22, 12), 14.0))
    for sx in (-1, 1):
        parts.append((limb(bez([(0, 300, 0), (sx * 40, 318, 0), (sx * 80, 300, 8), (sx * 100, 292, 10)], 10), 16, 9), 10.0))
    trunk = blend(parts)
    field(trunk, (-110, -2, -100), (110, 345, 100), 1.4, Q(2600, 320), ("paint", WOOD))
    crown = union([sphere((0, 352, 0), 74), sphere((-80, 330, 8), 56), sphere((82, 334, -6), 56), sphere((-10, 384, -10), 44), sphere((40, 372, 34), 44), sphere((-40, 360, 44), 40)], 14.0)
    field(crown, (-142, 270, -84), (142, 432, 90), 1.6, Q(2600, 320), ("paint", LEAF))
    # 圓陽台：繞樹一圈的木台，外圈一道矮矮的圓牆
    deck = revolve(lambda rr, y: smin(rbox2(rr, y, 50, 172, 46, 6, 5.5), rbox2(rr, y, 92, 186, 4.5, 14, 4.2), 3.0))
    field(deck, (-102, 162, -102), (102, 204, 102), 1.2, Q(1500, 180), ("paint", DWOOD))
    # 陽台上的小屋：奶油色圓胖屋身貼在樹幹前面，粉紅傘頂
    pod = rbox((0, 214, 48), (50, 40, 34), 26.0)
    field(pod, (-54, 170, 10), (54, 258, 86), 1.2, Q(900, 110), ("paint", CREAM))
    cf, uf = cap_local(66.0, 38.0, 8, 0.05, under=0.25, droop=0.2)
    field(local(cf, (0, 248, 44), np.eye(3)), (-74, 234, -26), (74, 292, 114), 1.2, Q(1000, 120), ("paint", PINK))
    door(pod, -16, 178, 14, 46, DWOOD, 60)
    window(pod, (22, 218, 82), (0, 0, 1), 10.0)
    # 繞樹往上的階梯：一塊塊圓角踏板，從右前方地面繞到陽台
    steps = []
    n = Q(10, 6)
    for i in range(n):
        t = i / (n - 1)
        a = 0.9 - t * 4.0
        y = 16 + t * 146
        rr = 70
        R = yaw(a + math.pi / 2)
        steps.append(rbox((math.sin(a) * rr, y, math.cos(a) * rr), (20, 4.5, 12), 4.0, R))
    field(union(steps), (-100, 6, -100), (100, 172, 100), 1.0, Q(1100, 120), ("paint", DWOOD))
    # 掛燈：從兩邊樹枝吊下來
    for p, L in (((-96, 290, 10), 34), ((98, 290, 10), 28), ((60, 300, 56), 40)) if not nm.LOW else (((-96, 290, 10), 34), ((98, 290, 10), 28)):
        hang(p, L, 9.0)


# ================= fv-mill 花瓣風車磨坊 =================
MILL_HUB = (0.0, 206.0, 86.0)  # fv-mill-blades 的原點放在這裡


def mill():
    def tower(rr, y):
        t = np.clip(y / 200, 0, 1)
        r = 64 - 20 * t + 4 * np.sin(math.pi * t) + 6 * np.exp(-np.maximum(y, 0) / 10)
        return smax(smax(rr - r, -y, 4.0), y - 206, 8.0)
    body = revolve(tower)
    cuts = [((0, 30, 0), (0, 1, 0))]
    field(body, (-74, -2, -74), (74, 208, 74), 1.3, Q(1300, 118), [("paint", WOOD), ("paint", CREAM)], cuts, lambda C: (C[:, 1] > 30).astype(int))
    cf, uf = cap_local(74.0, 66.0, 7, 0.05, under=0.25, droop=0.2, peak=1.25)
    field(local(cf, (0, 198, 0), np.eye(3)), (-84, 180, -84), (84, 270, 84), 1.2, Q(1100, 110), ("paint", PURPLE))
    glow_ball((0, 270, 0), 7.5)
    tube("paint", DWOOD, [(0, 206, 40), (0, 206, 60), (0, 206, 82)], 7.0, Q(10, 6), (0, 1, 0))
    door(body, 0, 0, 20, 64, DWOOD, 30)
    for y, a in ((120, 0.55), (150, -0.5)) if not nm.LOW else ((130, 0.55),):
        t = y / 200
        rr = 64 - 20 * t + 4 * math.sin(math.pi * t)
        window(body, (math.sin(a) * rr, y, math.cos(a) * rr), (math.sin(a), 0.1, math.cos(a)), 10.0)


def mill_blades():
    # 五片粉紅花瓣：圓胖的水滴形，微微往前凹成碗狀；中間一顆發光花心
    def petal(P, a):
        ca, sa = math.cos(a), math.sin(a)
        u = P[:, 0] * ca + P[:, 1] * sa
        v = -P[:, 0] * sa + P[:, 1] * ca
        w = 1 + 0.5 * np.clip((u - 30) / 70, 0, 1)
        d2 = (np.hypot((u - 62) / 46.0, v / (22.0 * w)) - 1) * 22.0
        d2 = smin(d2, seg2(u, v, 0, 0, 30, 0) - 11, 8.0)
        cup = 0.0025 * (u * u)
        return extrude(d2, P[:, 2] + cup - 0, 0.0, 4.2, 3.8)
    f = lambda P: union([lambda Q_, a=a: petal(Q_, a) for a in [TAU * k / 5 + math.pi / 2 for k in range(5)]], 4.0)(P)
    field(f, (-112, -112, -30), (112, 112, 10), 1.0, Q(1900, 220), ("paint", PINK))
    hub = lambda P: ellipsoid((0, 0, 6), (19, 19, 10))(P)
    field(hub, (-22, -22, -6), (22, 22, 18), 0.8, Q(240, 40), ("glow", GLOW))


# ================= 大型發光蘑菇 =================
def shroom_a():
    # 寬大的圓頂傘（寬 270、傘高約 125）、波浪邊，紫傘兩道粉紅環紋；短胖的柄下寬上窄
    st = revolve(lambda rr, y: stalk_local(46, 32, 136, 10)(np.stack([rr, y, 0 * y], 1)))
    field(st, (-62, -2, -62), (62, 138, 62), 1.2, Q(700, 70), ("paint", CREAM))
    cf, uf = cap_local(136.0, 128.0, 10, 0.035, under=0.22, droop=0.14)
    capw = local(cf, (0, 128, 0), np.eye(3))
    bands = [168.0, 184.0, 214.0, 228.0] if not nm.LOW else [176.0, 196.0]
    cuts = [((0, b, 0), (0, 1, 0)) for b in bands]
    pick = lambda C: (np.searchsorted(bands, C[:, 1]) % 2).astype(int)
    field(capw, (-150, 96, -150), (150, 262, 150), 1.3, Q(1000, 130), [("paint", PURPLE), ("paint", PINK)], cuts, pick)
    field(local(uf, (0, 128, 0), np.eye(3)), (-122, 96, -122), (122, 170, 122), 1.4, Q(220, 34), ("glow", GLOW))
    if not nm.LOW:
        dots_on(capw, [(math.cos(TAU * k / 7 + 0.3) * 130, 200, math.sin(TAU * k / 7 + 0.3) * 130) for k in range(7)], 7.0)


def shroom_b():
    # 三層扁平層疊：短胖的柄串起三片青綠扁傘，越上面越小，每片傘下發光
    st = revolve(lambda rr, y: stalk_local(30, 18, 134, 8)(np.stack([rr, y, 0 * y], 1)))
    field(st, (-42, -2, -42), (42, 136, 42), 1.1, Q(450, 60), ("paint", CREAM))
    tiers = ((78, 84.0, 22.0), (106, 62.0, 18.0), (130, 40.0, 16.0))
    for y0, R, H in tiers if not nm.LOW else tiers:
        cf, uf = cap_local(R, H, 8, 0.05, under=0.25, droop=0.25, thin=True)
        field(local(cf, (0, y0, 0), np.eye(3)), (-R - 8, y0 - 10, -R - 8), (R + 8, y0 + H + 4, R + 8), 1.0, Q(340, 50), ("paint", TEAL))
        field(local(uf, (0, y0, 0), np.eye(3)), (-R, y0 - 8, -R), (R, y0 + 10, R), 1.6, Q(110, 20), ("glow", GLOW), thin=True)


def shroom_c():
    # 圓鐘形：橘色圓圓的鐘形傘，傘緣往下收，淡黃發光小點
    st = revolve(lambda rr, y: stalk_local(17, 11, 34, 4)(np.stack([rr, y, 0 * y], 1)))
    field(st, (-24, -2, -24), (24, 36, 24), 0.7, Q(260, 40), ("paint", CREAM))
    cf, uf = cap_local(42.0, 40.0, 0, 0.0, under=0.3, droop=0.4)
    capw = local(cf, (0, 30, 0), np.eye(3))
    field(capw, (-48, 12, -48), (48, 72, 48), 0.8, Q(900, 105), ("paint", ORANGE))
    field(local(uf, (0, 30, 0), np.eye(3)), (-40, 6, -40), (40, 50, 40), 0.9, Q(140, 24), ("glow", GLOW))
    # 一圈整齊的淡黃發光圓點，傘緣一圈乾淨的發光環
    n = Q(8, 4)
    dots_on(capw, [(math.cos(TAU * k / n + 0.39) * 50, 56, math.sin(TAU * k / n + 0.39) * 50) for k in range(n)], 4.2)
    ring = torus((0, 17.5, 0), 36.5, 3.0)
    field(ring, (-42, 12, -42), (42, 23, 42), 0.6, Q(190, 30), ("glow", GLOW))


def mini_shroom(x, z, h, R, color, glow=False):
    st = revolve(lambda rr, y: stalk_local(R * 0.55, R * 0.4, h, R * 0.1)(np.stack([rr, y, 0 * y], 1)), (x, 0, z))
    field(st, (x - R * 0.8, -2, z - R * 0.8), (x + R * 0.8, h + 2, z + R * 0.8), 0.6, Q(60, 12), ("paint", CREAM))
    if nm.LOW:  # 手機版：傘用面數很少的扁圓球
        ball("paint", color, (x, h - 1, z), (R, R * 0.55, R), 7, 3)
        return
    cf, _ = cap_local(R, R * 0.62, 0, 0.0, under=0.3, droop=0.25)
    field(local(cf, (x, h - 2, z), np.eye(3)), (x - R - 3, h - 8, z - R - 3), (x + R + 3, h + R * 0.7, z + R + 3), 0.6, 110, ("paint", color))


def shroom_group():
    # 直接長在地上（不墊底盤），高低大小錯開
    group = ((-12, -4, 27, 18, TEAL, True), (17, 6, 19, 12, PINK, False), (-30, 12, 14, 9, ORANGE, False),
             (31, -10, 23, 13, PURPLE, False), (3, 18, 11, 8, TEAL, True))
    for x, z, h, R, col, g in group if not nm.LOW else group[:2] + group[3:4]:
        mini_shroom(x, z, h, R, col, g)


# ================= 樹與花草 =================
def round_tree(h, canopy, trunk_h, col):
    trunk = blend([(limb(bez([(0, -2, 0), (4, trunk_h * 0.4, 0), (-4, trunk_h * 0.75, 0), (2, trunk_h, 0)], 10), h * 0.095, h * 0.06), 0)] +
                  [(cone((math.cos(a) * 10, 8, math.sin(a) * 10), (math.cos(a) * h * 0.13, -2, math.sin(a) * h * 0.13), h * 0.045, h * 0.025), 6.0) for a in (0.4, 2.5, 4.4)])
    field(trunk, (-h * 0.2, -2, -h * 0.2), (h * 0.2, trunk_h + 10, h * 0.2), 0.9, Q(420, 70), ("paint", WOOD))
    cr = union([sphere(c_, r) for c_, r in canopy], h * 0.07)
    lo = np.min([V3(c_) - r for c_, r in canopy], 0) - 3
    hi = np.max([V3(c_) + r for c_, r in canopy], 0) + 3
    field(cr, tuple(lo), tuple(hi), 1.1, Q(1200, 190), ("paint", col))


def tree_a():
    round_tree(240, [((0, 168, 0), 66), ((-50, 140, 8), 46), ((52, 146, -6), 48), ((6, 196, -4), 44)], 110, LEAF)
    for p in ((-40, 120, 40), (40, 160, 52), (-10, 190, 40)) if not nm.LOW else ((40, 160, 52),):
        glow_ball(p, 5.5)


def tree_b():
    round_tree(170, [((0, 118, 0), 48), ((-34, 98, 6), 34), ((36, 102, -4), 34), ((4, 138, -2), 30)], 72, TEAL)
    for p in ((-28, 92, 30), (30, 120, 34)) if not nm.LOW else ((30, 120, 34),):
        glow_ball(p, 4.5)


def pine():
    tiers = ((40, 74, 82), (98, 58, 72), (152, 40, 70))

    def f(P):
        rr, y = np.hypot(P[:, 0], P[:, 2]), P[:, 1]
        a = np.arctan2(P[:, 2], P[:, 0])
        d = None
        for i, (b, R, hh) in enumerate(tiers):
            t = np.clip((y - b) / hh, 0, 1)
            Re = R * (1 + 0.05 * np.cos(7 * a + i))
            prof = Re * (1 - t) ** 0.85
            e = smax(smax((rr - prof) * 0.8, b - y, 10.0), y - b - hh, 10.0)
            d = e if d is None else smin(d, e, 6.0)
        return d
    field(f, (-82, 26, -82), (82, 226, 82), 1.2, Q(1350, 205), ("paint", DGREEN))
    tr = revolve(lambda rr, y: smax(smax(rr - (14 + 5 * np.exp(-np.maximum(y, 0) / 8)), -y, 3.0), y - 56, 4.0))
    field(tr, (-22, -2, -22), (22, 58, 22), 0.8, Q(240, 40), ("paint", WOOD))
    glow_ball((0, 222, 0), 6.0)


def flower():
    stem = bez([(0, 0, 0), (0, 26, 2), (-6, 48, 6), (2, 64, 10)], Q(9, 5))
    tube("paint", DGREEN, stem, 3.2, Q(8, 5), (1, 0, 0))
    for sx in (-1, 1):
        ball("paint", LEAF, (sx * 12, 18, 3), (13, 3.5, 6.5), Q(10, 6), Q(5, 3), basis((0, 0.25, 1), (sx * 0.5, 1, 0)))
    # 花頭朝前上方：五片圓胖粉紅花瓣，中間一顆發光花心
    cen = V3((2, 70, 12))
    Rh = basis((0, 0.55, 1), (0, 1, 0))
    pet = []
    for k in range(5):
        a = TAU * k / 5 + math.pi / 2
        pet.append(ellipsoid(tuple(cen + Rh @ V3((math.cos(a) * 14, math.sin(a) * 14, -1))), (11.5, 11.5, 3.6), Rh))
    field(union(pet, 3.0), tuple(cen - 30), tuple(cen + 30), 0.6, Q(420, 58), ("paint", PINK))
    ball("glow", GLOW, tuple(cen + Rh @ V3((0, 0, 2))), (8, 8, 4.5), Q(14, 6), Q(7, 4), Rh)


def bush():
    balls = union([sphere((-14, 15, 0), 15), sphere((14, 15, 2), 15), sphere((0, 14, 12), 13), sphere((0, 28, -2), 16), sphere((-4, 14, -12), 13)], 5.0)
    blob = lambda P: smax(balls(P), -P[:, 1], 3.0)
    field(blob, (-31, -2, -27), (31, 46, 27), 0.7, Q(640, 140), ("paint", LEAF))
    # 幾朵粉紅小花（不規則地散開，不排成一張臉）
    dots_on(blob, [(-18, 20, 30), (20, 30, 30), (2, 44, 10), (-24, 34, -6), (26, 12, 20)][:Q(5, 2)], 4.2, "paint", PINK, 0.8)


def stump():
    def body(P):
        rr, y = np.hypot(P[:, 0] + 12, P[:, 2]), P[:, 1]
        a = np.arctan2(P[:, 2], P[:, 0] + 12)
        r = 22 + 1.0 * np.cos(7 * a) + 6 * np.exp(-np.maximum(y, 0) / 6)
        return smax(smax(rr - r, -y, 2.0), y - 30, 3.0)
    field(body, (-42, -2, -30), (18, 32, 30), 0.7, Q(380, 55), [("paint", WOOD), ("paint", CREAM)], [((0, 29, 0), (0, 1, 0))], lambda C: (C[:, 1] > 29).astype(int))
    rock = lambda P: smax(smin(ellipsoid((22, 10, 4), (17, 14, 15))(P), ellipsoid((30, 6, -6), (10, 8, 9))(P), 4.0), -P[:, 1], 2.0)
    field(rock, (2, -2, -16), (42, 26, 20), 0.7, Q(300, 45), ("paint", DPURPLE))


def lamp():
    # 藤蔓從一圈葉子裡長出來，往上再往前彎成鉤，掛三朵發光鈴蘭
    vine = bez([(0, 0, 0), (0, 50, -2), (-4, 92, 0), (0, 94, 16)], Q(11, 6)) + bez([(0, 94, 16), (2, 95, 22), (2, 90, 28), (1, 84, 28)], Q(5, 3))[1:]
    tube("paint", DGREEN, vine, np.linspace(4.2, 2.4, len(vine)), Q(8, 4), (1, 0, 0))
    for k in range(3):
        a = TAU * k / 3 + 0.5
        ball("paint", LEAF, (math.cos(a) * 9, 4, math.sin(a) * 9), (11, 3.5, 6), Q(8, 5), Q(5, 3), basis((math.cos(a), 0.35, math.sin(a)), (0, 1, 0)))
    def bell(p, r):
        p = V3(p)
        f = revolve(lambda rr, y: smax(smax((np.hypot(rr / r, y / (r * 1.1)) - 1) * r, -y - 1, 1.5), -smax(np.hypot(rr / (r * 0.7), (y + 2) / (r * 0.8)) * r - r, -y + 0.5, 1.0), 1.0), tuple(p))
        field(f, tuple(p - V3((r + 3, r * 0.4, r + 3))), tuple(p + V3((r + 3, r * 1.3, r + 3))), 0.45, Q(90, 36), ("glow", GLOW), thin=nm.LOW)
    bell((1, 70, 28), 9.0)
    if not nm.LOW:
        tube("paint", DGREEN, bez([(-1, 82, 4), (-10, 84, 8), (-14, 80, 12), (-14, 74, 12)], 6), 1.6, 6, (1, 0, 0))
        bell((-14, 66, 12), 6.0)
        tube("paint", DGREEN, bez([(0, 88, 10), (10, 90, 10), (14, 84, 12), (14, 78, 12)], 6), 1.6, 6, (1, 0, 0))
        bell((14, 70, 12), 6.0)


# ================= fv-bridge-tower 吊橋塔柱 =================
TOWER = {"inner": 256.0, "foot": -120.0}


def bridge_tower():
    parts = []
    for sx in (-1, 1):
        parts.append((limb(bez([(sx * 290, -120, 0), (sx * 288, 60, 0), (sx * 296, 170, 0), (sx * 270, 222, 0)], 24), 34.0, 22.0), 0))
    beam = bez([(-276, 214, 0), (-120, 238, 0), (120, 238, 0), (276, 214, 0)], 26)
    parts.append((limb(beam, 18.0, 18.0), 14.0))
    wood = blend(parts)
    field(wood, (-330, -122, -40), (330, 262, 40), 1.6, Q(3200, 420), ("paint", WOOD))
    lv = []
    for sx in (-1, 1):
        lv += [sphere((sx * 280, 236, 0), 34), sphere((sx * 250, 246, 12), 22), sphere((sx * 308, 228, -8), 24)]
    lv += [ellipsoid((0, 252, 0), (34, 14, 20))]
    field(union(lv, 9.0), (-340, 190, -46), (340, 272, 46), 1.3, Q(1600, 220), ("paint", LEAF))
    for x in (-150, 0, 150) if not nm.LOW else (-150, 150):
        y = 214 + 24 * (1 - (x / 276) ** 2) * 0.95
        hang((x, y - 16, 0), 14, 8.0)


# ================= fv-hill 遠景 =================
def hill():
    hemi("paint", DGREEN, (0, 0, 0), (300, 150, 120), 14, 4)
    hemi("paint", LEAF, (180, 0, 40), (150, 96, 80), 12, 3)
    hemi("paint", LEAF, (-200, 0, 30), (120, 80, 70), 10, 3)
    for x, y, z, r in ((-90, 140, 30, 34), (40, 150, 20, 30), (130, 100, 60, 26), (-200, 82, 60, 22)):
        ball("paint", DGREEN if x > 0 else LEAF, (x, y, z), (r, r * 1.1, r), 8, 4)


BUILDS = {
    "fv-sign": sign,
    "fv-arch": arch,
    "fv-house-a": house_a,
    "fv-house-b": house_b,
    "fv-house-c": house_c,
    "fv-tree-house": tree_house,
    "fv-mill": mill,
    "fv-mill-blades": mill_blades,
    "fv-shroom-a": shroom_a,
    "fv-shroom-b": shroom_b,
    "fv-shroom-c": shroom_c,
    "fv-shroom-group": shroom_group,
    "fv-tree-a": tree_a,
    "fv-tree-b": tree_b,
    "fv-pine": pine,
    "fv-flower": flower,
    "fv-bush": bush,
    "fv-stump": stump,
    "fv-lamp": lamp,
    "fv-bridge-tower": bridge_tower,
    "fv-hill": hill,
}
# 遠景只有一個版本：-low 就是同一個
SAME_LOW = ("fv-hill",)
REACH = {"fv-sign": 22.0, "fv-arch": 16.0, "fv-tree-house": 20.0, "fv-bridge-tower": 18.0, "fv-hill": 30.0,
         "fv-flower": 5.0, "fv-bush": 6.0, "fv-stump": 6.0, "fv-lamp": 5.0, "fv-shroom-group": 5.0, "fv-shroom-c": 8.0, "fv-mill-blades": 8.0}
# 埋在地下看不到的部分（三個頂點都在這個高度以下的三角形）去掉
BURIED = {}


def main():
    """精細版寫到 -- 後面的 <場景>.scene.json，-low 版寫到 <場景>.low.json（forge.js 打包成 fairy-low.bin）。"""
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
