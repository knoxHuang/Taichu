// Disposable fault fixture; one task, synthetic inputs, only private test endpoints.
const fs=require('node:fs'),net=require('node:net'),crypto=require('node:crypto'),rl=require('node:readline');
const {fork}=require('node:child_process'),z=require('node:zlib');
const epoch=crypto.randomUUID(), log=[], subs=new Set(), pending=new Map(), diag=[];
const file='workspace.json', hash=b=>crypto.createHash('sha256').update(b).digest('hex');
let db, armed, last;
const notify=x=>process.send(x);
const send=(s,m)=>{if(!s.destroyed)s.write(JSON.stringify(m)+'\n')};
function save(d,point){
 fs.writeFileSync('next',JSON.stringify(d),{flush:true});
 if(point==='before')process.kill(process.pid,'SIGKILL');
 fs.renameSync('next',file);
 if(point==='after')process.kill(process.pid,'SIGKILL');
 db=d
}
function snapshot(){return {epoch,w:db.w,state:db.state,project:db.project,source:db.source,pid:process.pid}}
function commit(d,label,point){
 d.w++;save(d,point);
 const event=last={epoch,w:d.w,state:d.state,label};
 log.push(event);if(log.length>6)log.shift();
 for(const s of subs)send(s,{event})
}
const terminal=(d,status)=>{const a=d.state.attempts.at(-1);a.status=status};
function changed(x){
 const {id,...params}=x;
 const canonical=(_,val)=>val&&typeof val==='object'&&!Array.isArray(val)
  ?Object.fromEntries(Object.keys(val).sort().map(k=>[k,val[k]])):val;
 const fingerprint=hash(JSON.stringify(params,process.env.FAULT==='flat'?Object.keys(params).sort():canonical));
 const prior=Object.hasOwn(db.commands,id)?db.commands[id]:undefined;
 if(prior)return prior.fingerprint===fingerprint?{...prior.receipt,replayed:true}:{error:'id-mismatch'};
 const d=structuredClone(db), st=d.state, current=st.attempts.at(-1);
 let label,work;
 if(x.op==='edit'){
  if(x.base!==db.w)return {error:'conflict'};
  st.target=x.target;st.edits.push(id);label=x.label||id
 }else if(x.op==='begin'){
  if(current?.status==='running'||x.from!==st.attempts.length)return {error:'wrong-base'};
  const attempt=x.from+1;
  st.attempts.push({attempt,status:'running',level:x.level});
  label='job/'+attempt+'/start';work=attempt
 }else if(x.op==='cancel'||x.op==='timeout'){
  if(!current||current.status!=='running')return {error:'already-terminal'};
  if(x.attempt!==current.attempt&&process.env.FAULT!=='untargeted')return {error:'stale-cancel'};
  terminal(d,x.op==='cancel'?'cancelled':'timeout');label='job/'+current.attempt+'/'+current.status;
 }else throw Error('invalid op');
 const receipt={id,w:db.w+1,attempt:st.attempts.length,label};
 Object.defineProperty(d.commands,id,{value:{fingerprint,receipt},enumerable:true});
 const crash=armed;armed=null;commit(d,label,crash);
 if(work){
  const child=fork(__dirname+'/worker.cjs',[String(work),x.mode||'fast',String(x.level)],{silent:true});
  const record={child,epoch};pending.set(work,record);
  child.on('message',m=>{record.msg=m;notify({kind:'worker',attempt:work,msg:m,pid:child.pid})});
  child.on('exit',(code,signal)=>{record.exited=true;notify({kind:'exit',attempt:work,code,signal,pid:child.pid})});
 }else if(current?.status==='cancelled'||current?.status==='timeout'){
  const rec=pending.get(current.attempt);
  if(rec&&!rec.exited&&rec.msg==='partial'){
   rec.child.kill('SIGTERM');
   setTimeout(()=>{if(!rec.exited)rec.child.kill('SIGKILL')},150)
  }
 }
 return receipt;
}
function publish(attempt){
 const p=pending.get(attempt),a=db.state.attempts.at(-1);
 if(!p||p.msg!=='ready'||!p.exited)throw Error('worker not finished');
 if(a.status!=='running'||(process.env.FAULT!=='running'&&a.attempt!==attempt)){
  diag.push({late:attempt,at:db.w});return {late:attempt}
 }
 const b=fs.readFileSync('stage/'+attempt+'/out.gz');
 if(hash(z.gunzipSync(b))!==db.source)throw Error('wrong source');
 const ref='published/'+attempt+'.gz';
 fs.writeFileSync(ref,b,{flag:'wx'});
 const d=structuredClone(db);
 terminal(d,'success');d.state.attempts.at(-1).result={ref,sha:hash(b)};
 const point=armed;armed=null;commit(d,'job/'+a.attempt+'/success',point);
 return {ref}
}
const service=net.createServer(s=>{
 s.on('error',()=>{});s.on('close',()=>subs.delete(s));
 rl.createInterface({input:s}).on('line',line=>{
  const {i,x}=JSON.parse(line);
  let r;
  switch(x.op){
   case 'snap':r={reset:snapshot()};break;
   case 'sync':{
    const floor=log.length?log[0].w-1:db.w;
    if(x.epoch!==epoch||x.w<floor||x.w>db.w)r={reset:snapshot(),reason:x.epoch!==epoch?'epoch':'gap'};
    else r={delta:log.filter(e=>e.w>x.w),cut:db.w};
    if(!x.defer)subs.add(s);
    break
   }
   case 'attach-only':subs.add(s);r={cut:db.w};break;
   case 'open-bad':{
    try{JSON.parse(fs.readFileSync('bad.json'));r={ok:true}}catch{r={error:'invalid-manifest'}}break
   }
   case 'barrier':r={epoch,w:db.w,diag,pid:process.pid};break;
   default:r=changed(x)
  }
  send(s,{i,...r})
 })
});
service.on('error',e=>{notify({kind:'bind',code:e.code});process.exitCode=2;process.disconnect()});
service.listen('writer.sock',()=>{
 db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{project:'fixture',source:hash(fs.readFileSync('source')),w:0,state:{target:null,edits:[],attempts:[]},commands:{}};
 if(db.state.attempts.at(-1)?.status==='running'){
  const d=structuredClone(db);terminal(d,'interrupted');commit(d,'interrupted')
 }
 notify({kind:'ready',epoch,pid:process.pid,dir:fs.realpathSync('.')})
});
process.on('message',x=>{
 if(x.op==='arm')armed=x.point;
 if(x.op==='repeat')for(const s of subs)send(s,{event:last});
 const value=x.op==='publish'?publish(x.attempt):null;
 notify({kind:'ack',value})
});
process.on('disconnect',()=>process.exit(process.exitCode??0));
