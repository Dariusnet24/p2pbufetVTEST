from PIL import Image, ImageDraw, ImageFont
import math, os, random

W = H = 1080
BG1 = (6, 10, 20)
BG2 = (15, 26, 47)
GOLD = (232, 197, 107)
GOLD2 = (201, 162, 61)
CYAN = (94, 234, 212)
WHITE = (240, 245, 252)
MUTED = (151, 166, 187)
FONT_BOLD = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"
FONT_SERIF = r"C:\Windows\Fonts\georgiab.ttf"
FONT_MONO = r"C:\Windows\Fonts\consolab.ttf"

OUT = os.path.dirname(os.path.abspath(__file__))

def font(path, size):
    return ImageFont.truetype(path, size)

def gradient(w, h, c1, c2):
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(c1[0] + (c2[0]-c1[0])*t)
        g = int(c1[1] + (c2[1]-c1[1])*t)
        b = int(c1[2] + (c2[2]-c1[2])*t)
        d.line([(0, y), (w, y)], fill=(r, g, b))
    return img

def wrap(draw, text, f, max_width):
    words = text.split()
    lines, line = [], ""
    for w in words:
        test = (line + " " + w).strip()
        if draw.textlength(test, font=f) <= max_width:
            line = test
        else:
            if line:
                lines.append(line)
            line = w
    if line:
        lines.append(line)
    return lines

def draw_paragraph(draw, x, y, text, f, fill, max_width, line_gap=14):
    lines = wrap(draw, text, f, max_width)
    for line in lines:
        draw.text((x, y), line, font=f, fill=fill)
        y += f.size + line_gap
    return y

class Brand:
    def __init__(self, seed=1):
        self.img = gradient(W, H, BG1, BG2)
        self.draw = ImageDraw.Draw(self.img, "RGBA")
        random.seed(seed)
        self.glow()
        self.grid()
        self.frame()

    def glow(self):
        d = self.draw
        for (cx, cy, r, color) in [
            (880, 180, 420, (34, 62, 108, 55)),
            (120, 820, 360, (16, 74, 78, 38)),
            (760, 900, 280, (95, 72, 24, 26)),
        ]:
            d.ellipse((cx-r, cy-r, cx+r, cy+r), fill=color)

    def grid(self):
        d = self.draw
        for x in range(0, W, 54):
            d.line([(x, 0), (x, H)], fill=(255, 255, 255, 5), width=1)
        for y in range(0, H, 54):
            d.line([(0, y), (W, y)], fill=(255, 255, 255, 5), width=1)

    def frame(self):
        d = self.draw
        d.rounded_rectangle((36, 36, W-36, H-36), radius=28, outline=(232, 197, 107, 70), width=2)
        d.rounded_rectangle((48, 48, W-48, H-48), radius=22, outline=(255, 255, 255, 12), width=1)

    def logo(self, x=84, y=78, size=52, show_name=True):
        d = self.draw
        d.rounded_rectangle((x, y, x+size, y+size), radius=14, fill=(13, 22, 40), outline=(232, 197, 107, 150), width=2)
        f = font(FONT_BOLD, int(size * 0.62))
        tw = d.textlength("B", font=f)
        d.text((x + (size - tw)/2, y + size*0.08), "B", font=f, fill=GOLD)
        if show_name:
            f2 = font(FONT_MONO, 17)
            d.text((x + size + 16, y + 3), "GD LEGAL CORP", font=f2, fill=WHITE)
            d.text((x + size + 16, y + 28), "LEGALTECH CRIPTO", font=font(FONT_MONO, 12), fill=(232, 197, 107))

    def top_right(self, text="gdlegalcorp.com"):
        d = self.draw
        f = font(FONT_MONO, 18)
        tw = d.textlength(text, font=f)
        d.text((W - 84 - tw, 92), text, font=f, fill=MUTED)

    def kicker(self, text, y=230, color=GOLD):
        d = self.draw
        f = font(FONT_MONO, 20)
        d.text((90, y), text.upper(), font=f, fill=color)
        d.line([(90, y+34), (190, y+34)], fill=(232, 197, 107, 180), width=2)

    def headline(self, text, y=285, size=86, width=900, serif=True, fill=WHITE):
        d = self.draw
        f = font(FONT_SERIF if serif else FONT_BOLD, size)
        return draw_paragraph(d, 88, y, text, f, fill, width, line_gap=8)

    def body(self, text, y, size=32, width=820, fill=MUTED):
        d = self.draw
        return draw_paragraph(d, 90, y, text, font(FONT_REG, size), fill, width, line_gap=12)

    def cta(self, text, y=850, label="gdlegalcorp.com"):
        d = self.draw
        f = font(FONT_MONO, 21)
        tw = d.textlength(text, font=f)
        d.rounded_rectangle((88, y, 88+tw+54, y+64), radius=32, fill=GOLD)
        d.text((88+27, y+19), text, font=f, fill=(24, 18, 5))
        d.text((88+tw+80, y+22), label, font=font(FONT_MONO, 18), fill=GOLD)

    def footer(self, text="Servicios legales prestados por abogados verificados"):
        d = self.draw
        d.line([(88, H-100), (W-88, H-100)], fill=(255, 255, 255, 25), width=1)
        d.text((88, H-82), text, font=font(FONT_REG, 18), fill=(120, 136, 158))
        f = font(FONT_MONO, 13)
        d.text((W-88 - d.textlength("GD LEGAL CORP", font=f), H-82), "GD LEGAL CORP", font=f, fill=(120, 136, 158))

    def save(self, name):
        path = os.path.join(OUT, name)
        self.img.save(path, "PNG", optimize=True)
        print("saved", path)

def shield(draw, cx, cy, w, h, color=(232, 197, 107, 170)):
    pts = [
        (cx, cy-h/2), (cx+w/2, cy-h/3), (cx+w/2, cy+h*0.05),
        (cx+w*0.32, cy+h*0.38), (cx, cy+h/2),
        (cx-w*0.32, cy+h*0.38), (cx-w/2, cy+h*0.05), (cx-w/2, cy-h/3)
    ]
    draw.line(pts + [pts[0]], fill=color, width=4, joint="curve")
    # lock
    draw.rounded_rectangle((cx-w*0.18, cy-h*0.03, cx+w*0.18, cy+h*0.25), radius=12, outline=color, width=4)
    draw.arc((cx-w*0.12, cy-h*0.18, cx+w*0.12, cy+h*0.08), 180, 360, fill=color, width=4)
    draw.ellipse((cx-7, cy+h*0.07, cx+7, cy+h*0.07+14), fill=color)

def scales(draw, cx, cy, s, color=(232, 197, 107, 150)):
    draw.line([(cx, cy-s*0.75), (cx, cy+s*0.55)], fill=color, width=4)
    draw.line([(cx-s*0.62, cy-s*0.45), (cx+s*0.62, cy-s*0.45)], fill=color, width=4)
    draw.arc((cx-s*0.5, cy+s*0.4, cx+s*0.5, cy+s*0.72), 180, 360, fill=color, width=4)
    for side in (-1, 1):
        x = cx + side*s*0.52
        draw.line([(x, cy-s*0.42), (x-side*s*0.16, cy-s*0.05)], fill=color, width=3)
        draw.line([(x, cy-s*0.42), (x+side*s*0.16, cy-s*0.05)], fill=color, width=3)
        draw.arc((x-s*0.2, cy-s*0.15, x+s*0.2, cy+s*0.15), 0, 180, fill=color, width=3)
    draw.ellipse((cx-10, cy-s*0.82, cx+10, cy-s*0.82+20), fill=color)

def hex_nodes(draw, cx, cy, radius, count=6, color=(94, 234, 212, 90)):
    pts = []
    for i in range(count):
        a = -math.pi/2 + i*2*math.pi/count
        pts.append((cx + radius*math.cos(a), cy + radius*math.sin(a)))
    for i in range(count):
        x1, y1 = pts[i]
        x2, y2 = pts[(i+1)%count]
        draw.line([(x1, y1), (x2, y2)], fill=color, width=2)
        draw.line([(cx, cy), (x1, y1)], fill=(255,255,255,18), width=1)
        draw.ellipse((x1-6, y1-6, x1+6, y1+6), fill=(232,197,107,170))
    draw.ellipse((cx-9, cy-9, cx+9, cy+9), fill=(94,234,212,220))

def make_client_1():
    b = Brand(1)
    b.logo(); b.top_right(); b.kicker("DEFENSA LEGAL CRIPTO", 210)
    b.headline("¿Tu cuenta fue bloqueada por una operación P2P?", 270, 68, 930)
    b.body("Abogados verificados para casos de criptoactivos, P2P, cumplimiento y bloqueos bancarios.", 590, 34, 760)
    scales(b.draw, 850, 760, 120)
    hex_nodes(b.draw, 900, 720, 120)
    b.cta("AGENDA TU CONSULTA", 850)
    b.footer()
    b.save("01-clientes-defensa-cripto.png")

def make_client_2():
    b = Brand(2)
    b.logo(); b.top_right(); b.kicker("TU EXPEDIENTE, PROTEGIDO", 210)
    b.headline("Tu caso. En manos de un abogado verificado.", 270, 82, 850)
    b.body("Verificación KYC de abogados. Documentos privados. Acceso 24/7 a tu expediente y seguimiento claro.", 590, 34, 780)
    shield(b.draw, 870, 760, 220, 260)
    b.cta("CONOCE EL PROCESO", 850)
    b.footer()
    b.save("02-clientes-abogados-verificados.png")

def make_lawyer_1():
    b = Brand(3)
    b.logo(); b.top_right(); b.kicker("PARA ABOGADOS", 210, CYAN)
    b.headline("¿Eres abogado? Tu práctica merece más alcance.", 270, 82, 850, fill=WHITE)
    b.body("Recibe casos verificados, gestiona tu tabulador y atiende a tus clientes desde un panel profesional.", 590, 33, 800)
    # branching network
    d = b.draw
    for i, (x, y) in enumerate([(820, 700), (920, 760), (780, 820), (930, 880)]):
        d.ellipse((x-10, y-10, x+10, y+10), fill=(232,197,107,180))
        d.line([(860, 790), (x, y)], fill=(94,234,212,80), width=2)
    b.cta("REGÍSTRATE COMO ABOGADO", 850)
    b.footer()
    b.save("03-abogados-reclutamiento.png")

def make_lawyer_2():
    b = Brand(4)
    b.logo(); b.top_right(); b.kicker("TU TABULADOR, TUS REGLAS", 210, CYAN)
    b.headline("Tú recibes tu precio base. La plataforma suma su cargo.", 270, 76, 900)
    b.body("Planes desde $1/día. Correo corporativo desde Plata. Tabulador aprobado y pagos claros.", 600, 34, 800)
    # big percent motif
    d = b.draw
    d.ellipse((760, 670, 1010, 920), outline=(232,197,107,100), width=3)
    f = font(FONT_MONO, 100)
    d.text((790, 725), "%", font=f, fill=(232,197,107,170))
    b.cta("CONOCE LOS PLANES", 850)
    b.footer()
    b.save("04-abogados-planes.png")

def make_brand():
    b = Brand(5)
    b.logo(); b.top_right(); b.kicker("LEGALTECH PARA EL MUNDO CRIPTO", 210)
    d = b.draw
    f1 = font(FONT_SERIF, 118)
    d.text((86, 300), "GD LEGAL", font=f1, fill=WHITE)
    d.text((86, 430), "CORP", font=f1, fill=GOLD)
    f2 = font(FONT_REG, 36)
    d.text((90, 600), "Abogados · Cumplimiento · Defensa", font=f2, fill=(200, 212, 227))
    f3 = font(FONT_MONO, 24)
    d.text((90, 680), "CASOS P2P · CRIPTOACTIVOS · BANCA · CONTRATOS", font=f3, fill=MUTED)
    scales(d, 860, 760, 130)
    b.cta("GDLEGALCORP.COM", 850)
    b.footer("GD Legal Corp · Servicios legales con abogados verificados")
    b.save("05-marca-gd-legal-corp.png")

def make_security():
    b = Brand(6)
    b.logo(); b.top_right(); b.kicker("SEGURIDAD Y CONFIDENCIALIDAD", 210)
    b.headline("Tu información está segura.", 270, 96, 900)
    b.body("Verificación KYC, documentos privados y acceso 24/7 a tu expediente, incluso después del cierre.", 530, 34, 800)
    shield(b.draw, 860, 760, 230, 280)
    b.cta("EMPIEZA EN GDLEGALCORP.COM", 850)
    b.footer()
    b.save("06-seguridad-kyc.png")

if __name__ == "__main__":
    make_client_1()
    make_client_2()
    make_lawyer_1()
    make_lawyer_2()
    make_brand()
    make_security()
