const fs=require('node:fs'),path=require('node:path'),{spawn,fork,spawnSync}=require('node:child_process');
const assert=require('node:assert/strict'),crypto=require('node:crypto'),z=require('node:zlib'),rl=require('node:readline');
const electron=process.env.ELECTRON;if(!electron)throw Error('set ELECTRON to the Electron executable');
const root=fs.mkdtempSync('/tmp/tc-m0-'),env={...process.env,ENDPOINT:root+'/writer.sock'};
delete env.ELECTRON_RUN_AS_NODE;delete env.FAULT;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const source=Buffer.from('abcdef'.repeat(2048));
const live=new Set(),cases=[];
const record=(type,x)=>fs.appendFileSync(root+'/trace.jsonl',JSON.stringify({t:Date.now(),type,x})+'\n');
const mark=(name,result)=>{cases.push(name);console.log(name,JSON.stringify(result));record('CHECK',{name,result})};
const read=f=>fs.readFileSync(root+'/'+f);
const db=()=>JSON.parse(read('workspace.json'));
const starts=()=>read('starts').toString().trim().split('\n').map(s=>+s.split(' ')[0]);
const outputs=()=>fs.readdirSync(root+'/published').sort();
let core,cli,desk;
function watch(p,role){
 live.add(p);p.role=role;p.q=[];p.waiters=[];
 p.stderr?.on('data',b=>record(role+' stderr',String(b)));
 p.done=new Promise(ok=>p.on('exit',(code,signal)=>{live.delete(p);record(role+' exit',{code,signal});ok({code,signal})}));
 p.recv=m=>{
  record(role,m);
  const idx=p.waiters.findIndex(w=>w.test(m));
  if(idx>=0)p.waiters.splice(idx,1)[0].ok(m);else p.q.push(m)
 };
 p.wait=test=>{
  const idx=p.q.findIndex(test);
  if(idx>=0)return Promise.resolve(p.q.splice(idx,1)[0]);
  return new Promise((ok,fail)=>{
   const t=setTimeout(()=>fail(Error('timeout '+role+' '+test+' pending '+JSON.stringify(p.q).slice(0,500))),8000);
   p.waiters.push({test,ok:m=>{clearTimeout(t);ok(m)}})
  })
 };
 return p;
}
function launch(cwd=root,fault=''){
 const p=watch(fork(__dirname+'/core.cjs',[],{cwd,env:{...env,FAULT:fault},silent:true}),'core');
 p.on('message',p.recv);return p;
}
async function boot(fault=''){
 if(core){
  assert(!live.has(core));
  if(fs.existsSync(env.ENDPOINT))fs.unlinkSync(env.ENDPOINT);
 }
 core=launch(root,fault);
 return core.wait(m=>m.kind==='ready');
}
async function inject(op,params={}){
 record('driver',{op,...params});core.send({op,...params});return (await core.wait(m=>m.kind==='ack')).value
}
async function client(role){
 const p=watch(spawn(role==='desk'?electron:process.execPath,[__dirname+'/client.cjs'],{cwd:root,env,stdio:'pipe'}),role);
 rl.createInterface({input:p.stdout}).on('line',l=>{if(l.startsWith('LAB '))p.recv(JSON.parse(l.slice(4)));else record('other',l)});
 let serial=0;
 const call=async(op,params={})=>{
  const i=++serial,x={op,...params};record(role+' request',{i,x});
  p.stdin.write(JSON.stringify({i,x})+'\n');
  const ans=await p.wait(f=>f.i===i);
  if(ans.error)throw Error(ans.error);return ans.r
 };
 call.process=p;call.info=await p.wait(f=>f.ready);await call('connect');return call;
}
const cursor=async c=>{const {epoch,w}= (await c('read')).m;return {epoch,w}};
async function barrier(c){
 const b=await c('barrier');const v=await c('read');
 assert.equal(b.pid,core.pid);assert.equal(v.m.epoch,b.epoch);assert.equal(v.m.w,b.w);assert.deepEqual(v.m.state,db().state);return v
}
const edit=(c,id,base,target=id,label=id)=>c('edit',{id,base,target,label});
const sync=async c=>c('sync',await cursor(c));
async function crash(point,action){
 await inject('arm',{point});
 const result=await action();assert.equal(result.lost,true);assert.equal((await core.done).signal,'SIGKILL');
}
async function reboot(fault=''){
 await boot(fault);await cli('connect');await desk('connect');
 const r=await sync(desk);assert.equal(r.reason,'epoch');await cli('snap');await sync(cli);
 assert.deepEqual((await barrier(cli)).m,(await barrier(desk)).m)
}
const begin=(c,id,from,level=9,mode='fast')=>c('begin',{id,from,level,mode});
const cancel=(c,id,attempt)=>c('cancel',{id,attempt});
async function ready(attempt){
 await core.wait(m=>m.kind==='worker'&&m.attempt===attempt&&m.msg==='ready');
 const exit=await core.wait(m=>m.kind==='exit'&&m.attempt===attempt);assert.equal(exit.code,0);
}
const publish=attempt=>inject('publish',{attempt});
async function extra(fault){
 const compare=process.argv[3]==='bad';
 const f=compare?fault:'';
 await boot(f); cli=await client('cli');desk=await client('desk');
 for(const c of [cli,desk]){await c('snap');await sync(c)}
 if(fault==='reverse'){
  await cli('off');
  await edit(desk,'desktop-operation',0,'first');
  await cli('connect');await sync(cli);
  assert.deepEqual((await barrier(cli)).seen,['desktop-operation']);
  const contest=await Promise.all([edit(desk,'d',1),edit(cli,'c',1)]);
  assert.equal(contest.filter(r=>r.error==='conflict').length,1);
  const control=await barrier(cli);assert.deepEqual(control.m,(await barrier(desk)).m);
  await begin(desk,'a',0,1,'block');const partial=await core.wait(m=>m.msg==='partial');
  await cli('off');await cancel(desk,'cancel',1);
  const liveAtAck=(()=>{try{process.kill(partial.pid,0);return true}catch{return false}})();
  await begin(desk,'b',1,9);await ready(2);await publish(2);
  const exited=await core.wait(m=>m.kind==='exit'&&m.attempt===1);
  assert.equal(exited.signal,'SIGKILL');
  await cli('connect');await sync(cli);
  const v=await barrier(cli);assert.deepEqual(v.m,(await barrier(desk)).m);
  const events=v.seen.slice(-4);
  assert.deepEqual(events,['job/1/start','job/1/cancelled','job/2/start','job/2/success']);
  const res=v.m.state.attempts[1].result;
  assert.equal(res.ref,'published/2.gz');assert.equal(res.sha,hash(read(res.ref)));
  assert.deepEqual(outputs(),['2.gz']);assert.equal(read('stage/1/out.gz').length,7);
  await desk('drop-next');
  await edit(cli,'omitted',6);await desk('barrier');
  const behind=(await desk('read')).m.w;
  assert.equal(behind,6);
  await edit(cli,'next',7);await desk('barrier');
  const gap=await desk('read');
  assert.deepEqual(gap.gap,{expected:7,received:8});assert.equal(gap.m.w,6);
  await desk('snap');await sync(desk);const resumed=await barrier(desk);
  assert.equal(resumed.gap,null);assert.equal(resumed.m.w,8);
  await edit(cli,'after-reset',8);assert.equal((await barrier(desk)).m.w,9);
  mark('reverse',{liveAtAck,events,contest,ref:res.ref,worker:partial.pid,behind,gap:gap.gap,resumed:resumed.m.w})
 }else if(fault==='flat'){
  await edit(cli,'same',0,{id:'A',settings:{value:1,unit:'x'}});
  const order=await edit(desk,'same',0,{settings:{unit:'x',value:1},id:'A'});
  assert.equal(order.replayed,true);
  const diff=await edit(desk,'same',0,{id:'A',settings:{value:9,unit:'x'}});
  assert.equal(diff.replayed===true,compare);
  if(!compare)assert.equal(diff.error,'id-mismatch');
  assert.equal((await barrier(desk)).m.state.target.settings.value,1);
  mark('nested',{order,diff,actual:db().state.target})
 }else if(fault==='unowned'){
  await begin(cli,'run',0,1,'orphan');
  const part=await core.wait(m=>m.msg==='partial');assert.equal(read('stage/1/out.gz').length,7);
  await crash('after',()=>cancel(desk,'stop',1));
  const stale=fs.existsSync(env.ENDPOINT);
  if(stale){
   const again=launch();const bind=await again.wait(m=>m.kind==='bind'||m.kind==='ready');
   assert.equal(bind.code,'EADDRINUSE');assert.equal((await again.done).code,2)
  }
  for(let i=0;i<150&&!fs.existsSync(root+'/worker-observation');i++)await new Promise(ok=>setTimeout(ok,10));
  const observed=JSON.parse(read('worker-observation'));assert.equal(observed.pid,part.pid);
  assert.equal(observed.size,compare?95:7);
  await reboot();assert.equal((await cancel(cli,'stop',1)).replayed,true);
  assert.equal(db().state.attempts[0].status,'cancelled');assert.deepEqual(outputs(),[]);
  await begin(desk,'again',1);await ready(2);await publish(2);
  assert.deepEqual(outputs(),['2.gz']);await barrier(desk);
  mark('lost-owner',{stale,observed,after:db().state.attempts})
 }else{
  await begin(cli,'start',0,1);await ready(1);
  await cancel(desk,'stop',1);
  const pair=await Promise.all([begin(cli,'redo',1),begin(desk,'redo',1)]);
  await ready(2);
  assert.deepEqual(starts(),[1,2]);assert.equal(pair.filter(x=>x.replayed).length,1);
  let delayed;
  if(fault==='untargeted')delayed=await cancel(cli,'delayed',1);
  const early=await publish(1);const fresh=await publish(2);
  const v=await barrier(desk);assert.deepEqual(v.m,(await barrier(cli)).m);
  const final=v.m.state.attempts[1];
  if(compare&&fault==='untargeted'){
   assert.equal(final.status,'cancelled');assert.deepEqual(outputs(),[])
  }else{
   assert.equal(final.status,'success');
   const winner=compare?1:2;
   assert.equal(final.result.sha,hash(read('stage/'+winner+'/out.gz')));
   assert.deepEqual(outputs(),[winner+'.gz'])
  }
  mark(fault,{pair,delayed,early,fresh,final})
 }
 fs.writeFileSync(root+'/complete.json',JSON.stringify({fault,compare,cases}));
}
async function main(){
 console.log('ROOT',root);
 fs.mkdirSync(root+'/profile');fs.mkdirSync(root+'/published');
 fs.writeFileSync(root+'/source',source);fs.writeFileSync(root+'/bad.json','{"id":');
 fs.symlinkSync(root,root+'/alias','dir');
 if(process.argv[2])return extra(process.argv[2]);
 const b=await boot();
 const rival=launch(root+'/alias');const bind=await rival.wait(m=>m.kind==='bind'||m.kind==='ready');
 assert.equal(bind.code,'EADDRINUSE');assert.equal((await rival.done).code,2);
 cli=await client('cli');desk=await client('desk');
 await edit(cli,'first',0,'draft','A/1/1');
 for(let n=2;n<=4;n++)await edit(cli,'a'+n,n-1,'draft','A/1/'+n);
 const base=(await cli('snap')).reset;await sync(cli);
 const screen=(await desk('snap')).reset;assert.deepEqual(screen,base);assert.equal(screen.pid,core.pid);
 assert(desk.info.renderer && desk.info.renderer!==desk.info.pid);assert.equal(screen.source,hash(source));
 for(const c of [cli,desk])assert.equal((await c('open-bad')).error,'invalid-manifest');
 assert.deepEqual((await desk('read')).m,base);
 mark('shared',{...b,cli:cli.info,desktop:desk.info,w:base.w,alias:bind.code});
 await desk('off');
 await edit(cli,'new',4,'draft','B/1/1');await edit(cli,'again',5,'draft','A/2/1');
 await desk('connect');await sync(desk);
 const one=(await barrier(desk)).seen;
 await desk('off');await desk('connect');await sync(desk);
 const two=(await barrier(desk)).seen.slice(one.length);
 fs.writeFileSync(root+'/observed.json',JSON.stringify([one,two]));
 const check=spawnSync(process.execPath,[path.resolve(__dirname,'../../../.agents/skills/taichu-verify/scripts/check-replay.mjs')],{input:read('observed.json')});assert.equal(check.status,0);
 mark('X2',JSON.parse(check.stdout));
 await desk('off');await desk('connect');
 const prior=await cursor(desk);
 await desk('sync',{...prior,defer:true});
 await edit(cli,'in-gap',6);await desk('attach-only');const cut=await desk('barrier');
 const stuck=(await desk('read')).m.w;assert.equal(stuck,6);assert.equal(cut.w,7);
 mark('gap-control',{stored:cut.w,visible:stuck});
 await desk('off');await desk('connect');await sync(desk);
 const back=await barrier(desk);assert.equal(back.seen.at(-1),'in-gap');
 await desk('off');await desk('connect');
 await edit(cli,'between',7);await sync(desk);await edit(cli,'live',8);
 await inject('repeat');const v=await barrier(desk);assert.deepEqual(v.seen.slice(-3),['in-gap','between','live']);assert.equal(v.dupes,1);
 mark('handoff',{w:v.m.w,events:v.seen,discarded:v.dupes});
 await desk('pause');await edit(cli,'held',9);await desk('barrier');
 assert.equal((await desk('read')).m.w,9);await desk('off');await desk('connect');
 assert.equal(await desk('release'),1);await sync(desk);
 const current=await barrier(desk);assert.equal(current.rejected,1);assert.equal(current.seen.filter(l=>l==='held').length,1);
 mark('old-link',{rejected:current.rejected,visible:current.m.w});
 await desk('off');
 for(let n=10;n<18;n++)await edit(cli,'update'+n,n);
 await desk('connect');assert.equal((await sync(desk)).reason,'gap');
 const reset=await barrier(desk);assert.equal(reset.m.w,18);assert.equal(reset.m.state.target,'update17');assert.equal(reset.seen.length,0);
 assert.equal((await desk('sync',{...await cursor(desk),w:99})).reason,'gap');
 await barrier(desk);mark('reset',{w:reset.m.w,edits:reset.m.state.edits.length,events:reset.seen});
 const race=await Promise.all([edit(cli,'c',18),edit(desk,'d',18)]);
 assert.equal(race.filter(r=>r.error==='conflict').length,1);assert.equal(db().w,19);
 const win=race.find(r=>r.id).id;
 assert.equal((await edit(cli,win,18)).replayed,true);
 assert.equal((await edit(desk,win,18,'changed')).error,'id-mismatch');assert.equal(db().w,19);
 assert.deepEqual((await barrier(desk)).m,(await barrier(cli)).m);mark('race',{win,w:db().w});
 await desk('off');
 await crash('after',()=>edit(cli,'save',19,'kept'));
 assert.equal(db().w,20);await reboot();
 const retry=await edit(cli,'save',19,'kept');assert.equal(retry.replayed,true);
 assert.equal(db().state.edits.filter(x=>x==='save').length,1);assert.equal((await barrier(desk)).m.state.target,'kept');
 mark('lost-response',{retry,w:db().w,target:db().state.target});
 await crash('before',()=>edit(desk,'presave',20,'unchanged'));
 assert.equal(db().w,20);assert(!db().commands.presave);await reboot();
 assert.equal((await edit(cli,'presave',20,'unchanged')).w,21);
 assert.equal(db().state.edits.filter(x=>x==='presave').length,1);
 await barrier(desk);mark('before-rename',{w:db().w});
 // Real partial output, real signal, no acceptance of the partial artifact.
 await begin(cli,'one',0,1,'block');
 const part=await core.wait(m=>m.msg==='partial');
 assert.equal(read('stage/1/out.gz').length,7);
 assert.equal((await cancel(desk,'stop',1)).label,'job/1/cancelled');
 await core.wait(m=>m.msg==='ignored');
 const killed=await core.wait(m=>m.kind==='exit'&&m.attempt===1);
 assert.equal(killed.signal,'SIGKILL');assert.deepEqual(outputs(),[]);
 assert.equal(db().state.attempts[0].status,'cancelled');await barrier(desk);
 mark('blocked-worker',{pid:part.pid,signal:killed.signal,residue:read('stage/1/out.gz').length,visible:outputs()});
 // Child has written and exited. Delivery of success is held by the driver.
 for(const [old,order] of [[2,'old-first'],[4,'new-first']]){
  await begin(desk,'start'+old,old-1,1);await ready(old);
  const first=hash(read('stage/'+old+'/out.gz'));await desk('off');
  await cancel(cli,'stop'+old,old);
  const next=old+1;
  await desk('connect');
  const retries=await Promise.all([begin(cli,'retry'+next,old),begin(desk,'retry'+next,old)]);
  assert.equal(retries.filter(r=>r.replayed).length,1);await ready(next);
  const second=hash(read('stage/'+next+'/out.gz'));assert.notEqual(first,second);
  await sync(desk);
  assert.equal((await cancel(desk,'delayed'+old,old)).error,'stale-cancel');
  assert.equal((await cancel(desk,'stop'+old,old)).replayed,true);
  assert.equal((await begin(desk,'retry'+next,old,1)).error,'id-mismatch');
  assert.equal((await begin(desk,'extra'+next,old)).error,'wrong-base');
  if(order==='old-first')assert.equal((await publish(old)).late,old);
  assert.equal((await publish(next)).ref,'published/'+next+'.gz');
  if(order==='new-first')assert.equal((await publish(old)).late,old);
  assert.equal((await publish(next)).late,next);
  assert.equal((await cancel(cli,'toolate'+next,next)).error,'already-terminal');
  const s=await barrier(desk);assert.deepEqual(s.m,(await barrier(cli)).m);
  const rec=s.m.state.attempts.at(-1);
  assert.equal(rec.status,'success');assert.equal(rec.result.sha,second);
  assert.equal(hash(read(rec.result.ref)),second);assert.deepEqual(z.gunzipSync(read(rec.result.ref)),source);
  assert.equal(s.m.state.attempts.at(-2).status,'cancelled');
  assert.equal(starts().filter(a=>a===next).length,1);
  assert(!outputs().includes(old+'.gz'));
  mark(order,{cancelled:old,retry:next,first,second,ref:rec.result.ref,visible:outputs(),events:s.seen.slice(-4)});
 }
 const prev=hash(read('published/3.gz'));assert.equal(prev,db().state.attempts[2].result.sha);
 await begin(cli,'deadline',5);await ready(6);
 await desk('timeout',{id:'expire',attempt:6});assert.equal((await publish(6)).late,6);
 assert.equal(db().state.attempts[5].status,'timeout');mark('timeout',{action:'injected',visible:outputs()});
 await begin(cli,'lost',6,1);await ready(7);
 await crash('after',()=>cancel(desk,'cancel-lost',7));await reboot();
 assert.equal((await cancel(cli,'cancel-lost',7)).replayed,true);assert.equal(db().state.attempts[6].status,'cancelled');
 await begin(desk,'fresh',7);await ready(8);await publish(8);
 assert.equal(db().state.attempts[7].status,'success');await barrier(cli);mark('cancel-response-lost',db().state.attempts.slice(6));
 await begin(desk,'inflight',8);await ready(9);
 const before=starts();core.kill('SIGKILL');await core.done;await reboot();
 const replay=await begin(cli,'inflight',8);
 assert.equal(replay.replayed,true);assert.deepEqual(starts(),before);assert.equal(db().state.attempts.at(-1).status,'interrupted');
 mark('interrupted',{receipt:replay,current:db().state.attempts.at(-1),artifact:read('stage/9/out.gz').length});
 await crash('after',()=>begin(cli,'not-dispatched',9));await reboot();
 assert.equal((await begin(desk,'not-dispatched',9)).replayed,true);assert.deepEqual(starts(),before);
 assert.equal(db().state.attempts[9].status,'interrupted');
 mark('before-dispatch',{attempt:10,spawned:starts().includes(10),terminal:db().state.attempts[9].status});
 await begin(cli,'restart',10);await ready(11);
 await inject('arm',{point:'before'});core.send({op:'publish',attempt:11});
 assert.equal((await core.done).signal,'SIGKILL');await reboot();
 assert.equal(db().state.attempts[10].status,'interrupted');assert(!db().state.attempts[10].result);
 assert(outputs().includes('11.gz'));mark('orphan',{output:'11.gz',bytes:read('published/11.gz').length,referenced:false});
 await begin(desk,'last',11);await ready(12);
 await inject('arm',{point:'after'});core.send({op:'publish',attempt:12});
 assert.equal((await core.done).signal,'SIGKILL');await reboot();
 assert.equal((await begin(cli,'last',11)).replayed,true);
 const final=(await barrier(desk)).m;assert.deepEqual(final,(await barrier(cli)).m);
 const statuses=final.state.attempts.map(a=>a.status);
 assert.deepEqual(statuses,['cancelled','cancelled','success','cancelled','success','timeout','cancelled','success','interrupted','interrupted','interrupted','success']);
 const refs=final.state.attempts.flatMap(a=>a.result?[a.result.ref]:[]);
 assert.deepEqual(refs,['published/3.gz','published/5.gz','published/8.gz','published/12.gz']);
 for(const a of final.state.attempts.filter(a=>a.result))assert.equal(hash(read(a.result.ref)),a.result.sha);
 assert.deepEqual(starts(),[1,2,3,4,5,6,7,8,9,11,12]);assert.equal(hash(read('source')),hash(source));
 assert.equal(final.w,45);desk.process.stdin.end();await desk.process.done;
 assert.equal((await barrier(cli)).m.w,45);
 mark('final',{w:final.w,statuses,refs,starts:starts(),source:hash(source),afterDesktopClosed:true});
 assert.deepEqual(cases,['shared','X2','gap-control','handoff','old-link','reset','race','lost-response','before-rename','blocked-worker','old-first','new-first','timeout','cancel-response-lost','interrupted','before-dispatch','orphan','final']);
 fs.writeFileSync(root+'/complete.json',JSON.stringify({cases,node:process.version,electron:desk.info.electron,driver:hash(fs.readFileSync(__filename)),core:hash(fs.readFileSync(__dirname+'/core.cjs')),client:hash(fs.readFileSync(__dirname+'/client.cjs'))}));
}
const timer=setTimeout(()=>{for(const p of live)p.kill('SIGKILL');process.exit(2)},60000);
main().catch(e=>{record('failure',e.stack);console.error(e);process.exitCode=1}).finally(async()=>{
 for(const p of live){if(p.role==='core')p.kill();else p.stdin.end()}
 await Promise.all([...live].map(p=>p.done));clearTimeout(timer)
});
