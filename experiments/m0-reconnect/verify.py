"""Offline replay of the observations. No subprocess or app required."""
import json, hashlib, sys, gzip
from pathlib import Path
if not __debug__:raise SystemExit('Assertions required: run without -O')
root=Path(sys.argv[1] if len(sys.argv)>1 else 'observations')
if not root.is_dir():
    raise SystemExit('请指定复跑结果目录，或指定原证据包中的 observations 目录。')
def sha(data):return hashlib.sha256(data).hexdigest()
def lines(p):return [json.loads(s) for s in p.read_text().splitlines()]
def obj(p):return json.loads(p.read_text())
def read(name):
 p=root/name
 trace=lines(p/'trace.jsonl')
 assert not any(e['type']=='failure' for e in trace)
 checks={e['x']['name']:e['x']['result'] for e in trace if e['type']=='CHECK'}
 assert list(checks)==obj(p/'complete.json')['cases']
 return p,trace,checks
for i in range(1,4):
 p,trace,checks=read(f'main-{i}')
 manifest=obj(p/'workspace.json')
 assert len(checks)==18 and manifest['w']==45
 assert (p/'source').read_bytes()==b'abcdef'*2048
 assert obj(p/'observed.json')==[['B/1/1','A/2/1'],[]]
 assert checks['gap-control']==dict(stored=7,visible=6)
 assert checks['old-link']==dict(rejected=1,visible=10)
 assert len(set(e['x']['epoch'] for e in trace if e['type']=='core' and e['x']['kind']=='ready'))==8
 assert [e['x']['code'] for e in trace if e['type']=='core exit'][0]==2
 for role in ('desk','cli'):
  values=[e['x']['r'] for e in trace if e['type']==role and isinstance(e['x'].get('r'),dict) and 'trace' in e['x']['r']]
  assert values[-1]['m']['state']==manifest['state']
  assert values[-1]['m']['w']==45
  w=None
  for record in values[-1]['trace']:
   if record[0]=='snapshot':w=record[2]
   else:
    assert record[0]==w+1
    w+=1
  assert w==45
 attempts=manifest['state']['attempts']
 assert [a['status'] for a in attempts]=='cancelled cancelled success cancelled success timeout cancelled success interrupted interrupted interrupted success'.split()
 assert [int(s.split()[0]) for s in (p/'starts').read_text().splitlines()]==[1,2,3,4,5,6,7,8,9,11,12]
 for a in attempts:
  if a['status']=='success':
   r=a['result']; assert r['ref']==f"published/{a['attempt']}.gz"
   b=(p/r['ref']).read_bytes()
   assert sha(b)==r['sha']==sha((p/'stage'/str(a['attempt'])/'out.gz').read_bytes())
   assert gzip.decompress(b)==(p/'source').read_bytes()
  else:assert 'result' not in a
 assert (p/'published/11.gz').exists()
 print(p.name,'18 checkpoints; replay, states, actual bytes and launches verified')
 p,trace,checks=read(f'reverse-{i}')
 x=checks['reverse']
 assert x['events']==['job/1/start','job/1/cancelled','job/2/start','job/2/success']
 assert x['gap']==dict(expected=7,received=8) and x['resumed']==8
 ack=next(e['t'] for e in trace if e['type']=='desk' and isinstance(e['x'].get('r'),dict) and e['x']['r'].get('id')=='cancel')
 end=next(e['t'] for e in trace if e['type']=='core' and e['x']['kind']=='exit' and e['x']['attempt']==1)
 done=next(e['t'] for e in trace if e['type']=='core' and e['x'].get('value')=={'ref':'published/2.gz'})
 print(p.name,'cancel reply -> old process exit (ms)',end-ack,'new publish -> old process exit (ms)',end-done,'alive at reply',x['liveAtAck'])
for mode in ('bad','good'):
 bad=mode=='bad'
 assert read('untargeted-'+mode)[2]['untargeted']['final']['status']==('cancelled' if bad else 'success')
 assert read('running-'+mode)[2]['running']['final']['result']['ref']==('published/1.gz' if bad else 'published/2.gz')
 assert read('flat-'+mode)[2]['nested']['diff'].get('replayed',False)==bad
 assert (root/('unowned-'+mode)/'stage/1/out.gz').stat().st_size==(95 if bad else 7)
 assert read('unowned-'+mode)[2]['lost-owner']['after'][0]['status']=='cancelled'
lock=lines(root/'locks.txt')
assert len(lock)==4 and [e['w'] for e in lock]==[1,2,3,4] and all(e['other']==e['late']==73 for e in lock)
print('Four negative controls, paired candidates and owner probes verified')
