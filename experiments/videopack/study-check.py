"""Independent checks for the generated six-shot fixture and single mix edit."""
from pathlib import Path
import sys, json
import numpy as np
from audit import audit, run, digest, pcm

project, edit = map(Path, sys.argv[1:])
job=json.loads((project/'candidate.json').read_text())
state=json.loads((project/'state.json').read_text())
episode=state['project']['episodes'][0]
assert [s["frames"] for s in episode["shots"]]==[125]*6
assert [s['line'] for s in episode['shots']]==['']*5+['这次换我等你。']
tools=[json.loads(x) for x in (project/'trace.jsonl').read_text().splitlines()]
requests=[json.loads(x) for x in (project/'received.jsonl').read_text().splitlines()]
traced=[]
for row in tools:
    if row['phase']!='verified': continue
    i=next(i for i,r in enumerate(requests) if any(e['callId']==row['callId'] for e in r['evidence']))
    assert i>0 and row['name'] in requests[i-1]['tools']
    receipt=next(m for m in requests[i]['messages'] if m.get('tool_call_id')==row['callId'])
    declaration=next(t for m in requests[i]['messages'] for t in m.get('tool_calls',[]) if t['id']==row['callId'])
    assert declaration['function']['name']==row['name']
    traced.append(dict(call=row,arguments=declaration['function']['arguments'],receipt=json.loads(receipt['content']),next=i+1))
assert {'inspect_cut','plan_story'}<=set(x['call']['name'] for x in traced)
print('verified responses',len(traced),file=sys.stderr)
def hash_track(path,kind):
    return run('ffmpeg','-v','error','-xerror','-i',path,'-map','0:'+kind,'-f','hash','-hash','sha256','-').decode().strip()
a=project/'film.mp4'
b=edit/'film.mp4'
assert digest(a)==job['media']
assert hash_track(a,'v')==hash_track(b,'v')
assert (project/'film.srt').read_bytes()==(edit/'film.srt').read_bytes()
dry=next(x for x in episode['sounds'] if x['role']=='music')
p=project/'cut/.taichu-studios/videopack/media'
stem=pcm(next(p.glob(dry['asset']+'.*')))
orig,new=pcm(a),pcm(b)
assert len(orig)==len(new)
gains=[]
for i in range(6):
    sl=slice(i*240000+4800,(i+1)*240000-4800)
    change=new[sl]-orig[sl]
    rms=float(np.sqrt((change**2).mean()))
    gain=float(change@stem[sl]/(orig[sl]@stem[sl])) if i==1 else None
    gains.append(dict(shot=i+1,rms=rms,change=gain))
print(gains,file=sys.stderr)
assert gains[1]['rms']>0.001 and abs(gains[1]['change']+.5)<.08
assert all(g['rms']<.001 for g in gains if g['shot']!=2)
report=audit(project/'cut',a,project/'film.srt',edit/'clean.mp4',aspect=(16,9))
print(json.dumps(dict(media=report,gain=gains,tools=traced,edited=digest(b),picture=hash_track(b,'v')),ensure_ascii=False,indent=2))

