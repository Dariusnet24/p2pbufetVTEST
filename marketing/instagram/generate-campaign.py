from PIL import Image, ImageDraw, ImageFont
import os, math
from generate import (
    BG1, BG2, GOLD, GOLD2, CYAN, WHITE, MUTED,
    FONT_BOLD, FONT_REG, FONT_SERIF, FONT_MONO,
    font, gradient, wrap, draw_paragraph, scales, shield, hex_nodes, OUT
)

def gd_mark(draw, x, y, size, dark=True):
    """Marca GD en cuadrado redondeado."""
    draw.rounded_rectangle(
        (x, y, x + size, y + size),
        radius=max(10, int(size * 0.25)),
        fill=(13, 22, 40) if dark else (8, 13, 24),
        outline=(232, 197, 107, 170),
        width=max(2, size // 26)
    )
    f = font(FONT_SERIF, int(size * 0.42))
    txt = "GD"
    bb = draw.textbbox((0, 0), txt, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    draw.text((x + (size - tw) / 2 - bb[0], y + (size - th) / 2 - bb[1]), txt, font=f, fill=GOLD)

def make_logo():
    W = H = 1080
    img = gradient(W, H, (5, 8, 16), (13, 23, 42))
    d = ImageDraw.Draw(img, "RGBA")
    # halos
    for (cx, cy, r, color) in [(540, 420, 520, (34, 62, 108, 50)), (540, 800, 420, (16, 74, 78, 35))]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    # anillo principal
    d.ellipse((34, 34, W - 34, H - 34), outline=(232, 197, 107, 210), width=5)
    d.ellipse((52, 52, W - 52, H - 52), outline=(255, 255, 255, 35), width=2)
    # balanza
    scales(d, 540, 328, 135, color=(232, 197, 107, 190))
    # monograma
    f = font(FONT_SERIF, 330)
    txt = "GD"
    bb = d.textbbox((0, 0), txt, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.text((540 - tw / 2 - bb[0], 545 - th / 2 - bb[1]), txt, font=f, fill=WHITE)
    # ley
    f2 = font(FONT_MONO, 38)
    label = "LEGAL CORP"
    tw2 = d.textlength(label, font=f2)
    d.text((540 - tw2 / 2, 812), label, font=f2, fill=GOLD)
    f3 = font(FONT_MONO, 21)
    web = "GDLEGALCORP.COM"
    tw3 = d.textlength(web, font=f3)
    d.text((540 - tw3 / 2, 885), web, font=f3, fill=MUTED)
    img.save(os.path.join(OUT, "07-logo-instagram.png"), "PNG", optimize=True)
    print("saved 07-logo-instagram.png")

def make_horizontal_logo():
    W, H = 1600, 600
    img = gradient(W, H, (5, 8, 16), (13, 23, 42))
    d = ImageDraw.Draw(img, "RGBA")
    for (cx, cy, r, color) in [(300, 300, 430, (34, 62, 108, 55)), (1200, 300, 420, (16, 74, 78, 35))]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    d.rounded_rectangle((28, 28, W - 28, H - 28), radius=26, outline=(232, 197, 107, 100), width=2)
    gd_mark(d, 150, 160, 260)
    # wordmark
    d.text((480, 160), "GD LEGAL", font=font(FONT_SERIF, 160), fill=WHITE)
    d.text((480, 330), "CORP", font=font(FONT_SERIF, 160), fill=GOLD)
    d.text((485, 520), "LEGALTECH PARA EL MUNDO CRIPTO  ·  GDLEGALCORP.COM", font=font(FONT_MONO, 25), fill=MUTED)
    img.save(os.path.join(OUT, "08-logo-horizontal.png"), "PNG", optimize=True)
    print("saved 08-logo-horizontal.png")

class Campaign:
    def __init__(self, width=1080, height=1080, seed=7):
        self.W, self.H = width, height
        self.img = gradient(width, height, BG1, BG2)
        self.d = ImageDraw.Draw(self.img, "RGBA")
        for (cx, cy, r, color) in [
            (int(width * .83), int(height * .16), int(width * .42), (34, 62, 108, 55)),
            (int(width * .12), int(height * .78), int(width * .38), (16, 74, 78, 36)),
            (int(width * .78), int(height * .9), int(width * .28), (95, 72, 24, 25)),
        ]:
            self.d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
        for x in range(0, width, 54):
            self.d.line([(x, 0), (x, height)], fill=(255, 255, 255, 5), width=1)
        for y in range(0, height, 54):
            self.d.line([(0, y), (width, y)], fill=(255, 255, 255, 5), width=1)
        self.d.rounded_rectangle((36, 36, width - 36, height - 36), radius=28, outline=(232, 197, 107, 70), width=2)
        self.d.rounded_rectangle((48, 48, width - 48, height - 48), radius=22, outline=(255, 255, 255, 12), width=1)
        self._brand()

    def _brand(self):
        d, W = self.d, self.W
        gd_mark(d, 84, 78, 52)
        d.text((152, 81), "GD LEGAL CORP", font=font(FONT_MONO, 17), fill=WHITE)
        d.text((152, 106), "LEGALTECH CRIPTO", font=font(FONT_MONO, 12), fill=GOLD)
        web = "gdlegalcorp.com"
        f = font(FONT_MONO, 18)
        d.text((W - 84 - d.textlength(web, font=f), 92), web, font=f, fill=MUTED)

    def kicker(self, text, y, color=GOLD):
        d = self.d
        d.text((90, y), text.upper(), font=font(FONT_MONO, 20), fill=color)
        d.line([(90, y + 34), (190, y + 34)], fill=(232, 197, 107, 180), width=2)

    def line(self, text, y, size, fill=WHITE, serif=True):
        self.d.text((88, y), text, font=font(FONT_SERIF if serif else FONT_BOLD, size), fill=fill)

    def body(self, text, y, size=32, width=None):
        return draw_paragraph(self.d, 90, y, text, font(FONT_REG, size), MUTED, width or (self.W - 180), line_gap=12)

    def pills(self, labels, y, fsize=18):
        d = self.d
        f = font(FONT_MONO, fsize)
        x = 90
        max_x = self.W - 90
        row_h = fsize + 30
        for label in labels:
            tw = d.textlength(label, font=f)
            w = int(tw + 38)
            if x + w > max_x:
                x = 90
                y += row_h + 10
            d.rounded_rectangle((x, y, x + w, y + row_h), radius=row_h // 2,
                                fill=(232, 197, 107, 18), outline=(232, 197, 107, 90), width=1)
            d.text((x + 19, y + (row_h - fsize) / 2 - 3), label, font=f, fill=(238, 208, 133))
            x += w + 10

    def cta(self, text, y, label="gdlegalcorp.com"):
        d = self.d
        f = font(FONT_MONO, 21)
        tw = d.textlength(text, font=f)
        d.rounded_rectangle((88, y, 88 + tw + 54, y + 64), radius=32, fill=GOLD)
        d.text((88 + 27, y + 19), text, font=f, fill=(24, 18, 5))
        d.text((88 + tw + 80, y + 22), label, font=font(FONT_MONO, 18), fill=GOLD)

    def footer(self):
        d, W, H = self.d, self.W, self.H
        d.line([(88, H - 100), (W - 88, H - 100)], fill=(255, 255, 255, 25), width=1)
        d.text((88, H - 82), "Consultas legales · Abogados verificados · Confidencialidad", font=font(FONT_REG, 17), fill=(120, 136, 158))
        f = font(FONT_MONO, 13)
        d.text((W - 88 - d.textlength("GD LEGAL CORP", font=f), H - 82), "GD LEGAL CORP", font=f, fill=(120, 136, 158))

    def save(self, name):
        path = os.path.join(OUT, name)
        self.img.save(path, "PNG", optimize=True)
        print("saved", name)

def campaign_square():
    c = Campaign(1080, 1080, 7)
    c.kicker("ASESORÍA LEGAL INTEGRAL", 205)
    c.line("No solo casos cripto.", 255, 78)
    c.line("También penal,", 345, 88, GOLD)
    c.line("mercantil y más.", 448, 88, GOLD)
    c.body("Aceptamos consultas de todo tipo de caso: penal, mercantil, civil, laboral, familiar, bancario y P2P/cripto.", 585, 31, 850)
    c.pills(["PENAL", "MERCANTIL", "CIVIL", "LABORAL", "FAMILIAR", "BANCARIO", "CRIPTO/P2P"], 705)
    ccta_y = 850
    c.cta("CUÉNTANOS TU CASO", ccta_y)
    c.footer()
    c.save("09-campana-casos-1x1.png")

def campaign_4x5():
    c = Campaign(1080, 1350, 8)
    c.kicker("ASESORÍA LEGAL INTEGRAL", 265)
    c.line("No solo casos cripto.", 320, 86)
    c.line("También penal,", 435, 100, GOLD)
    c.line("mercantil y más.", 560, 100, GOLD)
    c.body("Aceptamos consultas de todo tipo de caso: penal, mercantil, civil, laboral, familiar, bancario y P2P/cripto. Cuéntanos tu caso y te orientamos.", 760, 34, 850)
    c.pills(["PENAL", "MERCANTIL", "CIVIL", "LABORAL", "FAMILIAR", "BANCARIO", "CRIPTO/P2P"], 945, 20)
    c.cta("CUÉNTANOS TU CASO", 1090)
    c.footer()
    c.save("10-campana-casos-4x5.png")

def campaign_story():
    c = Campaign(1080, 1920, 9)
    c.kicker("ASESORÍA LEGAL INTEGRAL", 330)
    c.line("No solo", 400, 126)
    c.line("casos cripto.", 545, 126)
    c.line("También penal,", 735, 100, GOLD)
    c.line("mercantil y más.", 870, 100, GOLD)
    c.body("Aceptamos consultas de todo tipo de caso: penal, mercantil, civil, laboral, familiar, bancario y P2P/cripto.", 1060, 36, 850)
    c.pills(["PENAL", "MERCANTIL", "CIVIL", "LABORAL", "FAMILIAR", "BANCARIO", "CRIPTO/P2P"], 1250, 22)
    c.cta("CUÉNTANOS TU CASO", 1450)
    scales(c.d, 830, 1640, 120, color=(232, 197, 107, 120))
    c.footer()
    c.save("11-campana-casos-9x16.png")

if __name__ == "__main__":
    make_logo()
    make_horizontal_logo()
    campaign_square()
    campaign_4x5()
    campaign_story()
