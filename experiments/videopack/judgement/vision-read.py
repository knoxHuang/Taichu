"""Repeat the archive observations or cross-check the new story from the actual MP4."""
import os, sys, json, re, time, hashlib, subprocess
from pathlib import Path
os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')
from mlx_vlm import load, generate, apply_chat_template
import mlx.core as mx

root, old, film_path, weights = map(Path, sys.argv[1:])
source = (Path(__file__).resolve().parents[3]/"src/core/packs/videopack/review.ts").read_text()
question = re.search(r'seen=ask\("([^"]+)", images\)',source)[1]
if old.is_file():
    story = json.loads(old.read_text())['output']['audits'][0]
    clips = [(story, film_path, [2, 1, 0])]
else:
    def audits(name):
        return json.loads((old/'核验'/name/'candidate.json').read_text())['output']['audits']
    wind, boat, failed = audits(''), audits('recheck3'), audits('story3')
    clips=[(wind[0], old/'风停以后.mp4', range(6)),(boat[0],old/'渡船/before.mp4',[3]),
           (boat[1],old/'渡船/film.mp4',[3]),(failed[-1],film_path,[3])]
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
model, processor=load(str(weights),trust_remote_code=False)
frames=root/'archive'
frames.mkdir(exist_ok=True)
with (root/(weights.name+'.jsonl')).open('x') as out:
    for audit, film, indices in clips:
        assert sha(film)==audit['media']
        for i in indices:
            sample=audit['samples'][i]
            images=[]
            for frame in sample['frames']:
                p=frames/f"{audit['media'][:12]}-{frame}.jpg"
                if not p.exists():
                    subprocess.run(['ffmpeg','-v','error','-nostdin','-n','-filter_threads','2',
                      '-filter_complex_threads','2','-protocol_whitelist','file','-f','mov','-ss',str(frame/25),
                      '-i',str(film),'-frames:v','1','-vf','scale=640:640:force_original_aspect_ratio=decrease',
                      '-q:v','2',str(p)],check=True)
                images.append(p)
            text=apply_chat_template(processor,model.config,question,num_images=len(images))
            start=time.monotonic()
            observed=generate(model,processor,text,image=list(map(str,images)),temperature=0,max_tokens=140,verbose=False).text.strip()
            item=dict(media=audit['media'],shot=i+1,frames=sample['frames'],hashes=list(map(sha,images)),prompt=question,
                      seconds=time.monotonic()-start,observed=observed)
            print(json.dumps(item,ensure_ascii=False),file=out,flush=True)
            print(i+1,observed[:60],flush=True)
            mx.clear_cache()

