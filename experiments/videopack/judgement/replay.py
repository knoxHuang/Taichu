"""Same stored blind descriptions, crossed target/observation/model ablations. No media writes."""
import argparse
import json
import os
import re
import time
from pathlib import Path

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
p = argparse.ArgumentParser()
p.add_argument("root", type=Path)
p.add_argument("archive", type=Path)
p.add_argument("model", choices=["vl", "4b", "small"])
p.add_argument("--challenge",action="store_true")
a = p.parse_args()
root = a.root
read = lambda f: json.loads(f.read_text())
fixtures=root/("challenge" if a.challenge else "shots")
labels = read(fixtures/"truth.json")
assert len(labels) == (6 if a.challenge else 18)
# Hand-specified visible criteria for the historical clips, scored separately.
wind = read(a.archive/"核验/candidate.json")["output"]["audits"][0]["samples"]
boat = read(a.archive/"核验/recheck3/candidate.json")["output"]["audits"]
lost = read(a.archive/"核验/story3/candidate.json")["output"]["audits"][-1]
historical = [
    (wind[0], "人物手持信封", "是"),
    (wind[1], "人物迈步移动", "是"),
    (wind[2], "人物有清楚的转身动作", "否"),
    (wind[3], "信封从封好变成打开，信纸露出", "是"),
    (wind[4], "人物手里拿着已经展开的信纸", "是"),
    (wind[5], "出现字幕‘我还是想去看极光’", "是"),
    (boat[0]["samples"][3], "白衣人物在船上挥手", "否"),
    (boat[1]["samples"][3], "白衣人物在船上挥手", "是"),
    (lost["samples"][3], "信封从封好变成打开，信纸露出", "否"),
]
prefix = re.search(r'check=ask\("([^"]+)"\+json.dumps', (
    Path(__file__).resolve().parents[3]/"src/core/packs/videopack/review.ts").read_text())[1]
priority = ("只判断核心可见事件。把光影、情绪、声音、镜头语言、时码和细微动作视为附加要求，"
            "不要因未提及这些而判失败。数量、衣色、持物、位置或主要动作有直接反证才答否。"
            "遮挡或核心事件证据不足答未知，否则已满足答是。首字为是、否或未知，给依据。")
if a.model == "vl":
    from mlx_vlm import load, generate, apply_chat_template
    path = Path(os.environ["TAICHU_REVIEW_DIR"])/"Qwen3-VL-4B-Instruct-4bit"
    model, processor = load(str(path), trust_remote_code=False)
    def reply(prompt):
        text = apply_chat_template(processor, model.config, prompt, num_images=0)
        return generate(model, processor, text, image=None, temperature=0, max_tokens=12, verbose=False).text
else:
    from mlx_lm import load, generate
    from mlx_lm.sample_utils import make_sampler
    path = Path(os.environ["AI"])/("Qwen3-4B-Instruct-2507-4bit" if a.model=="4b" else "Qwen3-0.6B-4bit")
    model, tok = load(str(path))
    def reply(prompt):
        text = tok.apply_chat_template([dict(role="user", content=prompt)], tokenize=False,
                                       add_generation_prompt=True, enable_thinking=False)
        return generate(model, tok, text, sampler=make_sampler(temp=0), max_tokens=12, verbose=False)
def score(i, sample, core, truth, oracle=None):
    formal = {"缺失":"否","符合":"是","存疑":"未知"}[sample["verdict"]]
    jobs = [("whole",prefix,sample["observed"],sample["target"]),
            ("focus",prefix,sample["observed"],core),
            ("auto",priority,sample["observed"],sample["target"])]
    if oracle:
        jobs.extend([("facts",prefix,oracle,sample["target"]),("both",prefix,oracle,core)])
    for mode, instruction, obs, target in jobs[::1 if i%2==0 else -1]:
        prompt = instruction + json.dumps({"独立观察":obs,"目标":target},ensure_ascii=False)
        start = time.monotonic()
        answer = reply(prompt).strip()
        word = answer.lstrip("「【* ").strip()
        got = "未知" if word.startswith("未知") else word[0] if word and word[0] in "是否" else "无效"
        row = dict(i=i,model=path.name,mode=mode,truth=truth,formal=formal,
                   prompt=prompt,answer=answer,got=got,seconds=time.monotonic()-start)
        print(json.dumps(row,ensure_ascii=False),file=log,flush=True)
    print(a.model, i, flush=True)
with ((fixtures if a.challenge else root)/(a.model+".jsonl")).open("x") as log:
    for i,(sample,core,truth) in enumerate([] if a.challenge else historical,18):
        score(i,sample,core,truth)
    for j in range(len(labels)//6):
        file=fixtures/f"batch{j}/real.json"
        while not file.exists():
            time.sleep(2)
        for n,sample in enumerate(read(file)["output"]):
            i=6*j+n
            x=labels[i]
            assert x["rich"]==sample["target"]
            score(i,sample,x["core"],x["expected"],x["oracle"])

