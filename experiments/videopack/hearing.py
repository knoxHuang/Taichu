"""Same decoded, per-shot audio for both recognizers. No scripts or reference text in prompts."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
import mlx_whisper
import numpy as np
from mlx_audio.stt import load

path = Path(os.environ.get("TAICHU_REVIEW_DIR",Path.home()/".taichu/video-local/review"))
model = load(str(path/"Qwen3-ASR-0.6B-4bit"))
with tempfile.TemporaryDirectory() as tmp:
    for film,seconds in zip(sys.argv[1::2],sys.argv[2::2]):
        raw=subprocess.check_output(['ffmpeg','-v','error','-protocol_whitelist','file','-i',film,'-vn','-ar','16000','-ac','1','-f','f32le','-'])
        pcm=np.frombuffer(raw,np.float32)
        step=16000*int(seconds)
        for i in range(0,len(pcm)-step//2,step):
            audio=pcm[i:i+step].copy()
            stt=model.generate(audio,language="Chinese",max_tokens=80)
            alt=mlx_whisper.transcribe(audio,path_or_hf_repo=str(path/"whisper-small-mlx"),language="zh",temperature=0.,condition_on_previous_text=False,verbose=None)
            print(Path(film).parent.name,i/16000,repr(stt.text),repr(alt["text"]),flush=True)
