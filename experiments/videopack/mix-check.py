"""Independent audio check for a local gain change between frames 283 and 325 of 断雨."""
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

import numpy as np

root = Path(sys.argv[1]).resolve()/'.taichu-studios/videopack'
db = sqlite3.connect((root/'project.sqlite').as_uri()+'?mode=ro&immutable=1',uri=True)
jobs=[json.loads(b) for b, in db.execute('select body from jobs order by rowid desc')]
assets={i:json.loads(b) for i,b in db.execute('select id,body from assets')}
proj=json.loads(db.execute('SELECT body FROM versions JOIN project ON versions.id=project.current').fetchone()[0])
run=next(j for j in jobs if j['method']=='produce' and j['phase']=='ready' and j['output'].get('plan',{}).get('op')=='mix')
def decode(i,video=False):
    p=root/'media'/(i+'.'+assets[i]['ext'])
    args=['-an','-vf','scale=64:36,format=gray','-f','rawvideo'] if video else ['-vn','-ac','1','-ar','48000','-f','f32le']
    raw=subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',str(p),*args,'-'])
    return np.frombuffer(raw,dtype='uint8' if video else '<f4')
e=proj['episodes'][0]
assert [x['frames'] for x in e['shots']]==[40,36,51,33,48,33,42,42,75]
stems=np.column_stack([decode(s['asset']) for s in e['sounds']])
assert [s['role'] for s in e['sounds']]==['fx','music','fx']
mix=decode(run['media'])
original=next(j['media'] for j in reversed(jobs) if j['method']=='render' and j.get('media') and not j.get('parent'))
reference=decode(original,True)
baseline=decode(original)
assert np.array_equal(decode(run['media'],True),reference),'video differs'
for lo,hi,expected in [(0,283,[.72,.72,.74]),(283,325,[.72,.36,.74]),(325,400,[.72,.72,.74])]:
    seg=slice(lo*1920+2048,hi*1920-2048)
    x=stems[seg]
    idx=np.where(np.std(x,0)>1e-6)[0]
    gain=np.linalg.lstsq(x[:,idx],mix[seg],rcond=None)[0]
    base=np.linalg.lstsq(x[:,idx],baseline[seg],rcond=None)[0]
    # Compare with the released cut. The common mastering limiter also applies make-up gain.
    print(lo,hi,idx,gain,base,gain/base)
    assert np.max(np.abs(gain/base-(np.array(expected)/[.72,.72,.74])[idx]))<.04

# Render an independent sample-indexed reference. Compare like with like after AAC,
# not two lossy tracks subtracted against a lossless dry stem.
from tempfile import TemporaryDirectory
with TemporaryDirectory() as d:
    target=Path(d)/'reference.m4a'
    stereo=[]
    for track in e['sounds']:
        key=track['asset']
        path=root/'media'/(key+'.'+assets[key]['ext'])
        raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-ac','2','-ar','48000','-f','f32le','-'])
        stereo.append(np.frombuffer(raw,dtype='<f4').reshape(-1,2))
    clip=stereo[1].copy()
    clip[543360:624000]*=0.5
    expected=stereo[0]*.72+clip*.72+stereo[2]*.74
    subprocess.run(['ffmpeg','-v','error','-f','f32le','-ar','48000','-ac','2','-i','-','-af','alimiter=limit=0.94:latency=1','-c:a','aac','-b:a','192k',str(target)],input=expected.tobytes(),check=True)
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(target),'-ac','1','-f','f32le','-'])
    reference=np.frombuffer(raw,dtype='<f4')
    error=np.mean((reference-mix)**2)**.5
    print('same-codec rms',error)
    assert error < .005
