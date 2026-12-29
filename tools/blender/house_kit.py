"""擬真房屋的共用建模工具（house_kit）：海灣、森林、天燈山城、峽谷、霓虹的房子都可以接著用。

建在 common.py／scene_common.py 之上，但零件自己收（不放進 scene_common.parts），所以不會改到舊的場景。
座標和遊戲一樣（y 向上、正面朝 +z），一個單位約 10 公分（一層樓高 27）。

使用流程（詳見 tools/blender/README.md 的「house_kit」一節）：
    from house_kit import *
    def villa():
        v = volume("wall*", 40, 54, 36)              # 量體：寬、高、深，轉角磨圓、牆面切細
        f = v.face(0)                                  # 0 正面、1 右、2 後、3 左
        window(f, -10, 8, 8, 14, arch="round", seed=1) # 窗：挖洞、窗框三層、窗台、玻璃、窗簾或捲簾
        door(f, 0, 0, 10, 20, arch="round")
        hip_roof(v, rise=16, over=4)                   # 一片片筒瓦的四坡頂
    run({"villa": villa})                              # 精緻版、-low 版分別寫檔

材質鍵（遊戲端 house-materials.js 依鍵換照片材質；結尾 '*' 吃主色、'^' 吃輔色、'/double' 雙面）：
    wall 抹灰牆、ashlar 石作（窗台、欄杆、托座）、roof 陶瓦、timber 木頭、paint 油漆木作與金屬、
    iron 鑄鐵、pane 玻璃、room 暗的室內、roomlit 夜裡會亮的室內、cloth 布（窗簾、布棚）、leaf 葉子、bloom 花
精緻版與 -low 版用同一支建模函式：LOW 為真時每個工具自動改用省面做法，位置、顏色、窗的位置一致。
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402

TAU = math.tau
# 陶瓦的頂點色用接近中性的淺暖色：顏色由照片材質（rooftile）決定，頂點色只負責逐片深淺，
# 不然照片的紅再乘一次紅橘，會變成飽和的大紅色
TILE_NEUTRAL = 0xe4d6c6
TILE_TONES = (0xf0dcb4, 0xecc8bc, 0xcac4bc, 0xd6bc9c, 0xf2e4d0)   # 偏黃、偏粉、偏灰、偏褐、曬白
ARC = 24  # 看得到的圓弧最少段數
UP = Vector((0, 1, 0))


class _State:
    """這一棟正在建的東西：零件、量體、窗台（算水漬用）、是不是 -low 版。"""

    def __init__(self):
        self.reset(False)

    def reset(self, low):
        self.low = low
        self.parts = []    # dict(key, color, v, f, sharp, solid, weather)
        self.volumes = []
        self.sills = []    # (中心, 半寬, 法線) 窗台下的水漬
        self.seed = 1


S = _State()


def is_low():
    return S.low


# ---------- 小工具 ----------
def rgb(color):
    return ((color >> 16) & 255, (color >> 8) & 255, color & 255)


def shade(color, k):
    return sum(min(255, max(0, int(((color >> s) & 255) * k))) << s for s in (16, 8, 0))


def mix(a, b, k):
    ra, rb = rgb(a), rgb(b)
    return sum(int(ra[i] + (rb[i] - ra[i]) * k) << s for i, s in enumerate((16, 8, 0)))


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def _hash(*v):
    h = 0
    for x in v:
        h = (h * 0x27d4eb2d + int(x) * 0x165667b1 + 0x3c6ef372) & 0xffffffff
    h ^= h >> 15
    h = (h * 0x2c1b3c6d) & 0xffffffff
    h ^= h >> 12
    return (h & 0xffffff) / 0xffffff


def noise3(x, y, z):
    """平滑的數值雜訊，0～1。"""
    ix, iy, iz = math.floor(x), math.floor(y), math.floor(z)
    fx, fy, fz = x - ix, y - iy, z - iz
    fx, fy, fz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (fx if dx else 1 - fx) * (fy if dy else 1 - fy) * (fz if dz else 1 - fz)
                out += w * _hash(ix + dx, iy + dy, iz + dz)
    return out


class Facade:
    """一面牆的座標系：x 沿牆（面向牆時往右）、y 向上、z 往牆外；out 是牆面離原點多遠。"""

    def __init__(self, yaw, out, origin=(0, 0, 0), half=0.0, volume=None):
        self.yaw, self.out, self.o = yaw, out, Vector(origin)
        self.cos, self.sin = math.cos(yaw), math.sin(yaw)
        self.half = half
        self.volume = volume

    def at(self, x, y, z=0.0):
        z = self.out + z
        return Vector((self.o.x + x * self.cos + z * self.sin, self.o.y + y, self.o.z - x * self.sin + z * self.cos))

    def vec(self, x, y, z):
        return Vector((x * self.cos + z * self.sin, y, -x * self.sin + z * self.cos))

    @property
    def normal(self):
        return self.vec(0, 0, 1)


WORLD = Facade(0, 0)
PROFILE = {} if os.environ.get("HK_PROFILE") else None  # 設 HK_PROFILE=1 會印出每個工具各花了多少面


def emit(key, color, vf, frame=None, sharp=40, solid=True, weather=None, jitter=0.0, ao=None, ao_range=None):
    """把本地座標的 (頂點, 面) 放進零件表；frame 是 Facade（None 就是世界座標）。
    sharp：超過幾度算硬邊；solid：封閉實體（會統一法線朝外）；weather：要烘風化的量體；
    jitter：整個零件的明暗隨機差；ao：遮蔽陰影的強度（瓦片彼此擋得很密，用小一點才不會整片發黑）；
    ao_range：遮蔽光線找多遠。抹灰牆（有 weather 的零件）預設強度 1/3、只找 3.5，
    不然窗框、陽台旁邊會烘出一團柔邊的灰黑，像被火燻過。"""
    if ao is None:
        ao = 0.33 if weather is not None else 1.0
    if ao_range is None:
        ao_range = 3.5 if weather is not None else 9.0
    verts, faces = vf
    if not faces:
        return
    fr = frame or WORLD
    if PROFILE is not None:
        import inspect
        who = inspect.stack()[1].function
        tris = sum(len(fc) - 2 for fc in faces)
        PROFILE[(key, who)] = PROFILE.get((key, who), 0) + tris
    S.parts.append({
        "key": key, "color": color, "v": [fr.at(*p) for p in verts], "f": faces,
        "sharp": sharp, "solid": solid, "weather": weather, "jitter": jitter, "ao": ao, "ao_range": ao_range,
    })


def merge(*vfs):
    verts, faces = [], []
    for v, f in vfs:
        base = len(verts)
        verts.extend(v)
        faces.extend([[i + base for i in face] for face in f])
    return verts, faces


def transform(vf, m=None, t=(0, 0, 0)):
    v, f = vf
    m = m or Matrix.Identity(3)
    t = Vector(t)
    return [tuple(m @ Vector(p) + t) for p in v], f


def rot(rx=0.0, ry=0.0, rz=0.0):
    return Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X") @ Matrix.Rotation(rz, 3, "Z")


# ---------- 基本形狀（回傳本地的頂點與面） ----------
def cuboid(x0, x1, y0, y1, z0, z1, skip=()):
    """方塊；skip 可以不做 'bottom'、'top'、'back'（-z）、'front' 這幾面（看不到就不做）。"""
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = {"back": [0, 3, 2, 1], "front": [4, 5, 6, 7], "bottom": [0, 1, 5, 4], "top": [3, 7, 6, 2], "left": [0, 4, 7, 3], "right": [1, 2, 6, 5]}
    return v, [face for k, face in f.items() if k not in skip]


def bevel_box(w, h, d, r=0.15, center=(0, 0, 0), seg=1):
    """倒角方塊（看得到的邊都有倒角），底面中心在 center。"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * w + center[0], v.co.y * h + center[1] + h / 2, v.co.z * d + center[2]))
    r = min(r, w * 0.45, h * 0.45, d * 0.45)
    if r > 0.02 and not S.low:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, offset_type="OFFSET", segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    out = ([tuple(v.co) for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    return out


def outline(w, h, arch="round", seg=None):
    """窗洞外形（逆時針，底邊中心在原點）：round 半圓拱、segment 弧拱、flat 平頂。"""
    seg = seg or (6 if S.low else ARC)
    r = w / 2
    if arch == "flat":
        return [(-r, 0), (r, 0), (r, h), (-r, h)]
    if arch == "segment":
        rise = min(w * 0.18, h * 0.3)
        R = (r * r + rise * rise) / (2 * rise)
        a0 = math.asin(r / R)
        top = [(R * math.sin(a0 - 2 * a0 * i / seg), h - rise + (R * math.cos(a0 - 2 * a0 * i / seg) - (R - rise))) for i in range(seg + 1)]
        return [(-r, 0), (r, 0)] + top
    top = [(math.cos(i / seg * math.pi) * r, h - r + math.sin(i / seg * math.pi) * r) for i in range(seg + 1)]
    return [(-r, 0), (r, 0)] + top


def offset_outline(pts, d):
    """封閉外形往外推 d（負的往內），轉角用斜接。"""
    n = len(pts)
    out = []
    for i in range(n):
        p0, p1, p2 = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        e0 = (p1 - p0).normalized()
        e1 = (p2 - p1).normalized()
        n0, n1 = Vector((e0.y, -e0.x)), Vector((e1.y, -e1.x))
        m = (n0 + n1)
        if m.length < 1e-6:
            m = n1
        m.normalize()
        k = d / max(0.35, m.dot(n1))
        q = p1 + m * k
        out.append((q.x, q.y))
    return out


def sweep(pts, section, closed=True):
    """沿著外形 pts 掃出斷面 section（[(往外推, 深度)…]，封閉）：窗框、拱邊、線腳都用這個。"""
    rings = []
    for off, z in section:
        rings.append([(x, y, z) for x, y in offset_outline(pts, off)])
    n, m = len(pts), len(section)
    v = [p for r in rings for p in r]
    f = []
    last = n if closed else n - 1
    for j in range(m):
        for i in range(last):
            a, b = j * n + i, j * n + (i + 1) % n
            a2, b2 = ((j + 1) % m) * n + i, ((j + 1) % m) * n + (i + 1) % n
            f.append([a, b, b2, a2])
    if not closed:
        f.append([j * n for j in range(m)][::-1])
        f.append([j * n + n - 1 for j in range(m)])
    return v, f


def extrude(pts, z0, z1, cap_back=True):
    """平面外形沿 z 擠出（前面在 z1）。"""
    n = len(pts)
    v = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    f = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    f.append(list(range(n, 2 * n)))
    if cap_back:
        f.append(list(range(n))[::-1])
    return v, f


def fill(pts, z):
    """平面外形填一片（中心扇形）。"""
    cx = sum(p[0] for p in pts) / len(pts)
    cy = sum(p[1] for p in pts) / len(pts)
    v = [(cx, cy, z)] + [(x, y, z) for x, y in pts]
    n = len(pts)
    return v, [[0, 1 + i, 1 + (i + 1) % n] for i in range(n)]


def lathe(profile, seg=16, y0=0.0):
    """[半徑, 高度] 由下往上繞一圈（底面中心在原點）。"""
    v = []
    for r, y in profile:
        r = max(r, 0.02)
        v.extend((math.cos(i / seg * TAU) * r, y + y0, math.sin(i / seg * TAU) * r) for i in range(seg))
    f = []
    for j in range(len(profile) - 1):
        for i in range(seg):
            a, b = j * seg + i, j * seg + (i + 1) % seg
            f.append([a, a + seg, b + seg, b])
    return v, f


def tube(points, r, seg=8, closed=False):
    """沿折線的圓管（欄杆、落水管、藤蔓莖）。"""
    pts = [Vector(p) for p in points]
    rings = []
    ref = None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % len(pts)] if closed or i > 0 else p
        b = pts[(i + 1) % len(pts)] if closed or i < len(pts) - 1 else p
        d = (b - a).normalized()
        if ref is None:
            ref = d.orthogonal().normalized()
        u = (ref - d * ref.dot(d)).normalized()
        ref = u
        w = d.cross(u)
        rr = r(i / max(1, len(pts) - 1)) if callable(r) else r
        rings.append([tuple(p + (u * math.cos(j / seg * TAU) + w * math.sin(j / seg * TAU)) * rr) for j in range(seg)])
    v = [q for ring in rings for q in ring]
    f = []
    last = len(rings) if closed else len(rings) - 1
    for i in range(last):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            a2, b2 = ((i + 1) % len(rings)) * seg + j, ((i + 1) % len(rings)) * seg + (j + 1) % seg
            f.append([a, b, b2, a2])
    if not closed:
        f.append(list(range(seg))[::-1])
        f.append([(len(rings) - 1) * seg + j for j in range(seg)])
    return v, f


def orient(vf, want):
    """把每個面翻成朝 want 的方向（單面的薄片才看得到）。"""
    v, f = vf
    out = []
    for face in f:
        a, b, cc = (Vector(v[i]) for i in face[:3])
        out.append(face if (b - a).cross(cc - a).dot(want) >= 0 else face[::-1])
    return v, out


def arc_pts(cx, cy, r, a0, a1, seg):
    return [(cx + math.cos(a0 + (a1 - a0) * i / seg) * r, cy + math.sin(a0 + (a1 - a0) * i / seg) * r) for i in range(seg + 1)]


# ---------- 量體（抹灰牆） ----------
class Volume:
    """一個量體：牆體實心、垂直轉角磨圓；窗、門先記下洞口，finish() 時一次挖掉再把牆面切細。"""

    def __init__(self, key, w, h, d, pos, color, gable, round_r, grid, below):
        self.key, self.w, self.h, self.d, self.pos, self.color = key, w, h, d, Vector(pos), color
        self.gable, self.r, self.grid, self.below = gable, round_r, grid, below
        self.cuts = []
        self.top = self.pos.y + h
        self.base = self.pos.y   # 地面（牆腳髒污從這裡算）

    def face(self, side):
        """side 0 正面（+z）、1 右（+x）、2 後、3 左。"""
        out = self.d / 2 if side % 2 == 0 else self.w / 2
        half = self.w / 2 if side % 2 == 0 else self.d / 2
        return Facade(side * math.pi / 2, out, self.pos, half, self)

    def solid(self):
        w, h, d = self.w, self.h, self.d
        x, z = w / 2, d / 2
        if self.gable:
            rise, along_x = self.gable
            if along_x:   # 屋脊沿 x：山牆在左右兩面
                prof = [(-z, 0), (z, 0), (z, h), (0, h + rise), (-z, h)]
                v = [(xx, y, zz) for xx in (-x, x) for zz, y in prof]
                n = len(prof)
                f = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n))[::-1], list(range(n, 2 * n))]
            else:
                prof = [(-x, 0), (x, 0), (x, h), (0, h + rise), (-x, h)]
                v = [(xx, y, zz) for zz in (-z, z) for xx, y in prof]
                n = len(prof)
                f = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n))[::-1], list(range(n, 2 * n))]
        else:
            v, f = cuboid(-x, x, 0, h, -z, z)
        # 往地下多做一截，蓋在山坡上才不會露出縫
        v = [(p[0], p[1] - self.below if p[1] < 1e-6 else p[1], p[2]) for p in v]
        return [Vector(p) + self.pos for p in v], f


def volume(key, w, h, d, pos=(0, 0, 0), color=0xf4efe4, gable=None, round_r=0.7, grid=(4.6, 3.8), below=12.0, fine_sides=(0, 1, 3)):
    """抹灰量體（pos 是底面中心＝地面）。gable=(屋脊高, 屋脊沿 x) 時山牆一起做。
    grid 是牆面切細的間距（水平、垂直），雨痕與髒污才烘得進去；below 是埋進地下的深度；
    fine_sides 是哪幾面要切細（背面通常看不到，不切省面數）。"""
    v = Volume(key, w, h, d, pos, color, gable, round_r, grid, below)
    v.fine_sides = fine_sides
    S.volumes.append(v)
    return v


def cut(facade, pts, depth=7.0, front=1.5):
    """在量體上記一個洞口（本地外形 pts，往牆裡挖 depth）。"""
    vol = facade.volume
    if vol is None or S.low:
        return
    vol.cuts.append([facade.at(x, y, z) for z in (front, -depth) for x, y in pts])


def _bm_from(verts, faces):
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in verts]
    for f in faces:
        try:
            bm.faces.new([vs[i] for i in f])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _object(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _side_of(n):
    """面的法線屬於哪一面牆（0 前、1 右、2 後、3 左、-1 頂或底）。"""
    if abs(n.y) > 0.7:
        return -1
    if abs(n.z) >= abs(n.x):
        return 0 if n.z > 0 else 2
    return 1 if n.x > 0 else 3


def finish_volumes():
    """把每個量體挖洞、磨圓轉角、切細牆面，變成零件。"""
    for vol in S.volumes:
        verts, faces = vol.solid()
        bm = _bm_from(verts, faces)
        if vol.r > 0 and not S.low:
            vert_edges = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).normalized().y) > 0.99]
            bmesh.ops.bevel(bm, geom=vert_edges, offset=vol.r, offset_type="OFFSET", segments=3, profile=0.5, affect="EDGES", clamp_overlap=True)
        ob = _object("wall", bm)
        bm.free()
        if vol.cuts and not S.low:
            n = len(vol.cuts[0]) // 2
            cv, cf = [], []
            for pts in vol.cuts:
                n = len(pts) // 2
                base = len(cv)
                cv.extend(pts)
                cf.extend([[base + i, base + (i + 1) % n, base + n + (i + 1) % n, base + n + i] for i in range(n)])
                cf.append([base + i for i in range(n)][::-1])
                cf.append([base + n + i for i in range(n)])
            tb = _bm_from(cv, cf)
            tool = _object("cut", tb)
            tb.free()
            c.apply_boolean(ob, tool, "DIFFERENCE")
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        # 看不到的底面不做
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -0.95 and f.calc_center_median().y < vol.base - vol.below + 0.5], context="FACES")
        if not S.low:
            gx, gy = vol.grid
            lo = vol.pos - Vector((vol.w / 2 + 1, 0, vol.d / 2 + 1))
            for axis, step, size in (((1, 0, 0), gx, vol.w + 2), ((0, 0, 1), gx, vol.d + 2), ((0, 1, 0), gy, vol.h + (vol.gable[0] if vol.gable else 0))):
                k = 0 if axis[1] else 1
                while k * step < size:
                    co = lo + Vector(axis) * (k * step) if axis[1] == 0 else Vector((0, vol.base + k * step, 0))
                    faces = [fc for fc in bm.faces if _side_of(fc.normal) in vol.fine_sides]
                    geom = list({v for fc in faces for v in fc.verts}) + list({e for fc in faces for e in fc.edges}) + faces
                    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=Vector(axis))
                    k += 1
        bm.verts.index_update()
        verts = [tuple(v.co) for v in bm.verts]
        faces = [[v.index for v in f.verts] for f in bm.faces]
        bm.free()
        bpy.data.objects.remove(ob)
        emit(vol.key, vol.color, (verts, faces), None, sharp=30, weather=vol)
    S.volumes.clear()


# ---------- 窗 ----------
WIN_STYLES = ("curtains", "curtain-left", "sheer", "blind", "blind-low", "blind-high", "dark")


def window(f, x, y, w, h, arch="round", frame=0xf2efe6, sash=None, surround=True, sill=True, behind=None, lit=False,
           shutter=None, shutter_color=0x3f7f93, panes=(2, 3), seed=1, reveal=7.0, set_back=1.6, curtain=None, detail=True):
    """一扇窗。

    arch：round 半圓拱、segment 弧拱、flat 平頂；frame／sash：外框與窗扇顏色（窗扇可以跟外框不同）；
    surround：外圍一圈平滑的抹灰拱邊（吃輔色）；sill：有洩水斜度與滴水的窗台；
    behind：窗後是什麼（WIN_STYLES 之一，None 就依 seed 挑）；lit：夜裡會亮；
    shutter：None、'open'（全開貼牆）、'half'（半開）、'closed'；panes：每扇窗扇的窗櫺格數（橫、直）；
    detail=False 給背面這種看不清楚的窗：只有外框、一道中梃、玻璃與暗的室內。
    """
    rnd = random.Random(seed * 7919 + 13)
    sash = sash if sash is not None else frame
    pts = outline(w, h, arch)
    spring = h - (w / 2 if arch == "round" else 0)
    behind = behind or WIN_STYLES[rnd.randrange(len(WIN_STYLES))]
    if S.low:
        _window_low(f, x, y, w, h, arch, pts, frame, surround, sill, shutter, shutter_color, lit, detail)
        return
    move = lambda vf, dx=x, dy=y: ([(p[0] + dx, p[1] + dy, p[2]) for p in vf[0]], vf[1])
    cut(f, [(px + x, py + y) for px, py in pts], reveal)
    # 外圍抹灰拱邊：微微凸出、邊緣倒圓
    if surround:
        sec = [(0.0, -0.05), (1.5, -0.05), (1.5, 0.22), (0.15, 0.42)]
        emit("wall^", 0xf6f2ea, move(sweep(pts, sec)), f, sharp=50, weather=f.volume)
    z0 = -set_back
    # 外框：在窗洞側壁裡面，斷面有倒角
    sec = [(0.05, z0 - 0.9), (0.05, z0 + 0.45), (-0.95, z0 + 0.45)]
    emit("paint", frame, move(sweep(pts, sec)), f, sharp=50)
    if not detail:
        emit("paint", sash, move(cuboid(-0.2, 0.2, 0.9, h - 0.9, z0 - 0.6, z0 + 0.1)), f)
        emit("pane", 0x2b3a44, move(fill(offset_outline(pts, -0.9), z0 - 0.3)), f, solid=False)
        emit("room", 0x201d1a, move(fill(offset_outline(pts, 0.3), -(reveal - 0.2))), f, solid=False)
        if sill:
            emit("ashlar", 0xe8e1d2, move(cuboid(-w / 2 - 1.2, w / 2 + 1.2, -0.9, 0.0, z0, 1.8, skip=("back", "bottom"))), f)
        return
    if arch != "flat":
        # 拱窗：窗扇在起拱線以下，上面是固定的扇形窗
        bar_y = spring - 0.2
        emit("paint", frame, move(cuboid(-w / 2 + 0.6, w / 2 - 0.6, bar_y - 0.35, bar_y + 0.35, z0 - 0.75, z0 + 0.3)), f)
        for i in (1, 2):
            a = math.pi * i / 3
            r0, r1 = 0.4, w / 2 - 0.9
            p0 = (math.cos(a) * r0, bar_y + 0.35 + math.sin(a) * r0)
            p1 = (math.cos(a) * r1, bar_y + 0.35 + math.sin(a) * r1)
            d = Vector((p1[0] - p0[0], p1[1] - p0[1]))
            seg = cuboid(-0.13, 0.13, 0, d.length, z0 - 0.55, z0 - 0.15)
            m = Matrix.Rotation(math.atan2(-d.x, d.y), 3, "Z")
            emit("paint", sash, move(transform(seg, m, (p0[0], p0[1], 0))), f)
        emit("paint", sash, move(sweep(arc_pts(0, bar_y + 0.35, 0.55, 0, math.pi, 8), [(0, z0 - 0.6), (0.18, z0 - 0.35), (0, z0 - 0.1)], closed=False)), f)
        sash_top = bar_y - 0.35
    else:
        sash_top = h - 0.95
    # 兩扇窗扇（各自一圈框，比外框淺一點、往外一點，層次才看得出來）
    lw = (w - 1.9) / 2
    lh = sash_top - 0.95
    ajar = rnd.random() < 0.25
    for k in (-1, 1):
        cx = k * (lw / 2 + 0.02)
        rect = [(cx - lw / 2, 0.95), (cx + lw / 2, 0.95), (cx + lw / 2, 0.95 + lh), (cx - lw / 2, 0.95 + lh)]
        sec = [(0.0, z0 - 0.65), (0.0, z0 + 0.05), (-0.6, z0 + 0.05)]
        leaf = sweep(rect, sec)
        if ajar and k == 1:   # 有一扇微微推開
            hinge = Vector((cx + lw / 2, 0, z0))
            m = Matrix.Rotation(-0.5, 3, "Y")
            leaf = ([tuple(m @ (Vector(p) - hinge) + hinge) for p in leaf[0]], leaf[1])
        emit("paint", sash, move(leaf), f, sharp=50)
        # 窗櫺
        cols, rows = panes
        mx = [(cx - lw / 2 + 0.6 + (lw - 1.2) * i / cols) for i in range(1, cols)]
        my = [(0.95 + 0.6 + (lh - 1.2) * j / rows) for j in range(1, rows)]
        bars = [cuboid(xx - 0.11, xx + 0.11, 1.5, 0.95 + lh - 0.55, z0 - 0.45, z0 - 0.2, skip=("back", "top", "bottom")) for xx in mx]
        bars += [cuboid(cx - lw / 2 + 0.55, cx + lw / 2 - 0.55, yy - 0.11, yy + 0.11, z0 - 0.45, z0 - 0.2, skip=("back", "left", "right")) for yy in my]
        if ajar and k == 1:
            bars = [([tuple(m @ (Vector(p) - hinge) + hinge) for p in b[0]], b[1]) for b in bars]
        if bars:
            emit("paint", sash, move(merge(*bars)), f)
        if not (ajar and k == 1):
            emit("pane", 0x2b3a44, move(fill([(cx - lw / 2 + 0.55, 1.5), (cx + lw / 2 - 0.55, 1.5), (cx + lw / 2 - 0.55, 0.4 + lh), (cx - lw / 2 + 0.55, 0.4 + lh)], z0 - 0.35)), f, solid=False)
    if arch != "flat":
        # 扇形窗的玻璃：起拱線上的半圓
        emit("pane", 0x2b3a44, move(fill(arc_pts(0, sash_top + 0.7, w / 2 - 0.95, 0, math.pi, ARC), z0 - 0.35)), f, solid=False)
    if sill:
        _sill(f, x, y, w, z0, move)
    # 窗後面：暗的室內、窗簾或捲簾
    _behind(f, x, y, w, h, arch, pts, z0, behind, lit, rnd, curtain, back=-(reveal - 0.2))
    if shutter:
        shutters(f, x, y, w, spring if arch == "flat" else spring, shutter, shutter_color, seed)


def _sill(f, x, y, w, z0, move):
    """窗台：上面往外斜（洩水）、前緣圓、底下一道滴水槽；順便記下來，烘焙時在下面畫水漬。"""
    sw = w + 2.6
    sec2 = [(z0 - 0.5, 0.95), (1.9, 0.0), (2.15, -0.15), (2.15, -0.75), (1.95, -0.9), (1.45, -0.9), (1.45, -0.62), (1.2, -0.62), (1.2, -0.9), (-0.3, -0.9)]
    v = [(-sw / 2, yy, zz) for zz, yy in sec2] + [(sw / 2, yy, zz) for zz, yy in sec2]
    n = len(sec2)
    fs = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n)), list(range(n, 2 * n))[::-1]]
    emit("ashlar", 0xe8e1d2, move((v, fs)), f, sharp=35)
    S.sills.append((f.at(x, y - 0.9), sw / 2, f.normal))


def _behind(f, x, y, w, h, arch, pts, z0, style, lit, rnd, curtain, back=-6.8):
    move = lambda vf: ([(p[0] + x, p[1] + y, p[2]) for p in vf[0]], vf[1])
    dark = mix(0x1c1a18, 0x3a3128, rnd.random() * 0.6)
    emit("roomlit" if lit else "room", dark, move(fill(offset_outline(pts, 0.3), back)), f, solid=False)
    # 室內一兩件模糊的家具剪影（櫃子、燈），玻璃後面才不會是一整片平的
    if rnd.random() < 0.6:
        cx = rnd.uniform(-w / 3, w / 3)
        emit("room", shade(dark, 1.6), move(cuboid(cx - 1.6, cx + 1.6, -1, rnd.uniform(4, 8), back + 0.3, back + 1.6)), f)
    cloth = curtain or rnd.choice([0xefe6d4, 0xe8dcc6, 0xd9c9a8, 0xc8d6d8, 0xb04a3a, 0xe9e2d6])
    top = h - (w / 2 if arch == "round" else 0) + (w / 4 if arch == "round" else 0) - 0.6
    zc = z0 - 0.9
    if style in ("curtains", "curtain-left", "sheer"):
        sides = (-1, 1) if style != "curtain-left" else (-1,)
        for k in sides:
            span = w * (0.48 if style == "sheer" else rnd.uniform(0.22, 0.34))
            folds = 5 if style == "sheer" else 4
            cols = folds * 2
            rows = 4
            verts, faces = [], []
            for j in range(rows + 1):
                t = j / rows
                yy = 0.5 + (top - 0.5) * t
                # 綁起來的地方收窄，下擺又散開
                tie = 1 - 0.45 * math.exp(-((t - 0.35) / 0.12) ** 2) if style != "sheer" else 1.0
                for i in range(cols + 1):
                    u = i / cols
                    edge = k * (w / 2 - 0.9)
                    xx = edge - k * span * u * tie
                    zz = zc - 0.35 * math.sin(u * folds * TAU) * (0.6 + 0.4 * t) - 0.1 * rnd.random()
                    verts.append((xx, yy, zz))
            for j in range(rows):
                for i in range(cols):
                    a = j * (cols + 1) + i
                    faces.append([a, a + 1, a + cols + 2, a + cols + 1])
            emit("cloth/double", cloth if style != "sheer" else 0xf2eee6, move((verts, faces)), f, solid=False, sharp=80)
    elif style.startswith("blind"):
        drop = {"blind": 0.5, "blind-low": 0.82, "blind-high": 0.25}[style] + rnd.uniform(-0.08, 0.08)
        bottom = top - (top - 0.6) * drop
        slats = []
        n = max(3, int((top - bottom) / 0.55))
        for j in range(n):
            y0 = top - (j + 1) * (top - bottom) / n
            slats.append([(-w / 2 + 1.0, y0, zc + 0.15), (w / 2 - 1.0, y0, zc + 0.15), (w / 2 - 1.0, y0 + (top - bottom) / n, zc - 0.12), (-w / 2 + 1.0, y0 + (top - bottom) / n, zc - 0.12)])
        verts = [p for s in slats for p in s]
        faces = [[i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 3] for i in range(len(slats))]
        color = rnd.choice([0x8a5a36, 0x9c6a40, 0x6f4a2e, 0xd8cdb8])
        emit("timber", color, move((verts, faces)), f, solid=False)
        emit("timber", shade(color, 0.8), move(cuboid(-w / 2 + 1.0, w / 2 - 1.0, bottom - 0.4, bottom, zc - 0.25, zc + 0.25)), f)


def _window_low(f, x, y, w, h, arch, pts, frame, surround, sill, shutter, shutter_color, lit, detail=True):
    """-low 版的窗：一圈拱邊（或窗框色）、一片暗玻璃、窗台、百葉都是薄片，位置和精緻版一樣。"""
    move = lambda vf: ([(p[0] + x, p[1] + y, p[2]) for p in vf[0]], vf[1])
    if surround:
        emit("wall^", 0xf6f2ea, move(fill(offset_outline(pts, 1.5), 0.12)), f, solid=False)
    elif detail:
        emit("paint", frame, move(fill(offset_outline(pts, 0.3), 0.12)), f, solid=False)
    emit("roomlit" if lit else "glaze", 0x34444e, move(fill(offset_outline(pts, -0.7), 0.26)), f, solid=False)
    if sill and detail:
        emit("ashlar", 0xe8e1d2, move(cuboid(-w / 2 - 1.3, w / 2 + 1.3, -0.9, 0.0, 0, 2.0, skip=("back", "bottom", "left", "right"))), f)
    if shutter:
        spring = h - (w / 2 if arch == "round" else 0)
        for k in (-1, 1):
            if shutter == "closed":
                x0, x1, z = k * w / 2, 0, 0.5
            elif shutter == "half":
                x0, x1, z = k * w / 2, k * (w / 2 + w * 0.32), 1.6
            else:
                x0, x1, z = k * (w / 2 + 0.6), k * (w / 2 + 0.6 + w / 2), 0.4
            emit("paint", shutter_color, move(cuboid(min(x0, x1), max(x0, x1), 0, spring, z - 0.3, z, skip=("back", "bottom", "top"))), f)


def shutters(f, x, y, w, h, state="open", color=0x3f7f93, seed=1):
    """兩扇百葉：斜葉片、外框、中橫檔、鉸鍊、扣件。state：open 全開貼牆、half 半開、closed 關上。"""
    rnd = random.Random(seed * 31 + 5)
    lw = w / 2 + 0.25
    for k in (-1, 1):
        parts = []
        st = 0.55
        parts.append(bevel_box(st, h, 0.5, 0.1, (st / 2, 0, 0)))
        parts.append(bevel_box(st, h, 0.5, 0.1, (lw - st / 2, 0, 0)))
        for yy in (0.0, h / 2 - 0.35, h - 0.7):
            parts.append(cuboid(st, lw - st, yy, yy + 0.7, -0.22, 0.22, skip=("left", "right")))
        # 斜葉片：每片繞自己的長軸轉 40 度
        step = 0.8
        for y0, y1 in ((0.7, h / 2 - 0.35), (h / 2 + 0.35, h - 0.7)):
            n = max(2, int((y1 - y0) / step))
            for j in range(n):
                yy = y0 + (j + 0.5) * (y1 - y0) / n
                slat = ([(st, 0.0, -0.38), (lw - st, 0.0, -0.38), (lw - st, 0.0, 0.38), (st, 0.0, 0.38), (st, -0.1, 0.38), (lw - st, -0.1, 0.38), (lw - st, -0.1, -0.38), (st, -0.1, -0.38)], [[0, 3, 2, 1], [4, 7, 6, 5]])
                m = Matrix.Rotation(0.7, 3, "X")
                parts.append(transform(slat, m, (0, yy, 0)))
        leaf = merge(*parts)
        # 鉸鍊在外側邊（x = 0 是鉸鍊那一邊）
        hinge_x = x + k * (w / 2 + 0.25)
        if state == "closed":
            ang = 0.0
        elif state == "half":
            ang = rnd.uniform(1.6, 2.1)
        else:
            ang = math.pi - 0.06
        # 本地葉片：x 從鉸鍊往窗中心（-k 方向）；轉 ang 之後往外打開
        m = Matrix.Rotation(k * ang, 3, "Y") @ Matrix.Diagonal((-k, 1, 1))
        z_off = 0.7
        verts = [tuple(m @ Vector(p) + Vector((hinge_x, y, z_off))) for p in leaf[0]]
        faces = leaf[1]
        if k > 0:
            faces = [fc[::-1] for fc in faces]
        emit("paint", color, (verts, faces), f, sharp=45, jitter=0.04, solid=False)
        # 鉸鍊與牆上的扣件
        for yy in (1.2, h - 1.6):
            emit("iron", 0x2a2c2e, tube([(hinge_x, y + yy, 0.2), (hinge_x, y + yy + 1.0, 0.2)], 0.22, 6), f)
        if state == "open":
            sx = hinge_x + k * (lw + 0.4)
            emit("iron", 0x2a2c2e, tube([(sx, y + h / 2, 0.05), (sx, y + h / 2, 0.8), (sx - k * 0.5, y + h / 2 + 0.3, 0.9)], 0.15, 6), f)


def door(f, x, y, w, h, arch="round", color=0x2f5a3e, frame=0xf2efe6, glazed=True, surround=True, steps=1, seed=3, lit=False, recess=0.0):
    """雙開木門：門框、每扇門有外框、下半凸起的門板、上半玻璃格、鉸鍊、門把；拱門上面有扇形窗。
    recess 是門往牆裡退多少（門斗、入口門廊）。"""
    rnd = random.Random(seed)
    pts = outline(w, h, arch)
    spring = h - (w / 2 if arch == "round" else 0)
    move = lambda vf: ([(p[0] + x, p[1] + y, p[2]) for p in vf[0]], vf[1])
    if S.low:
        if surround:
            emit("wall^", 0xf6f2ea, move(fill(offset_outline(pts, 1.5), 0.12)), f, solid=False)
        emit("timber", color, move(fill(offset_outline(pts, -0.1), 0.25)), f, solid=False)
        if steps:
            emit("ashlar", 0xd8d0c0, move(cuboid(-w / 2 - 2, w / 2 + 2, -1.0, 0.0, 0, 3.0, skip=("back", "bottom"))), f)
        return
    z0 = -1.9 - recess
    cut(f, [(px + x, py + y - 0.01) for px, py in pts], 4.5 + recess)
    if surround:
        sec = [(0.0, -0.05), (1.6, -0.05), (1.6, 0.24), (0.15, 0.45)]
        emit("wall^", 0xf6f2ea, move(sweep(pts, sec)), f, sharp=50, weather=f.volume)
    sec = [(0.05, z0 - 0.9), (0.05, z0 + 0.45), (-0.9, z0 + 0.45)]
    emit("paint", frame, move(sweep(pts, sec)), f, sharp=50)
    top = spring - 0.2 if arch != "flat" else h - 0.9
    lw = (w - 1.8) / 2
    for k in (-1, 1):
        cx = k * (lw / 2 + 0.02)
        x0, x1 = cx - lw / 2, cx + lw / 2
        parts = [
            bevel_box(0.9, top, 0.6, 0, (x0 + 0.45, 0, z0)), bevel_box(0.9, top, 0.6, 0, (x1 - 0.45, 0, z0)),
            bevel_box(lw - 1.8, 1.4, 0.55, 0, (cx, 0, z0)), bevel_box(lw - 1.8, 0.8, 0.55, 0, (cx, top * 0.42, z0)),
            bevel_box(lw - 1.8, 0.8, 0.55, 0, (cx, top - 0.8, z0)),
            bevel_box(lw - 2.6, top * 0.42 - 2.2, 0.35, 0.25, (cx, 1.8, z0 + 0.05)),   # 凸起的門板
        ]
        emit("paint", color, merge(*[move(p) for p in parts]), f, sharp=45)
        gy0, gy1 = top * 0.42 + 0.8, top - 0.8
        if glazed:
            emit("pane", 0x26343c, move(fill([(x0 + 0.9, gy0), (x1 - 0.9, gy0), (x1 - 0.9, gy1), (x0 + 0.9, gy1)], z0 - 0.1)), f, solid=False)
            bars = [cuboid(cx - 0.1, cx + 0.1, gy0, gy1, z0 - 0.05, z0 + 0.15, skip=("back", "top", "bottom"))]
            for j in (1, 2) if gy1 - gy0 > 9 else (1,):
                yy = gy0 + (gy1 - gy0) * j / 3
                bars.append(cuboid(x0 + 0.9, x1 - 0.9, yy - 0.1, yy + 0.1, z0 - 0.05, z0 + 0.15))
            emit("paint", color, move(merge(*bars)), f)
            _behind(f, x + cx, y + gy0 - 0.5, lw - 1.8, gy1 - gy0 + 0.5, "flat", outline(lw - 1.8, gy1 - gy0 + 0.5, "flat"), z0, "sheer" if rnd.random() < 0.5 else "dark", lit, rnd, None, back=-4.3 - recess)
        else:
            emit("paint", color, move(bevel_box(lw - 2.6, gy1 - gy0 - 0.4, 0.35, 0.25, (cx, gy0 + 0.2, z0 + 0.05))), f)
        # 鉸鍊、門把
        hx = k * (w / 2 - 0.95)
        for yy in (2.0, top - 2.6):
            emit("iron", 0x1e1f20, move(tube([(hx, yy, z0 + 0.35), (hx, yy + 1.2, z0 + 0.35)], 0.2, 5)), f)
        hx2 = k * 0.5
        emit("iron", 0xb08a3c, move(tube([(hx2, top * 0.45, z0 + 0.35), (hx2, top * 0.45, z0 + 0.9), (hx2 + k * 0.9, top * 0.45 - 0.05, z0 + 0.95)], 0.12, 6)), f)
    if arch != "flat":
        emit("paint", frame, move(cuboid(-w / 2 + 0.5, w / 2 - 0.5, top, top + 0.7, z0 - 0.5, z0 + 0.35)), f)
        if True:
            emit("pane", 0x26343c, move(fill(arc_pts(0, top + 0.7, w / 2 - 0.9, 0, math.pi, ARC), z0 - 0.2)), f, solid=False)
            # 扇形窗的放射窗櫺
            for i in range(1, 6):
                a = math.pi * i / 6
                r1 = w / 2 - 1.0
                seg = cuboid(-0.1, 0.1, 0.6, r1, z0 - 0.15, z0 + 0.1)
                emit("paint", frame, move(transform(seg, Matrix.Rotation(a - math.pi / 2, 3, "Z"), (0, top + 0.7, 0))), f)
            emit("roomlit" if lit else "room", 0x2a241e, move(fill(arc_pts(0, top + 0.7, w / 2, 0, math.pi, ARC), -4.3 - recess)), f, solid=False)
    if steps:
        for i in range(steps):
            emit("ashlar", shade(0xd8d0c0, 1 - i * 0.04), move(bevel_box(w + 4 + i * 2.5, 1.0, 2.6 + i * 2.2, 0.2, (0, -1.0 * (i + 1), 1.0 + i * 1.1))), f, sharp=35)
        emit("ashlar", 0xcfc6b4, move(cuboid(-w / 2, w / 2, -0.05, 0.05, -1.9 - recess, 0.4)), f)


# ---------- 陽台、欄杆 ----------
def balcony_slab(f, x, y, w, depth=5.0, thick=1.4, corbels=3, color=0xe6dfd0, beams=False):
    """懸挑樓板：前緣線腳、底下的托座（或外露的木梁頭）。y 是樓板面高度。"""
    if S.low:
        emit("ashlar", color, cuboid(x - w / 2, x + w / 2, y - thick, y, 0, depth, skip=("back",)), f)
        return
    sec = [(0, y - thick), (depth - 0.3, y - thick), (depth, y - thick + 0.35), (depth, y - 0.3), (depth - 0.25, y), (0, y)]
    v = [(x - w / 2, yy, zz) for zz, yy in sec] + [(x + w / 2, yy, zz) for zz, yy in sec]
    n = len(sec)
    fs = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n)), list(range(n, 2 * n))[::-1]]
    emit("ashlar", color, (v, fs), f, sharp=35)
    if beams:
        n = max(2, int(w / 4))
        for i in range(n):
            bx = x - w / 2 + 1.2 + i * (w - 2.4) / (n - 1)
            emit("timber", 0x6e4a30, bevel_box(1.1, 1.4, depth + 1.2, 0.18, (bx, y - thick - 1.4, (depth + 1.2) / 2 - 0.4)), f, jitter=0.08)
        return
    for i in range(corbels):
        bx = x - w / 2 + 1.5 + i * (w - 3) / max(1, corbels - 1)
        corbel(f, bx, y - thick, min(depth - 0.6, 3.6), 3.8, color)


def corbel(f, x, y, depth, h, color=0xe6dfd0):
    """石托座：側面是 S 形渦卷。"""
    if S.low:
        return
    seg = 6 if S.low else 14
    prof = [(0, 0), (0, -h)]
    for i in range(seg + 1):
        t = i / seg
        prof.append((depth * t, -h + h * (0.25 + 0.75 * (t ** 0.6)) * (1 - 0.15 * math.sin(t * math.pi))))
    prof.append((depth, 0))
    pts = [(zz, yy) for zz, yy in prof]
    v = [(x - 0.8, y + yy, zz) for zz, yy in pts] + [(x + 0.8, y + yy, zz) for zz, yy in pts]
    n = len(pts)
    fs = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n)), list(range(n, 2 * n))[::-1]]
    emit("ashlar", color, (v, fs), f, sharp=40)


def iron_railing(f, x, y, w, depth=5.0, h=9.0, belly=1.2, step=1.15, scrolls=True, side_returns=True):
    """鑄鐵欄杆：扶手、底橫桿、圓直桿；belly 讓直桿中段往外鼓（弧形陽台欄杆），上緣一排小渦卷。"""
    if S.low:
        z = depth - 0.5
        rails = [cuboid(x - w / 2, x + w / 2, y + h - 0.6, y + h, z - 0.3, z + 0.3, skip=("left", "right"))]
        rails += [cuboid(px - 0.25, px + 0.25, y, y + h, z - 0.2, z + 0.2, skip=("bottom", "top", "back")) for px in (x - w / 2 + 0.3, x + w / 2 - 0.3)]
        emit("iron", 0x24272a, merge(*rails), f)
        return
    z = depth - 0.5
    bulge = lambda t: belly * math.sin(math.pi * min(1, max(0, t)))
    top = [(x - w / 2 + 0.3, y + h, z), (x + w / 2 - 0.3, y + h, z)]
    emit("iron", 0x24272a, tube(top, 0.32, 8), f)
    emit("iron", 0x24272a, tube([(x - w / 2 + 0.3, y + 0.8, z), (x + w / 2 - 0.3, y + 0.8, z)], 0.22, 6), f)
    emit("iron", 0x24272a, tube([(x - w / 2 + 0.3, y + h - 1.6, z + 0.0), (x + w / 2 - 0.3, y + h - 1.6, z)], 0.16, 6), f)
    n = max(2, int(w / step))
    bars = []
    for i in range(n + 1):
        bx = x - w / 2 + 0.3 + i * (w - 0.6) / n
        pts = [(bx, y + 0.1 + (h - 0.1) * t, z + bulge(t * 1.15 - 0.05) * 0.6) for t in ((0, 0.3, 0.6, 1.0) if belly else (0, 1.0))]
        bars.append(tube(pts, 0.13, 4))
        if scrolls and i < n and i % 3 == 1:
            r = (w - 0.6) / n / 2
            ring = [(bx + r + math.cos(a) * r * 0.9, y + h - 0.8 + math.sin(a) * r * 0.9, z) for a in [j / 8 * TAU for j in range(8)]]
            bars.append(tube(ring, 0.08, 3, closed=True))
    emit("iron", 0x24272a, merge(*bars), f)
    if side_returns:
        for sx in (x - w / 2 + 0.3, x + w / 2 - 0.3):
            emit("iron", 0x24272a, tube([(sx, y + h, 0.2), (sx, y + h, z)], 0.28, 6), f)
            m = max(2, int(depth / step))
            emit("iron", 0x24272a, merge(*[tube([(sx, y, 0.4 + j * (z - 0.4) / m), (sx, y + h, 0.4 + j * (z - 0.4) / m)], 0.12, 4) for j in range(m)]), f)


def stone_balustrade(f, x, y, w, depth=5.0, h=8.0, color=0xe9e3d6, ends=True):
    """石欄杆：底座、車削的寶瓶柱、壓頂、兩端方墩。"""
    z = depth - 1.0
    if S.low:
        emit("ashlar", color, cuboid(x - w / 2, x + w / 2, y, y + h, z - 0.8, z + 0.8, skip=("bottom",)), f)
        return
    emit("ashlar", color, bevel_box(w, 1.0, 2.0, 0.2, (x, y, z)), f, sharp=35)
    emit("ashlar", color, bevel_box(w + 0.4, 1.1, 2.4, 0.3, (x, y + h - 1.1, z)), f, sharp=35)
    prof = [(0.55, 0), (0.45, 0.3), (0.5, 0.9), (0.85, 2.0), (0.9, 2.8), (0.55, 4.2), (0.38, 4.9), (0.6, 5.3), (0.6, h - 2.1)]
    n = max(3, int((w - 4) / 1.9))
    for i in range(n):
        bx = x - (w - 4) / 2 + (i + 0.5) * (w - 4) / n
        v, fs = lathe(prof, 10, 1.0)
        emit("ashlar", shade(color, 0.97 + 0.06 * _hash(i, 3)), ([(p[0] + bx, p[1] + y, p[2] + z) for p in v], fs), f, sharp=60)
    if ends:
        for sx in (x - w / 2 + 1.0, x + w / 2 - 1.0):
            emit("ashlar", color, bevel_box(2.0, h - 1.1, 2.0, 0.2, (sx, y, z)), f, sharp=35)


# ---------- 屋頂 ----------
def _tile(length, r, taper=0.82, seg=8, head=True):
    """一片筒瓦（本地：沿 +y 往屋脊、x 橫向、z 往上），下端有瓦頭厚度。"""
    th = 0.22
    v, fc = [], []
    rings = []
    for t, k in ((0.0, 1.0), (1.0, taper)):
        rings.append([(math.cos(math.pi * i / seg) * r * k, t * length, math.sin(math.pi * i / seg) * r * k * 0.9) for i in range(seg + 1)])
    rings.append([(math.cos(math.pi * i / seg) * (r - th), 0.0, math.sin(math.pi * i / seg) * (r - th) * 0.9) for i in range(seg + 1)])
    v = [p for ring in rings for p in ring]
    m = seg + 1
    for i in range(seg):
        fc.append([i, i + 1, m + i + 1, m + i])            # 外表面
        if head:
            fc.append([2 * m + i, 2 * m + i + 1, i + 1, i])   # 瓦頭的厚度
    return v, fc


def tile_field(eave_a, eave_b, top_a, top_b, color=TILE_NEUTRAL, pitch=2.7, course=5.6, r=1.15, seed=1, deck=True,
               heads=True, mortar_heads=True, deck_only=False):
    """一片屋面：底下的屋面板（貼陶瓦照片）＋一片片筒瓦（色差、錯位），瓦頭在簷口排成一列。

    eave_a→eave_b 是簷口線、top_a／top_b 是兩側邊爬到頂的點（四坡頂的三角面兩個 top 相同）。
    """
    rnd = random.Random(seed)
    ea, eb, ta, tb = Vector(eave_a), Vector(eave_b), Vector(top_a), Vector(top_b)
    u = (eb - ea)
    L = u.length
    u.normalize()
    mid_e = (ea + eb) / 2
    mid_t = (ta + tb) / 2
    vdir = (mid_t - mid_e)
    vdir -= u * vdir.dot(u)
    H = vdir.length
    vdir.normalize()
    nrm = u.cross(vdir)
    if nrm.y < 0:
        nrm = -nrm
    # 屋面在本地 (s, t) 座標的左右邊界
    sa = (ta - ea).dot(u)
    sb = (tb - ea).dot(u)
    left = lambda t: sa * t / H
    right = lambda t: L + (sb - L) * t / H
    if deck:
        th = 0.9
        dv = [ea, eb, tb, ta]
        dvb = [p - nrm * th for p in dv]
        verts = [tuple(p) for p in dv + dvb]
        faces = [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [3, 7, 4, 0]]
        if (ta - tb).length > 0.1:
            faces.append([2, 6, 7, 3])
        emit("roof", color, (verts, faces), None, sharp=30, ao=0.5)
    if S.low or deck_only:
        return
    cols = int(L / pitch) + 1
    for i in range(cols):
        s = (i + 0.5) * pitch + rnd.uniform(-0.08, 0.08)
        if s > L:
            break
        # 這一列能鋪多高：碰到左右斜邊就停
        tmax = H
        if sa > 0.01:
            tmax = min(tmax, s * H / sa)
        if L - sb > 0.01:
            tmax = min(tmax, (L - s) * H / (L - sb))
        if tmax < course * 0.6:
            continue
        t = -0.6
        j = 0
        while t < tmax - 0.4:
            ln = min(course + 0.6, tmax - t + 0.2)
            k = rnd.uniform(0.82, 1.12) * (1.0 if (i + j) % 7 else 0.85)
            col = shade(mix(color, rnd.choice(TILE_TONES), rnd.uniform(0.2, 0.85)), k)
            if rnd.random() < 0.05:
                col = mix(col, 0x8a8a78, 0.35)   # 長了一點苔
            tv, tf = _tile(ln, r * rnd.uniform(0.95, 1.04), seg=6, head=heads and j == 0)
            tw = rnd.uniform(-0.03, 0.03)
            m = Matrix.Rotation(tw, 3, "Z")
            o = ea + u * s + vdir * t + nrm * (0.05 + 0.04 * (j % 2))
            basis = Matrix((u, vdir, nrm)).transposed()
            verts = [tuple(o + basis @ (m @ Vector(p))) for p in tv]
            emit("roof", col, (verts, tf), None, sharp=70, solid=False, ao=0.4)
            if j == 0 and mortar_heads:
                # 簷口的瓦頭用白灰封口
                hv, hf = fill(arc_pts(0, 0, r * 0.78, 0, math.pi, 8), 0)
                verts = [tuple(o + basis @ Vector((p[0], 0.05, p[1] * 0.9))) for p in hv]
                emit("ashlar", 0xeee6d6, (verts, hf), None, solid=False)
            t += course
            j += 1


def ridge(a, b, color=TILE_NEUTRAL, r=1.35, piece=4.0, seed=2):
    """屋脊：白灰墊底、一節節的脊瓦。"""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    if L < 0.5:
        return
    d.normalize()
    rnd = random.Random(seed)
    side = d.cross(UP)
    if side.length < 0.1:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d)
    if up.y < 0:
        up = -up
    if S.low:
        emit("roof", shade(color, 0.85), tube([a + up * 0.6, b + up * 0.6], r, 4), None)
        return
    emit("ashlar", 0xe8e0d0, tube([a, b], r * 0.85, 6), None, sharp=60)
    n = max(1, int(L / piece))
    for i in range(n):
        p = a + d * (i * L / n)
        q = a + d * ((i + 1) * L / n + 0.4)
        col = shade(color, rnd.uniform(0.82, 1.05))
        emit("roof", col, tube([p + up * 0.55, q + up * 0.55], lambda t: r * (1.08 - 0.12 * t), 8), None, sharp=70, ao=0.5)


def eave_trim(a, b, out, color=0xe9e3d6, gutter=True, soffit=0.0, down=None):
    """簷口：外伸的封簷板、底下的簷口底板、半圓天溝；down=[(x, z)...] 在這些位置接落水管到地面。"""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    o = Vector(out).normalized()
    if S.low:
        emit("ashlar", color, tube([a - UP * 0.6, b - UP * 0.6], 0.7, 4), None)
        return
    # 封簷板
    fv = [a - UP * 1.6, b - UP * 1.6, b, a]
    fv2 = [p - o * 0.5 for p in fv]
    verts = [tuple(p) for p in fv + fv2]
    emit("ashlar", color, (verts, [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [3, 2, 6, 7]]), None, sharp=30)
    if soffit > 0:
        sv = [a - UP * 1.5 - o * 0.4, b - UP * 1.5 - o * 0.4, b - UP * 1.5 - o * soffit, a - UP * 1.5 - o * soffit]
        emit("timber", 0x9a7a58, orient(([tuple(p) for p in sv], [[0, 1, 2, 3]]), -UP), None, solid=False)
    if gutter:
        emit("paint", 0x8f9496, tube([a - d * 0.2 + o * 0.8 - UP * 0.4, b + d * 0.2 + o * 0.8 - UP * 0.4], 0.6, 10), None, sharp=80)
        for t in (down or []):
            p = a + (b - a) * t + o * 0.8
            ground = 0.0
            pts = [p - UP * 0.8, p - UP * 2.2 - o * 0.4, p - UP * 3.4 - o * 1.4, Vector((p.x, ground + 1.0, p.z)) - o * 1.4]
            pts.append(pts[-1] + o * 0.8 - UP * 0.8)
            emit("paint", 0x8f9496, tube([tuple(q) for q in pts], 0.42, 8), None, sharp=60)
            for k in range(1, 5):
                y = pts[2].y - (pts[2].y - ground) * k / 5
                q = Vector((pts[2].x, y, pts[2].z))
                emit("iron", 0x55585a, cuboid(-0.5, 0.5, -0.15, 0.15, -0.6, 0.0) if False else tube([q - o * 0.55 - d * 0.5, q - o * 0.55 + d * 0.5], 0.12, 4), None)


def hip_roof(vol, rise, over=4.0, color=TILE_NEUTRAL, seed=5, down=(0.06,), bare_back=True):
    """四坡頂：四片屋面、斜脊與正脊、簷口與天溝、角落一支落水管。
    bare_back：背面那片只做屋面板（照片材質本身就是瓦），不鋪一片片筒瓦，省面數。"""
    w, d = vol.w + 2 * over, vol.d + 2 * over
    y = vol.top + 0.6
    cx, cz = vol.pos.x, vol.pos.z
    slope = rise / (min(vol.w, vol.d) / 2)
    y0 = y - slope * over
    if w >= d:
        rl = w - d
        top = [Vector((cx - rl / 2, y0 + slope * d / 2, cz)), Vector((cx + rl / 2, y0 + slope * d / 2, cz))]
    else:
        rl = d - w
        top = [Vector((cx, y0 + slope * w / 2, cz + rl / 2)), Vector((cx, y0 + slope * w / 2, cz - rl / 2))]
    E = [Vector((cx - w / 2, y0, cz + d / 2)), Vector((cx + w / 2, y0, cz + d / 2)), Vector((cx + w / 2, y0, cz - d / 2)), Vector((cx - w / 2, y0, cz - d / 2))]
    if w >= d:
        T = [top[0], top[1], top[1], top[0]]
        faces = [(E[0], E[1], top[0], top[1]), (E[1], E[2], top[1], top[1]), (E[2], E[3], top[1], top[0]), (E[3], E[0], top[0], top[0])]
    else:
        faces = [(E[0], E[1], top[0], top[0]), (E[1], E[2], top[0], top[1]), (E[2], E[3], top[1], top[1]), (E[3], E[0], top[1], top[0])]
    for i, (a, b, ta, tb) in enumerate(faces):
        tile_field(a, b, ta, tb, color, seed=seed + i, deck_only=bare_back and i == 2)
        mid = (a + b) / 2
        out = Vector((mid.x - cx, 0, mid.z - cz))
        eave_trim(a + UP * 0.2, b + UP * 0.2, out, soffit=over - 0.6, gutter=True, down=down if i == 0 else None)
    ridge(top[0], top[1], shade(color, 0.9), seed=seed)
    for i in range(4):
        ridge(E[i] + UP * 0.6, top[0] if (w >= d and i in (0, 3)) or (w < d and i in (0, 1)) else top[1], shade(color, 0.9), seed=seed + 10 + i)
    # 屋簷底下的封板（看得到的那一面）
    if not S.low:
        verts = [tuple(p - UP * 1.2) for p in E] + [(cx - vol.w / 2, y - 0.8, cz + vol.d / 2), (cx + vol.w / 2, y - 0.8, cz + vol.d / 2), (cx + vol.w / 2, y - 0.8, cz - vol.d / 2), (cx - vol.w / 2, y - 0.8, cz - vol.d / 2)]
        emit("timber", 0xb8a888, orient((verts, [[i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i] for i in range(4)]), -UP), None, solid=False)


def gable_roof(vol, over=4.0, rake=2.5, color=TILE_NEUTRAL, seed=7, down=(0.05,), barge=True):
    """人字頂（量體要用 gable=(屋脊高, 沿 x) 建，山牆才會一起做）：兩片屋面、正脊、山牆邊的瓦、簷口天溝。"""
    rise, along_x = vol.gable
    cx, cz = vol.pos.x, vol.pos.z
    y = vol.top + 0.6
    half_span = (vol.d if along_x else vol.w) / 2
    length = (vol.w if along_x else vol.d) + 2 * rake
    slope = rise / half_span
    y0 = y - slope * over
    s = half_span + over
    ry = y + rise + 0.3

    def P(a, yy, b):   # a 沿屋脊、b 橫跨
        return Vector((cx + a, yy, cz + b)) if along_x else Vector((cx + b, yy, cz - a))

    for k, i in ((1, 0), (-1, 1)):
        a, b = P(-length / 2 * k, y0, s * k), P(length / 2 * k, y0, s * k)
        ta, tb = P(-length / 2 * k, ry, 0), P(length / 2 * k, ry, 0)
        tile_field(a, b, ta, tb, color, seed=seed + i)
        eave_trim(a + UP * 0.2, b + UP * 0.2, P(0, 0, k) - P(0, 0, 0), soffit=over - 0.6, down=down if k == 1 else None)
        if barge and not S.low:
            for end in (-1, 1):
                p0 = P(end * length / 2, y0 + 0.9, s * k)
                p1 = P(end * length / 2, ry + 0.9, 0)
                emit("roof", shade(color, 0.92), tube([p0, p1], 0.95, 10), None, sharp=70)
                # 山牆頂的封簷線腳
                emit("ashlar", 0xe9e3d6, tube([p0 - UP * 1.3, p1 - UP * 1.3], 0.7, 6), None, sharp=50)
    ridge(P(-length / 2, ry, 0), P(length / 2, ry, 0), shade(color, 0.9), seed=seed)


def parapet(vol, h=5.0, color=0xf4efe4, coping=0xe9e3d6, key="wall*"):
    """平屋頂的女兒牆與壓頂，加上屋頂地坪。"""
    x0, x1 = vol.pos.x - vol.w / 2, vol.pos.x + vol.w / 2
    z0, z1 = vol.pos.z - vol.d / 2, vol.pos.z + vol.d / 2
    y = vol.top
    t = 1.4
    if S.low:
        emit(key, color, cuboid(x0, x1, y, y + h + 0.9, z0, z1, skip=("bottom",)), None)
        return
    for a in ((x0, x1, z1 - t, z1), (x0, x1, z0, z0 + t), (x0, x0 + t, z0, z1), (x1 - t, x1, z0, z1)):
        emit(key, color, bevel_box(a[1] - a[0], h, a[3] - a[2], 0.3, ((a[0] + a[1]) / 2, y, (a[2] + a[3]) / 2)), None, weather=vol)
    sec_w = 2.6
    for a in ((x0 - 0.5, x1 + 0.5, z1 - sec_w + 0.5, z1 + 0.5), (x0 - 0.5, x1 + 0.5, z0 - 0.5, z0 + sec_w - 0.5), (x0 - 0.5, x0 + sec_w - 0.5, z0, z1), (x1 - sec_w + 0.5, x1 + 0.5, z0, z1)):
        emit("ashlar", coping, bevel_box(a[1] - a[0], 0.9, a[3] - a[2], 0.3, ((a[0] + a[1]) / 2, y + h, (a[2] + a[3]) / 2)), None, sharp=35)
    emit("ashlar", 0xc9c1b0, cuboid(x0 + t, x1 - t, y, y + 0.5, z0 + t, z1 - t, skip=("bottom",)), None)


def cornice(vol, y, color=0xe9e3d6, depth=1.6, h=1.4, sides=(0, 1, 2, 3)):
    """樓層之間的線腳（帶倒圓的斷面），繞整個量體。"""
    if S.low:
        emit("ashlar", color, cuboid(vol.pos.x - vol.w / 2 - depth / 2, vol.pos.x + vol.w / 2 + depth / 2, y, y + h, vol.pos.z - vol.d / 2 - depth / 2, vol.pos.z + vol.d / 2 + depth / 2, skip=("bottom",)), None)
        return
    x, z = vol.w / 2, vol.d / 2
    rect = [(-x, -z), (x, -z), (x, z), (-x, z)]
    sec = [(0.0, 0.0), (depth * 0.7, 0.0), (depth, h * 0.35), (depth * 0.85, h * 0.7), (depth, h), (0.0, h)]
    v, f = [], []
    rings = [[(px + (1 if px > 0 else -1) * off, y + yy, pz + (1 if pz > 0 else -1) * off) for px, pz in rect] for off, yy in sec]
    v = [Vector(p) + Vector((vol.pos.x, 0, vol.pos.z)) for r in rings for p in r]
    n, m = 4, len(sec)
    for j in range(m):
        for i in range(n):
            f.append([j * n + i, j * n + (i + 1) % n, ((j + 1) % m) * n + (i + 1) % n, ((j + 1) % m) * n + i])
    emit("ashlar", color, ([tuple(p) for p in v], f), None, sharp=35)


def band(f, x0, x1, h, y=0.0, key="wall^", color=0xf6f2ea, out=0.35):
    """牆腳的踢腳帶（或任何貼牆的平帶）：微凸、上緣倒圓，往地下多做一截。"""
    emit(key, color, bevel_box(x1 - x0, h + 6, out * 2, 0.25, ((x0 + x1) / 2, y - 6, 0)), f, weather=f.volume)


def chimney(x, z, y, h, color=0xf4efe4):
    """抹灰煙囪：圓角的身體、壓頂、上面瓦片搭成的小帽。"""
    emit("wall*", color, bevel_box(5.0, h, 5.0, 0.5, (x, y, z)), None, weather=None)
    emit("ashlar", 0xe4ddce, bevel_box(6.4, 1.0, 6.4, 0.3, (x, y + h, z)), None)
    if S.low:
        return
    emit("roof", shade(TILE_NEUTRAL, 0.92), tube([(x - 3.0, y + h + 2.6, z), (x + 3.0, y + h + 2.6, z)], 1.4, 12), None, ao=0.5)
    for k in (-1, 1):
        emit("ashlar", 0xe4ddce, bevel_box(1.2, 1.8, 1.2, 0.2, (x + k * 2.2, y + h + 1.0, z)), None)


def colonnette(f, x, y, h, r=0.55, color=0xe9e3d6):
    """兩扇拱窗中間共用的細柱：柱礎、柱身、柱頭。"""
    prof = [(r * 1.5, 0), (r * 1.5, 0.6), (r * 1.1, 0.9), (r, 1.3), (r * 0.9, h - 1.4), (r * 1.05, h - 1.0), (r * 1.6, h - 0.5), (r * 1.6, h)]
    if S.low:
        prof = [(r * 1.2, 0), (r * 1.2, h)]
    v, fc = lathe(prof, 4 if S.low else 16)
    emit("ashlar", color, ([(p[0] + x, p[1] + y, p[2] + 0.4) for p in v], fc), f, sharp=60)


def rustication(f, x0, x1, y0, y1, step=2.6, holes=(), depth=0.28):
    """抹灰牆的水平勾縫（一樓常見）：一條條微凸的橫帶，碰到窗、門就斷開；holes 是 [(x, y, w, h)…]。"""
    if S.low:
        return
    strips = []
    y = y0 + step
    while y < y1 - 0.5:
        cuts = sorted((hx - hw / 2 - 1.7, hx + hw / 2 + 1.7) for hx, hy, hw, hh in holes if hy - 1.2 < y < hy + hh + 1.8)
        a = x0
        for c0, c1 in cuts + [(x1, x1)]:
            if c0 - a > 0.8:
                strips.append(cuboid(a, min(c0, x1), y, y + step - 0.45, 0.0, depth, skip=("back",)))
            a = max(a, c1)
        y += step
    if strips:
        emit("wall*", 0xf4efe4, merge(*strips), f, sharp=30, weather=f.volume)


class _Span:
    """不屬於量體的抹灰件（外梯、扶牆）也要風化：給它一個地面與頂的高度。"""

    def __init__(self, base, top):
        self.base, self.top = base, top


def curved_stair(path, width=5.0, rise=27.0, steps=15, wall_h=7.5, side=1, color=0xf4efe4, tread=0xe2dccd):
    """沿曲線往上的外梯：實心的抹灰梯身、石面踏階、外側一道跟著樓梯彎的實心抹灰扶牆（頂上圓收邊）。
    path 是世界座標的平面點 [(x, z)…]（從地面走到頂），side 決定扶牆在走向的左（1）或右（-1）。"""
    pts = [Vector((p[0], 0, p[1])) for p in path]
    # 均勻取 steps+1 個點
    lens = [0.0]
    for i in range(1, len(pts)):
        lens.append(lens[-1] + (pts[i] - pts[i - 1]).length)
    total = lens[-1]

    def at(s):
        for i in range(1, len(pts)):
            if lens[i] >= s or i == len(pts) - 1:
                k = (s - lens[i - 1]) / max(1e-6, lens[i] - lens[i - 1])
                p = pts[i - 1].lerp(pts[i], min(1.0, k))
                d = (pts[i] - pts[i - 1]).normalized()
                return p, d
        return pts[-1], (pts[-1] - pts[-2]).normalized()

    if S.low:
        steps = max(4, steps // 3)   # 遠看只要外形：三階併成一階
    h = rise / steps
    for i in range(steps):
        p0, d0 = at(total * i / steps)
        p1, d1 = at(total * (i + 1) / steps)
        d = (d0 + d1).normalized()
        n = Vector((d.z, 0, -d.x)) * side
        y = h * (i + 1)
        quad = [p0 - n * width / 2, p1 - n * width / 2, p1 + n * width / 2, p0 + n * width / 2]
        top = [Vector((q.x, y, q.z)) for q in quad]
        bot = [Vector((q.x, -3.0, q.z)) for q in quad]
        verts = [tuple(v) for v in bot + top]
        faces = [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]
        emit("wall*", color, (verts, faces), None, sharp=30, weather=_Span(0.0, rise + wall_h))
        if not S.low:
            lip = [q + (q - (p0 + p1) / 2).normalized() * 0.0 for q in quad]
            tv = [tuple(Vector((q.x, y, q.z)) - d * 0.3) for q in lip] + [tuple(Vector((q.x, y + 0.45, q.z)) - d * 0.3) for q in lip]
            emit("ashlar", shade(tread, 0.96 + 0.06 * _hash(i, 9)), (tv, [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]), None, sharp=30)
    # 扶牆：沿著外側邊，牆頂跟著樓梯斜度平順上升
    n_ring = steps * (1 if S.low else 2)
    rings, caps = [], []
    for j in range(n_ring + 1):
        s = total * j / n_ring
        p, d = at(s)
        nrm = Vector((d.z, 0, -d.x)) * side
        y = h * steps * j / n_ring + wall_h
        o = p + nrm * (width / 2 + 0.45)
        rings.append([tuple(o - nrm * 0.5 + UP * -3.0), tuple(o + nrm * 0.5 + UP * -3.0), tuple(Vector((o.x, y, o.z)) + nrm * 0.5), tuple(Vector((o.x, y, o.z)) - nrm * 0.5)])
        caps.append((o.x, y, o.z))
    v = [q for r in rings for q in r]
    fs = []
    for j in range(n_ring):
        for k in range(4):
            a, b = j * 4 + k, j * 4 + (k + 1) % 4
            fs.append([a, b, b + 4, a + 4])
    fs.append([0, 1, 2, 3][::-1])
    fs.append([n_ring * 4 + k for k in range(4)])
    emit("wall*", color, (v, fs), None, sharp=40, weather=_Span(0.0, rise + wall_h))
    if not S.low:
        emit("ashlar", 0xe9e3d6, tube(caps, 0.62, 8), None, sharp=60)


def shopfront(f, x, y, w, h, frame=0x2b2420, door_at=0.3, door_w=6.0, seed=5, lit=False):
    """店面：整面挖開，深色木頭店面框、上方一排氣窗、左右大片玻璃、往內退的玻璃門、門檻；後面是有貨架的室內。"""
    rnd = random.Random(seed)
    pts = outline(w, h, "flat")
    move = lambda vf: ([(p[0] + x, p[1] + y, p[2]) for p in vf[0]], vf[1])
    if S.low:
        emit("timber", frame, move(fill(offset_outline(pts, 0.4), 0.12)), f, solid=False)
        emit("glaze", 0x2a3238, move(fill([(-w / 2 + 1, 1.5), (w / 2 - 1, 1.5), (w / 2 - 1, h - 4), (-w / 2 + 1, h - 4)], 0.2)), f, solid=False)
        return
    cut(f, [(px + x, py + y) for px, py in pts], 9.0)
    z0 = -1.2
    emit("timber", frame, move(sweep(pts, [(0.1, z0 - 0.8), (0.1, z0 + 1.3), (0.9, z0 + 1.3), (0.9, z0 + 0.8), (-0.8, z0 + 0.8), (-0.8, z0 - 0.8)])), f, sharp=40)
    # 氣窗橫楣、底下的木板牆裙
    emit("timber", frame, move(bevel_box(w - 1.6, 1.2, 1.2, 0.12, (0, h - 4.2, z0))), f)
    emit("timber", shade(frame, 1.15), move(bevel_box(w - 1.6, 3.0, 1.0, 0.12, (0, 0, z0))), f)
    dx = x + (door_at - 0.5) * w
    cols = [-w / 2 + 0.8] + [(-w / 2 + 0.8) + (w - 1.6) * k / 4 for k in (1, 2, 3)] + [w / 2 - 0.8]
    mull = []
    for cx in cols[1:-1]:
        if abs((x + cx) - dx) < door_w / 2 + 0.6:
            continue
        mull.append(bevel_box(0.7, h - 1.0, 1.0, 0.1, (cx, 0, z0)))
    for k in range(1, 6):
        mull.append(bevel_box(0.35, 3.4, 0.6, 0.05, (-w / 2 + 0.8 + (w - 1.6) * k / 6, h - 3.8, z0)))
    emit("timber", frame, move(merge(*mull)), f)
    # 玻璃：氣窗一片、門以外的大玻璃
    emit("pane", 0x283238, move(fill([(-w / 2 + 0.8, h - 3.0), (w / 2 - 0.8, h - 3.0), (w / 2 - 0.8, h - 0.8), (-w / 2 + 0.8, h - 0.8)], z0 - 0.1)), f, solid=False)
    lx = dx - x
    for a0, a1 in ((-w / 2 + 0.8, lx - door_w / 2 - 0.4), (lx + door_w / 2 + 0.4, w / 2 - 0.8)):
        if a1 - a0 > 0.5:
            emit("pane", 0x283238, move(fill([(a0, 3.0), (a1, 3.0), (a1, h - 4.2), (a0, h - 4.2)], z0 - 0.1)), f, solid=False)
    # 門：往內退兩格，兩側斜的門斗牆
    dz = z0 - 3.0
    leaf = [bevel_box(0.8, h - 4.4, 0.6, 0.1, (lx - door_w / 2 + 0.4, 0, dz)), bevel_box(0.8, h - 4.4, 0.6, 0.1, (lx + door_w / 2 - 0.4, 0, dz)),
            bevel_box(door_w - 1.6, 2.4, 0.6, 0.1, (lx, 0, dz)), bevel_box(door_w - 1.6, 1.0, 0.6, 0.1, (lx, h - 5.4, dz))]
    emit("timber", frame, move(merge(*leaf)), f)
    emit("pane", 0x283238, move(fill([(lx - door_w / 2 + 0.8, 2.4), (lx + door_w / 2 - 0.8, 2.4), (lx + door_w / 2 - 0.8, h - 5.4), (lx - door_w / 2 + 0.8, h - 5.4)], dz - 0.05)), f, solid=False)
    emit("iron", 0xb08a3c, move(tube([(lx + door_w / 2 - 1.3, 5, dz + 0.4), (lx + door_w / 2 - 1.3, 10, dz + 0.4)], 0.18, 6)), f)
    emit("ashlar", 0x6a5a4a, move(cuboid(-w / 2, w / 2, -0.4, 0.05, -9.0, 0.6, skip=("bottom",))), f)
    for k in (-1, 1):
        sx = lx + k * door_w / 2
        emit("timber", shade(frame, 1.1), move(cuboid(min(sx, sx + k * 0.6), max(sx, sx + k * 0.6), 0, h - 4.2, dz, z0 - 0.8, skip=("bottom",))), f)
    # 室內：暗的後牆、幾層貨架、吊燈
    back = -8.8
    emit("roomlit" if lit else "room", 0x3a3026, move(fill(offset_outline(pts, 0.2), back)), f, solid=False)
    shelves = []
    for sx in (-w / 2 + 4, w / 2 - 4):
        for j in range(4):
            shelves.append(cuboid(sx - 3, sx + 3, 3 + j * 3.2, 3.4 + j * 3.2, back + 0.1, back + 2.0, skip=("back",)))
    emit("timber", 0x5a4632, move(merge(*shelves)), f)
    goods = []
    for sx in (-w / 2 + 4, w / 2 - 4):
        for j in range(4):
            for k in range(4):
                if rnd.random() < 0.7:
                    gx = sx - 2.4 + k * 1.5
                    goods.append((cuboid(gx - 0.5, gx + 0.5, 3.4 + j * 3.2, 3.4 + j * 3.2 + rnd.uniform(0.8, 2.2), back + 0.4, back + 1.6, skip=("back", "bottom")), rnd.choice((0xc8b070, 0x7aa0b8, 0xd07050, 0xe8e0d0, 0x6a9a60))))
    for (vf, col) in goods:
        emit("room", col, move(vf), f)
    for px in (-w / 4, w / 4):
        emit("iron", 0x2a2a2a, move(tube([(px, h + 2, back + 4), (px, h - 2.5, back + 4)], 0.08, 4)), f)
        emit("glow" if lit else "ashlar", 0xffe2a8 if lit else 0xd8c8a0, move(([(p[0] + px, p[1] + h - 4.0, p[2] + back + 4) for p in lathe([(0.2, 1.5), (1.2, 0.4), (1.3, 0.0)], 12)[0]], lathe([(0.2, 1.5), (1.2, 0.4), (1.3, 0.0)], 12)[1])), f)


# ---------- 布棚 ----------
def awning(f, x, y, w, depth=7.0, drop=4.5, stripes=10, valance=1.8, scallop=0.55, sag=0.45, color=0xf4f1e8, accent_key="cloth/double^", round_end=False):
    """條紋布棚：布面在骨架之間下垂、有皺褶，前緣是波浪垂邊；奇數條吃輔色。y 是棚子貼牆的高度。"""
    if S.low:
        for i in range(0, stripes, 2 if stripes > 6 else 1):
            pass
        verts = [(x - w / 2, y, 0.3), (x + w / 2, y, 0.3), (x + w / 2, y - drop, depth), (x - w / 2, y - drop, depth),
                 (x - w / 2, y - drop - valance, depth), (x + w / 2, y - drop - valance, depth)]
        emit(accent_key, 0xffffff, (verts, [[0, 1, 2, 3], [3, 2, 5, 4]]), f, solid=False)
        return
    arms = [x - w / 2 + 0.2, x + w / 2 - 0.2] + [x - w / 2 + w * k / 3 for k in (1, 2)]
    cols_per = 4
    rows = 8
    sw = w / stripes
    for si in range(stripes):
        verts, faces = [], []
        for j in range(rows + 1):
            t = j / rows
            for i in range(cols_per + 1):
                xx = x - w / 2 + (si + i / cols_per) * sw
                dist = min(abs(xx - a) for a in arms) / (w / 6)
                d = sag * min(1.0, dist) * math.sin(math.pi * t) + 0.08 * math.sin(xx * 1.7 + t * 4)
                verts.append((xx, y - drop * t - d, 0.3 + (depth - 0.3) * t + 0.1 * d))
        for j in range(rows):
            for i in range(cols_per):
                a = j * (cols_per + 1) + i
                faces.append([a, a + 1, a + cols_per + 2, a + cols_per + 1])
        # 垂邊：下緣一個個半圓波浪
        base = len(verts)
        n = cols_per * 2
        for i in range(n + 1):
            xx = x - w / 2 + (si + i / n) * sw
            verts.append((xx, y - drop, depth + 0.02))
            ph = ((xx - (x - w / 2)) / (w / stripes / 1.0)) % 1.0
            verts.append((xx, y - drop - valance + scallop * (1 - math.sin(math.pi * ph)), depth + 0.02 + 0.06 * math.sin(xx * 2)))
        for i in range(n):
            a = base + i * 2
            faces.append([a, a + 2, a + 3, a + 1])
        key = accent_key if si % 2 == 0 else "cloth/double"
        emit(key, 0xffffff if si % 2 == 0 else color, (verts, faces), f, solid=False, sharp=80)
    # 骨架：貼牆的橫桿、斜撐臂、前緣橫桿
    emit("iron", 0x3a3d40, tube([(x - w / 2, y + 0.3, 0.3), (x + w / 2, y + 0.3, 0.3)], 0.3, 8), f)
    emit("iron", 0x3a3d40, tube([(x - w / 2, y - drop + 0.1, depth - 0.1), (x + w / 2, y - drop + 0.1, depth - 0.1)], 0.25, 8), f)
    for a in arms[:2]:
        emit("iron", 0x3a3d40, tube([(a, y - drop - 3.5, 0.3), (a, y - drop + 0.2, depth - 0.2)], 0.2, 6), f)
        emit("iron", 0x3a3d40, bevel_box(1.0, 1.4, 0.6, 0.1, (a, y - drop - 4.2, 0.3)), f)


# ---------- 植物 ----------
LEAF_GREENS = (0x3f6a30, 0x4f7a36, 0x5c8a3c, 0x456f32, 0x6c9444, 0x386028)


def foliage(center, radius, count, seed, greens=LEAF_GREENS, flowers=None, flower_ratio=0.0, leaf=0.9, flat=1.0, frame=None, hang=0.0):
    """一叢葉簇：很多小葉片（每片兩個三角形）沿著橢球殼散開、朝外，不是多面體球；flowers 是花色。"""
    rnd = random.Random(seed)
    lv, lf, fv, ff = [], [], [], []
    cx, cy, cz = center
    rx, ry, rz = radius if isinstance(radius, (tuple, list)) else (radius, radius * flat, radius)
    if S.low:
        count = max(4, count // 24)
        leaf *= 3.2
    for _ in range(count):
        while True:
            p = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
            if p.length <= 1:
                break
        p = p.normalized() * (rnd.random() ** 0.35)
        pos = Vector((cx + p.x * rx, cy + p.y * ry - hang * max(0, -p.y) * ry, cz + p.z * rz))
        out = p.normalized() if p.length > 0.01 else Vector((0, 1, 0))
        t = out.orthogonal().normalized()
        b = out.cross(t)
        ang = rnd.uniform(0, TAU)
        t, b = t * math.cos(ang) + b * math.sin(ang), -t * math.sin(ang) + b * math.cos(ang)
        is_flower = flowers and rnd.random() < flower_ratio
        s = leaf * rnd.uniform(0.7, 1.25) * (0.7 if is_flower else 1)
        tip, base = pos + t * s, pos - t * s * 0.35
        l1, l2 = pos + b * s * 0.38 + out * 0.15 * s, pos - b * s * 0.38 + out * 0.15 * s
        target_v, target_f = (fv, ff) if is_flower else (lv, lf)
        i = len(target_v)
        col = rnd.choice(flowers) if is_flower else rnd.choice(greens)
        target_v.extend([(tuple(base), col), (tuple(l1), col), (tuple(tip), col), (tuple(l2), col)])
        target_f.append([i, i + 1, i + 2, i + 3])
    for key, vs, fs in (("leaf/double", lv, lf), ("bloom/double", fv, ff)):
        if not fs:
            continue
        # 每片葉子各自的顏色：拆成幾組顏色
        groups = {}
        for face in fs:
            col = vs[face[0]][1]
            groups.setdefault(col, []).append(face)
        for col, faces in groups.items():
            idx = sorted({i for face in faces for i in face})
            remap = {o: n for n, o in enumerate(idx)}
            emit(key, col, ([vs[i][0] for i in idx], [[remap[i] for i in face] for face in faces]), frame, solid=False, sharp=89, jitter=0.12)


def climber(f, x0, y0, x1, y1, seed=1, flowers=(0xc8287a, 0xd83a8c, 0xb0206a), width=4.0, density=1.0):
    """爬藤（九重葛這類）：一條彎曲的老藤沿牆往上，沿途長葉簇和花簇。"""
    rnd = random.Random(seed)
    n = 7
    pts = []
    for i in range(n + 1):
        t = i / n
        pts.append((x0 + (x1 - x0) * t + rnd.uniform(-1.2, 1.2), y0 + (y1 - y0) * t, 0.6 + rnd.uniform(0, 0.5)))
    if not S.low:
        emit("timber", 0x5a4430, tube(pts, lambda t: 0.55 * (1 - 0.6 * t), 6), f)
    for i in range(1, n + 1):
        if S.low and i % 2:
            continue   # 遠看葉簇少一半就夠
        p = Vector(pts[i])
        wpos = f.at(p.x, p.y, p.z + 1.2)
        foliage(tuple(wpos), (width * rnd.uniform(0.7, 1.1), width * 0.8, 2.0), int(70 * density), seed * 17 + i,
                flowers=flowers, flower_ratio=0.45, leaf=0.75)


def planter(pos, r=2.0, h=3.0, seed=1, color=0xb0623c, plant="bush", flowers=None):
    """陶盆或木桶盆栽：車削的盆身、盆緣、土、上面的葉簇。"""
    x, y, z = pos
    seg = 5 if S.low else 12
    if S.low:
        v, fc = lathe([(r * 0.7, 0), (r, h)], seg)
        emit("ashlar" if plant != "barrel" else "timber", color if plant != "barrel" else 0x7a5232, ([(p[0] + x, p[1] + y, p[2] + z) for p in v], fc), None)
        foliage((x, y + h + r * 0.6, z), (r * 1.1, r * 0.9, r * 1.1), 40, seed, flowers=flowers, flower_ratio=0.3 if flowers else 0)
        return
    if plant == "barrel":
        prof = [(r * 0.9, 0), (r, h * 0.5), (r * 0.9, h)]
        emit("timber", 0x7a5232, ([(p[0] + x, p[1] + y, p[2] + z) for p in lathe(prof, seg)[0]], lathe(prof, seg)[1]), None)
        if not S.low:
            for hy in (0.15, 0.85):
                yy = h * hy
                rr = r * (0.9 + 0.1 * math.sin(math.pi * hy)) + 0.06
                emit("iron", 0x3a3a38, ([(p[0] + x, p[1] + y, p[2] + z) for p in lathe([(rr, yy - 0.3), (rr, yy + 0.3)], seg)[0]], lathe([(rr, yy - 0.3), (rr, yy + 0.3)], seg)[1]), None)
    else:
        prof = [(r * 0.6, 0), (r * 0.75, h * 0.1), (r * 0.95, h * 0.82), (r * 1.08, h * 0.85), (r * 1.08, h), (r * 0.92, h)]
        v, fc = lathe(prof, seg)
        emit("ashlar", color, ([(p[0] + x, p[1] + y, p[2] + z) for p in v], fc), None, sharp=60)
    v, fc = fill([(math.cos(i / seg * TAU) * r * 0.92, math.sin(i / seg * TAU) * r * 0.92) for i in range(seg)], 0)
    emit("ashlar", 0x4a3a2a, ([(p[0] + x, y + h - 0.3, p[1] + z) for p in v], fc), None, solid=False)
    if plant == "palm":
        rnd = random.Random(seed)
        for i in range(9):
            a = i / 9 * TAU + rnd.uniform(-0.2, 0.2)
            pts = [(x, y + h, z)] + [(x + math.cos(a) * r * 1.6 * t, y + h + 5.0 * t - 3.4 * t * t, z + math.sin(a) * r * 1.6 * t) for t in (0.33, 0.66, 1.0)]
            if not S.low:
                emit("leaf/double", 0x4a7a34, tube(pts, lambda t: 0.5 * (1 - t) + 0.05, 3), None, solid=False)
            foliage(pts[-1], (1.4, 0.6, 1.4), 8, seed + i, leaf=1.0)
    else:
        foliage((x, y + h + r * 0.6, z), (r * 1.1, r * 0.9, r * 1.1), 60 if plant == "bush" else 45, seed, flowers=flowers, flower_ratio=0.3 if flowers else 0)


# ---------- 生活痕跡 ----------
def meter_box(f, x, y, seed=1):
    """電表箱：灰色鐵箱、小玻璃窗、往下接的管線。"""
    emit("paint", 0xb9bcb8, bevel_box(3.0, 4.2, 1.2, 0.15, (x, y, 0.6)), f)
    if not S.low:
        emit("pane", 0x56656c, fill([(x - 0.8, y + 2.0), (x + 0.8, y + 2.0), (x + 0.8, y + 3.2), (x - 0.8, y + 3.2)], 1.22), f, solid=False)
        emit("paint", 0x8f9290, tube([(x, y, 0.5), (x, y - 1.0, 0.5), (x + 0.6, y - 2.0, 0.5), (x + 0.6, 0.2, 0.5)], 0.3, 6), f)


def ac_unit(f, x, y, seed=1, bracket=True):
    """冷氣室外機：機殼、圓形風扇護網、側邊散熱片、L 型牆架、冷媒管。"""
    emit("paint", 0xd9d8d2, bevel_box(7.0, 5.0, 2.8, 0.25, (x, y, 1.6)), f, sharp=40)
    if S.low:
        return
    seg = 24
    ring = [(x - 1.2 + math.cos(i / seg * TAU) * 1.8, y + 2.5 + math.sin(i / seg * TAU) * 1.8) for i in range(seg)]
    emit("paint", 0x3a3c3e, fill(ring, 3.02), f, solid=False)
    for k in range(2):
        r = 0.8 + k * 0.7
        emit("iron", 0x9a9c9a, tube([(x - 1.2 + math.cos(i / 16 * TAU) * r, y + 2.5 + math.sin(i / 16 * TAU) * r, 3.1) for i in range(16)], 0.05, 3, closed=True), f)
    for j in range(6):
        yy = y + 0.6 + j * 0.7
        emit("paint", 0xbcbcb6, cuboid(x + 1.4, x + 3.2, yy, yy + 0.18, 2.9, 3.05), f)
    if bracket:
        for k in (-1, 1):
            emit("iron", 0x6a6c6c, merge(cuboid(x + k * 2.6 - 0.2, x + k * 2.6 + 0.2, y - 0.4, y, 0, 3.2), cuboid(x + k * 2.6 - 0.2, x + k * 2.6 + 0.2, y - 3.0, y, 0, 0.4)), f)
    emit("paint", 0xf0ece2, tube([(x + 3.6, y + 1.2, 1.2), (x + 4.4, y + 1.0, 0.6), (x + 4.4, y + 9.0, 0.6)], 0.35, 6), f)


def pipe_run(f, pts, r=0.35, color=0x9a9c98):
    """沿牆走的管線（瓦斯管、電線管），每隔一段一個管夾。"""
    emit("paint", color, tube(pts, r, 6), f)
    if S.low:
        return
    for i in range(len(pts) - 1):
        a, b = Vector(pts[i]), Vector(pts[i + 1])
        n = int((b - a).length / 6)
        for k in range(1, n + 1):
            p = a + (b - a) * (k / (n + 1))
            emit("iron", 0x5a5c5c, tube([(p.x, p.y - 0.2, 0), (p.x, p.y - 0.2, p.z + r)], 0.12, 4), f)


def lamp(f, x, y, lit=False):
    """壁燈：鑄鐵臂與燈籠形燈罩。"""
    emit("iron", 0x222426, tube([(x, y, 0), (x, y, 1.6), (x, y + 0.6, 2.4)], 0.18, 6), f)
    emit("glow" if lit else "glaze", 0xffe0a0 if lit else 0x6a6450, ([(p[0] + x, p[1] + y - 1.6, p[2] + 2.4) for p in lathe([(0.5, 0), (0.75, 0.6), (0.75, 1.6), (0.4, 2.0)], 8)[0]], lathe([(0.5, 0), (0.75, 0.6), (0.75, 1.6), (0.4, 2.0)], 8)[1]), f)
    emit("iron", 0x222426, ([(p[0] + x, p[1] + y + 0.4, p[2] + 2.4) for p in lathe([(1.0, 0), (0.1, 0.8)], 8)[0]], lathe([(1.0, 0), (0.1, 0.8)], 8)[1]), f)


# ---------- 風化與烘焙 ----------
def weathering(co, n, vol):
    """抹灰牆的顏色倍率：窗台下的水漬、從簷口往下的雨痕、牆腳髒污與濺泥、大片的色調不均。"""
    k = 1.0
    warm = 0.0
    if abs(n.y) < 0.6:
        t = Vector((n.z, 0, -n.x))
        along = co.x * t.x + co.z * t.z
        # 雨痕：從屋簷往下，一條條粗細不一
        fall = math.exp(-(vol.top - co.y) / 16.0)
        streak = noise3(along * 0.45, 0.3, co.y * 0.02) * noise3(along * 0.13, 7.1, 0)
        k -= 0.08 * fall * streak
        warm += 0.4 * fall * streak
        # 窗台下的水漬
        for c0, hw, sn in S.sills:
            if sn.dot(n) < 0.8:
                continue
            dy = c0.y - co.y
            if dy < -0.5 or dy > 16:
                continue
            a = abs((co - c0).dot(t))
            if a > hw + 1.5:
                continue
            s = (1 - dy / 16) ** 1.3 * smooth(hw + 1.5, hw - 1.0, a) * (0.55 + 0.45 * noise3(along * 0.8, 2.0, 0))
            k -= 0.1 * s
            warm += 0.6 * s
        # 牆腳：髒污、濺上來的泥
        g = co.y - vol.base
        dirt = smooth(9.0, 0.0, g) * (0.6 + 0.4 * noise3(along * 0.35, co.y * 0.3, 4))
        k -= 0.3 * dirt
        warm += dirt
    # 色調不均、褪色
    blot = noise3(co.x * 0.04, co.y * 0.05, co.z * 0.04) - 0.5
    k += 0.09 * blot
    return k, warm


def _corner_normals(me, sharp):
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(sharp))
    me.calc_loop_triangles()
    return me.corner_normals


def bake():
    """遮蔽陰影＋風化烘進頂點色，依材質鍵合併；回傳 {材質鍵: 網格資料}。"""
    meshes = []
    all_v, all_t = [], []
    for p in S.parts:
        bm = bmesh.new()
        vs = [bm.verts.new(q) for q in p["v"]]
        for face in p["f"]:
            try:
                bm.faces.new([vs[i] for i in face])
            except ValueError:
                pass
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.005)
        if p["solid"]:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new("p")
        bm.to_mesh(me)
        bm.free()
        meshes.append(me)
        base = len(all_v)
        all_v.extend(v.co.copy() for v in me.vertices)
        all_t.extend([base + i for i in poly.vertices] for poly in me.polygons)
    bvh = BVHTree.FromPolygons(all_v, all_t) if all_t else None
    rnd = random.Random(7)
    dirs = []
    while len(dirs) < 96:
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < d.length <= 1:
            dirs.append(d.normalized())
    cache = {}

    def occlusion(co, n, reach=9.0):
        key = (round(co.x, 1), round(co.y, 1), round(co.z, 1), round(n.x, 1), round(n.y, 1), round(n.z, 1), reach)
        if key not in cache:
            hit = total = 0
            for d in dirs:
                if d.dot(n) < 0.2:
                    continue
                total += 1
                if bvh.ray_cast(co + n * 0.12, d, reach)[0] is not None:
                    hit += 1
                if total >= (8 if S.low else 18):
                    break
            # 天空被擋住的比例；往下的面再暗一點
            cache[key] = (1 - 0.55 * hit / max(1, total)) * (0.82 if n.y < -0.5 else 1.0)
        return cache[key]

    out = {}
    for p, me in zip(S.parts, meshes):
        bin_ = out.setdefault(p["key"], {"pos": [], "nor": [], "col": [], "index": [], "seen": {}})
        normals = _corner_normals(me, p["sharp"])
        base_rgb = rgb(p["color"])
        flat = p["key"].startswith("glow") or p["key"].startswith("roomlit")
        jit = p["jitter"]
        part_k = 1 + (random.Random(len(bin_["pos"])).uniform(-jit, jit) if jit else 0)
        sid = id(me)
        for tri in me.loop_triangles:
            center = me.polygons[tri.polygon_index].center
            for li in tri.loops:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                n = Vector(normals[li].vector)
                sk = (sid, vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                i = bin_["seen"].get(sk)
                if i is None:
                    toward = center - co
                    probe = co + toward.normalized() * min(1.5, toward.length * 0.3) if toward.length > 0.01 else co
                    k = 1.0 if flat or bvh is None else 1 - (1 - occlusion(probe, n, p["ao_range"])) * p["ao"]
                    warm = 0.0
                    if p["weather"] is not None:
                        wk, warm = weathering(co, n, p["weather"])
                        k *= wk
                    k *= part_k
                    col = [base_rgb[0] * k * (1 - 0.06 * warm), base_rgb[1] * k * (1 - 0.1 * warm), base_rgb[2] * k * (1 - 0.18 * warm)]
                    i = bin_["seen"][sk] = len(bin_["pos"]) // 3
                    bin_["pos"].extend(round(v, 3) for v in co)
                    bin_["nor"].extend(round(v, 4) for v in n)
                    bin_["col"].extend(max(0, min(255, int(v))) for v in col)
                bin_["index"].append(i)
    for v in out.values():
        del v["seen"]
    for me in meshes:
        bpy.data.meshes.remove(me)
    return out


def build(name, fn, low):
    """建一棟（精緻版或 -low 版），回傳 {'名稱|材質鍵': 網格} 與三角形數。"""
    c.reset()
    S.reset(low)
    fn()
    finish_volumes()
    data = bake()
    total = sum(len(m["index"]) // 3 for m in data.values())
    tag = f"{name}-low" if low else name
    return {f"{tag}|{k}": m for k, m in data.items()}, total


def legacy(models, lite=lambda name: False):
    """用 scene_common 的舊流程建其他模型（燈塔、碼頭……），行為和 scene_common.run 一樣，只是不寫檔。"""
    import scene_common as sc
    only = [n for n in os.environ.get("KART_ONLY", "").split(",") if n]
    meshes = {}
    for name, fn in models.items():
        if only and name not in only:
            continue
        c.reset()
        sc.parts.clear()
        sc.LITE = lite(name)
        fn()
        total = 0
        for key, data in sc.bake().items():
            meshes[f"{name}|{key}"] = data
            total += len(data["index"]) // 3
        print("面數", name, total)
    return meshes


def run(houses, others=None, lite=lambda name: False):
    """建全部房子的精緻版與 -low 版，加上 others（舊流程的模型），寫到命令列 -- 後面的檔案：
    精緻版寫到 <名稱>.scene.json，-low 版寫到 <名稱>.low.json（forge.js 併進 models/homes-low.bin）。"""
    path = sys.argv[sys.argv.index("--") + 1]
    low_path = path.replace(".scene.json", ".low.json")
    only = [n for n in os.environ.get("KART_ONLY", "").split(",") if n]
    high, lows = {}, {}
    for name, fn in houses.items():
        if only and name not in only:
            continue
        m, n = build(name, fn, False)
        high.update(m)
        hi_profile = dict(PROFILE or {})
        m2, n2 = build(name, fn, True)
        if PROFILE is not None:
            PROFILE.clear()
            PROFILE.update(hi_profile)
        lows.update(m2)
        print("面數", name, n, f"{name}-low", n2)
        if PROFILE is not None:
            for (k, who), t in sorted(PROFILE.items(), key=lambda kv: -kv[1])[:25]:
                print("  ", k, who, t)
            PROFILE.clear()
    if others:
        high.update(legacy(others, lite))
    c.save(path, high)
    if lows:
        with open(low_path, "w", encoding="utf-8") as fh:
            json.dump(lows, fh, separators=(",", ":"))
