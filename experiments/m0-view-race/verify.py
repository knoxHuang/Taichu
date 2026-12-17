"""Check all pixels and the actual Core records separately from the UI driver."""
import hashlib
import json
import sys
from pathlib import Path

if not __debug__:
    raise SystemExit('Do not disable assertions')
# Expected red levels in plain / value-only / revision+owner modes.
cases = {
    'cancel': (100,100,150),
    'retry': (100,200,200),
    'restore': (150,150,150),
    'restore-retry': (150,200,200),
    'manual': (150,200,200),
    'same-value': (150,150,100),
    'prior-edit': (150,150,200),
    'late-fence': (100,100,100),
    'late-repair': (100,100,150),
    'late-manual': (200,200,200),
}
policies = ['plain','value','guard']


def check(folder):
    rows = [json.loads(l) for l in (folder/'rows.jsonl').read_text().splitlines()]
    manifest = json.loads((folder/'workspace.json').read_text())['state']
    assert len(rows) == 30
    assert len(manifest['attempts']) == json.loads((folder/'complete.json').read_text())['attempts'] == 66

    def pixels(obs, red):
        data = (folder/(obs['sha']+'.rgba')).read_bytes()
        assert hashlib.sha256(data).hexdigest() == obs['sha']
        assert obs['red'] == red and data == bytes([red,0,0,255])*256

    for row, (case, mode) in zip(rows, ((c,m) for c in cases for m in policies)):
        assert (row['scenario'],row['policy']) == (case, mode)
        events = row['trace']
        old = row['old']
        assert manifest['attempts'][old-1]['status'] == 'cancelled'
        assert [e['reply']['permit'] for e in events if e.get('op')=='permit' and e['attempt']==old] == [True,False]
        assert events[-1]['reply']['error'] in ('terminal','stale')
        assert row['atRelease']['waiting']
        assert (row['atRelease']['cancelled'] == old) == (not case.startswith('late-'))
        if case.startswith('late-'):
            pixels(next(e['transient'] for e in events if 'transient' in e),100)
        if case in ['late-repair','late-manual'] and mode=='guard':
            assert bool(next(e['repair'] for e in events if 'repair' in e).get('skipped')) == (case=='late-manual')
        retry = case in ('retry','restore-retry')
        assert row['published']['attempt'] == old + (1 if retry else -1)
        pixels(row['published'],200 if retry else 150)
        before = 200 if retry or case=='manual' else 100 if case in ('same-value','prior-edit','restore') else 150
        pixels(row['before'], before)
        pixels(row['final'], cases[case][policies.index(mode)])
        for e in events:
            if 'manual' in e:
                pixels(e['actual'], e['manual']*50)
        if case == 'same-value':
            assert row['atRelease']['revision'] == row['painted']['revision']+2
    assert manifest['published'] == rows[-1]['published']
    print(folder,'30 traces verified, including expected contamination controls')


if __name__ == '__main__':
    for i in range(1,4):
        check(Path(sys.argv[1])/str(i))
