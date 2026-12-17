// Build and edit only copies. Time file save through computed style and the following paint opportunity.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { _electron } from 'playwright-core'
import { styles } from './styles.mjs'
import { workspace } from '../../dist/core/store.js'

const root=fs.mkdtempSync('/tmp/taichu-css-')
console.log(root)
const clone=name=>{
 const dir=join(root,name)
 for(const src of ['src','dist','scripts','package.json','tsconfig.json'])fs.cpSync(src,join(dir,src),{recursive:true})
 fs.symlinkSync(resolve('node_modules'),join(dir,'node_modules'),'dir')
 return dir
}
const full=clone('build'), live=clone('live'),folder=join(live,'dist/ui/assets')
const home=join(root,'workspace')
fs.mkdirSync(home)
workspace(home,true)
const app=await _electron.launch({
 args:[join(live,'dist/desktop/main.js'),home,'--user-data-dir='+join(root,'profile'),'--disable-gpu','--force-device-scale-factor=1'],
 env:{HOME:root,PATH:process.env.PATH,LANG:process.env.LANG,TAICHU_NODE:process.execPath,TAICHU_PI_DIR:'disabled'}
})
let stop
const rows=[]
const persist=()=>fs.writeFileSync(join(root,'samples.json'),JSON.stringify(rows,null,2))
try{
 const page=await app.firstWindow()
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setFocusable(false))
 page.setDefaultTimeout(8000)
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.locator('.online').waitFor()
 const file=['src/renderer/video/video.css','src/renderer/ui/base.css']
 const source=file.map(f=>fs.readFileSync(f,'utf8'))
 const off=await page.evaluate(()=>document.querySelectorAll('link[rel=stylesheet]').length)
 process.chdir(live)
 const messages=[]
 stop=await styles(page,folder,f=>messages.push(f))
 const enter=async()=>{
   await page.getByRole('button',{name:'短剧制作',exact:true}).click()
   await page.locator('.vp-start').waitFor()
 }
 await enter()
 const title=page.getByLabel('剧名')
 await title.fill('不应丢失')
 const selector='.vp .vp-start form'
 const original=await page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundColor)
 const shown=async expected=>{
  await page.evaluate(({expected,selector})=>new Promise((resolve,reject)=>{
    const start=performance.now()
    function frame(){
      if(performance.now()-start>3500)return reject(Error('CSS did not apply '+getComputedStyle(document.querySelector(selector)).backgroundColor+' expected '+expected))
      if(getComputedStyle(document.querySelector(selector)).backgroundColor===expected)
        requestAnimationFrame(()=>resolve())
      else requestAnimationFrame(frame)
    }
    frame()
  }),{expected,selector})
 }
 const css=dir=>fs.readdirSync(dir).filter(f=>f.endsWith('.css')).map(f=>fs.readFileSync(join(dir,f),'utf8')).sort()
 const match=()=>assert(css(folder).every((f,i)=>f===css(join(full,'dist/ui/assets'))[i]),'CSS differs from Vite')
 for(const [index,which] of [0,0,1,1,0,0].entries()){
   const f=file[which],prev=source[which],revert=index%2
   const color='rgb('+(100+index)+', 78, 49)'
   const ms=()=>performance.now()
   const expected=revert?original:color
   const content=prev+(revert?'':'\n'+selector+' { background-color: '+color+'; }\n')
   const result={file:f,revert:Boolean(revert)}
   async function build(){
      const begin=ms()
      fs.writeFileSync(join(full,f),content)
      const child=spawn('npm',['run','build'],{cwd:full,stdio:['ignore','ignore','inherit']})
      assert.equal((await once(child,'exit'))[0],0)
      result.buildMs=+(ms()-begin).toFixed(2)
   }
   async function hot(){
      const n=messages.length
      const begin=ms()
      fs.writeFileSync(f,content)
      await shown(expected)
      result.liveMs=+(ms()-begin).toFixed(2)
      assert(messages.length>n)
      assert.equal(await title.inputValue(),'不应丢失')
   }
   if([0,3,4].includes(index)){await build();await hot()}else{await hot();await build()}
   match()
   rows.push(result)
   persist()
   console.log(result)
 }
 assert.equal(await page.evaluate(()=>document.querySelectorAll('link[rel=stylesheet]').length),off+1)
 for(let i=0;i<12;i++) {
   const p=file[0]
   fs.writeFileSync(p+'.tmp',source[0]+'\n'+selector+'{background-color:rgb('+i+',67,81)}\n')
   fs.renameSync(p+'.tmp',p)
 }
 await shown('rgb(11, 67, 81)')
 fs.writeFileSync(file[0],source[0])
 await shown(original)
 match()
 assert.equal(await title.inputValue(),'不应丢失')
 assert.equal(await page.evaluate(()=>document.querySelectorAll('link[rel=stylesheet]').length),off+1)
 console.log('CSS exact, draft, burst and deletion OK')
}finally{
 if(stop)stop()
 await app.close()
}
