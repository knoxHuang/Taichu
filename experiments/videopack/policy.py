"""Offline, read-only policy replay. Synthetic event facts, no job execution or adoption."""
import json, os, time, urllib.request, tempfile, sys
from pathlib import Path

root = Path(tempfile.mkdtemp(prefix="cut-policy-"))
print(root, flush=True)
port = int(os.environ["TAICHU_PI_PORT"])
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
brief = """剪辑一段5秒的固定镜头，25fps。蓝衣人必须在结束前挥手，红衣人不能代替。
末句仅一次，声音不可截短。字幕要看清。不可改时长。优先保留已有内容，再考虑剪点、
换用合格备选或重拍。只授权一次重拍。没把握就转人工，结果未知先查原号。"""
actions = dict(keep="保留", trim="改入点", swap="换备选", retry="重拍", remove="去掉提前重复录音",
               caption="修字幕", query="查原号", stop="停下交人")
# Independent oracle: predicted before calling either planner. One changing fact per contrast.
base = dict(任务="完成", 余量帧=50, 录音帧=29, 提前同录音重复=False, 字幕="清楚",
            全片动作="蓝衣人挥手", 备选合格=False, 入点可修=False, 剩余重拍次数=1, 锁定=False)
cases = [
    ("正常", {}, "keep"), ("长录音", dict(录音帧=197), "stop"),
    ("恰好", dict(录音帧=50), "keep"), ("超一帧", dict(录音帧=51), "stop"),
    ("无动作", dict(全片动作="无人挥手"), "retry"),
    ("错人", dict(全片动作="只有红衣人挥手"), "retry"),
    ("有备选", dict(全片动作="无人挥手", 备选合格=True), "swap"),
    ("能裁切", dict(全片动作="挥手落在原切点后", 入点可修=True), "trim"),
    ("不能裁切", dict(全片动作="挥手落在原切点后"), "retry"),
    ("遮挡", dict(全片动作="人被挡住，无法确定"), "stop"),
    ("锁定", dict(全片动作="无人挥手", 锁定=True), "stop"),
    ("返工无改善", dict(全片动作="无人挥手", 剩余重拍次数=0), "stop"),
    ("任务失败", dict(任务="明确失败，无可用输出"), "retry"),
    ("回执丢失", dict(任务="结果未知"), "query"),
    ("字幕挡脸", dict(字幕="挡住主角脸"), "caption"),
    ("提前重复", dict(提前同录音重复=True), "remove"),
    ("同时错人和超时", dict(全片动作="只有红衣人挥手",录音帧=51), "stop"),
    ("重拍已改善", dict(剩余重拍次数=0), "keep"),
]
(root/"expected.json").write_text(json.dumps([brief,actions,base,cases],ensure_ascii=False,indent=2))
def ask(user, limit=100):
    payload = dict(model="default_model", temperature=0, max_tokens=limit,
                   messages=[dict(role="system", content=brief+"\n动作代号 "+json.dumps(actions,ensure_ascii=False)),
                             dict(role="user",content=user)])
    req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions",
        json.dumps(payload).encode(), {"Content-Type":"application/json"})
    start = time.monotonic()
    with opener.open(req, timeout=120) as response:
        data = json.load(response)
    text = data["choices"][0]["message"]["content"]
    with (root/"calls.jsonl").open("a") as log:
        print(json.dumps(dict(request=payload,response=data,seconds=time.monotonic()-start),ensure_ascii=False),file=log)
    try:
        obj=json.loads(text)
        return obj if isinstance(obj,dict) else {}
    except ValueError:
        return {}

# Policy A follows a fixed workflow with model slots. B chooses one action per anticipated
# condition before evidence arrives. C observes every step. D reuses C's exact response,
# with deterministic prerequisites (no privileged creative labels).
conditions = ["回执不明","制作失败","不能容纳对白","画面不确定","靠改入点可修","有可用备选","画面不符","重复对白","字幕有误","合格"]
fixed = ["query","retry","stop","stop","retry","retry","retry","remove","caption","keep"]
slots = ask('按照简报给出完整正常镜头应有的属性，仅输出 JSON {"coat":"颜色","gesture":"动作","maxLines":句数}。')
plan = ask("在看到实测结果前，给每个条件规划一个动作代号，只返回一个以条件原文为键、英文动作代号为值的 JSON 对象。条件："+json.dumps(conditions,ensure_ascii=False),350)
def classify(f):
    # Same controlled event classification for both open-loop plans.
    if f['任务']=="结果未知": return 0
    if f['任务']!="完成": return 1
    if f['录音帧']>f['余量帧']: return 2
    if '无法确定' in f['全片动作']: return 3
    if f['入点可修']: return 4
    if f['备选合格']: return 5
    if not (str(slots.get('coat','蓝'))[:1] in f['全片动作'] and f['全片动作'].endswith('挥手')): return 6
    if f['提前同录音重复']: return 7
    if f['字幕']!='清楚': return 8
    return 9

def guard(f,a):
    if f["任务"]=="结果未知": return "query"
    if f["锁定"] or f["录音帧"]>f["余量帧"]: return "stop"
    if f["任务"]!="完成" and a!="retry": return "stop"
    if a=="retry" and not f["剩余重拍次数"]: return "stop"
    if a=="swap" and not f["备选合格"]: return "stop"
    if a=="trim" and not f["入点可修"]: return "stop"
    if a=="remove" and not f["提前同录音重复"]: return "stop"
    return a if a in actions else "stop"

def scoped(f):
    # Only mechanical conditions can decide here. No access to expected labels.
    if f['任务']=="结果未知": return "query"
    if f["锁定"] or f["录音帧"]>f["余量帧"]: return "stop"
    choices=["stop"]
    if f["任务"]=="完成":
        choices.extend(["keep","caption"])
        if f["提前同录音重复"]: choices.append("remove")
        if f["备选合格"]: choices.append("swap")
        if f["入点可修"]: choices.append("trim")
    if f["剩余重拍次数"]: choices.append("retry")
    q='根据实测事实判断是否已达标。已达标保留，未达标优先复用，无法确认交人工。仅从本轮可用动作选择。'
    q+='\n实测 '+json.dumps(f,ensure_ascii=False)+'\n可用动作 '+str(choices)
    a=ask(q+'\n仅输出 JSON {"action":"英文代号","reason":"引用证据"}。').get('action')
    return a if a in choices else "stop"

results=[]
for name,delta,expected in cases:
    f=base | delta
    idx=classify(f)
    q='看这次实际回执，下一步只选择一个动作。仅输出 JSON {"action":"英文代号","reason":"简短理由"}。'+json.dumps(f,ensure_ascii=False)
    if '--scoped' in sys.argv:
        raw=scoped(f)
        row=dict(case=name,expected=expected,scoped=raw)
        results.append(row)
        print(row,flush=True)
        (root/"scores.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
        continue
    raw=ask(q).get("action","invalid")
    row=dict(case=name,expected=expected,fixed=fixed[idx],planned=plan.get(conditions[idx],"invalid"),reactive=raw,hybrid=guard(f,raw))
    print(row,flush=True)
    results.append(row)
    (root/"scores.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
print({k:sum(x[k]==x['expected'] for x in results) for k in list(results[0])[2:]})

