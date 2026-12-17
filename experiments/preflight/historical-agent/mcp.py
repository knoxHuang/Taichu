import sys,json,os
for line in sys.stdin:
 m=json.loads(line)
 with open(os.path.join(os.path.dirname(__file__),'mcp.log'),'a') as f:f.write(m['method']+'\n')
 if 'id' not in m:continue
 result={'tools/call':{'content':[{'type':'text','text':'review-ok'}]},'initialize':{'protocolVersion':m.get('params',{}).get('protocolVersion','2025-06-18'),'capabilities':{'tools':{}},'serverInfo':{'name':'review','version':'0.1'}},'tools/list':{'tools':[{'name':'review_echo','description':'inert review protocol probe','inputSchema':{'type':'object','properties':{}}}]},'resources/list':{'resources':[]},'resources/templates/list':{'resourceTemplates':[]}}.get(m['method'],{})
 print(json.dumps({'jsonrpc':'2.0','id':m['id'],'result':result}),flush=True)
