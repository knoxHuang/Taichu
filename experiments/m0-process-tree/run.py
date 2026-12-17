"""Run disposable process-tree and recovery probes. POSIX, Python 3.10+, Node 24."""
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess as sp
import sys
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parent
LOCK = HERE.parent / 'm0-reconnect/lab/lock.py'
JOB = HERE / 'job.cjs'
SELF = Path(__file__).resolve()
STATE = Path('state.json')


def wait_until(condition):
    end = time.monotonic() + 5
    while not condition():
        if time.monotonic() >= end:
            raise TimeoutError(str(condition))
        time.sleep(.01)


def save(state):
    with open('state.next', 'w') as f:
        json.dump(state, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace('state.next', STATE)


def read():
    return json.loads(STATE.read_text())


def permissions(folder):
    return ['node', '--permission', '--allow-fs-read=' + str(JOB),
            '--allow-fs-read=control', '--allow-fs-write=' + folder]


def leader(token, policy):
    # Child of the simulated Core and parent of the actual writer.
    cmd = permissions('old') if policy == 'isolated' else ['node']
    child = sp.Popen([*cmd, JOB, 'old', token], start_new_session=policy != 'same-group')
    Path('child.pid').write_text(str(child.pid))
    child.wait(timeout=20)


def controller(token, policy, point):
    parent = sp.Popen([sys.executable, SELF, 'leader', token, policy], start_new_session=True)
    wait_until(lambda: Path('old/ready').exists() and Path('child.pid').exists())
    info = json.loads(Path('old/ready').read_text())
    assert info['parent'] == parent.pid and info['pid'] == int(Path('child.pid').read_text())
    state = dict(first='running', leader=parent.pid, writer=info['pid'],
                 group=os.getpgid(info['pid']), published=None)
    save(state)
    if point == 'before':
        os.kill(os.getpid(), signal.SIGKILL)
    state['first'] = 'cancelled'
    save(state)
    if point == 'after':
        os.kill(os.getpid(), signal.SIGKILL)
    if point == 'direct':
        parent.terminate()
    else:
        os.killpg(parent.pid, signal.SIGTERM)
        if policy == 'same-group':
            wait_until(lambda: Path('old/term').exists())
            os.killpg(parent.pid, signal.SIGKILL)
    parent.wait(timeout=3)


def alive(pid, token):
    # Never signal PIDs from a stored manifest without verifying this run's identity.
    assert isinstance(pid, int) and pid > 1
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    args = sp.run(['ps', '-ww', '-p', str(pid), '-o', 'command='], text=True, capture_output=True)
    if token in args.stdout.split():
        return True
    # During exit the command line can disappear before the PID is reaped.
    # Only disappearance is conclusive. Never signal an unidentified process.
    for _ in range(20):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        time.sleep(.01)
    raise RuntimeError('Process identity uncertain; refusing cleanup or retry')


def retire(pid, token):
    if alive(pid, token):
        os.kill(pid, signal.SIGKILL)
        wait_until(lambda: not alive(pid, token))


def recover(token, gate, crash):
    state = read()
    if state['first'] == 'running':
        state['first'] = 'interrupted'
        save(state)
    if state['published']:
        return 'replayed'
    if gate == 'fence' and any(alive(state[k], token) for k in ('leader', 'writer')):
        return 'blocked'
    if state.get('dispatch'):
        return 'unknown'
    state['dispatch'] = 'retry-2'
    save(state)
    sp.run([*permissions('new'), JOB, 'retry', token], check=True, timeout=4)
    if crash == 'before':
        os.kill(os.getpid(), signal.SIGKILL)
    Path('published').write_bytes(Path('new/candidate').read_bytes())
    state['published'] = {'attempt': 2, 'sha': digest('published')}
    save(state)
    if crash == 'after':
        os.kill(os.getpid(), signal.SIGKILL)
    return 'published'


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def race(token, gate):
    # Both requesters submit the same retry through the previous experiment's lock.
    cmd = [sys.executable, LOCK, sys.executable, SELF, 'recover', token, gate, 'none']
    contenders = [sp.Popen(cmd, stdout=sp.PIPE, text=True) for _ in range(2)]
    results = []
    for proc in contenders:
        output, _ = proc.communicate(timeout=8)
        assert proc.returncode in (0,73), proc.returncode
        results.append('locked' if proc.returncode == 73 else output.strip())
    return results


# name, worker setup, cancellation boundary, retry policy, expected old-writer behaviour
CASES = [
    ('direct', 'same-group', 'direct', 'open', 'overwrite'),
    ('group', 'same-group', 'group', 'open', 'stopped'),
    ('separate', 'separate', 'group', 'open', 'overwrite'),
    ('before', 'separate', 'before', 'open', 'overwrite'),
    ('after', 'separate', 'after', 'open', 'overwrite'),
    ('isolated', 'isolated', 'after', 'open', 'denied'),
    ('fenced', 'separate', 'after', 'fence', 'stopped'),
    ('lost-ack', 'separate', 'before', 'fence', 'stopped'),
    ('unknown', 'separate', 'after', 'fence', 'unpublished'),
]


def experiment(name, policy, point, gate, expected):
    token = uuid.uuid4().hex
    for folder in ['control', 'old', 'new']:
        Path(folder).mkdir()
    Path('control/id').write_text(token)
    for f in ['sentinel','source']:
        Path(f).write_text('ORIGINAL')
    core = sp.run([sys.executable, SELF, 'controller', token, policy, point], timeout=9)
    assert core.returncode == (-signal.SIGKILL if point in ('before','after') else 0)
    state = read()
    pids = [state['leader'], state['writer']]
    try:
        wait_until(lambda: not alive(pids[0], token) or point in ('before','after'))
        if name == 'group':
            wait_until(lambda: not alive(pids[1], token))
            assert Path('old/term').exists()
        live = [alive(pid, token) for pid in pids]
        assert live[1] == (name != 'group')
        assert (state['group'] == pids[0]) == (policy == 'same-group')
        initial = race(token, gate)
        if gate == 'fence':
            assert 'blocked' in initial and not Path('new/candidate').exists()
            assert not read().get('dispatch')
            for pid in pids:
                retire(pid, token)
            crash = {'lost-ack':'after', 'unknown':'before'}.get(name, 'none')
            # lock.py execs the recovery process, so SIGKILL also releases its lock.
            r = sp.run([sys.executable, LOCK, sys.executable, SELF, 'recover', token, gate, crash],
                       capture_output=True,text=True,timeout=6)
            assert r.returncode == (-signal.SIGKILL if crash!='none' else 0)
        else:
            assert initial.count('published') == 1
        repeated = race(token, gate)
        assert len(Path('new/starts').read_text().splitlines()) == 1
        if expected == 'unpublished':
            assert 'unknown' in repeated and set(repeated) <= {'unknown','locked'}
            assert not Path('published').exists() and read()['published'] is None
            assert Path('new/candidate').read_text() == 'NEW'
            return dict(case=name, initial=initial, replay=repeated, manifest=read(),
                        candidateSHA=digest('new/candidate'), intact=None)
        assert 'replayed' in repeated and set(repeated) <= {'replayed','locked'}
        assert Path('published').read_text() == Path('new/candidate').read_text() == 'NEW'
        before = digest('published')
        assert before == read()['published']['sha']
        # The old writer can attempt its write only after the new result is visible.
        Path('control/release').touch()
        wait_until(lambda: not any(alive(pid, token) for pid in pids))
        report = Path('old/result')
        writes = json.loads(report.read_text()) if report.exists() else {}
        for f in ('published','new/candidate','sentinel','source'):
            original = 'ORIGINAL' if f in ('source','sentinel') else 'NEW'
            assert Path(f).read_text() == ('OLD' if expected=='overwrite' else original)
            if expected=='denied':
                assert writes[f]=='ERR_ACCESS_DENIED'
        if expected=='stopped':
            assert not writes and not Path('old/local').exists()
        else:
            assert Path('old/local').read_text() == 'OLD'
        final = read()
        assert final['first'] == ('interrupted' if point=='before' else 'cancelled')
        return dict(case=name, coreExit=core.returncode, beforeRecovery=state,
                    aliveAtRecovery=live, initial=initial, replay=repeated, writes=writes,
                    manifest=final, actualSHA=digest('published'), intact=before==digest('published'))
    finally:
        for pid in pids:
            retire(pid, token)


def main():
    root = Path(tempfile.mkdtemp(prefix='taichu-tree-',dir='/tmp'))
    print(root, flush=True)
    records = []
    for i in range(1,4):
        for case in CASES:
            folder = root / f'{i}-{case[0]}'
            folder.mkdir()
            os.chdir(folder)
            result = experiment(*case)
            Path('observed.json').write_text(json.dumps(result,indent=2))
            records.append(result)
            print(i, case[0], result['initial'], 'intact', result['intact'],flush=True)
    (root/'results.json').write_text(json.dumps(records,indent=2))


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled')
    if len(sys.argv)==1:
        main()
    else:
        role, key, *args = sys.argv[1:]
        assert Path('control/id').read_text()==key
        if role=='recover':
            print(recover(key,*args))
        elif role=='leader':
            leader(key,*args)
        elif role=='controller':
            controller(key,*args)
