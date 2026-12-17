"""Original, deterministic stereo cue and foley for the 30 second editing sample."""

import math
import random
import sys
import wave
from pathlib import Path

import numpy as np

sr = 48000
root = Path(sys.argv[1]).resolve()
root.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(716)
random.seed(716)
length = 30 * sr
music = np.zeros((length, 2))
rain = np.zeros_like(music)
fx = np.zeros_like(music)


def mix(bus, when, pan, samples):
    i = int(when * sr)
    n = min(len(samples), length - i)
    if n <= 0:
        return
    bus[i : i + n] += np.outer(
        samples[:n], [math.cos(pan * math.pi / 2), math.sin(pan * math.pi / 2)]
    )


def save(name, bus):
    out = root / (name + ".wav")
    if out.exists():
        raise FileExistsError(out)
    with wave.open(str(out), "wb") as f:
        f.setparams((2, 2, sr, length, "NONE", "not compressed"))
        f.writeframes(np.round(np.clip(bus, -0.96, 0.96) * 32767).astype("<i2").tobytes())


def note(t0, midi, v, soft=False):
    f = 440 * 2 ** ((midi - 69) / 12)
    t = np.arange(int(sr * 5.5)) / sr
    a = np.zeros(len(t))
    for h, amp in enumerate([1, 0.38, 0.16, 0.062, 0.036, 0.012], 1):
        freq = h * f * (1 + 0.00009 * h * h)
        wave1 = np.sin(2 * np.pi * freq * t + 0.18 * h)
        wave2 = np.sin(2 * np.pi * (freq + 0.37) * t + 0.1 * h)
        a += amp * (wave1 * 0.62 + wave2 * 0.38) * np.exp(-t * (0.63 + 0.32 * h))
    attack = 0.007 if not soft else 0.15
    a *= v * (1 - np.exp(-t / attack)) * np.clip((5.5 - t) * 2, 0, 1)
    mix(music, t0, 0.45 + (midi - 60) * 0.008, a)
    for dt, pan in [(0.103, 0.9), (0.196, 0.24), (0.285, 0.78), (0.44, 0.16), (0.58, 0.82)]:
        mix(music, t0 + dt, pan, a * (0.135 * math.exp(-dt * 2)))


for when, notes in [
    (0, [45, 52, 59, 64]),
    (5.3, [41, 48, 55, 57]),
    (9, [38, 45, 53, 60]),
    (12.5, [40, 47, 55, 59]),
    (16.8, [41, 48, 57, 64]),
    (20.1, [38, 45, 53, 60]),
    (23.7, [36, 43, 52, 55]),
    (26.3, [41, 48, 55, 60]),
]:
    for i, n in enumerate(notes):
        note(when + i * 0.093, n, 0.095 - i * 0.01, True)
for when, n, v in [
    (1.52, 76, 0.10),
    (2.40, 71, 0.11),
    (3.21, 72, 0.14),
    (6.32, 69, 0.055),
    (8.22, 67, 0.11),
    (9.65, 64, 0.13),
    (10.94, 71, 0.12),
    (11.62, 72, 0.12),
    (12.22, 76, 0.09),
    (14.06, 67, 0.05),
    (17.25, 69, 0.11),
    (18.14, 72, 0.07),
    (18.86, 74, 0.08),
    (22.25, 60, 0.07),
    (23.47, 64, 0.08),
    (24.48, 79, 0.20),
    (25.58, 76, 0.17),
    (26.98, 72, 0.2),
    (27.13, 69, 0.07),
]:
    note(when, n, v)
t = np.arange(length) / sr
for ch in range(2):
    hiss = rng.normal(0, 1, length)
    rain[:, ch] = (
        0.018 * np.convolve(hiss, np.ones(5) / np.sqrt(5), "same")
        + 0.010 * hiss
        + 0.009 * np.convolve(hiss, np.ones(120) / np.sqrt(120), "same")
    ) * (0.8 + 0.2 * np.sin(t * 1.55))
for i in range(520):
    t0 = random.uniform(0.03, 30)
    d = np.arange(4100) / sr
    pitch = random.uniform(480, 3800)
    mix(
        rain,
        t0,
        random.random(),
        np.sin(2 * np.pi * pitch * (d + 0.6 * d * d))
        * np.exp(-d * random.uniform(115, 260))
        * random.uniform(0.016, 0.064),
    )
for i in range(48):
    d = np.arange(4900) / sr
    pulse = np.exp(-d * 270) * rng.normal(0, 0.028, len(d))
    tick = np.exp(-d * 76) * np.sin(2 * np.pi * d * (1940 if i % 2 else 1630))
    mix(fx, 0.18 + i * 0.5, 0.63, pulse + 0.055 * tick)
for t0 in [3.42, 3.74]:
    d = np.arange(int(0.21 * sr)) / sr
    mix(
        fx,
        t0,
        0.4,
        (np.sin(2 * np.pi * d * 165) + 0.25 * np.sin(2 * np.pi * d * 330))
        * np.sin(d / 0.21 * np.pi)
        * 0.13,
    )
for t0, g in [
    (13.3, 0.08),
    (17.3, 0.07),
    (24.05, 0.20),
    (24.10, 0.13),
    (25.64, 0.075),
    (26.49, 0.052),
    (27.12, 0.032),
]:
    d = np.arange(int(sr * 0.21)) / sr
    click = t0 >= 24 and t0 < 25
    x = rng.normal(0, 1, len(d))
    if not click:
        x = np.convolve(x, np.ones(48) / np.sqrt(48), "same")
    mix(
        fx,
        t0,
        0.34,
        x * g * np.exp(-d * (110 if click else 26))
        + 0.8 * g * np.sin(2 * np.pi * (850 if click else 125) * d) * np.exp(-d * 68),
    )
for a in [music, rain, fx]:
    a *= np.minimum(1, np.minimum(t * 3, (30 - t) / 1.5))[:, None]
save("night", rain)
save("ticks", fx)
save("leave-a-light", music)
