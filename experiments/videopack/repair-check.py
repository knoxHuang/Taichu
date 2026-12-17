"""Compare every decoded frame and the complete PCM of a repair against its source."""
from pathlib import Path
import json,sys,tempfile
from audit import audit,run

before,after=map(Path,sys.argv[1:3])
n=int(sys.argv[3])
assert n in [1,4]
def compare(path):
    video = run('ffmpeg','-v','error','-xerror','-i',path,'-an','-f','framemd5','-')
    sound = run('ffmpeg','-v','error','-xerror','-i',path,'-vn','-f','hash','-hash','sha256','-')
    return [l for l in video.splitlines() if not l.startswith(b'#')],sound
v,a=compare(before/'film.mp4')
w,b=compare(after/'film.mp4')
assert a==b and len(v)==len(w)==750
assert (before/'film.srt').read_bytes()==(after/'film.srt').read_bytes()
changes=[sum(x!=y for x,y in zip(v[i:i+125],w[i:i+125])) for i in range(0,750,125)]
print("Full render",changes,file=sys.stderr)
film=after/'film.mp4'
if '--splice' in sys.argv:
    assert n==4
    tmp=Path(tempfile.mkdtemp(prefix='edit-segments-'))
    print(tmp,file=sys.stderr)
    for label,p in [('old',before),('new',after)]:
        run('ffmpeg','-v','error','-i',p/'film.mp4','-an','-c','copy','-f','segment',
            '-segment_times','15,20','-reset_timestamps','1',tmp/(label+'%d.mp4'))
    (tmp/'cuts.txt').write_text("file old0.mp4\nduration 15\nfile new1.mp4\nduration 5\nfile old2.mp4\n")
    film=tmp/'film.mp4'
    run('ffmpeg','-v','error','-f','concat','-i',tmp/'cuts.txt','-i',before/'film.mp4',
        '-map','0:v','-map','1:a','-c','copy','-movflags','+faststart',film)
    patched,audio=compare(film)
    assert len(patched)==750 and audio==a
    assert patched==v[:375]+w[375:500]+v[500:]
    changes=[sum(x!=y for x,y in zip(v[i:i+125],patched[i:i+125])) for i in range(0,750,125)]
assert all(value==0 for k,value in enumerate(changes,1) if k!=n) and changes[n-1]>0
src=json.loads((before/'candidate.json').read_text())['output']
assert src['previous']==src['final']
doc=json.loads((after/'state.json').read_text())['project']
for project in [doc,src['candidate']]:
    s=project['episodes'][0]['shots'][n-1]
    for key in ['reference','media']:
        del s[key]
    del s['note']['referenceVersion']
assert doc==src['candidate']
report=audit(after/'cut',film,after/'film.srt',aspect=(16,9))
print(json.dumps(dict(media=report,changes=changes,pcm=a.decode().strip(),unchangedFirstRetry=src['final']),ensure_ascii=False,indent=2))

