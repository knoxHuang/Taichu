const {app}=require('electron'),{add,run,reg}=require('./route.cjs')
const goal=150, val=JSON.parse(process.argv[2])
setTimeout(()=>app.exit(4),9000)
app.whenReady().then(async()=>{
 const v=await add('glow.json')
 let op=await run(val,v.epoch,true)
 console.log(JSON.stringify({goal,observed:op.red,requested:op.value}))
 app.exit(op.red===goal?0:1)
}).catch(e=>{console.error(String(e));app.exit(2)})
