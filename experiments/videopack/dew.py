"""Original score, environmental bed and synchronized film effects for 一滴.
Optionally encode the four Blender shots with 8 frames of head handles.
"""

import math
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

sr = 48000
duration = 18
folder = Path(sys.argv[1]).resolve()
folder.mkdir(exist_ok=True, parents=True)
rng = np.random.default_rng(725)


def save(name, audio):
    path = folder / (name + ".wav")
    with path.open("xb") as dst, wave.open(dst, "wb") as wav:
        wav.setparams((2, 2, sr, duration * sr, "NONE", "stereo"))
        wav.writeframes(np.round(np.clip(audio, -0.95, 0.95) * 32767).astype("<i2").tobytes())


def put(track, start, shape, pan=0.5):
    a = int(start * sr)
    count = min(len(track) - a, len(shape))
    track[a : a + count] += np.outer(
        shape[:count], [math.cos(pan * math.pi / 2), math.sin(pan * math.pi / 2)]
    )


def tone(track, start, f, to, length, gain, pan=0.5, attack=0.006, decay=1.1):
    t = np.arange(int(length * sr)) / sr
    phase = 2 * np.pi * (f * t + 0.5 * (to - f) * t * t / length)
    signal = np.sin(phase) + 0.16 * np.sin(phase * 2.004) + 0.05 * np.sin(phase * 3.0)
    signal *= (
        gain * (1 - np.exp(-t / attack)) * np.exp(-t * decay) * np.minimum(1, (length - t) * 8)
    )
    put(track, start, signal, pan)


def create():
    music = np.zeros((sr * duration, 2))
    air = np.zeros_like(music)
    effects = np.zeros_like(music)
    for ch in range(2):
        noise = rng.normal(0, 1, len(air))
        hiss = np.convolve(noise, np.hanning(147) / 35, "same") * 0.045
        air[:, ch] = hiss * (0.71 + 0.3 * np.sin(np.arange(len(air)) / sr * 0.95 + ch))
    tone(air, 0, 64, 59, 18, 0.073, 0.5, 1.7, 0.04)
    for at, chord in [
        (0, [47, 54, 61]),
        (3.8, [50, 57, 64]),
        (7.68, [45, 52, 59]),
        (11.9, [43, 50, 55, 59]),
        (14.9, [50, 57, 62, 66]),
    ]:
        for k, midi in enumerate(chord):
            note = 440 * 2 ** ((midi - 69) / 12)
            tone(music, at + k * 0.104, note, note * 1.002, 5, 0.084, 0.4 + 0.08 * k, 0.38, 0.42)
    for at, n in [
        (0.25, 76),
        (0.53, 71),
        (3.12, 69),
        (3.65, 78),
        (5.35, 73),
        (7.28, 71),
        (9.68, 81),
        (11.48, 74),
        (12.12, 78),
        (12.83, 81),
        (13.26, 83),
        (15.93, 85),
        (16.27, 86),
        (16.81, 90),
    ]:
        f = 440 * 2 ** ((n - 69) / 12)
        for lag, position, gain in [(0, 0.42, 0.088), (0.24, 0.84, 0.032), (0.49, 0.2, 0.014)]:
            tone(music, at + lag, f, f + 0.4, 2.6, gain, position, 0.015, 1.63)
    for at in [3.42, 5.03, 12.65, 16.57]:
        tone(effects, at, 440, 790, 0.162, 0.061, 0.62, 0.015, 10)
        tone(effects, at + 0.115, 680, 1090, 0.215, 0.044, 0.62, 0.009, 7)
    # Drop impact is frame 238 (one-based), 9.48 s.
    for f, loud in [(670, 0.23), (1270, 0.113), (280, 0.18)]:
        tone(effects, 9.48, f, f * 3.2, 0.22, loud, 0.5, 0.001, 31)
    for i in range(26):
        t = np.arange(3100) / sr
        sound = rng.normal(0, 0.048, len(t)) * np.exp(-t * 112)
        put(effects, 9.48 + rng.random() * 0.51, sound, rng.random())
    for i in range(75):
        t = np.arange(7800) / sr
        sound = np.convolve(rng.normal(0, 0.012, len(t)), np.ones(11) / 5, "same") * np.hanning(
            len(t)
        )
        put(effects, 11.3 + rng.random() * 4.7, sound, rng.random())
    t = np.arange(len(air)) / sr
    for name, track in [("低空风", air), ("新芽", music), ("水滴与信号", effects)]:
        save(name, track * np.clip(np.minimum(t * 3, (duration - t) / 1.12), 0, 1)[:, None])


def encode(frames):
    for i, (first, count) in enumerate([(1, 100), (101, 100), (201, 100), (301, 150)], 1):
        assert all((frames / f"{j:04}.png").exists() for j in range(first, first + count))
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-xerror",
                "-nostdin",
                "-n",
                "-framerate",
                "25",
                "-start_number",
                str(first),
                "-i",
                str(frames / "%04d.png"),
                "-ss",
                str((first - 1) / 25),
                "-t",
                str(count / 25),
                "-i",
                str(folder / "水滴与信号.wav"),
                "-filter:v",
                "tpad=start_mode=clone:start=8,format=yuv420p",
                "-filter:a",
                "adelay=15360S:all=1",
                "-t",
                str((count + 8) / 25),
                "-c:v",
                "libx264",
                "-threads",
                "3",
                "-crf",
                "13",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-ar",
                "48000",
                str(folder / f"{i:02}.mp4"),
            ],
            check=True,
        )


if len(sys.argv) == 2:
    create()
else:
    encode(Path(sys.argv[2]).resolve())
