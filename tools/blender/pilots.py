"""西遊記師徒四人的 Q 版賽車手：孫悟空、豬八戒、沙悟淨、唐三藏都做好了，打包成 models/pilots.bin。

加角色：照 MONKEY、PIG、FRIAR、MONK 的格式寫一份 {"head", "eyes", "parts"}，加進 CHARACTERS，零件名稱就是 pilot-<角色>-<零件>。
試做時用環境變數只建指定角色，例如 PILOTS=pig node tools/blender/forge.js --scene=pilots，
其他角色沿用上次建好的暫存（系統暫存資料夾的 kart-pilots-cache）；交件前一定要不設 PILOTS 完整建一次。

座標系：和 kart-models.js 的 sitter（座艙縮放前的角色座標）一樣，臉朝 +x、y 向上、+z 是角色的右手邊。
遊戲端要坐進車裡時，套用 kart-models.js 的 seated()（先平移 (3, -13, 0)、縮 0.78 倍、再平移 (-2.6, 11.1, 0)）。
每個零件都存成「組裝好的位置」，不是各自歸零；做動畫時把零件放進一個群組，群組放在樞紐點，
網格往回平移樞紐點的負值，再轉群組即可。

做法：頭、臉、耳、毛、身體、手臂、尾巴都是「隱函數雕塑」：橢球、錐管、彎曲的毛束用平滑聯集融在一起，
平滑減去做出嘴縫、耳窩與衣褶，再用 surface nets 取等值面、投影回曲面、用 Blender 的減面收到面數上限，
法線直接取隱函數的梯度（三角形怎麼排，明暗都平滑）。
眼睛、眉毛、嘴線、衣領、腰帶、虎紋都是貼著曲面射線投影出來的貼片（有厚度，邊緣埋進底下），顏色交界是銳利的。
金箍與金箍棒是沿曲面或軸線掃掠的金屬件。

零件（名稱｜面數：精細／手機｜樞紐點｜朝向與預設姿勢）：
- pilot-monkey-body 軀幹、交領、紅腰帶與結、虎皮裙、一圈圈纏上去的布綁腿與交叉細繩、黑鞋面白厚底的布靴（手機版沒有腿）｜4,008／284｜(-4.2, 9.0, 0) 骨盆中心｜坐姿，大腿朝 +x 前伸
- pilot-monkey-head 頭、桃心臉、招風耳、一撮撮尖端收細的毛流、金箍、眉毛、嘴線、火眼的紅眼影｜4,587／603｜(-3.1, 16.6, 0) 脖子根部｜正臉朝 +x；轉頭繞 y、點頭繞 z、歪頭繞 x
- pilot-monkey-arm-l 左手（-z 側）：短袖與紅袖口、毛茸前臂、握著方向盤的四根手指與拇指｜1,148／74｜(-3.7, 16.0, -4.3) 肩膀｜預設握方向盤，拳心在 (3.9, 14.6, -2.9)
- pilot-monkey-arm-r 右手（+z 側），和左手鏡射｜1,146／74｜(-3.7, 16.0, 4.3)｜同上，拳心在 (3.9, 14.6, 2.9)
- pilot-monkey-tail 尾巴（根部粗、中下段鼓、往上漸細，尾端一撮毛）｜480／40｜(-7.2, 9.6, 0) 尾根｜往後穿過椅背，往左（-z）甩成 S 形沿著頭的左側往上，尾端往外捲成問號
- pilot-monkey-staff 金箍棒（紅身、兩端金箍有刻紋）｜512／60｜(-9.4, 18.0, 0.25) 棒身中點｜斜揹在背後，下端在左（-z）、上端在右（+z）
- pilot-monkey-eyes 睜眼：眼白、金色虹膜、瞳孔、高光、上眼瞼與往上挑的眼尾（手機版沒有眼尾）｜1,024／156｜(2.8, 21.2, 0) 兩眼中間｜跟著頭動；眨眼時沿 y 壓扁
- pilot-monkey-eyes-dizzy 暈眩：螺旋眼｜1,032／196｜同上｜和 -eyes 二選一顯示
合計（兩組眼睛都算）：精細版 13,937、手機版 1,487（上限 14,000／1,600；kart-models.test.js 另外檢查手機版 1,500，所以實際壓在 1,500 以內）。

豬八戒（pilot-pig-*）：骨架、五官比例、眼睛畫法、拳頭都和悟空共用，樞紐點相同的零件不再重複寫：
- pilot-pig-body 露出來的圓肚子、敞開的深藍黑僧衣與褐色衣襟、念珠、紅褐腰帶、下襬、綁腿與鞋（手機版沒有腿、念珠）｜4,309／189｜同悟空 body
- pilot-pig-head 粉色圓臉、豬鼻（鼻盤兩個深鼻孔）、垂下的大扇耳與耳窩、黑僧帽、彎眉、嘴線、兩根短獠牙｜3,636／688｜同悟空 head
- pilot-pig-arm-l、pilot-pig-arm-r 寬袖、褐色袖口、粉色前臂與拳頭（四指與拇指）｜1,231／69、1,231／69｜同悟空 arm
- pilot-pig-rake 九齒釘耙：木柄、鐵耙頭與雲頭背板、九根耙齒（耙頭放大 1.25 倍）｜760／104｜(-10.03, 20.15, 2.52) 外框中心｜斜揹在背後，下端在左（-z），耙頭整個高過帽子、在頭頂右上方，耙齒朝後上方
- pilot-pig-eyes、pilot-pig-eyes-dizzy 深褐虹膜，其餘同悟空｜1,024／156、1,032／196｜(2.8, 21.5, 0)，五官比悟空高 0.35，讓出豬鼻的位置
合計：精細版 13,223、手機版 1,471。

沙悟淨（pilot-friar-*）：骨架、樞紐點同上，眼睛在 (2.8, 21.2, 0)：
- pilot-friar-head 青灰靛色光頭、眉骨、寬鼻、小耳、紅褐大鬍子（一撮撮毛束、八字鬍、嘴露出來）、後腦一圈短髮、粗眉、嘴線｜3,991／528
- pilot-friar-body 暗綠僧袍、從左肩斜到右腰的褐色袈裟、一整圈骨白色大念珠（圓珠，後頸也有）、麻繩腰帶、下襬、綁腿與鞋（手機版沒有腿）｜4,510／343
- pilot-friar-arm-l、-arm-r 暗綠寬袖、褐色袖口、青灰前臂與拳頭｜1,192／69、1,191／69
- pilot-friar-spade 降妖寶杖：紅褐漆杖身、兩端鐵箍，上端月牙（尖角朝上、高過頭頂）、下端鏟頭｜746／111｜(-9.7, 18.0, 0.25) 外框中心｜下端（鏟）在左腰後，月牙在右上方
- pilot-friar-eyes、-eyes-dizzy 深灰虹膜｜1,024／156、1,032／196
合計：精細版 13,686、手機版 1,472。

唐三藏（pilot-monk-*）：骨架、樞紐點同上，眼睛在 (2.8, 21.2, 0)：
- pilot-monk-head 白淨的淺膚色臉、小鼻、小耳、溫和的笑、細彎眉、眉心一點紅；毗盧帽：紅色帽身、金箍、頂上金珠、五片金邊紅底的蓮花帽瓣（中間一顆金圓飾）、兩側垂下的金黃短帶｜3,860／572
- pilot-monk-body 內層淺色僧衣、從左肩斜披到右腋下的大紅袈裟（右肩露出內衣）、貼著曲面走的金色田相紋（細管，不是貼片）與斜邊金邊、左胸金環、紅色下襬、淺色褲管與鞋（手機版沒有腿、格線、金環）｜3,486／154
- pilot-monk-arm-l 紅袖（披著袈裟那一側）、pilot-monk-arm-r 淺色袖，都是金色袖口｜1,192／69、1,191／69
- pilot-monk-khakkhara 九環錫杖：紅褐漆杖身、金色桃形杖頭與頂珠、九個金環（右五左四，環面朝後，從車後數得出來）｜1,102／266｜(-9.7, 20.0, 2.15) 外框中心｜杖頭在帽子右上方，和帽子錯開
- pilot-monk-eyes、-eyes-dizzy 黑褐虹膜｜1,024／156、1,032／196
合計：精細版 12,887、手機版 1,482。

四個角色的 pilots.bin 合計約 600 KB（上限 1.5 MB），完整建一次約 5 到 10 分鐘（看機器忙不忙）。
每個零件都有手機版（名稱加 -low），輪廓和顏色一樣，段數少、少了高光、刻紋與毛片這類小零件；
手機版的頭和拳頭是經緯球沿半徑投影到隱函數表面（減面減到一兩百面時輪廓會被拉成尖角），
悟淨、三藏的臉再把凸出的頂點往回收一點（relax），鼻子才不會變成尖尖的鳥嘴；手機版的遮蔽也比精細版淡。

材質鍵（遊戲端照鍵給質感，顏色在頂點色）：skin 皮膚（粗糙 0.55）、fur 毛（0.8）、cloth 布（0.85）、
lacquer 紅漆（0.35）、gold 金屬（粗糙 0.3、金屬 0.9）、eye 眼睛（0.15、亮面）、glow 高光（不受光）。
"""
import json
import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402

TAU = math.tau
LOW = False  # 手機版


def Q(hi, lo):
    """精細版用 hi，手機版用 lo。"""
    return lo if LOW else hi


# ================= 共用設定（四個角色共用，下一張工作單沿用） =================
# 材質鍵：質感由遊戲端決定，這裡只記用途
MATS = ("skin", "fur", "cloth", "lacquer", "gold", "eye", "glow")

# 坐姿骨架：四個角色的頭、肩、手、骨盆都在同一個位置，方向盤和座椅才對得上
RIG = {
    "head": Vector((-2.6, 21.6, 0.0)),  # 頭心
    "neck": Vector((-3.1, 16.6, 0.0)),  # 頭的樞紐
    "chest": Vector((-4.0, 13.8, 0.0)),
    "pelvis": Vector((-4.2, 9.0, 0.0)),  # 身體的樞紐
    "shoulder": Vector((-3.7, 16.0, 4.3)),  # z 取正負
    "elbow": Vector((0.1, 13.4, 5.5)),
    "hand": Vector((3.9, 14.6, 2.9)),  # 握方向盤的拳心
    "knee": Vector((2.0, 9.2, 2.7)),
    "ankle": Vector((4.4, 4.7, 2.9)),
    "tail": Vector((-7.2, 9.6, 0.0)),
}
# 頭身比 1：2.5 的 Q 版頭：前後、上下、左右半徑
HEAD_R = Vector((5.3, 5.6, 5.6))


def face_layout(head=None, r=None, **over):
    """臉部五官的位置，全部由頭心與頭的半徑換算，四個角色的五官比例一致。over 可以個別微調。"""
    h = Vector(head or RIG["head"])
    r = Vector(r or HEAD_R)
    lay = {
        "eye_y": h.y - 0.08 * r.y,  # 眼睛在頭心略低（Q 版的大眼睛位置）
        "eye_z": 0.3 * r.z,  # 兩眼中心的間距的一半
        "eye_ry": 0.28 * r.y,  # 眼睛的半高
        "eye_rz": 0.215 * r.z,  # 眼睛的半寬
        "brow_y": h.y + 0.26 * r.y,
        "mouth_y": h.y - 0.69 * r.y,
        "nose_y": h.y - 0.4 * r.y,
        "ear_y": h.y - 0.08 * r.y,
        "ear_z": 1.14 * r.z,
        "ear_x": h.x - 0.05 * r.x,
        "chin_y": h.y - 0.9 * r.y,
    }
    lay.update(over)
    return lay


def arm_pose(side, rig=RIG):
    """手臂的三個關節（肩、肘、拳心），side = +1 右手、-1 左手。"""
    return [Vector((rig[k].x, rig[k].y, rig[k].z * side)) for k in ("shoulder", "elbow", "hand")]


def seat_pose(rig=RIG):
    """坐姿的腿：骨盆、膝、踝（左右腿 z 取正負）。"""
    return rig["pelvis"], rig["knee"], rig["ankle"]


# ================= 隱函數（距離場）雕塑 =================
def ellipsoid(cen, rad, rot=None):
    """橢球；rot 是 3×3 旋轉（本地到世界）。"""
    cen = np.asarray(cen, float)
    rad = np.asarray(rad, float)
    R = None if rot is None else np.asarray(rot, float)

    def f(P):
        q = P - cen
        if R is not None:
            q = q @ R
        k0 = np.linalg.norm(q / rad, axis=1)
        k1 = np.linalg.norm(q / (rad * rad), axis=1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    return f


def cone(a, b, ra, rb):
    """兩端半徑不同的圓錐管（端點是圓的）。"""
    a = np.asarray(a, float)
    ba = np.asarray(b, float) - a
    L2 = max(float(ba @ ba), 1e-9)

    def f(P):
        pa = P - a
        h = np.clip(pa @ ba / L2, 0, 1)
        return np.linalg.norm(pa - h[:, None] * ba, axis=1) - (ra + (rb - ra) * h)
    return f


def chain(pts, radii, flat=None):
    """沿折線的錐管串（毛束、尾巴）；flat=(法向, 倍率) 把斷面壓扁成扁平的一片。"""
    pts = [np.asarray(p, float) for p in pts]
    if flat is not None:
        n = np.asarray(Vector(flat[0]).normalized(), float)
        k = flat[1]
        o = sum(pts) / len(pts)
        squash = lambda P: P - np.outer((P - o) @ n, n) * (1 - 1 / k)
        pts = [squash(p[None])[0] for p in pts]
    segs = [cone(pts[i], pts[i + 1], radii[i], radii[i + 1]) for i in range(len(pts) - 1)]

    def f(P):
        Q2 = squash(P) if flat is not None else P
        d = segs[0](Q2)
        for s in segs[1:]:
            d = np.minimum(d, s(Q2))
        return d * (flat[1] if flat is not None else 1)
    return f


def bez(p0, p1, p2, n):
    """二次貝茲曲線取 n+1 點。"""
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2)
    return [p0 * (1 - t) ** 2 + p1 * 2 * t * (1 - t) + p2 * t * t for t in (i / n for i in range(n + 1))]


def lock(base, tip, r0, bend=(0, 0, 0), flat=None, n=6, belly=0.35):
    """一撮毛：從根部彎到尖端，最粗的地方在 belly 的位置，尖端收細。"""
    mid = (Vector(base) + Vector(tip)) / 2 + Vector(bend)
    pts = bez(base, mid, tip, n)
    radii = []
    for i in range(n + 1):
        t = i / n
        k = (t / belly) if t < belly else (1 - (t - belly) / (1 - belly)) ** 0.9
        radii.append(max(0.06, r0 * (0.72 + 0.28 * k if t < belly else k)))
    return chain(pts, radii, flat)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def union(fs, k=0.0):
    def f(P):
        d = fs[0](P)
        for g in fs[1:]:
            d = smin(d, g(P), k)
        return d
    return f


def blend(base, adds, k):
    """base 平滑聯集 adds（每個 add 可以給自己的 k：(函數, k)）。"""
    def f(P):
        d = base(P)
        for g in adds:
            g, kk = g if isinstance(g, tuple) else (g, k)
            d = smin(d, g(P), kk)
        return d
    return f


def carve(base, cuts, k):
    """平滑減去：嘴縫、耳窩、衣褶。"""
    def f(P):
        d = base(P)
        for g in cuts:
            g, kk = g if isinstance(g, tuple) else (g, k)
            d = -smin(-d, g(P), kk)
        return d
    return f


def clip(base, cut, k=0.0):
    """平滑交集：只留 cut(P) < 0 的部分。"""
    def f(P):
        return -smin(-base(P), -cut(P), k)
    return f


def offset(base, d):
    return lambda P: base(P) - d


def at(f, P):
    return float(f(np.asarray([P], float))[0])


def grad(f, P, e=0.02):
    P = np.asarray(P, float)
    g = np.zeros_like(P)
    for a in range(3):
        dv = np.zeros(3)
        dv[a] = e
        g[:, a] = (f(P + dv) - f(P - dv)) / (2 * e)
    return g


def to_surface(f, P, steps=3):
    """把點沿梯度投影到 f = 0。"""
    P = np.asarray(P, float).copy()
    for _ in range(steps):
        g = grad(f, P)
        P -= (f(P) / np.maximum((g * g).sum(1), 1e-9))[:, None] * g
    return P


# ================= 等值面 → 網格 =================
CORNERS = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]])
EDGES = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]


def polygonize(f, lo, hi, h, sym=True):
    """surface nets：每個跨過等值面的格子放一個頂點（邊上交點的平均），每條跨過的格線出一個四邊形。
    sym 時 z 的取樣對稱於 0，減面時才能保持左右對稱。"""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    if sym:
        zmax = max(abs(lo[2]), abs(hi[2]))
        nz = int(math.ceil(zmax / h))
        lo[2], hi[2] = -nz * h, nz * h
    n = np.maximum(2, np.ceil((hi - lo) / h).astype(int) + 1)
    xs, ys, zs = (lo[a] + np.arange(n[a]) * h for a in range(3))
    F = np.empty(tuple(n), np.float32)
    YY, ZZ = np.meshgrid(ys, zs, indexing="ij")
    for i, x in enumerate(xs):
        P = np.stack([np.full(YY.size, x), YY.ravel(), ZZ.ravel()], 1)
        F[i] = f(P).reshape(YY.shape)
    inside = F < 0
    cs = [inside[dx:n[0] - 1 + dx, dy:n[1] - 1 + dy, dz:n[2] - 1 + dz] for dx, dy, dz in CORNERS]
    anyin = np.logical_or.reduce(cs)
    allin = np.logical_and.reduce(cs)
    active = anyin & ~allin
    idx = np.argwhere(active)
    if not len(idx):
        return np.zeros((0, 3)), []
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
        acc[m] += (idx[m] + oa + t[m, None] * (ob - oa))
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
        # 邊的另外兩軸要 >= 1（周圍四個格子都存在）
        e = np.argwhere(cross)
        e = e[(e[:, u] >= 1) & (e[:, v] >= 1) & (e[:, u] < n[u] - 1) & (e[:, v] < n[v] - 1)]
        if not len(e):
            continue
        ou = np.zeros(3, int)
        ov = np.zeros(3, int)
        ou[u] = 1
        ov[v] = 1
        c0 = vid[tuple((e - ou - ov).T)]
        c1 = vid[tuple((e - ov).T)]
        c2 = vid[tuple(e.T)]
        c3 = vid[tuple((e - ou).T)]
        flip = start_in[tuple(e.T)]
        for q0, q1, q2, q3, fl in zip(c0, c1, c2, c3, flip):
            quads.append((q0, q3, q2, q1) if fl else (q0, q1, q2, q3))
    verts = to_surface(f, verts, 2)
    return verts, quads


def decimate(ob, target):
    """減到 target 個三角形（用修改器，經過 depsgraph 取結果，不用 bpy.ops）。"""
    for _ in range(3):  # 粗網格一次減不到目標，最多再減兩次
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if tris <= target * 1.04:
            break
        mod = ob.modifiers.new("d", "DECIMATE")
        mod.ratio = target / tris
        mod.use_collapse_triangulate = True
        # 不開對稱減面：對稱模式會在中線上留下非流形邊，額頭正中會破一個洞
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        ob.modifiers.clear()
        old = ob.data
        ob.data = me
        bpy.data.meshes.remove(old)
    return ob


def sculpt(f, lo, hi, h, target, sym=True, ne=None):
    """隱函數 → 減面後的網格物件。"""
    verts, quads = polygonize(f, lo, hi, h, sym)
    me = bpy.data.meshes.new("s")
    me.from_pydata(verts.tolist(), [], [tuple(int(i) for i in q) for q in quads])
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=h * 0.05)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("s", me)
    bpy.context.scene.collection.objects.link(ob)
    decimate(ob, target)
    set_field_normals(ob, f, h, ne)
    return ob


def wrap(f, center, lat, lon, reach=12.0, squash=(1, 1, 1), relax=0):
    """手機版的圓形零件：經緯球的每個頂點從 center 沿半徑投影到隱函數表面，頂點分布均勻，輪廓是圓的。
    squash 是經緯球本身的比例（扁長的零件讓頂點分布跟著拉）。
    relax 次數：只把比鄰居凸出的頂點往回收（鼻子只落在一兩個頂點上時會變成尖尖的鳥嘴），凹處不動，眼睛不會被蓋住。"""
    o = np.asarray(center, float)
    dirs = []
    for i in range(1, lat):
        th = math.pi * i / lat
        for j in range(lon):
            ph = TAU * j / lon
            dirs.append((math.sin(th) * math.cos(ph) * squash[0], math.cos(th) * squash[1], math.sin(th) * math.sin(ph) * squash[2]))
    dirs = [(0, squash[1], 0)] + dirs + [(0, -squash[1], 0)]
    D = np.asarray(dirs, float)
    D /= np.linalg.norm(D, axis=1)[:, None]
    lo_, hi_ = np.zeros(len(D)), np.full(len(D), reach)
    for _ in range(32):
        m = (lo_ + hi_) / 2
        inside = f(o + D * m[:, None]) < 0
        lo_ = np.where(inside, m, lo_)
        hi_ = np.where(inside, hi_, m)
    faces = []
    last = len(D) - 1
    for j in range(lon):
        faces.append((0, 1 + j, 1 + (j + 1) % lon))
    for i in range(lat - 2):
        a, b = 1 + i * lon, 1 + (i + 1) * lon
        for j in range(lon):
            faces.append((a + j, b + j, b + (j + 1) % lon, a + (j + 1) % lon))
    base = 1 + (lat - 2) * lon
    for j in range(lon):
        faces.append((base + j, last, base + (j + 1) % lon))
    moved = np.zeros(len(D), bool)
    if relax:
        before = lo_.copy()
        nb = [set() for _ in range(len(D))]
        for fc in faces:
            for a in fc:
                nb[a].update(b for b in fc if b != a)
        nb = [list(x) for x in nb]
        for _ in range(relax):
            avg = np.array([lo_[x].mean() for x in nb])
            lo_ = np.minimum(lo_, 0.5 * lo_ + 0.5 * avg)
        moved = before - lo_ > 0.03  # 收回來的頂點已經不在曲面上，法線改用網格本身的（否則鼻子會留下一道深色的 V）
    V = o + D * lo_[:, None]
    me = bpy.data.meshes.new("w")
    me.from_pydata(V.tolist(), [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("w", me)
    bpy.context.scene.collection.objects.link(ob)
    set_field_normals(ob, f, 0.4, keep=moved)  # 三角化不改頂點順序，moved 對得上
    return ob


def set_field_normals(ob, f, h, ne=None, keep=None):
    """法線直接用隱函數的梯度：減面後的三角形怎麼排，明暗都一樣平滑。
    ne 是取梯度的距離，預設 0.2；手指縫這種細凹線要給小一點，不然凹線會被抹平。"""
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True  # 平面著色的面不吃自訂法線
    co = np.array([v.co[:] for v in me.vertices])
    g = grad(f, co, ne or max(h * 0.5, 0.2))  # 取樣距離放大一點，毛束之間的折線才不會出現明暗刺
    g /= np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]
    # 摺線（桃心凹口、裁切面）上梯度不可靠：和網格本身的法線差太多就改用網格法線
    mn = np.array([v.normal[:] for v in me.vertices])
    off = (g * mn).sum(1) < 0.45
    if keep is not None:
        off |= keep
    g[off] = mn[off]
    me.normals_split_custom_set_from_vertices([tuple(x) for x in g])


# ================= 網格工具 =================
def mk(name, verts, faces, hints=None):
    """自己建網格；hints 是每個頂點的「正面方向」，每個面各自照它翻面（開放的貼片用）。沒給就統一朝外。"""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    made = []
    for fi in faces:
        try:
            made.append((bm.faces.new([vs[j] for j in fi]), fi))
        except ValueError:
            continue
    bm.normal_update()
    if hints is None:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    else:
        for face, fi in made:
            want = sum((Vector(hints[j]) for j in fi), Vector())
            if face.normal.dot(want) < 0:
                face.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def bvh_of(*obs):
    verts, tris = [], []
    for ob in obs:
        base = len(verts)
        verts.extend(v.co.copy() for v in ob.data.vertices)
        tris.extend([base + i for i in p.vertices] for p in ob.data.polygons)
    return BVHTree.FromPolygons(verts, tris)


class Frame:
    """貼片用的投影框：從 origin 沿 -axis 射向曲面，(u, v) 是垂直 axis 的平面座標（u 往 side、v 往 up）。"""

    def __init__(self, bvh, origin, axis, up, reach=6.0):
        self.bvh = bvh
        self.o = Vector(origin)
        self.a = Vector(axis).normalized()
        up = Vector(up)
        self.v = (up - self.a * up.dot(self.a)).normalized()
        self.u = self.a.cross(self.v)  # 臉朝 +x 時 u 就是 +z
        self.reach = reach

    def hit(self, u, v):
        start = self.o + self.a * self.reach + self.u * u + self.v * v
        p, n, _, _ = self.bvh.ray_cast(start, -self.a, self.reach * 3)
        if p is None:
            return self.o + self.u * u + self.v * v, self.a
        if n.dot(self.a) < 0:
            n = -n
        return p, n


def decal(key, color, frame, outline, lift, rings=4, seg=24, skirt=0.12):
    """貼在曲面上的鼓起貼片：outline(角度) 是平面上的半徑向量 (u, v)，lift(s, 角度) 是高出曲面多少（s 0 中心、1 邊緣）。
    邊緣外再往曲面裡收一圈（skirt），從任何角度看都不會看到縫。"""
    verts, hints, faces = [], [], []
    p, n = frame.hit(0, 0)
    verts.append(p + n * lift(0, 0))
    hints.append(n)
    for i in range(1, rings + 1):
        s = i / rings
        for j in range(seg):
            a = j / seg * TAU
            u, v = outline(a)
            q, nn = frame.hit(u * s, v * s)
            verts.append(q + nn * lift(s, a))
            hints.append(nn)
    for j in range(seg):
        u, v = outline(j / seg * TAU)
        q, nn = frame.hit(u, v)
        verts.append(q - nn * skirt)
        hints.append(nn)
    for j in range(seg):
        faces.append([0, 1 + j, 1 + (j + 1) % seg])
    for i in range(rings):
        b0, b1 = 1 + (i - 1) * seg if i else None, 1 + i * seg
        if i == 0:
            continue
        for j in range(seg):
            faces.append([b0 + j, b0 + (j + 1) % seg, b1 + (j + 1) % seg, b1 + j])
    b0, b1 = 1 + (rings - 1) * seg, 1 + rings * seg
    for j in range(seg):
        faces.append([b0 + j, b0 + (j + 1) % seg, b1 + (j + 1) % seg, b1 + j])
    return add(key, color, mk("decal", verts, faces, hints))


def strip(key, color, frame, path, width, lift, skirt=0.1, sharp_ends=True):
    """貼在曲面上的帶狀筆畫（眉毛、嘴線、眼瞼、虎紋、螺旋眼）：path 是平面上的 (u, v) 點，
    width(t) 是半寬，lift(t) 是厚度；斷面是梯形，兩邊埋進曲面。"""
    m = len(path)
    verts, hints, faces = [], [], []
    for i, (u, v) in enumerate(path):
        t = i / (m - 1)
        a = Vector(path[max(i - 1, 0)])
        b = Vector(path[min(i + 1, m - 1)])
        d = (b - a).normalized()
        side = Vector((-d.y, d.x))
        w = width(t)
        row = []
        for k, (sw, sl) in enumerate(((-1.0, -skirt), (-0.65, 1.0), (0.65, 1.0), (1.0, -skirt))):
            q, n = frame.hit(u + side.x * w * sw, v + side.y * w * sw)
            h = lift(t) * sl if sl > 0 else sl
            row.append(len(verts))
            verts.append(q + n * h)
            hints.append(n)
    for i in range(m - 1):
        for k in range(3):
            a, b = i * 4 + k, i * 4 + k + 1
            faces.append([a, b, b + 4, a + 4])
    faces.append([0, 1, 2, 3])
    faces.append([(m - 1) * 4 + k for k in range(4)])
    return add(key, color, mk("strip", verts, faces, hints))


def surface_loop(key, color, f, center, axis, ref, radius_hint, section, seg=48, lift=0.0, wobble=None):
    """繞著軸貼在隱函數曲面上的一圈帶子（金箍、腰帶、袖口）：每個角度從軸往外找曲面，
    section 是 [(往外, 沿軸)…] 的封閉斷面。wobble(角度) 可以讓帶子沿軸上下起伏。"""
    ax = Vector(axis).normalized()
    u = (Vector(ref) - ax * Vector(ref).dot(ax)).normalized()
    v = ax.cross(u)
    o = Vector(center)
    pts = []
    for j in range(seg):
        a = j / seg * TAU
        dirv = u * math.cos(a) + v * math.sin(a)
        c0 = o + ax * (wobble(a) if wobble else 0)
        guess = c0 + dirv * radius_hint
        # 沿徑向二分找曲面
        lo_, hi_ = 0.0, radius_hint * 2.5
        for _ in range(30):
            mid = (lo_ + hi_) / 2
            if at(f, c0 + dirv * mid) < 0:
                lo_ = mid
            else:
                hi_ = mid
        pts.append(c0 + dirv * lo_)
    rings = []
    for j, p in enumerate(pts):
        n = Vector(grad(f, [p])[0]).normalized()
        t = (pts[(j + 1) % seg] - pts[j - 1]).normalized()
        up = t.cross(n).normalized()
        if up.dot(ax) < 0:
            up = -up
        rings.append([p + n * (lift + a) + up * b for a, b in section])
    m = len(section)
    verts = [q for r in rings for q in r]
    faces = []
    for j in range(seg):
        for k in range(m):
            a0, a1 = j * m + k, j * m + (k + 1) % m
            b0, b1 = ((j + 1) % seg) * m + k, ((j + 1) % seg) * m + (k + 1) % m
            faces.append([a0, a1, b1, b0])
    return add(key, color, mk("loop", verts, faces)), pts


def lathe(key, color, prof, origin, axis, seg=16):
    """旋轉輪廓：prof 是 [(半徑, 沿軸距離)…]。"""
    d = Vector(axis).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    o = Vector(origin)
    rings = [[o + d * hh + (u * math.cos(i / seg * TAU) + v * math.sin(i / seg * TAU)) * max(r, 0.004) for i in range(seg)] for r, hh in prof]
    return add(key, color, c.loft_rings("l", rings, 0))


def bead(key, color, center, axis, r, seg=12, rings=6):
    """一顆圓珠：經緯球，法線直接用球心往外的方向，段數少的時候明暗也是圓的（不會看到一格格的稜角）。"""
    d = Vector(axis).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    o = Vector(center)
    dirs = [d]
    for i in range(1, rings):
        th = math.pi * i / rings
        for j in range(seg):
            ph = TAU * j / seg
            dirs.append(d * math.cos(th) + (u * math.cos(ph) + v * math.sin(ph)) * math.sin(th))
    dirs.append(-d)
    faces = [[0, 1 + j, 1 + (j + 1) % seg] for j in range(seg)]
    for i in range(rings - 2):
        a, b = 1 + i * seg, 1 + (i + 1) * seg
        faces += [[a + j, b + j, b + (j + 1) % seg, a + (j + 1) % seg] for j in range(seg)]
    last = len(dirs) - 1
    base = 1 + (rings - 2) * seg
    faces += [[base + j, last, base + (j + 1) % seg] for j in range(seg)]
    ob = mk("bead", [o + q * r for q in dirs], faces)
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    me.normals_split_custom_set_from_vertices([tuple((me.vertices[i].co - o).normalized()) for i in range(len(me.vertices))])
    return add(key, color, ob, -1)


def tube(key, color, pts, radii, seg=6):
    """沿折線的圓管，半徑逐點給。"""
    pts = [Vector(p) for p in pts]
    rings = []
    ref = None
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if ref is None:
            ref = d.orthogonal().normalized()
        uu = (ref - d * ref.dot(d)).normalized()
        ref = uu
        vv = d.cross(uu)
        rings.append([p + (uu * math.cos(j / seg * TAU) + vv * math.sin(j / seg * TAU)) * radii[i] for j in range(seg)])
    return add(key, color, c.loft_rings("tube", rings, 0))


# ================= 零件收集與烘焙 =================
parts = []  # (零件名稱, 材質鍵, 顏色, 物件, 平滑角度)
_current = [None]
_smooth = [75.0]


def add(key, color, ob, smooth=None):
    parts.append((_current[0], key, color, ob, smooth if smooth is not None else _smooth[0]))
    return ob


def sculpted(key, color, f, lo, hi, h, target, sym=True, ne=None):
    ob = sculpt(f, lo, hi, h, target, sym, ne)
    return add(key, color, ob, -1)


def bake(skip=()):
    """遮蔽陰影烘進頂點色（整個角色一起算，下巴下、手臂內側才有接觸陰影），依零件與材質鍵合併。"""
    occ = [p for p in parts if p[0] not in skip]
    bvh = bvh_of(*[p[3] for p in occ])
    rnd = np.random.default_rng(7)
    dirs = []
    while len(dirs) < 96:
        d = Vector(rnd.uniform(-1, 1, 3))
        if 0.1 < d.length <= 1:
            dirs.append(d.normalized())
    out = {}
    for part, key, color, ob, smooth in parts:
        me = ob.data
        if smooth >= 0:  # -1 表示已經用隱函數梯度設好法線
            for p in me.polygons:
                p.use_smooth = True
            me.set_sharp_from_angle(angle=math.radians(smooth))
        me.calc_loop_triangles()
        normals = me.corner_normals
        rgb = ((color >> 16) & 255, (color >> 8) & 255, color & 255)
        flat = key == "glow"
        slot = out.setdefault(f"{part}|{key}", {"pos": [], "nor": [], "col": [], "index": [], "seen": {}})
        for tri in me.loop_triangles:
            for li in tri.loops:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                n = Vector(normals[li].vector)
                sk = (ob.name, vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                i = slot["seen"].get(sk)
                if i is None:
                    k = 1.0
                    if not flat:
                        hit = total = 0
                        for d in dirs:
                            if d.dot(n) < 0.2:
                                continue
                            total += 1
                            if bvh.ray_cast(co + n * 0.05, d, 2.6)[0] is not None:
                                hit += 1
                            if total >= 20:
                                break
                        k = 1 - (0.26 if LOW else 0.42) * (hit / max(1, total)) ** 1.2  # 手機版三角形大，遮蔽太深會內插成一塊塊
                    i = slot["seen"][sk] = len(slot["pos"]) // 3
                    slot["pos"].extend(round(x, 4) for x in co)
                    slot["nor"].extend(round(x, 4) for x in n)
                    slot["col"].extend(int(x * k) for x in rgb)
                slot["index"].append(i)
    for v in out.values():
        del v["seen"]
    return out


def basis_rot(fwd, up):
    """本地 x 朝 fwd、y 朝 up 的旋轉矩陣（本地到世界）。"""
    x = Vector(fwd).normalized()
    y = (Vector(up) - x * Vector(up).dot(x)).normalized()
    z = x.cross(y)
    return np.array([[x.x, y.x, z.x], [x.y, y.y, z.y], [x.z, y.z, z.z]])


def heart2d(ly, lz, lr, cy, cz, cr_y, k):
    """桃心形（在 y–z 平面，沿 x 擠出）：上面兩個圓瓣、下面一個橢圓，平滑接起來。"""
    def f(P):
        y, z = P[:, 1], np.abs(P[:, 2])
        lobe = np.hypot(y - ly, z - lz) - lr
        q = np.stack([(y - cy) / cr_y, z / cz], 1)
        k0 = np.linalg.norm(q, axis=1)
        k1 = np.linalg.norm(np.stack([(y - cy) / cr_y ** 2, z / cz ** 2], 1), axis=1)
        low = k0 * (k0 - 1) / np.maximum(k1, 1e-9)
        return smin(lobe, low, k)
    return f


def surface_x(f, yz, x_from=20.0, x_to=-1.0):
    """從 +x 往 -x 找隱函數曲面（臉的正面）在 (y, z) 這條線上的位置。"""
    y, z = yz
    a, b = x_from, x_to
    for _ in range(40):
        m = (a + b) / 2
        if at(f, (m, y, z)) < 0:
            b = m
        else:
            a = m
    return Vector(((a + b) / 2, y, z))


# ================= 孫悟空 =================
class Monkey:
    FUR = 0xB8692A  # 金褐色的毛
    FACE = 0xF4D6AE  # 淺色桃心臉
    EAR_IN = 0xEDB596
    GOLD = 0xF2BC3C
    FIRE = 0xEC8E62  # 火眼：上眼眶一抹紅暈
    BROW = 0x5C3418
    MOUTH = 0x6E2A20
    SHIRT = 0xF1BE2E  # 黃色短衫
    RED = 0xC4302A  # 紅領、腰帶、袖口
    TIGER = 0xE8952C
    STRIPE = 0x2B1A12
    WRAP = 0xC9B48C  # 綁腿（麻布色，比襪子深，看得出是布條）
    CORD = 0x6B3A22  # 綁腿外面交叉的細繩
    BOOT = 0x2C2521
    SOLE = 0xE6DCC8  # 布靴的白色厚底
    STAFF = 0xB3241E


def ray_surface(f, origin, d, far=12.0):
    """從 origin（在曲面裡面）沿 d 往外找曲面。"""
    o, d = Vector(origin), Vector(d).normalized()
    lo_, hi_ = 0.0, far
    for _ in range(36):
        m = (lo_ + hi_) / 2
        if at(f, o + d * m) < 0:
            lo_ = m
        else:
            hi_ = m
    p = o + d * lo_
    return p, Vector(grad(f, [p])[0]).normalized()


def fur_shingles(cranium, center, rows, flow, length, width, lift, skip=lambda d: False, flat=0.42, n=5, sharp=False):
    """整顆頭的毛片：一排排像瓦片一樣疊上去，每片從根部順著 flow(方向) 貼著頭皮長出去，尖端微微翹起。
    rows 是 [(仰角度數, 片數, 方位起點, 方位終點)…]。
    sharp 時是雕刻公仔的毛流：最粗的地方靠近根部，往尖端一路收細成尖，中段稍微往外拱，像一撮撮梳過的毛。"""
    out = []
    for r_i, (el, count, a0, a1) in enumerate(rows):
        for k in range(count):
            az = a0 + (a1 - a0) * (k + 0.5 * (r_i % 2)) / max(1, count - (1 - r_i % 2))
            e, a = math.radians(el), math.radians(az)
            d = Vector((math.cos(e) * math.cos(a), math.sin(e), math.cos(e) * math.sin(a)))
            if skip(d):
                continue
            base, nrm = ray_surface(cranium, center, d)
            fl = Vector(flow(d, nrm))
            fl = (fl - nrm * fl.dot(nrm)).normalized()
            tipguess = base + fl * length
            tip, tn = ray_surface(cranium, center, tipguess - Vector(center))
            tip = tip + tn * lift
            mid = (base + tip) / 2 + nrm * lift * 0.55
            pts = bez(base - nrm * 0.25, mid, tip, n)
            if sharp:
                radii = [max(0.045, width * (0.8 + 0.8 * t if t < 0.25 else (1 - (t - 0.25) / 0.75) ** 1.15)) for t in (i / n for i in range(n + 1))]
            else:
                radii = [max(0.07, width * (0.8 + 0.5 * t if t < 0.3 else 1.25 * (1 - (t - 0.3) / 0.7) ** 0.85)) for t in (i / n for i in range(n + 1))]
            out.append(chain(pts, radii, ((nrm + tn) / 2, flat)))
    return out


def monkey_fur_sdf():
    H = RIG["head"]
    r = HEAD_R
    cranium = blend(ellipsoid(H, r), [ellipsoid(H + Vector((-0.5, -1.8, 0)), (4.9, 3.9, 5.7)), ellipsoid(H + Vector((-1.2, 0.5, 0)), (4.6, 4.8, 5.4))], 1.4)
    lay = face_layout()
    adds = []
    # 招風耳：扁的橢球斜向前外，中間挖出耳窩，耳緣厚實
    ears = []
    for s in (1, -1):
        n, ec = ear_frame(s)
        R = basis_rot(n, (0, 1, 0))
        ear = ellipsoid(ec, (Q(0.95, 1.25), 2.35, 2.05), R)
        cup = ellipsoid(ec + n * 0.88, (0.75, 1.68, 1.4), R)
        stem = cone(ec - n * 1.5, ec - n * 0.2, 1.55, 1.15)
        ears.append(carve(blend(ear, [stem], 0.6), [cup], 0.3))
    if not LOW:  # 手機版的耳朵另外做（頭是經緯球投影，包不到耳朵）
        adds.extend((e, 0.7) for e in ears)
    EARS[:] = ears
    # 臉的位置不長毛片；耳朵附近也不長
    def skip(d):
        if d.x > 0.5 and d.y < 0.62:
            return True
        return abs(d.z) > 0.8 and -0.45 < d.y < 0.45 and d.x > -0.55
    back = lambda d, nrm: Vector((-1.0, -0.75 - 0.5 * max(0.0, -d.x), d.z * 0.45))  # noqa: E731
    # 手機版不做毛片：減到一兩百面時，毛片只會把頭型拉歪
    # 毛流：每排錯開、越往下越密，一撮撮細長、尖端收細，彼此只輕輕融合，撮與撮之間留得下刻痕
    rows = Q([(60, 6, -140, 140), (38, 8, -156, 156), (16, 10, -162, 162), (-6, 10, -164, 164), (-28, 9, -158, 158)], [])
    for f in fur_shingles(cranium, H, rows, back, 3.9, 1.2, 0.5, skip, flat=0.55, n=7, sharp=True):
        adds.append((f, 0.16))
    # 後頸一排尖尖的毛梢，從頭的下緣露出來
    for az in Q((-150, -125, -100, 100, 125, 150, 180), (-130, 130, 180)):
        a = math.radians(az)
        base, nrm = ray_surface(cranium, H, (math.cos(a) * 0.75, -0.45, math.sin(a) * 0.75))
        tip = base + Vector((math.cos(a) * 0.9 - 0.4, -2.4, math.sin(a) * 0.9))
        adds.append((lock(base - nrm * 0.3, tip, 1.15, nrm * 0.3, (nrm, 0.6), Q(5, 3)), 0.3))
    o = lambda x, y, z: H + Vector((x, y, z))  # noqa: E731
    # 頭頂三撮大的往後上翹，像火焰：從後面和側面都看得到的剪影
    for z, ht, w in Q(((0.0, 3.3, 1.45), (1.9, 2.4, 1.2), (-1.9, 2.4, 1.2)), ()):
        base, nrm = ray_surface(cranium, H, (0.25, 1, z * 0.18))
        tip = base + Vector((-4.0, ht, z * 0.6))
        adds.append((lock(base - nrm * 0.3, tip, w * 1.08, (0.5, 0.9, 0), ((0.15, 0.2, 1), 0.66), Q(7, 4)), 0.45))
    for s in (1, -1):
        # 鬢角：臉頰兩側往後下掃，貼著臉的外緣
        for y0, z0, ln, w in Q(((-1.4, 4.4, 3.0, 1.0), (-3.2, 3.4, 2.4, 0.9), (0.4, 4.9, 2.6, 0.95)), ((-1.4, 4.4, 3.0, 1.2),)):
            base, nrm = ray_surface(cranium, H + Vector((0.8, 0, 0)), (0.55, y0 / 5, s * z0 / 5))
            tip = base + Vector((-1.6, -ln * 0.75, s * 0.9)) + nrm * 0.9
            adds.append((lock(base - nrm * 0.25, tip, w * 1.15, nrm * 0.45, (nrm, 0.62), Q(6, 4)), 0.4))
    fur = blend(cranium, adds, 0.3)
    # 金箍經過的地方把毛壓下去，金箍才會一圈都看得到
    ax = np.asarray(BAND_AXIS.normalized(), float)
    c0 = np.asarray(H + BAND_AT, float)
    groove = lambda P: np.maximum(np.abs((P - c0) @ ax) - 0.8, 0.08 - cranium(P))  # noqa: E731
    return cranium, carve(fur, [groove], 0.25)


EARS = []  # 手機版另外建的耳朵
BAND_AT = Vector((0.3, 2.45, 0))  # 金箍所在平面經過的點（相對頭心）
BAND_AXIS = Vector((-0.34, 1, 0))  # 金箍平面的法向：前高後低


def ear_frame(s):
    """一隻耳朵的朝向（耳窩朝外偏前）與中心。"""
    lay = face_layout()
    n = Vector((0.3, 0.1, s)).normalized()
    return n, Vector((lay["ear_x"], lay["ear_y"], s * (lay["ear_z"] + 0.3)))


def monkey_face_raw(cranium):
    H = RIG["head"]
    lay = face_layout()
    # 臉至少比頭殼高 0.22，桃心範圍裡不會被毛蓋過去
    mask = blend(offset(cranium, 0.22), [ellipsoid(H + Vector((1.15, -1.0, 0)), (4.75, 4.6, 4.85))], 0.8)
    brows = [ellipsoid((H.x + 4.3, lay["brow_y"] - 0.35, 1.9 * s), (1.2, 0.8, 1.55)) for s in (1, -1)]
    muzzle = ellipsoid((H.x + 4.55, lay["mouth_y"] + 0.65, 0), (2.55, 2.0, 2.35))
    lips = [ellipsoid((H.x + 6.1, lay["mouth_y"] + 0.75, 0.85 * s), (1.0, 0.85, 1.05)) for s in (1, -1)]
    chin = ellipsoid((H.x + 5.2, lay["chin_y"] + 0.65, 0), (1.55, 1.05, 1.65))
    cheeks = [ellipsoid((H.x + 3.4, lay["mouth_y"] + 1.25, 2.7 * s), (1.7, 1.45, 1.5)) for s in (1, -1)]
    face = blend(mask, [(muzzle, 0.9), (chin, 0.6)] + [(b, 0.8) for b in brows] + [(l, 0.5) for l in lips] + [(ch, 0.9) for ch in cheeks], 0.9)
    nose_c = surface_x(face, (lay["nose_y"] + 0.1, 0))
    nose = ellipsoid(nose_c + Vector((-0.2, 0, 0)), (0.55, 0.48, 0.85))
    # 只留臉的前半，後面埋在頭殼裡的部分切掉，挖毛時才不會把側面挖穿
    return clip(blend(face, [nose], 0.4), lambda P: (H.x + 1.6) - P[:, 0], 0.5)


def monkey_heart():
    H = RIG["head"]
    return heart2d(H.y + 0.35, 2.0, 2.1, H.y - 2.2, 4.05, 3.6, 1.1)


def monkey_face_sdf(cranium):
    lay = face_layout()
    face = monkey_face_raw(cranium)
    # 嘴縫：咧嘴笑的弧線，嘴角上揚；先找出嘴吻表面，再往裡埋一半
    my = lay["mouth_y"]
    mouth_pts = [surface_x(face, (my + 0.62, -1.75)), surface_x(face, (my + 0.05, -0.9)), surface_x(face, (my - 0.12, 0)), surface_x(face, (my + 0.05, 0.9)), surface_x(face, (my + 0.62, 1.75))]
    mouth = chain([p + Vector((0.03, 0, 0)) for p in mouth_pts], [0.1, 0.16, 0.18, 0.16, 0.1])
    nostrils = [ellipsoid(surface_x(face, (lay["nose_y"] - 0.05, 0.33 * s)) + Vector((0.05, 0, 0)), (0.2, 0.16, 0.2)) for s in (1, -1)]
    face = carve(face, [(mouth, 0.14)] + [(n, 0.12) for n in nostrils], 0.1)
    return clip(face, monkey_heart(), 0.22)


def head_bounds(pad=0.0):
    H = RIG["head"]
    return (H.x - 9.0 - pad, H.y - 7.8 - pad, -8.8 - pad), (H.x + 7.4 + pad, H.y + 9.8 + pad, 8.8 + pad)


def monkey_head():
    H = RIG["head"]
    lay = face_layout()
    M = Monkey
    cranium, fur = monkey_fur_sdf()
    # 臉的位置挖掉毛，桃心的外緣再加一圈毛邊，像毛把臉框起來
    raw, heart = monkey_face_raw(cranium), monkey_heart()
    fur = carve(fur, [clip(offset(raw, 0.04), heart)], 0.1)
    lo, hi = head_bounds()
    if LOW:
        fur_ob = add("fur", M.FUR, wrap(fur, H + Vector((-0.6, 0.2, 0)), 11, 16, squash=(1.0, 1.0, 1.05)), -1)
        for s, ear in zip((1, -1), EARS):
            n, ec = ear_frame(s)
            sculpted("fur", M.FUR, ear, ec - Vector((3.2, 3.2, 3.2)), ec + Vector((3.2, 3.2, 3.2)), 0.16, 18)
    else:
        fur_ob = sculpted("fur", M.FUR, fur, lo, hi, 0.09, 2400)
    face = monkey_face_sdf(cranium)
    face_ob = sculpted("skin", M.FACE, face, (H.x - 2, H.y - 6.4, -5.4), (H.x + 7.4, H.y + 3.6, 5.4), Q(0.075, 0.1), Q(820, 120))
    # 耳窩裡的淺色皮膚（手機版的耳朵太小，看不到耳窩，不做）
    for s in (1, -1) if not LOW else ():
        n, ec = ear_frame(s)
        R = basis_rot(n, (0, 1, 0))
        inner = ellipsoid(ec + n * 0.2, (0.45, 1.85, 1.55), R)
        sculpted("skin", M.EAR_IN, inner, ec - Vector((3, 3, 3)), ec + Vector((3, 3, 3)), Q(0.09, 0.3), Q(70, 12), sym=False)
    # 金箍：前高後低，貼著頭殼繞一圈；斷面是兩道凸稜夾一道刻線
    sec = Q([(-0.2, -0.62), (0.42, -0.5), (0.32, -0.12), (0.32, 0.12), (0.42, 0.5), (-0.2, 0.62)],
            [(-0.2, -0.6), (0.42, 0), (-0.2, 0.6)])
    band, ring = surface_loop("gold", M.GOLD, offset(cranium, 0.12), H + BAND_AT, BAND_AXIS, (1, 0, 0), 5.0, sec, Q(44, 12))
    parts[-1] = parts[-1][:4] + (40.0,)
    if not LOW:
        # 額前的捲雲：左右兩個往外捲的漩渦，中間一道往上的尖
        front = ring[0]
        n0 = Vector(grad(cranium, [front])[0]).normalized()
        fr = Frame(bvh_of(fur_ob, band), front, n0, (0, 1, 0), 3.0)
        for s in (1, -1):
            pts, rad = [], []
            m = 11
            for i in range(m + 1):
                t = i / m
                a = math.radians(220 - 380 * t)
                rr = 0.78 - 0.55 * t
                u, v = 0.62 + math.cos(a) * rr, 0.12 + math.sin(a) * rr
                p, nn = fr.hit(u * s, v)
                pts.append(p + nn * 0.12)
                rad.append(0.2 - 0.08 * t)
            tube("gold", M.GOLD, pts, rad, 5)
            parts[-1] = parts[-1][:4] + (40.0,)
        pts, rad = [], []
        for i in range(7):
            t = i / 6
            p, nn = fr.hit(0, -0.35 + 1.65 * t)
            pts.append(p + nn * 0.14)
            rad.append(0.26 * (1 - t) + 0.04)
        tube("gold", M.GOLD, pts, rad, 5)
        parts[-1] = parts[-1][:4] + (40.0,)
    # 眉毛：粗短、往外上挑，貼在臉上（深褐色，有厚度）
    face_bvh = bvh_of(face_ob)
    for s in (1, -1):
        fr = Frame(face_bvh, (H.x + 4.2, lay["brow_y"], s * lay["eye_z"]), (1, 0.05, 0.22 * s), (0, 1, 0), 4.0)
        path = [(s * u, v) for u, v in ((-0.85, -0.25), (-0.25, 0.0), (0.4, 0.2), (1.0, 0.5), (1.35, 0.95))]
        strip("fur", M.BROW, fr, catmull2d(path, Q(3, 1)), lambda t: 0.42 * (1 - 0.6 * t ** 1.3) + 0.05, lambda t: 0.26, 0.1)
    # 嘴線：嘴縫裡一道深色，嘴角上揚
    if not LOW:
        fr = Frame(face_bvh, (H.x + 6.0, lay["mouth_y"], 0), (1, 0, 0), (0, 1, 0), 4.0)
        path = [(u, 0.52 * (abs(u) / 1.5) ** 2 - 0.08) for u in np.linspace(-1.5, 1.5, 9)]
        # 嘴線要高出嘴縫一點，厚度為 0 時會和皮膚互相穿插，看起來斷成好幾截
        strip("skin", M.MOUTH, fr, catmull2d(path, 2), lambda t: 0.1 + 0.05 * math.sin(t * math.pi), lambda t: 0.07, 0.2)
    # 火眼：上眼瞼外側一道彎月形的紅色眼影（原本是一整圈薄貼片，臉的邊緣射線打不到，會碎成好幾塊）
    for s in (1, -1) if not LOW else ():
        fr = eye_frame(face_bvh, s)
        rz, ry = lay["eye_rz"], lay["eye_ry"]
        path = []
        for i in range(13):
            a = math.radians(5 + 170 * i / 12) if s > 0 else math.radians(175 - 170 * i / 12)
            path.append((math.cos(a) * rz * 1.12, math.sin(a) * ry * 1.12 + 0.12))
        strip("skin", M.FIRE, fr, path, lambda t: 0.06 + 0.2 * math.sin(t * math.pi) ** 0.8, lambda t: 0.05, 0.1)
    return face_ob, fur_ob


def catmull2d(pts, per):
    out = c_catmull([Vector((u, v, 0)) for u, v in pts], per) if per > 1 else [Vector((u, v, 0)) for u, v in pts]
    return [(p.x, p.y) for p in out]


def c_catmull(pts, per):
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2 = pts[max(i - 1, 0)], pts[i], pts[i + 1]
        p3 = pts[min(i + 2, len(pts) - 1)]
        for k in range(per):
            t = k / per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return out


def eye_frame(face_bvh, s, lay=None):
    """一隻眼睛的投影框：眼睛朝前偏外一點。"""
    lay = lay or face_layout()
    H = RIG["head"]
    return Frame(face_bvh, (H.x + 3.5, lay["eye_y"], s * lay["eye_z"]), (1, 0.0, 0.3 * s), (0, 1, 0), 4.0)


def make_eyes(face_ob, dizzy=False, iris=(0xD99A12, 0xFFD24A), lay=None):
    """睜眼：眼白鼓起、虹膜（iris 是外圈與下半的亮色）、黑瞳孔、兩個高光、上眼瞼；暈眩是眼白上一道黑色螺旋。
    四個角色共用，只換虹膜顏色。"""
    lay = lay or face_layout()
    bvh = bvh_of(face_ob)
    ry, rz = lay["eye_ry"], lay["eye_rz"]
    dome = lambda s, a=0: 0.06 + 0.3 * (1 - s * s)  # noqa: E731
    for s in (1, -1):
        fr = eye_frame(bvh, s, lay)
        decal("eye", 0xFFFCF2, fr, lambda a: (math.cos(a) * rz, math.sin(a) * ry), dome, Q(3, 1), Q(30, 12), 0.1)
        # 眼白的高度（平面座標 → 鼓起多少），讓虹膜與瞳孔貼著眼白
        def on_white(u, v, extra):
            q = min(1.0, math.hypot(u / rz, v / ry))
            return dome(q) + extra
        if dizzy:
            path, turns, m = [], 2.2, Q(30, 6)
            for i in range(m + 1):
                t = i / m
                a = t * turns * TAU * s
                rr = 0.08 + 0.9 * t
                path.append((math.cos(a) * rr * rz * 0.92, math.sin(a) * rr * ry * 0.92))
            strip_on("eye", 0x1E1410, fr, path, lambda t: 0.09 + 0.05 * t, lambda u, v: on_white(u, v, 0.04))
        else:
            cu, cv = 0.0, -0.05
            ir_u, ir_v = rz * 0.74, ry * 0.7
            decal_on("eye", iris[0], fr, cu, cv, lambda a: (math.cos(a) * ir_u, math.sin(a) * ir_v), lambda u, v: on_white(u, v, 0.035), Q(2, 1), Q(26, 12))
            if not LOW:
                # 虹膜下半的亮色只放在瞳孔下面，不和瞳孔重疊（重疊處的三角形會互相穿插，從瞳孔裡透出小亮點）
                decal_on("eye", iris[1], fr, cu, cv - 0.5, lambda a: (math.cos(a) * ir_u * 0.6, math.sin(a) * ir_v * 0.3), lambda u, v: on_white(u, v, 0.06), 1, 16)
            # 瞳孔分兩圈貼著鼓面，比下面的層高出 0.05 以上
            decal_on("eye", 0x1A1210, fr, cu, cv + 0.05, lambda a: (math.cos(a) * ir_u * 0.5, math.sin(a) * ir_v * 0.52), lambda u, v: on_white(u, v, 0.11), Q(2, 1), Q(22, 8))
            if not LOW:
                decal_on("glow", 0xFFFFFF, fr, cu - 0.3, cv + 0.42, lambda a: (math.cos(a) * 0.27, math.sin(a) * 0.3), lambda u, v: on_white(u, v, 0.15), 1, 12)
                decal_on("glow", 0xFFFFFF, fr, cu + 0.3, cv - 0.36, lambda a: (math.cos(a) * 0.12, math.sin(a) * 0.12), lambda u, v: on_white(u, v, 0.15), 1, 8)
        # 上眼瞼：沿眼白上緣一道粗黑線，外眼角往上挑
        m = Q(13, 3)
        path = []
        for i in range(m + 1):
            t = i / m
            a = math.radians(-10 + 200 * t) if s > 0 else math.radians(190 - 200 * t)
            path.append((math.cos(a) * rz * 1.02, math.sin(a) * ry * 1.02))
        lid_lift = lambda u, v: on_white(u, v, 0.14) if math.hypot(u / rz, v / ry) < 1 else 0.18  # noqa: E731
        width = lambda t: 0.09 + 0.1 * math.sin(min(1, t * 1.15) * math.pi) ** 0.7  # noqa: E731
        strip_on("eye", 0x2A1A12, fr, path, width, lid_lift)
        # 外眼角往上挑的眼尾：另外一筆從眼瞼外側的上緣分岔出去（原本接在眼瞼的起點，路徑會折返成一根直立的短棒，看起來像浮在眼睛旁邊）
        if not LOW:  # 手機版看不到這麼細的眼尾，省下面數給頭的輪廓
            a0 = math.radians(28)
            wing = [(s * math.cos(a0) * rz * 0.98, math.sin(a0) * ry * 0.98), (s * rz * 1.06, ry * 0.4), (s * rz * 1.15, ry * 0.5)]
            strip_on("eye", 0x2A1A12, fr, catmull2d(wing, 3), lambda t: 0.13 * (1 - t) + 0.035, lid_lift)


def decal_on(key, color, frame, cu, cv, outline, lift, rings, seg):
    """疊在另一層上的貼片：lift(u, v) 依平面位置決定高度（貼著眼白的鼓面）。"""
    verts, hints, faces = [], [], []
    p, n = frame.hit(cu, cv)
    verts.append(p + n * lift(cu, cv))
    hints.append(n)
    for i in range(1, rings + 1):
        s = i / rings
        for j in range(seg):
            u, v = outline(j / seg * TAU)
            uu, vv = cu + u * s, cv + v * s
            q, nn = frame.hit(uu, vv)
            verts.append(q + nn * lift(uu, vv))
            hints.append(nn)
    for j in range(seg):
        faces.append([0, 1 + j, 1 + (j + 1) % seg])
    for i in range(1, rings):
        b0, b1 = 1 + (i - 1) * seg, 1 + i * seg
        for j in range(seg):
            faces.append([b0 + j, b0 + (j + 1) % seg, b1 + (j + 1) % seg, b1 + j])
    return add(key, color, mk("decal", verts, faces, hints))


def strip_on(key, color, frame, path, width, lift):
    """疊在另一層上的帶狀筆畫，lift(u, v) 依平面位置決定高度。"""
    m = len(path)
    verts, hints, faces = [], [], []
    for i, (u, v) in enumerate(path):
        t = i / (m - 1)
        a = Vector(path[max(i - 1, 0)])
        b = Vector(path[min(i + 1, m - 1)])
        d = (b - a).normalized()
        side = Vector((-d.y, d.x))
        w = width(t)
        for sw, up in ((-1.0, 0.0), (-0.6, 1.0), (0.6, 1.0), (1.0, 0.0)):
            uu, vv = u + side.x * w * sw, v + side.y * w * sw
            q, n = frame.hit(uu, vv)
            verts.append(q + n * (lift(uu, vv) + (0.05 * up - 0.03)))
            hints.append(n)
    for i in range(m - 1):
        for k in range(3):
            a, b = i * 4 + k, i * 4 + k + 1
            faces.append([a, b, b + 4, a + 4])
    faces.append([0, 1, 2, 3])
    faces.append([(m - 1) * 4 + k for k in range(4)])
    return add(key, color, mk("strip", verts, faces, hints))


# ================= 共用的身體零件（四個角色共用，比例一致） =================
def torus(center, axis, R, r):
    """圈環（衣褶、綁腿的凹溝）。"""
    c0 = np.asarray(center, float)
    ax = np.asarray(Vector(axis).normalized(), float)

    def f(P):
        q = P - c0
        h = q @ ax
        rad = np.linalg.norm(q - np.outer(h, ax), axis=1)
        return np.hypot(rad - R, h) - r
    return f


def torso_sdf(rig=RIG, chest=(3.0, 3.3, 3.9), belly=(3.3, 2.6, 3.8), shoulder=(2.0, 1.5, 1.8)):
    """坐姿軀幹：胸、肚子、兩肩與脖子，融成一塊。"""
    ch = rig["chest"]
    sh = rig["shoulder"]
    parts_ = [ellipsoid(ch + Vector((-0.1, 0.2, 0)), chest), (ellipsoid(ch + Vector((0.2, -2.5, 0)), belly), 1.3),
              (cone(ch + Vector((0.6, 1.7, 0)), rig["neck"] + Vector((0, 0.9, 0)), 1.7, 1.45), 0.8)]
    for s in (1, -1):
        parts_.append((ellipsoid((sh.x - 0.2, sh.y - 0.5, s * (sh.z - 1.1)), shoulder), 1.0))
    return blend(parts_[0], parts_[1:], 1.0)


def hips_sdf(rig=RIG, hips=(3.7, 2.3, 4.2), thigh=(2.45, 2.15)):
    """骨盆與兩條坐著前伸的大腿。"""
    pv, kn = rig["pelvis"], rig["knee"]
    legs = [cone((pv.x + 0.6, pv.y - 0.3, s * 2.25), (kn.x - 0.6, kn.y, s * kn.z * 0.96), thigh[0], thigh[1]) for s in (1, -1)]
    return blend(ellipsoid(pv, hips), [(l, 1.0) for l in legs], 1.0)


def shins_sdf(rig=RIG, r=(1.45, 1.15)):
    kn, an = rig["knee"], rig["ankle"]
    return union([blend(cone((kn.x - 1.8, kn.y - 0.2, s * kn.z * 0.92), (kn.x, kn.y, s * kn.z), 1.8, r[0]), [cone((kn.x, kn.y, s * kn.z), (an.x, an.y, s * an.z), r[0], r[1])], 0.6) for s in (1, -1)])


def boots_sdf(rig=RIG):
    an = rig["ankle"]
    out = []
    for s in (1, -1):
        foot = ellipsoid((an.x + 1.0, an.y - 0.75, s * an.z), (1.95, 1.15, 1.35))
        toe = ellipsoid((an.x + 2.4, an.y - 0.55, s * an.z), (0.9, 0.95, 1.1))
        shaft = cone((an.x - 0.3, an.y + 0.2, s * an.z), (an.x - 0.7, an.y + 1.8, s * an.z), 1.45, 1.4)
        out.append(blend(foot, [(toe, 0.5), (shaft, 0.6)], 0.5))
    return union(out)


def arm_points(side, rig=RIG):
    sh, el, hd = arm_pose(side, rig)
    wrist = hd + (el - hd).normalized() * 1.15
    return sh, el, wrist, hd


def sleeve_sdf(side, length=0.78, r=(1.55, 1.5), rig=RIG):
    """短袖：肩頭圓、袖口略收，兩道衣褶；前臂直接伸進袖子裡（挖空袖口在減面後會破成尖刺，不做）。"""
    sh, el, wr, hd = arm_points(side, rig)
    d = el - sh
    end = sh + d * length
    body = blend(ellipsoid(sh, (1.75, 1.75, 1.75)), [cone(sh, end, r[0], r[1])], 0.6)
    if LOW:
        return body, end, d
    folds = [torus(sh + d * t, d, r[0] + 0.06, 0.08) for t in (0.3, 0.5)]
    return carve(body, [(f, 0.12) for f in folds], 0.1), end, d


def forearm_sdf(side, rig=RIG, r=(1.2, 1.1, 0.95)):
    sh, el, wr, hd = arm_points(side, rig)
    return blend(cone(sh + (el - sh) * 0.55, el, r[0], r[1]), [cone(el, wr, r[1], r[2])], 0.5)


def fist_sdf(side, rig=RIG, k=1.0):
    """握著方向盤的拳頭：手背朝外，四根手指從外前方繞過方向盤、彎到內側，指尖收在掌心；
    拇指貼在內側上方往前壓。手指是各自分開的圓管，指與指之間留一道凹線，指根有指節的小鼓包。
    手機版只留手掌、一排指節和拇指的大形（面數太少，做不出凹線）。"""
    sh, el, wr, hd = arm_points(side, rig)
    fwd = (hd - wr).normalized()
    up = Vector((0, 1, 0))
    up = (up - fwd * up.dot(fwd)).normalized()
    out = fwd.cross(up) * side  # 手背朝外（右手 +z、左手 -z）
    if out.z * side < 0:
        out = -out
    R = basis_rot(fwd, up)
    c0 = hd + fwd * 0.3 * k  # 方向盤從這裡穿過拳頭（沿 up）

    def ring(th, rad, y):
        a = math.radians(th)
        return c0 + (fwd * math.cos(a) + out * math.sin(a)) * rad * k + up * y * k

    back = ellipsoid(c0 - fwd * 0.5 * k + out * 0.5 * k, (1.05 * k, 1.08 * k, 0.6 * k), R)
    heel = ellipsoid(c0 - fwd * 0.75 * k - out * 0.25 * k - up * 0.15 * k, (0.7 * k, 0.85 * k, 0.6 * k), R)
    thenar = ellipsoid(c0 - fwd * 0.55 * k - out * 0.45 * k + up * 0.45 * k, (0.6 * k, 0.5 * k, 0.45 * k), R)
    palm = blend(back, [heel, thenar], 0.35 * k)
    thumb = chain([c0 - fwd * 0.6 * k - out * 0.55 * k + up * 0.55 * k, c0 - fwd * 0.05 * k - out * 0.85 * k + up * 0.8 * k,
                   c0 + fwd * 0.5 * k - out * 0.72 * k + up * 0.86 * k], [0.36 * k, 0.32 * k, 0.26 * k])
    if LOW:
        knuck = cone(ring(45, 0.95, 0.62), ring(45, 0.95, -0.6), 0.4 * k, 0.34 * k)
        wrapf = cone(ring(-30, 0.85, 0.55), ring(-30, 0.85, -0.55), 0.38 * k, 0.32 * k)
        return blend(palm, [(knuck, 0.3), (wrapf, 0.3), (thumb, 0.25)], 0.3)
    fingers = []
    bumps = []
    # (高度, 粗細, 彎到多深)：食指在最上面，小指最細最短
    for y, r, curl in ((0.63, 0.27, 1.0), (0.2, 0.285, 1.0), (-0.22, 0.27, 0.95), (-0.6, 0.225, 0.85)):
        ths = (52, -12, -78 * curl, -128 * curl)
        rads = (1.02, 0.95, 0.86, 0.72)
        pts = [ring(t, rr, y - 0.04 * i) for i, (t, rr) in enumerate(zip(ths, rads))]
        fingers.append(chain(pts, [r * k, r * 0.97 * k, r * 0.9 * k, r * 0.8 * k]))
        bumps.append(ellipsoid(ring(52, 1.06, y), (r * 1.08 * k,) * 3))
    # 手指之間用硬的聯集，接縫就是凹線；手指和手掌才用平滑聯集接起來
    fing = union(fingers + bumps, 0.0)
    return blend(palm, [(fing, 0.14 * k), (thumb, 0.18 * k)], 0.2)


def low_fist(side, color, k=1.0):
    """手機版的拳頭：小經緯球從拳心沿半徑投影到拳頭的隱函數上，二三十面也是圓的（減面減到這麼少會變成一團尖角）。"""
    hd = arm_points(side)[3]
    return add("skin", color, wrap(fist_sdf(side, k=k), hd, 4, 6, reach=4.0), -1)


def box_around(pts, pad):
    P = np.asarray([p[:] for p in pts], float)
    return P.min(0) - pad, P.max(0) + pad


# ================= 孫悟空的身體 =================
def monkey_body():
    M = Monkey
    rig = RIG
    # 黃色短衫：衣褶從腋下斜向肚子
    torso = torso_sdf()
    folds = []
    for s in (1, -1):
        folds.append((chain([(-1.6, 13.9, 3.3 * s), (-0.9, 12.6, 2.8 * s), (-0.7, 11.6, 2.0 * s)], [0.1, 0.13, 0.09]), 0.14))
        folds.append((chain([(-2.4, 12.6, 3.7 * s), (-1.4, 11.4, 3.2 * s)], [0.09, 0.11]), 0.12))
    shirt = carve(torso, folds, 0.12)
    torso_ob = sculpted("cloth", M.SHIRT, shirt, (-8.6, 7.5, -6.5), (0.6, 19.0, 6.5), Q(0.09, 0.25), Q(850, 64))
    bvh = bvh_of(torso_ob)
    # 交領（右衽）：從左頸斜到右腋下，紅色滾邊；另一側短短一截
    fr = Frame(bvh, (-4.0, 13.0, 0), (1, 0, 0), (0, 1, 0), 6.0)
    strip("cloth", M.RED, fr, catmull2d([(-1.5, 3.6), (-0.6, 2.6), (0.6, 1.3), (1.9, 0.0), (3.0, -1.3)], Q(3, 1)), lambda t: 0.42, lambda t: 0.24, 0.12)
    if not LOW:
        strip("cloth", M.RED, fr, catmull2d([(1.5, 3.6), (0.9, 2.9), (0.2, 2.2)], 2), lambda t: 0.42 * (1 - 0.5 * t), lambda t: 0.22, 0.12)
    # 紅腰帶：繞一圈，前面打結垂下兩條帶尾
    sec = Q([(-0.15, -0.8), (0.3, -0.82), (0.5, -0.55), (0.55, 0), (0.5, 0.55), (0.3, 0.82), (-0.15, 0.8)], [(-0.15, -0.8), (0.5, -0.7), (0.5, 0.7), (-0.15, 0.8)])
    sec = sec if not LOW else [(-0.15, -0.8), (0.5, 0), (-0.15, 0.8)]
    surface_loop("cloth", M.RED, torso, (-3.9, 10.5, 0), (0, 1, 0), (1, 0, 0), 4.0, sec, Q(36, 6), wobble=lambda a: 0.25 * math.cos(a))
    parts[-1] = parts[-1][:4] + (60.0,)
    knot_at, kn = ray_surface(torso, (-3.9, 10.7, 0), (1, 0, -0.55))
    knot_at = knot_at + kn * 0.5
    knot = ellipsoid(knot_at, (0.65, 0.75, 0.8))
    tails = [chain([knot_at + Vector((0.1, -0.3, dz * 0.3)), knot_at + Vector((0.75, -1.4, dz * 0.6)), knot_at + Vector((1.2, -2.6, dz)), knot_at + Vector((1.45, -3.5, dz * 1.2))], [0.42, 0.38, 0.48, 0.55], ((1, 0.3, 0), 0.35)) for dz in (0.55, -0.7)]
    lo_, hi_ = box_around([knot_at - Vector((2, 5, 3)), knot_at + Vector((3, 2, 3))], 0)
    sculpted("cloth", M.RED, blend(knot, [(t, 0.3) for t in tails], 0.3), lo_, hi_, Q(0.07, 0.25), Q(240, 16), sym=False)
    # 虎皮裙：包住骨盆和大腿，下襬是一片片尖角
    hips = hips_sdf()
    skirt = offset(hips, 0.32)
    top = lambda P: P[:, 1] - 10.9  # noqa: E731
    hem = lambda P: P[:, 0] - (1.35 + 0.6 * np.abs(np.sin(P[:, 2] * 1.35)))  # noqa: E731
    side = lambda P: (7.1 + 0.45 * np.abs(np.sin(P[:, 0] * 1.5))) - P[:, 1]  # noqa: E731
    skirt = clip(clip(clip(skirt, top, 0.2), hem, 0.15), side, 0.15)
    skirt_ob = sculpted("cloth", M.TIGER, skirt, (-8.6, 6.0, -6.8), (3.6, 11.4, 6.8), Q(0.08, 0.25), Q(620, 48))
    if True:
        sb = bvh_of(skirt_ob)
        n = 0
        for s in (1, -1):
            fr = Frame(sb, (-1.2, 9.4, s * 2.4), (0, 1, 0), (1, 0, 0), 5.0)
            for v0 in Q((0.3, 1.15, 2.0), (1.2,)):
                path = [(u, v0 + 0.3 * math.sin(u * 1.7 + v0) + (0.2 if abs(u) > 1.0 else 0)) for u in np.linspace(-1.6, 1.6, Q(6, 2))]
                strip("cloth", M.STRIPE, fr, path, lambda t: 0.06 + 0.24 * math.sin(t * math.pi) ** 0.8, lambda t: 0.09, 0.08)
                n += 1
            fr = Frame(sb, (-4.6, 8.6, s * 3.0), (0, 0, s), (0, 1, 0), 5.0)
            for u0 in Q((-2.2, -0.4, 1.4), (-1.2,)):
                path = [(u0 * s + 0.3 * math.sin(v * 2.2), v) for v in np.linspace(1.6, -1.4, Q(5, 2))]
                strip("cloth", M.STRIPE, fr, path, lambda t: 0.05 + 0.22 * math.sin(t * math.pi) ** 0.8, lambda t: 0.09, 0.08)
    # 綁腿與靴子（藏在車頭裡，手機版不做）
    if LOW:
        return
    monkey_legs()


def leg_axis(s, rig=RIG):
    """一條小腿的軸（膝到踝），s = +1 右腳、-1 左腳。"""
    kn, an = rig["knee"], rig["ankle"]
    return Vector((kn.x, kn.y, s * kn.z)), Vector((an.x, an.y, s * an.z))


def wrapped_shins(pitch=0.62, step=0.13):
    """布綁腿：小腿的表面沿螺旋一圈圈墊高，每圈的下緣壓在上一圈上面，看得出一層層纏上去的布條。"""
    base = shins_sdf()
    axes = []
    for s in (1, -1):
        a, b = leg_axis(s)
        d = (b - a)
        L = d.length
        d = d / L
        u = d.cross(Vector((0, 0, 1))).normalized()
        v = d.cross(u)
        axes.append((s, np.asarray(a, float), np.asarray(d, float), L, np.asarray(u, float), np.asarray(v, float)))

    def f(P):
        out = base(P)
        disp = np.zeros(len(P))
        for s, a, d, L, u, v in axes:
            m = (P[:, 2] * s) > 0
            q = P[m] - a
            h = q @ d
            phi = np.arctan2(q @ v, q @ u) * s  # 左右腳鏡射：布條纏的方向對稱
            phase = h / pitch - phi / TAU
            saw = phase - np.floor(phase)
            # 只在膝下到腳踝之間纏，兩端慢慢收掉
            fade = np.clip(np.minimum((h + 0.6) / 0.8, (L - 0.3 - h) / 0.6), 0, 1)
            disp[m] = (step * saw ** 0.7) * fade
        return out - disp
    return f


def monkey_legs():
    """綁腿與布靴（藏在車頭裡，手機版不做）：綁腿是一圈圈纏上去的布條，外面交叉綁兩條細繩；
    靴子是黑色鞋面、白色厚底，鞋面中間一道縫線，靴筒口一圈滾邊，鞋尖微微往上翹。"""
    M = Monkey
    wrap = wrapped_shins()
    sculpted("cloth", M.WRAP, wrap, (-1.0, 3.0, -5.6), (6.6, 11.5, 5.6), 0.075, 480, ne=0.06)
    # 交叉綁繩：兩條反方向的螺旋，貼著綁腿表面
    for s in (1, -1):
        a, b = leg_axis(s)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized()
        v = d.cross(u)
        for sgn in (1, -1):
            pts = []
            for i in range(8):
                t = i / 7
                h = 0.55 + t * ((b - a).length - 1.4)
                ang = sgn * s * TAU * 1.25 * t + (0.0 if sgn > 0 else math.pi)
                dirv = u * math.cos(ang) + v * math.sin(ang)
                p, nrm = ray_surface(wrap, a + d * h, dirv, 4.0)
                pts.append(p + nrm * 0.02)
            tube("cloth", M.CORD, pts, [0.11] * len(pts), 4)
            parts[-1] = parts[-1][:4] + (50.0,)
    an = RIG["ankle"]
    boots = boots_sdf()
    toes = union([ellipsoid((an.x + 3.05, an.y - 0.35, s * an.z), (0.5, 0.42, 0.6)) for s in (1, -1)])
    upper = blend(boots, [(toes, 0.35)], 0.35)
    # 鞋面正中一道縫線，靴筒口一圈滾邊
    seams = [(chain([(an.x + 0.2, an.y + 0.25, s * an.z), (an.x + 1.6, an.y + 0.05, s * an.z), (an.x + 3.0, an.y - 0.05, s * an.z)], [0.06, 0.07, 0.05]), 0.05) for s in (1, -1)]
    cuffs = [(torus((an.x - 0.68, an.y + 1.62, s * an.z), (-0.25, 1, 0), 1.42, 0.17), 0.12) for s in (1, -1)]
    upper = blend(carve(upper, seams, 0.05), cuffs, 0.12)
    sole_line = an.y - 1.45
    upper_cut = clip(upper, lambda P: (sole_line - 0.05) - P[:, 1], 0.05)
    sculpted("cloth", M.BOOT, upper_cut, (1.5, 1.6, -5.0), (8.4, 7.4, 5.0), 0.07, 400, ne=0.06)
    # 白色厚鞋底：鞋子下半截放大一圈，切出平平的底
    sole = clip(offset(upper, 0.1), lambda P: P[:, 1] - (sole_line + 0.12), 0.03)
    sculpted("cloth", M.SOLE, sole, (1.5, 1.6, -5.0), (8.4, 4.5, 5.0), 0.07, 200, ne=0.08)


def monkey_arm(side):
    M = Monkey
    sleeve, end, d = sleeve_sdf(side)
    sh, el, wr, hd = arm_points(side)
    lo_, hi_ = box_around([sh, el, hd], 2.4)
    sculpted("cloth", M.SHIRT, sleeve, lo_, hi_, Q(0.08, 0.25), Q(280, 20), sym=False)
    # 袖口紅邊
    if not LOW:
        sec = [(-0.1, -0.34), (0.2, -0.34), (0.28, 0), (0.2, 0.34), (-0.1, 0.34)]
        surface_loop("cloth", M.RED, sleeve, end - d.normalized() * 0.75, d, (0, 1, 0), 1.6, sec[1:], 16)
        parts[-1] = parts[-1][:4] + (60.0,)
    # 毛茸茸的前臂：順著手臂往手腕方向的幾撮毛
    arm = forearm_sdf(side)
    locks = []
    axis = (wr - el).normalized()
    for i, ang in enumerate((0.3, 2.2, 4.1)):
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        dirv = u * math.cos(ang) + v * math.sin(ang)
        base = el + axis * (0.4 + 0.3 * i) + dirv * 0.9
        tip = wr + dirv * 0.85 + axis * 0.2
        if not LOW:
            locks.append((lock(base, tip, 0.55, dirv * 0.35, (dirv, 0.55), 4), 0.25))
    lo_, hi_ = box_around([el - (el - sh) * 0.5, wr], 2.0)
    sculpted("fur", M.FUR, blend(arm, locks, 0.25), lo_, hi_, Q(0.08, 0.25), Q(220, 18), sym=False)
    lo_, hi_ = box_around([hd], 2.6)
    if LOW:
        low_fist(side, Monkey.FACE)
    else:
        sculpted("skin", Monkey.FACE, fist_sdf(side), lo_, hi_, 0.045, 520, sym=False, ne=0.06)


def monkey_tail():
    """尾巴：從尾根往後穿過椅背，往左（-z）甩成一道 S 形，沿著頭的左側往上，尾端往外捲成問號；
    從車後看在後腦的左邊，不擋頭，也和斜揹的金箍棒錯開（棒子上端在右邊）。
    根部粗、往上漸細，中下段像肌肉一樣鼓一點，尾端一撮收尖的毛。"""
    pts = [(-7.0, 9.6, 0), (-9.3, 9.0, -0.5), (-11.1, 10.3, -1.6), (-11.9, 13.0, -3.2), (-11.7, 16.2, -4.9), (-11.1, 19.4, -6.2),
           (-10.8, 22.6, -6.9), (-10.9, 25.4, -7.2), (-11.0, 27.4, -7.8), (-11.1, 28.3, -9.2), (-11.1, 27.6, -10.3), (-11.0, 26.3, -10.1)]
    path = c_catmull([Vector(p) for p in pts], Q(4, 2))
    n = len(path)
    radii = []
    for i in range(n):
        t = i / (n - 1)
        r = 0.6 + 0.42 * math.exp(-(((t - 0.2) / 0.3) ** 2)) - 0.06 * t
        radii.append(r + 0.14 * math.exp(-((t - 0.95) ** 2) / 0.003))
    tail = chain(path, radii)
    # 尾巴尖一撮毛：三束收尖的毛往外散開
    tip, prev = Vector(path[-1]), Vector(path[-3])
    d = (tip - prev).normalized()
    tufts = [(lock(tip - d * 0.6, tip + d * 1.0 + Vector(o), 0.5, Vector(o) * 0.3, None, 5, belly=0.25), 0.2) for o in ((0, 0.35, 0.25), (0.35, -0.3, 0), (-0.35, 0, -0.25))]
    lo_, hi_ = box_around(path, 2.2)
    sculpted("fur", Monkey.FUR, blend(tail, tufts, 0.2), lo_, hi_, Q(0.08, 0.25), Q(480, 40), sym=False)


STAFF_A = Vector((-9.6, 6.6, -6.9))  # 金箍棒下端（左腰後）
STAFF_B = Vector((-9.2, 29.4, 7.4))  # 上端（右肩後）


def monkey_staff():
    M = Monkey
    d = STAFF_B - STAFF_A
    L = d.length
    seg = Q(10, 6)
    cap = Q([(0.004, -0.02), (0.78, 0), (0.98, 0.12), (1.02, 0.4), (0.9, 0.52), (1.02, 0.64), (1.02, 1.5), (0.9, 1.62), (1.02, 1.74), (1.02, 2.5), (0.92, 2.7), (0.8, 2.85)],
            [(1.0, 0), (1.0, 2.8)])
    for end, sgn in ((STAFF_A, 1), (STAFF_B, -1)):
        lathe("gold", M.GOLD, cap, end, d * sgn, seg)
        parts[-1] = parts[-1][:4] + (50.0,)
    lathe("lacquer", M.STAFF, Q([(0.8, 2.7), (0.82, 2.9), (0.82, L - 2.9), (0.8, L - 2.7)], [(0.82, 2.7), (0.82, L - 2.7)]), STAFF_A, d, seg)
    parts[-1] = parts[-1][:4] + (50.0,)


MONKEY = {
    "head": lambda: monkey_head()[0],
    "eyes": lambda face_ob, dizzy: make_eyes(face_ob, dizzy),
    "parts": {"body": monkey_body, "arm-l": lambda: monkey_arm(-1), "arm-r": lambda: monkey_arm(1), "tail": monkey_tail, "staff": monkey_staff},
}


# ================= 共用的小工具（八戒之後的角色用） =================
def pill(c0, ry, rz, hl, rr):
    """沿 x 的圓角橢圓柱（豬鼻）：斷面半徑 ry、rz，半長 hl，邊緣圓角 rr。"""
    c0 = np.asarray(c0, float)
    ay, az = ry - rr, rz - rr

    def f(P):
        q = P - c0
        e = (np.hypot(q[:, 1] / ay, q[:, 2] / az) - 1) * min(ay, az)
        dx = np.abs(q[:, 0]) - (hl - rr)
        out = np.hypot(np.maximum(e, 0), np.maximum(dx, 0))
        return out + np.minimum(np.maximum(e, dx), 0) - rr
    return f


def sash(f, y, color, knot_dir=(1, 0, -0.55), wobble=0.25, tails=True, seg=36):
    """繞腰一圈的布帶，前面偏一側打結、垂下兩條帶尾（悟空的腰帶同一個做法）。"""
    sec = Q([(-0.15, -0.8), (0.3, -0.82), (0.5, -0.55), (0.55, 0), (0.5, 0.55), (0.3, 0.82), (-0.15, 0.8)], [(-0.15, -0.8), (0.5, 0), (-0.15, 0.8)])
    surface_loop("cloth", color, f, (-3.9, y, 0), (0, 1, 0), (1, 0, 0), 4.0, sec, Q(seg, 6), wobble=lambda a: wobble * math.cos(a))
    parts[-1] = parts[-1][:4] + (60.0,)
    if not tails:
        return
    knot_at, kn = ray_surface(f, (-3.9, y + 0.2, 0), knot_dir)
    knot_at = knot_at + kn * 0.5
    knot = ellipsoid(knot_at, (0.65, 0.75, 0.8))
    ends = [chain([knot_at + Vector((0.1, -0.3, dz * 0.3)), knot_at + Vector((0.75, -1.4, dz * 0.6)), knot_at + Vector((1.2, -2.6, dz)), knot_at + Vector((1.45, -3.5, dz * 1.2))], [0.42, 0.38, 0.48, 0.55], ((1, 0.3, 0), 0.35)) for dz in (0.55, -0.7)]
    lo_, hi_ = box_around([knot_at - Vector((2, 5, 3)), knot_at + Vector((3, 2, 3))], 0)
    sculpted("cloth", color, blend(knot, [(t, 0.3) for t in ends], 0.3), lo_, hi_, Q(0.07, 0.25), Q(240, 16), sym=False)


# ================= 豬八戒 =================
class Pig:
    SKIN = 0xF0B2A2  # 粉膚色
    EAR_IN = 0xE08A88  # 耳窩
    NOSTRIL = 0x6E2C30
    BROW = 0x4A2A22
    MOUTH = 0x6E2A28
    TUSK = 0xF6EEDA
    CAP = 0x25232B  # 黑色僧帽
    ROBE = 0x262C42  # 深藍黑的僧衣（皂直裰）
    TRIM = 0x8C5A30  # 衣襟、袖口的褐色滾邊
    SASH = 0xA63A28  # 紅褐腰帶
    BEAD = 0x6A3A20  # 念珠
    WOOD = 0x8E5E34  # 釘耙木柄
    IRON = 0xA9AEB6  # 釘耙的鐵
    PANTS = 0x4A4F66  # 綁腿的褲管


def pig_layout():
    """八戒的五官：眼睛、眉毛整體往上挪一點，讓出豬鼻的位置；其他比例和悟空一樣。"""
    H = RIG["head"]
    return face_layout(eye_y=H.y - 0.08 * HEAD_R.y + 0.35, brow_y=H.y + 0.26 * HEAD_R.y + 0.4)


PIG_SNOUT = Vector((2.8, 18.35, 0.0))  # 豬鼻的中心（鼻盤在 x = 4.3）
PIG_SNOUT_FRONT = 4.3


def pig_skull():
    """圓臉：頭殼加上往下往前鼓的腮幫子，兩頰笑起來的肉。"""
    H = RIG["head"]
    skull = ellipsoid(H + Vector((-0.2, 0, 0)), (5.2, 5.3, 5.7))
    jowl = ellipsoid(H + Vector((1.0, -2.3, 0)), (4.4, 3.3, 5.6))
    cheeks = [(ellipsoid((H.x + 3.7, 19.4, 2.85 * s), (1.5, 1.25, 1.55)), 0.9) for s in (1, -1)]
    return blend(skull, [(jowl, 1.6)] + cheeks, 1.6)


def pig_ear(s):
    """垂下的大扇耳：根部在頭側偏上（帽緣下），往外、往前、往下垂；耳面朝前外，中間挖出耳窩、留厚耳緣。
    回傳 (耳朵, 耳窩的形狀, 耳面法線, 耳根)。"""
    H = RIG["head"]
    root = Vector((H.x + 0.1, H.y + 2.3, s * 4.95))
    along = Vector((0.3, -1.0, s * 0.45)).normalized()
    n = Vector((1.0, 0.15, s * 0.75))
    n = (n - along * n.dot(along)).normalized()
    R = basis_rot(n, along)  # 本地 x 是耳面法線、y 沿著耳朵往下、z 是耳寬
    k = Q(1.0, 1.25)
    # 像一片葉子：耳根寬、中段最寬，往下收成尖，耳尖往前捲一點，垂到豬鼻的高度（圓耳朵會像老鼠）
    base = ellipsoid(root + along * 1.6, (0.55 * k, 1.8, 2.3), R)
    fan = ellipsoid(root + along * 3.5 + n * 0.12, (0.48 * k, 2.4, 2.35), R)
    tip = ellipsoid(root + along * 5.6 + n * 0.45, (0.4 * k, 1.35, 1.0), R)
    stem = cone(root - along * 1.0 - n * 0.4, root + along * 0.8, 1.35, 1.1)
    ear = blend(base, [(fan, 1.0), (tip, 0.9), (stem, 0.7)], 0.8)
    cup = ellipsoid(root + along * 3.5 + n * 0.66, (0.42, 2.9, 1.7), R)
    return carve(ear, [cup], 0.3), root + along * 3.6, n, root


def pig_head_sdf():
    H = RIG["head"]
    skull = pig_skull()
    snout = pill(PIG_SNOUT, 1.2, 1.55, PIG_SNOUT_FRONT - PIG_SNOUT.x, 0.5)
    head = blend(skull, [(snout, 0.9)], 0.9)
    # 鼻孔：鼻盤上兩個直立的橢圓深洞
    nostrils = [ellipsoid((PIG_SNOUT_FRONT, PIG_SNOUT.y + 0.05, 0.62 * s), (0.7, 0.46, 0.32)) for s in (1, -1)]
    # 嘴縫：豬鼻下面一道憨笑的弧線，嘴角往上收到鼻子兩側
    my = 17.05
    pts = [surface_x(head, (my + 0.6, -2.1)), surface_x(head, (my + 0.12, -1.2)), surface_x(head, (my - 0.05, 0)), surface_x(head, (my + 0.12, 1.2)), surface_x(head, (my + 0.6, 2.1))]
    mouth = chain([p + Vector((0.03, 0, 0)) for p in pts], [0.1, 0.16, 0.18, 0.16, 0.1])
    cuts = [(m, 0.12) for m in nostrils] + ([(mouth, 0.14)] if not LOW else [])
    return carve(head, cuts, 0.1), skull, pts


def pig_cap_sdf(skull):
    """僧帽：貼著頭頂的小圓帽，前高後低，下緣捲一道厚邊。"""
    H = RIG["head"]
    n = np.asarray(Vector((-0.3, 1, 0)).normalized(), float)
    c0 = np.asarray(H + Vector((0, 2.7, 0)), float)
    shell = offset(skull, 0.42)
    return clip(shell, lambda P: -((P - c0) @ n), 0.15), H + Vector((0, 2.7, 0)), Vector((-0.3, 1, 0))


def pig_head():
    H = RIG["head"]
    P_ = Pig
    lay = pig_layout()
    head, skull, mouth_pts = pig_head_sdf()
    ears = [pig_ear(s) for s in (1, -1)]
    if LOW:
        add("skin", P_.SKIN, wrap(skull, H + Vector((0.2, -0.4, 0)), 12, 18), -1)
        # 眼睛、眉毛貼在細一點的臉上（這一塊不輸出），粗的經緯球太多折角，眼角會陷進去
        face_ob = sculpt(skull, (H.x - 1.0, 17.0, -6.0), (H.x + 6.0, 26.0, 6.0), 0.15, 900)
        snout = pill(PIG_SNOUT, 1.2, 1.55, PIG_SNOUT_FRONT - PIG_SNOUT.x, 0.5)
        sculpted("skin", P_.SKIN, snout, PIG_SNOUT - Vector((1.2, 1.6, 1.9)), Vector((PIG_SNOUT_FRONT + 0.3, PIG_SNOUT.y + 1.6, 1.9)), 0.2, 36)
        for ear, _, n, root in ears:
            lo_, hi_ = box_around([root - Vector((3, 1.5, 3)), root + Vector((4, -7, 0)) * 1, root + Vector((-3, -7, 3)) * 1, root + Vector((4, 1, -3))], 1.0)
            sculpted("skin", P_.SKIN, ear, lo_, hi_, 0.14, 30, sym=False)
    else:
        whole = blend(head, [(e[0], 0.7) for e in ears], 0.7)
        face_ob = sculpted("skin", P_.SKIN, whole, (H.x - 6.2, 15.4, -9.0), (PIG_SNOUT_FRONT + 0.4, 28.0, 9.0), 0.1, 2300)
        # 耳窩裡深一點的粉紅：沿耳面法線投影到耳窩底的貼片（用隱函數裁出來的薄片，邊緣的法線會亂）
        bvh = bvh_of(face_ob)
        for ear, mid, n, root in ears:
            along = (mid - root).normalized()
            fr = Frame(bvh, mid, n, -along, 2.0)
            decal("skin", P_.EAR_IN, fr, lambda a: (math.cos(a) * 1.25 * (1 - 0.25 * min(0, math.sin(a))), math.sin(a) * 2.3 - 0.1), lambda q, a: 0.04, 3, 22, 0.08)
        # 鼻孔底：洞的深處一塊深色，鼻孔才看得出深度
        for s in (1, -1):
            floor = ellipsoid((PIG_SNOUT_FRONT - 0.55, PIG_SNOUT.y + 0.05, 0.62 * s), (0.22, 0.42, 0.3))
            c0 = Vector((PIG_SNOUT_FRONT - 0.55, PIG_SNOUT.y, 0.62 * s))
            sculpted("skin", P_.NOSTRIL, clip(floor, lambda P: -head(P) + 0.0), c0 - Vector((0.8, 0.8, 0.8)), c0 + Vector((0.8, 0.8, 0.8)), 0.05, 40, sym=False)
        # 兩根短獠牙，從下唇嘴角往上翹
        for s in (1, -1):
            a_, b_ = (mouth_pts[1], mouth_pts[0]) if s < 0 else (mouth_pts[3], mouth_pts[4])
            base = Vector(a_).lerp(Vector(b_), 0.55) + Vector((-0.2, -0.12, 0))
            lathe("skin", P_.TUSK, [(0.23, 0), (0.21, 0.35), (0.12, 0.7), (0.004, 0.95)], base, (0.35, 1.0, s * 0.2), 7)
    # 僧帽
    cap, cap_c, cap_n = pig_cap_sdf(skull)
    sculpted("cloth", P_.CAP, cap, (H.x - 6.4, H.y + 0.3, -6.6), (H.x + 6.0, H.y + 6.2, 6.6), Q(0.09, 0.2), Q(340, 60))
    sec = Q([(-0.2, -0.45), (0.25, -0.42), (0.4, -0.15), (0.4, 0.15), (0.25, 0.42), (-0.2, 0.45)], [(-0.2, -0.45), (0.35, 0), (-0.2, 0.45)])
    surface_loop("cloth", P_.CAP, offset(skull, 0.3), cap_c + cap_n.normalized() * 0.35, cap_n, (1, 0, 0), 5.0, sec, Q(28, 10))
    parts[-1] = parts[-1][:4] + (50.0,)
    # 眉毛：細細的兩道彎眉，內側略高，憨厚的樣子
    face_bvh = bvh_of(face_ob)
    for s in (1, -1):
        fr = Frame(face_bvh, (H.x + 4.0, lay["brow_y"], s * lay["eye_z"]), (1, 0.1, 0.3 * s), (0, 1, 0), 4.0)
        path = [(s * u, v) for u, v in ((-0.9, 0.05), (-0.3, 0.28), (0.4, 0.28), (1.05, 0.0))]
        strip("fur", P_.BROW, fr, catmull2d(path, Q(3, 1)), lambda t: 0.2 + 0.1 * math.sin(t * math.pi), lambda t: 0.14, 0.1)
    if LOW:
        # 手機版的鼻孔：鼻盤上兩塊深色
        bvh = bvh_of(*[p[3] for p in parts if p[0] == _current[0]])
        for s in (1, -1):
            fr = Frame(bvh, (PIG_SNOUT_FRONT, PIG_SNOUT.y + 0.05, 0.62 * s), (1, 0, 0), (0, 1, 0), 2.0)
            decal("skin", P_.NOSTRIL, fr, lambda a: (math.cos(a) * 0.3, math.sin(a) * 0.42), lambda q, a: 0.03, 1, 6, 0.05)
    else:
        # 嘴線
        fr = Frame(face_bvh, (H.x + 4.0, 17.15, 0), (1, 0, 0), (0, 1, 0), 4.0)
        path = [(p.z, p.y - 17.15) for p in mouth_pts]
        strip("skin", P_.MOUTH, fr, catmull2d(path, 3), lambda t: 0.1 + 0.05 * math.sin(t * math.pi), lambda t: 0.07, 0.2)
    return face_ob


def pig_torso():
    """八戒的身體：寬肩、胸口，加上往前鼓出來的圓肚子。"""
    base = torso_sdf(chest=(3.2, 3.3, 4.3), belly=(3.8, 2.8, 4.4), shoulder=(2.1, 1.6, 1.9))
    belly = ellipsoid((-3.0, 11.4, 0), (3.75, 3.1, 4.1))
    return blend(base, [(belly, 1.3)], 1.3)


def pig_opening(P):
    """僧衣前襟敞開的範圍：從脖子往下越開越寬，肚子整個露出來。"""
    w = np.clip(1.4 + (16.6 - P[:, 1]) * 0.42, 1.4, 3.6)
    return np.maximum(np.abs(P[:, 2]) - w, -2.4 - P[:, 0])


def pig_body():
    P_ = Pig
    rig = RIG
    torso = pig_torso()
    # 露出來的肚子與胸口（只做前半，後面藏在僧衣裡）
    navel_at = surface_x(torso, (11.2, 0))
    belly = carve(clip(torso, lambda P: -3.4 - P[:, 0], 0.0), [(ellipsoid(navel_at, (0.3, 0.28, 0.24)), 0.12)], 0.1)
    sculpted("skin", P_.SKIN, belly, (-4.0, 7.5, -5.0), (1.2, 18.5, 5.0), Q(0.08, 0.25), Q(480, 40))
    # 僧衣：比身體厚一層，前襟敞開，兩道從腋下下來的衣褶
    robe = offset(torso, 0.32)
    folds = []
    for s in (1, -1):
        folds.append((chain([(-5.5, 14.4, 4.4 * s), (-5.2, 12.6, 4.6 * s), (-5.0, 10.8, 4.5 * s)], [0.1, 0.14, 0.1]), 0.15))
    robe_cut = carve(robe, [(pig_opening, 0.3)] + folds, 0.2)
    sculpted("cloth", P_.ROBE, robe_cut, (-8.8, 7.5, -6.8), (1.4, 19.2, 6.8), Q(0.09, 0.25), Q(900, 72))
    # 衣襟的褐色滾邊：沿著敞開的邊緣，比僧衣再厚一點，蓋住切口
    if not LOW:
        band = clip(offset(torso, 0.45), lambda P: np.abs(pig_opening(P) + 0.12) - 0.3, 0.06)
        band = clip(band, lambda P: 9.4 - P[:, 1], 0.1)
        sculpted("cloth", P_.TRIM, band, (-3.2, 9.0, -5.0), (1.6, 18.6, 5.0), 0.07, 320)
    # 念珠：一圈掛在脖子上，前面垂到胸口，中間一顆大的
    if not LOW:
        neck = offset(torso, 0.3)
        N = 13  # 只做前面垂下來的一段，後面藏在衣領裡
        for i in range(N):
            a = math.radians(-85 + 170 * i / (N - 1))
            y = 16.4 - 2.3 * math.cos(a / 2.1) ** 6
            p, nrm = ray_surface(neck, (-3.5, y, 0), (math.cos(a), 0.05, math.sin(a) * 1.05))
            r = 0.5 if i == N // 2 else 0.36
            # 經緯球加上球面法線（隱函數減面後的小珠子會有稜角）
            bead("lacquer", P_.BEAD, p + nrm * (r * 0.85), Vector((math.cos(a), 0, math.sin(a))), r, 10, 5)
    # 腰帶：繫在肚子下面，肚子壓在上面
    sash(offset(torso, 0.3), 9.6, P_.SASH, knot_dir=(1, 0, -0.75), wobble=0.15, tails=not LOW, seg=28)
    # 下襬與褲子：包住骨盆和大腿
    hips = hips_sdf(hips=(3.9, 2.4, 4.4), thigh=(2.55, 2.25))
    skirt = clip(clip(offset(hips, 0.3), lambda P: P[:, 1] - 10.0, 0.2), lambda P: P[:, 0] - (1.7 + 0.25 * np.sin(P[:, 2] * 1.1)), 0.15)
    sculpted("cloth", P_.ROBE, skirt, (-8.8, 6.0, -7.0), (3.4, 10.8, 7.0), Q(0.09, 0.25), Q(480, 44))
    if LOW:
        return
    shins = shins_sdf(r=(1.5, 1.2))
    wraps = [(torus(rig["knee"] * Vector((1, 1, s)) + (rig["ankle"] - rig["knee"]) * Vector((1, 1, s)) * t, (rig["ankle"] - rig["knee"]) * Vector((1, 1, s)), 1.45 - 0.3 * t, 0.09), 0.1) for s in (1, -1) for t in (0.3, 0.55)]
    sculpted("cloth", P_.PANTS, carve(shins, wraps, 0.1), (-1.0, 3.0, -5.6), (6.6, 11.5, 5.6), 0.1, 300)
    sculpted("cloth", Monkey.BOOT, boots_sdf(), (1.5, 1.6, -5.0), (8.4, 7.2, 5.0), 0.1, 160)


def pig_arm(side):
    P_ = Pig
    sleeve, end, d = sleeve_sdf(side, length=0.9, r=(1.75, 1.95))
    sh, el, wr, hd = arm_points(side)
    lo_, hi_ = box_around([sh, el, hd], 2.6)
    sculpted("cloth", P_.ROBE, sleeve, lo_, hi_, Q(0.08, 0.25), Q(300, 20), sym=False)
    if not LOW:
        sec = [(0.2, -0.34), (0.28, 0), (0.2, 0.34), (-0.1, 0.34)]
        surface_loop("cloth", P_.TRIM, sleeve, end - d.normalized() * 0.45, d, (0, 1, 0), 1.9, sec, 14)
        parts[-1] = parts[-1][:4] + (60.0,)
    # 前臂與拳頭是同一塊粉色皮膚，融在一起，指節看得出來
    lo_, hi_ = box_around([el - (el - sh) * 0.5, hd], 2.4)
    if LOW:  # 手機版前臂和拳頭分開做，拳頭才圓
        sculpted("skin", P_.SKIN, forearm_sdf(side, r=(1.25, 1.2, 1.05)), lo_, hi_, 0.25, 14, sym=False)
        low_fist(side, P_.SKIN, 1.05)
    else:
        arm = blend(forearm_sdf(side, r=(1.25, 1.2, 1.05)), [(fist_sdf(side, k=1.05), 0.35)], 0.35)
        sculpted("skin", P_.SKIN, arm, lo_, hi_, 0.045, 820, sym=False, ne=0.06)


RAKE_A = Vector((-9.8, 6.8, -4.5))  # 釘耙柄下端（左腰後）
RAKE_B = Vector((-9.6, 28.6, 5.0))  # 柄上端，接耙頭：耙頭整個在頭頂右上方，從車後不會和頭疊在一起
RAKE_SCALE = 1.25  # 耙頭的放大倍數，車後鏡頭才看得清楚
RAKE_TILT = 50  # 耙齒從「直直朝後」往柄的方向翹起的角度，從車後才數得出九根


def rake_frame():
    d = (RAKE_B - RAKE_A).normalized()
    b = Vector((0, -d.z, d.y)).normalized()  # 耙頭的橫桿：在背面這個平面上，和柄垂直
    a = math.radians(RAKE_TILT)
    t = (Vector((-1, 0, 0)) * math.cos(a) + d * math.sin(a))
    t = (t - b * t.dot(b)).normalized()  # 耙齒方向
    return d, b, t


def pig_rake():
    P_ = Pig
    d, b, t = rake_frame()
    L = (RAKE_B - RAKE_A).length
    # 木柄，下端一個鐵箍
    lathe("cloth", P_.WOOD, Q([(0.42, 0.3), (0.48, 0.6), (0.48, L - 0.2), (0.5, L + 0.6)], [(0.46, 0.3), (0.46, L + 0.6)]), RAKE_A, d, Q(10, 5))
    parts[-1] = parts[-1][:4] + (50.0,)
    lathe("gold", P_.IRON, Q([(0.004, -0.05), (0.42, 0), (0.56, 0.1), (0.56, 0.55), (0.48, 0.65)], [(0.5, 0), (0.5, 0.6)]), RAKE_A, d, Q(10, 5))
    parts[-1] = parts[-1][:4] + (50.0,)
    # 耙頭：套住柄的鐵套、一根橫桿、背上一片雲頭形的鐵板；整個耙頭照 RAKE_SCALE 放大
    K = RAKE_SCALE
    head_c = RAKE_B + d * 1.0 * K
    if LOW:
        lathe("gold", P_.IRON, [(0.55 * K, -3.3 * K), (0.55 * K, 3.3 * K)], head_c, b, 4)
        # 背板簡化成一片六角形的鐵片，外框和精細版一樣大
        lathe("gold", P_.IRON, [(0.004, -0.2 * K), (1.3 * K, -0.2 * K), (1.3 * K, 0.2 * K), (0.004, 0.2 * K)], head_c + d * 1.0 * K, t, 6)
    else:
        sock = cone(RAKE_B - d * 0.6, head_c, 0.62, 0.72 * K)
        bar = cone(head_c - b * 3.3 * K, head_c + b * 3.3 * K, 0.5 * K, 0.5 * K)
        bar = clip(bar, lambda P: np.abs((P - np.asarray(head_c, float)) @ np.asarray(t, float)) - 0.42 * K, 0.12)  # 橫桿斷面壓扁
        R = basis_rot(t, d)
        plate = ellipsoid(head_c + (d * 0.9 - t * 0.1) * K, (0.22 * K, 1.3 * K, 2.4 * K), R)
        cloud = [ellipsoid(head_c + (d * 1.45 + b * (s * 1.3) - t * 0.1) * K, (0.22 * K, 0.75 * K, 0.75 * K), R) for s in (1, -1)]
        iron = blend(bar, [(sock, 0.35), (plate, 0.4)] + [(c_, 0.3) for c_ in cloud], 0.3)
        lo_, hi_ = box_around([head_c - (b * 4 + d * 1.6 + t * 1.2) * K, head_c + (b * 4 + d * 3 + t * 1.2) * K], 0.5)
        sculpted("gold", P_.IRON, iron, lo_, hi_, 0.07, 300, sym=False)
    # 九根耙齒，沿橫桿等距排開，尖端收細
    for i in range(9):
        o = head_c + (b * (-3.0 + 6.0 * i / 8) + t * 0.2) * K
        prof = Q([(0.21, 0), (0.2, 1.2), (0.13, 2.0), (0.004, 2.6)], [(0.2, 0), (0.004, 2.5)])
        lathe("gold", P_.IRON, [(r * K, h * K) for r, h in prof], o, t, Q(6, 3))
        parts[-1] = parts[-1][:4] + (50.0,)


PIG = {
    "head": pig_head,
    "eyes": lambda face_ob, dizzy: make_eyes(face_ob, dizzy, iris=(0x3A2216, 0x7E5034), lay=pig_layout()),
    "parts": {"body": pig_body, "arm-l": lambda: pig_arm(-1), "arm-r": lambda: pig_arm(1), "rake": pig_rake},
}

# ================= 沙悟淨、唐三藏共用的小工具 =================
def human_skull(jaw=(4.1, 3.1, 4.7), ry=5.55):
    """人臉的頭：頭殼加下顎，五官比例和悟空、八戒一樣。"""
    H = RIG["head"]
    skull = ellipsoid(H + Vector((-0.2, 0.05, 0)), (5.2, ry, 5.6))
    return blend(skull, [(ellipsoid(H + Vector((1.1, -2.4, 0)), jaw), 1.5)], 1.5)


def human_ears(scale=1.0):
    """一般人的耳朵：比悟空的招風耳小，耳窩朝外偏前。"""
    out = []
    for s in (1, -1):
        n, ec = ear_frame(s)
        ec = ec - Vector((0, 0, s * 0.55))
        R = basis_rot(n, (0, 1, 0))
        ear = ellipsoid(ec, (0.62 * scale, 1.65 * scale, 1.15 * scale), R)
        cup = ellipsoid(ec + n * 0.5 * scale, (0.42 * scale, 1.15 * scale, 0.72 * scale), R)
        out.append(carve(ear, [cup], 0.25))
    return out


def smile_groove(face, my, half, lift, r=(0.09, 0.14, 0.16)):
    """嘴縫：五個點的弧線（嘴角往上 lift），回傳 (挖嘴縫的形狀, 曲面上的點)。"""
    pts = [surface_x(face, (my + lift, -half)), surface_x(face, (my + lift * 0.15, -half * 0.5)), surface_x(face, (my - 0.05, 0)),
           surface_x(face, (my + lift * 0.15, half * 0.5)), surface_x(face, (my + lift, half))]
    return chain([p + Vector((0.03, 0, 0)) for p in pts], [r[0], r[1], r[2], r[1], r[0]]), pts


def mouth_line(face_bvh, pts, color):
    H = RIG["head"]
    y0 = pts[2].y
    fr = Frame(face_bvh, (H.x + 4.0, y0, 0), (1, 0, 0), (0, 1, 0), 4.0)
    strip("skin", color, fr, catmull2d([(p.z, p.y - y0) for p in pts], 3), lambda t: 0.08 + 0.05 * math.sin(t * math.pi), lambda t: 0.07, 0.2)


def brows(face_bvh, color, path, width, lift, lay=None, key="fur"):
    lay = lay or face_layout()
    H = RIG["head"]
    for s in (1, -1):
        fr = Frame(face_bvh, (H.x + 4.0, lay["brow_y"], s * lay["eye_z"]), (1, 0.1, 0.3 * s), (0, 1, 0), 4.0)
        strip(key, color, fr, catmull2d([(s * u, v) for u, v in path], Q(3, 1)), width, lift, 0.1)


def hidden_face(f):
    """手機版：眼睛、眉毛貼在細一點、不輸出的臉上（粗的經緯球折角太多，眼角會陷進去）。"""
    H = RIG["head"]
    return sculpt(f, (H.x - 1.0, 17.0, -6.0), (H.x + 6.0, 26.0, 6.0), 0.15, 900)


def bead_loop(f, n, r, front_y, back_y, big=None, arc=None, key="lacquer", color=0x6A3A20, seg=(8, 4)):
    """一圈念珠：從後頸繞到胸前，前面垂得比較低；arc 只做前面一段（角度範圍）。
    每顆珠子是經緯球（seg 是經線數、緯線段數），法線用球心往外的方向，近看也是圓的。"""
    balls = []
    for i in range(n):
        if arc:
            a = math.radians(-arc + 2 * arc * i / (n - 1))
        else:
            a = TAU * i / n
        y = back_y - (back_y - front_y) * ((1 + math.cos(a)) / 2) ** 3
        p, nrm = ray_surface(f, (-3.5, y, 0), (math.cos(a), 0.05, math.sin(a) * 1.05))
        rr = big if big and (i == (n // 2 if arc else 0)) else r
        c0 = p + nrm * (rr * 0.85)
        bead(key, color, c0, Vector((math.cos(a), 0, math.sin(a))), rr, seg[0], seg[1])


def ring_mesh(key, color, center, axis, R, r, seg=10, sides=4):
    """圓環（錫杖的環、袈裟的環扣）。"""
    ax = Vector(axis).normalized()
    u = ax.orthogonal().normalized()
    v = ax.cross(u)
    o = Vector(center)
    verts, faces = [], []
    for i in range(seg):
        a = TAU * i / seg
        dv = u * math.cos(a) + v * math.sin(a)
        for j in range(sides):
            b = TAU * (j + 0.5) / sides
            verts.append(o + dv * (R + r * math.cos(b)) + ax * (r * math.sin(b)))
    for i in range(seg):
        for j in range(sides):
            a0, a1 = i * sides + j, i * sides + (j + 1) % sides
            b0, b1 = ((i + 1) % seg) * sides + j, ((i + 1) % seg) * sides + (j + 1) % sides
            faces.append([a0, a1, b1, b0])
    return add(key, color, mk("ring", verts, faces))


def slab_disc(center, axis, R, half):
    """薄圓片（月牙鏟的月牙用兩片相減）。"""
    c0 = np.asarray(center, float)
    ax = np.asarray(Vector(axis).normalized(), float)

    def f(P):
        q = P - c0
        h = q @ ax
        rad = np.linalg.norm(q - np.outer(h, ax), axis=1)
        return np.maximum(rad - R, np.abs(h) - half)
    return f


def back_prop_frame(a, b):
    """斜揹在背後的長柄：d 沿柄、b 在背面這個平面上和柄垂直、t 朝後（-x）。"""
    d = (b - a).normalized()
    bb = Vector((0, -d.z, d.y)).normalized()
    t = d.cross(bb).normalized()
    if t.x > 0:
        t = -t
    return d, bb, t


def plate(key, color, outline, origin, U, V, N, th, bend=0.0, smooth=40.0):
    """有厚度的平板（帽瓣）：outline 是平面上的 (u, v) 點，往 N 擠出 th；bend 讓兩側往後彎，貼著頭的弧度。"""
    U, V, N, o = Vector(U), Vector(V), Vector(N), Vector(origin)
    w = max(abs(u) for u, _ in outline) or 1
    ring0 = [o + U * u + V * v - N * bend * (u / w) ** 2 for u, v in outline]
    ring1 = [p + N * th for p in ring0]
    m = len(outline)
    c0 = sum(ring0, Vector()) / m
    c1 = c0 + N * th
    verts = ring0 + ring1 + [c0, c1]
    faces = []
    for i in range(m):
        j = (i + 1) % m
        faces.append([i, j, m + j, m + i])
        faces.append([2 * m, j, i])
        faces.append([2 * m + 1, m + i, m + j])
    return add(key, color, mk("plate", verts, faces), smooth)


# ================= 沙悟淨 =================
class Friar:
    SKIN = 0x7891A0  # 青灰帶靛的膚色
    EAR_IN = 0x69808F
    BEARD = 0x5C2A1C  # 紅褐色的大鬍子與後腦短髮（原著「紅焰髮」）
    BROW = 0x4A2218
    MOUTH = 0x3A2A30
    ROBE = 0x3E4A2E  # 暗綠僧袍
    DRAPE = 0x6E4426  # 斜披的褐色袈裟
    ROPE = 0xB08A4A  # 腰間的麻繩
    PANTS = 0x4A3C30
    BEAD = 0xE0D2AE  # 骨白色的大念珠
    SHAFT = 0x5A2A1C  # 杖身紅褐漆
    STEEL = 0xC4C8CE


def friar_face_sdf():
    H = RIG["head"]
    lay = face_layout()
    skull = human_skull()
    ridge = ellipsoid((H.x + 4.1, lay["brow_y"] - 0.1, 0), (1.25, 0.6, 3.3))  # 眉骨，表情比較沉
    face = blend(skull, [(ridge, 0.9)] + [(e, 0.5) for e in (human_ears(1.05) if not LOW else [])], 1.0)
    nose = ellipsoid(surface_x(face, (lay["nose_y"], 0)) + Vector((-0.15, 0, 0)), (0.8, 0.62, 0.9))
    face = blend(face, [nose], 0.45)
    groove, pts = smile_groove(face, lay["mouth_y"] + 0.1, 1.5, 0.25)
    return (carve(face, [(groove, 0.12)], 0.1) if not LOW else face), skull, pts


def friar_beard_sdf(skull):
    """大鬍子：一整片從兩鬢包到下巴的鬍子，上面一撮撮往下、往前垂的毛束；嘴上兩撇八字鬍，嘴露出來。
    後腦一圈短髮，毛束往下貼。"""
    H = RIG["head"]
    lay = face_layout()
    my = lay["mouth_y"]

    def top(P):  # 鬍子上緣：正面在嘴下面，兩側往上接到鬢角
        k = np.clip((P[:, 0] - (H.x + 1.2)) / 3.8, 0, 1)
        return P[:, 1] - (my - 0.55 + 3.6 * (1 - k) + 0.25 * np.abs(P[:, 2]) * k)
    mass = clip(clip(offset(skull, 0.45), top, 0.3), lambda P: (H.x - 1.0) - P[:, 0], 0.4)
    mass = clip(mass, lambda P: 15.4 - P[:, 1], 0.2)
    adds = []
    # 毛束：下巴一排七撮、兩頰各兩撮，長短交錯，尖端收細，撮與撮之間留刻痕
    rows = Q([(my - 0.4, (-3.3, -2.2, -1.1, 0.0, 1.1, 2.2, 3.3), 0.8), (my + 1.6, (-4.4, -3.5, 3.5, 4.4), 0.8), (my + 3.2, (-4.8, 4.8), 0.78)], [(my - 0.4, (-1.8, 1.8), 1.2)])
    for y0, zs, w in rows:
        for i, z in enumerate(zs):
            base, nrm = ray_surface(skull, H + Vector((0.5, 0, 0)), Vector((H.x + 4.0, y0, z * 1.05)) - (H + Vector((0.5, 0, 0))))
            drop = 2.6 + (0.45 if (i % 2 == 0 and not LOW) else 0.0)
            tip = Vector((base.x + 0.9 * nrm.x, max(15.5, base.y - drop), base.z + nrm.z * 0.9))
            adds.append((lock(base - nrm * 0.2, tip, w, nrm * 0.55, (nrm, 0.6), Q(7, 3), belly=Q(0.28, 0.35)), Q(0.24, 0.35)))
    if not LOW:
        for s in (1, -1):  # 八字鬍：從鼻子下面往兩旁往下撇，嘴中間露出來
            a = surface_x(skull, (lay["nose_y"] - 0.75, 0.35 * s)) + Vector((0.55, 0, 0))
            b = surface_x(skull, (my + 0.25, 2.55 * s)) + Vector((0.4, 0, 0))
            adds.append((lock(a, b, 0.48, Vector((0.35, 0.25, 0)), ((1, 0.4, 0), 0.6), 6, belly=0.3), 0.2))
    beard = blend(mass, adds, 0.24)
    # 後腦一圈短髮
    band = clip(clip(offset(skull, 0.3), lambda P: P[:, 0] - (H.x + 0.2), 0.3), lambda P: np.abs(P[:, 1] - (H.y + 0.5 + 0.2 * np.sin(P[:, 2]))) - 2.0, 0.3)
    hair_adds = []
    if not LOW:
        down = lambda d, nrm: Vector((-0.25, -1.0, d.z * 0.2))  # noqa: E731
        for f in fur_shingles(skull, H, [(14, 8, 102, 258), (-6, 9, 98, 262)], down, 2.1, 0.85, 0.4, flat=0.6, n=4):
            hair_adds.append((f, 0.25))
    return union([beard, blend(band, hair_adds, 0.25)])


def friar_head():
    H = RIG["head"]
    F = Friar
    face, skull, pts = friar_face_sdf()
    if LOW:
        add("skin", F.SKIN, wrap(face, H + Vector((0.2, -0.4, 0)), 12, 17, relax=1), -1)
        face_ob = hidden_face(face)
        sculpted("fur", F.BEARD, friar_beard_sdf(skull), (H.x - 6.6, 15.0, -6.8), (H.x + 7.0, 24.6, 6.8), 0.22, 110)
    else:
        face_ob = sculpted("skin", F.SKIN, face, (H.x - 6.2, 15.4, -7.2), (H.x + 6.8, 27.6, 7.2), 0.09, 1800)
        sculpted("fur", F.BEARD, friar_beard_sdf(skull), (H.x - 6.6, 15.0, -6.8), (H.x + 7.0, 24.6, 6.8), 0.07, 2000)
    bvh = bvh_of(face_ob)
    brows(bvh, F.BROW, ((-0.95, -0.2), (-0.2, 0.08), (0.6, 0.22), (1.25, 0.12)), lambda t: 0.36 + 0.08 * math.sin(t * math.pi), lambda t: 0.3)
    if not LOW:
        mouth_line(bvh, pts, F.MOUTH)
    return face_ob


def friar_body():
    F = Friar
    rig = RIG
    torso = torso_sdf(chest=(3.15, 3.4, 4.1), belly=(3.4, 2.7, 3.95))
    folds = [(chain([(-1.4, 13.6, 3.2 * s), (-0.9, 12.2, 2.6 * s), (-0.8, 11.2, 1.9 * s)], [0.1, 0.13, 0.09]), 0.14) for s in (1, -1)]
    sculpted("cloth", F.ROBE, carve(offset(torso, 0.22), folds, 0.12), (-8.6, 7.5, -6.6), (0.9, 19.2, 6.6), Q(0.09, 0.25), Q(820, 64))
    # 單肩斜披的袈裟：從左肩斜到右腰，前後都繞過去
    n = np.asarray(Vector((0, 0.81, 0.59)).normalized(), float)
    c0 = np.asarray((-4.0, 13.2, 0.0))
    drape = clip(offset(torso, 0.46), lambda P: np.abs((P - c0) @ n) - 1.55, 0.15)
    sculpted("cloth", F.DRAPE, drape, (-8.8, 7.5, -6.8), (1.2, 19.4, 6.8), Q(0.08, 0.25), Q(460, 40))
    # 胸前的大念珠：一整圈，後頸也看得到
    bead_loop(offset(torso, 0.5), Q(14, 8), 0.62, 14.2, 16.6, big=0.78, key="lacquer", color=F.BEAD, seg=Q((12, 6), (5, 3)))
    sash(offset(torso, 0.22), 10.3, F.ROPE, knot_dir=(1, 0, 0.7), wobble=0.2, tails=not LOW, seg=28)
    hips = hips_sdf()
    skirt = clip(clip(offset(hips, 0.3), lambda P: P[:, 1] - 10.6, 0.2), lambda P: P[:, 0] - (1.6 + 0.25 * np.sin(P[:, 2] * 1.1)), 0.15)
    sculpted("cloth", F.ROBE, skirt, (-8.8, 6.0, -7.0), (3.4, 11.2, 7.0), Q(0.09, 0.25), Q(460, 44))
    if LOW:
        return
    shins = shins_sdf()
    wraps = [(torus(rig["knee"] * Vector((1, 1, s)) + (rig["ankle"] - rig["knee"]) * Vector((1, 1, s)) * t, (rig["ankle"] - rig["knee"]) * Vector((1, 1, s)), 1.4 - 0.3 * t, 0.09), 0.1) for s in (1, -1) for t in (0.3, 0.55)]
    sculpted("cloth", F.PANTS, carve(shins, wraps, 0.1), (-1.0, 3.0, -5.6), (6.6, 11.5, 5.6), 0.1, 300)
    sculpted("cloth", Monkey.BOOT, boots_sdf(), (1.5, 1.6, -5.0), (8.4, 7.2, 5.0), 0.1, 160)


def robe_arm(side, sleeve_color, cuff_color, skin, r=(1.7, 1.9)):
    """寬袖、袖口滾邊、前臂與拳頭融成一塊皮膚（八戒、悟淨、三藏共用）。"""
    sleeve, end, d = sleeve_sdf(side, length=0.9, r=r)
    sh, el, wr, hd = arm_points(side)
    lo_, hi_ = box_around([sh, el, hd], 2.6)
    sculpted("cloth", sleeve_color, sleeve, lo_, hi_, Q(0.08, 0.25), Q(300, 20), sym=False)
    if not LOW:
        sec = [(0.2, -0.34), (0.28, 0), (0.2, 0.34), (-0.1, 0.34)]
        surface_loop("cloth", cuff_color, sleeve, end - d.normalized() * 0.45, d, (0, 1, 0), 1.9, sec, 14)
        parts[-1] = parts[-1][:4] + (60.0,)
    lo_, hi_ = box_around([el - (el - sh) * 0.5, hd], 2.4)
    if LOW:  # 手機版前臂和拳頭分開做，拳頭才圓
        sculpted("skin", skin, forearm_sdf(side, r=(1.2, 1.15, 1.0)), lo_, hi_, 0.25, 14, sym=False)
        low_fist(side, skin, 1.02)
    else:
        arm = blend(forearm_sdf(side, r=(1.2, 1.15, 1.0)), [(fist_sdf(side, k=1.02), 0.35)], 0.35)
        sculpted("skin", skin, arm, lo_, hi_, 0.045, 780, sym=False, ne=0.06)


SPADE_A = Vector((-9.8, 5.6, -5.4))  # 降妖寶杖下端（鏟頭，左腰後）
SPADE_B = Vector((-9.6, 29.0, 4.6))  # 上端接月牙，月牙整個高過頭頂


def friar_spade():
    F = Friar
    d, b, t = back_prop_frame(SPADE_A, SPADE_B)
    L = (SPADE_B - SPADE_A).length
    lathe("lacquer", F.SHAFT, Q([(0.36, 0.6), (0.4, 0.9), (0.4, L - 0.6), (0.36, L - 0.3)], [(0.38, 0.6), (0.38, L - 0.3)]), SPADE_A, d, Q(10, 5))
    parts[-1] = parts[-1][:4] + (50.0,)
    for end, sgn in ((SPADE_A + d * 0.6, 1), (SPADE_B - d * 0.3, -1)):  # 兩端的鐵箍
        lathe("gold", F.STEEL, Q([(0.4, 0), (0.5, 0.15), (0.5, 0.75), (0.42, 0.9)], [(0.48, 0), (0.48, 0.9)]), end, d * sgn, Q(10, 5))
        parts[-1] = parts[-1][:4] + (50.0,)
    # 月牙：兩片薄圓片相減，兩個尖角朝上
    cc = SPADE_B + d * 2.3
    moon = carve(slab_disc(cc, t, 2.0, 0.17), [(slab_disc(cc + d * 1.15, t, 1.85, 0.6), 0.05)], 0.05)
    neck = cone(SPADE_B - d * 0.4, cc - d * 1.7, 0.42, 0.3)
    iron = blend(moon, [(neck, 0.3)], 0.3)
    lo_, hi_ = box_around([cc - d * 2.9 - b * 2.4 - t * 0.6, cc + d * 2.3 + b * 2.4 + t * 0.6], 0.3)
    sculpted("gold", F.STEEL, iron, lo_, hi_, Q(0.05, 0.14), Q(340, 44), sym=False)
    # 鏟頭：下端一片像鏟子的鐵片，刃口平直
    bc = SPADE_A - d * 0.9
    blade = ellipsoid(bc, (0.16, 1.6, 1.2), basis_rot(t, d))
    blade = clip(blade, lambda P: ((P - np.asarray(bc - d * 1.1, float)) @ np.asarray(-d, float)), 0.1)
    blade = blend(blade, [(cone(SPADE_A + d * 0.6, bc, 0.36, 0.3), 0.3)], 0.3)
    lo_, hi_ = box_around([bc - d * 2.0 - b * 1.6 - t * 0.6, bc + d * 2.2 + b * 1.6 + t * 0.6], 0.3)
    sculpted("gold", F.STEEL, blade, lo_, hi_, Q(0.05, 0.14), Q(180, 20), sym=False)


FRIAR = {
    "head": friar_head,
    "eyes": lambda face_ob, dizzy: make_eyes(face_ob, dizzy, iris=(0x2E2C34, 0x6A6874)),
    "parts": {"body": friar_body, "arm-l": lambda: robe_arm(-1, Friar.ROBE, Friar.DRAPE, Friar.SKIN), "arm-r": lambda: robe_arm(1, Friar.ROBE, Friar.DRAPE, Friar.SKIN), "spade": friar_spade},
}


# ================= 唐三藏 =================
class Monk:
    SKIN = 0xF6D0B2  # 白淨但有血色的淺膚色（原本 0xF8E0CC 打光後接近死白）
    BROW = 0x3C2A22
    MOUTH = 0xA5524C
    DOT = 0xC8302A  # 眉心一點紅
    CAP = 0xB8262A  # 毗盧帽的紅底
    GOLD = 0xF2BC3C
    RIBBON = 0xE8B84A
    INNER = 0xEDE4CF  # 內層淺色僧衣
    KASAYA = 0xB42A26  # 大紅袈裟
    PANTS = 0xD8CCB2
    WOOD = 0x6A3A22


MONK_BAND_AT = Vector((0.1, 2.35, 0))  # 毗盧帽下緣所在平面經過的點（相對頭心）
MONK_BAND_AXIS = Vector((-0.22, 1, 0))


def monk_face_sdf():
    H = RIG["head"]
    lay = face_layout()
    skull = human_skull(jaw=(4.0, 3.0, 4.6))
    cheeks = [(ellipsoid((H.x + 3.6, lay["mouth_y"] + 1.3, 2.6 * s), (1.4, 1.2, 1.4)), 0.9) for s in (1, -1)]
    face = blend(skull, cheeks + [(e, 0.5) for e in (human_ears(1.0) if not LOW else [])], 1.0)
    nose = ellipsoid(surface_x(face, (lay["nose_y"] + 0.1, 0)) + Vector((-0.2, 0, 0)), (0.55, 0.5, 0.55))
    face = blend(face, [nose], 0.4)
    groove, pts = smile_groove(face, lay["mouth_y"] + 0.2, 1.25, 0.42, (0.08, 0.12, 0.13))
    return (carve(face, [(groove, 0.1)], 0.08) if not LOW else face), skull, pts


def petal_outline(W, Hh, n):
    """蓮花瓣：底部略平、中段最寬、往上收成尖。"""
    right = []
    for i in range(n + 1):
        t = i / n
        hw = W * (1 - t ** 1.7) ** 0.75 * (0.78 + 0.22 * math.sin(math.pi * t))
        right.append((hw, Hh * t))
    left = [(-u, v) for u, v in reversed(right[:-1])]
    return right + left


def monk_head():
    H = RIG["head"]
    M = Monk
    lay = face_layout()
    face, skull, pts = monk_face_sdf()
    if LOW:
        add("skin", M.SKIN, wrap(face, H + Vector((0.2, -0.4, 0)), 11, 17, relax=3), -1)
        face_ob = hidden_face(face)
    else:
        face_ob = sculpted("skin", M.SKIN, face, (H.x - 6.2, 15.4, -7.2), (H.x + 6.6, 27.6, 7.2), 0.09, 1850)
    # 毗盧帽：紅色的帽身貼著頭頂，下緣一道金箍，頂上一顆金珠
    ax = MONK_BAND_AXIS.normalized()
    c0 = H + MONK_BAND_AT
    axn, c0n = np.asarray(ax, float), np.asarray(c0, float)
    cap = clip(offset(skull, 0.34), lambda P: -((P - c0n) @ axn), 0.15)
    sculpted("cloth", M.CAP, cap, (H.x - 6.4, H.y + 0.3, -6.6), (H.x + 6.2, H.y + 6.4, 6.6), Q(0.09, 0.22), Q(360, 40))
    sec = Q([(-0.2, -0.5), (0.3, -0.48), (0.42, -0.2), (0.42, 0.2), (0.3, 0.48), (-0.2, 0.5)], [(-0.2, -0.5), (0.38, 0), (-0.2, 0.5)])
    band, ring = surface_loop("gold", M.GOLD, offset(skull, 0.3), c0 + ax * 0.3, ax, (1, 0, 0), 5.0, sec, Q(36, 8))
    parts[-1] = parts[-1][:4] + (40.0,)
    top, tn = ray_surface(cap, H, (-0.1, 1, 0))
    if not LOW:
        lathe("gold", M.GOLD, [(0.004, -0.2), (0.5, 0), (0.62, 0.3), (0.5, 0.65), (0.2, 0.9), (0.22, 1.05), (0.004, 1.35)], top - tn * 0.15, tn, 10)
        parts[-1] = parts[-1][:4] + (45.0,)
    # 五片蓮花帽瓣：圍著前半圈站在金箍上，往外微微傾，金邊紅底
    up0 = Vector((0, 1, 0))
    for az in (-72, -36, 0, 36, 72):
        a = math.radians(az)
        dirv = Vector((math.cos(a), 0, math.sin(a)))
        base, nrm = ray_surface(offset(skull, 0.3), c0 + ax * 0.4, dirv)
        lean = math.radians(14)
        U = (up0 * math.cos(lean) + dirv * math.sin(lean)).normalized()
        N = (dirv * math.cos(lean) - up0 * math.sin(lean)).normalized()
        S = U.cross(N).normalized()
        k = 1.0 if az == 0 else (0.92 if abs(az) == 36 else 0.8)
        W, Hh = 1.3 * k, 3.1 * k
        org = base + ax * 0.25 - N * 0.05
        plate("gold", M.GOLD, petal_outline(W, Hh, Q(7, 2)), org, S, U, N, Q(0.3, 0.34), 0.35 * k)
        if not LOW:
            inner = petal_outline(W * 0.74, Hh * 0.74, 6)
            plate("cloth", M.CAP, [(u, v + Hh * 0.1) for u, v in inner], org + N * 0.3, S, U, N, 0.08, 0.35 * k * 0.74 ** 2)
            # 帽瓣中間一顆金色的小圓飾
            fr = Frame(bvh_of(parts[-1][3]), org + U * Hh * 0.42 + N * 0.38, N, U, 1.0)
            decal("gold", M.GOLD, fr, lambda q: (math.cos(q) * 0.32 * k, math.sin(q) * 0.32 * k), lambda s, q: 0.06 * (1 - s * s) + 0.02, 1, 10, 0.03)
    # 兩側垂下的短帶
    if not LOW:
        for s in (1, -1):
            a = math.radians(140 * s)
            base, nrm = ray_surface(offset(skull, 0.35), c0, Vector((math.cos(a), 0, math.sin(a))))
            tip = base + Vector((-0.6, -4.3, s * 0.5))
            pts_ = bez(base, (base + tip) / 2 + nrm * 0.6, tip, 5)
            ribbon = chain(pts_, [0.42, 0.45, 0.5, 0.55, 0.6, 0.62], (nrm, 0.28))  # 扁平的帶子，越往下越寬
            lo_, hi_ = box_around(pts_, 1.2)
            sculpted("cloth", M.RIBBON, ribbon, lo_, hi_, 0.05, 90, sym=False)
    bvh = bvh_of(face_ob)
    # 細彎眉、眉心一點紅
    brows(bvh, M.BROW, ((-0.95, -0.05), (-0.2, 0.22), (0.6, 0.3), (1.25, 0.12)), lambda t: 0.14 + 0.06 * math.sin(t * math.pi), lambda t: 0.1)
    if not LOW:  # 手機版看不到這麼小的點
        fr = Frame(bvh, (H.x + 4.0, lay["brow_y"] - 0.25, 0), (1, 0, 0), (0, 1, 0), 4.0)
        decal("skin", M.DOT, fr, lambda q: (math.cos(q) * 0.26, math.sin(q) * 0.26), lambda s, q: 0.04, 1, 12, 0.05)
        mouth_line(bvh, pts, M.MOUTH)
    return face_ob


def monk_kasaya_cut(P):
    """袈裟斜披：從左肩斜到右腋下，右肩和右胸露出內層的淺色僧衣（> 0 的一側不披）。"""
    n = np.asarray(Vector((0, 1, 0.95)).normalized(), float)
    return (P - np.asarray((-4.0, 14.4, 0.0))) @ n


def kasaya_grid(P, cut):
    """田相紋：繞身體一圈的直線（依方位角）和幾道橫線，再加斜披邊緣的一道金邊；傳回到最近一條線的距離。"""
    q = P - np.asarray((-4.0, 0, 0))
    th = np.arctan2(q[:, 2], q[:, 0])
    r = np.hypot(q[:, 0], q[:, 2])
    step = TAU / 12
    dv = r * np.abs(((th / step) + 0.5) % 1 - 0.5) * step
    dh = np.abs(((P[:, 1] - 9.6) / 2.5 + 0.5) % 1 - 0.5) * 2.5
    return np.minimum(np.minimum(dv, dh), np.abs(cut + 0.32))


def kasaya_lines(f, color):
    """田相紋：沿袈裟表面射線找點，連成細金線（直線依方位角繞一圈、橫線幾道、斜披邊緣一道粗的）。
    用隱函數切出來的格線減面後邊緣會碎，改成貼著曲面的細管。"""
    o = Vector((-4.0, 0, 0))

    def hit(y, th):
        start = o + Vector((0, y, 0))
        if at(f, start) >= 0:
            return None
        p, n = ray_surface(f, start, (math.cos(th), 0, math.sin(th)))
        return p + n * 0.03

    def runs(pts, inside=-0.12):
        out, cur = [], []
        for p in pts:
            ok = p is not None and monk_kasaya_cut(np.asarray([p[:]]))[0] < inside
            if ok:
                cur.append(p)
            elif cur:
                out.append(cur)
                cur = []
        if cur:
            out.append(cur)
        return [r for r in out if len(r) >= 3]
    lines = []
    for k in range(12):
        th = TAU * (k + 0.5) / 12
        lines += [(r, 0.12) for r in runs([hit(y, th) for y in np.linspace(9.0, 18.2, 16)])]
    for y in (10.0, 12.5, 15.0):
        row = [hit(y, TAU * j / 40) for j in range(41)]
        lines += [(r, 0.12) for r in runs(row)]
    # 斜披的邊緣：找 cut = 0 的那條線，往袈裟裡面縮一點
    edge = []
    for j in range(41):
        th = TAU * j / 40
        y = 14.4
        p = None
        for _ in range(4):
            p = hit(y, th)
            if p is None:
                break
            y = 14.4 - 0.95 * p.z - 0.35
        edge.append(p if p is not None and 8.9 < p.y < 18.8 else None)
    lines += [(r, 0.17) for r in runs(edge, 0.0)]
    for pts, rad in lines:
        tube("gold", color, pts, [rad] * len(pts), 3)
        parts[-1] = parts[-1][:4] + (140.0,)


def monk_body():
    M = Monk
    rig = RIG
    torso = torso_sdf()
    sculpted("cloth", M.INNER, offset(torso, 0.22), (-8.6, 7.5, -6.6), (0.9, 19.2, 6.6), Q(0.1, 0.3), Q(420, 50))
    kas = clip(offset(torso, 0.44), monk_kasaya_cut, 0.12)
    lo_, hi_ = (-8.9, 7.4, -6.9), (1.3, 19.4, 6.9)
    sculpted("cloth", M.KASAYA, kas, lo_, hi_, Q(0.08, 0.25), Q(800, 64))
    if not LOW:
        # 金色格線：比袈裟高出一點的細帶，跟著身體的曲面走
        kasaya_lines(offset(torso, 0.44), M.GOLD)
        # 左胸的袈裟環
        p, nrm = ray_surface(offset(torso, 0.5), (-4.0, 13.6, -1.2), (1, 0, -0.45))
        ring_mesh("gold", M.GOLD, p + nrm * 0.1, nrm, 0.48, 0.12, 14, 5)
    # 下襬：袈裟一直蓋到大腿
    hips = hips_sdf()
    skirt = clip(clip(offset(hips, 0.3), lambda P: P[:, 1] - 10.8, 0.2), lambda P: P[:, 0] - (1.8 + 0.2 * np.sin(P[:, 2] * 1.1)), 0.15)
    sculpted("cloth", M.KASAYA, skirt, (-8.8, 6.0, -7.0), (3.6, 11.4, 7.0), Q(0.09, 0.25), Q(440, 40))
    if LOW:
        return
    sculpted("cloth", M.PANTS, shins_sdf(), (-1.0, 3.0, -5.6), (6.6, 11.5, 5.6), 0.1, 260)
    sculpted("cloth", Monkey.BOOT, boots_sdf(), (1.5, 1.6, -5.0), (8.4, 7.2, 5.0), 0.1, 160)


STAFF9_A = Vector((-9.8, 6.0, -5.2))  # 九環錫杖下端（左腰後）
STAFF9_B = Vector((-9.6, 29.4, 6.2))  # 杖頭下緣：杖頭整個在帽子右上方，從車後不和帽子疊在一起


def monk_khakkhara():
    M = Monk
    d, b, t = back_prop_frame(STAFF9_A, STAFF9_B)
    L = (STAFF9_B - STAFF9_A).length
    lathe("lacquer", M.WOOD, Q([(0.34, 0.5), (0.36, 0.8), (0.36, L - 0.2), (0.34, L + 0.2)], [(0.35, 0.5), (0.35, L + 0.2)]), STAFF9_A, d, Q(10, 5))
    parts[-1] = parts[-1][:4] + (50.0,)
    lathe("gold", M.GOLD, Q([(0.004, -0.1), (0.36, 0), (0.44, 0.15), (0.44, 0.6), (0.36, 0.75)], [(0.4, 0), (0.4, 0.7)]), STAFF9_A, d, Q(10, 5))
    parts[-1] = parts[-1][:4] + (50.0,)
    # 杖頭：桃形的金框，中間一根柱子穿上去，頂端一顆小寶珠
    lc = STAFF9_B + d * 2.3
    m = Q(24, 8)
    loop = []
    for i in range(m + 1):
        ph = TAU * i / m
        loop.append(lc + b * (1.55 * math.sin(ph)) + d * (-1.75 * math.cos(ph) + 0.55 * max(0.0, -math.cos(ph)) ** 6))
    tube("gold", M.GOLD, loop, [0.16] * len(loop), Q(5, 3))
    parts[-1] = parts[-1][:4] + (50.0,)
    lathe("gold", M.GOLD, Q([(0.3, -0.4), (0.42, 0), (0.42, 0.3), (0.22, 0.5), (0.2, 3.3), (0.36, 3.6), (0.42, 3.95), (0.3, 4.3), (0.004, 4.75)],
                           [(0.3, -0.4), (0.22, 0.5), (0.22, 3.4), (0.004, 4.6)]), STAFF9_B, d, Q(8, 4))
    parts[-1] = parts[-1][:4] + (50.0,)
    # 九個環：右邊五個、左邊四個，掛在桃形框外側，環面在背面這個平面上，從車後數得出來
    for side, angs in ((1, (35, 62, 90, 118, 146)), (-1, (45, 77, 109, 141))):
        for deg in angs:
            ph = math.radians(deg) * side
            p = lc + b * (1.55 * math.sin(ph)) + d * (-1.75 * math.cos(ph))
            outward = (b * (math.sin(ph) / 1.55) + d * (-math.cos(ph) / 1.75)).normalized()
            ring_mesh("gold", M.GOLD, p + outward * 0.5, t, 0.5, Q(0.085, 0.1), Q(8, 3), Q(4, 3))
            parts[-1] = parts[-1][:4] + (50.0,)


MONK = {
    "head": monk_head,
    "eyes": lambda face_ob, dizzy: make_eyes(face_ob, dizzy, iris=(0x2E1C14, 0x6A4630)),
    "parts": {"body": monk_body, "arm-l": lambda: robe_arm(-1, Monk.KASAYA, Monk.GOLD, Monk.SKIN), "arm-r": lambda: robe_arm(1, Monk.INNER, Monk.GOLD, Monk.SKIN), "khakkhara": monk_khakkhara},
}


# 角色表：名稱 → 頭（回傳臉的網格，眼睛貼在上面）、眼睛、其他零件。後面的角色照這個格式加進來
CHARACTERS = {"monkey": MONKEY, "pig": PIG, "friar": FRIAR, "monk": MONK}


# ================= 組裝與輸出 =================
def build_character(name):
    global LOW
    spec = CHARACTERS[name]
    out = {}
    for low in (False, True):
        LOW = low
        c.reset()
        parts.clear()
        suf = "-low" if low else ""
        _current[0] = f"pilot-{name}-head{suf}"
        face_ob = spec["head"]()
        _current[0] = f"pilot-{name}-eyes{suf}"
        spec["eyes"](face_ob, False)
        _current[0] = f"pilot-{name}-eyes-dizzy{suf}"
        spec["eyes"](face_ob, True)
        for part, fn in spec["parts"].items():
            _current[0] = f"pilot-{name}-{part}{suf}"
            fn()
        baked = bake(skip=(f"pilot-{name}-eyes-dizzy{suf}",))
        tally = {}
        for k, v in baked.items():
            tally[k.split("|")[0]] = tally.get(k.split("|")[0], 0) + len(v["index"]) // 3
        for k, n in tally.items():
            print("面數", k, n)
        print("合計", name, "手機版" if low else "精細版", sum(tally.values()))
        if os.environ.get("PILOT_DEBUG"):
            for part, key, color, ob, _ in parts:
                print("  ", part, key, hex(color), sum(len(p.vertices) - 2 for p in ob.data.polygons))
        out.update(baked)
    LOW = False
    return out


CACHE = os.path.join(tempfile.gettempdir(), "kart-pilots-cache")


def build_all():
    """PILOTS=pig 只重建八戒（試做用），其他角色沿用上次建好的暫存；沒設就全部重建。"""
    want = [n for n in os.environ.get("PILOTS", "").split(",") if n] or list(CHARACTERS)
    for n in want:
        if n not in CHARACTERS:
            raise SystemExit(f"沒有「{n}」這個角色，可用的有：{'、'.join(CHARACTERS)}")
    os.makedirs(CACHE, exist_ok=True)
    out = {}
    for name in CHARACTERS:
        path = os.path.join(CACHE, f"{name}.json")
        if name in want:
            data = build_character(name)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f, separators=(",", ":"))
        elif os.path.exists(path):
            print("沿用暫存", name)
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        else:
            print("警告：沒有", name, "的暫存，這次的檔案裡少了這個角色")
            continue
        out.update(data)
    return out


if __name__ == "__main__":
    c.save(sys.argv[sys.argv.index("--") + 1], build_all())
