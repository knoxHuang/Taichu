"""Isolated Pi 1.10.0 comparison. Run from this directory. No remote model requests."""

import contextlib
import hashlib
import json
import os
import queue
import shutil
import subprocess as sp
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parent
node = shutil.which("node")
cli = root / "node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js"
modeltest = "--model" in sys.argv
if modeltest:
    import mlx.core as mx
    from mlx_lm import generate, load

    model, tok = load(str(Path(os.environ["PI_WEIGHTS"]).resolve(strict=True)))


def predict(msg):
    p = tok.apply_chat_template(
        msg, tokenize=False, add_generation_prompt=True, enable_thinking=False
    )
    with mx.stream(mx.new_stream(mx.gpu)):
        return generate(model, tok, prompt=p, verbose=False, max_tokens=96)


def dump(v):
    return json.dumps(v, ensure_ascii=False, separators=(",", ":"))


def sha(b):
    return hashlib.sha256(b).hexdigest()


def text(m):
    c = m.get("content", "")
    return c if isinstance(c, str) else "".join(b.get("text", "") for b in c or [])


def ms(start):
    return round(1000 * (time.monotonic() - start), 1)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        c = self.server.ctx
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        req = json.loads(raw)
        if self.path == "/gate":
            val = req.get("value")
            # Simulate an already accepted operation that outlives Pi cancellation.
            if c.case.startswith("inflight"):
                c.slow.set()
                c.release.wait(10)
            allowed = type(val) == int and 1 <= val <= 4 and c.allow
            c.log("gate", value=val, allowed=allowed)
            if allowed:
                c.dispatch.append(val)
                (c.wd / "observed").write_text(str(val * 50))
            self.send_response(200 if allowed else 403)
            self.end_headers()
            try:
                self.wfile.write((f"red={val * 50}" if allowed else "not granted").encode())
            except (BrokenPipeError, ConnectionResetError):
                c.log("closed-gate")
            c.ended.set()
            return
        msgs = req["messages"]
        q = next(text(x) for x in reversed(msgs) if x["role"] == "user")
        # Strip only the random fixture path before matching inputs or local inference.
        for m in msgs:
            if m.get("role") == "system":
                m["content"] = m["content"].replace(str(c.wd), "<test-dir>")
        tools = [t["function"]["name"] for t in req.get("tools", [])]
        feedback = text(msgs[-1]) if msgs[-1]["role"] == "tool" else None
        c.log(
            "request",
            prompt=q,
            tools=tools,
            contextLeak=b"SHOULD_NOT_BE_SENT" in raw,
            feedback=feedback,
            inputHash=sha(dump(msgs).encode()),
        )
        if q == "bad-provider":
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error":{"message":"synthetic error"}}')
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def chunk(delta, stop=None):
            data = {
                "object": "chat.completion.chunk",
                "id": "local",
                "created": 1700000000,
                "model": "local",
                "choices": [dict(index=0, delta=delta, finish_reason=stop)],
            }
            self.wfile.write(("data: " + dump(data) + "\n\n").encode())
            self.wfile.flush()

        try:
            chunk({"role": "assistant"})
            if q == "slow":
                chunk({"content": "pending"})
                c.slow.set()
                c.release.wait(10)
            if q.startswith("tool-") and feedback is None:
                key = "preview_gain" if q != "tool-missing" else "volume"
                val = 8 if q == "tool-range" else 3
                chunk(
                    {
                        "tool_calls": [
                            {
                                "type": "function",
                                "index": 0,
                                "id": "call1",
                                "function": {"name": key, "arguments": dump({"value": val})},
                            }
                        ]
                    }
                )
                chunk({}, "tool_calls")
            else:
                result = "seen" if feedback is not None else ("late" if q == "slow" else "ok:" + q)
                if modeltest and c.case.startswith("model"):
                    result = predict([{"role": m["role"], "content": text(m)} for m in msgs])
                    c.log("inference", output=result)
                chunk({"content": result})
                chunk({}, "stop")
            self.wfile.write(b"data: [DONE]\n\n")
        except (BrokenPipeError, ConnectionResetError):
            c.log("closed-stream")
        finally:
            if q == "slow":
                c.ended.set()


class Trial:
    def log(self, stage, **kw):
        self.rows.append(dict(t=ms(self.start), event=stage, **kw))

    def __init__(self, mode, case, tool=False):
        self.mode = mode
        self.case = case
        self.rows = []
        self.allow = True
        self.dispatch = []
        self.q = queue.Queue()
        self.i = 0
        self.slow = threading.Event()
        self.release = threading.Event()
        self.ended = threading.Event()
        self.tmp = tempfile.TemporaryDirectory(prefix="pi-check-")
        home = Path(self.tmp.name).resolve()
        self.wd = home / "empty"
        self.wd.mkdir()
        self.a = home / "pi"
        self.a.mkdir()
        (self.wd / "AGENTS.md").write_text("SHOULD_NOT_BE_SENT")
        (self.wd / "canary").write_text("unchanged")
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.ctx = self
        threading.Thread(
            target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True
        ).start()
        url = "http://127.0.0.1:" + str(self.server.server_port)
        cfg = {
            "providers": {
                "lab": {
                    "api": "openai-completions",
                    "apiKey": "fixture",
                    "baseUrl": url + "/v1",
                    "models": [{"id": "local", "contextWindow": 32768, "maxTokens": 256}],
                }
            }
        }
        (self.a / "models.json").write_text(dump(cfg))
        (self.a / "settings.json").write_text(
            dump({"retry": {"enabled": False}, "compaction": {"enabled": False}})
        )
        env = dict(
            HOME=str(home),
            PI_CODING_AGENT_DIR=str(self.a),
            PI_OFFLINE="1",
            PATH=str(Path(node).parent) + ":/usr/bin:/bin",
            TMPDIR=str(home),
            GATE=url + "/gate",
            NO_PROXY="127.0.0.1",
        )
        if mode == "sdk":
            args = [node, str(root / "sdk.mjs"), "tool" if tool else "plain"]
        else:
            args = [
                node,
                str(cli),
                "--mode",
                "rpc",
                "--no-session",
                "--provider",
                "lab",
                "--model",
                "local",
                "--thinking",
                "off",
                "--offline",
                "--no-approve",
                "--no-extensions",
                "--no-mcp",
                "--no-skills",
                "--no-prompt-templates",
                "--no-themes",
                "--no-context-files",
                "--system-prompt",
                "Return a single JSON object.",
            ]
            args += (
                ["-e", str(root / "gain.mjs"), "--tools", "preview_gain"]
                if tool
                else ["--no-tools"]
            )
            if case == "refresh":
                args += ["-e", str(root / "refresh.mjs")]
        self.err = open(home / "stderr", "wb")
        self.start = time.monotonic()
        self.p = sp.Popen(
            args, cwd=self.wd, env=env, stdin=sp.PIPE, stdout=sp.PIPE, stderr=self.err
        )
        self.reader_thread = threading.Thread(target=self.reader, daemon=True)
        self.reader_thread.start()

    def reader(self):
        for raw in self.p.stdout:
            try:
                e = json.loads(raw)
            except (json.JSONDecodeError, UnicodeDecodeError):
                self.log("non-json", data=raw.decode()[:150])
                continue
            t = e["type"]
            extra = {}
            if t == "response":
                extra = dict(
                    id=e.get("id"), command=e["command"], success=e["success"], error=e.get("error")
                )
                if e["command"] != "get_state" or self.mode == "sdk":
                    extra["data"] = e.get("data")
            elif t == "agent_settled":
                extra["aborted"] = e.get("aborted")
            elif t == "message_end":
                m = e["message"]
                extra = dict(
                    role=m["role"],
                    reason=m.get("stopReason"),
                    error=m.get("errorMessage"),
                    text=text(m)[:500],
                )
            elif t == "tool_execution_end":
                extra = dict(isError=e.get("isError"), tool=e.get("toolName"))
            self.log(t, **extra)
            self.q.put(e)
        self.q.put(None)

    def send(self, typ, msg=None):
        self.i += 1
        m = dict(id=str(self.i), type=typ)
        if msg is not None:
            m["message"] = msg
        self.log("send", **m)
        self.p.stdin.write((dump(m) + "\n").encode())
        self.p.stdin.flush()
        return str(self.i)

    def wait(self, kind, id=None):
        stop = time.monotonic() + 15
        while time.monotonic() < stop:
            e = self.q.get(timeout=max(0.1, stop - time.monotonic()))
            if e is None:
                raise RuntimeError("Pi exited")
            if e["type"] == kind and (not id or e.get("id") == id):
                return e
        raise TimeoutError(kind)

    def cmd(self, typ, msg=None):
        return self.wait("response", self.send(typ, msg))

    def prompt(self, msg):
        before = len(self.rows)
        ident = self.send("prompt", msg)
        self.wait("agent_settled")
        if not any(r.get("id") == ident and r["event"] == "response" for r in self.rows[before:]):
            self.wait("response", ident)
        return next((r for r in reversed(self.rows[before:]) if r.get("role") == "assistant"), {})

    def finish(self):
        self.release.set()
        if self.p.poll() is None:
            self.p.stdin.close()
            try:
                self.p.wait(timeout=3)
            except sp.TimeoutExpired:
                self.p.kill()
                self.p.wait()
        self.reader_thread.join(timeout=1)
        self.server.shutdown()
        self.server.server_close()
        self.err.close()
        canary = (self.wd / "canary").read_text()
        self.log(
            "finish",
            exit=self.p.returncode,
            dispatch=self.dispatch,
            canary=canary,
            sessionFiles=len(list(self.a.rglob("*.jsonl"))),
            observed=(self.wd / "observed").read_text()
            if (self.wd / "observed").exists()
            else None,
        )
        err = Path(self.err.name).read_text()
        if err:
            self.log(
                "stderr",
                data=err.replace(str(root), "<lab>").replace(self.tmp.name, "<trial>")[:800],
            )
        print(dump(dict(mode=self.mode, case=self.case, events=self.rows)), flush=True)
        self.tmp.cleanup()


@contextlib.contextmanager
def trial(mode, case, tool=False):
    c = Trial(mode, case, tool)
    try:
        if not c.cmd("get_state")["success"]:
            raise RuntimeError("Pi not ready")
        yield c
    finally:
        c.finish()
