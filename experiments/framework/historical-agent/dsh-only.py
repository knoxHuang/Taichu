import sys
import subprocess as sp,os,json,select,time
for name,args,par in [('codex',['codex','app-server','--stdio'],{'clientInfo':{'name':'review','title':'Review','version':'0.1'}}),('dsh',['/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh','--profile','acp'],{'protocolVersion':1,'clientCapabilities':{},'clientInfo':{'name':'review','version':'0.1'}})]:
 if name!='dsh':continue
 env={k:os.environ[k] for k in ['LANG','PATH','TMPDIR'] if k in os.environ}
 home=os.path.abspath('home3/'+name)
 os.makedirs(home,exist_ok=True)
 env.update(HOME=home,CODEX_HOME=home,DSH_HOME=home,XDG_CONFIG_HOME=home,XDG_DATA_HOME=home,TMPDIR=home)
 p=sp.Popen(args,stdin=sp.PIPE,stdout=sp.PIPE,stderr=open(name+'.err','w'),env=env)
 def msg(method,params,id=None):
  m=dict(jsonrpc='2.0',method=method,params=params)
  if id:m.update(id=id)
  p.stdin.write((json.dumps(m)+'\n').encode());p.stdin.flush()
  if not id:return
  for j in range(10):
   if not select.select([p.stdout],[],[],10)[0]:print('timeout');return
   l=p.stdout.readline()
   if not l:return
   r=json.loads(l)
   if r.get('id')==id:
    print(name,method,str(r)[:1300]);return r
 if msg('initialize',par,1):
  if name=='codex':
   msg('initialized',{})
   cfg={'mcp_servers':{'review':{'command':sys.executable,'args':[os.path.abspath('agent/fake-tools.py')]}}}
   rr=msg('thread/start',{'cwd':os.getcwd(),'sandbox':'read-only','approvalPolicy':'never','ephemeral':True,'config':cfg},3)
   tid=rr['result']['thread']['id']
   msg('mcpServerStatus/list',{'threadId':tid,'serverName':'review'},4)
   msg('mcpServer/tool/call',{'threadId':tid,'server':'review','tool':'review_echo','arguments':{}},5)
   msg('turn/interrupt',{'threadId':'00000000-0000-0000-0000-000000000000','turnId':'missing'},2)
  else:
   rr=msg('session/new',{'cwd':os.getcwd(),'mcpServers':[{'name':'review','command':sys.executable,'args':[os.path.abspath('agent/fake-tools.py')],'env':[]}]},3)
   if rr and 'result' in rr:msg('session/close',{'sessionId':rr['result']['sessionId']},4)
   msg('session/cancel' ,{'sessionId':'missing'});msg('session/list',{},2)
 p.stdin.close()
 try:p.wait(timeout=4)
 except: p.terminate()
 print(name,p.poll())
 if os.path.exists('mcp.log'):os.rename('mcp.log',name+'.mcp')
