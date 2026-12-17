// Temporary observer. UI state and cursor live in the renderer, not on disk.
const fs=require('node:fs'),net=require('node:net'),rl=require('node:readline');
const send=x=>process.stdout.write('LAB '+JSON.stringify(x)+'\n');
const desktop=!!process.versions.electron;
let window,apply,conn,requests=new Map(),n=0,queue=Promise.resolve(),held=[],pause=false,gen=0,drop=false;
function view(dom){
 let m,seen=[],resets=0,dupes=0,rejected=0,gap=null,link=0,trace=[];
 return function receive(x){
  if(x.newLink){link=x.newLink}
  if(x.link && link!==x.link)rejected++;
  else if(x.reset){
   m=x.reset;gap=null;seen=[];resets++;trace.push(['snapshot',m.epoch,m.w]);
  }else if(x.event){
   const e=x.event;
   if(!m||e.epoch!==m.epoch) rejected++;
   else if(e.w<=m.w)dupes++;
   else if(gap||e.w!==m.w+1)gap??={expected:m.w+1,received:e.w};
   else {m.w=e.w;m.state=e.state;seen.push(e.label);trace.push([e.w,e.label])}
  }
  const data={m,gap,seen,resets,dupes,rejected,trace};
  if(!dom)return data;
  const out=document.querySelector('pre');
  if(!x.read||!out.textContent)out.textContent=JSON.stringify(data);
  return JSON.parse(out.textContent)
 }
}
async function start(){
 if(desktop){
  const {app,BrowserWindow}=require('electron');
  app.setPath('userData',process.cwd()+'/profile');app.dock?.hide();
  app.commandLine.appendSwitch('disable-background-networking');
  await app.whenReady();
  window=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  await window.loadURL('data:text/html,<meta charset=utf-8><pre></pre>');
  await window.webContents.executeJavaScript('window.receive=('+view.toString()+')(true);true');
  apply=o=>window.webContents.executeJavaScript('window.receive('+JSON.stringify(o)+')');
 }else apply=view(false);
 send({ready:true,pid:process.pid,renderer:window?.webContents.getOSProcessId(),electron:process.versions.electron});
 for await(const line of rl.createInterface({input:process.stdin})){
  let {i,x}=JSON.parse(line);
  try{send({i,r:await run(x)})}catch(e){send({i,error:e.message})}
 }
 if(desktop)require('electron').app.exit(0);else process.exit(0);
}
function add(o){queue=queue.then(()=>apply(o));return queue}
function dispatch(frame,link){
 let o={...frame,link};
 if(pause)held.push(o);else add(o)
}
async function run(x){
 if(x.op==='connect'){
  conn?.destroy(); const link=++gen;await add({newLink:link});
  const sock=conn=net.connect(process.env.ENDPOINT);
  await new Promise((ok,err)=>{sock.once('connect',ok);sock.once('error',err)});
  sock.on('error',()=>{});
  sock.on('close',()=>{for(const [id,p] of requests)if(p.link===link){p.ok({lost:true});requests.delete(id)}});
  rl.createInterface({input:sock}).on('line',line=>{
   const f=JSON.parse(line);
   if(f.event){if(drop){drop=false;return}dispatch(f,link);return}
   const p=requests.get(f.i);if(!p)return;
   requests.delete(f.i);
   if(f.reset)dispatch({reset:f.reset},link);
   for(const event of f.delta||[])dispatch({event},link);
   p.ok(f)
  });return link;
 }
 if(x.op==='drop-next'){drop=true;return true}
 if(x.op==='off'){conn.destroy();return 'off'}
 if(x.op==='pause'){pause=true;return true}
 if(x.op==='release'){pause=false;const batch=held;held=[];for(const msg of batch)await add(msg);return batch.length}
 if(x.op==='read')return add({read:true});
 if(!conn||conn.destroyed)throw Error('offline');
 const i=++n;
 const ans=await new Promise(ok=>{requests.set(i,{ok,link:gen});conn.write(JSON.stringify({i,x})+'\n')});
 await queue;return ans
}
start().catch(e=>{console.error(e);process.exit(1)});
