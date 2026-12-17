const {BrowserWindow, MessageChannelMain}=require('electron'),{spawn}=require('node:child_process'),fs=require('node:fs'),{once}=require('node:events'),{randomUUID}=require('node:crypto')
const reg=new Map()
async function add(f){
 const m=JSON.parse(fs.readFileSync('parts/'+f))
 if(reg.has(m.action))throw Error('duplicate')
 const handle={m,epoch:randomUUID()}
 if(m.mode==='live'){
 const w=new BrowserWindow({show:false,webPreferences:{preload:__dirname+"/relay.cjs",sandbox:true,contextIsolation:true,nodeIntegration:false}})
 w.webContents.on("console-message",(_,a,b)=>console.log("page",b));await w.loadFile('parts/'+m.entry)
 const {port1,port2}=new MessageChannelMain()
 const read=()=>once(port1,'message').then(([event])=>event.data)
 port1.start();const ready=read();w.webContents.postMessage('port',{},[port2])
 handle.w=w;handle.ready=await ready
 const waiters=new Map()
 port1.on('message',({data})=>{const f=waiters.get(data.key);waiters.delete(data.key);if(f)f(data)})
 handle.do=q=>new Promise(ok=>{const key=randomUUID();waiters.set(key,ok);port1.postMessage({...q,key})})
 handle.drop=()=>{port1.close();w.destroy()}
 w.webContents.once('render-process-gone',()=>{if(reg.get(m.action)===handle)drop(m.action)})
 }else if(m.mode==='job'){
 handle.do=async q=>{
 const cp=spawn(process.env.NODE,['--permission','--allow-fs-read=parts','--allow-fs-read=read','--allow-fs-write=out','parts/'+m.entry],{stdio:['pipe','pipe','inherit']})
 let data='';cp.stdout.on('data',b=>data+=b)
 cp.stdin.end(JSON.stringify(q))
 if((await once(cp,'close'))[0]!==0)throw Error('failed')
 return JSON.parse(data)
 }
 }else throw Error('bad mode')
 reg.set(m.action,handle);return handle
}
function drop(a){const h=reg.get(a);reg.delete(a);h?.drop?.()}
function check(t){
 const m=reg.get(t.action)?.m
 if(!m||t.type!=='slider'||!Number.isInteger(t.value)||t.value<m.min||t.value>m.max||Object.keys(t).sort().join()!=='action,type,value')throw Error('invalid')
}
async function run(t,epoch,grant){
 check(t)
 let h=reg.get(t.action)
 if(!grant||epoch!==h.epoch)throw Error('denied')
 const val=await h.do({value:t.value})
 if(h!==reg.get(t.action))throw Error('late')
 return val
}
module.exports={reg,add,drop,run,check}
