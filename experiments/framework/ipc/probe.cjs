const net=require('node:net'),fs=require('node:fs'),{randomUUID}=require('node:crypto'),{fork,spawn}=require('node:child_process'),{once}=require('node:events'),assert=require('node:assert/strict')
let path=process.cwd()+'/s.sock'
if(process.argv[2]==='serve'){
 const epoch=randomUUID(),ids=fs.existsSync('head')?JSON.parse(fs.readFileSync('head')):[]
 net.createServer(s=>s.on('data',d=>{
  const {at,rev,id,die,gen}=JSON.parse(d)
  const done=status=>s.end(JSON.stringify({epoch,status,n:ids.length,events:ids.slice(gen===epoch?at:0)}))
  if(!id)return done(gen===epoch?'delta':'snapshot')
  if(ids.includes(id))return done('replayed')
  if(rev!==ids.length)return done('conflict')
  ids.push(id);fs.writeFileSync('new',JSON.stringify(ids),{flush:true})
  if(die==='before')process.kill(process.pid,'SIGKILL')
  fs.renameSync('new','head')
  if(die==='after')process.kill(process.pid,'SIGKILL')
  done('written')
 })).listen(path,()=>process.send('ready'))
 return
}
const call=q=>new Promise((ok,bad)=>{let s=net.connect(path,()=>s.write(JSON.stringify(q))),d='';s.on('data',x=>d+=x);s.on('error',bad);s.on('end',()=>ok(d?JSON.parse(d):null))})
if(process.versions.electron){
 const {app}=require('electron')
 app.whenReady().then(async()=>{
 const snap=await call({})
 process.send(snap)
 process.on('message',async q=>process.send(await call(q)))
 process.on('disconnect',()=>app.quit())
 })
 return
}
;(async()=>{
 let srv,win
 async function start(){if(fs.existsSync(path))fs.unlinkSync(path);srv=fork(__filename,['serve']);await once(srv,'message')}
 async function ask(q){let m=once(win,'message');win.send(q);return (await m)[0]}
 try{
 await start()
 win=spawn(process.env.E,[__filename,'--user-data-dir='+process.cwd()+'/edata'],{stdio:['ignore','inherit','inherit','ipc'],env:{...process.env,HOME:process.cwd()}})
 let [snap]=await once(win,'message'); console.log('start',snap.n,snap.epoch)
 const [x,y]=await Promise.all([call({id:'cli',rev:0}),ask({id:'desk',rev:0})])
 assert.deepEqual([x.status,y.status].sort(),['conflict','written']);console.log(x.status,y.status)
 await call({id:'B.1',rev:1});await call({id:'A.2',rev:2})
 let accepted=await ask({gen:snap.epoch,at:snap.n}),repeat=await ask({gen:snap.epoch,at:accepted.n})
 assert.equal(accepted.events.length,3);assert.equal(repeat.events.length,0)
 console.log('missed',accepted.events,'again',repeat.events)
 for(let die of ['before','after']){
 let end=once(srv,'exit'),rev=(await call({})).n,id='crash'+die
 await call({id,rev,die}).catch(()=>{});await end;await start()
 let reset=await ask({gen:snap.epoch,at:3}),retry=await call({id,rev})
 console.log(die,reset.status,reset.n,retry.status,retry.n)
 assert.equal(reset.status,'snapshot');assert.equal(reset.n,rev+Number(die==='after'));assert.equal(retry.n,rev+1)
 }
 win.disconnect();await once(win,'exit')
 console.log('headless after UI quit', (await call({})).n)
 }finally{srv?.kill();if(win?.connected)win.disconnect()}
})().catch(e=>{console.error(e);process.exitCode=1})
