"""霓虹高架的立體招牌：直式 16 個、橫式 32 個、停車場燈箱、音樂廳名牌、捷運站名牌。

做法參考台灣與亞洲夜街的實景照片（只看構造與比例，沒有放進專案、沒有照抄店名）：
- 壓克力燈箱：鋁擠型外框、四邊壓條、透光的底板，字是另外貼上去、略為凸起的壓克力
- 立體發光字：方管鐵架鎖在牆上，深色背板，每個字一塊，字面發光、側邊是鐵皮
- 霓虹燈管：深色底板、玻璃燈管沿著筆畫彎、每隔一段有透明管夾，旁邊一個變壓器盒，外圈再繞一圈燈管
- 跑馬燈泡：烤漆鐵板加一圈燈泡，字是烤漆凸字
直式的掛在騎樓上方，用上下兩組角鐵支架伸出牆面，兩面都有字。

字一律用 strokes.py 的筆畫，這裡自己擠成省面的實心筆畫或方形斷面燈管，不使用字型檔。
文字內容來自 public/games/kart/sign-text.js（forge.js 寫進尺寸檔；直接跑這支時用 node 讀）。
尺寸：直式 10×56、橫式 48×9、停車場 20×20，原點在招牌底邊中心，正面朝 +z；每塊都有一個自己設計的行業小圖案。
直式的牆在 -x 那一側（離中心 6）。遊戲端用等比例縮放擺放。
"""
import json
import math
import os
import subprocess
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene_common as sc  # noqa: E402
from scene_common import add, box, cyl  # noqa: E402
import common as c  # noqa: E402
from strokes import strokes  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))

# [底色, 字色]，和遊戲的平面版同一組
SIGN_COLORS = [(0xC8211B, 0xFFF4D6), (0xF4F1E8, 0xB01818), (0xF2C21B, 0x2A1A10), (0x1B4FA0, 0xFFFFFF), (0x16794A, 0xFFF8E0), (0x222222, 0xFFD35A), (0xFFFFFF, 0x1D3F8A), (0xE85A1B, 0xFFFFFF)]
NEON = [0xFF4DF0, 0x3DF2FF, 0xFFB13D, 0xFF5A4D, 0x8CFF6A, 0xA58BFF]
ALU, STEEL, DARK = 0xC4C8CC, 0x4A4E54, 0x1A1C22
UP_W, UP_H = 10.0, 56.0
LONG_W, LONG_H = 48.0, 9.0


def load_text():
    """招牌文字：forge.js 會把 sign-text.js 的內容寫進尺寸檔；單獨試做時直接請 node 讀。"""
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) > 1 and os.path.exists(args[1]):
        data = json.load(open(args[1], encoding="utf-8"))
        if "upright" in data:
            return data
    url = "file://" + os.path.join(HERE, "../../public/games/kart/sign-text.js").replace("\\", "/")
    code = f"import('{url}').then(m=>console.log(JSON.stringify({{upright:m.UPRIGHT,long:m.LONG,hall:m.HALL_NAME,station:m.STATION_NAME}})))"
    return json.loads(subprocess.check_output(["node", "-e", code], encoding="utf-8"))


TEXT = load_text()


# ---------- 筆畫擠成立體 ----------
class Mesh:
    """同一個材質鍵、同一個顏色的面收在一起，最後做成一個物件。"""

    def __init__(self):
        self.groups = {}

    def get(self, key, color):
        return self.groups.setdefault((key, color), ([], []))

    def quad(self, key, color, pts):
        v, f = self.get(key, color)
        base = len(v)
        v.extend(pts)
        f.append(list(range(base, base + len(pts))))

    def flush(self):
        for (key, color), (v, f) in self.groups.items():
            if not f:
                continue
            mesh = bpy.data.meshes.new("t")
            mesh.from_pydata(v, [], f)
            for m in c.materials():
                mesh.materials.append(m)
            ob = bpy.data.objects.new("t", mesh)
            bpy.context.scene.collection.objects.link(ob)
            add(key, color, ob)
        self.groups = {}


def char_size(ch):
    if ch in " \u3000":
        return 0.45
    if ch in "·.":
        return 0.4
    if ord(ch) < 0x2E80:
        return 0.62
    return 1.0


def busy_width(lines, cell):
    n = sum(len(s) - 1 for s in lines)
    return cell * (0.12 if n <= 8 else 0.1 if n <= 16 else 0.085 if n <= 26 else 0.072)


def offsets(pts, w, limit=0.45):
    """每一點左右兩側的偏移（轉角用斜接，太尖的地方限制長度；limit 越大尖角越短）。"""
    out = []
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        ds = []
        for u, v in ((a, p), (p, b)):
            d = (v[0] - u[0], v[1] - u[1])
            L = math.hypot(*d)
            if L > 1e-6:
                ds.append((d[0] / L, d[1] / L))
        if not ds:
            ds = [(1, 0)]
        nx = sum(-d[1] for d in ds)
        ny = sum(d[0] for d in ds)
        L = math.hypot(nx, ny) or 1
        nx, ny = nx / L, ny / L
        n0 = (-ds[0][1], ds[0][0])
        k = 1 / max(limit, nx * n0[0] + ny * n0[1])
        out.append((nx * w / 2 * k, ny * w / 2 * k))
    return out


def glyph(m, ch, key, color, cx, cy, cell, face=1, depth=0.5, z0=0.0, tube=0.0, back=None, joints=False):
    """一個字，中心在 (cx, cy)，字高 cell。"""
    k = char_size(ch)
    lines = strokes(ch)
    w = busy_width(lines, cell)
    ox, oy = cx - k * cell / 2, cy + cell / 2
    for line in lines:
        pts = [(ox + px * k * cell, oy - py * cell) for px, py in line]
        draw_line(m, pts, key, color, w, face, depth, z0, tube, back, joints)


def draw_line(m, pts, key, color, w, face, depth, z0, tube=0.0, back=None, joints=False):
    pts = [p for i, p in enumerate(pts) if i == 0 or math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-4]
    if len(pts) < 2:
        return
    if tube:
        r = tube
        tube_line(m, key, color, pts, r, face, z0 + face * (r + 0.25))
        return
    ribbon(m, key, color, pts, w, face, z0, depth, joints)
    if back:
        ribbon(m, back[0], back[1], pts, w * 1.9, face, z0 - face * 0.05, depth * 0.35, joints, limit=0.95)  # 粗的暈尖角最明顯，斜接收短


def write(m, body, key, color, center, cell, face=1, depth=0.5, z0=0.0, vertical=False, tube=0.0, spacing=1.1, back=None, joints=False, span=None):
    """一行字：center 是字串中心 (x, y)，字面在 z0 往 face 方向長 depth。
    vertical 時由上往下直排，span 有值時把字平均分布在這段長度裡（每字一格）。
    tube > 0 時做方形斷面的燈管。back 有值時在字後面多一層較粗的暈（背光字）。joints 時每個轉折加圓頭，接頭平整。"""
    if vertical:
        n = len(body)
        step = (span / n) if span else cell * spacing
        for j, ch in enumerate(body):
            if ch.strip():
                y = center[1] + (n - 1) / 2 * step - j * step
                glyph(m, ch, key, color, center[0], y, cell, face, depth, z0, tube * busy_scale(ch, cell), back, joints)
        return
    sizes = [char_size(ch) for ch in body]
    x = center[0] - sum(sizes) * cell * spacing / 2
    for ch, k in zip(body, sizes):
        adv = k * cell * spacing
        if ch.strip():
            glyph(m, ch, key, color, x + adv / 2, center[1], cell, face, depth, z0, tube * busy_scale(ch, cell), back, joints)
        x += adv


def text_width(body, cell, spacing=1.1):
    return sum(char_size(ch) for ch in body) * cell * spacing


def busy_scale(ch, cell):
    """燈管粗細跟著筆畫多寡變細。"""
    return busy_width(strokes(ch), cell) / (cell * 0.12)


def ribbon(m, key, color, pts, w, face, z0, depth, joints=False, limit=None):
    """實心筆畫：正面＋兩側＋兩端，背面貼著底板不做。joints 時每個點加一個八角圓片，轉角和端點都變圓。"""
    off = offsets(pts, w, limit=limit or (0.8 if joints else 0.6))
    z1 = z0 + face * depth
    L = [(p[0] + o[0], p[1] + o[1]) for p, o in zip(pts, off)]
    R = [(p[0] - o[0], p[1] - o[1]) for p, o in zip(pts, off)]
    for i in range(len(pts) - 1):
        a, b, cc, d = L[i], L[i + 1], R[i + 1], R[i]
        front = [(*a, z1), (*b, z1), (*cc, z1), (*d, z1)]
        m.quad(key, color, front if face < 0 else front[::-1])
        for s0, s1 in ((a, b), (cc, d)):
            q = [(*s0, z0), (*s1, z0), (*s1, z1), (*s0, z1)]
            m.quad(key, color, q[::-1] if face > 0 else q)
    for i0, start in ((0, True), (len(pts) - 1, False)):
        q = [(*R[i0], z0), (*L[i0], z0), (*L[i0], z1), (*R[i0], z1)]
        m.quad(key, color, q[::-1] if start != (face < 0) else q)
    if joints:
        for x, y in pts:
            ring = [(x + math.cos(j / 8 * math.tau) * w / 2, y + math.sin(j / 8 * math.tau) * w / 2) for j in range(8)]
            zf = z1 - face * 0.01
            m.quad(key, color, [(px, py, zf) for px, py in (ring if face > 0 else ring[::-1])])
            for j in range(8):
                a, b = ring[j], ring[(j + 1) % 8]
                q = [(*a, z0), (*b, z0), (*b, zf), (*a, zf)]
                m.quad(key, color, q if face > 0 else q[::-1])


def tube_line(m, key, color, pts, r, face, zc):
    """霓虹燈管：菱形斷面沿筆畫走，轉角斜接，兩端收口。"""
    off = offsets(pts, 2 * r)
    rings = [[(p[0] + o[0], p[1] + o[1], zc), (p[0], p[1], zc + face * r), (p[0] - o[0], p[1] - o[1], zc), (p[0], p[1], zc - face * r)] for p, o in zip(pts, off)]
    for i in range(len(rings) - 1):
        for j in range(4):
            k = (j + 1) % 4
            q = [rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k]]
            m.quad(key, color, q[::-1] if face > 0 else q)
    m.quad(key, color, rings[0][::-1] if face > 0 else rings[0])
    m.quad(key, color, rings[-1] if face > 0 else rings[-1][::-1])


def frame(key, color, w, h, d, t, pos=(0, 0, 0), zc=0.0):
    """方框：四根條料，內緣淨空 w×h。"""
    x, y, z = pos
    box(key, color, (w + 2 * t, t, d), (x, y - t, z + zc))
    box(key, color, (w + 2 * t, t, d), (x, y + h, z + zc))
    box(key, color, (t, h, d), (x - w / 2 - t / 2, y, z + zc))
    box(key, color, (t, h, d), (x + w / 2 + t / 2, y, z + zc))


def bulbs(w, h, y0, z, step, color=0xFFE6A0, length=0.5):
    """跑馬燈泡：沿外框一圈，小八面體（遠看就是一顆顆的亮點）。"""
    n = max(2, round(w / step))
    k = max(2, round(h / step))
    spots = [(-w / 2 + w * i / n, y0) for i in range(n + 1)] + [(-w / 2 + w * i / n, y0 + h) for i in range(n + 1)]
    spots += [(-w / 2, y0 + h * j / k) for j in range(1, k)] + [(w / 2, y0 + h * j / k) for j in range(1, k)]
    for x, y in spots:
        add("glow", color, c.cylinder("bulb", 0.34, 0.34, length, (x, y, z), (math.pi / 2, 0, 0), 0, 5))


def dim(color, k=0.72):
    """發光底色調暗一點，上面的字才有對比。"""
    return (int((color >> 16) * k) << 16) | (int(((color >> 8) & 255) * k) << 8) | int((color & 255) * k)


def bright(color):
    r, g, b = color >> 16, (color >> 8) & 255, color & 255
    return r * 0.3 + g * 0.59 + b * 0.11 > 150


# ---------- 行業小圖案：自己設計的簡單線條（座標和 strokes.py 一樣是 20×20 格、a=0 u=20、y 向下） ----------
ICONS = {
    "tooth": "ec gb kd ob qc sf rk pq nu lq kn jq hu fq dk cf ec",
    "glasses": "bi dg gg ii ik gn dn bl bi|mi og rg ti tk rn on ml mi|ii kh mi|bi ae|ti ue",
    "bowl": "bk tk|bk dp hs ns rp tk|ht nt|hb ig hj|mb ng mj",
    "bread": "bp bl dg hf mf qg tl tp bp|gi fl|ki jl|oi nl",
    "mortar": "cj sj|cj fr ks pr sj|gu ou|kj qb sd mk",
    "book": "kf kt|kf ed ac at kr kt|kf qd uc ut kr",
    "cup": "dh ph po mt gt do dh|pi si tl sm po|gb gf|kb kf|ct rt",
    "hotpot": "bj tj|cj dq gt ot rq sj|ag cj|ug sj|gd hg|kc lg|od pg",
    "cross": "hc nc nh sh sn nn ns hs hn cn ch hh hc",
    "mic": "kb hc gf hi kj ni of nc kb|gh gl kn ol oh|kn ku|gu ou",
    "bed": "bf bt|bm tm tt|dj gi gl dl dj|hj sj tm",
    "scissors": "fb ff kl fb|pb pf kl pb|kl hn|kl nn|en cp er gs ir jp in gm en|qn sp qr os mr lp mn om qn",
    "clock": "kb fc cf bk cp fs ku ps sp tk sf pc kb|kf kk ok",
    "plug": "fb fg|ob og|df qf qm nq hq dm df|kq ku",
    "pencil": "cr mh pk ft cr|cr bu ft|mh od rh pk",
    "pulse": "ak fk hf ko mc ok uk",
    "egg": "dk ef ic mc pf sk qp ls fs cp dk|ih kg mi mk kl ik ih",
    "boba": "ef qf pu fu ef|dd rd|lj nd pa|hr jr|ms os|ip kp",
    "bag": "ef qf rt dt ef|hf hc kb nc nf",
    "wrench": "cs kk|kk ke ob sd qg ok kk",
    "apple": "kf gd cg ck en hr kp nr qn sk sg od kf|kf kb|kc oa",
    "flower": "kj gf kc of kj|kj oh rk on kj|kj on kr gn kj|kj gn dk gh kj|kq ku",
    "shirt": "gb kd ob tf rj pi pu fu fi dj bf gb",
    "cow": "ff cc ae|pf sc ue|ff pf qk nr hr ek ff|hp ip|mp np",
    "bento": "bf tf tr br bf|kf kr|bl kl",
    "dumpling": "bn dh kf rh tn qr er bn|fh fl|kf kl|ph pl",
    "flame": "kb fi ep go kr pq rl pe nh kb|ki im kp mn ki",
    "noodle": "bk tk|bk dp hs ns rp tk|ht nt|ej gh ij kh mj oh qj|kb pj|nb rj",
    "dumbbell": "ek qk|bg bo|dg do|qg qo|tg to",
    "yoga": "jb lb mc me lf jf ie ic jb|kf ko|kh gk dp|kh ok rp|cs ko ss|cs ks ss",
    "house": "kb bk tk kb|dk du qu qk|hu hp lp lu",
    "phone": "fb pb pt ft fb|fd pd|fq pq|jr lr",
    "paw": "kl hn ho kr nr qo pn kl|gg fi gj hi gg|jd ie jg ke jd|nd me ng oe nd|qg pi qj ri qg",
    "pcircle": "kb fc cf bk cp fs ku ps sp tk sf pc kb|hp hf mf og oj mk hk",
    "coin": "kb fc cf bk cp fs ku ps sp tk sf pc kb|oh nf hf gh hj ok nl om ln gn gm|kd kf|kp kr",
    "croissant": "bm ek ii ng qi tm qp lr er bm|gj fo|kh kq|oj po",
    "icecream": "fk kt pk fk|ek ef gc kb oc qf qk",
    "leaf": "cs fk ld sb rj mq cs|cs kj",
    "pot": "bi ti|ci dr qr si|af cj|uf sj|ff pf|jc lc",
}
UP_ICON = ["tooth", "glasses", "bowl", "bread", "mortar", "book", "cup", "hotpot", "cross", "mic", "bed", "scissors", "clock", "plug", "pencil", "pulse"]
LONG_ICON = ["egg", "bowl", "boba", "bag", "wrench", "apple", "flower", "shirt", "cow", "bento", "dumpling", "bowl", "flame", "boba", "noodle", "dumbbell",
             "yoga", "house", "phone", "paw", "pcircle", "coin", "tooth", "croissant", "icecream", "leaf", "flame", "noodle", "pot", "cup", "book", None]
# 字少的橫式招牌加一行小副標（用到的字都有筆畫）
SUBTITLE = ["營業中", "24H", "OPEN", "SINCE 1987"]
# 跑馬燈泡款：飽和的紅、藍、黃底
BULB_COLORS = [(0xD8141E, 0xFFFFFF), (0x1446C8, 0xFFFFFF), (0xF5C400, 0xC8101A)]


def icon(m, name, key, color, cx, cy, size, face=1, depth=0.4, z0=0.0, tube=0.0):
    """行業小圖案：size×size，中心在 (cx, cy)；扁平凸起或霓虹燈管線條。"""
    A = "abcdefghijklmnopqrstu"
    w = size * 0.11
    for line in ICONS[name].split("|"):
        pts = [(cx - size / 2 + A.index(p[0]) / 20 * size, cy + size / 2 - A.index(p[1]) / 20 * size) for p in line.split()]
        draw_line(m, pts, key, color, w, face, depth, z0, tube * 0.8 if tube else 0.0)


# ---------- 直式招牌：伸出牆面，兩面都有字 ----------
def brackets(y_list, d=2.6):
    """角鐵支架：上下兩組，從牆（x = -6）伸到招牌側邊，加一根斜撐。"""
    for y in y_list:
        for s in (-1, 1):
            box("metal", STEEL, (1.6, 0.35, 0.35), (-5.6, y, s * (d / 2 - 0.2)))
            box("metal", STEEL, (0.35, 1.6, 0.35), (-6.0, y - 0.6, s * (d / 2 - 0.2)))
        add("metal", STEEL, c.box("brace", (0.3, 2.4, 0.3), (-5.6, y - 1.4, 0), (0, 0, -0.6), 0))
        box("metal", 0x2E3034, (0.6, 2.8, d + 0.8), (-6.25, y - 1.4, 0))  # 牆上的底座鐵板


def up_layout(body):
    """直式版面：上下留 8%，最上面一個圖案，其餘高度讓字平均分布；兩個字的放大到板寬 80%。"""
    margin = UP_H * 0.08
    isize = UP_W * 0.66
    top = UP_H - margin
    icon_y = top - isize / 2
    text_top = top - isize - 1.6
    span = text_top - margin
    n = len(body)
    cell = min(span / n * 0.86, UP_W * (0.8 if n <= 2 else 0.7))
    return icon_y, isize, (0, margin + span / 2), span, cell


def upright(i):
    body = TEXT["upright"][i]
    back, front = SIGN_COLORS[i % len(SIGN_COLORS)]
    style = i % 4
    m = Mesh()
    icon_y, isize, center, span, cell = up_layout(body)
    pic = UP_ICON[i]
    if style == 0:  # 壓克力燈箱：鋁框、壓條、透光底板，凸起的壓克力字
        d = 2.6
        frame("metal", ALU, UP_W - 0.8, UP_H - 0.8, d, 0.4, (0, 0.4, 0))
        for f in (1, -1):
            box("glow", back, (UP_W - 0.8, UP_H - 0.8, 0.1), (0, 0.4, f * (d / 2 - 0.15)))
            frame("metal", 0xDADDE0, UP_W - 1.4, UP_H - 1.4, 0.12, 0.3, (0, 0.7, 0), f * (d / 2 - 0.02))
            write(m, body, "painted", front, center, cell, face=f, depth=0.25, z0=f * (d / 2 - 0.05), vertical=True, span=span)
            icon(m, pic, "painted", front, 0, icon_y, isize, face=f, depth=0.25, z0=f * (d / 2 - 0.05))
        box("painted", 0x2A2C30, (UP_W - 0.8, 0.8, d - 0.4), (0, UP_H - 0.8, 0))  # 頂蓋
    elif style == 1:  # 霓虹燈管：深色底板、燈管、管夾、變壓器盒、外框燈管
        d = 1.6
        box("painted", 0x14121C, (UP_W, UP_H, d), (0, 0, 0))
        color = NEON[i % len(NEON)]
        for f in (1, -1):
            write(m, body, "glow", color, center, cell, face=f, z0=f * d / 2, vertical=True, tube=0.26, span=span)
            icon(m, pic, "glow", NEON[(i + 1) % len(NEON)], 0, icon_y, isize, face=f, z0=f * d / 2, tube=0.26)
            ring = [(-UP_W / 2 + 0.7, 0.7), (UP_W / 2 - 0.7, 0.7), (UP_W / 2 - 0.7, UP_H - 0.7), (-UP_W / 2 + 0.7, UP_H - 0.7), (-UP_W / 2 + 0.7, 0.75)]
            tube_line(m, "glow", NEON[(i + 2) % len(NEON)], ring, 0.18, f, f * (d / 2 + 0.4))
            for y in (2, UP_H / 2, UP_H - 2):
                box("metal", 0xBFC8D0, (0.5, 0.5, 0.6), (-UP_W / 2 + 0.7, y - 0.25, f * (d / 2 + 0.3)))
        box("metal", 0x6A6E74, (2.2, 3.2, 1.4), (-UP_W / 2 - 0.2, -3.6, 0))  # 變壓器盒
        box("metal", 0x3A3C40, (0.3, 3.2, 0.3), (-UP_W / 2 + 0.4, -3.2, 0))
    elif style == 2:  # 立體發光字：方管鐵架＋背板，一字一塊
        d = 1.2
        for x in (-UP_W / 2 + 0.6, UP_W / 2 - 0.6):
            box("metal", STEEL, (0.8, UP_H + 1.2, 0.8), (x, -0.6, 0))
        box("painted", back if not bright(back) else 0x1D2A44, (UP_W - 0.4, UP_H - 1, d), (0, 0.5, 0))
        lit = front if bright(front) else 0xFFF4D6
        for f in (1, -1):
            write(m, body, "glow", lit, center, cell, face=f, depth=0.7, z0=f * d / 2, vertical=True, back=("painted", 0x202226), span=span)
            icon(m, pic, "glow", 0xFFD35A, 0, icon_y, isize, face=f, depth=0.5, z0=f * d / 2)
    else:  # 烤漆鐵板加一圈跑馬燈泡（飽和的紅、藍、黃底）
        d = 1.4
        back, front = BULB_COLORS[(i // 4) % 3]
        box("painted", back, (UP_W, UP_H, d), (0, 0, 0))
        for f in (1, -1):  # 烤漆面微微透光，夜裡顏色才夠飽和
            box("glow", dim(back), (UP_W - 0.6, UP_H - 0.6, 0.06), (0, 0.3, f * (d / 2 + 0.02)))
        frame("metal", 0xD8B060, UP_W - 0.2, UP_H - 0.2, d + 0.4, 0.35, (0, 0.1, 0))
        for f in (1, -1):
            write(m, body, "glow", front, center, cell * 0.92, face=f, depth=0.35, z0=f * d / 2, vertical=True, span=span)
            icon(m, pic, "glow", front, 0, icon_y, isize * 0.9, face=f, depth=0.35, z0=f * d / 2)
        bulbs(UP_W - 1.6, UP_H - 1.6, 0.8, 0, 3.2, length=d + 0.5)  # 燈泡穿過鐵板，兩面都看得到
    brackets((UP_H - 3, 4))
    m.flush()


# ---------- 橫式招牌：貼在騎樓上方的牆面，背面貼牆 ----------
def long_layout(i, body):
    """橫式版面：字高占板高 76%，圖案在左，字距撐到板寬約 78%；字少的右邊加一行小副標。"""
    cell = LONG_H * 0.76
    isize = cell * 0.95
    sub = SUBTITLE[i % len(SUBTITLE)] if len(body.replace(" ", "")) <= 3 else None
    sub_cell = LONG_H * 0.3
    sub_w = text_width(sub, sub_cell, 1.05) if sub else 0
    extra = isize + 1.2 + (sub_w + 1.4 if sub else 0)
    target = LONG_W * 0.78
    base = text_width(body, cell, 1.0)
    spacing = max(1.05, min(1.7, (target - extra) / base))
    tw = base * spacing
    if tw + extra > LONG_W * 0.86:  # 太長就縮字
        cell *= (LONG_W * 0.86 - extra) / tw
        isize = min(isize, cell * 1.1)
        tw = text_width(body, cell, spacing)
    left = -(tw + extra) / 2
    icon_x = left + isize / 2
    text_x = left + isize + 1.2 + tw / 2
    sub_x = text_x + tw / 2 + 1.4 + sub_w / 2
    return cell, spacing, isize, icon_x, text_x, sub, sub_cell, sub_x


def long_sign(i):
    body = TEXT["long"][i]
    back, front = SIGN_COLORS[(i * 3 + 1) % len(SIGN_COLORS)]
    style = i % 4
    m = Mesh()
    cell, spacing, isize, icon_x, text_x, sub, sub_cell, sub_x = long_layout(i, body)
    cy = LONG_H / 2
    pic = LONG_ICON[i]

    def put(key, color, z0, depth=0.3, tube=0.0, back_=None, accent=None):
        write(m, body, key, color, (text_x, cy), cell, depth=depth, z0=z0, tube=tube, spacing=spacing, back=back_)
        if pic:
            icon(m, pic, key, accent or color, icon_x, cy, isize, depth=depth, z0=z0, tube=tube)
        if sub:
            write(m, sub, key, accent or color, (sub_x, cy), sub_cell, depth=depth * 0.7, z0=z0, tube=tube * 0.6, spacing=1.05)

    if style == 0:  # 壓克力燈箱
        d = 2.0
        box("metal", ALU, (LONG_W, LONG_H, d), (0, 0, d / 2))
        box("glow", back, (LONG_W - 1, LONG_H - 1, 0.1), (0, 0.5, d + 0.02))
        frame("metal", 0xDADDE0, LONG_W - 1.2, LONG_H - 1.2, 0.14, 0.3, (0, 0.6, 0), d + 0.08)
        put("painted", front, d + 0.07)
    elif style == 1:  # 霓虹燈管
        d = 1.0
        box("painted", 0x14121C, (LONG_W, LONG_H, d), (0, 0, d / 2))
        put("glow", NEON[i % len(NEON)], d, tube=0.24, accent=NEON[(i + 1) % len(NEON)])
        ring = [(-LONG_W / 2 + 0.6, 0.6), (LONG_W / 2 - 0.6, 0.6), (LONG_W / 2 - 0.6, LONG_H - 0.6), (-LONG_W / 2 + 0.6, LONG_H - 0.6), (-LONG_W / 2 + 0.6, 0.65)]
        tube_line(m, "glow", NEON[(i + 3) % len(NEON)], ring, 0.16, 1, d + 0.35)
        for x in (-LONG_W / 2 + 0.6, 0, LONG_W / 2 - 0.6):
            box("metal", 0xBFC8D0, (0.5, 0.5, 0.5), (x, 0.35, d + 0.25))
        box("metal", 0x6A6E74, (3.2, 2.2, 1.2), (LONG_W / 2 - 3, LONG_H + 0.1, 0.6))  # 變壓器盒放在頂上
    elif style == 2:  # 立體發光字：方管鐵架＋深色背板
        d = 0.8
        box("metal", STEEL, (LONG_W, 0.6, 1.4), (0, 0, 0.7))
        box("metal", STEEL, (LONG_W, 0.6, 1.4), (0, LONG_H - 0.6, 0.7))
        panel = back if not bright(back) else 0x1D3F8A
        box("painted", panel, (LONG_W - 1, LONG_H - 1.2, d), (0, 0.6, 1.4 + d / 2 - 0.4))
        put("glow", front if bright(front) else 0xFFF4D6, 1.4 + d - 0.4, depth=0.8, back_=("painted", 0x202226), accent=0xFFD35A)
    else:  # 烤漆鐵板加跑馬燈泡（飽和的紅、藍、黃底）
        d = 1.0
        back, front = BULB_COLORS[(i // 4) % 3]
        box("painted", back, (LONG_W, LONG_H, d), (0, 0, d / 2))
        box("glow", dim(back), (LONG_W - 0.6, LONG_H - 0.6, 0.06), (0, 0.3, d + 0.02))  # 烤漆面微微透光
        frame("metal", 0xD8B060, LONG_W - 0.2, LONG_H - 0.2, d + 0.3, 0.3, (0, 0.1, d / 2))
        put("glow", front, d, depth=0.35)
        bulbs(LONG_W - 1.2, LONG_H - 1.2, 0.6, d + 0.15, 2.4)
    m.flush()


def rooftop():
    """飯店屋頂的大型立體發光字：鋼構桁架，字一塊一塊鎖在上面，寬 100、高 22。"""
    body = TEXT["long"][31]
    m = Mesh()
    W, H = 100.0, 22.0
    for y in (1.0, H - 3):
        box("metal", STEEL, (W, 0.8, 0.8), (0, y, -1.2))
    for k in range(11):
        x = -W / 2 + W * k / 10
        box("metal", STEEL, (0.8, H, 0.8), (x, 0, -1.2))
        if k < 10:
            add("metal", STEEL, c.box("d", (0.4, 21.0, 0.4), (x + W / 20, H / 2 - 1, -1.2), (0, 0, 0.42 if k % 2 else -0.42), 0))
        box("metal", 0x3A3C40, (0.6, 0.6, 5), (x, 0, -3.4))  # 往後拉的斜撐腳
    cell = min(H * 0.86, W / (len(body) * 1.12))
    write(m, body, "glow", 0xFFFFFF, (0, H / 2 + 0.5), cell, depth=1.6, z0=-0.6, spacing=1.12, back=("painted", 0x2A2C30))
    m.flush()


def parking():
    """停車塔的燈箱：上面一個大 P，下面「停車場」，20×20。"""
    m = Mesh()
    box("metal", ALU, (20, 20, 1.8), (0, 0, 0.9))
    box("glow", 0x1B4FA0, (19, 19, 0.1), (0, 0.5, 1.82))
    write(m, "P", "glow", 0xFFFFFF, (0, 12.5), 11, depth=0.4, z0=1.8)
    write(m, "停車場", "glow", 0xFFFFFF, (0, 3.6), 4.4, depth=0.3, z0=1.8)
    m.flush()


def hall_name():
    """音樂廳名牌：深色石材背牆、矮基座，暖色金屬字，字後面一圈背光，寬 120、高約 19。"""
    m = Mesh()
    box("concrete", 0x8A857C, (124, 4, 4), (0, 0, 0))
    box("stone", 0x24262C, (120, 19, 1.6), (0, 4.5, 0))
    box("metal", 0x6A6460, (121, 0.6, 2.0), (0, 23.4, 0))
    zh, en = TEXT["hall"].split("\u3000")
    # 接頭加圓頭，金屬字的轉角和端點才不會有尖刺
    write(m, zh, "metal", 0xD8B070, (0, 17.4), 8.4, depth=0.9, z0=0.8, back=("glow", 0xFFC878), joints=True)
    write(m, en, "metal", 0xD8B070, (0, 8.6), 4.6, depth=0.6, z0=0.8, spacing=1.05, back=("glow", 0xFFC878), joints=True)
    m.flush()


def station_name():
    """捷運站名牌：藍底白字的導引燈箱，64×16，原點在中心。"""
    m = Mesh()
    box("metal", ALU, (64, 16, 2.4), (0, -8, 0))
    box("glow", 0x1A5BB0, (62.6, 14.6, 0.1), (0, -7.3, 1.22))
    box("glow", 0xFFFFFF, (62.6, 0.6, 0.12), (0, -4.2, 1.24))  # 中線白條
    zh, en = TEXT["station"].split("\u3000")
    write(m, zh, "glow", 0xFFFFFF, (0, 2.4), 7.2, depth=0.3, z0=1.22, joints=True)
    write(m, en, "glow", 0xFFFFFF, (0, -5.6 - 0.2), 3.0, depth=0.25, z0=1.22, spacing=1.02, joints=True)
    box("painted", 0x2A2C30, (64, 1.2, 2.6), (0, 8, 0))  # 頂蓋
    m.flush()


MODELS = {f"sign-u{i}": (lambda i=i: upright(i)) for i in range(16)}
MODELS.update({f"sign-l{i}": (lambda i=i: long_sign(i)) for i in range(31)})
MODELS.update({"sign-l31": rooftop, "sign-park": parking, "hall-name": hall_name, "station-name": station_name})

sc.run(MODELS, lambda name: name.startswith("sign-"))
