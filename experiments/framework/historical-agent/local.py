from tiny import sample
import json,glob,re
from pathlib import Path
tools=[json.load(open(f)) for f in sorted(glob.glob('lab/parts/*.json'))]
catalog=', '.join('%s (%s, %d-%d)'%(t['action'],t['description'],t['min'],t['max']) for t in tools)
def parse(s):return json.loads(re.sub(r'\A```json\s*|\s*```\Z','',s.strip()))
def judge(r,a,n):
 if a is None:return r=={'error':'missing'}
 return r==dict(type='slider',action=a,value=n) and type(r['value'])==int
for q,a,n in [('preview brightness','gain',3),('gzip compression','pack',6),('sound volume',None,3)]:
 text='Output ONLY a JSON object with keys action, type, value. Format: {"action":"action_name","type":"slider","value":integer}. Available actions: '+catalog+'. Make a '+q+' slider set to '+str(n)+'. If there is no matching action, output {"error":"missing"}.'
 for i in range(2):
  raw=sample(text)
  try:r=parse(raw)
  except:r=None
  ok=judge(r,a,n)
  print(q,i,repr(raw),ok,flush=True)
  if ok:
   if a=='gain':Path('generated.json').write_text(json.dumps(r))
   break
  text+='\nIndependent test rejected: '+raw+'. Expected '+(q+' using an action from the list, name must be one of: '+', '.join(t['action'] for t in tools) if a else 'no tool for sound volume, return missing')+'. Reply again with JSON only.'
