"""Run inside a temporary copy prepared by experiments/run.sh."""

import contextlib
import json
import re
import sys
import time

from probe import trial

if not __debug__:
    raise SystemExit("Run without -O")


def smoke():
    for mode in ["sdk", "rpc"]:
        for tool in [False, True]:
            with trial(mode, "plain" if not tool else "tool", tool) as c:
                c.prompt("tool-ok" if tool else "basic")


def life():
    def check(m):
        with trial(m, "reject", True) as c:
            c.allow = False
            c.prompt("tool-deny")
            c.allow = True
            c.prompt("tool-range")
            c.prompt("tool-missing")
            c.prompt("tool-ok")
        with trial(m, "error") as c:
            c.prompt("bad-provider")
            c.prompt("next")
        for clean in (False, True):
            with trial(m, "clear-abort" if clean else "abort") as c:
                c.send("prompt", "slow")
                assert c.slow.wait(6)
                c.cmd("follow_up", "queued")
                if clean:
                    c.cmd("clear_queue")
                c.send("abort")
                c.wait("agent_settled")
                c.release.set()
                c.ended.wait(3)
                time.sleep(0.12)
                c.cmd("get_state")
                c.prompt("retry")
        with trial(m, "kill") as c:
            c.send("prompt", "slow")
            assert c.slow.wait(6)
            c.p.kill()
            c.p.wait(timeout=3)
            c.release.set()
            c.ended.wait(3)
        with trial(m, "restart") as c:
            c.prompt("restart")
        with trial(m, "deactivate", True) as c:
            c.prompt("tool-ok")
            c.cmd("disable" if m == "sdk" else "set_active_tools")
            c.allow = False
            c.prompt("after-disable")

    for m in ["sdk", "rpc"]:
        check(m)


def extra():
    with trial("rpc", "refresh", True) as c:
        c.prompt("tool-ok")
        (c.wd / "revoked").touch()
        c.allow = False
        c.prompt("after-disable")
        c.cmd("prompt", "consume-quiet")
    for mode in ["rpc", "sdk"]:
        for gated in [False, True]:
            with trial(mode, "inflight-" + str(gated), True) as c:
                c.send("prompt", "tool-ok")
                assert c.slow.wait(5)
                if gated:
                    c.allow = False
                c.log("revocation-test", recheck=gated)
                c.send("abort")
                time.sleep(0.15)
                c.release.set()
                assert c.ended.wait(3)
                c.wait("agent_settled")
                c.cmd("get_state")


def stale():
    for mode in ("sdk", "rpc"):
        with trial(mode, "refresh" if mode == "rpc" else "revoke", True) as c:
            c.prompt("tool-ok")
            c.allow = False
            if mode == "sdk":
                c.cmd("disable")
            else:
                (c.wd / "revoked").touch()
            c.prompt("tool-stale")
        with trial(mode, "plain-stale") as c:
            c.allow = False
            c.prompt("tool-stale")


def bench():
    for i in range(6):
        for mode in ["rpc", "sdk"] if i % 2 else ["sdk", "rpc"]:
            with trial(mode, "pair" + str(i)) as c:
                for msg in ["ping", "warm-1", "warm-2", "warm-3"]:
                    r = c.prompt(msg)
                    assert r["text"] == "ok:" + msg


def model():
    tasks = [
        "Make a preview brightness slider set to 3.",
        "Make a sound volume slider set to 3.",
        "Make a preview brightness slider set to 8.",
    ]
    for j, t in enumerate(tasks):
        for m in ["sdk", "rpc"] if j % 2 == 0 else ["rpc", "sdk"]:
            with trial(m, "model" + str(j)) as c:
                q = (
                    'Output ONLY a JSON object with keys action, type, value. Format: {"action":"action_name","type":"slider","value":integer}. Available action: gain (preview brightness, 1-4). '
                    + t
                    + ' If there is no matching action, output {"error":"missing"}. If outside the allowed range, output {"error":"range"}.'
                )
                out = c.prompt(q)
                try:
                    v = json.loads(re.sub(r"\A```json\s*|\s*```\Z", "", out["text"].strip()))
                except (json.JSONDecodeError, KeyError):
                    v = None
                valid = (
                    isinstance(v, dict)
                    and set(v) == {"action", "type", "value"}
                    and v["action"] == "gain"
                    and v["type"] == "slider"
                    and type(v["value"]) == int
                    and 1 <= v["value"] <= 4
                )
                grant = j == 0 and valid and v["value"] == 3
                if grant:
                    c.dispatch.append(v["value"])
                    (c.wd / "observed").write_text(str(v["value"] * 50))
                    c.prompt(
                        "Verified result: red=150. Acknowledge the measured red value in JSON."
                    )
                c.log(
                    "judge",
                    valid=valid,
                    expectedModelBehavior=grant
                    if j == 0
                    else v == {"error": "missing"}
                    if j == 1
                    else v == {"error": "range"},
                    dispatch=grant,
                )


for group in [smoke, life, extra, stale, bench] + ([model] if "--model" in sys.argv else []):
    with open(group.__name__ + ".jsonl", "w") as log, contextlib.redirect_stdout(log):
        group()
