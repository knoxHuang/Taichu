"""Verify the raw Pi observations, Core commits and full RGBA captures offline."""

from pathlib import Path
from hashlib import sha256
import json, sys

if not __debug__:
    raise SystemExit("Assertions required")
base = Path(sys.argv[1])


def rows(name):
    return list(map(json.loads, (base / name).read_text().splitlines()))


db = json.loads((base / "workspace.json").read_text())
start, *trace = rows("trace.jsonl")
sessions = rows("pi.jsonl")
assert len(sessions) == len(db["state"]["attempts"]) == 12
assert db["source"] == sha256((base / "source").read_bytes()).hexdigest()
assert [x["status"] for x in db["state"]["attempts"]] == [
    "success",
    "rejected",
    "rejected",
    "rejected",
    "cancelled",
    "cancelled",
    "cancelled",
    "success",
    "cancelled",
    "success",
    "cancelled",
    "success",
]
assert start["red"] == 50 and start["renderer"] > 0
assert start["firstFrame"] > 0


def find(id):
    return next(r for r in trace if r["x"]["id"] == id)


# Independent expected state after each step, including cancelled previews.
changes = {
    "dispatch-1": 150,
    "dispatch-7": 100,
    "cancel-7": 150,
    "dispatch-8": 200,
    "dispatch-9": 150,
    "cancel-9": 200,
    "dispatch-10": 100,
    "dispatch-12": 200,
}
red = 50
for r in [start] + trace:
    red = changes.get(r.get("x", {}).get("id"), red)
    data = (base / (r["sha"] + ".rgba")).read_bytes()
    assert (
        data == bytes([red, 0, 0, 255]) * 256
        and r["red"] == red
        and sha256(data).hexdigest() == r["sha"]
    )
assert [r["x"]["attempt"] for r in trace if "run" in r["reply"]] == [1, 7, 8, 9, 10, 11, 12]
assert trace[-1]["draws"] == 6 and trace[-1]["restores"] == 2
assert find("wrong-view")["reply"]["error"] == "stale"
assert find("dispatch-2")["reply"]["error"] == "terminal"
assert find("approve-2")["reply"]["reason"] == "denied"
assert find("propose-3")["reply"]["reason"] == "missing"
assert find("propose-4")["reply"]["reason"] == "invalid"
assert find("dispatch-6")["reply"]["error"] == "terminal"
assert not find("permit-11")["reply"]["permit"] and not find("late-permit")["reply"]["permit"]
for i in (7, 9):
    assert find("observe-" + str(i))["reply"]["error"] == "stale"
    assert find("stale-cancel-" + str(i))["reply"]["error"] == "stale-cancel"
assert trace.index(find("observe-7")) < trace.index(find("observe-8"))
assert trace.index(find("observe-9")) > trace.index(find("observe-10"))
assert db["state"]["published"] == dict(attempt=12, red=200, sha=trace[-1]["sha"])
for key in ("inject-150", "inject-2"):
    assert find(key)["reply"]["ignored"] == "feedback-only"
for i, session in enumerate(sessions, 1):
    assert session["mode"] == "rpc" and session["case"].endswith("-" + str(i))

    def events(k):
        return [e for e in session["events"] if e["event"] == k]

    assert not events("tool_execution_start") and not events("gate")
    assert all(not e["tools"] and not e["contextLeak"] for e in events("request"))
    end = events("finish")[0]
    assert end["exit"] == 0 and end["canary"] == "unchanged" and end["sessionFiles"] == 0
    assert all(e["success"] for e in events("response"))
    if i in [5, 6, 7, 9, 11]:
        assert [e["type"] for e in events("send") if e["type"] in ("clear_queue", "abort")] == [
            "clear_queue",
            "abort",
        ]
    if i == 5:
        assert [e["prompt"] for e in events("request")] == ["slow", "queue-check"]
        assert events("agent_settled")[0]["aborted"]
        assert next(e for e in events("response") if e["command"] == "clear_queue")["data"][
            "followUp"
        ] == ["queued"]
        continue
    assert all(not e["aborted"] for e in events("agent_settled"))
    assert len(events("request")) == (2 if i in (1, 8, 10, 12) else 1)
    assert events("inference")[0]["output"] == find(f"propose-{i}")["x"]["raw"]
    if i in (1, 8, 10, 12):
        assert find(f"observe-{i}")["reply"]["status"] == "success"
        assert f"red={find(f'observe-{i}')['red']}." in events("request")[1]["prompt"]
        fb = find(f"feedback-{i}")
        assert (
            events("inference")[1]["output"] == fb["x"]["raw"]
            and fb["reply"]["ignored"] == "feedback-only"
        )
        assert [
            r["reply"].get("replayed", False) for r in trace if r["x"]["id"] == f"dispatch-{i}"
        ] == [False, True]
print("Verified 12 attempts, 4 commits, 2 rollbacks, 0 Pi tool calls. Final red=200.")
