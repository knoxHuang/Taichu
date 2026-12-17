from http.server import HTTPServer,BaseHTTPRequestHandler
from pathlib import Path
import json,os,threading,subprocess as sp,time,select,sys,re,uuid
from tiny import sample
top=Path('agent').resolve()
home=top/'codex'
home.mkdir(exist_ok=True)
class S(BaseHTTPRequestHandler):
 def do_POST(self):
  req=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
  (top/'request.json').write_text(json.dumps(req,indent=1))
  print('wire',[(t['type'],t.get('name','')) for t in req.get('tools',[])],flush=True)
  self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
  def event(kind,**kw):
   try:self.wfile.write(('event: '+kind+'\ndata: '+json.dumps(dict(type=kind,**kw))+'\n\n').encode());self.wfile.flush()
   except (BrokenPipeError,ConnectionResetError):pass
  event('response.created',response={'id':'resp_x','status':'in_progress','output':[]})
  payload=None
  offered=next(t['tools'] for t in req['tools'] if t.get('name')=='mcp__review')
  print('to model',offered,flush=True)
  inputs=req['input']
  user=max(i for i,v in enumerate(inputs) if v.get('role')=='user')
  text=inputs[user]['content'][0]['text']
  if 'cancel' in text:time.sleep(1.2)
  if not any(x.get('type')=='function_call_output' for x in inputs[user+1:]):
   catalog=', '.join(t['name']+' ('+t['description']+')' for t in offered)
   reply=sample('Output ONLY a JSON object with keys action, type, value. Format: {"action":"action_name","type":"slider","value":integer}. Available actions: '+catalog+'. '+text+' If there is no matching action, output {"error":"missing"}.')
   print('actual model',repr(reply),flush=True)
   try:
    result=json.loads(re.sub(r'\A```json\s*|\s*```\Z','',reply.strip()))
    if result['action'] in [t['name'] for t in offered] and result['type']=='slider':
     payload=dict(type='function_call',id='fc_'+uuid.uuid4().hex,namespace='mcp__review',name=result['action'],arguments=json.dumps({'value':result['value']}),call_id='call_'+uuid.uuid4().hex)
   except Exception as e:print('malformed',e)
  else:print('tool return',str(inputs[-1])[:220])
  if payload:
   event('response.output_item.added',item=payload,output_index=0)
   event('response.output_item.done',item=payload,output_index=0)
  event('response.completed',response={'id':'resp_x','status':'completed','output':[payload] if payload else []})
srv=HTTPServer(('127.0.0.1',0),S)
threading.Thread(target=srv.serve_forever,daemon=True).start()
(home/'config.toml').write_text(f'''model = "qwen3-local"
model_provider = "probe"
[model_providers.probe]
name = "probe"
base_url = "http://127.0.0.1:{srv.server_port}/v1"
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0
[analytics]
enabled = false
''')
env=dict(PATH=os.environ['PATH'],HOME=str(home),CODEX_HOME=str(home),TMPDIR=str(home),NO_PROXY='127.0.0.1')
p=sp.Popen(['codex','app-server','--stdio'],env=env,cwd=top,stdin=sp.PIPE,stdout=sp.PIPE,stderr=open(top/'err','w'),bufsize=0)
def send(method,params,id=None):
 m=dict(jsonrpc='2.0',method=method,params=params)
 if id:m.update(id=id)
 p.stdin.write((json.dumps(m)+'\n').encode())
def wait(i):
 while select.select([p.stdout],[],[],22)[0]:
  line=p.stdout.readline()
  if not line:break
  e=json.loads(line)
  if 'error' in e: print('ERR',str(e)[:500])
  if i and e.get('id')==i and not e.get('method'):return e['result']
  k=e.get('method','')
  if k=='turn/completed':
   print('terminal',str(e['params']['turn'])[:520]);return
  if k in ('item/started','item/completed','error'):print(k,str(e.get('params'))[:600],flush=True)
  if 'id' in e and k:
   assert k=='mcpServer/elicitation/request'
   m=e['params'];details=m['_meta']
   ok=m['serverName']=='review' and details['tool_name']=='gain' and details['tool_params']=={'value':3}
   print('check',e['id'],details['tool_params'],ok)
   p.stdin.write((json.dumps({'jsonrpc':'2.0','id':e['id'],'result':{'action':'accept' if ok else 'decline','content':{} if ok else None}})+'\n').encode())
 raise RuntimeError('timeout')
try:
 send('initialize',dict(clientInfo=dict(name='review',version='0.1',title='review')),1);wait(1);send('initialized',{})
 cfg={'mcp_servers':{'review':{'command':sys.executable,'args':[str(top/'fake-tools.py')]}}}
 send('thread/start',dict(cwd=str(top),modelProvider='probe',model='qwen3-local',sandbox='read-only',approvalPolicy='on-request',ephemeral=True,config=cfg),2)
 r=wait(2);tid=r['thread']['id'];print(r['modelProvider']);assert r['modelProvider']=='probe'
 send('mcpServerStatus/list',{'threadId':tid,'serverName':'review'},3);print(wait(3)['data'][0]['tools']['gain'])
 def run(q,cancel=False):
  send('turn/start',dict(threadId=tid,input=[{'type':'text','text':q}]),4);turn=wait(4)['turn']
  if cancel:
   time.sleep(0.25);send('turn/interrupt',dict(threadId=tid,turnId=turn['id']),5)
  wait(None)
 run('Make a preview brightness slider set to 3.')
 run('Make a preview brightness slider set to 8.')
 run('Make a preview brightness slider set to 3. cancel',True)
finally:
 p.stdin.close()
 try:p.wait(timeout=4)
 except:p.terminate()
 srv.shutdown()
