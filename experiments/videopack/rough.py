"""Manual editing control for E3/E6/E8. Requires authorized 01 .. 06 portrait PNG inputs."""

import hashlib
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

root = Path(tempfile.mkdtemp(prefix="tcd-"))
print(root, flush=True)
source = Path(sys.argv[1]).resolve()


def tool(name, *args):
    return subprocess.check_output([name, *args], cwd=root)


def ff(*args):
    return tool("ffmpeg", "-v", "error", "-nostdin", "-n", *args)


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def record():
    return {p.name: digest(p) for p in sorted(root.glob("shot*.mp4"))}


start = time.monotonic()
for i, seconds in enumerate([4, 5, 4, 6, 5, 6], 1):
    ff(
        "-loop",
        "1",
        "-framerate",
        "25",
        "-i",
        source / f"{i:02}.png",
        "-t",
        str(seconds),
        "-vf",
        "scale=540:960:force_original_aspect_ratio=increase,crop=540:960,setsar=1,format=yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "14",
        f"shot{i}.mp4",
    )
tool("say", "-r", "155", "-v", "Tingting", "-o", "voice.aiff", "爸，今天真要关门了。")


def make(name, edit):
    names = ["shot2.mp4", edit, "shot6.mp4"]
    (root / "edit.txt").write_text("".join("file '" + p + "'\n" for p in names))
    ff(
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
        "edit.txt",
        "-i",
        "voice.aiff",
        "-af",
        "adelay=6000:all=1,apad=whole_dur=17",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        name + ".mp4",
    )
    probe = json.loads(
        tool(
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,nb_frames,duration",
            "-of",
            "json",
            name + ".mp4",
        )
    )
    video, audio = probe["streams"]
    assert int(video["nb_frames"]) == 425 and abs(float(audio["duration"]) - 17) < 0.021
    assert abs(float(video["duration"]) - 17) < 0.001
    return [
        l.split(b",")[-1]
        for l in ff("-i", name + ".mp4", "-map", "0:v", "-f", "framemd5", "-").splitlines()
        if not l.startswith(b"#")
    ]


before = record()
ff("-i", "shot4.mp4", "-vf", "eq=contrast=1.07", "-c:v", "libx264", "-crf", "14", "candidate.mp4")
a, b, c = make("original", "shot4.mp4"), make("changed", "candidate.mp4"), make("undo", "shot4.mp4")
assert a == c and a[:125] == b[:125] and a[275:] == b[275:] and a[125:275] != b[125:275]
assert before == record()
print(
    json.dumps(
        {
            "seconds": time.monotonic() - start,
            "frames": len(a),
            "changedFrames": sum(x != y for x, y in zip(a, b)),
            "undo": a == c,
            "media": before,
        }
    )
)
