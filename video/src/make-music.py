"""Procedural ambient bed (no downloads): slow Am - F - C - G pad with a soft upper shimmer. Writes public/music.mp3."""
import os, subprocess, sys
import numpy as np

SR = 44100
DUR = float(sys.argv[1]) if len(sys.argv) > 1 else 150.0
root = os.path.join(os.path.dirname(__file__), "..")
n = int(SR * DUR)
t = np.arange(n) / SR
rng = np.random.default_rng(7)

hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)
chords = [[45, 57, 60, 64], [41, 53, 57, 60], [48, 55, 60, 64], [43, 55, 59, 62]]  # Am F C G (low voicings)
seg = 8.0
mix = np.zeros(n)
for i in range(int(DUR / seg) + 2):
    a = i * seg
    ch = chords[i % 4]
    # smooth overlapping window per chord (raised cosine, 2 s crossfade on each side)
    w = np.clip((t - a + 2.0) / 2.0, 0, 1) * np.clip((a + seg + 2.0 - t) / 2.0, 0, 1)
    w = np.sin(w * np.pi / 2) ** 2
    if not w.any():
        continue
    for m in ch:
        for det, amp in ((0.0, 1.0), (0.35, 0.7), (-0.4, 0.7)):  # slight detune = chorus
            f = hz(m) * (1 + det / 100)
            mix += w * amp * (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)) / (1 + (m - 40) / 12)
# gentle upper shimmer: sparse soft bell notes from the chord tones
for i in range(int(DUR / 4.0)):
    a = i * 4.0 + 0.5
    m = chords[(i // 2) % 4][1 + (i % 3)] + 24
    env = np.exp(-(np.clip(t - a, 0, None)) * 1.1) * (t >= a)
    mix += 0.10 * env * np.sin(2 * np.pi * hz(m) * t)
# slow tremolo, then a one-pole low-pass for warmth
mix *= 0.85 + 0.15 * np.sin(2 * np.pi * 0.11 * t)
alpha = 0.06
y = np.empty_like(mix)
acc = 0.0
for k in range(n):
    acc += alpha * (mix[k] - acc)
    y[k] = acc
mix = y
mix += rng.normal(0, 0.0004, n)
# normalise to about -16 dBFS RMS (the video then applies -24 dB, -28 dB under the interviewer)
rms = np.sqrt(np.mean(mix**2))
mix *= (10 ** (-16 / 20)) / rms
mix = np.clip(mix, -0.95, 0.95)
stereo = np.stack([mix, np.roll(mix, 700)], axis=1)  # tiny Haas offset for width
raw = (stereo * 32767).astype("<i2").tobytes()
os.makedirs(os.path.join(root, "public"), exist_ok=True)
out = os.path.join(root, "public", "music.mp3")
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "libmp3lame", "-b:a", "192k", out], input=raw, check=True)
print("music", out, DUR, "s")
