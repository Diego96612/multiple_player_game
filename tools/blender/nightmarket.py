"""巨人的夜市：霓虹高架那一段的跨路大招牌與七個巨型攤位物件，打包成 models/nightmarket.bin。

風格是又大又圓的玩具感（docs/CARTOON-STYLE.md）：大色塊、少顏色、大圓角、平滑法線，
遠遠一眼就認得出輪廓。全部原創，沒有參考任何現有角色、商標或店名。

做法：每個零件都是「隱函數」（球、橢球、錐管、圓環、圓角方塊、平面外形擠出、旋轉體），
同色的零件用平滑聯集融在一起（接合處自然長出圓角，不是硬拼），
再用 surface nets 取等值面、用 Blender 的減面收到面數上限，法線直接取隱函數的梯度，
三角形怎麼排，明暗都平滑。條紋、色塊的分界是先用平面把網格切開（bisect）再分色，邊界是直的。
燈泡、珍珠這種小圓球直接產生經緯球（法線解析算出）。招牌字照 strokes.py 的筆畫做成胖胖的立體字，不用字型。

座標和遊戲一樣（y 向上），單位是世界單位（車長約 45、路寬 240），正面朝 +z、x 是寬，原點在底部中央；例外：
- nm-sign：原點在路面中央、高度 0；牌面下緣 y=100，來車看到 +z 面；柱子內側離中央 151（路半寬 120 加護欄），柱子往下到 y=-40
- nm-goldfish：原點在身體中心，頭朝 +x
- nm-arrow：立在牆上，箭頭指向 +x，原點在中心，厚度沿 z（背面 z=-6 貼牆）

零件（名稱｜大小｜面數上限：精細／手機）：
- nm-sign 膠囊形招牌（黃色粗框、桃紅內圈、深紫底、一圈大燈泡、「巨人夜市」黃色發光立體字）加兩支桃紅胖柱子｜牌寬 300、高 88｜25,000／2,500
- nm-boba 珍珠奶茶（圓頂蓋、斜插粗吸管、杯身的大顆珍珠、正面的笑臉）｜高 230｜12,000／1,200
- nm-goldfish 充氣大金魚（胖身體、大眼睛、飄逸的薄尾鰭）｜長 190｜同上
- nm-scoop 撈金魚攤（圓形大水盆、水裡的小金魚、波浪邊條紋圓傘頂、一圈燈泡）｜直徑 120｜同上
- nm-candy 糖葫蘆（五顆亮晶晶的果子插在胖圓座上）｜高 220｜同上
- nm-ringtoss 套圈圈（三支胖瓶子、兩個粗圈圈、圓角底座）｜寬 130｜同上
- nm-cart 夜市攤車（圓角車身、條紋雨棚、一排燈泡、胖輪子）｜寬 150｜同上
- nm-arrow 牆上大箭頭（白色發光的胖箭頭本體、深紫粗邊）｜高 90｜同上
  箭頭本體是白色 glow，遊戲端用 instanceColor 染成黃、桃紅、青；深紫粗邊是 paint，另外一個網格。
名稱加 -low 的是手機版：外形、顏色、位置一樣，減面減得多，燈泡與珍珠少一點、段數少，沒有眼睛高光這類小東西。

材質鍵只用兩種：paint（一般上色，顏色在頂點色，烘了淡淡的遮蔽）與 glow（自體發光，不烘遮蔽）。
顏色只有深紫 0x2a1458、0x4a22a0，黃 0xffd21f、桃紅 0xff3fa4、青 0x25dcff 和白色；珍珠、眼珠用最深的紫。

試做只建幾個：KART_ONLY=nm-sign,nm-sign-low 再直接用 Blender 跑這支（輸出到命令列 -- 後面第一個參數）。
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402
from strokes import strokes  # noqa: E402

TAU = math.tau
LOW = False  # 手機版
PARTS = []  # (材質鍵, 顏色, 頂點, 法線, 三角形)

# 只用這六種顏色
INK = 0x2A1458  # 最深的紫：珍珠、眼珠、招牌底、輪胎
VIOLET = 0x4A22A0
YELLOW = 0xFFD21F
PINK = 0xFF3FA4
CYAN = 0x25DCFF
WHITE = 0xFFFFFF


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if LOW else hi


def V3(a):
    return np.asarray(a, float)


# ================= 隱函數（輸入 P 是 n×3 的點，輸出有號距離） =================
def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def union(fs, k=0.0):
    def f(P):
        d = fs[0](P)
        for g in fs[1:]:
            d = smin(d, g(P), k)
        return d
    return f


def sphere(cen, r):
    cen = V3(cen)
    return lambda P: np.linalg.norm(P - cen, axis=1) - r


def ellipsoid(cen, rad, R=None):
    """橢球；R 是 3×3 旋轉（欄是本地 x、y、z 在世界的方向）。"""
    cen, rad = V3(cen), V3(rad)
    R = None if R is None else np.asarray(R, float)

    def f(P):
        q = P - cen
        if R is not None:
            q = q @ R
        k0 = np.linalg.norm(q / rad, axis=1)
        k1 = np.linalg.norm(q / (rad * rad), axis=1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    return f


def cone(a, b, ra, rb=None):
    """兩端半徑可以不同的圓頭錐管。"""
    rb = ra if rb is None else rb
    a = V3(a)
    ba = V3(b) - a
    L2 = max(float(ba @ ba), 1e-9)

    def f(P):
        pa = P - a
        h = np.clip(pa @ ba / L2, 0, 1)
        return np.linalg.norm(pa - h[:, None] * ba, axis=1) - (ra + (rb - ra) * h)
    return f


def chain(pts, r, k=0.0):
    segs = [cone(pts[i], pts[i + 1], r) for i in range(len(pts) - 1)]
    return union(segs, k)


def torus(cen, R, r, axis=(0, 1, 0)):
    cen = V3(cen)
    n = V3(axis) / np.linalg.norm(axis)

    def f(P):
        q = P - cen
        h = q @ n
        rad = np.linalg.norm(q - h[:, None] * n, axis=1)
        return np.hypot(rad - R, h) - r
    return f


def rbox(cen, half, rr, R=None):
    """圓角方塊：half 是外形半寬（含圓角），rr 是圓角半徑。"""
    cen, half = V3(cen), V3(half)
    R = None if R is None else np.asarray(R, float)

    def f(P):
        q = P - cen
        if R is not None:
            q = q @ R
        d = np.abs(q) - (half - rr)
        return np.linalg.norm(np.maximum(d, 0), axis=1) + np.minimum(d.max(1), 0) - rr
    return f


def basis(fwd, up):
    """本地 z 朝 fwd、y 盡量朝 up 的旋轉（欄是本地 x、y、z）。"""
    z = Vector(fwd).normalized()
    y = (Vector(up) - z * Vector(up).dot(z)).normalized()
    x = y.cross(z)
    return np.array([[x.x, y.x, z.x], [x.y, y.y, z.y], [x.z, y.z, z.z]])


# ---------- 平面外形（x、y 陣列） ----------
def seg2(x, y, ax, ay, bx, by):
    px, py, dx, dy = x - ax, y - ay, bx - ax, by - ay
    L2 = max(dx * dx + dy * dy, 1e-9)
    h = np.clip((px * dx + py * dy) / L2, 0, 1)
    return np.hypot(px - h * dx, py - h * dy)


def stadium2(x, y, hw, hh):
    """橫放的膠囊形：半寬 hw、半高 hh。"""
    dx = np.maximum(np.abs(x) - (hw - hh), 0)
    return np.hypot(dx, y) - hh


def rbox2(x, y, cx, cy, hw, hh, rr):
    dx = np.abs(x - cx) - (hw - rr)
    dy = np.abs(y - cy) - (hh - rr)
    return np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)) + np.minimum(np.maximum(dx, dy), 0) - rr


def poly2(x, y, pts):
    """多邊形的有號距離（裡面是負的）。"""
    pts = [tuple(p) for p in pts]
    d = np.full(x.shape, np.inf)
    s = np.ones(x.shape)
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[i - 1]
        d = np.minimum(d, seg2(x, y, ax, ay, bx, by))
        c1 = y >= ay
        c2 = y < by
        c3 = (bx - ax) * (y - ay) > (by - ay) * (x - ax)
        flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
        s = np.where(flip, -s, s)
    return s * d


def inset_convex(pts, r):
    """凸多邊形（逆時針）每條邊往內推 r，回傳新的頂點。"""
    n = len(pts)
    lines = []
    for i in range(n):
        a, b = Vector(pts[i]), Vector(pts[(i + 1) % n])
        d = (b - a).normalized()
        nrm = Vector((-d.y, d.x))  # 逆時針時是往內
        lines.append((a + nrm * r, d))
    out = []
    for i in range(n):
        p0, d0 = lines[i - 1]
        p1, d1 = lines[i]
        den = d0.x * d1.y - d0.y * d1.x
        t = ((p1.x - p0.x) * d1.y - (p1.y - p0.y) * d1.x) / den
        q = p0 + d0 * t
        out.append((q.x, q.y))
    return out


def extrude(d2, z, zc, half, rr):
    """平面外形 d2 沿 z 擠出（zc 中心、half 半厚），邊緣圓角 rr；外形輪廓保持在 d2=0。"""
    rr = min(rr, half)
    w0 = d2 + rr
    w1 = np.abs(z - zc) - (half - rr)
    return np.hypot(np.maximum(w0, 0), np.maximum(w1, 0)) + np.minimum(np.maximum(w0, w1), 0) - rr


def revolve(prof, cen=(0, 0, 0)):
    """旋轉體：prof(r, y) 是半徑與高度平面上的外形。"""
    cen = V3(cen)

    def f(P):
        q = P - cen
        return prof(np.hypot(q[:, 0], q[:, 2]), q[:, 1])
    return f


# ================= 等值面 → 網格 =================
CORNERS = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]])
EDGES = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]


def grad(f, P, e):
    g = np.zeros_like(P)
    for a in range(3):
        dv = np.zeros(3)
        dv[a] = e
        g[:, a] = (f(P + dv) - f(P - dv)) / (2 * e)
    return g


def polygonize(f, lo, hi, h):
    """surface nets：每個跨過等值面的格子放一個頂點，每條跨過的格線出一個四邊形。"""
    lo, hi = V3(lo), V3(hi)
    n = np.maximum(2, np.ceil((hi - lo) / h).astype(int) + 1)
    xs, ys, zs = (lo[a] + np.arange(n[a]) * h for a in range(3))
    F = np.empty(tuple(n), np.float32)
    YY, ZZ = np.meshgrid(ys, zs, indexing="ij")
    for i, x in enumerate(xs):
        P = np.stack([np.full(YY.size, x), YY.ravel(), ZZ.ravel()], 1)
        F[i] = f(P).reshape(YY.shape)
    inside = F < 0
    cs = [inside[dx:n[0] - 1 + dx, dy:n[1] - 1 + dy, dz:n[2] - 1 + dz] for dx, dy, dz in CORNERS]
    active = np.logical_or.reduce(cs) & ~np.logical_and.reduce(cs)
    idx = np.argwhere(active)
    if not len(idx):
        raise RuntimeError("隱函數在範圍內沒有表面")
    vid = -np.ones(active.shape, np.int64)
    vid[tuple(idx.T)] = np.arange(len(idx))
    acc = np.zeros((len(idx), 3))
    cnt = np.zeros(len(idx))
    for a, b in EDGES:
        oa, ob = CORNERS[a], CORNERS[b]
        fa = F[tuple((idx + oa).T)]
        fb = F[tuple((idx + ob).T)]
        m = (fa < 0) != (fb < 0)
        t = np.where(m, fa / np.where(m, fa - fb, 1), 0)
        acc[m] += idx[m] + oa + t[m, None] * (ob - oa)
        cnt[m] += 1
    verts = lo + acc / cnt[:, None] * h
    quads = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        sl0 = [slice(None)] * 3
        sl1 = [slice(None)] * 3
        sl0[axis] = slice(0, n[axis] - 1)
        sl1[axis] = slice(1, n[axis])
        cross = inside[tuple(sl0)] != inside[tuple(sl1)]
        start_in = inside[tuple(sl0)]
        e = np.argwhere(cross)
        e = e[(e[:, u] >= 1) & (e[:, v] >= 1) & (e[:, u] < n[u] - 1) & (e[:, v] < n[v] - 1)]
        if not len(e):
            continue
        ou = np.zeros(3, int)
        ov = np.zeros(3, int)
        ou[u] = 1
        ov[v] = 1
        q = np.stack([vid[tuple((e - ou - ov).T)], vid[tuple((e - ov).T)], vid[tuple(e.T)], vid[tuple((e - ou).T)]], 1)
        flip = start_in[tuple(e.T)]
        q[flip] = q[flip][:, [0, 3, 2, 1]]
        quads.append(q)
    quads = np.concatenate(quads)
    # 投影回 f = 0
    for _ in range(2):
        g = grad(f, verts, h * 0.25)
        step = (f(verts) / np.maximum((g * g).sum(1), 1e-9))[:, None] * g
        ln = np.linalg.norm(step, axis=1)
        verts -= step * np.minimum(1, h * 0.5 / np.maximum(ln, 1e-9))[:, None]
    return verts, quads


def decimate(ob, target):
    for _ in range(3):
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if tris <= target * 1.04:
            break
        mod = ob.modifiers.new("d", "DECIMATE")
        mod.ratio = target / tris
        mod.use_collapse_triangulate = True
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        ob.modifiers.clear()
        old = ob.data
        ob.data = me
        bpy.data.meshes.remove(old)


def emit(key, color, Vs, Ns, Fs):
    """收一個零件；三角形的繞向照頂點法線統一朝外。"""
    Vs, Ns, Fs = np.asarray(Vs, float), np.asarray(Ns, float), np.asarray(Fs, np.int64)
    a, b, cc = Vs[Fs[:, 0]], Vs[Fs[:, 1]], Vs[Fs[:, 2]]
    fn = np.cross(b - a, cc - a)
    want = Ns[Fs[:, 0]] + Ns[Fs[:, 1]] + Ns[Fs[:, 2]]
    bad = (fn * want).sum(1) < 0
    Fs = Fs.copy()
    Fs[bad] = Fs[bad][:, [0, 2, 1]]
    PARTS.append((key, color, Vs, Ns, Fs))
    if os.environ.get("NM_DEBUG"):
        print("  零件", key, hex(color), len(Fs), flush=True)


def field(f, lo, hi, h, target, look, cuts=(), pick=None, hmax=None, thin=False):
    """隱函數 → 減面 → （切開分色）→ 梯度法線，收進 PARTS。
    look 是 (材質鍵, 顏色)，或多組 [(鍵, 色), …] 配 pick(三角形中心) → 第幾組；cuts 是 [(平面上一點, 法線)]。"""
    if thin:  # 薄殼、薄鰭：格子不能比厚度粗，不然會破洞
        hmax = max(h, 1.6)
    elif LOW:
        h *= 1.5
    verts, quads = polygonize(f, lo, hi, h)
    # 格子太細時放粗一點再取：減面比例不要太大，三角形才不會又細又長（長三角形會把遮蔽內插成一條條暗紋）
    hmax = h * 3.0 if hmax is None else hmax
    if 2 * len(quads) > 1.6 * target and h < hmax:
        h = min(hmax, h * math.sqrt(2 * len(quads) / (1.6 * target)))
        verts, quads = polygonize(f, lo, hi, h)
    me = bpy.data.meshes.new("f")
    me.from_pydata(verts.tolist(), [], quads.tolist())
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=h * 0.05)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("f", me)
    bpy.context.scene.collection.objects.link(ob)
    decimate(ob, target)
    if os.environ.get("NM_DEBUG"):
        print("  減面後", sum(len(p.vertices) - 2 for p in ob.data.polygons), "目標", target, "格", round(h, 2), flush=True)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in cuts:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-4, plane_co=co, plane_no=no)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.verts.index_update()
    Vs = np.array([v.co[:] for v in bm.verts])
    MN = np.array([v.normal[:] for v in bm.verts])
    Fs = np.array([[v.index for v in fc.verts] for fc in bm.faces], np.int64)
    bm.free()
    bpy.data.objects.remove(ob)
    # 減面會把頂點挪離曲面一點，投影回去（遮蔽才不會一點一點地自己擋到自己）；一次最多挪半格
    for _ in range(2):
        g = grad(f, Vs, h * 0.25)
        step = (f(Vs) / np.maximum((g * g).sum(1), 1e-9))[:, None] * g
        ln = np.linalg.norm(step, axis=1)
        Vs -= step * np.minimum(1, h * 0.5 / np.maximum(ln, 1e-9))[:, None]
    g = grad(f, Vs, max(h * 0.5, 0.15))
    g /= np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]
    off = (g * MN).sum(1) < 0.45  # 摺線上梯度不可靠，改用網格本身的法線
    g[off] = MN[off]
    if pick is None:
        emit(look[0], look[1], Vs, g, Fs)
        return
    group = np.asarray(pick(Vs[Fs].mean(1)))
    for gi, (key, color) in enumerate(look):
        sel = Fs[group == gi]
        if not len(sel):
            continue
        used, inv = np.unique(sel.ravel(), return_inverse=True)
        emit(key, color, Vs[used], g[used], inv.reshape(-1, 3))


def ball(key, color, cen, rad, seg=None, rings=None, R=None):
    """經緯球（可以是橢球），法線解析算出；R 是本地到世界的旋轉。"""
    seg = seg or Q(12, 6)
    rings = rings or Q(7, 3)
    rad = V3(rad if hasattr(rad, "__len__") else (rad, rad, rad))
    cen = V3(cen)
    R = np.eye(3) if R is None else np.asarray(R, float)
    loc, Vs = [], []
    loc.append((0, 1, 0))
    for i in range(1, rings):
        th = math.pi * i / rings
        for j in range(seg):
            ph = TAU * j / seg
            loc.append((math.sin(th) * math.cos(ph), math.cos(th), math.sin(th) * math.sin(ph)))
    loc.append((0, -1, 0))
    U = np.asarray(loc, float)
    P = U * rad
    N = U / rad
    N /= np.linalg.norm(N, axis=1)[:, None]
    Fs = []
    last = len(U) - 1
    for j in range(seg):
        Fs.append((0, 1 + j, 1 + (j + 1) % seg))
    for i in range(rings - 2):
        a, b = 1 + i * seg, 1 + (i + 1) * seg
        for j in range(seg):
            jn = (j + 1) % seg
            Fs += [(a + j, b + j, b + jn), (a + j, b + jn, a + jn)]
    base = 1 + (rings - 2) * seg
    for j in range(seg):
        Fs.append((base + j, last, base + (j + 1) % seg))
    emit(key, color, P @ R.T + cen, N @ R.T, Fs)


def sheet(key, color, fn, us, ss, wrap_s=False, urange=None):
    """參數曲面：fn(u, s) → (點, 往外的參考方向)。us 是欄（一片色塊自己的範圍），ss 是斷面上的列。
    法線用 fn 本身取偏微分（色塊交界兩邊算出來的一樣，接縫看不出來），太小時用參考方向。"""
    lo_u, hi_u = urange if urange else (us[0], us[-1])
    P = np.array([[fn(u, t)[0] for t in ss] for u in us])
    O = np.array([[fn(u, t)[1] for t in ss] for u in us])
    N = np.zeros_like(P)
    du, dsd = 1e-3 * (hi_u - lo_u), 1e-4
    for a, u in enumerate(us):
        u0, u1 = max(lo_u, u - du), min(hi_u, u + du)
        for b, t in enumerate(ss):
            t0, t1 = (t - dsd, t + dsd) if wrap_s else (max(ss[0], t - dsd), min(ss[-1], t + dsd))
            pu = V3(fn(u1, t)[0]) - V3(fn(u0, t)[0])
            pv = V3(fn(u, t1 % 1.0 if wrap_s else t1)[0]) - V3(fn(u, t0 % 1.0 if wrap_s else t0)[0])
            n = np.cross(pu, pv)
            ln = np.linalg.norm(n)
            n = n / ln if ln > 1e-9 else O[a, b] / max(np.linalg.norm(O[a, b]), 1e-9)
            N[a, b] = n if n @ O[a, b] >= 0 else -n
    nr = len(ss)
    Fs = []
    rows = nr if wrap_s else nr - 1
    for a in range(len(us) - 1):
        for b in range(rows):
            i00, i10 = a * nr + b, (a + 1) * nr + b
            i01, i11 = a * nr + (b + 1) % nr, (a + 1) * nr + (b + 1) % nr
            for tri in ((i00, i10, i11), (i00, i11, i01)):
                pa, pb, pc = (P.reshape(-1, 3)[k] for k in tri)
                if np.linalg.norm(np.cross(pb - pa, pc - pa)) > 1e-6:
                    Fs.append(tri)
    emit(key, color, P.reshape(-1, 3), N.reshape(-1, 3), Fs)


# ================= 烘焙與輸出 =================
def fib_dirs(n):
    out = []
    g = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n
        r = math.sqrt(1 - y * y)
        out.append(Vector((math.cos(g * i) * r, y, math.sin(g * i) * r)))
    return out


def bake(reach, blur_r=10.0):
    """淡淡的遮蔽陰影烘進頂點色（發光的不烘），依材質鍵合併。"""
    allV, allF, base = [], [], 0
    for _, _, Vs, _, Fs in PARTS:
        allV.append(Vs)
        allF.append(Fs + base)
        base += len(Vs)
    bvh = BVHTree.FromPolygons(np.concatenate(allV).tolist(), np.concatenate(allF).tolist())
    dirs = fib_dirs(160)
    probe = fib_dirs(14)
    strength = Q(0.34, 0.24) * float(os.environ.get("NM_AO", "1"))
    out = {}
    for key, color, Vs, Ns, Fs in PARTS:
        rgb = np.array([(color >> 16) & 255, (color >> 8) & 255, color & 255], float)
        k = np.ones(len(Vs))
        if key != "glow":
            # 餘弦加權的半球取樣（約 80 條），擋到的越近越暗；三角形很長時才不會一條條的
            for i, (co, n) in enumerate(zip(Vs, Ns)):
                n = Vector(n)
                o = Vector(co) + n * 0.8
                # 埋在別的零件裡面的頂點（杯口藏在蓋子裡、杯面藏在珍珠裡）四面八方都會擋到：當作不暗，
                # 不然長三角形會從藏起來的地方把暗色一路內插到看得到的地方
                if all(bvh.ray_cast(Vector(co), d, 400.0)[0] is not None for d in probe):
                    continue
                hit = tot = 0.0
                for d in dirs:
                    w = d.dot(n)
                    if w <= 0.05:
                        continue
                    tot += w
                    loc = bvh.ray_cast(o, d, reach)[0]
                    if loc is not None:
                        hit += w * (1 - (loc - o).length / reach) ** 0.5
                k[i] = 1 - strength * (hit / max(tot, 1e-6))
            # 減面後的三角形很長：遮蔽在附近（同一面向）平均一下，長三角形才不會內插出一條條的暗紋
            kd = KDTree(len(Vs))
            for i, co in enumerate(Vs):
                kd.insert(Vector(co), i)
            kd.balance()
            blur = np.empty(len(Vs))
            for i, (co, n) in enumerate(zip(Vs, Ns)):
                near = [j for _, j, _ in kd.find_range(Vector(co), blur_r) if Ns[j] @ n > 0.6]
                blur[i] = k[near].mean() if near else k[i]
            k = blur
        slot = out.setdefault(key, {"pos": [], "nor": [], "col": [], "index": []})
        off = len(slot["pos"]) // 3
        slot["pos"].extend(np.round(Vs, 3).ravel().tolist())
        slot["nor"].extend(np.round(Ns, 4).ravel().tolist())
        slot["col"].extend(np.clip(np.outer(k, rgb), 0, 255).astype(int).ravel().tolist())
        slot["index"].extend((Fs + off).ravel().tolist())
    return out


# ================= nm-sign 跨路大招牌 =================
SIGN = {
    "post_x": 165.0,  # 柱子中心；柱子底半徑 14，內側離中央 151
    "post_r": (14.0, 12.5),
    "bottom": 100.0,  # 牌面下緣
    "hw": 150.0,  # 牌子半寬（寬 300）
    "hh": 50.0,  # 牌子半高（高 100）
    "ring": 12.0,  # 黃框寬
}
SIGN_TEXT = "巨人夜市"
# 招牌上的大胖字筆畫很粗，strokes.py 原本的「夜」「市」點和橫、夕和亻靠太近會黏成一團：
# 這裡另外寫一份筆畫拉開距離的版本（格式同 strokes.py：20×20 格、y 向下），只給這塊招牌用
SIGN_STROKES = {
    "夜": "ka kb|be te|gg bm|ej eu|mg jk|li si mo jr|kl pq ut",
    "市": "ka kb|bf tf|dk dt|dk rk rr ps|kf ku",
}


def sign_strokes(ch):
    if ch not in SIGN_STROKES:
        return strokes(ch)
    from strokes import A
    return [[(A.index(p[0]) / 20, A.index(p[1]) / 20) for p in line.split()] for line in SIGN_STROKES[ch].split("|")]


def glyph_segments(text, cell, cx, cy, spacing):
    """招牌字的筆畫中心線 → 平面線段 [(ax, ay, bx, by)]，整行置中在 (cx, cy)。"""
    segs = []
    adv = cell * spacing
    x0 = cx - adv * len(text) / 2 + (adv - cell) / 2
    for i, ch in enumerate(text):
        ox = x0 + i * adv
        for line in sign_strokes(ch):
            pts = [(ox + px * cell, cy + (0.5 - py) * cell) for px, py in line]
            for a, b in zip(pts, pts[1:]):
                segs.append((a[0], a[1], b[0], b[1]))
    return np.asarray(segs, float)


def strokes2(segs, r, k):
    """筆畫線段的胖圓頭筆刷（平滑聯集，轉角和交叉處長出小圓角）。"""
    def d(x, y):
        out = None
        for ax, ay, bx, by in segs:
            s = seg2(x, y, ax, ay, bx, by) - r
            out = s if out is None else smin(out, s, k)
        return out
    return d


def sign():
    S = SIGN
    hw, hh, ring = S["hw"], S["hh"], S["ring"]
    yc = S["bottom"] + hh

    def d_out(P):
        return stadium2(P[:, 0], P[:, 1] - yc, hw, hh)

    lo, hi = (-hw - 3, S["bottom"] - 3, -11), (hw + 3, yc + hh + 3, 13)
    # 黃色粗框：一圈圓角厚框，內外兩邊都是圓的
    frame = lambda P: extrude(np.maximum(d_out(P), -(d_out(P) + ring)), P[:, 2], 0.5, 8.5, 5.0)
    field(frame, lo, hi, 1.1, Q(3600, 420), ("paint", YELLOW))
    # 深紫底板（0x4a22a0）：嵌進框裡，前面比框低 4，背面比框低 3（背面也是乾淨的一整片）
    panel = lambda P: extrude(d_out(P) + ring - 1.5, P[:, 2], 0.0, 5.0, 2.0)
    field(panel, lo, hi, 1.4, Q(700, 80), ("paint", VIOLET))
    # 桃紅內圈：框內緣一圈圓潤的凸條
    rim = lambda P: extrude(np.abs(d_out(P) + ring + 2.6) - 3.2, P[:, 2], 4.6, 3.4, 3.0)
    field(rim, lo, hi, 0.9, Q(2400, 230), ("paint", PINK))
    # 「巨人夜市」：胖胖的圓頭筆畫，黃色發光，後面墊一圈最深紫的粗描邊，字從底板跳出來
    cell = 58.0
    segs = glyph_segments(SIGN_TEXT, cell, 0.0, yc, 1.06)
    r = cell * 0.068
    d2 = strokes2(segs, r, 1.6)
    tlo, thi = (-hw + 14, yc - cell / 2 - 8, 0.5), (hw - 14, yc + cell / 2 + 8, 14)
    letters = lambda P: extrude(d2(P[:, 0], P[:, 1]), P[:, 2], 8.6, 4.6, 4.2)
    field(letters, tlo, thi, 0.5, Q(6400, 700), ("glow", YELLOW))
    outline = lambda P: extrude(d2(P[:, 0], P[:, 1]) - 3.2, P[:, 2], 5.8, 2.8, 2.4)
    field(outline, tlo, thi, 0.6, Q(3000, 240), ("paint", INK))
    # 一圈大燈泡：沿著黃框中線，半埋在框面上
    a, rr = hw - hh, hh - ring / 2
    per = 4 * a + TAU * rr
    n = Q(36, 16)
    for i in range(n):
        s = (i + 0.5) / n * per
        if s < 2 * a:
            x, y = -a + s, rr
        elif s < 2 * a + math.pi * rr:
            t = (s - 2 * a) / rr
            x, y = a + math.sin(t) * rr, math.cos(t) * rr
        elif s < 4 * a + math.pi * rr:
            x, y = a - (s - 2 * a - math.pi * rr), -rr
        else:
            t = (s - 4 * a - math.pi * rr) / rr
            x, y = -a - math.sin(t) * rr, -math.cos(t) * rr
        ball("glow", WHITE, (x, yc + y, 8.6), 3.7, Q(10, 6), Q(6, 3))
    # 兩支桃紅胖柱子：往上稍微收細，頂上一圈托座加一顆發光黃球；兩支短臂伸進黃框兩端
    for sx in (-1, 1):
        x = sx * S["post_x"]
        rb, rt = S["post_r"]
        top = yc + hh + 16
        parts = [
            cone((x, -40, 0), (x, top, 0), rb, rt),
            (torus((x, top + 1, 0), rt - 1, 4.5), 5.0),
        ]
        for dy in (-24, 24):
            parts.append((cone((x, yc + dy, 0), (sx * (hw - 9), yc + dy, 0), 7.5, 6.5), 7.0))

        def post(P, parts=parts):
            d = parts[0](P)
            for g, k in parts[1:]:
                d = smin(d, g(P), k)
            return d
        field(post, (x - 22, -42, -20), (x + 22, top + 8, 20), 1.2, Q(2000, 150), ("paint", PINK))
        ball("glow", YELLOW, (x, top + 12, 0), 14.0, Q(18, 8), Q(10, 5))


# ================= nm-boba 珍珠奶茶 =================
BOBA = {"cup_y": 160.0, "r_bot": 50.0, "r_top": 68.0, "round": 15.0}


def cup_r(y):
    b = BOBA
    return b["r_bot"] + (b["r_top"] - b["r_bot"]) * y / b["cup_y"]


def cup_frame(ang, y, lift=0.0):
    """杯面上一點：ang 是從正面（+z）往 +x 轉的角度。回傳 (位置, 本地到世界的旋轉)。"""
    b = BOBA
    slope = (b["r_top"] - b["r_bot"]) / b["cup_y"]
    r = cup_r(y)
    out = Vector((math.sin(ang), -slope, math.cos(ang))).normalized()
    p = Vector((math.sin(ang) * r, y, math.cos(ang) * r)) + out * lift
    return p, basis(out, (0, 1, 0))


def boba():
    b = BOBA
    cy, rr = b["cup_y"], b["round"]
    # 杯身：上寬下窄的圓角杯，青色
    rb, rt = b["r_bot"] - rr, b["r_top"] - rr
    poly = [(-rb, rr), (rb, rr), (rt, cy), (-rt, cy)]
    cup = revolve(lambda r, y: poly2(r, y, poly) - rr)
    field(cup, (-72, -2, -72), (72, cy + 18, 72), 1.4, Q(2400, 220), ("paint", CYAN))
    # 杯口一圈桃紅封口圈
    field(torus((0, cy, 0), b["r_top"] + 1.5, 6.0), (-80, cy - 8, -80), (80, cy + 8, 80), 1.0, Q(1100, 200), ("paint", PINK))
    # 圓頂蓋（白色）＋吸管插進去的地方長出一圈圓潤的凸緣
    sa, sb = Vector((-6, 168, -10)), Vector((24, 221.5, -1))
    axis = (sb - sa).normalized()
    dome = ellipsoid((0, cy, 0), (b["r_top"] + 2, 40, b["r_top"] + 2))
    # 找吸管穿出圓頂的位置
    t = np.linspace(0, 1, 400)
    line = np.array([tuple(sa.lerp(sb, x)) for x in t])
    k = int(np.argmax(dome(line) > 0))
    entry = Vector(line[k])
    collar = cone(entry - axis * 6, entry + axis * 3, 13.5, 10.5)
    lid = lambda P: smax(smin(dome(P), collar(P), 7.0), -(P[:, 1] - (cy - 5)), 2.0)
    field(lid, (-74, cy - 8, -74), (74, cy + 46, 74), 1.0, Q(2000, 220), ("paint", WHITE), hmax=Q(1.6, 3.0))
    # 粗吸管：黃色，斜斜插著，頂端圓圓的，頂點在 y=230
    field(cone(sa, sb, 8.5), (-20, 160, -24), (38, 232, 12), 0.9, Q(700, 60), ("paint", YELLOW))
    # 杯身下半部看得到的大顆珍珠（最深的紫），半埋在杯面
    rows = Q([(19, 13, 0.0), (41, 14, 0.5), (63, 15, 0.0)], [(22, 5, 0.0), (48, 5, 0.5)])
    for y, n, shift in rows:
        for i in range(n):
            ang = (i + shift) / n * TAU
            p, R = cup_frame(ang, y, -4.0)
            ball("paint", INK, tuple(p), 10.0, Q(9, 6), Q(5, 3), R)
    # 正面的笑臉：一雙大圓眼（有白色高光）、張開的笑嘴與桃紅舌頭、兩團腮紅
    eyes = []
    for sx in (-1, 1):
        p, R = cup_frame(sx * 0.33, 116, -1.0)
        eyes.append(ellipsoid(tuple(p), (8.5, 12.5, 4.2), R))
        if not LOW:
            ang = sx * 0.33
            for du, dv, rad in ((-2.8, 4.5, 3.2), (2.6, -4.4, 1.7)):
                q, _ = cup_frame(ang + du / cup_r(116 + dv), 116 + dv, 2.6)
                ball("paint", WHITE, tuple(q), rad, 8, 5)
    field(union(eyes), (-36, 98, 40), (36, 134, 75), 0.5, Q(700, 70), ("paint", INK))
    p, R = cup_frame(0.0, 92, -0.6)
    Rm = np.asarray(R)
    mouth_c = V3(p)
    mouth_e = ellipsoid(mouth_c, (13.0, 10.0, 3.6), R)
    up = Rm[:, 1]
    mouth = lambda P: smax(mouth_e(P), (P - mouth_c) @ up - 1.5, 1.5)
    field(mouth, (-18, 78, 50), (18, 98, 75), 0.5, Q(500, 50), ("paint", INK))
    q, R2 = cup_frame(0.0, 85.5, 0.3)
    tongue = ellipsoid(tuple(q), (6.5, 3.6, 3.4), R2)
    field(lambda P: smax(tongue(P), (P - mouth_c) @ up - 1.0, 1.0), (-12, 78, 50), (12, 93, 75), 0.45, Q(300, 30), ("paint", PINK))
    cheeks = []
    for sx in (-1, 1):
        p, R = cup_frame(sx * 0.6, 98, -0.6)
        cheeks.append(ellipsoid(tuple(p), (9.5, 5.5, 2.6), R))
    field(union(cheeks), (-60, 88, 20), (60, 108, 75), 0.5, Q(500, 50), ("paint", PINK))


# ================= nm-goldfish 充氣大金魚 =================
def fish_body():
    return union([
        ellipsoid((4, 0, 0), (56, 49, 42)),
        ellipsoid((34, 4, 0), (28, 39, 38)),
        cone((-28, 0, 0), (-60, 1, 0), 28, 15),
    ], 12.0)


def wavy(f2d, amp, half, rr):
    """薄鰭：平面外形 f2d 沿 z 擠出，中面照 amp(x, y) 往旁邊波浪起伏（飄逸）。"""
    def f(P):
        return extrude(f2d(P[:, 0], P[:, 1]), P[:, 2] - amp(P[:, 0], P[:, 1]), 0, half, rr)
    return f


def ell2(x, y, cx, cy, rx, ry, ang):
    cs, sn = math.cos(ang), math.sin(ang)
    u = (x - cx) * cs + (y - cy) * sn
    v = -(x - cx) * sn + (y - cy) * cs
    k0 = np.hypot(u / rx, v / ry)
    k1 = np.hypot(u / (rx * rx), v / (ry * ry))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def goldfish():
    body = fish_body()
    field(body, (-66, -53, -45), (66, 47, 45), 1.1, Q(3000, 320), ("paint", YELLOW))
    # 尾鰭：三片大大的薄鰭從尾柄往後散開，離尾柄越遠波浪越大，像在水裡飄
    def tail2(x, y):
        up = ell2(x, y, -97, 30, 37, 18, 0.62)
        mid = ell2(x, y, -104, 1, 27, 11, 0.04)
        dn = ell2(x, y, -95, -27, 35, 16, -0.58)
        root = ell2(x, y, -62, 0, 15, 15, 0)
        return smin(smin(smin(up, mid, 4.0), dn, 4.0), root, 9.0)
    amp = lambda x, y: 10.0 * np.clip((-x - 60) / 68, 0, 1) ** 1.3 * np.sin(x / 10.0 + y / 22.0 + 4.0)
    field(wavy(tail2, amp, 2.1, 2.1), (-134, -50, -16), (-46, 60, 16), 0.6, Q(2600, 230), ("paint", PINK), thin=True)
    # 背鰭：一片往後飄的帆；根部是一道貼著背脊的圓脊，跟身體自然接起來（不會露縫）
    dorsal2 = lambda x, y: smin(ell2(x, y, -6, 50, 30, 15, -0.32), ell2(x, y, -32, 43, 18, 10, -0.6), 5.0)
    damp = lambda x, y: 4.0 * np.clip((y - 44) / 22, 0, 1) * np.sin(x / 9.0)
    dfin = wavy(dorsal2, damp, 2.1, 2.1)
    ridge = ellipsoid((-12, 43, 0), (32, 7, 5.5), basis((0, 0, 1), (0.15, 1, 0)))
    field(union([dfin, ridge], 4.0), (-56, 28, -12), (26, 70, 12), 0.6, Q(1000, 100), ("paint", PINK), thin=True)
    # 腹鰭與胸鰭：小小的薄片，斜斜貼在身體兩側
    fins = []
    for sz in (-1, 1):
        fins.append(ellipsoid((8, -26, sz * 37), (9, 17, 2.4), basis((0.3, -0.45, sz * 0.85), (-1, -0.5, 0))))
        fins.append(ellipsoid((-28, -40, sz * 18), (8, 14, 2.2), basis((0, -0.4, sz), (-1, -0.6, 0))))
    field(union(fins), (-50, -56, -54), (30, -10, 54), 0.5, Q(800, 80), ("paint", PINK), thin=True)
    # 可愛的小嘴：鼻頭下面一道彎彎的微笑（最深的紫），兩端翹起來
    pts = []
    for k in range(9):
        zz = -8.0 + 16.0 * k / 8
        yy = -7.0 + 0.055 * zz * zz
        xx = 34 + 28 * math.sqrt(max(0.0, 1 - ((yy - 4) / 39) ** 2 - (zz / 38) ** 2)) - 0.6
        pts.append((xx, yy, zz))
    field(chain(pts, 1.9, 1.0), (52, -14, -14), (66, 2, 14), 0.4, Q(400, 40), ("paint", INK))
    # 大眼睛：白眼球、深紫大眼珠、白色高光
    for sz in (-1, 1):
        cen = Vector((37, 15, sz * 30))
        ball("paint", WHITE, tuple(cen), 15.5, Q(20, 9), Q(12, 5))
        look = Vector((0.45, 0.05, sz)).normalized()
        R = basis(tuple(look), (0, 1, 0))
        ball("paint", INK, tuple(cen + look * 10.2), (8.8, 9.6, 6.0), Q(16, 8), Q(9, 4), R)
        if not LOW:
            for du, dv, rad in ((-3.0, 3.6, 2.6), (2.6, -3.0, 1.3)):
                Rm = np.asarray(R)
                q = Vector(cen + look * 16.0) + Vector(Rm[:, 0] * du * sz + Rm[:, 1] * dv)
                ball("paint", WHITE, tuple(q), rad, 8, 5)


# ================= nm-scoop 撈金魚攤 =================
def fishlet(cen, heading, length, bend):
    """水盆裡的小金魚：胖身體加一片尾巴，一整塊。"""
    h = basis((math.cos(heading), 0, -math.sin(heading)), (0, 1, 0))  # 本地 z = 魚頭方向
    s = length / 30.0
    body = ellipsoid(cen, (5.2 * s, 5.0 * s, 9.5 * s), h)
    Hm = np.asarray(h)
    fwd = Hm[:, 2]
    side = Hm[:, 0]
    tail_c = V3(cen) - fwd * 11.5 * s + side * bend * s
    Rt = basis(tuple(fwd), (0, 1, 0))
    tail = ellipsoid(tail_c, (1.6 * s, 6.5 * s, 5.0 * s), Rt)
    return union([body, tail], 3.0 * s)


def scoop():
    # 圓形大水盆：黃色圓角盆身、白色圓潤盆緣
    def basin2(r, y):
        outer = rbox2(r, y, 0, 17, 58, 17, 11)
        cav = rbox2(r, y, 0, 33, 50, 26, 9)
        return smax(outer, -cav, 3.0)
    field(revolve(basin2), (-62, -2, -62), (62, 38, 62), 1.1, Q(1800, 150), ("paint", YELLOW))
    field(torus((0, 34, 0), 55.0, 5.2), (-62, 27, -62), (62, 41, 62), 1.0, Q(1000, 130), ("paint", WHITE))
    # 水面（青）
    water = revolve(lambda r, y: rbox2(r, y, 0, 21, 52, 10, 3))
    field(water, (-54, 9, -54), (54, 33, 54), 1.2, Q(500, 60), ("paint", CYAN))
    # 小金魚：五隻，桃紅與白色，浮在水面上，一隻跳出水面
    pinks = [fishlet((-24, 33, 14), 0.4, 30, 2.0), fishlet((20, 33, -22), 2.6, 28, -2.0), fishlet((10, 48, 26), -0.9, 26, 3.0)]
    whites = [fishlet((-16, 33, -28), 4.0, 26, -2.0), fishlet((30, 33, 12), 1.6, 26, 2.0)]
    field(union(pinks), (-50, 24, -50), (50, 62, 50), 0.6, Q(1100, 100), ("paint", PINK))
    field(union(whites), (-50, 24, -50), (50, 62, 50), 0.6, Q(700, 70), ("paint", WHITE))
    # 中間的白柱子：水裡冒出一圈圓圓的底座，往上撐住傘
    pole = union([cone((0, 26, 0), (0, 160, 0), 4.6), (sphere((0, 26, 0), 9.0)), torus((0, 128, 0), 4.0, 2.5)], 5.0)
    field(pole, (-12, 16, -12), (12, 162, 12), 0.6, Q(500, 60), ("paint", WHITE))
    # 波浪邊圓傘頂：薄殼，十二片桃紅白相間，邊緣一片一片圓圓的
    lobes = 12
    cen_y, R, th = 98.0, 70.0, 2.4

    def edge(ang):
        return 55.0 + 6.0 * abs(math.cos(ang * lobes / 2)) ** 0.7

    nt, nb, nrim = Q(12, 3), Q(8, 2), Q(6, 2)
    s1, s2 = 0.5, 0.62

    def canopy(ang, t):
        """傘面一欄的斷面：從頂點沿外面到傘緣，繞過圓圓的傘緣，再沿裡面回到頂點。"""
        re = edge(ang)

        def mid(r):
            y = math.sqrt(R * R - r * r)
            return np.array([r, cen_y + y]), np.array([r, y]) / R
        if t <= s1:
            m, u = mid(t / s1 * re)
            q, o = m + u * th, u
        elif t <= s2:
            m, u = mid(re)
            w = np.array([u[1], -u[0]])
            ph = (t - s1) / (s2 - s1) * math.pi
            o = u * math.cos(ph) + w * math.sin(ph)
            q = m + o * th
        else:
            m, u = mid((1 - (t - s2) / (1 - s2)) * re)
            q, o = m - u * th, -u
        sa, ca = math.sin(ang), math.cos(ang)
        return (q[0] * sa, q[1], q[0] * ca), (o[0] * sa, o[1], o[0] * ca)
    ss = [s1 * k / nt for k in range(nt)] + [s1 + (s2 - s1) * k / nrim for k in range(nrim)] + [s2 + (1 - s2) * k / nb for k in range(nb + 1)]
    gw = TAU / lobes
    cols = Q(5, 2)
    for g in range(lobes):
        a0 = -math.pi + (g - 0.5) * gw
        us = [a0 + gw * k / cols for k in range(cols + 1)]
        sheet("paint", PINK if g % 2 == 0 else WHITE, canopy, us, ss, urange=(a0, a0 + gw))
    field(sphere((0, 172, 0), 7.0), (-9, 162, -9), (9, 181, 9), 0.6, Q(200, 30), ("paint", YELLOW))
    # 一圈燈泡：每片傘緣的尖端掛一顆
    for i in range(lobes * Q(2, 1)):
        ang = i / (lobes * Q(2, 1)) * TAU
        edge = 55.0 + 6.0 * abs(math.cos(ang * lobes / 2)) ** 0.7
        y = cen_y + math.sqrt(max(R * R - edge * edge, 0)) - 4.5
        ball("glow", YELLOW, (math.sin(ang) * (edge - 2.5), y, math.cos(ang) * (edge - 2.5)), 3.6, Q(9, 6), Q(5, 3))


# ================= nm-candy 糖葫蘆 =================
def candy():
    # 胖圓座：青色的大圓角座，中間鼓起一團，竹籤插進去的地方自然長出圓角
    def base2(r, y):
        drum = rbox2(r, y, 0, 17, 50, 17, 13)
        hump = np.hypot(r / 20.0, (y - 33) / 6.0) * 6.0 - 6.0
        return smin(drum, hump, 6.0)
    base = lambda P: smin(revolve(base2)(P), cone((0, 34, 0), (0, 40, 0), 7.5, 5.2)(P), 5.0)
    field(base, (-54, -2, -54), (54, 44, 54), 1.0, Q(1800, 180), ("paint", CYAN))
    field(torus((0, 17, 0), 50.0, 4.5), (-57, 10, -57), (57, 24, 57), 0.9, Q(1000, 100), ("paint", YELLOW))
    # 白色竹籤：底座和第一顆果子之間露出一小段，頂端也冒出一點點
    field(cone((0, 22, 0), (0, 216.5, 0), 4.6), (-7, 20, -7), (7, 224, 7), 0.6, Q(300, 30), ("paint", WHITE))
    # 五顆又圓又亮的大果子（桃紅，直徑約 60），一顆疊一顆、微微重疊
    ys = [69.0, 102.0, 135.0, 168.0, 200.0]
    rads = [(30.5, 22.5), (30.0, 22.5), (30.0, 22.5), (29.5, 22.0), (29.0, 21.5)]
    fruits = [ellipsoid((0, y, 0), (r, ry, r)) for y, (r, ry) in zip(ys, rads)]
    field(union(fruits, 3.0), (-33, 42, -33), (33, 224, 33), 0.9, Q(4200, 420), ("paint", PINK))
    # 糖衣的亮光：每顆左上方一塊白色發光的光斑，加一個小亮點
    for y, (r, ry) in zip(ys, rads):
        d = Vector((-0.42, 0.45, 0.78)).normalized()
        R = basis(tuple(d), (0, 1, 0))
        p = Vector((d.x * r, y + d.y * ry, d.z * r)) * 1.0
        p = Vector((p.x * 0.97, y + (p.y - y) * 0.97, p.z * 0.97))
        ball("glow", WHITE, tuple(p), (7.0, 3.8, 1.6), Q(12, 6), Q(6, 3), np.asarray(R) @ np.asarray(basis((0, 0, 1), (0.6, 1, 0))))
        if not LOW:
            d2 = Vector((0.25, -0.1, 1)).normalized()
            p2 = Vector((d2.x * r * 0.985, y + d2.y * ry * 0.985, d2.z * r * 0.985))
            ball("glow", WHITE, tuple(p2), 2.0, 8, 4)


# ================= nm-ringtoss 套圈圈 =================
def bottle2(r, y):
    body = rbox2(r, y, 0, 24, 18, 24, 8)
    neck = seg2(r, y, 0, 44, 0, 78) - 7.0
    lip = np.hypot(r - 6.0, y - 79.0) - 3.6
    return smin(smin(body, neck, 13.0), lip, 2.0)


def ringtoss():
    # 圓角底座（深紫偏亮那一種）
    field(rbox((0, 7, 0), (65, 7, 26), 6.5), (-68, -2, -29), (68, 16, 29), 1.0, Q(1400, 140), ("paint", VIOLET))
    looks = [PINK, CYAN, YELLOW]
    for i, x in enumerate((-42.0, 0.0, 42.0)):
        f = revolve(bottle2, (x, 13.5, 0))
        # 瓶身中段一圈白色標籤（用水平面切開分色）
        cuts = [((0, 13.5 + 17, 0), (0, 1, 0)), ((0, 13.5 + 33, 0), (0, 1, 0))]
        pick = lambda C: ((C[:, 1] > 30.5) & (C[:, 1] < 46.5)).astype(int)
        field(f, (x - 20, 11, -20), (x + 20, 98, 20), 0.8, Q(2100, 130), [("paint", looks[i]), ("paint", WHITE)], cuts, pick)
    # 兩個粗圈圈：斜斜套在左右兩支瓶子的瓶肩上
    for x, color, tilt in ((-42.0, YELLOW, 0.26), (42.0, PINK, -0.3)):
        axis = (math.sin(tilt), math.cos(tilt), 0.12)
        field(torus((x - math.sin(tilt) * 4, 13.5 + 55, 0), 16.5, 5.2, axis), (x - 26, 50, -26), (x + 26, 88, 26), 0.8, Q(1300, 100), ("paint", color))


# ================= nm-cart 夜市攤車 =================
def cart():
    # 胖輪子：深紫圓胎、黃色圓輪蓋
    for x in (-48.0, 48.0):
        for sz in (-1, 1):
            tire = torus((x, 23, sz * 29), 14.0, 9.0, (0, 0, 1))
            field(tire, (x - 25, -1, sz * 29 - 11), (x + 25, 47, sz * 29 + 11), 0.9, Q(500, 40), ("paint", INK))
            field(ellipsoid((x, 23, sz * 33.5), (10.5, 10.5, 5.5)), (x - 13, 9, sz * 33.5 - 7), (x + 13, 37, sz * 33.5 + 7), 0.6, Q(200, 20), ("paint", YELLOW))
    # 圓角車身：青色，中間一條白色腰帶
    body = rbox((0, 52, 0), (72, 26, 27), 15.0)
    cuts = [((0, 43, 0), (0, 1, 0)), ((0, 51, 0), (0, 1, 0))]
    pick = lambda C: ((C[:, 1] > 43) & (C[:, 1] < 51)).astype(int)
    field(body, (-75, 24, -30), (75, 80, 30), 1.1, Q(1600, 150), [("paint", CYAN), ("paint", WHITE)], cuts, pick)
    # 白色檯面
    field(rbox((0, 80, 2), (75, 4.5, 32), 4.4), (-77, 74, -32), (77, 87, 36), 0.8, Q(900, 90), ("paint", WHITE), hmax=Q(3.0, 4.0))
    # 兩支白柱子撐著雨棚
    posts = union([cone((sx * 66, 82, -24), (sx * 66, 147, -24), 4.0) for sx in (-1, 1)])
    field(posts, (-72, 80, -30), (72, 156, -18), 0.6, Q(400, 40), ("paint", WHITE))
    # 條紋雨棚：拱起來的薄棚，往前垂，前緣一片一片圓圓的；八條桃紅白相間
    stripes, half, th, back = 8, 77.0, 2.3, -36.0
    sw = 2 * half / stripes

    def roof(x, z):
        return 158.0 - 0.0085 * (z + 18.0) ** 2 - 0.0016 * x * x

    def front(x):
        k = (x + half) / sw
        return 40.0 + 5.5 * abs(math.cos(math.pi * (k - math.floor(k) - 0.5))) ** 0.8

    nt, nf, nb, nk = Q(9, 3), Q(5, 2), Q(6, 2), Q(3, 2)
    marks = [nt, nf, nb, nk]
    tot = sum(marks)

    def awning(x, t):
        """雨棚一欄的封閉斷面：上面從後往前、繞過前緣、下面從前往後、繞過後緣；兩端厚度收成圓邊。"""
        e = max(0.0, abs(x) - (half - 3.0)) / 3.0
        tk = th * math.sqrt(max(0.0, 1 - e * e))
        zf = front(x)

        def frame(z):
            n = V3((0.0032 * x, 1, 0.017 * (z + 18.0)))
            n /= np.linalg.norm(n)
            tz = V3((0, -0.017 * (z + 18.0), 1))
            tz -= n * (tz @ n)
            return V3((x, roof(x, z), z)), n, tz / np.linalg.norm(tz)
        k = t * tot
        if k <= nt:
            m, n, _ = frame(back + (zf - back) * k / nt)
            o = n
        elif k <= nt + nf:
            m, n, w = frame(zf)
            ph = (k - nt) / nf * math.pi
            o = n * math.cos(ph) + w * math.sin(ph)
        elif k <= nt + nf + nb:
            m, n, _ = frame(zf + (back - zf) * (k - nt - nf) / nb)
            o = -n
        else:
            m, n, w = frame(back)
            ph = math.pi + (k - nt - nf - nb) / nk * math.pi
            o = n * math.cos(ph) - w * math.sin(ph)
        return tuple(m + o * tk), tuple(o)
    ss = [k / tot for k in range(tot)]
    cols = Q(4, 2)
    for g in range(stripes):
        x0 = -half + g * sw
        us = [x0 + sw * k / cols for k in range(cols + 1)]
        sheet("paint", PINK if g % 2 == 0 else WHITE, awning, us, ss, wrap_s=True, urange=(x0, x0 + sw))
    # 前緣一排燈泡：每片垂邊的尖端下面一顆，貼著棚子下緣
    for g in range(stripes):
        x = -half + (g + 0.5) * sw
        z = front(x) - 3.5
        ball("glow", YELLOW, (x, roof(x, z) - th - 3.6, z), 4.2, Q(12, 6), Q(6, 3))


# ================= nm-arrow 牆上大箭頭 =================
ARROW = {"half_h": 45.0, "edge": 8.0}


def arrow_outline(hh):
    """箭頭本體的平面外形：粗桿加三角頭，轉角都磨成大圓角；hh 是三角頭（還沒磨圓前）的半高。"""
    R = 9.0
    shaft = inset_convex([(-50, -16), (6, -16), (6, 16), (-50, 16)], R)
    head = inset_convex([(-2, -hh), (46, 0), (-2, hh)], R)
    return lambda x, y: smin(poly2(x, y, shaft), poly2(x, y, head), 7.0) - R


def arrow():
    e = ARROW["edge"]
    # 三角頭的角磨圓後會變矮：找出磨圓後含粗邊剛好半高 45 的三角頭大小
    gx, gy = np.meshgrid(np.linspace(-10, 30, 160), np.linspace(20, 70, 400))
    lo_h, hi_h = 30.0, 70.0
    for _ in range(24):
        mid = (lo_h + hi_h) / 2
        d = arrow_outline(mid)(gx.ravel(), gy.ravel()) - e
        top = gy.ravel()[d <= 0].max() if (d <= 0).any() else 0
        lo_h, hi_h = (mid, hi_h) if top < ARROW["half_h"] else (lo_h, mid)
    d_body = arrow_outline((lo_h + hi_h) / 2)
    lo, hi = (-62, -48, -8), (58, 48, 12)
    # 本體：白色發光的胖枕頭形，前面鼓起來（遊戲端用 instanceColor 染色）
    body = lambda P: extrude(d_body(P[:, 0], P[:, 1]), P[:, 2], 2.0, 8.0, 7.5)
    field(body, lo, hi, 0.7, Q(3600, 380), ("glow", WHITE))
    # 深紫粗邊：包住本體一圈，比本體低一點
    border = lambda P: extrude(np.maximum(d_body(P[:, 0], P[:, 1]) - e, -(d_body(P[:, 0], P[:, 1]) + 1.5)), P[:, 2], 0.0, 6.0, 5.0)
    field(border, lo, hi, 0.6, Q(3600, 380), ("paint", INK), hmax=Q(1.0, 1.6))


BUILDS = {
    "nm-sign": sign,
    "nm-boba": boba,
    "nm-goldfish": goldfish,
    "nm-scoop": scoop,
    "nm-candy": candy,
    "nm-ringtoss": ringtoss,
    "nm-cart": cart,
    "nm-arrow": arrow,
}
REACH = {"nm-sign": 16.0, "nm-arrow": 5.0}


def main():
    global LOW
    out_path = sys.argv[sys.argv.index("--") + 1]
    only = [n for n in os.environ.get("KART_ONLY", "").split(",") if n]
    meshes = {}
    for base, build in BUILDS.items():
        for name in (base, base + "-low"):
            if only and name not in only:
                continue
            LOW = name.endswith("-low")
            c.reset()
            PARTS.clear()
            build()
            data = bake(REACH.get(base, 12.0))
            tris = 0
            allp = []
            for key, d in data.items():
                meshes[f"{name}|{key}"] = d
                tris += len(d["index"]) // 3
                allp.append(np.asarray(d["pos"]).reshape(-1, 3))
            P = np.concatenate(allp)
            lo, hi = P.min(0), P.max(0)
            print(f"面數 {name} {tris}  範圍 x {lo[0]:.1f}～{hi[0]:.1f}  y {lo[1]:.1f}～{hi[1]:.1f}  z {lo[2]:.1f}～{hi[2]:.1f}", flush=True)
    c.save(out_path, meshes)


main()
