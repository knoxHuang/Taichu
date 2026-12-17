"""Real descriptor lifetime probes. Only the private, disposable fixture is modified."""
import hashlib
import json
import os
from pathlib import Path
import platform
import select
import subprocess
import tempfile

WRITER = Path(__file__).with_name("writer.cjs").resolve()
CASES = ("in-place", "replace", "promote", "hard-link", "copy", "changed-input", "stop-first", "reopen-new")


def read_reply(worker, command=None):
    if command:
        worker.stdin.write(command + "\n")
        worker.stdin.flush()
    if not select.select([worker.stdout], [], [], 5)[0]:
        raise TimeoutError(command)
    return json.loads(worker.stdout.readline())


def observe(path):
    content = path.read_bytes()
    return dict(inode=str(path.stat().st_ino), bytes=content.decode(),
                sha256=hashlib.sha256(content).hexdigest())


def run(folder, case):
    folder.mkdir()
    current = folder / "current"
    stage = folder / "stage"
    pending = folder / "pending"
    current.write_bytes(b"PRE")
    stage.write_bytes(b"NEW")
    approved = observe(stage)
    target = stage if case in {"promote", "hard-link", "copy", "changed-input"} else current
    # Simulate a trusted publishing service retaining access to the original object.
    with current.open("r+b", buffering=0) as owner:
        worker = subprocess.Popen(["node", WRITER, target.name], cwd=folder,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            opened = read_reply(worker)
            assert opened["opened"]["inode"] == observe(target)["inode"]
            target.chmod(0o400)
            denied = read_reply(worker, "reopen")["status"]
            assert denied == "EACCES", denied
            late = None
            if case == "stop-first":
                worker.kill()
                worker.wait(timeout=5)
            elif case == "changed-input":
                late = read_reply(worker, "late")
            if case in {"in-place", "stop-first"}:
                owner.write(b"NEW")
                os.fsync(owner.fileno())
            elif case == "promote":
                os.replace(stage, current)
            elif case == "hard-link":
                os.link(stage, pending)
                os.replace(pending, current)
            else:
                with pending.open("xb") as out:
                    out.write(stage.read_bytes())
                    out.flush()
                    os.fsync(out.fileno())
                pending.chmod(0o600 if case == "reopen-new" else 0o400)
                if observe(pending)["sha256"] == approved["sha256"]:
                    os.replace(pending, current)
                else:
                    assert case == "changed-input"
            published = observe(current)
            assert published["bytes"] == ("PRE" if case == "changed-input" else "NEW")
            if case not in {"stop-first", "changed-input"}:
                late = read_reply(worker, "late-and-open" if case == "reopen-new" else "late")
            if late:
                worker.stdin.close()
                assert late["count"] == 3 and late["after"]["bytes"] == "OLD"
                assert late["after"]["inode"] == opened["opened"]["inode"]
                assert worker.wait(timeout=5) == 0
            final = observe(current)
            owner.seek(0)
            prior_reader = owner.read().decode()
            expected = {"in-place":"OLD", "promote":"OLD", "hard-link":"OLD",
                        "reopen-new":"OLD", "changed-input":"PRE"}.get(case, "NEW")
            assert final["bytes"] == expected
            assert (final["inode"] == opened["opened"]["inode"]) == (case in {"in-place","promote","hard-link","stop-first"})
            if case == "reopen-new":
                assert late["currentAccess"] == "opened" and late["pathWrite"] == 3
            if case in {"replace","copy","promote","hard-link","in-place"}:
                assert late["currentAccess"] == "EACCES"
            if case == "replace":
                assert prior_reader == "OLD"
            if case == "copy":
                assert stage.read_bytes() == b"OLD"
            return dict(case=case, opened=opened, reopen=denied, approved=approved,
                        atDecision=published, late=late, final=final, priorHandle=prior_reader,
                        accepted=case != "changed-input", exit=worker.returncode)
        finally:
            if worker.poll() is None:
                worker.kill()
                worker.wait(timeout=5)
            worker.stdin.close()
            worker.stdout.close()


if __name__ == "__main__":
    if not __debug__ or os.geteuid() == 0:
        raise SystemExit("Run as a non-root user with Python assertions enabled")
    root = Path(tempfile.mkdtemp(prefix="taichu-open-"))
    print(root, flush=True)
    rows = []
    for i in range(1, 4):
        for case in CASES:
            folder = root / f"{i}-{case}"
            result = run(folder, case)
            (folder / "observed.json").write_text(json.dumps(result, indent=2))
            rows.append(result)
            print(i, case, result["reopen"], result["atDecision"]["bytes"], result["final"]["bytes"])
    (root / "results.json").write_text(json.dumps(dict(
        os=platform.platform(), python=platform.python_version(),
        node=subprocess.check_output(["node","-v"], text=True).strip(), rows=rows), indent=2))
