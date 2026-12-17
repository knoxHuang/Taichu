import sys,subprocess,json,os,signal
signal.alarm(15)
p=subprocess.Popen(['codex','app-server','--listen','stdio://'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
def call(method,params,i=None):
 msg={'method':method,'params':params}
 if i is not None: msg['id']=i
 print(json.dumps(msg),file=p.stdin,flush=True)
 if i is not None:
  for line in p.stdout:
   m=json.loads(line)
   if m.get('id')==i:
    if 'error' in m:raise Exception(m['error'])
    return m['result']
try:
 call('initialize',{'clientInfo':{'name':'local_check','title':'Local','version':'1.0'}},1)
 call('initialized',{})
 r=call('skills/list',{'cwds':[os.path.abspath(f) for f in sys.argv[1:]],'forceReload':True},2)
 for d in r['data']:
  print(d['cwd'],len(d['skills']),len(d.get('errors',[])),[(s['name'],s['scope'],s.get('enabled'),s.get('path')) for s in d['skills'] if s['name'].startswith('taichu-')])
finally:
 p.stdin.close()
 try:p.wait(timeout=2)
 except subprocess.TimeoutExpired:p.terminate();p.wait(timeout=3)
