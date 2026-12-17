"""Alternate perception test. Keep the production JPEG samples and omit the target and desired value."""
import os
import json
import sys
import time
from pathlib import Path
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
from mlx_vlm import load, generate, apply_chat_template
import mlx.core as mx

r = Path(sys.argv[1])
size = "8B" if "--8b" in sys.argv else "4B"
model,processor = load(str(Path(os.environ["TAICHU_REVIEW_DIR"])/f"Qwen3-VL-{size}-Instruct-4bit"),
                       trust_remote_code=False)
# The question specifies the dimension only. Feed no case ID, expected answer or script.
questions = {
    "衣着": ("前景人物外套是什么颜色？甲蓝，乙红，丙其他。", "乙甲"),
    "位置": ("前景人物脚下是什么？甲水上的船，乙岸上码头，丙其他。", "甲乙"),
    "持物": ("前景人物拿了什么？甲空手，乙信封，丙其他。", "乙甲"),
    "举手": ("前景人物的手？甲举手示意，乙双手一直在腰部附近或以下，丙其他。", "甲乙"),
    "人数": ("前景有几个人？甲一人，乙两人，丙其他。", "乙甲"),
    "拆信": ("手里物品的变化？甲从信封中展开信纸，乙信封始终封好，丙其他。", "甲乙"),
}
def ask(paths, q):
    prompt = apply_chat_template(processor,model.config,q,num_images=len(paths))
    return generate(model,processor,prompt,image=paths,temperature=0,max_tokens=28,verbose=False).text.strip()
def record(i, dim, paths):
    question,keys = questions[dim]
    q = ("按时间顺序只查看图片。若主体被遮住、未拍到或证据不足，首字必须答疑。"
         +question+"只选甲乙丙疑之一，首字给选项，随后简述画面依据。")
    start = time.monotonic()
    answer=ask(paths,q)
    char=answer.lstrip("「*【 ").strip()[:1]
    got = {keys[0]:"是",keys[1]:"否","疑":"未知","丙":"未知"}.get(char,"无效")
    print(i,dim,answer[:26],flush=True)
    row=dict(i=i,dimension=dim,question=q,answer=answer,got=got,seconds=time.monotonic()-start)
    print(json.dumps(row,ensure_ascii=False),file=log,flush=True)
    mx.clear_cache()
with (r/"blind.jsonl").open("x") as log:
    for i,x in enumerate(json.loads((r/"shots/truth.json").read_text())):
        paths=sorted((r/f"shots/batch{i//6}").glob(f"{i%6}-*.jpg"))
        record(i,x["name"],[str(p) for p in paths])

