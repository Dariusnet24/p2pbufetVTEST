import os, math, subprocess, importlib.util
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("gv", os.path.join(HERE, "generate-video.py"))
gv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gv)

W, H = gv.W, gv.H
FPS = 30
DURATION = 32.0
BASE = gv.BASE
FONT_SERIF = gv.FONT_SERIF
FONT_BOLD = gv.FONT_BOLD
FONT_REG = gv.FONT_REG
FONT_MONO = gv.FONT_MONO
GOLD = gv.GOLD
CYAN = gv.CYAN
WHITE = gv.WHITE
MUTED = gv.MUTED
RED = (251, 113, 133)

T = [0.0, 3.95, 7.57, 12.10, 15.54, 19.37, 26.76, 32.0]
CARD_X, CARD_Y, CARD_W, CARD_H = 40, 230, 1000, 680

def fnt(path, size):
    return ImageFont.truetype(path, size)

def af(color, a):
    return (color[0], color[1], color[2], int(round(max(0, min(255, a)))))

def kicker(d, text, y, color=GOLD, a=255):
    d.text((88, y), text.upper(), font=fnt(FONT_MONO, 21), fill=af(color, a))
    d.line([(88, y + 35), (210, y + 35)], fill=af(GOLD, min(a, 200)), width=3)

def wrap(d, text, f, maxw):
    words, lines, cur = text.split(), [], ""
    for w in words:
        test = (cur + " " + w).strip()
        if d.textlength(test, font=f) <= maxw:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines

def draw_wrap(d, x, y, text, f, color, maxw, a=255, gap=8):
    for line in wrap(d, text, f, maxw):
        d.text((x, y), line, font=f, fill=af(color, a))
        y += f.size + gap
    return y

def pill(d, x, y, label, a=255, fs=19):
    f = fnt(FONT_MONO, fs)
    tw = d.textlength(label, font=f)
    w = int(tw + 36)
    h = fs + 26
    d.rounded_rectangle((x, y, x + w, y + h), radius=h // 2,
                        fill=af(GOLD, min(24, a)), outline=af(GOLD, min(110, a)), width=2)
    d.text((x + 18, y + (h - fs) / 2 - 4), label, font=f, fill=af(GOLD, a))
    return w

def scene(idx, t, alpha):
    a = int(round(255 * alpha))
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    if idx == 1:
        kicker(d, "ALERTA LEGAL", 950, a=a)
        d.text((88, 992), "NO", font=fnt(FONT_SERIF, 74), fill=af(RED, a))
        no_w = d.textlength("NO", font=fnt(FONT_SERIF, 74))
        d.text((88 + no_w + 18, 992), "PUBLIQUES", font=fnt(FONT_SERIF, 74), fill=af(WHITE, a))
        d.text((88, 1075), "TU PROBLEMA LEGAL", font=fnt(FONT_SERIF, 56), fill=af(WHITE, a))
        d.text((88, 1145), "EN TIKTOK.", font=fnt(FONT_SERIF, 84), fill=af(GOLD, a))
        d.text((88, 1250), "Ni en grupos de WhatsApp.", font=fnt(FONT_BOLD, 38), fill=af(WHITE, a))
        d.line([(88, 1310), (490, 1310)], fill=af(RED, min(a, 190)), width=4)
        d.text((88, 1340), "HOY: 3 errores que debes evitar.", font=fnt(FONT_MONO, 24), fill=af(MUTED, a))
    elif idx == 2:
        kicker(d, "ERROR 01", 950, RED, a)
        d.text((88, 992), "CONTAR TODO.", font=fnt(FONT_SERIF, 84), fill=af(WHITE, a))
        draw_wrap(d, 88, 1100, "Nombres. Documentos. Conversaciones.", fnt(FONT_BOLD, 34), MUTED, 900, a, 8)
        d.text((88, 1190), "La otra parte puede leerlo.", font=fnt(FONT_BOLD, 42), fill=af(RED, a))
    elif idx == 3:
        kicker(d, "ERROR 02", 950, RED, a)
        d.text((88, 992), "NO GUARDAR", font=fnt(FONT_SERIF, 78), fill=af(WHITE, a))
        d.text((88, 1080), "PRUEBAS.", font=fnt(FONT_SERIF, 96), fill=af(GOLD, a))
        d.text((88, 1195), "Capturas. Mensajes. Fechas.", font=fnt(FONT_BOLD, 36), fill=af(MUTED, a))
        d.text((88, 1270), "Sin pruebas, tu versión pesa menos.", font=fnt(FONT_BOLD, 36), fill=af(RED, a))
    elif idx == 4:
        kicker(d, "ERROR 03", 950, RED, a)
        d.text((88, 992), "ESPERAR.", font=fnt(FONT_SERIF, 110), fill=af(RED, a))
        d.text((88, 1140), "El problema puede crecer.", font=fnt(FONT_BOLD, 44), fill=af(WHITE, a))
        d.text((88, 1210), "Tus opciones se reducen.", font=fnt(FONT_BOLD, 44), fill=af(GOLD, a))
    elif idx == 5:
        kicker(d, "NO IMPROVISES", 950, a=a)
        d.text((88, 992), "NO NECESITAS", font=fnt(FONT_SERIF, 64), fill=af(WHITE, a))
        d.text((88, 1070), "SABER DE LEYES.", font=fnt(FONT_SERIF, 64), fill=af(WHITE, a))
        d.text((88, 1170), "NECESITAS SABER", font=fnt(FONT_BOLD, 40), fill=af(MUTED, a))
        d.text((88, 1228), "A QUIÉN PREGUNTAR.", font=fnt(FONT_SERIF, 72), fill=af(GOLD, a))
        d.text((88, 1320), "Un abogado verificado te orienta.", font=fnt(FONT_REG, 34), fill=af(CYAN, a))
    elif idx == 6:
        kicker(d, "ABOGADOS VERIFICADOS", 950, a=a)
        d.text((88, 992), "GD LEGAL CORP", font=fnt(FONT_SERIF, 74), fill=af(WHITE, a))
        d.text((88, 1072), "revisa tu caso.", font=fnt(FONT_SERIF, 74), fill=af(GOLD, a))
        draw_wrap(d, 88, 1170, "Penal, mercantil, civil, laboral, familiar, bancario y cripto/P2P.", fnt(FONT_REG, 28), MUTED, 900, a, 6)
        labels = ["PENAL", "MERCANTIL", "CIVIL", "LABORAL", "FAMILIAR", "BANCARIO", "CRIPTO/P2P"]
        x, y = 88, 1250
        for i, label in enumerate(labels):
            fs = 19
            f = fnt(FONT_MONO, fs)
            w = int(d.textlength(label, font=f) + 36)
            if x + w > W - 88:
                x = 88
                y += 66
            local = max(0, min(1, (t - T[5] - 0.4 - i * 0.16) / 0.25))
            if local > 0:
                pill(d, x, y, label, a=int(a * local), fs=fs)
            x += w + 10
        d.text((88, 1400), "Tu caso, revisado contigo.", font=fnt(FONT_BOLD, 34), fill=af(WHITE, a))
    elif idx == 7:
        kicker(d, "NO LO DEJES PARA MAÑANA", 950, RED, a)
        d.text((88, 992), "NO ESPERES.", font=fnt(FONT_SERIF, 100), fill=af(WHITE, a))
        d.text((88, 1125), "Entra a gdlegalcorp.com", font=fnt(FONT_BOLD, 42), fill=af(CYAN, a))
        d.text((88, 1185), "Envía tu caso hoy.", font=fnt(FONT_SERIF, 66), fill=af(GOLD, a))
        label = "ENVÍA TU CASO"
        f = fnt(FONT_MONO, 26)
        tw = d.textlength(label, font=f)
        d.rounded_rectangle((88, 1285, 88 + tw + 80, 1365), radius=40, fill=af(GOLD, a))
        d.text((88 + 40, 1308), label, font=f, fill=af((24, 18, 5), a))
        d.text((88, 1400), "Link en bio · gdlegalcorp.com", font=fnt(FONT_MONO, 25), fill=af(WHITE, a))
        d.text((88, 1450), "Abogados verificados · Confidencialidad", font=fnt(FONT_REG, 26), fill=af(MUTED, a))
    return ov

def make_frames():
    card_path = os.path.join(HERE, "stock-card.mp4")
    out_path = os.path.join(HERE, "tiktok-real-silent.mp4")
    writer = imageio_ffmpeg.write_frames(
        out_path, (W, H), fps=FPS, codec="libx264", quality=7,
        pix_fmt_in="rgb24", macro_block_size=1,
        output_params=["-crf", "19", "-preset", "medium", "-movflags", "+faststart"],
        ffmpeg_log_level="error"
    )
    writer.send(None)
    mask = Image.new("L", (CARD_W, CARD_H), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0, 0, CARD_W - 1, CARD_H - 1), radius=28, fill=255)
    reader = imageio_ffmpeg.read_frames(card_path)
    meta = next(reader)
    total = int(DURATION * FPS)
    for n in range(total):
        try:
            raw = next(reader)
        except StopIteration:
            break
        t = n / FPS
        idx = 1
        for i in range(1, len(T)):
            if T[i - 1] <= t < T[i]:
                idx = i
                break
        start = T[idx - 1]
        if idx == 1:
            alpha, offset = 1.0, 0
        else:
            p = min(1.0, (t - start) / 0.28)
            alpha = p
            offset = int((1 - (1 - p) ** 3) * 40)
        frame = BASE.copy()
        card = Image.frombytes("RGB", (CARD_W, CARD_H), raw)
        frame.paste(card, (CARD_X, CARD_Y), mask)
        dr = ImageDraw.Draw(frame)
        dr.rounded_rectangle((CARD_X, CARD_Y, CARD_X + CARD_W, CARD_Y + CARD_H), radius=28, outline=(232, 197, 107), width=3)
        # small attribution
        dr.text((88, 1722), "IMÁGENES DE STOCK · FINES ILUSTRATIVOS", font=fnt(FONT_MONO, 17), fill=(120, 136, 158))
        layer = scene(idx, t, alpha)
        if offset:
            shifted = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            shifted.alpha_composite(layer, (0, offset))
            layer = shifted
        frame = Image.alpha_composite(frame.convert("RGBA"), layer).convert("RGB")
        dr = ImageDraw.Draw(frame, "RGBA")
        x0, x1, y = 88, W - 88, 172
        dr.line([(x0, y), (x1, y)], fill=(255, 255, 255, 35), width=4)
        xp = x0 + (x1 - x0) * (t / DURATION)
        dr.line([(x0, y), (xp, y)], fill=(232, 197, 107, 200), width=4)
        dr.ellipse((xp - 6, y - 6, xp + 6, y + 6), fill=(232, 197, 107, 240))
        writer.send(np.asarray(frame, dtype=np.uint8).tobytes())
        if n % 150 == 0:
            print("real frame", n, "/", total, flush=True)
    reader.close()
    writer.close()
    print("silent real", out_path)
    return out_path

def mux(video):
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    source_audio = os.path.join(HERE, "tiktok-gd-legal-v2-32s.mp4")
    out = os.path.join(HERE, "tiktok-gd-legal-v3-personas-reales.mp4")
    cmd = [
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-i", video, "-i", source_audio,
        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "copy",
        "-t", str(DURATION), "-movflags", "+faststart", out
    ]
    subprocess.run(cmd, check=True)
    print("final real", out)

if __name__ == "__main__":
    video = make_frames()
    mux(video)
