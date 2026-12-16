import os, math, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

W, H = 1080, 1920
FPS = 30
DURATION = 30.0
OUT_DIR = os.path.dirname(os.path.abspath(__file__))
BG1 = (6, 10, 20)
BG2 = (15, 26, 47)
GOLD = (232, 197, 107)
CYAN = (94, 234, 212)
WHITE = (240, 245, 252)
MUTED = (151, 166, 187)
FONT_BOLD = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"
FONT_SERIF = r"C:\Windows\Fonts\georgiab.ttf"
FONT_MONO = r"C:\Windows\Fonts\consolab.ttf"

# Times aligned to the voiceover sections (voice is ~28.85s)
T = [0.0, 5.7, 11.6, 17.9, 21.6, 25.4, 30.0]

def fnt(path, size):
    return ImageFont.truetype(path, size)

def ease_out(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3

def gradient(w, h, c1, c2):
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        d.line([(0, y), (w, y)], fill=(
            int(c1[0] + (c2[0] - c1[0]) * t),
            int(c1[1] + (c2[1] - c1[1]) * t),
            int(c1[2] + (c2[2] - c1[2]) * t),
        ))
    return img

def gd_mark(d, x, y, size, alpha=255):
    o = (232, 197, 107, alpha)
    d.rounded_rectangle((x, y, x + size, y + size), radius=int(size * 0.24),
                        fill=(13, 22, 40, min(alpha, 255)), outline=o, width=max(2, size // 26))
    f = fnt(FONT_SERIF, int(size * 0.42))
    txt = "GD"
    bb = d.textbbox((0, 0), txt, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.text((x + (size - tw) / 2 - bb[0], y + (size - th) / 2 - bb[1]), txt, font=f, fill=(232, 197, 107, alpha))

def scales(d, cx, cy, s, color=(232, 197, 107, 170), width=5):
    d.line([(cx, cy - s * 0.75), (cx, cy + s * 0.55)], fill=color, width=width)
    d.line([(cx - s * 0.62, cy - s * 0.45), (cx + s * 0.62, cy - s * 0.45)], fill=color, width=width)
    d.arc((cx - s * 0.5, cy + s * 0.4, cx + s * 0.5, cy + s * 0.72), 180, 360, fill=color, width=width)
    for side in (-1, 1):
        x = cx + side * s * 0.52
        d.line([(x, cy - s * 0.42), (x - side * s * 0.16, cy - s * 0.05)], fill=color, width=max(2, width - 1))
        d.line([(x, cy - s * 0.42), (x + side * s * 0.16, cy - s * 0.05)], fill=color, width=max(2, width - 1))
        d.arc((x - s * 0.2, cy - s * 0.15, x + s * 0.2, cy + s * 0.15), 0, 180, fill=color, width=max(2, width - 1))
    d.ellipse((cx - width - 5, cy - s * 0.82, cx + width + 5, cy - s * 0.82 + 2 * (width + 5)), fill=color)

def shield(d, cx, cy, w, h, color=(232, 197, 107, 200), width=6):
    pts = [
        (cx, cy - h / 2), (cx + w / 2, cy - h / 3), (cx + w / 2, cy + h * 0.05),
        (cx + w * 0.32, cy + h * 0.38), (cx, cy + h / 2),
        (cx - w * 0.32, cy + h * 0.38), (cx - w / 2, cy + h * 0.05), (cx - w / 2, cy - h / 3),
    ]
    d.line(pts + [pts[0]], fill=color, width=width, joint="curve")
    d.rounded_rectangle((cx - w * 0.18, cy - h * 0.03, cx + w * 0.18, cy + h * 0.25),
                        radius=14, outline=color, width=width)
    d.arc((cx - w * 0.12, cy - h * 0.18, cx + w * 0.12, cy + h * 0.08), 180, 360, fill=color, width=width)
    d.ellipse((cx - 9, cy + h * 0.07, cx + 9, cy + h * 0.07 + 18), fill=color)

def text_wrap(d, text, f, max_w):
    words = text.split()
    lines, cur = [], ""
    for w in words:
        test = (cur + " " + w).strip()
        if d.textlength(test, font=f) <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines

def draw_wrap(d, x, y, text, f, fill, max_w, gap=12):
    for line in text_wrap(d, text, f, max_w):
        d.text((x, y), line, font=f, fill=fill)
        y += f.size + gap
    return y

def draw_center(d, y, text, f, fill):
    tw = d.textlength(text, font=f)
    d.text(((W - tw) / 2, y), text, font=f, fill=fill)

def kicker(d, text, y, color=GOLD, alpha=255):
    d.text((90, y), text.upper(), font=fnt(FONT_MONO, 24), fill=(*color, alpha))
    d.line([(90, y + 40), (230, y + 40)], fill=(232, 197, 107, min(alpha, 200)), width=3)

def pill(d, x, y, label, alpha=255, fs=22):
    f = fnt(FONT_MONO, fs)
    tw = d.textlength(label, font=f)
    w = int(tw + 44)
    h = fs + 30
    d.rounded_rectangle((x, y, x + w, y + h), radius=h // 2,
                        fill=(232, 197, 107, min(22, alpha)), outline=(232, 197, 107, min(100, alpha)), width=2)
    d.text((x + 22, y + (h - fs) / 2 - 4), label, font=f, fill=(238, 208, 133, alpha))
    return w

def background():
    img = gradient(W, H, BG1, BG2)
    d = ImageDraw.Draw(img, "RGBA")
    for (cx, cy, r, color) in [
        (900, 260, 520, (34, 62, 108, 55)),
        (130, 1500, 480, (16, 74, 78, 38)),
        (850, 1700, 360, (95, 72, 24, 25)),
    ]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    for x in range(0, W, 54):
        d.line([(x, 0), (x, H)], fill=(255, 255, 255, 5), width=1)
    for y in range(0, H, 54):
        d.line([(0, y), (W, y)], fill=(255, 255, 255, 5), width=1)
    d.rounded_rectangle((34, 34, W - 34, H - 34), radius=30, outline=(232, 197, 107, 80), width=3)
    d.rounded_rectangle((48, 48, W - 48, H - 48), radius=24, outline=(255, 255, 255, 14), width=1)
    # top brand
    gd_mark(d, 82, 80, 58)
    d.text((158, 84), "GD LEGAL CORP", font=fnt(FONT_MONO, 20), fill=WHITE)
    d.text((158, 112), "LEGALTECH CRIPTO", font=fnt(FONT_MONO, 14), fill=GOLD)
    web = "gdlegalcorp.com"
    f = fnt(FONT_MONO, 22)
    d.text((W - 84 - d.textlength(web, font=f), 98), web, font=f, fill=MUTED)
    # footer
    d.line([(88, H - 130), (W - 88, H - 130)], fill=(255, 255, 255, 25), width=1)
    d.text((88, H - 108), "Consultas legales · Abogados verificados · Confidencialidad", font=fnt(FONT_REG, 20), fill=(120, 136, 158))
    ff = fnt(FONT_MONO, 15)
    d.text((W - 88 - d.textlength("GD LEGAL CORP", font=ff), H - 108), "GD LEGAL CORP", font=ff, fill=(120, 136, 158))
    return img

BASE = background()

def scene(idx, t, alpha):
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    a = int(255 * alpha)
    if idx == 1:
        kicker(d, "PROBLEMA LEGAL", 230, alpha=a)
        d.text((90, 310), "¿Te bloquearon", font=fnt(FONT_SERIF, 104), fill=(*WHITE, a))
        d.text((90, 430), "la cuenta?", font=fnt(FONT_SERIF, 104), fill=(*WHITE, a))
        d.text((90, 580), "o tienes un", font=fnt(FONT_REG, 74), fill=(*MUTED, a))
        d.text((90, 670), "problema legal?", font=fnt(FONT_SERIF, 104), fill=(*GOLD, a))
        d.text((90, 890), "No tienes que resolverlo solo.", font=fnt(FONT_BOLD, 46), fill=(*WHITE, a))
        d.text((90, 970), "GD Legal Corp · Abogados verificados", font=fnt(FONT_MONO, 25), fill=(*MUTED, a))
        scales(d, 840, 1280, 190, color=(232, 197, 107, int(150 * alpha)), width=6)
        shield(d, 870, 1600, 160, 200, color=(232, 197, 107, int(90 * alpha)), width=4)
    elif idx == 2:
        kicker(d, "ABOGADOS VERIFICADOS", 260, alpha=a)
        d.text((90, 340), "No tienes que", font=fnt(FONT_SERIF, 84), fill=(*WHITE, a))
        d.text((90, 438), "resolverlo solo.", font=fnt(FONT_SERIF, 84), fill=(*GOLD, a))
        draw_wrap(d, 90, 590, "En GD Legal Corp conectamos tu caso con abogados verificados.", fnt(FONT_REG, 38), (*MUTED, a), 860, 14)
        # checks
        checks = ["KYC verificado", "Confidencialidad", "Seguimiento claro"]
        for i, item in enumerate(checks):
            y = 850 + i * 120
            aa = int(a * max(0, min(1, (t - T[1] - 0.6 - i * 0.2) / 0.4)))
            if aa > 0:
                d.ellipse((92, y, 140, y + 48), fill=(94, 234, 212, min(aa, 55)), outline=(94, 234, 212, aa), width=3)
                d.line([(106, y + 24), (118, y + 36), (130, y + 14)], fill=(94, 234, 212, aa), width=5)
                d.text((164, y + 2), item, font=fnt(FONT_BOLD, 40), fill=(*WHITE, aa))
        shield(d, 860, 1320, 190, 240, color=(232, 197, 107, int(160 * alpha)), width=5)
    elif idx == 3:
        kicker(d, "NO SOLO CASOS CRIPTO", 230, alpha=a)
        d.text((90, 310), "También penal,", font=fnt(FONT_SERIF, 84), fill=(*GOLD, a))
        d.text((90, 410), "mercantil,", font=fnt(FONT_SERIF, 84), fill=(*GOLD, a))
        d.text((90, 510), "civil y más.", font=fnt(FONT_SERIF, 84), fill=(*WHITE, a))
        draw_wrap(d, 90, 650, "Aceptamos consultas de todo tipo de caso.", fnt(FONT_REG, 36), (*MUTED, a), 860, 12)
        labels = ["PENAL", "MERCANTIL", "CIVIL", "LABORAL", "FAMILIAR", "BANCARIO", "CRIPTO/P2P"]
        x, y = 90, 770
        for i, label in enumerate(labels):
            fs = 21
            f = fnt(FONT_MONO, fs)
            w = int(d.textlength(label, font=f) + 44)
            if x + w > W - 90:
                x = 90
                y += 74
            local = max(0, min(1, (t - T[2] - 0.7 - i * 0.18) / 0.35))
            if local > 0:
                pill(d, x, y, label, alpha=int(a * local), fs=fs)
            x += w + 12
        scales(d, 850, 1410, 150, color=(232, 197, 107, int(85 * alpha)), width=5)
    elif idx == 4:
        kicker(d, "CUÉNTANOS TU CASO", 240, alpha=a)
        d.text((90, 300), "Cuéntanos tu caso.", font=fnt(FONT_SERIF, 96), fill=(*WHITE, a))
        d.text((90, 450), "Un abogado lo revisa y te orienta.", font=fnt(FONT_REG, 42), fill=(*GOLD, a))
        steps = [
            ("01", "Envía tu caso", "en gdlegalcorp.com"),
            ("02", "Un abogado lo revisa", "con confidencialidad"),
            ("03", "Recibe orientación", "y seguimiento en tu panel"),
        ]
        for i, (num, title, sub) in enumerate(steps):
            local = max(0, min(1, (t - T[3] - 0.4 - i * 0.35) / 0.4))
            aa = int(a * local)
            if aa <= 0:
                continue
            y = 640 + i * 250
            d.rounded_rectangle((82, y, W - 82, y + 190), radius=28,
                                fill=(18, 29, 51, min(210, aa)), outline=(255, 255, 255, min(25, aa)), width=2)
            d.rounded_rectangle((108, y + 45, 210, y + 147), radius=24,
                                fill=(232, 197, 107, min(40, aa)), outline=(232, 197, 107, aa), width=2)
            d.text((135, y + 68), num, font=fnt(FONT_MONO, 38), fill=(*GOLD, aa))
            d.text((248, y + 48), title, font=fnt(FONT_BOLD, 44), fill=(*WHITE, aa))
            d.text((248, y + 110), sub, font=fnt(FONT_REG, 30), fill=(*MUTED, aa))
    elif idx == 5:
        kicker(d, "CONFIANZA Y SEGURIDAD", 230, alpha=a)
        d.text((90, 310), "Abogados", font=fnt(FONT_SERIF, 96), fill=(*WHITE, a))
        d.text((90, 420), "verificados.", font=fnt(FONT_SERIF, 96), fill=(*GOLD, a))
        d.text((90, 580), "Confidencialidad.", font=fnt(FONT_SERIF, 68), fill=(*WHITE, a))
        d.text((90, 675), "Acceso 24/7 a tu expediente.", font=fnt(FONT_BOLD, 58), fill=(*CYAN, a))
        d.text((90, 790), "Tu información, protegida.", font=fnt(FONT_REG, 42), fill=(*MUTED, a))
        shield(d, 850, 1280, 240, 310, color=(232, 197, 107, int(180 * alpha)), width=7)
    elif idx == 6:
        # Final CTA
        gd_mark(d, 430, 280, 220)
        draw_center(d, 580, "GD LEGAL CORP", fnt(FONT_SERIF, 88), (*WHITE, a))
        draw_center(d, 730, "Envía tu caso hoy.", fnt(FONT_SERIF, 92), (*GOLD, a))
        draw_center(d, 880, "Link en bio · gdlegalcorp.com", fnt(FONT_MONO, 34), (*WHITE, a))
        # CTA button
        label = "ENTRA AHORA"
        f = fnt(FONT_MONO, 30)
        tw = d.textlength(label, font=f)
        bx = (W - (tw + 100)) / 2
        d.rounded_rectangle((bx, 1050, bx + tw + 100, 1150), radius=50, fill=(232, 197, 107, a))
        d.text((bx + 50, 1078), label, font=f, fill=(24, 18, 5, a))
        draw_center(d, 1240, "Abogados verificados · Confidencialidad", fnt(FONT_REG, 32), (*MUTED, a))
        scales(d, 540, 1530, 130, color=(232, 197, 107, int(110 * alpha)), width=5)
    return ov

def make_frames():
    video_path = os.path.join(OUT_DIR, "tiktok-silent.mp4")
    writer = imageio_ffmpeg.write_frames(
        video_path, (W, H), fps=FPS, codec="libx264", quality=7,
        pix_fmt_in="rgb24", macro_block_size=1,
        output_params=["-crf", "20", "-preset", "medium", "-movflags", "+faststart"],
        ffmpeg_log_level="error"
    )
    writer.send(None)
    total = int(DURATION * FPS)
    for n in range(total):
        t = n / FPS
        idx = 0
        for i in range(1, len(T)):
            if T[i - 1] <= t < T[i]:
                idx = i
                break
        if idx == 0:
            idx = 1
        # transition from previous scene
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        start = T[idx - 1]
        if t - start < 0.38 and idx > 1:
            pv = idx - 1
            layer = Image.alpha_composite(scene(pv, t, 1.0), scene(idx, t, ease_out((t - start) / 0.38)))
        else:
            fade = ease_out((t - start) / 0.45) if t - start < 0.45 else 1.0
            layer = scene(idx, t, fade)
        frame = Image.alpha_composite(BASE.convert("RGBA"), layer).convert("RGB")
        dr = ImageDraw.Draw(frame, "RGBA")
        # progress
        x0, x1, y = 88, W - 88, 172
        dr.line([(x0, y), (x1, y)], fill=(255, 255, 255, 35), width=4)
        dr.line([(x0, y), (x0 + (x1 - x0) * (t / DURATION), y)], fill=(232, 197, 107, 190), width=4)
        dr.ellipse((x0 + (x1 - x0) * (t / DURATION) - 6, y - 6, x0 + (x1 - x0) * (t / DURATION) + 6, y + 6), fill=(232, 197, 107, 240))
        writer.send(np.asarray(frame, dtype=np.uint8).tobytes())
        if n % 150 == 0:
            print("frame", n, "/", total, flush=True)
    writer.close()
    print("silent video written", video_path)
    return video_path

def make_music():
    sr = 44100
    n = int(DURATION * sr)
    t = np.arange(n) / sr
    # Ambient cinematic pad with four slow chords
    chords = [
        (110.00, 164.81, 261.63),
        (87.31, 130.81, 220.00),
        (130.81, 196.00, 329.63),
        (98.00, 146.83, 246.94),
    ]
    pad = np.zeros(n)
    seg = int(DURATION / 4 * sr)
    for i, ch in enumerate(chords):
        start = i * seg
        end = min(n, (i + 1) * seg + sr // 3)
        tt = t[start:end] - t[start]
        env = np.minimum(1, tt / 1.5) * np.minimum(1, (t[end - 1] - t[start:end]) / 1.5)
        for freq in ch:
            pad[start:end] += 0.08 * np.sin(2 * np.pi * freq * tt) * env
            pad[start:end] += 0.025 * np.sin(2 * np.pi * freq * 2 * tt + 0.7) * env
    # soft low pulse
    pulse = np.zeros(n)
    for k in range(int(DURATION * 1.25)):
        pos = int(k / 1.25 * sr)
        if pos >= n:
            break
        length = int(0.18 * sr)
        tt = np.arange(length) / sr
        env = np.exp(-tt * 18)
        pulse[pos:pos + length] += 0.16 * np.sin(2 * np.pi * (58 - 18 * tt) * tt) * env[:max(0, min(length, n - pos))]
    # light airy noise shimmer
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 0.006, n)
    # stereo with slight width
    left = pad + pulse * 0.8 + noise
    right = pad + pulse + noise * 0.7
    stereo = np.stack([left, right], axis=1)
    peak = np.max(np.abs(stereo)) or 1
    stereo = stereo / peak * 0.7
    import wave
    path = os.path.join(OUT_DIR, "tiktok-musica.wav")
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes((stereo * 32767).astype(np.int16).tobytes())
    print("music written", path)
    return path

def mux(video, music):
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    voice = os.path.join(OUT_DIR, "tiktok-voz.mp3")
    out = os.path.join(OUT_DIR, "tiktok-gd-legal-30s.mp4")
    cmd = [
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-i", video, "-i", voice, "-i", music,
        "-filter_complex",
        "[1:a]adelay=150:all=1[a1];[2:a]volume=0.18[a2];[a1][a2]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0,volume=1.4,loudnorm=I=-15:TP=-1.5:LRA=11[a]",
        "-map", "0:v:0", "-map", "[a]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-t", str(DURATION), "-movflags", "+faststart", out
    ]
    subprocess.run(cmd, check=True)
    print("final written", out)

if __name__ == "__main__":
    video = make_frames()
    music = make_music()
    mux(video, music)
