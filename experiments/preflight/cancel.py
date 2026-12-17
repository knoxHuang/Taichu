import subprocess as sp,time,os
p=sp.Popen(['ffmpeg','-v','error','-nostdin','-re','-i','src.mp4','-t','5','-c:v','libx264','-c:a','aac','unfinished.mp4'])
time.sleep(1.3);p.terminate()
print('exit',p.wait(),'bytes',os.path.getsize('unfinished.mp4'))
