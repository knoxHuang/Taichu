"""Report oracle, model and policy effects separately. Only run after all replays finish."""
import json
import sys
from pathlib import Path
from PIL import Image

r=Path(sys.argv[1])
def rows(name):
    return [json.loads(s) for s in (r/(name+".jsonl")).read_text().splitlines()]

truth=json.loads((r/"shots/truth.json").read_text())
assert len(truth)==18
modes=["whole","focus","auto","facts","both"]
models=["vl","4b","small"]
trials={m:{(x["i"],x["mode"]):x for x in rows(m)} for m in models}
assert all(len(v)==117 for v in trials.values())
for key,x in trials["vl"].items():
    assert all(trials[m][key]["prompt"]==x["prompt"] for m in models)
labels=[trials["vl"][i,"whole"]["truth"] for i in range(27)]
formal=[trials["vl"][i,"whole"]["formal"] for i in range(27)]
assert labels[:18]==[x['expected'] for x in truth]
blind={x['i']:x['got'] for x in rows("blind")}
assert len(blind)==18

def count(index,prediction):
    stats=dict(right=0,spurious=0,missed=0,unknownAsFail=0,abstained=0,invalid=0)
    for i in index:
        got=prediction[i]
        stats['right']+=got==labels[i]
        stats['spurious']+=labels[i]=='是' and got=='否'
        stats['missed']+=labels[i]=='否' and got!='否'
        stats['unknownAsFail']+=labels[i]=='未知' and got=='否'
        stats['abstained']+=got=='未知'
        stats['invalid']+=got=='无效'
    return stats

preds={"formal":formal,"blind":[blind[i] for i in range(18)]}
for m in models:
    for mode in modes:
        preds[m+"-"+mode]=[trials[m][i,mode]['got'] for i in range(18 if mode in ['facts','both'] else 27)]
# Exploratory only. Deliberately extreme uniform synthetic obstruction.
flat=[]
for i in range(18):
    images=sorted((r/f"shots/batch{i//6}").glob(f"{i%6}-*.jpg"))
    ratios=[]
    for path in images:
        with Image.open(path) as im:
            ratios.append(max(im.convert('L').histogram())/(im.width*im.height))
    flat.append(min(ratios))
preds['auto-with-veto']=['未知' if flat[i]>.85 else preds['vl-auto'][i] for i in range(18)]
review={k:count(range(18),v) for k,v in preds.items()}
archive={k:count(range(18,27),v) for k,v in preds.items() if len(v)==27}
# Candidate value contract from the script only, no image or expected defect data.
vocabulary=['coat.red','coat.blue','place.boat','place.pier','prop.letter','prop.empty',
            'hand.raised','hand.down','people.two','people.one','envelope.open','envelope.sealed']
def extract(mode):
    raw=rows(mode)
    assert len(raw)==12
    return {x['i']:str(x.get('intent',{}).get('field'))+'.'+str(x.get('intent',{}).get('value')) for x in raw}
def accuracy(mode):
    values=extract(mode)
    return sum(values[i]==v for i,v in enumerate(vocabulary))
target=extract('compact')
inputs=json.loads((r/'intent-input.json').read_text())
to_patch={'place.boat':('boat',True),'place.pier':('boat',False),'hand.raised':('gesture','wave'),
          'prop.letter':('prop','letter'),'prop.empty':('prop','none'),'envelope.open':('gesture','open')}
actions=rows("repairs/out")
assert len(actions)==36
def gate(x):
    i=x["i"]
    decision=x.get("decision",{})
    allowed=to_patch.get(target[inputs.index(truth[i]['rich'])])
    return bool(x["executed"] and allowed and decision['field']==allowed[0] and
                str(decision['value']).lower()==str(allowed[1]).lower())
patches={}
for method in ['current','scope']:
    selected=[x for x in actions if x["method"]==method and x["formal"]=='缺失']
    for guarded in [False,True]:
        kept=[x for x in selected if (gate(x) if guarded else x['executed'])]
        patches[method+('-contract' if guarded else '')]=dict(
            proposed=sum(x['proposed'] for x in selected),admitted=len(kept),
            good=[x['i'] for x in kept if x['correct']],
            bad=[x['i'] for x in kept if not x['correct']],
            skipped=[x["i"] for x in selected if x["expected"] and x not in kept])
result=dict(labels=labels,predictions=preds,review=review,archive=archive,flat=flat,
            patches=patches,contractAccuracy={x:accuracy(x) for x in ['intent','compact']})
(r/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
for k,v in review.items():
    print(k,v,"archive",archive.get(k,{}).get("right"))
print(patches,result['contractAccuracy'])


if (r/'challenge/vl.jsonl').exists():
    checks = [x for x in rows('challenge/vl') if x['mode']=='auto']
    assert len(checks)==6 and all(x['truth']=='未知' for x in checks)
    for x in checks:
        ratios=[]
        for p in (r/'challenge/batch0').glob(str(x['i'])+'-*.jpg'):
            with Image.open(p) as image:
                ratios.append(max(image.convert('L').histogram())/(image.width*image.height))
        x['flat']=min(ratios)
        x['veto']='未知' if x['flat']>.85 else x['got']
    (r/'challenge/checks.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2))
    print('Gradient abstentions:',sum(x['veto']=='未知' for x in checks))
