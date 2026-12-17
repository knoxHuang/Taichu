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
 for(const id of ['A/1/1','A/1/2','A/1/3','A/1/4'])await call({id,rev:(await call({})).n})
 const cut=await ask({})
 for(const id of ['B/1/1','A/2/1'])await call({id,rev:(await call({})).n})
 const a=await ask({gen:cut.epoch,at:cut.n}),b=await ask({gen:cut.epoch,at:a.n})
 fs.writeFileSync('observed.json',JSON.stringify([a.events,b.events]))
 console.log('head',fs.readFileSync('head','utf8'))
 win.disconnect();await once(win,'exit')
 console.log('headless after UI quit', (await call({})).n)
 }finally{srv?.kill();if(win?.connected)win.disconnect()}
})().catch(e=>{console.error(e);process.exitCode=1})
