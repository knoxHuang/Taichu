"""Independent ffprobe, ffmpeg and PCM checks. Does not import application code."""

import hashlib
import json
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

import numpy as np


def run(*args):
    return subprocess.check_output([str(s) for s in args])


def digest(path):
    with path.open("rb") as src:
        result = hashlib.sha256()
        for block in iter(lambda: src.read(1048576), b""):
            result.update(block)
        return result.hexdigest()


def pcm(path):
    data = run(
        "ffmpeg",
        "-v",
        "error",
        "-xerror",
        "-i",
        path,
        "-vn",
        "-map",
        "0:a:0",
        "-ac",
        "1",
        "-ar",
        48000,
        "-f",
        "f32le",
        "-",
    )
    return np.frombuffer(data, dtype="<f4")


def offsets(mix, voice, expected):
    # Correlate against the dry recording around the independently expected sample.
    head = max(0, expected - 24000)
    section = mix[head : expected + len(voice) + 24000]
    size = 2 ** (len(section) + len(voice) - 2).bit_length()
    corr = np.fft.irfft(np.fft.rfft(section, size) * np.fft.rfft(voice[::-1], size), size)
    valid = corr[len(voice) - 1 : len(section)]
    peak = int(valid.argmax())
    aligned = section[peak : peak + len(voice)]
    score = float(valid[peak] / np.sqrt((voice @ voice) * (aligned @ aligned)))
    return head + peak - expected, round(score, 4)


def picture(path, filters=""):
    data = run(
        "ffmpeg",
        "-v",
        "error",
        "-xerror",
        "-i",
        path,
        "-an",
        "-vf",
        filters + "scale=90:160:flags=area,format=gray",
        "-f",
        "rawvideo",
        "-",
    )
    return np.frombuffer(data, dtype="u1").reshape(-1, 160, 90).astype("i2")


def stamps(text):
    def ms(stamp):
        h, m, s, frac = map(int, re.split("[:,]", stamp))
        return ((h * 60 + m) * 60 + s) * 1000 + frac

    result = []
    for i, block in enumerate(text.strip().split("\n\n")):
        n, interval, line = block.split("\n", 2)
        assert int(n) == i + 1
        start, stop = interval.split(" --> ")
        result.append([ms(start), ms(stop), line])
    return result


def inspect(path):
    movie = picture(path)
    delta = np.abs(np.diff(movie, axis=0)).mean(axis=(1, 2))
    peak = int(delta.argmax())
    return dict(
        file=path.name,
        sha=digest(path),
        frames=len(movie),
        brightness=round(float(movie.mean()), 2),
        contrast=round(float(movie.std()), 2),
        medianChange=round(float(np.median(delta)), 3),
        peakChange=round(float(delta[peak]), 3),
        transitionTo=peak + 1,
        firstLastMAE=round(float(np.abs(movie[0] - movie[-1]).mean()), 3),
    )


def native_changes(film, clean, width, height, margin, mask):
    # Verify the high-contrast parts of each subtitle at the delivered resolution too.
    strip = max(24, round(height / 12))
    center = round(height * (100 - margin) / 100)
    top = max(0, min(center - strip // 2, height - strip))

    def decode(path):
        return subprocess.Popen(
            [
                "ffmpeg",
                "-v",
                "error",
                "-xerror",
                "-i",
                str(path),
                "-an",
                "-vf",
                f"crop={width}:{strip}:0:{top},format=gray",
                "-f",
                "rawvideo",
                "-",
            ],
            stdout=subprocess.PIPE,
        )

    count = width * strip
    changed = []
    with decode(film) as burned, decode(clean) as blank:
        for _ in mask:
            a = np.frombuffer(burned.stdout.read(count), dtype="u1")
            b = np.frombuffer(blank.stdout.read(count), dtype="u1")
            assert a.size == b.size == count
            changed.append(int((np.abs(a.astype("i2") - b) > 60).sum()))
        assert not burned.stdout.read() and not blank.stdout.read()
        assert burned.wait() == blank.wait() == 0
    pixels = np.array(changed)
    off = int(pixels[~mask].max())
    on = int(pixels[mask].min())
    assert on > off + 150, (on, off)
    return {"minimumPixelsOn": on, "maximumPixelsOff": off, "threshold": 60, "height": strip}


def audit(directory, film, subtitles=None, clean=None, number="1", *, aspect=(9, 16)):
    root = directory / ".taichu-studios/videopack"
    db = sqlite3.connect((root / "project.sqlite").as_uri() + "?mode=ro", uri=True)
    p = json.loads(
        db.execute(
            "SELECT body FROM versions JOIN project ON versions.id=project.current"
        ).fetchone()[0]
    )
    e = p["episodes"][int(number) - 1]
    assets = {i: json.loads(x) for i, x in db.execute("SELECT id,body FROM assets")}
    db.close()

    def source(key):
        file = root / "media" / (key + "." + assets[key]["ext"])
        assert file.stat().st_size == assets[key]["bytes"] and digest(file) == key
        return file

    streams = json.loads(
        run("ffprobe", "-v", "error", "-count_frames", "-show_streams", "-of", "json", film)
    )["streams"]
    assert len(streams) == 2
    v, a = streams
    assert v["codec_name"] == "h264" and v["avg_frame_rate"] == "25/1" and v["pix_fmt"] == "yuv420p"
    assert a["codec_name"] == "aac" and int(a["sample_rate"]) == 48000 and a["channels"] == 2
    assert v["width"] * aspect[1] == v["height"] * aspect[0]
    frames = sum(s["frames"] for s in e["shots"])
    assert int(v["nb_read_frames"]) == frames
    pts = json.loads(
        run(
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_frames",
            "-show_entries",
            "frame=best_effort_timestamp_time",
            "-of",
            "json",
            film,
        )
    )["frames"]
    times = np.array([float(t["best_effort_timestamp_time"]) for t in pts])
    assert len(times) == frames and np.max(np.abs(times - np.arange(frames) / 25)) < 0.0001
    assert abs(float(a["start_time"])) < 0.0001 and abs(float(a["duration"]) - frames / 25) < 0.022
    wave = pcm(film)
    assert abs(len(wave) - frames * 1920) <= 1024 and np.isfinite(wave).all()
    assert 0.001 < float(np.std(wave)) < 0.9
    decoded = picture(film)
    assert len(decoded) == frames
    report = {
        "episode": e["name"],
        "sha": digest(film),
        "frames": frames,
        "seconds": frames / 25,
        "size": [v["width"], v["height"]],
        "pcmSamples": len(wave),
        "peak": round(float(np.abs(wave).max()), 4),
        "maxFrameErrorMs": float(np.max(np.abs(times - np.arange(frames) / 25)) * 1000),
        "clips": [],
        "voices": [],
        "sounds": [],
    }
    expected = []
    cursor = 0
    for i, shot in enumerate(e["shots"], 1):
        line = shot.get("caption", shot["line"]).strip()
        at = cursor + shot["delay"]
        length = shot["frames"] - shot["delay"]
        if "voice" in shot:
            voice = pcm(source(shot["voice"]))
            length = (len(voice) + 1919) // 1920
            error, score = offsets(wave, voice, at * 1920)
            report["voices"].append(
                dict(
                    shot=i,
                    at=at / 25,
                    duration=round(len(voice) / 48000, 5),
                    driftSamples=error,
                    correlation=score,
                )
            )
            assert abs(error) <= 480 and score > 0.50, report["voices"]
        if line and p["captions"]["enabled"]:
            expected.append([at * 40, (at + shot.get("captionFrames", length)) * 40, line])
        stop = cursor + shot["frames"]
        segment = decoded[cursor:stop]
        src = shot["media"]
        data = source(src)
        cut = dict(
            shot=i, start=cursor, stop=stop, sha=src, kind=assets[src]["kind"], fit=shot["fit"]
        )
        if len(segment) > 1:
            motion = np.abs(np.diff(segment, axis=0)).mean(axis=(1, 2))
            cut.update(
                peakChange=round(float(motion.max()), 3),
                medianChange=round(float(np.median(motion)), 3),
                at=int(motion.argmax()) + 1,
            )
        # For the portrait sample verify correct picture placement independently of narration.
        ref = picture(data, "fps=25," if cut["kind"] == "video" else "")
        if cut["kind"] == "video":
            ref = ref[shot["trim"] :]
        assert len(ref)
        if shot["fit"] == "loop":
            indices = np.arange(len(segment)) % len(ref)
        elif shot["fit"] == "stretch":
            indices = np.floor(np.arange(len(segment)) * len(ref) / len(segment)).astype(int)
        else:
            indices = np.minimum(np.arange(len(segment)), len(ref) - 1)
        err = np.abs(segment[:, :95, :] - ref[indices, :95, :]).mean(axis=(1, 2))
        cut["meanLumaError"] = round(float(err.mean()), 3)
        assert err.mean() < 15, cut
        report["clips"].append(cut)
        cursor = stop
    for track in e["sounds"]:
        report["sounds"].append(
            {"role": track["role"], "sha": digest(source(track["asset"])), "gain": track["gain"]}
        )
    if subtitles:
        actual = stamps(subtitles.read_text()) if expected else []
        assert expected == actual, (expected, actual)
        report["subtitles"] = actual
    if clean:
        # Compare against a separately exported clean copy of the same cut.
        baseline = picture(clean)
        assert decoded.shape == baseline.shape
        mask = np.zeros(frames, dtype=bool)
        for start, end, _ in expected:
            mask[start // 40 : end // 40] = True
        center = int(160 * (1 - p["captions"]["bottom"] / 100))
        energy = np.abs(decoded - baseline)[:, center - 14 : center + 14].mean(axis=(1, 2))
        off = float(energy[~mask].max())
        on = float(energy[mask].min())
        report["captionRegion"] = {
            "offPeak": round(off, 4),
            "onMinimum": round(on, 4),
            "frames": int(mask.sum()),
        }
        assert on > off + 0.4, report["captionRegion"]
        report["nativeCaptionPixels"] = native_changes(
            film, clean, v["width"], v["height"], p["captions"]["bottom"], mask
        )
    return report


if __name__ == "__main__":
    args = [Path(a).resolve() for a in sys.argv[2:]]
    if sys.argv[1] == "rushes":
        result = [inspect(path) for path in args]
    else:
        result = audit(*args)
    print(json.dumps(result, ensure_ascii=False, indent=2))
