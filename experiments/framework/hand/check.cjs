const {add,run,drop}=require('./route.cjs'),{app}=require('electron'),fs=require('fs'),{createHash}=require('crypto'),{gunzipSync}=require('zlib'),assert=require('assert/strict')
const hash=x=>createHash('sha256').update(x).digest('hex')
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
 if(process.argv[2]==='capture'){
 const h=await add('glow.json'),v=n=>run({action:'gain',value:n,type:'slider'},h.epoch,true)
 let output=await Promise.all([v(1),v(4)])
 console.log('responses',output)
 assert.deepEqual(output.map(r=>r.red),[50,200])
 await v(3)
 const bytes=Buffer.from(await h.w.webContents.executeJavaScript('Array.from(document.querySelector("canvas").getContext("2d").getImageData(0,0,16,16).data)'))
 assert.equal(bytes.length,1024);for(let i=0;i<1024;i+=4)assert.equal(bytes[i],150)
 fs.writeFileSync('read/sample',bytes);fs.writeFileSync('hash',hash(bytes));console.log('capture',hash(bytes));drop('gain')
 }else{
 const h=await add('archive.json')
 let a=await run({action:'pack',type:'slider',value:6},h.epoch,true)
 let out=gunzipSync(fs.readFileSync('out/'+a.ref));assert.equal(hash(out),fs.readFileSync('hash','utf8'))
 console.log('cold',hash(out),a.blocked)
 }
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
