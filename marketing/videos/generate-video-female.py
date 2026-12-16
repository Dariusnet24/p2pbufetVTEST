import os, subprocess, importlib.util
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, filename))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

T4 = [0.0, 5.63, 10.33, 13.37, 15.77, 20.14, 29.66, 34.0]
DURATION = 34.0

gr = load("gr", "generate-video-real.py")
gr.T = T4
gr.DURATION = DURATION
video = gr.make_frames()

gv2 = load("gv2", "generate-video-v2.py")
gv2.T = T4
gv2.DURATION = DURATION
audio = gv2.make_audio()

ff = imageio_ffmpeg.get_ffmpeg_exe()
out = os.path.join(HERE, "tiktok-gd-legal-v4-voz-femenina.mp4")
cmd = [
    ff, "-y", "-hide_banner", "-loglevel", "error",
    "-i", os.path.join(HERE, "tiktok-real-silent.mp4"),
    "-i", os.path.join(HERE, "tiktok-v4-voz.mp3"),
    "-i", audio,
    "-filter_complex",
    "[1:a]adelay=80:all=1[a1];[2:a]volume=0.22[a2];[a1][a2]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0,volume=1.25,loudnorm=I=-15:TP=-1.5:LRA=11,volume=1.6[a]",
    "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
    "-ar", "48000", "-ac", "2", "-t", str(DURATION), "-movflags", "+faststart", out
]
subprocess.run(cmd, check=True)
print("final female", out)
