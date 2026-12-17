import subprocess as s,hashlib,json
from pathlib import Path
def run(*args):return s.check_output(args,text=True).strip()
def ff(*args):return run("ffmpeg","-nostdin","-loglevel","error","-n",*args)
def digest():return hashlib.sha256(Path("src.mp4").read_bytes()).hexdigest()
print(run('ffmpeg','-version').splitlines()[0])
ff('-f','lavfi','-i','testsrc=size=320x180:rate=25:duration=9:decimals=2','-f','lavfi','-i','sine=frequency=600:sample_rate=48000:duration=9','-c:v','libx264','-g','100','-sc_threshold','0','-pix_fmt','yuv420p','-c:a','aac','src.mp4')
h=digest()
ff('-i','src.mp4','-ss','2','-t','5','-c','copy','copy.mp4')
ff('-i','src.mp4','-vf','trim=start=2:end=7,setpts=PTS-STARTPTS','-af','atrim=start=2:end=7,asetpts=PTS-STARTPTS','-c:v','libx264','-crf','0','-c:a','aac','cut.mp4')
ff('-i','src.mp4','-vf','trim=start=2:end=7,setpts=PTS-STARTPTS','-an','-c:v','libx264','-crf','0','mute.mp4')
for name in ['src','copy','cut','mute']:
 f=name+'.mp4'
 probe=json.loads(run('ffprobe','-v','error','-show_entries','stream=codec_type,start_time,duration:format=duration','-of','json',f))
 frames=[l.split(',')[-1].strip() for l in ff('-i',f,'-map','0:v','-f','framemd5','-').splitlines() if not l.startswith('#')]
 if name=='src':src=frames
 print(name,probe,len(frames),src.index(frames[0]),src.index(frames[-1]),frames==src[50:175])
 assert (frames==src[50:175]) == (name in ['cut','mute'])
print('unchanged',digest()==h,h)
