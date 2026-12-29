"""海灣環道的建築模型：白牆屋三款、海邊小店（house_kit 擬真版）、陽傘、碼頭、燈塔、修道院。

用法：blender -b --factory-startup --python bay.py -- 輸出.scene.json
座標和遊戲一樣（y 向上、正面朝 +z），佔地範圍與門面方向對齊舊版，擺放位置不用改。
房子與小店用 house_kit.py 建（精緻版寫進 bay.bin，-low 版另外寫進 homes-low.bin）；
陽傘、碼頭、燈塔、修道院沿用 scene_common 的舊流程，這次不改造型。
材質鍵 '*' 吃主色（牆色）、'^' 吃輔色（拱邊、踢腳帶、布棚條紋）。
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene_common import *  # noqa: E402,F401,F403
import house_kit as hk  # noqa: E402

# ---------- 房子（house_kit） ----------
# 一個單位約 10 公分，一層樓 27。三棟刻意做成不同的量體、屋頂、陽台與樓梯，不是同一個盒子換窗戶。
FH = 27
WALL = 0xf4efe4
TILE = hk.TILE_NEUTRAL   # 陶瓦的顏色由照片材質決定，頂點色只給中性淺暖色與逐片色差


def villa0():
    """主參考：拱形入口門廊、外圍一圈平滑拱邊、墨綠雙開格子門、鑄鐵弧形陽台、九重葛從牆角爬上陽台。
    主屋兩層四坡頂，右邊接一個退後的一層側翼，上面是露台。"""
    a = hk.volume("wall*", 40, 2 * FH, 34, (-7, 0, -4), WALL, fine_sides=(0, 3))
    b = hk.volume("wall*", 17, FH + 3, 28, (20.5, 0, -7), WALL, fine_sides=(0, 1))
    fa, fb = a.face(0), b.face(0)
    # 一樓：深退的拱形門廊、兩側拱窗
    hk.door(fa, 0, 0.2, 12, 21, "round", color=0x2f5a3e, steps=2, seed=1, recess=5.0)
    hk.window(fa, -13.5, 7, 8, 14, "round", frame=0xf2efe6, sash=0x2f5a3e, behind="curtains", seed=2)
    hk.window(fa, 13, 7, 8, 14, "round", sash=0x2f5a3e, behind="blind", seed=3)
    hk.band(fa, -20, -6.6, 3.2)
    hk.band(fa, 6.6, 20, 3.2)
    # 二樓：兩扇落地格子門開向弧形鐵陽台，右邊一扇小窗
    hk.balcony_slab(fa, -6.5, FH + 0.4, 24, depth=5.5, corbels=4)
    hk.iron_railing(fa, -6.5, FH + 0.4, 24, depth=5.5, h=8.5, belly=1.4)
    hk.door(fa, -12.5, FH + 0.4, 8, 19, "round", color=0x2f5a3e, steps=0, seed=4)
    hk.door(fa, -0.5, FH + 0.4, 8, 19, "round", color=0x2f5a3e, steps=0, seed=5)
    hk.window(fa, 13, FH + 7, 7, 12, "round", sash=0x2f5a3e, behind="sheer", seed=6)
    hk.lamp(fa, 8.5, 16)
    # 九重葛：從門廊左邊的牆角爬上陽台
    hk.climber(fa, -19, 0, -15, FH + 9, seed=11, width=4.4, density=1.0)
    hk.planter(tuple(fa.at(-17.5, 0, 3.2)), 2.2, 3.4, seed=12, color=0xeae4d8, flowers=(0xc8287a, 0xd83a8c))
    hk.planter(tuple(fa.at(8.5, 0, 6.5)), 2.2, 3.4, seed=13, color=0xeae4d8, plant="palm")
    # 左側：百葉一扇全開、一扇半開，電表、冷氣、管線
    fl = a.face(3)
    hk.window(fl, -8, 7, 7, 12, "flat", sash=0x2f5a3e, shutter="open", shutter_color=0x2f5a3e, behind="blind-low", seed=21)
    hk.window(fl, 8, 7, 7, 12, "flat", shutter="half", shutter_color=0x2f5a3e, behind="dark", seed=22)
    hk.window(fl, -8, FH + 7, 7, 12, "segment", sash=0x2f5a3e, behind="curtains", seed=23)
    hk.window(fl, 8, FH + 7, 7, 12, "segment", shutter="open", shutter_color=0x2f5a3e, behind="blind-high", seed=24)
    hk.band(fl, -17, 17, 3.2)
    hk.meter_box(fl, 0.5, 5)
    hk.ac_unit(fl, 1, FH + 2)
    hk.pipe_run(fl, [(-15, 0.5, 0.5), (-15, FH - 2, 0.5), (-4, FH - 2, 0.5)], 0.3)
    # 主屋右側（側翼上面那一截）與後面
    fr = a.face(1)
    hk.window(fr, 4, FH + 7, 7, 12, "round", detail=False, seed=31)
    hk.window(fr, -9, FH + 7, 7, 12, "round", detail=False, seed=32)
    fbk = a.face(2)
    for i, x in enumerate((-12, 0, 12)):
        hk.window(fbk, x, 7, 6, 11, "flat", surround=False, detail=False, seed=40 + i)
        hk.window(fbk, x, FH + 7, 6, 11, "flat", surround=False, detail=False, seed=43 + i)
    hk.cornice(a, FH - 1.2)
    hk.hip_roof(a, 14, over=4.0, color=TILE, seed=5, down=(0.04,))
    hk.chimney(-18, -12, 2 * FH + 4, 18)
    # 側翼：拱窗、平屋頂露台（女兒牆＋鐵欄杆）
    hk.window(fb, 0, 6, 8, 13, "round", sash=0x2f5a3e, behind="curtain-left", seed=51)
    hk.band(fb, -8.5, 8.5, 3.2)
    fr2 = b.face(1)
    hk.window(fr2, -4, 6, 7, 12, "flat", sash=0x2f5a3e, behind="blind", seed=52)
    hk.band(fr2, -14, 14, 3.2)
    hk.parapet(b, 3.5)
    hk.iron_railing(hk.Facade(0, 14, (20.5, FH + 6.5, -7)), 0, 0, 16, depth=0.6, h=6, belly=0, scrolls=False, side_returns=False)
    hk.planter(tuple(fb.at(-4, FH + 3.5, -4)), 1.8, 2.8, seed=55, color=0xb0623c, flowers=(0xe85a3a, 0xf2b632))


def villa1():
    """參考 0ea87f：三層高的方正量體、平屋頂女兒牆與木棚架；一樓水平勾縫，拱窗深退、木捲簾每扇放下的高度都不同；
    正面左邊凸出兩層的窗樓，頂上是石欄杆露台；右側一座較矮的樓梯間，樓梯窗高低錯開。"""
    a = hk.volume("wall*", 32, 3 * FH, 32, (-4, 0, -2), WALL, fine_sides=(0, 3))
    e = hk.volume("wall*", 14, 2 * FH, 6, (-12, 0, 17), WALL, fine_sides=(0, 3))
    t = hk.volume("wall*", 11, 2 * FH + 10, 15, (17.5, 0, -6), WALL, fine_sides=(0, 1))
    fa, fe, ft = a.face(0), e.face(0), t.face(0)
    # 窗樓正面
    hk.window(fe, 0, 6, 9, 15, "round", sash=0x6a4a30, behind="blind-low", seed=101)
    hk.window(fe, 0, FH + 6, 8, 14, "round", sash=0x6a4a30, behind="blind", seed=102)
    hk.rustication(fe, -7, 7, 0, FH - 1.5, holes=[(0, 6, 9, 15)])
    fel = e.face(3)
    hk.window(fel, 0, FH + 8, 3.4, 10, "round", sash=0x6a4a30, behind="blind-high", seed=103, sill=False)
    hk.cornice(e, 2 * FH - 1.4, depth=1.2, h=1.4)
    hk.stone_balustrade(hk.Facade(0, 3.0, (-12, 2 * FH, 17)), 0, 0, 14, depth=0.6, h=6.5)
    hk.stone_balustrade(hk.Facade(-math.pi / 2, 7.0, (-12, 2 * FH, 17)), 1.5, 0, 6, depth=0.6, h=6.5, ends=False)
    hk.stone_balustrade(hk.Facade(math.pi / 2, 7.0, (-12, 2 * FH, 17)), -1.5, 0, 6, depth=0.6, h=6.5, ends=False)
    hk.planter(tuple(fe.at(-4, 2 * FH, -2.5)), 1.6, 2.6, seed=104, color=0xb0623c, flowers=(0xe85a3a, 0xf2b632))
    # 主屋正面：門、二樓窗、三樓開向露台的門與石欄杆陽台
    hk.door(fa, 5, 0.2, 9, 19, "round", color=0x6a4a30, glazed=False, steps=2, seed=105)
    hk.rustication(fa, -3, 12, 0, FH - 1.5, holes=[(5, 0, 9, 19)])
    hk.window(fa, 5, FH + 6, 8, 14, "round", sash=0x6a4a30, behind="blind-high", seed=106)
    hk.door(fa, -12, 2 * FH + 0.4, 7, 17, "round", color=0x6a4a30, steps=0, seed=107)
    hk.window(fa, 5, 2 * FH + 6, 7, 12, "flat", shutter="open", shutter_color=0x6a4a30, behind="curtains", seed=108)
    hk.balcony_slab(fa, 5, 2 * FH + 0.4, 13, depth=4.6, corbels=3)
    hk.stone_balustrade(fa, 5, 2 * FH + 0.4, 13, depth=4.6, h=6.5)
    hk.planter(tuple(fa.at(11.5, 0, 3)), 2.0, 3.0, seed=109, color=0xeae4d8, plant="palm")
    # 左側：三層、一樓勾縫
    fl = a.face(3)
    for i, (x, kind, beh) in enumerate([(-8, "round", "blind"), (8, "round", "blind-low")]):
        hk.window(fl, x, 6, 8, 14, kind, sash=0x6a4a30, behind=beh, seed=110 + i)
        hk.window(fl, x, FH + 6, 8, 14, kind, sash=0x6a4a30, behind=("blind-high", "sheer")[i], seed=112 + i)
        hk.window(fl, x, 2 * FH + 6, 7, 12, "flat", shutter=("half", "open")[i], shutter_color=0x6a4a30, behind="dark", seed=114 + i)
    hk.rustication(fl, -16, 16, 0, FH - 1.5, holes=[(-8, 6, 8, 14), (8, 6, 8, 14)])
    hk.ac_unit(fl, 0, FH + 2)
    hk.meter_box(fl, 0, 6)
    hk.cornice(a, FH - 1.2, depth=1.4, h=1.2)
    # 樓梯間：樓梯窗高低錯開
    hk.door(ft, 0, 0.2, 6, 15, "flat", color=0x6a4a30, glazed=True, steps=1, seed=120)
    hk.window(ft, 0, FH + 2, 4, 9, "round", sash=0x6a4a30, behind="dark", seed=121, sill=False)
    ftr = t.face(1)
    hk.window(ftr, 2, 10, 4, 9, "round", sash=0x6a4a30, behind="dark", seed=122, sill=False)
    hk.window(ftr, -2, FH + 14, 4, 9, "round", sash=0x6a4a30, behind="dark", seed=123, sill=False)
    hk.parapet(t, 3.0)
    hk.pipe_run(ftr, [(6, 2 * FH + 9, 0.5), (6, 0.5, 0.5)], 0.45, 0x8f9496)
    # 後面與右側看不清楚的窗
    fbk = a.face(2)
    for i, x in enumerate((-8, 8)):
        for k in range(3):
            hk.window(fbk, x, k * FH + 7, 6, 11, "flat", surround=False, detail=False, seed=130 + i * 3 + k)
    fr = a.face(1)
    hk.window(fr, 10, 2 * FH + 6, 6, 11, "flat", surround=False, detail=False, seed=140)
    # 屋頂：女兒牆、木棚架、熱水器
    hk.parapet(a, 4.0)
    top = 3 * FH + 0.5
    for x in (-16, -2):
        for z in (-12, 4):
            hk.emit("timber", 0x7a5232, hk.bevel_box(1.2, 13, 1.2, 0.15, (x, top, z)))
    for z in (-12, 4):
        hk.emit("timber", 0x7a5232, hk.bevel_box(17, 1.3, 1.3, 0.15, (-9, top + 13, z)))
    for i in range(0 if hk.is_low() else 8):
        hk.emit("timber", hk.shade(0x7a5232, 0.92 + 0.08 * (i % 2)), hk.bevel_box(0.9, 0.9, 20, 0.12, (-17 + i * 16 / 7, top + 14.3, -4)))
    hk.foliage((-14, top + 14.5, -2), (5, 1.2, 7), 120, 150, flowers=(0xd83a8c, 0xc8287a), flower_ratio=0.3, hang=0.4)
    hk.emit("paint", 0xd8d8d2, hk.tube([(4, top + 6, -12), (10, top + 6, -12)], 2.4, 16))
    hk.emit("paint", 0x2d3540, hk.transform(hk.cuboid(-3.5, 3.5, -0.3, 0.3, -3, 3), hk.rot(rx=-0.6), (7, top + 4, -5)))


def villa2():
    """參考 1b1580 與 008af4：兩層人字頂（簷口一排圓瓦頭），一條沿著側翼往上彎的實心抹灰外梯接到木梁頭陽台；
    一樓一對共用細柱的拱窗、小條紋布棚；右後方一層側翼是平屋頂露台。"""
    a = hk.volume("wall*", 44, 2 * FH, 32, (-2, 0, -3), WALL, gable=(13, True), fine_sides=(0, 3))
    w = hk.volume("wall*", 20, FH + 2, 22, (30.5, 0, -8), WALL, fine_sides=(0, 1))
    fa, fw = a.face(0), w.face(0)
    # 一樓：木門、成對拱窗＋細柱、右邊有小布棚的窗
    hk.door(fa, -14, 0.2, 9, 19, "round", color=0x6a4228, glazed=False, steps=2, seed=201)
    hk.window(fa, -2.6, 7, 6, 13, "round", surround=False, sash=0x6a4228, behind="curtains", seed=202, panes=(1, 3))
    hk.window(fa, 4.6, 7, 6, 13, "round", surround=False, sash=0x6a4228, behind="blind", seed=203, panes=(1, 3))
    hk.colonnette(fa, 1.0, 7, 10)
    hk.emit("wall^", 0xf6f2ea, hk.sweep([(x + 1.0, y + 7) for x, y in hk.outline(16, 15, "round")][2:], [(0.0, -0.05), (1.3, -0.05), (1.3, 0.25), (0.1, 0.4)], closed=False), fa, weather=a)
    hk.window(fa, 14, 7, 7, 12, "flat", sash=0x6a4228, behind="sheer", seed=204)
    hk.awning(fa, 14, 22.5, 11, depth=4.5, drop=3.2, stripes=6, valance=1.2, scallop=0.4, sag=0.25)
    hk.band(fa, -22, 22, 2.6, key="ashlar", color=0xd8d0c0)
    # 二樓：木梁頭陽台、落地門、窗
    hk.balcony_slab(fa, 10, FH + 0.4, 20, depth=5.5, beams=True, color=0xe2dccd)
    hk.iron_railing(fa, 8.8, FH + 0.4, 17.6, depth=5.5, h=8.0, belly=0, scrolls=False, step=1.4, side_returns=False)
    hk.door(fa, 6, FH + 0.4, 7, 18, "segment", color=0x6a4228, steps=0, seed=205)
    hk.window(fa, 15.5, FH + 7, 6, 11, "segment", sash=0x6a4228, shutter="half", shutter_color=0x6a4228, behind="blind-low", seed=206)
    hk.window(fa, -14, FH + 7, 7, 12, "round", sash=0x6a4228, behind="curtain-left", seed=207)
    hk.window(fa, -3, FH + 7, 7, 12, "round", sash=0x6a4228, shutter="open", shutter_color=0x6a4228, behind="blind-high", seed=208)
    hk.climber(fa, -21, 0, -19, FH + 12, seed=209, flowers=(0xe86aa0, 0xd84a8a), width=3.4, density=0.8)
    # 外梯：從側翼前面的地上往左彎上來，接到陽台右端
    hk.curved_stair([(43, 25), (38, 22.5), (31, 18.5), (24.5, 16.5), (21.2, 15.6)], width=4.6, rise=FH + 0.4, steps=15, side=1, wall_h=4.2)
    hk.planter((44.5, 0, 21), 1.8, 2.8, seed=210, color=0xb0623c, plant="palm")
    # 左邊山牆
    fl = a.face(3)
    hk.window(fl, -6, 7, 7, 12, "flat", sash=0x6a4228, shutter="open", shutter_color=0x6a4228, behind="dark", seed=211)
    hk.window(fl, 7, 7, 7, 12, "flat", sash=0x6a4228, behind="blind", seed=212)
    hk.window(fl, 0, FH + 7, 7, 12, "round", sash=0x6a4228, behind="sheer", seed=213)
    hk.window(fl, 0, 2 * FH + 2.5, 3.6, 6, "round", sash=0x6a4228, behind="dark", seed=214, sill=False, surround=False)
    hk.ac_unit(fl, -10, FH + 3)
    hk.pipe_run(fl, [(12, 0.5, 0.5), (12, FH + 2, 0.5)], 0.3)
    hk.cornice(a, FH - 1.2, depth=1.2, h=1.1, sides=(0, 3))
    hk.gable_roof(a, over=4.0, rake=2.5, color=hk.TILE_NEUTRAL, seed=21, down=(0.03, 0.97))
    hk.chimney(-12, -12, 2 * FH + 6, 14)
    # 背面看不清楚的窗
    fb = a.face(2)
    for i, x in enumerate((-12, 0, 12)):
        hk.window(fb, x, 7, 6, 11, "flat", surround=False, detail=False, seed=220 + i)
        hk.window(fb, x, FH + 7, 6, 11, "flat", surround=False, detail=False, seed=223 + i)
    # 側翼：拱窗、平屋頂露台與鐵欄杆
    hk.window(fw, -2, 6, 8, 13, "round", sash=0x6a4228, behind="curtains", seed=230)
    fwr = w.face(1)
    hk.window(fwr, 0, 6, 7, 12, "round", sash=0x6a4228, shutter="half", shutter_color=0x6a4228, behind="dark", seed=231)
    hk.parapet(w, 3.0)
    hk.iron_railing(hk.Facade(0, 11, (30.5, FH + 5.9, -8)), 0, 0, 19, depth=0.6, h=6, belly=0, scrolls=False, side_returns=False)
    hk.planter(tuple(fw.at(-6, FH + 2.9, -3)), 1.8, 2.6, seed=232, color=0xb0623c, flowers=(0xf2b632, 0xe85a3a))


def shop():
    """參考 981351：架高木平台上的白牆小店，深色木店面、整排大玻璃與退進去的門、波浪垂邊的條紋布棚（吃輔色）、
    木桶盆栽、側面百葉窗，牆邊靠著幾塊衝浪板。"""
    rnd = random.Random(3)
    # 木平台：一片片木板留縫、底下的梁與木樁
    if hk.is_low():
        hk.emit("timber", 0xa08058, hk.cuboid(-23, 23, 3.4, 6.0, -17, 17, skip=("bottom",)))
    for i in range(0 if hk.is_low() else 12):
        hk.emit("timber", hk.shade(0xa8855a, 0.88 + rnd.random() * 0.2), hk.bevel_box(3.55, 1.3, 34, 0.15, (-21.1 + i * 3.84, 4.7, 0)), jitter=0.05)
    for z in () if hk.is_low() else (-14, 0, 14):
        hk.emit("timber", 0x6e5236, hk.bevel_box(46, 1.6, 1.6, 0.2, (0, 3.1, z)))
    for x in (-20, -7, 7, 20):
        for z in (-14, 14):
            v, f = hk.lathe([(1.5, 0), (1.35, 12), (1.25, 13.6)] if not hk.is_low() else [(1.4, 0), (1.3, 13.6)], 4 if hk.is_low() else 12)
            hk.emit("timber", 0x7b5d3c, ([(p[0] + x, p[1] - 9, p[2] + z) for p in v], f))
    for i in range(3):
        hk.emit("timber", hk.shade(0x8a6a44, 1 - i * 0.05), hk.bevel_box(10, 1.2, 2.6, 0.15, (-16, 4.6 - (i + 1) * 1.8, 18.2 + i * 2.4)))
    b = hk.volume("wall*", 34, 24, 22, (-2, 6, -3), WALL, below=1.0, fine_sides=(0, 1, 3))
    fb = b.face(0)
    hk.shopfront(fb, 0, 0, 26, 17, door_at=0.62, seed=301)
    hk.awning(fb, 0, 21.5, 30, depth=8.5, drop=4.8, stripes=12, valance=1.9, scallop=0.6, sag=0.5)
    hk.emit("paint", 0xf2ede2, hk.bevel_box(18, 3.2, 0.8, 0.2, (0, 23, 0)), fb)   # 空白的招牌板（不寫字）
    hk.lamp(fb, -15, 15)
    hk.lamp(fb, 15, 15)
    hk.planter(tuple(fb.at(15.5, 0, 4.5)), 2.1, 3.6, seed=302, plant="barrel")
    hk.planter(tuple(fb.at(-15.5, 0, 4.5)), 1.7, 2.6, seed=303, color=0xb0623c, flowers=(0xe85a3a, 0xf2b632))
    for side, seed in ((1, 310), (3, 311)):
        f = b.face(side)
        hk.window(f, -3, 7, 7, 10, "flat", sash=0x3f6f86, shutter="open" if side == 1 else "half", shutter_color=0x3f6f86, behind="curtains", seed=seed)
    hk.ac_unit(b.face(3), 6, 15)
    hk.meter_box(b.face(1), 7, 4)
    fbk = b.face(2)
    hk.window(fbk, 6, 8, 6, 9, "flat", surround=False, detail=False, seed=320)
    hk.cornice(b, 22.4, depth=1.4, h=1.4)
    hk.parapet(b, 3.0)
    if not hk.is_low():
        # 平台兩側的木欄杆（木柱＋兩道麻繩）
        for x in (-22.4, 22.4):
            posts = [hk.bevel_box(1.0, 8.0, 1.0, 0.15, (x, 6.0, z)) for z in (-15, -5, 5, 15)]
            hk.emit("timber", 0x7b5d3c, hk.merge(*posts))
            for yy in (9.5, 13.0):
                hk.emit("timber", 0xc8b48a, hk.tube([(x, yy - 0.4 * abs(math.sin(k / 6 * math.pi * 3)), -15 + 30 * k / 6) for k in range(7)], 0.22, 5))
        # 一組咖啡桌椅（鑄鐵）與空白的立牌（不寫字）
        tx, tz = 8.5, 13.0
        hk.emit("iron", 0x2a2c2e, hk.tube([(tx, 6.0, tz), (tx, 13.0, tz)], 0.3, 8))
        v, f = hk.lathe([(2.8, 0), (2.8, 0.3), (0.2, 0.32)], 20)
        hk.emit("paint", 0xe9e4da, ([(p[0] + tx, p[1] + 13.0, p[2] + tz) for p in v], f))
        v, f = hk.lathe([(2.0, 0), (0.3, 0.6)], 12)
        hk.emit("iron", 0x2a2c2e, ([(p[0] + tx, p[1] + 6.0, p[2] + tz) for p in v], f))
        for ang in (0.4, math.pi + 0.2):
            cx, cz = tx + math.cos(ang) * 4.2, tz + math.sin(ang) * 3.0
            legs = [hk.tube([(cx + dx, 6.0, cz + dz), (cx + dx * 0.8, 10.2, cz + dz * 0.8)], 0.16, 4) for dx, dz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            hk.emit("iron", 0x2a2c2e, hk.merge(*legs))
            hk.emit("timber", 0x8a6a44, hk.bevel_box(2.6, 0.4, 2.6, 0.12, (cx, 10.2, cz)))
            bx, bz = cx + math.cos(ang) * 1.3, cz + math.sin(ang) * 1.3
            hk.emit("iron", 0x2a2c2e, hk.tube([(bx - math.sin(ang) * 1.2, 10.4, bz + math.cos(ang) * 1.2), (bx - math.sin(ang) * 1.2, 14.0, bz + math.cos(ang) * 1.2), (bx + math.sin(ang) * 1.2, 14.0, bz - math.cos(ang) * 1.2), (bx + math.sin(ang) * 1.2, 10.4, bz - math.cos(ang) * 1.2)], 0.18, 5))
        board = hk.merge(hk.transform(hk.bevel_box(4.0, 6.5, 0.35, 0.1, (0, 0, 0)), hk.rot(rx=-0.22), (-8, 6.0, 15.2)),
                         hk.transform(hk.bevel_box(4.0, 6.5, 0.35, 0.1, (0, 0, 0)), hk.rot(rx=0.22), (-8, 6.0, 12.6)))
        hk.emit("timber", 0x5a4632, board)
        hk.emit("paint", 0x2c3330, hk.transform(hk.cuboid(-1.6, 1.6, 0.6, 5.6, 0.18, 0.24), hk.rot(rx=-0.22), (-8, 6.0, 15.2)))
    # 衝浪板靠在右側牆
    seg = 4 if hk.is_low() else 12
    for i, color in enumerate([0xf0c542, 0xe8604a, 0x4aa6c8]):
        z = -10 + i * 4.2
        line = [(0.2, -11), (2.4, -2), (1.4, 8.6), (0.2, 11)] if hk.is_low() else [(0.2, -11), (1.6, -8), (2.4, -2), (2.3, 4), (1.4, 8.6), (0.2, 11)]
        rings = [[(18.4 + math.cos(k / seg * math.tau) * r * 0.28 - y * 0.12, 17 + y, z + math.sin(k / seg * math.tau) * r * 0.62) for k in range(seg)] for y, r in [(q[1], q[0]) for q in line]]
        v = [p for ring in rings for p in ring]
        f = [[j * seg + k, j * seg + (k + 1) % seg, (j + 1) * seg + (k + 1) % seg, (j + 1) * seg + k] for j in range(len(rings) - 1) for k in range(seg)]
        hk.emit("paint", color, (v, f), sharp=60)


# ---------- 陽傘 ----------
def parasol():
    cyl("wood", 0xc9b48a, 0.7, 0.9, 31, (0, 0, 0), 8)
    profile = [(15.8, 0), (12.4, 3.2), (7.8, 5.8), (2.4, 8.2), (0.2, 9)]
    for i in range(8):
        rings = []
        for r, y in profile:
            out = []
            for k in range(4):
                a = (i + k / 3) / 8 * TAU
                dip = -1.6 * math.sin(k / 3 * math.pi) * (r / 15.8)
                out.append((math.cos(a) * r, 23.4 + y + dip * 0.5, math.sin(a) * r))
            rings.append(out + [(x, yy - 0.35, z) for x, yy, z in reversed(out)])
        add("smooth*" if i % 2 else "smooth^", 0xffffff, c.loft_rings("cloth", rings, 0))
        a = i / 8 * TAU
        add("wood", 0xb99a6a, c.capsule("rib", (0, 29, 0), (math.cos(a) * 15.6, 23.2, math.sin(a) * 15.6), 0.3, 0, 4))
    cyl("painted", 0xd9d4c8, 0.3, 0.9, 3.4, (0, 31.8, 0), 6)
    for z in (-11, 11):
        for x in (-3.4, 3.4):
            box("wood", 0xb99a6a, (0.8, 0.9, 18), (x, 2.2, z), None, 0.2)
            for dz in (-7, 7):
                box("wood", 0x9a7c50, (0.8, 2.4, 0.8), (x, 0, z + dz))
        add("smooth", 0xf3efe6, c.box("seat", (6.2, 0.6, 12), (0, 3.2, z + 2.4), None, 0), 0.2)
        add("smooth", 0xf3efe6, c.box("back", (6.2, 0.6, 7), (0, 5.2, z - 6.4), (0.62, 0, 0), 0), 0.2)


# ---------- 碼頭 ----------
def pier():
    rnd = random.Random(11)
    for i in range(31):
        box("wood", shade(0x9a7a52, 0.86 + rnd.random() * 0.22), (14 + rnd.random() * 0.6, 1.2, 3), (0, 6.4, 1.8 + i * 3.2), None, 0.25)
    for x in (-5, 5):
        box("wood", 0x6e5236, (1.6, 1.8, 100), (x, 4.6, 50), None, 0.2)
    for z in range(4, 100, 11):
        for x in (-6.4, 6.4):
            cyl("wood", 0x6e5236, 1.2, 1.4, 17, (x, -8, z), 8, bevel=0.3)
        box("wood", 0x5e452c, (15, 1.2, 1.6), (0, 3.4, z), None, 0.2)
    for z in range(10, 100, 30):
        for x in (-7.4, 7.4):
            lathe("painted", 0x2a2d31, [(1.4, 0), (1, 1), (1.1, 2.4), (1.7, 2.8), (1.2, 3.4), (0.1, 3.6)], (x, 7.6, z), 8)
    for z in (20, 62):
        cyl("painted", 0x3a3d42, 0.45, 0.65, 22, (6.6, 7.6, z), 6)
        box("painted", 0x3a3d42, (2.6, 0.5, 0.5), (5.6, 29, z))
        lathe("glow", 0xfff1c0, [(0.5, 0), (1.2, 0.3), (1.2, 2), (0.5, 2.4)], (4.6, 26.4, z), 8)
        lathe("painted", 0x3a3d42, [(1.8, 0), (0.2, 1.4)], (4.6, 28.8, z), 8)
    for x, z, s in [(-2, 42, 6), (2.4, 46.5, 4.6)]:
        box("wood", 0xb08a58, (s, s * 0.85, s), (x, 7.6, z), None, 0.45)
    for x, z in [(-4.6, 84), (-2, 86.6), (4, 74)]:
        lathe("painted", 0x2f6f9a, [(1.6, 0), (2.1, 1.4), (2.1, 3.6), (1.6, 5)], (x, 7.6, z), 10, 0.2)
    wall = block("wood", 0xe9e4d6, 30, 24, 22, (0, 4, -16))
    for side in (1, 2, 3):
        window(wall, Face(side, 15 if side % 2 else 11, (0, 4, -16)), 0, 8, 7, 10, False, 0x4a5a46)
    window(wall, Face(0, 11, (0, 4, -16)), 0, 2.4, 12, 18, False, door=True)
    gable_roof(30, 22, 28, 9, 4, 0x55705a, (0, 0, -16), along_x=False)
    for k in (-1, 1):
        for p in range(len(parts)):
            if parts[p][0] == "plaster*":
                parts[p] = ("wood", 0xe9e4d6, parts[p][2])


# ---------- 燈塔 ----------
def lighthouse():
    height = 118
    radius = lambda y: 15.5 + (9.4 - 15.5) * ((y - 10) / height) ** 0.85 if y > 10 else 15.5
    ys = [10 + i / 16 * height for i in range(17)]
    tower = lathe("plaster", 0xf5f1e8, [(radius(y), y) for y in ys], seg=24)
    # 兩道紅色色帶
    for y0 in (46, 86):
        lathe("plaster", 0xc4453a, [(radius(y0) + 0.25, y0), (radius(y0 + 14) + 0.25, y0 + 14)], seg=24)
    lathe("stone", 0xa8a396, [(26, -30), (24, 0), (20, 7), (17.5, 11), (0.1, 11)], seg=20, bevel=0.6)
    rnd = random.Random(3)
    for row, (r, y) in enumerate([(24.4, -3), (21.4, 3)]):
        for i in range(20):
            a = (i + row * 0.5) / 20 * TAU
            add("stone", shade(0xb4ae9f, 0.85 + rnd.random() * 0.25), c.box("s", (6.6, 5, 2.6), (math.sin(a) * r, y + 1, math.cos(a) * r), (0, a, 0), 0), 0.7)
    for i in range(9):
        y, a = 28 + i * 11, i * 1.9
        face = Face(0, radius(y) - 0.2)
        face.cos, face.sin, face.rot = math.cos(a), math.sin(a), (0, a, 0)
        box("painted", 0x232b33, (2.6, 6, 1.4), face.at(0, y - 3), face.rot)
        box("stone", 0xc4beb0, (4.6, 1.1, 2.6), face.at(0, y - 4.2, 0.3), face.rot, 0.3)
        box("stone", 0xc4beb0, (4.2, 1.1, 1.8), face.at(0, y + 3, 0.2), face.rot, 0.3)
    front = Face(0, 15.2)
    slab("wood", 0x5a3a24, arch_pts(7, 15), 1.4, front.at(0, 11, 0.8), front.rot, 0.3)
    for i in range(9):
        a = (i + 0.5) / 9 * math.pi
        add("stone", 0xc4beb0, c.box("v", (1.9, 1.8, 2.6), front.at(math.cos(a) * 4.4, 22.5 + math.sin(a) * 4.4, 0.2), (0, 0, a - math.pi / 2), 0), 0.3)
    for k in (-1, 1):
        box("stone", 0xc4beb0, (1.8, 11.5, 2.6), front.at(k * 4.4, 11, 0.2), None, 0.4)
    gy = 10 + height
    lathe("stone", 0xb4aea2, [(9.4, -4), (15.4, -1), (16.6, 0), (16.6, 1.2), (0.1, 1.2)], (0, gy, 0), 24, 0.25)
    for i in range(24):
        a = i / 24 * TAU
        box("metal", 0x25282c, (0.55, 8, 0.55), (math.cos(a) * 15.8, gy + 1.2, math.sin(a) * 15.8))
        if i % 2 == 0:
            add("stone", 0xa8a294, c.box("corbel", (2.2, 4.4, 4.4), (math.sin(a) * 11.6, gy - 2.4, math.cos(a) * 11.6), (0, a, 0), 0), 0.8)
    for i in range(24):
        a, b = i / 24 * TAU, (i + 1) / 24 * TAU
        for h in (5.2, 9.2):
            add("metal", 0x25282c, c.capsule("rail", (math.cos(a) * 15.8, gy + h, math.sin(a) * 15.8), (math.cos(b) * 15.8, gy + h, math.sin(b) * 15.8), 0.38, 0, 4))
    lathe("glass", 0x9fc4d8, [(7, 1.2), (7, 14.2)], (0, gy, 0), 12)
    for i in range(12):
        a = i / 12 * TAU
        box("metal", 0x2b2e33, (0.7, 13.4, 0.7), (math.cos(a) * 7.15, gy + 1.2, math.sin(a) * 7.15))
    lathe("glow", 0xfff1b8, [(1.2, 0), (2.8, 1.6), (2.8, 4.4), (1.2, 6)], (0, gy + 4.6, 0), 10)
    lathe("metal", 0x8a3a2c, [(8.6, 0), (7.6, 1.2), (5, 5), (2, 9), (0.6, 11), (0.1, 12)], (0, gy + 14.2, 0), 16, 0.2)
    lathe("metal", 0xc9a24a, [(0.1, 0), (1.2, 1), (0.1, 2.2)], (0, gy + 22.6, 0), 8)
    cyl("metal", 0x25282c, 0.25, 0.3, 9, (0, gy + 26, 0), 5)
    return tower


# ---------- 修道院 ----------
def tile_cone(x, z, y, r, h, color, seg=16):
    lathe("tile", color, [(r, 0), (r * 0.82, h * 0.14), (r * 0.45, h * 0.55), (0.1, h)], (x, y, z), seg)
    for i in range(seg):
        a = i / seg * TAU
        add("tile", shade(color, 0.86), c.capsule("rib", (x + math.cos(a) * r, y + 0.3, z + math.sin(a) * r), (x + math.cos(a) * r * 0.45, y + h * 0.55, z + math.sin(a) * r * 0.45), 0.55, 0, 4))
    lathe("metal", 0x2a2d31, [(0.7, 0), (1.1, 1), (0.1, 3.4)], (x, y + h - 0.6, z), 6)


def hall(w, d, h, pos, along_x, rise, color, roof, floors, pitch, skip=()):
    wall = block("stone", color, w, h, d, pos)
    fh = h / floors
    for side in range(4):
        face = Face(side, (w if side % 2 else d) / 2, pos)
        span = d if side % 2 else w
        n = max(1, int((span - 6) / pitch))
        for f in range(floors):
            for i in range(n):
                if side not in skip:
                    window(wall, face, (i - (n - 1) / 2) * pitch, f * fh + fh * 0.28, 7 if floors > 1 else 8, fh * (0.52 if floors > 1 else 0.46), True, trim=0xf3ecdc)
    for f in range(1, floors + 1):
        box("stone", 0xf0e8d6, (w + 2, 1.6, d + 2), (pos[0], pos[1] + f * fh - 1.2, pos[2]), None, 0.35)
    gable_roof(w, d, pos[1] + h, rise, 4, roof, (pos[0], 0, pos[2]), along_x, rows_step=4.6)
    # 山牆改成石材
    for i in range(len(parts)):
        if parts[i][0] == "plaster*":
            parts[i] = ("stone", color, parts[i][2])


def monastery():
    stone, warm = 0xcfc4ae, 0xe3d8c0
    rnd = random.Random(9)
    # 崖頂岩盤：不規則的多邊形層層往下
    rings = []
    seg = 28
    wob = [0.92 + rnd.random() * 0.16 for _ in range(seg)]
    for r, y in [(98, -60), (93, -40), (97, -26), (89, -10), (87, 4)]:
        rings.append([(math.cos(i / seg * TAU) * r * wob[i] * (1 + rnd.random() * 0.05), y, math.sin(i / seg * TAU) * r * wob[i]) for i in range(seg)])
    add("rock", 0x9a8c78, c.loft_rings("cliff", rings, 0), 1.6)
    for x, z, w, d in [(0, 56, 148, 5), (0, -56, 148, 5), (74, 0, 5, 112), (-74, 0, 5, 112)]:
        box("stone", 0xd2c7b0, (w, 22, d), (x, 4, z), None, 0.7)
        box("stone", 0xbfb49e, (w + 1.4, 3, d + 1.4), (x, 4, z), None, 0.5)
        box("stone", 0xe2d8c4, (w + 1.2, 1.4, d + 1.2), (x, 25, z), None, 0.4)
        n = round(max(w, d) / 9)
        for i in range(n + 1):
            k = -0.5 + i / n
            box("stone", 0xd2c7b0, (4.4 if w > d else w, 5, d if w > d else 4.4), (x + (k * w if w > d else 0), 26.4, z + (0 if w > d else k * d)), None, 0.6)
    for x, z in [(-74, -56), (74, -56), (74, 56), (-74, 56)]:
        lathe("stone", warm, [(12, 0), (10.4, 6), (9.4, 34), (11.6, 37), (11.6, 42), (0.1, 42)], (x, 4, z), 16, 0.4)
        lathe("stone", 0xf0e8d6, [(9.9, 0), (10.3, 0.8), (9.9, 1.6)], (x, 24, z), 16)
        for i in range(12):
            a = i / 12 * TAU
            add("stone", warm, c.box("merlon", (3.4, 3.6, 2.2), (x + math.sin(a) * 10.8, 47.6, z + math.cos(a) * 10.8), (0, a, 0), 0), 0.4)
        tile_cone(x, z, 46, 11.2, 19, 0xb4552f, 14)
        for k in range(4):
            a = k * math.pi / 2 + 0.6
            add("glass", 0x1d2a36, c.box("slit", (2, 7, 1), (x + math.sin(a) * 9.6, 31, z + math.cos(a) * 9.6), (0, a, 0), 0))
    gate = block("stone", 0xd8cdb5, 26, 36, 12, (0, 4, 56))
    face = Face(0, 62)
    window(gate, face, 0, 4, 12, 19, True, trim=0xf3ecdc, door=True)
    window(gate, face, 0, 26, 6, 8, True, trim=0xf3ecdc)
    box("stone", stone, (30, 3, 15), (0, 40, 56), None, 0.6)
    for i in range(5):
        box("stone", stone, (4, 4, 15), (-12 + i * 6, 43, 56), None, 0.6)
    hall(92, 28, 56, (-6, 4, -26), True, 15, warm, 0xb4552f, 2, 18)
    hall(38, 58, 46, (40, 4, 6), False, 18, 0xe9e0cb, 0xa8482a, 1, 16)
    # 半圓後殿
    lathe("stone", 0xe9e0cb, [(18, 0), (18, 40), (19, 42)], (40, 4, -23), 20, 0.3)
    tile_cone(40, -23, 46, 20, 16, 0xa8482a, 18)
    # 鐘樓
    x, z = 12, 28
    shaft = block("stone", 0xe2d8c2, 20, 82, 20, (x, 4, z))
    for side in range(4):
        face = Face(side, 10, (x, 4, z))
        window(shaft, face, 0, 58, 8, 17, True, trim=0xf3ecdc)
        window(shaft, face, 0, 34, 4, 8, True, trim=0xf3ecdc)
        lathe("painted", 0xf6f1e6, [(0.1, 0), (3.2, 0.1), (3.2, 0.6), (0.1, 0.7)], (0, -200, 0), 8)
        parts.pop()
    for y in (22, 40, 56, 82):
        box("stone", stone, (22.4, 1.6, 22.4), (x, y, z), None, 0.5)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("stone", stone, (3, 80, 3), (x + sx * 9.6, 4, z + sz * 9.6), None, 0.5)
    ring = lambda r, y: [(x + sx * r, y, z + sz * r) for sx, sz in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    add("tile", 0xa8482a, c.loft_rings("spire", [ring(12.5, 85), ring(10, 89), ring(0.5, 112)], 0), 0.6)
    cyl("metal", 0x2a2d31, 0.6, 0.6, 12, (x, 110, z), 5)
    box("metal", 0x2a2d31, (5, 0.9, 0.9), (x, 117, z))
    # 迴廊：一排石拱
    for i in range(7):
        ax = -44 + i * 11
        arch = block("stone", warm, 11.2, 16, 3, (ax, 4, -10))
        c.apply_boolean(arch, c.prism("h", arch_pts(7, 13), -4, 4, (ax, 3.8, -10), None, 0), "DIFFERENCE")
        cyl("stone", 0xf0e8d6, 1, 1.1, 16, (ax - 5.5, 4, -8.2), 8)
    box("stone", 0xd8cdb5, (80, 1.6, 7), (-11, 20, -10), None, 0.4)
    gable_roof(80, 7, 21.6, 3.4, 1.6, 0xb4552f, (-11, 0, -10), rows_step=3.6)
    for i in range(len(parts)):
        if parts[i][0] == "plaster*":
            parts[i] = ("stone", warm, parts[i][2])
    # 柏樹
    for tx, tz in [(-58, 30), (-58, 14), (-48, 38), (62, 40), (-30, 34)]:
        cyl("wood", 0x6a4a2c, 0.9, 1.3, 7, (tx, 4, tz), 6)
        lathe("smooth", 0x3f6436, [(2, 0), (5, 5), (4.4, 15), (2.4, 24), (0.1, 31)], (tx, 9, tz), 9)


HOUSES = {"villa0": villa0, "villa1": villa1, "villa2": villa2, "shop": shop}
OTHERS = {"parasol": parasol, "pier": pier, "lighthouse": lighthouse, "monastery": monastery}


hk.run(HOUSES, OTHERS)
