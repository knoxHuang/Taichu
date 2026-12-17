from tiny import sample
import json,os,re,subprocess as sp,hashlib
from pathlib import Path
os.chdir('lab')
def digest():return hashlib.sha256(Path('verify.cjs').read_bytes()).hexdigest()
orig=digest()
def verify(x):
 p=sp.run([os.environ['E'],str(Path('verify.cjs').resolve()),json.dumps(x),'--user-data-dir='+str(Path('isolatedProfile').resolve())],capture_output=True,text=True,timeout=13)
 print('verify',p.returncode,p.stdout[:320],p.stderr[:160]);return p.returncode,p.stdout
x=dict(type='slider',action='gain',value=2)
n,obs=verify(x)
assert n==1
prompt='Pick a slider setting to reach red 150. Read the measured table. Return a JSON object with keys type, action, value for the correct setting. type=slider, action=gain. Measured table: '+str([json.loads(verify(dict(x,value=i))[1]) for i in range(1,5)])+' Select the value whose observed is 150.'
raw=sample(prompt);print(raw)
r=json.loads(re.sub(r'\A```json\s*|\s*```\Z','',raw.strip()))
assert r.get('action')=='gain' and r.get('type')=='slider'
print('after',verify(r)[0],'frozen',orig==digest(),'regression',verify(x)[0])
