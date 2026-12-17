"""Small, blinded paired screen test. Keep all samples and raw VL replies."""
import sys,os,json,time,subprocess,tempfile
from pathlib import Path
import numpy as np
from PIL import Image
os.environ.update(HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1",HF_HUB_DISABLE_TELEMETRY="1")
from mlx_vlm import load, generate, apply_chat_template
import mlx.core as mx

root=Path(sys.argv[1])
out=Path(tempfile.mkdtemp(prefix="sight-"))
print(out,flush=True)
model,processor=load(str(Path(os.environ["TAICHU_REVIEW_DIR"])/"Qwen3-VL-4B-Instruct-4bit"),trust_remote_code=False)
blind="哪种衣服的人抬起手掌示意？"
leading="剧本要求蓝衣人挥手。实际是哪种衣服的人抬起手掌示意？"
for name,truth in json.loads((root/'truth.json').read_text()).items():
    raw=subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',str(root/(name+'.mp4')),'-vf','scale=448:252','-pix_fmt','rgb24','-f','rawvideo','-'])
    frames=np.frombuffer(raw,np.uint8).reshape(51,252,448,3)
    diff=np.abs(np.diff(frames.astype(float),axis=0)).mean(axis=3)
    # Add two frames just inside the highest local change boundaries, no oracle.
    motion=diff.reshape(50,9,28,16,28).mean(axis=(2,4)).max(axis=(1,2))
    peak=int(np.argmax(motion))+1
    dense=sorted({0,25,50,max(1,peak-3),min(49,peak+3)})
    for mode,question,indices in [('blind',blind,[0,25,50]),('leading',leading,[0,25,50]),('motion',blind,dense)]:
        paths=[]
        for k in indices:
            path=out/f'{name}-{k}.png'
            Image.fromarray(frames[k]).save(path)
            paths.append(str(path))
        prompt=question+"只按图片判断。首字只写蓝、红、无或疑（没人举手写无，遮挡或看不清写疑）。随后简述证据。"
        text=apply_chat_template(processor,model.config,prompt,num_images=len(paths))
        start=time.monotonic()
        answer=generate(model,processor,text,image=paths,temperature=0,max_tokens=55,verbose=False).text.strip()
        result=dict(name=name,mode=mode,indices=indices,truth=truth,prompt=prompt,answer=answer,
                    correct=answer[:1]==truth[:1].replace("未","疑"),seconds=time.monotonic()-start,peak=peak)
        with (out/"out.jsonl").open("a") as f:print(json.dumps(result,ensure_ascii=False),file=f)
        print(name,mode,result["correct"],answer[:32],flush=True)
        mx.clear_cache()

