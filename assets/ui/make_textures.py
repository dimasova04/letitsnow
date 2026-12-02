# Текстуры игровых денег (банкнота ★) и скипасса. Запуск: python assets/ui/make_textures.py
import math, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

BASE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = None

def find_fonts():
    import matplotlib
    p = os.path.join(matplotlib.get_data_path(), "fonts", "ttf")
    return p

FONT_DIR = find_fonts()

def font(size, bold=True):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype(os.path.join(FONT_DIR, name), size)

GREEN_D = (43, 74, 51)
GREEN_M = (74, 107, 79)
GREEN_L = (198, 208, 168)
CREAM = (233, 228, 207)
INK = (32, 48, 36)

# ---------------------------------------------------------------- банкнота
def banknote():
    S = 2  # суперсемплинг
    W, H = 1024 * S, 440 * S
    im = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(im)

    # фоновая гильошная сетка: тонкие концентрические эллипсы
    cx, cy = W // 2, H // 2
    for i in range(28):
        rx = 60 * S + i * 22 * S
        ry = 30 * S + i * 12 * S
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(214, 210, 184), width=1 * S)

    # двойная рамка
    m = 18 * S
    d.rectangle([m, m, W - m, H - m], outline=GREEN_D, width=6 * S)
    d.rectangle([m + 10 * S, m + 10 * S, W - m - 10 * S, H - m - 10 * S], outline=GREEN_M, width=2 * S)

    # угловые розетки с номиналом
    r = 58 * S
    for gx in (m + r + 8 * S, W - m - r - 8 * S):
        for gy in (m + r + 8 * S, H - m - r - 8 * S):
            d.ellipse([gx - r, gy - r, gx + r, gy + r], fill=CREAM, outline=GREEN_D, width=4 * S)
            f = font(52 * S)
            t = "100"
            bb = d.textbbox((0, 0), t, font=f)
            d.text((gx - (bb[2] - bb[0]) / 2, gy - (bb[3] - bb[1]) / 2 - bb[1]), t, font=f, fill=GREEN_D)

    # центральный медальон со звездой вместо портрета
    rw, rh = 150 * S, 150 * S
    d.ellipse([cx - rw, cy - rh, cx + rw, cy + rh], fill=(222, 218, 192), outline=GREEN_D, width=5 * S)
    rw2, rh2 = 128 * S, 128 * S
    d.ellipse([cx - rw2, cy - rh2, cx + rw2, cy + rh2], outline=GREEN_M, width=2 * S)
    f = font(150 * S)
    t = "★"
    bb = d.textbbox((0, 0), t, font=f)
    d.text((cx - (bb[2] - bb[0]) / 2 - bb[0], cy - (bb[3] - bb[1]) / 2 - bb[1]), t, font=f, fill=GREEN_D)

    # верхняя и нижняя надписи
    f = font(40 * S)
    t = "LET IT SNOW"
    bb = d.textbbox((0, 0), t, font=f)
    d.text((cx - (bb[2] - bb[0]) / 2, m + 16 * S), t, font=f, fill=GREEN_D)
    f = font(34 * S)
    t = "СТО ЗВЁЗД"
    bb = d.textbbox((0, 0), t, font=f)
    d.text((cx - (bb[2] - bb[0]) / 2, H - m - 54 * S), t, font=f, fill=GREEN_D)

    # боковые панели: номинал ★ и серийник
    f = font(44 * S)
    for sx in (m + 150 * S, W - m - 150 * S):
        t = "100 ★"
        bb = d.textbbox((0, 0), t, font=f)
        d.text((sx - (bb[2] - bb[0]) / 2, cy - 90 * S), t, font=f, fill=GREEN_M)
        f2 = font(22 * S, bold=False)
        t2 = "LS 2026 · № 000777"
        bb2 = d.textbbox((0, 0), t2, font=f2)
        d.text((sx - (bb2[2] - bb2[0]) / 2, cy + 40 * S), t2, font=f2, fill=GREEN_M)

    im = im.resize((1024, 440), Image.LANCZOS)
    im.save(os.path.join(BASE, "star_bill.png"))
    print("star_bill.png", im.size)

# ---------------------------------------------------------------- скипасс
def lerp(c1, c2, t):
    return tuple(int(a + (b - a) * t) for a, b in zip(c1, c2))

def skipass():
    S = 2
    W, H = 1024 * S, 640 * S
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)

    # вертикальный градиент ночного синего
    top, bot = (16, 38, 66), (47, 111, 173)
    for y in range(H):
        d.line([(0, y), (W, y)], fill=lerp(top, bot, y / H))

    # горы: два белёсых хребта (подняты, низ карточки свободен под текст)
    snow1 = (226, 236, 244)
    snow2 = (198, 214, 230)
    d.polygon([(0, H * 0.52), (W * 0.28, H * 0.22), (W * 0.55, H * 0.52)], fill=snow2)
    d.polygon([(W * 0.35, H * 0.54), (W * 0.66, H * 0.14), (W * 0.97, H * 0.54)], fill=snow1)
    # снежные шапки
    d.polygon([(W * 0.60, H * 0.24), (W * 0.66, H * 0.14), (W * 0.72, H * 0.24),
               (W * 0.69, H * 0.28), (W * 0.66, H * 0.25), (W * 0.63, H * 0.28)], fill=(255, 255, 255))
    d.polygon([(W * 0.22, H * 0.32), (W * 0.28, H * 0.22), (W * 0.34, H * 0.32),
               (W * 0.31, H * 0.35), (W * 0.28, H * 0.32), (W * 0.25, H * 0.35)], fill=(255, 255, 255))

    # линия подъёмника
    d.line([(W * 0.05, H * 0.46), (W * 0.6, H * 0.06)], fill=(235, 240, 246), width=3 * S)
    for t in (0.2, 0.45, 0.7):
        x = W * (0.05 + 0.55 * t)
        y = H * (0.46 - 0.40 * t)
        d.line([(x, y), (x, y + 26 * S)], fill=(235, 240, 246), width=2 * S)
        d.rounded_rectangle([x - 9 * S, y + 26 * S, x + 9 * S, y + 44 * S], radius=4 * S, fill=(240, 178, 52))

    # логотип-звезда
    lx, ly, lr = 92 * S, 92 * S, 52 * S
    d.ellipse([lx - lr, ly - lr, lx + lr, ly + lr], fill=(240, 178, 52))
    f = font(56 * S)
    t = "★"
    bb = d.textbbox((0, 0), t, font=f)
    d.text((lx - (bb[2] - bb[0]) / 2 - bb[0], ly - (bb[3] - bb[1]) / 2 - bb[1]), t, font=f, fill=(16, 38, 66))

    # заголовки
    f = font(44 * S)
    d.text((lx + lr + 24 * S, ly - 34 * S), "LET IT SNOW", font=f, fill=(255, 255, 255))
    f = font(26 * S, bold=False)
    d.text((lx + lr + 24 * S, ly + 18 * S), "ГОРНОЛЫЖНЫЙ КУРОРТ", font=f, fill=(190, 210, 228))

    f = font(96 * S)
    t = "СКИПАСС"
    bb = d.textbbox((0, 0), t, font=f)
    d.text((70 * S - bb[0], H * 0.545 - bb[1]), t, font=f, fill=(255, 255, 255))
    f = font(34 * S, bold=False)
    t = "1 ДЕНЬ · ВСЕ ПОДЪЁМНИКИ"
    bb = d.textbbox((0, 0), t, font=f)
    d.text((74 * S - bb[0], H * 0.545 + 96 * S - bb[1]), t, font=f, fill=(240, 178, 52))

    # чип как на банковской карте
    d.rounded_rectangle([W - 190 * S, H * 0.60, W - 110 * S, H * 0.60 + 62 * S], radius=8 * S,
                        fill=(212, 175, 55), outline=(160, 130, 40), width=2 * S)
    d.line([(W - 150 * S, H * 0.60), (W - 150 * S, H * 0.60 + 62 * S)], fill=(160, 130, 40), width=2 * S)

    # магнитная полоса
    d.rectangle([0, H - 150 * S, W, H - 106 * S], fill=(12, 24, 40))

    # штрих-код и номер
    x = 70 * S
    import random
    rnd = random.Random(11)
    while x < 420 * S:
        w = rnd.choice([2, 2, 3, 5]) * S
        d.rectangle([x, H - 88 * S, x + w, H - 34 * S], fill=(255, 255, 255))
        x += w + rnd.choice([2, 3, 4]) * S
    f = font(30 * S)
    d.text((460 * S, H - 74 * S), "№ 000 001", font=f, fill=(255, 255, 255))
    f = font(24 * S, bold=False)
    d.text((W - 260 * S, H - 72 * S), "★ 100", font=f, fill=(240, 178, 52))

    im = im.resize((1024, 640), Image.LANCZOS)
    im.save(os.path.join(BASE, "skipass.png"))
    print("skipass.png", im.size)

banknote()
skipass()
