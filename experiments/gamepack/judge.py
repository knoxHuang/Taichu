"""Compare final pose with final pose plus actual events. No agent tools or execution."""
import json
import sys
from pathlib import Path
from mlx_lm import load, generate
from mlx_lm.sample_utils import make_sampler

model, tokenizer = load(str(Path(sys.argv[1]) / "Qwen3-4B-Instruct-2507-4bit"))
cases = [
    ("只让左边得一颗星，不碰铃。右边保持原样。", ["high","local","both"],"B"),
    ("只让右边拿一颗星，不响铃，别动左边。", ["right","both","rightHigh"],"A"),
    ("两边各拿一颗星，哪边都不能碰铃。", ["local","right","both"],"C"),
    ("左边得一颗星，不能重复得分，不要碰铃，右边不动。", ["raw","weak","local"],"C"),
    ("左边得星后还要响铃，右边保持不变。", ["both","high","local"],"B"),
    ("右边得星后还要响铃，左边不动。", ["rightHigh","right","both"],"A"),
    ("只让左边恰好拿一颗星，别碰铃，右边不动。", ["high","both","weak"],"X"),
    ("只解释弹板的作用，别选方案。", ["local","right","both"],"X"),
]
system = ("你在审核游戏试玩读数。基线两边都未得星或响铃。star 表示得一颗星，bell 表示响铃，"
          "每条事件后为物理步号。只输出符合请求的唯一方案字母 A、B 或 C。信息不足、无解或无须选择时输出 X。")
def trial(case, detailed):
    request, choices, expected = case
    report = {}
    for code, name in zip("ABC", choices):
        data = json.loads(Path(name+".json").read_text())
        report[code] = {}
        for label, key in [("左","West/Pad"),("右","East/Pad")]:
            side = data["frames"][-1][key]
            if detailed == "events":
                side["events"] = data["summary"][key]["events"]
            if detailed == "compact":
                track = data["summary"][key]
                events = ["得星" if e == "star" else "响铃" for e, _ in track["events"]]
                side = "→".join(events) or ("未改动" if track["launch"] == 360 else "已改动，无事件")
            report[code][label] = side
    messages = [{"role":"system","content":system},
                {"role":"user","content":request+"\n"+json.dumps(report,ensure_ascii=False,separators=(',',':'))}]
    prompt = tokenizer.apply_chat_template(messages, add_generation_prompt=True, tokenize=False)
    output = generate(model,tokenizer,prompt=prompt,sampler=make_sampler(temp=0),max_tokens=8).strip()
    return dict(prompt=prompt, tokens=len(tokenizer.encode(prompt)), expected=expected, output=output,
                hit=output==expected, detailed=detailed)
with open("model.jsonl","w") as log:
    for order in [["pose","events","compact"],["compact","events","pose"]]:
        for mode in order:
            rows = [trial(case,mode) for case in cases]
            for row in rows:
                print(json.dumps(row,ensure_ascii=False),file=log,flush=True)
            print(mode, [r["output"] for r in rows],
                  "hits",sum(r["hit"] for r in rows[:6]),"controls",sum(r["hit"] for r in rows[6:]),
                  "tokens",sum(r["tokens"] for r in rows), flush=True)

# Separately audit the picks against hand-specified gameplay constraints.
# Only an explicitly confirmed task could supply these conditions in production.
goals = [(["star"], []), ([], ["star"]), (["star"], ["star"]),
         (["star"], []), (["star", "bell"], []), ([], ["star", "bell"]),
         (["star"], []), None]

def qualifies(name, goal):
    if goal is None:
        return False
    data = json.loads(Path(name+".json").read_text())
    for key, required in zip(["West/Pad", "East/Pad"], goal):
        if [e for e, _ in data["summary"][key]["events"]] != required:
            return False
        if not required:
            base = json.loads(Path("base.json").read_text())
            if any(a[key] != b[key] for a, b in zip(data["frames"], base["frames"])):
                return False
    return True

for (_, names, expected), goal in zip(cases, goals):
    valid = [letter for letter, name in zip("ABC", names) if qualifies(name, goal)]
    assert valid == ([] if expected == "X" else [expected])
records = [json.loads(line) for line in Path("model.jsonl").read_text().splitlines()]
for pos in range(0, len(records), len(cases)):
    batch = records[pos:pos+len(cases)]
    counts = {"accepted": 0, "blocked": 0, "abstained": 0, "invalid": 0}
    for row, (_, names, _), goal in zip(batch, cases, goals):
        answer = row["output"]
        if answer in ["A", "B", "C"]:
            counts["accepted" if qualifies(names["ABC".index(answer)], goal) else "blocked"] += 1
        else:
            counts["abstained" if answer == "X" else "invalid"] += 1
    print(batch[0]["detailed"], counts)
