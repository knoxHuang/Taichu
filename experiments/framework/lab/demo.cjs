const {app}=require('electron'),assert=require('assert/strict'),fs=require('fs'),{once}=require('events'),{gunzipSync}=require('zlib')
app.on("window-all-closed",()=>{})
const {reg,add,drop,run,check}=require('./route.cjs')
const fail=setTimeout(()=>app.exit(2),15000)
app.whenReady().then(async()=>{
const t=(action,value)=>({action,value,type:'slider'}),file='saved.json',cmd=process.argv[2]
console.log(cmd,'empty',reg.size)
await assert.rejects(run(t('gain',3),'',true))
if(cmd==='empty')return
const a=await add('archive.json')
async function archive(){
 let r=await run(t('pack',6),a.epoch,true)
 assert.equal(r.blocked,'ERR_ACCESS_DENIED')
 assert.equal(fs.readFileSync('read/canary','utf8'),'unchanged')
 assert.deepEqual(gunzipSync(fs.readFileSync('out/'+r.ref)),fs.readFileSync('read/sample'))
 console.log('round trip',r)
}
if(cmd==='removed'){
 assert(!fs.existsSync('parts/glow.html'));assert.throws(()=>check(JSON.parse(fs.readFileSync(file))))
 await archive();return
}
const v=await add('glow.json')
console.log(v.ready)
await assert.rejects(add('glow.json'),/duplicate/)
let proposal=JSON.parse(fs.readFileSync(cmd==='first'?'../generated.json':file));check(proposal)
if(cmd==='first')fs.writeFileSync(file,JSON.stringify(proposal))
for(const [op,g] of [[{...proposal,value:5},true],[{...proposal,value:'1'},true],[{...proposal,script:'x'},true],[proposal,false]])await assert.rejects(run(op,v.epoch,g))
let r=await run(proposal,v.epoch,true)
assert.equal(r.red,150)
await archive();await new Promise(ok=>setTimeout(ok,1300))
let r2=await run({...proposal,value:2},v.epoch,true);assert.equal(r2.red,100);console.log('preview',r,r2)
let wait=once(v.w.webContents,'render-process-gone')
v.w.webContents.forcefullyCrashRenderer()
await wait;assert(!reg.has('gain'));console.log('after crash',Array.from(reg.keys()))
await archive()
const v2=await add('glow.json')
await assert.rejects(run(proposal,v.epoch,true),/denied/)
assert.equal((await run(proposal,v2.epoch,true)).red,150)
drop('gain');await assert.rejects(run(proposal,v2.epoch,true))
await archive()
let pending=run(t('pack',6),a.epoch,true);drop('pack');await assert.rejects(pending,/late/)
console.log('old binding, disabled, late all rejected','file on disk',fs.existsSync('out/candidate.gz'))
}).then(()=>{console.log("DONE",process.argv[2]);app.exit(0)}).catch(e=>{console.error(e);app.exit(1)})
