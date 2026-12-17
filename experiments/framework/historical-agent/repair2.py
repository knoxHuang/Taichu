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
prompt='Fix this JSON slider. Output the corrected JSON only. '+json.dumps(x)+' The available choices of value to red are 1=50, 2=100, 3=150, 4=200. Independent test: '+obs+' Change value only to reach the goal, keeping keys unchanged.'
raw=sample(prompt);print(raw)
r=json.loads(re.sub(r'\A```json\s*|\s*```\Z','',raw.strip()))
assert r.get('action')=='gain' and r.get('type')=='slider'
print('after',verify(r)[0],'frozen',orig==digest(),'regression',verify(x)[0])
