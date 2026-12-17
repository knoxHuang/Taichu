const {add,drop,run}=require('./route.cjs'),{app}=require('electron'),fs=require('fs'),assert=require('assert/strict'),{gunzipSync}=require('zlib'),{createHash}=require('crypto')
const sha=b=>createHash('sha256').update(b).digest('hex')
app.whenReady().then(async()=>{
for(const seq of [[1,2],[2,1]]){
 const old=await add('archive.json')
 const req=(h,value)=>run({type:'slider',action:'pack',value},h.epoch,true)
 let p=req(old,1).then(r=>r,e=>e.message)
 drop('pack')
 let fresh=await add('archive.json'),n=await req(fresh,9)
 assert.equal(await p,'late')
 drop('pack')
 const all=fs.readdirSync('out').map(f=>[f,fs.readFileSync('out/'+f)]);let prev=all.find(x=>x[1].length!==fs.statSync('out/'+n.ref).size)
 assert(prev)
 const read=i=>fs.readFileSync('out/'+(i===1?prev[0]:n.ref))
 const digest=[null,sha(read(1)),sha(read(2))]
 for(let strategy of ['busy','attempt']){
 let active=2,terminal=['','cancelled','pending'],pub=[]
 for(let i of seq)if(active&&(strategy==='busy'||i===active)){
 const bytes=read(i);assert.equal(sha(bytes),digest[i]);assert.equal(sha(gunzipSync(bytes)),fs.readFileSync('hash','utf8'))
 pub.push(i);terminal[active]='completed';active=0
 }
 console.log(seq,strategy,pub,terminal,digest[1]===digest[2])
 if(strategy==='attempt')assert.deepEqual(pub,[2])
 }
}
app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
