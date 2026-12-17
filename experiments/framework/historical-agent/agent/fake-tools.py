import sys,json,os
from pathlib import Path
root=Path(__file__).parent.absolute()
tools=[{'name':o['action'],'description':o['description'],'inputSchema':{'type':'object','properties':{'value':{'type':'integer','minimum':o['min'],'maximum':o['max']}},'required':['value'],'additionalProperties':False}} for o in [json.loads(p.read_text()) for p in sorted((root.parent/'lab/parts').glob('*.json'))]]
for line in sys.stdin:
 m=json.loads(line)
 with open(root/'seen','a') as f:f.write(m['method']+(' '+str(m['params'])[:150] if m['method']=='tools/call' else '')+'\n')
 if 'id' not in m:continue
 result={'initialize':{'protocolVersion':m.get('params',{}).get('protocolVersion','2025-06-18'),'capabilities':{'tools':{}},'serverInfo':{'name':'review','version':'0.1'}},'tools/list':{'tools':tools},'resources/list':{'resources':[]},'resources/templates/list':{'resourceTemplates':[]}}.get(m['method'],{})
 if m['method']=='tools/call':
  q=m['params'];v=q['arguments'].get('value')
  ok=q['name']=='gain' and type(v)==int and 1<=v<=4
  result={'content':[{'type':'text','text':'R='+str(50*v) if ok else 'denied'}],'isError':not ok}
 print(json.dumps({'jsonrpc':'2.0','id':m['id'],'result':result}),flush=True)
