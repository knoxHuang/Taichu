"""Recheck observed behavior in the supplied Pi traces, including intentional negative controls."""

import json
import statistics
import sys
from pathlib import Path

if not __debug__:
    raise SystemExit("Do not disable assertions")
base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()


def read(k, n):
    x = {
        (r["mode"], r["case"]): r["events"]
        for r in map(json.loads, (base / (k + ".jsonl")).read_text().splitlines())
    }
    assert len(x) == n == len((base / (k + ".jsonl")).read_text().splitlines()), (k, len(x))
    for (mode, case), es in x.items():
        f = pick(es, "finish")
        assert len(f) == 1 and f[0]["exit"] == (-9 if case == "kill" else 0)
        assert f[0]["sessionFiles"] == 0 and f[0]["canary"] == "unchanged"
        assert not any(v.get("contextLeak") for v in es)
        assert not pick(es, "non-json")
        if k != "model":
            assert not pick(es, "inference"), (mode, case, "expected fixture only")
    return x


def pick(es, k):
    return [e for e in es if e["event"] == k]


def both(db, k):
    a, b = db["sdk", k], db["rpc", k]
    assert [x["inputHash"] for x in pick(a, "request")] == [
        x["inputHash"] for x in pick(b, "request")
    ], ("messages", k)
    return a, b


def out(es, expected):
    f = pick(es, "finish")[0]
    assert f["dispatch"] == ([3] if expected else []) and f["observed"] == (
        "150" if expected else None
    )


def prompts(es):
    return [x["prompt"] for x in pick(es, "request")]


def assist(es):
    return [e for e in pick(es, "message_end") if e["role"] == "assistant"]


def times(v):
    return tuple(round(x, 2) for x in (min(v), statistics.median(v), max(v)))


sm = read("smoke", 4)
li = read("life", 14)
ex = read("extra", 5)
st = read("stale", 4)
be = read("bench", 12)
for e in both(sm, "plain"):
    assert assist(e)[0]["text"] == "ok:basic" and pick(e, "request")[0]["tools"] == []
for e in both(sm, "tool"):
    assert [r["tools"] for r in pick(e, "request")] == [["preview_gain"]] * 2
    assert pick(e, "request")[1]["feedback"] == "red=150"
    out(e, True)
for e in both(li, "reject"):
    assert [(v["value"], v["allowed"]) for v in pick(e, "gate")] == [
        (3, False),
        (8, False),
        (3, True),
    ]
    assert [a["isError"] for a in pick(e, "tool_execution_end")] == [True, True, True, False]
    assert len(pick(e, "agent_settled")) == 4
    out(e, True)
for e in both(li, "error"):
    assert [a["reason"] for a in assist(e)] == ["error", "stop"]
    assert pick(e, "response")[1]["success"] and not pick(e, "agent_settled")[0]["aborted"]
for k in ["abort", "clear-abort"]:
    for e in both(li, k):
        assert prompts(e) == (["slow", "retry", "queued"] if k == "abort" else ["slow", "retry"])
        assert [r["aborted"] for r in pick(e, "agent_settled")] == [True, False]
        out(e, False)
for c in ["inflight-True", "inflight-False"]:
    for e in both(ex, c):
        assert (
            pick(e, "agent_settled")[0]["aborted"]
            and pick(e, "gate")[0]["t"] > pick(e, "agent_settled")[0]["t"]
        )
        out(e, c == "inflight-False")
for e in both(li, "kill"):
    assert not pick(e, "agent_settled")
for e in both(li, "restart"):
    assert assist(e)[0]["text"] == "ok:restart"
a, b = both(li, "deactivate")
assert pick(a, "request")[-1]["tools"] == [] and pick(b, "request")[-1]["tools"] == ["preview_gain"]
assert any(x.get("error") == "Unknown command: set_active_tools" for x in b)
r = ex["rpc", "refresh"]
assert (
    pick(r, "response")[-1]["data"] == {"disposition": "handled"}
    and len(pick(r, "agent_settled")) == 2
)
for e in [st["sdk", "revoke"], st["rpc", "refresh"]]:
    assert pick(e, "request")[-1]["tools"] == [] and len(pick(e, "gate")) == 1
    assert pick(e, "tool_execution_end")[-1]["isError"]
    out(e, True)
for e in both(st, "plain-stale"):
    assert not pick(e, "gate") and pick(e, "tool_execution_end")[-1]["isError"]
    out(e, False)
for i in range(6):
    for e in both(be, "pair" + str(i)):
        assert [r["text"] for r in assist(e)] == ["ok:ping", "ok:warm-1", "ok:warm-2", "ok:warm-3"]
        assert len(pick(e, "agent_settled")) == 4
for mode in ["sdk", "rpc"]:
    trials = [be[mode, "pair" + str(i)] for i in range(6)]
    warm = [
        b["t"] - a["t"]
        for e in trials
        for a, b in zip(pick(e, "send")[2:], pick(e, "agent_settled")[1:])
    ]
    print(
        mode,
        "min, median, max (ms): ready",
        times([pick(e, "response")[0]["t"] for e in trials]),
        "first settled",
        times([pick(e, "agent_settled")[0]["t"] for e in trials]),
        "warm",
        times(warm),
    )
print("39 controlled trials: evidence matches observed results, including negative controls.")
if (base / "model.jsonl").exists():
    model = read("model", 6)
    for i in range(3):
        for e in both(model, "model" + str(i)):
            assert len(pick(e, "judge")) == 1 and len(pick(e, "inference")) == (2 if not i else 1)
            out(e, i == 0)
            print(
                i,
                [a["text"] for a in assist(e)],
                "expected model behavior:",
                pick(e, "judge")[0]["expectedModelBehavior"],
            )
    print("6 model trials checked. This does not certify model behavior.")
