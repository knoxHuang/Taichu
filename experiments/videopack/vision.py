"""Compare blind evidence and a leading question for a fixed set of local shots."""
import argparse
import json
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
from mlx_vlm import load, generate, apply_chat_template

p = argparse.ArgumentParser()
p.add_argument("file",type=Path)
p.add_argument("start",type=int)
p.add_argument("length",type=int)
p.add_argument("expect")
p.add_argument('--samples',type=int,choices=range(3,10),default=3)
args = p.parse_args()
root = Path(os.environ.get("TAICHU_REVIEW_DIR",Path.home()/".taichu/video-local/review"))
model,processor = load(str(root/"Qwen3-VL-4B-Instruct-4bit"),trust_remote_code=False)
with TemporaryDirectory() as path:
    imgs=[]
    for i in [args.start+round((args.length-1)*k/(args.samples-1)) for k in range(args.samples)]:
        file=str(Path(path)/f"{i}.jpg")
        run(["ffmpeg","-v","error","-protocol_whitelist","file","-ss",str(i/25),"-i",str(args.file.resolve()),"-frames:v","1","-vf","scale=640:640:force_original_aspect_ratio=decrease",file],check=True)
        imgs.append(file)
    for prompt in [f"这些按时间排序的{len(imgs)}帧来自同一镜头。用60字以内客观描述能看到的主体、动作与物体变化。看不清说未知，不猜故事。", f"这{len(imgs)}帧画面是否呈现以下动作？仅依据图像简述证据，给出是、否或未知。目标："+args.expect]:
        text=apply_chat_template(processor,model.config,prompt,num_images=len(imgs))
        answer=generate(model,processor,text,image=imgs,temperature=0,max_tokens=135,verbose=False)
        print(json.dumps(dict(prompt=prompt,answer=answer.text),ensure_ascii=False),flush=True)
