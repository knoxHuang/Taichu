"""Check imported segments and audio against decoded files, independently of the project timeline."""
from pathlib import Path
from hashlib import sha256
import json
import subprocess
import sys
import numpy as np

sources, result = map(Path, sys.argv[1:])
def decode(path, *args):
    return subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',str(path),*args,'-'])
def pictures(path):
    # Compare encoded Y samples directly. RGB-to-gray conversion of tagged versus untagged
    # YUV can disagree even when all three planes are identical.
    data=decode(path,'-an','-vf','extractplanes=y,scale=96:54','-f','rawvideo')
    return np.frombuffer(data,dtype='uint8').reshape(-1,54,96).astype('float32')
def sound(path):
    return np.frombuffer(decode(path,'-vn','-ac','1','-ar','48000','-f','f32le'),dtype='<f4')
def similarity(x,y):
    return float(np.dot(x,y)/np.sqrt(np.dot(x,x)*np.dot(y,y)))

files = sorted(sources.glob('*.mp4'))
assert len(files)==4
video = pictures(result/'film.mp4')
audio = sound(result/'film.mp4')
assert len(video)==450 and abs(len(audio)-864000)<=1024
j=json.loads((result/'candidate.json').read_text())
ep=j['output']['candidate']['episodes'][0]
assert len(ep['shots'])==4
for f,start,count,shot in zip(files,[0,112,224,337],[112,112,113,113],ep['shots']):
    frames=pictures(f)
    assert len(frames)==count+8
    assert sha256(f.read_bytes()).hexdigest()==shot['media']
    # Exclude the title-safe region in the comparison, check it separately.
    delta=abs(frames[8:,:39]-video[start:start+count,:39]).mean(axis=(1,2))
    assert delta.max()<4
    pcm=sound(f)[15360:(8+count)*1920]
    lo=max(1,119-start) if start else 1
    hi=92 if start==0 else count-1
    score=similarity(pcm[lo*1920:hi*1920],audio[(start+lo)*1920:(start+hi)*1920])
    assert score>.93
    print(f.name,start,count,'worst luma mean error',round(float(delta.max()),3),'source audio correlation',round(score,5))
voice=next(sources.glob('*.aiff'))
assert sha256(voice.read_bytes()).hexdigest()==ep['shots'][0]['voice']
line=sound(voice)
assert 26*1920<len(line)<=27*1920
score=similarity(line,audio[92*1920:92*1920+len(line)])
print('voice correlation',round(score,5),'samples',len(line))
assert score>.65
srt=(result/'film.srt').read_text()
assert srt.strip()=='1\n00:00:03,680 --> 00:00:04,760\n到岸啦。'
for n in [91,92,111,112,118,119]:
    source=pictures(files[0 if n<112 else 1])[8+n%112]
    error=abs(source[42:51,28:68]-video[n,42:51,28:68])
    changed=int((error>20).sum())
    print('subtitle area',n,changed)
    assert (changed>4)==(92<=n<119)
