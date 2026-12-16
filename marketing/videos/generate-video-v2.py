import os, sys, math, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg
import importlib.util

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
ORANGE = (251, 146, 60)
DARK = (13, 22, 40)

# Sentence boundary timings from the voiceover
T = [0.0, 3.95, 7.57, 12.10, 15.54, 19.37, 26.76, 32.0]

def fnt(path, size):
    return ImageFont.truetype(path, size)

def alpha_fill(color, a):
    ai = int(round(max(0, min(255, a))))
    return (color[0], color[1], color[2], ai)

def kicker(d, text, y, color=GOLD, a=255):
    d.text((90, y), text, font=fnt(FONT_MONO, 24), fill=alpha_fill(color, a))
    d.line([(90, y + 40), (230, y + 40)], fill=alpha_fill(GOLD, min(a, 200)), width=3)

def center(d, y, text, f, color, a=255):
    tw = d.textlength(text, font=f)
    d.text(((W - tw) / 2, y), text, font=f, fill=alpha_fill(color, a))

def wrap_lines(d, text, f, maxw):
    words = text.split()
    lines, cur = [], ""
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

def draw_wrap(d, x, y, text, f, color, maxw, a=255, gap=10):
    for line in wrap_lines(d, text, f, maxw):
        d.text((x, y), line, font=f, fill=alpha_fill(color, a))
        y += f.size + gap
    return y

def pill(d, x, y, label, a=255, fs=21):
    f = fnt(FONT_MONO, fs)
    tw = d.textlength(label, font=f)
    w = int(tw + 42)
    h = fs + 30
    d.rounded_rectangle((x, y, x + w, y + h), radius=h // 2,
                        fill=alpha_fill(GOLD, min(24, a)), outline=alpha_fill(GOLD, min(110, a)), width=2)
    d.text((x + 21, y + (h - fs) / 2 - 4), label, font=f, fill=alpha_fill(GOLD, a))
    return w

def scene(idx, t, a):
    a = int(round(255 * a))
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    if idx == 1:
        # Hook: immediate, no slow intro
        kicker(d, "ALERTA LEGAL", 230, a=a)
        d.text((88, 292), "NO", font=fnt(FONT_SERIF, 104), fill=alpha_fill(RED, a))
        d.text((265, 292), "PUBLIQUES", font=fnt(FONT_SERIF, 104), fill=alpha_fill(WHITE, a))
        d.text((88, 425), "TU PROBLEMA LEGAL", font=fnt(FONT_SERIF, 72), fill=alpha_fill(WHITE, a))
        d.text((88, 545), "EN TIKTOK.", font=fnt(FONT_SERIF, 112), fill=alpha_fill(GOLD, a))
        d.text((88, 720), "Ni en grupos de WhatsApp.", font=fnt(FONT_BOLD, 48), fill=alpha_fill(WHITE, a))
        d.line([(88, 800), (530, 800)], fill=alpha_fill(RED, min(a, 190)), width=5)
        d.text((88, 835), "HOY: 3 errores que debes evitar.", font=fnt(FONT_MONO, 28), fill=alpha_fill(MUTED, a))
        gv.scales(d, 850, 1340, 190, color=alpha_fill(GOLD, int(150 * a / 255)), width=6)
    elif idx == 2:
        kicker(d, "ERROR 01", 230, RED, a)
        d.text((760, 190), "01", font=fnt(FONT_SERIF, 300), fill=(232, 197, 107, int(32 * a / 255)))
        d.text((88, 320), "CONTAR TODO.", font=fnt(FONT_SERIF, 118), fill=alpha_fill(WHITE, a))
        draw_wrap(d, 90, 520, "Nombres. Documentos. Conversaciones.", fnt(FONT_BOLD, 44), MUTED, 850, a, 10)
        d.text((90, 700), "La otra parte puede leerlo.", font=fnt(FONT_BOLD, 56), fill=alpha_fill(RED, a))
    elif idx == 3:
        kicker(d, "ERROR 02", 230, RED, a)
        d.text((760, 190), "02", font=fnt(FONT_SERIF, 300), fill=(232, 197, 107, int(32 * a / 255)))
        d.text((88, 320), "NO GUARDAR", font=fnt(FONT_SERIF, 112), fill=alpha_fill(WHITE, a))
        d.text((88, 440), "PRUEBAS.", font=fnt(FONT_SERIF, 128), fill=alpha_fill(GOLD, a))
        draw_wrap(d, 90, 640, "Capturas. Mensajes. Fechas.", fnt(FONT_BOLD, 48), MUTED, 850, a, 10)
        d.text((90, 800), "Sin pruebas, tu versión pesa menos.", font=fnt(FONT_BOLD, 46), fill=alpha_fill(RED, a))
    elif idx == 4:
        kicker(d, "ERROR 03", 230, RED, a)
        d.text((760, 190), "03", font=fnt(FONT_SERIF, 300), fill=(232, 197, 107, int(32 * a / 255)))
        d.text((88, 320), "ESPERAR.", font=fnt(FONT_SERIF, 148), fill=alpha_fill(RED, a))
        d.text((90, 560), "El problema puede crecer.", font=fnt(FONT_BOLD, 54), fill=alpha_fill(WHITE, a))
        d.text((90, 670), "Tus opciones se reducen.", font=fnt(FONT_BOLD, 54), fill=alpha_fill(GOLD, a))
    elif idx == 5:
        kicker(d, "NO IMPROVISES", 230, a=a)
        d.text((90, 320), "NO NECESITAS", font=fnt(FONT_SERIF, 86), fill=alpha_fill(WHITE, a))
        d.text((90, 430), "SABER DE LEYES.", font=fnt(FONT_SERIF, 86), fill=alpha_fill(WHITE, a))
        d.text((90, 575), "NECESITAS SABER", font=fnt(FONT_BOLD, 60), fill=alpha_fill(MUTED, a))
        d.text((90, 670), "A QUIÉN PREGUNTAR.", font=fnt(FONT_SERIF, 76), fill=alpha_fill(GOLD, a))
        d.text((90, 860), "Un abogado verificado te orienta.", font=fnt(FONT_REG, 42), fill=alpha_fill(CYAN, a))
    elif idx == 6:
        kicker(d, "ABOGADOS VERIFICADOS", 230, a=a)
        d.text((90, 310), "GD LEGAL CORP", font=fnt(FONT_SERIF, 94), fill=alpha_fill(WHITE, a))
        d.text((90, 430), "revisa tu caso.", font=fnt(FONT_SERIF, 94), fill=alpha_fill(GOLD, a))
        draw_wrap(d, 90, 590, "Penal, mercantil, civil, laboral, familiar, bancario y cripto/P2P.", fnt(FONT_REG, 38), MUTED, 850, a, 12)
        labels = ["PENAL", "MERCANTIL", "CIVIL", "LABORAL", "FAMILIAR", "BANCARIO", "CRIPTO/P2P"]
        x, y = 90, 760
        for i, label in enumerate(labels):
            fs = 22
            f = fnt(FONT_MONO, fs)
            w = int(d.textlength(label, font=f) + 42)
            if x + w > W - 90:
                x = 90
                y += 78
            local = max(0, min(1, (t - T[5] - 0.5 - i * 0.18) / 0.28))
            if local > 0:
                pill(d, x, y, label, a=int(a * local), fs=fs)
            x += w + 14
        d.text((90, 1010), "Tu caso, revisado contigo.", font=fnt(FONT_BOLD, 44), fill=alpha_fill(WHITE, a))
        gv.shield(d, 840, 1490, 220, 280, color=alpha_fill(GOLD, int(150 * a / 255)), width=6)
    elif idx == 7:
        kicker(d, "NO LO DEJES PARA MAÑANA", 230, RED, a)
        d.text((88, 320), "NO ESPERES.", font=fnt(FONT_SERIF, 132), fill=alpha_fill(WHITE, a))
        center(d, 520, "Entra a gdlegalcorp.com", fnt(FONT_BOLD, 62), CYAN, a)
        center(d, 650, "Envía tu caso hoy.", fnt(FONT_SERIF, 96), GOLD, a)
        label = "ENVÍA TU CASO"
        f = fnt(FONT_MONO, 32)
        tw = d.textlength(label, font=f)
        bx = (W - (tw + 110)) / 2
        d.rounded_rectangle((bx, 850, bx + tw + 110, 960), radius=55, fill=alpha_fill(GOLD, a))
        d.text((bx + 55, 882), label, font=f, fill=alpha_fill((24, 18, 5), a))
        center(d, 1010, "Link en bio · gdlegalcorp.com", fnt(FONT_MONO, 30), WHITE, a)
        center(d, 1120, "Abogados verificados · Confidencialidad", fnt(FONT_REG, 32), MUTED, a)
        gv.gd_mark(d, 430, 1270, 220, alpha=a)
        center(d, 1530, "GD LEGAL CORP", fnt(FONT_SERIF, 76), WHITE, a)
    return ov

def make_frames():
    video_path = os.path.join(HERE, "tiktok-v2-silent.mp4")
    writer = imageio_ffmpeg.write_frames(
        video_path, (W, H), fps=FPS, codec="libx264", quality=7,
        pix_fmt_in="rgb24", macro_block_size=1,
        output_params=["-crf", "19", "-preset", "medium", "-movflags", "+faststart"],
        ffmpeg_log_level="error"
    )
    writer.send(None)
    total = int(DURATION * FPS)
    for n in range(total):
        t = n / FPS
        idx = 1
        for i in range(1, len(T)):
            if T[i - 1] <= t < T[i]:
                idx = i
                break
        if idx >= len(T):
            idx = len(T) - 1
        start = T[idx - 1]
        if idx == 1:
            alpha = 1.0
            offset = 0
        else:
            p = min(1.0, (t - start) / 0.30)
            alpha = p
            offset = int((1 - (1 - (1 - p) ** 3)) * 55)
        layer = scene(idx, t, alpha)
        if offset:
            shift = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            shift.alpha_composite(layer, (0, offset))
            layer = shift
        frame = Image.alpha_composite(BASE.convert("RGBA"), layer).convert("RGB")
        dr = ImageDraw.Draw(frame, "RGBA")
        x0, x1, y = 88, W - 88, 172
        dr.line([(x0, y), (x1, y)], fill=(255, 255, 255, 35), width=4)
        xp = x0 + (x1 - x0) * (t / DURATION)
        dr.line([(x0, y), (xp, y)], fill=(232, 197, 107, 200), width=4)
        dr.ellipse((xp - 6, y - 6, xp + 6, y + 6), fill=(232, 197, 107, 240))
        writer.send(np.asarray(frame, dtype=np.uint8).tobytes())
        if n % 150 == 0:
            print("v2 frame", n, "/", total, flush=True)
    writer.close()
    print("silent v2", video_path)
    return video_path

def make_audio():
    sr = 44100
    n = int(DURATION * sr)
    t = np.arange(n) / sr
    # beat-driven bed at 100 BPM + pads
    pad = np.zeros(n)
    chords = [(110.0, 164.81, 261.63), (87.31, 130.81, 220.0), (130.81, 196.0, 329.63), (98.0, 146.83, 246.94)]
    seg = int(DURATION / 4 * sr)
    for i, ch in enumerate(chords):
        st, en = i * seg, min(n, (i + 1) * seg + sr // 4)
        tt = t[st:en] - t[st]
        env = np.minimum(1, tt / 1.0) * np.minimum(1, (t[en - 1] - t[st:en]) / 1.0)
        for fr in ch:
            pad[st:en] += 0.055 * np.sin(2 * np.pi * fr * tt) * env
    kick = np.zeros(n)
    bass = np.zeros(n)
    bpm = 100
    beat = 60 / bpm
    for k in range(int(DURATION / beat)):
        pos = int(k * beat * sr)
        length = int(0.20 * sr)
        tt = np.arange(min(length, n - pos)) / sr
        env = np.exp(-tt * 22)
        kick[pos:pos + len(tt)] += 0.35 * np.sin(2 * np.pi * (72 - 28 * tt) * tt) * env
        if k % 2 == 0:
            bass[pos:pos + len(tt)] += 0.22 * np.sin(2 * np.pi * 55 * tt) * env
    # hi-hat noise offbeats
    rng = np.random.default_rng(11)
    hat = np.zeros(n)
    for k in range(int(DURATION / (beat / 2))):
        pos = int(k * beat / 2 * sr)
        length = int(0.045 * sr)
        if pos + length > n:
            break
        env = np.exp(-np.arange(length) / sr * 70)
        hat[pos:pos + length] += rng.normal(0, 0.05, length) * env
    # SFX: booms at scene cuts, whooshes before
    sfx = np.zeros(n)
    for i, start in enumerate(T[:-1]):
        if i == 0:
            continue
        # whoosh
        pos = max(0, int((start - 0.28) * sr))
        length = int(0.28 * sr)
        if pos + length < n:
            tt = np.arange(length) / sr
            env = np.sin(np.pi * tt / tt[-1]) ** 2
            sfx[pos:pos + length] += rng.normal(0, 0.12, length) * env
        # boom
        pos = int(start * sr)
        length = int(0.35 * sr)
        if pos + length < n:
            tt = np.arange(length) / sr
            env = np.exp(-tt * 9)
            sfx[pos:pos + length] += 0.45 * np.sin(2 * np.pi * (65 - 30 * tt) * tt) * env
    left = pad + kick * 0.8 + bass + hat + sfx
    right = pad + kick + bass + hat * 0.8 + sfx
    stereo = np.stack([left, right], axis=1)
    peak = np.max(np.abs(stereo)) or 1
    stereo = stereo / peak * 0.8
    import wave
    path = os.path.join(HERE, "tiktok-v2-audio.wav")
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes((stereo * 32767).astype(np.int16).tobytes())
    print("v2 audio", path)
    return path

def mux(video, audio):
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    voice = os.path.join(HERE, "tiktok-v2-voz.mp3")
    out = os.path.join(HERE, "tiktok-gd-legal-v2-32s.mp4")
    cmd = [
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-i", video, "-i", voice, "-i", audio,
        "-filter_complex",
        "[1:a]adelay=80:all=1[a1];[2:a]volume=0.30[a2];[a1][a2]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0,volume=1.25,loudnorm=I=-15:TP=-1.5:LRA=11,volume=1.6[a]",
        "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-ar", "48000", "-ac", "2", "-t", str(DURATION), "-movflags", "+faststart", out
    ]
    subprocess.run(cmd, check=True)
    print("final v2", out)

if __name__ == "__main__":
    video = make_frames()
    audio = make_audio()
    mux(video, audio)
