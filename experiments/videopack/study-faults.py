"""Controlled perturbations of two real exports. Never write to either project."""
import json,sys,tempfile
from pathlib import Path
import numpy as np
from audit import picture,pcm,stamps

root,edit=map(Path,sys.argv[1:])
out=Path(tempfile.mkdtemp(prefix="cut-fault-"))
print(out,flush=True)
project=json.loads((root/"state.json").read_text())["project"]
last=project["episodes"][0]["shots"][-1]
voice=pcm(next((root/"cut/.taichu-studios/videopack/media").glob(last["voice"]+".*")))
mix=pcm(root/"film.mp4")[:1440000]
clean=picture(edit/"clean.mp4")
film=picture(root/"film.mp4")
assert len(film)==750
start,end,_=stamps((root/"film.srt").read_text())[0]
sub=slice(start//40,end//40)
dry=voice.astype(np.float64)
# Positive, negative and uncertain paths. Only use the reference and decoded PCM for detection.
extra=mix.copy()
extra[48000:48000+len(voice)]+=voice*.8
silent=mix.copy()
silent[25*48000:]=0
def audio_test(label,x):
    dest=out/(label+'.wav')
    import subprocess
    subprocess.run(['ffmpeg','-v','error','-f','f32le','-ar','48000','-ac','1','-i','-','-c:a','pcm_s16le',str(dest)],input=x.tobytes(),check=True)
    measured=pcm(dest).astype(np.float64)
    n=1<<(len(measured)+len(dry)-1).bit_length()
    dots=np.fft.irfft(np.fft.rfft(measured,n)*np.conj(np.fft.rfft(dry,n)),n)[:len(x)-len(dry)+1]
    sums=np.r_[0,np.cumsum(measured**2)]
    scores=dots/np.sqrt(np.maximum(1e-8,(dry@dry)*(sums[len(dry):]-sums[:-len(dry)])))
    hits=np.flatnonzero(scores>.5)
    return [round(int(g[scores[g].argmax()])/48000,3) for g in np.split(hits,np.where(np.diff(hits)>24000)[0]+1) if len(g)]
result={k:audio_test(k,v) for k,v in [('reference',mix),('repeat',extra),('mute',silent)]}
# Timing corruption on decoded frame arrays, with no re-encoding artifacts.
def measure(x):
    delta=np.abs(x[:,:95]-film[:,:95]).mean((1,2))
    burned=np.abs(x[sub,100:]-clean[sub,100:]).mean((1,2))
    return dict(changedFrames=int((delta>1).sum()),subtitleContrast=float(burned.mean()),
        longestFreeze=int(max(map(len,np.split(x,np.flatnonzero(np.any(np.diff(x,axis=0),axis=(1,2)))+1)))))
variants={'original':film,'missingText':clean}
for name,a,b,c in [('earlyReveal',125,250,250),('earlyCut',235,250,250)]:
    x=film.copy()
    x[a:b]=film[c:c+b-a]
    variants[name]=x
x=film.copy()
x[20:120]=film[20]
variants['freeze']=x
result['frames']={name:measure(x) for name,x in variants.items()}
print(json.dumps(result,indent=2))
(out/'result.json').write_text(json.dumps(result,indent=2))
assert len(result['reference'])==1 and len(result['repeat'])==2 and not result['mute']
assert result['frames']['original']['subtitleContrast']>result['frames']['missingText']['subtitleContrast']+.1
assert result['frames']['earlyReveal']['changedFrames']==125
assert result['frames']['earlyCut']['changedFrames']==15
assert result['frames']['freeze']['longestFreeze']>=100

