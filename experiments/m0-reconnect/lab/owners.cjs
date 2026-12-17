const fs=require('node:fs'),{spawn}=require('node:child_process'),net=require('node:net'),assert=require('node:assert/strict'),rl=require('node:readline');
const root=fs.mkdtempSync('/tmp/tc-lock-');
fs.symlinkSync(root,root+'/alias');fs.writeFileSync(root+'/source','lock');
const all=new Set();
function candidate(cwd){
 const p=spawn('python3',[__dirname+'/lock.py',process.execPath,__dirname+'/core.cjs'],{cwd,stdio:['ignore','ignore','inherit','ipc']});
 all.add(p);
 p.done=new Promise(resolve=>p.once('exit',(code,signal)=>{all.delete(p);resolve({code,signal})}));
 return Promise.race([p.done,new Promise(resolve=>p.on('message',x=>resolve({p,...x})))])
}
const query=x=>new Promise((ok,err)=>{
 const s=net.connect(root+'/writer.sock');
 s.on('error',err);s.write(JSON.stringify({i:1,x})+'\n');
 rl.createInterface({input:s}).once('line',line=>{s.end();ok(JSON.parse(line))})
});
async function run(){
 for(let i=0;i<4;i++){
  const stale=fs.existsSync(root+'/writer.sock');
  const pair=await Promise.all([candidate(root),candidate(root+'/alias')]);
  const win=pair.filter(r=>r.kind==='ready');assert.equal(win.length,1);
  assert.equal(pair.filter(r=>r.code===73).length,1);
  const {pid,p,epoch}=win[0];assert.equal(p.pid,pid);
  const state=(await query({op:'snap'})).reset;
  assert.equal(state.pid,pid);assert.equal(state.w,i);
  assert.equal((await candidate(root)).code,73);
  const save=await query({op:'edit',id:'save'+i,target:'draft',base:i});
  assert.equal(save.w,i+1);
  assert.equal((await query({op:'snap'})).reset.pid,pid);
  console.log(JSON.stringify({round:i+1,stale,pid,epoch,other:73,late:73,w:save.w}));
  p.kill('SIGKILL');await p.done
 }
}
const t=setTimeout(()=>{for(const p of all)p.kill('SIGKILL');process.exit(2)},15000);
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{clearTimeout(t);for(const p of all)p.kill('SIGKILL')});
