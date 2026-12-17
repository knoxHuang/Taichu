const net=require('net'),path=process.cwd()+'/p.sock'
if(process.argv[2]==='server'){
 const events=[['A',1,1],['A',1,2],['A',1,3],['A',1,4]]
 net.createServer(s=>s.once('data',v=>{
 if(String(v)==='add')events.push(['B',1,1],['A',2,1])
 s.end(JSON.stringify({pid:process.pid,events}))
 })).listen(path,()=>console.log('server',process.pid))
}else{
 const query=v=>new Promise(ok=>{let s=net.connect(path,()=>s.write(v));s.once('data',d=>ok(JSON.parse(d)))})
 if(!process.versions.electron)query(process.argv[2]).then(console.log)
 else{
 const {app,BrowserWindow}=require("electron")
 app.setPath('userData',process.cwd()+'/el-data')
 app.whenReady().then(async()=>{
 let w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
 await w.loadFile('v.html')
 let r=await query('get')
 console.log('Electron',process.versions.electron,process.versions.chrome,r,'local seq > 4',r.events.filter(e=>e[2]>4),'project offset',r.events.slice(4))
 const media=await w.webContents.executeJavaScript('probe()')
 console.log('media',media)
 if(media.time!==2.4 || media.w!==320 || media.d!==5 || media.rate!==1.25)
   throw Error('未能验证裁切结果的定位、画面尺寸、时长和倍速')
 app.quit()
 }).catch(e=>{console.error(e);app.exit(1)})
 }
}
