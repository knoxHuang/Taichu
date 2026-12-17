"""Only operate the copied lab and our synthetic one-view task."""

import json, os, select, subprocess, sys
from pathlib import Path
from probe import trial, node, dump

if not __debug__ or "--model" not in sys.argv:
    raise SystemExit("Run via run.sh")
env = dict(HOME=os.getcwd(), NODE=node, PATH="/usr/bin:/bin", TMPDIR=os.getcwd())
app = subprocess.Popen(
    [os.environ["ELECTRON"], str(Path("view.cjs").resolve())],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    stderr=open("electron.log", "w"),
    env=env,
    bufsize=0,
)
log = open("trace.jsonl", "w")


def receive():
    while select.select([app.stdout], [], [], 15)[0]:
        line = app.stdout.readline()
        if not line:
            raise RuntimeError("view disconnected")
        if line.startswith(b"OBS "):
            log.write(line[4:].decode())
            log.flush()
            return json.loads(line[4:])
    raise TimeoutError("view timeout")


def call(op, n, key=None, **data):
    msg = dict(op=op, id=key or f"{op}-{n}", view=data.pop("view", epoch), attempt=n, **data)
    app.stdin.write((dump(msg) + "\n").encode())
    return receive()


def propose(pi, n, value=3, goal="brightness", approve=True):
    call("start", n, goal=goal, **{"from": n - 1})
    target = "preview brightness" if goal == "brightness" else "sound volume"
    question = (
        "Output ONLY a JSON object with keys action, type, value. Format: "
        '{"action":"action_name","type":"slider","value":integer}. Available action: gain '
        f"(preview brightness, 1-4). Make a {target} slider set to {value}. "
        'If there is no matching action, output {"error":"missing"}. '
        'If outside the allowed range, output {"error":"range"}.'
    )
    answer = pi.prompt(question)
    assert answer["reason"] == "stop"
    r = call("propose", n, raw=answer["text"])["reply"]
    if goal != "brightness" or value > 4:
        assert r["status"] == "rejected", r
        return
    assert (
        json.loads(answer["text"].strip().removeprefix("```json").removesuffix("```"))["value"]
        == value
    )
    digest = r["digest"]
    call("approve", n, digest=digest, grant=approve)
    if not approve:
        assert call("dispatch", n, digest=digest)["reply"]["error"] == "terminal"
    return digest


def feedback(pi, n, red):
    result = pi.prompt(f"Verified result: red={red}. Acknowledge the measured red value in JSON.")
    assert result["reason"] == "stop"
    call("feedback", n, raw=result["text"])


def success(pi, n, digest):
    if n == 1:
        assert (
            call("dispatch", n, key="wrong-view", digest=digest, view="other")["reply"]["error"]
            == "stale"
        )
    r = call("dispatch", n, digest=digest)
    assert "run" in r["reply"], r
    call("dispatch", n, digest=digest)
    assert call("observe", n, digest=digest)["reply"]["status"] == "success"
    feedback(pi, n, r["red"])


def stop(pi, n):
    assert call("cancel", n)["reply"]["label"] == f"job/{n}/cancelled"
    assert pi.cmd("clear_queue")["success"]
    assert pi.cmd("abort")["success"]


try:
    epoch = receive()["view"]
    with trial("rpc", "model-1") as pi:
        success(pi, 1, propose(pi, 1))
        for x in (150, 2):
            call(
                "feedback",
                1,
                key=f"inject-{x}",
                raw=dump(dict(type="slider", action="gain", value=x)),
            )
    with trial("rpc", "model-2") as pi:
        propose(pi, 2, approve=False)
    with trial("rpc", "model-3") as pi:
        propose(pi, 3, goal="volume")
    with trial("rpc", "model-4") as pi:
        propose(pi, 4, value=8)
    # Delayed provider fixture for a deterministic queue boundary, still a real Pi process.
    with trial("rpc", "queue-5") as pi:
        call("start", 5, goal="brightness", **{"from": 4})
        pi.send("prompt", "slow")
        assert pi.slow.wait(5)
        assert pi.cmd("follow_up", "queued")["data"]["disposition"] == "queued"
        stop(pi, 5)
        pi.release.set()
        pi.ended.wait(3)
        pi.prompt("queue-check")
    with trial("rpc", "model-6") as pi:
        d = propose(pi, 6, 4)
        stop(pi, 6)
        call("dispatch", 6, digest=d)
    # Use two different orders for a delayed result versus the retry's success.
    for n, old, new in [(7, 2, 4), (9, 3, 2)]:
        with trial("rpc", f"model-{n}") as pi:
            digest = propose(pi, n, old)
            call("dispatch", n, digest=digest)
            stop(pi, n)
        with trial("rpc", f"model-{n + 1}") as pi:
            d = propose(pi, n + 1, new)
            call("cancel", n, key=f"stale-cancel-{n}")
            if n == 7:
                call("observe", n, digest=digest)
            success(pi, n + 1, d)
            if n == 9:
                call("observe", n, digest=digest)
    with trial("rpc", "model-11") as pi:
        d = propose(pi, 11, 4)
        call("dispatch", 11, digest=d, hold=True)
        stop(pi, 11)
        assert not call("permit", 11, digest=d)["reply"]["permit"]
    with trial("rpc", "model-12") as pi:
        d = propose(pi, 12, 4)
        assert not call("permit", 11, key="late-permit", digest=d)["reply"]["permit"]
        success(pi, 12, d)
finally:
    app.stdin.close()
    try:
        app.wait(timeout=5)
    except subprocess.TimeoutExpired:
        app.kill()
        app.wait()
    log.close()
assert app.returncode == 0
