"""E7 deterministic replay, using the same pixel check without loading model weights."""
import hashlib
import json
import os
import subprocess
from pathlib import Path

lab = Path(__file__).resolve().parent / 'lab'
script = lab / 'verify.cjs'
before = hashlib.sha256(script.read_bytes()).digest()

def observe(value):
    command = json.dumps({'type': 'slider', 'action': 'gain', 'value': value})
    result = subprocess.run([os.environ['E'], str(script), command,
                             '--user-data-dir=' + str(lab / 'isolatedProfile')],
                            cwd=lab, capture_output=True, text=True, timeout=15)
    if result.returncode not in (0, 1):
        raise RuntimeError(result.stderr)
    row = json.loads(result.stdout)
    assert row['goal'] == 150 and row['requested'] == value
    assert result.returncode == int(row['observed'] != 150)
    return row

assert observe(2)['observed'] == 100
table = [observe(i) for i in range(1, 5)]
best = min(table, key=lambda row: abs(row['goal'] - row['observed']))
assert observe(best['requested'])['observed'] == 150
assert observe(2)['observed'] == 100
assert hashlib.sha256(script.read_bytes()).digest() == before
print('E7', table, 'selected', best['requested'])
