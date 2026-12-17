"""Read-only checks of real desktop/client candidates. Uses FFmpeg separately from Core."""
import json, sqlite3, sys
from pathlib import Path
from audit import audit, run, digest

root = Path(sys.argv[1]).resolve()
job = json.loads((root / "candidate.json").read_text())
result = job["output"]
project = result["candidate"]
episode = project["episodes"][0]
db = sqlite3.connect((root/"cut/.taichu-studios/videopack/project.sqlite").as_uri()+"?mode=ro", uri=True)
assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
current = json.loads(db.execute("SELECT body FROM versions JOIN project ON versions.id=project.current").fetchone()[0])
assert current == project
jobs = [json.loads(j) for j, in db.execute("SELECT body FROM jobs")]
db.close()
assert job["media"] == result["final"] == digest(root / "film.mp4")
assert job["sidecar"] == digest(root / "film.srt")
assert [s["frames"] for s in episode["shots"]] == [125]*6
report = audit(root/"cut", root/"film.mp4", root/"film.srt", aspect=(16,9))
report["staging"] = []
for s in episode["shots"]:
    draw = next(j for j in reversed(jobs) if j["target"] == s["id"] and j.get("media") == s["media"] and j["method"] == "animate")
    report["staging"].append(draw["output"])
for a in result["audits"]:
    assert len(a["samples"]) == 6
    for i, sample in enumerate(a["samples"]):
        frames = sample["frames"]
        assert frames == sorted(set(frames)) and 3 <= len(frames) <= 6
        assert all(i*125 <= f < (i+1)*125 for f in frames)
        assert sample["target"] == episode["shots"][i]["action"][:350]
        assert sample["observed"] and sample["reason"]
if "--listener" in sys.argv:
    assert result["plan"]["op"] == "story"
    assert [s["line"] for s in episode["shots"]] == [""]*5+["那我就从第一页开始。"]
    roles = [[a["name"] for a in shot["actors"]] for shot in report["staging"]]
    assert roles[0] == ["乔安"] and roles[1] == ["乔安"]
    assert any(len(row)==2 for row in roles)
    for a,b in zip(roles,roles[1:]):
        if len(a)==len(b)==2:
            assert a==b
    cast={c["name"]:c["id"] for c in project["cast"]}
    waves=[]
    for i,s in enumerate(report["staging"]):
        for a in s["actors"]:
            assert cast[a["name"]]==a["roleId"]
            if a["name"]=="乔安":
                assert (a["coat"],a["hair"],a["prop"])==("red","short","book")
            else:
                assert (a["name"],a["coat"],a["hair"])==("苏晴","blue","long")
            if a["gesture"]=="wave":
                waves.append((i+1,a["name"]))
    assert waves and all(who=="苏晴" for _,who in waves)
    assert all(s["checks"] and s["criteria"]["required"] for s in result["audits"][-1]["samples"])
    report.update(waves=waves,roles=roles)
elif result["plan"]["op"] == "story":
    assert [s["line"] for s in episode["shots"]] == [""]*5 + ["我还是想去看极光。"]
    roles = [s["actors"][0] for s in report["staging"]]
    assert all(len(s["actors"]) == 1 for s in report["staging"])
    assert len(set(a["roleId"] for a in roles)) == 1
    assert all(a["name"]=="林青" and a["coat"]=="gold" for a in roles)
    assert len(set(a["hair"] for a in roles)) == 1
    report["open"] = [a["gesture"] in ("open","read") or bool(a.get("opened")) for a in roles]
    assert report["open"] == [False]*3+[True]*3,report["open"]
else:
    assert result["repairs"] == [episode["shots"][3]["id"]]
    assert report["staging"][3]["boat"]
if "previous" in result:
    assert [a["pass"] for a in result["audits"]] == [1,2]
    assert digest(root/"before.mp4") == result["previous"]
    def decode(name):
        video=run("ffmpeg","-v","error","-xerror","-i",root/name,"-an","-f","framemd5","-")
        audio=run("ffmpeg","-v","error","-xerror","-i",root/name,"-vn","-f","hash","-hash","sha256","-")
        return [f for f in video.splitlines() if f and not f.startswith(b"#")],audio
    before,pcm = decode("before.mp4")
    after,corrected = decode("film.mp4")
    assert len(before)==len(after)==750 and pcm==corrected
    changes = [sum(x!=y for x,y in zip(before[i:i+125], after[i:i+125])) for i in range(0,750,125)]
    report.update(changedFrames=changes, audioHash=pcm.decode().strip())
    assert [episode["shots"][i]["id"] for i,n in enumerate(changes) if n] == result["repairs"],changes
print(json.dumps(report, ensure_ascii=False, indent=2))

