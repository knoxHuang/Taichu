"""Replay the abort-only control in the existing disposable Pi fixture."""
from probe import trial
import time

for clear in (False, True):
    with trial("rpc", "clear-first" if clear else "abort-only") as c:
        c.send("prompt", "slow")
        assert c.slow.wait(6)
        queued = c.cmd("follow_up", "queued")
        assert queued["data"]["disposition"] == "queued"
        if clear:
            assert c.cmd("clear_queue")["data"]["followUp"] == ["queued"]
        c.send("abort")
        c.wait("agent_settled")
        c.release.set()
        assert c.ended.wait(3)
        time.sleep(.12)
        assert c.cmd("get_state")["success"]
        c.prompt("retry")
        requests = [r["prompt"] for r in c.rows if r["event"] == "request"]
        assert requests == (["slow", "retry"] if clear else ["slow", "retry", "queued"]), requests
