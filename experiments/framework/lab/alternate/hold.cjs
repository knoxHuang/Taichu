const {app}=require('electron'),{reg,add,run}=require('./route.cjs'),fs=require('fs')
app.whenReady().then(async()=>{
 for(const f of fs.readdirSync('parts').filter(p=>p.endsWith('.json')))await add(f)
 const q=JSON.parse(process.argv[2]);console.log(Array.from(reg.keys()));const r=await run(q,reg.get(q.action).epoch,true);console.log(fs.readFileSync('out/'+r.ref,'utf8'));app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
