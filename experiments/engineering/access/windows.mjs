import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join,resolve } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { _electron } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
const {workspace}=await import(pathToFileURL(resolve('src/core/store.ts')))
const [out,mode]=process.argv.slice(2)
const on=mode==='on'
fs.mkdirSync(out,{recursive:true})
const home=fs.mkdtempSync('/tmp/access-ui-')
const dir=join(home,'工作样本')
fs.mkdirSync(dir)
workspace(dir,true)
let answer
const server=createServer(async(req,res)=>{
  let msg=''
  for await (const buf of req) msg+=buf
  const data=JSON.parse(msg)
  const stage=data.messages.at(-1).content
  if (JSON.stringify(stage).includes('错误样本')) return res.writeHead(400).end('{"error":{"message":"bad"}}')
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  res.write('data: '+JSON.stringify({id:'t',object:'chat.completion.chunk',model:'long',choices:[{index:0,delta:{content:'回环回复'+('正在测试长段落。'.repeat(55))},finish_reason:null}]})+'\n\n')
  answer=()=>res.end('data: {"id":"t","object":"chat.completion.chunk","model":"long","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const app=await _electron.launch({args:['dist/desktop/main.js',dir,'--user-data-dir='+join(home,'profile'),'--disable-gpu','--force-device-scale-factor=1'],
env:{PATH:process.env.PATH,HOME:home,TAICHU_PI_DIR:process.env.TAICHU_PI_DIR,TAICHU_NODE:process.execPath,
TAICHU_PI_PORT:String(server.address().port),TAICHU_PI_MODEL_NAME:'深山与河流的超长模型名称'.repeat(6)}})
try {
  const p=await app.firstWindow()
  p.setDefaultTimeout(7000)
  await app.evaluate(({BrowserWindow,dialog})=>{BrowserWindow.getAllWindows()[0].setFocusable(false);dialog.showMessageBoxSync=()=>1})
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.locator('.online').waitFor()
  const cdp=await p.context().newCDPSession(p)
  const b=name=>p.getByRole('button',{name,exact:true})
  const field=p.getByLabel('对话消息')
  const draft='保留草稿。'.repeat(65)
  const sizes=[[775,540],[1024,768],[1280,800],[1440,900],[1920,1080]]
  async function all(stage,operation) {
    for(const [width,height] of sizes) {
      await cdp.send('Emulation.clearDeviceMetricsOverride')
      await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setContentSize(...size),[width,height])
      await delay(120)
      const actual=await p.evaluate(()=>[innerWidth,innerHeight])
      const native=width===actual[0]&&height===actual[1]
      if(!native) await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
      await delay(80)
      const capture=async scene=>{
        await p.mouse.move(1,1)
        await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
        const metrics=await p.evaluate(()=>{
          const boxes=[...document.querySelectorAll('.controls > button,.controls select,.controls .engine,.popup:not([inert]),dialog[open],.chatError')].map(el=>{
            const {x,y,width:w,height:h}=el.getBoundingClientRect()
            return {id:el.ariaLabel||el.className,x,y,w,h,disabled:el.disabled,inside:x>=-1&&y>=-1&&x+w<=innerWidth+1&&y+h<=innerHeight+1}
          }).filter(r=>r.w)
          return {w:innerWidth,h:innerHeight,boxes,focus:document.activeElement.ariaLabel||document.activeElement.tagName}
        })
        const png=await p.screenshot({path:join(out,[mode,stage,scene,width].join('-')+'.png'),scale:'css',animations:'disabled'})
        assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[width,height])
        console.log(JSON.stringify({mode,stage,scene,native,actual,...metrics}))
      }
      await operation(capture)
    }
  }
  await field.fill(draft)
  await all('draft',async capture=>{
    await b('添加').click()
    await p.getByRole('group',{name:'添加菜单'}).waitFor()
    await capture('menu')
    assert.equal(await b('搜索对话').count(),+on)
    if(on) {
      await b('搜索对话').press('Enter')
      await p.getByRole('dialog',{name:'搜索'}).waitFor()
      await capture('search')
    }
    await p.keyboard.press('Escape')
    await p.waitForFunction(()=>document.activeElement?.ariaLabel==='对话消息')
    assert.equal(await field.inputValue(),draft)
    if(on) {
      await b('添加').click()
      await b('织纹排版').click()
      await p.getByLabel('结构化参数').waitFor()
      await capture('panel')
      await p.keyboard.press('Escape')
      await p.waitForFunction(()=>document.activeElement?.ariaLabel==='对话消息')
      assert.equal(await field.inputValue(),draft)
    }
  })
  await field.press('Enter')
  await p.getByText(/^回环回复/).first().waitFor()
  await all('stream',async capture=>{
    assert(await b('添加').isDisabled())
    assert(await p.locator('.engine').isDisabled())
    if(on) assert(await p.getByLabel('选择 Agent').isDisabled())
    await capture('busy')
  })
  answer()
  await b('发送消息').waitFor()
  await field.fill('错误样本')
  await field.press('Enter')
  await b('重试').waitFor()
  await all('error',capture=>capture('retry'))
  await field.fill('')
} finally { await app.close();server.closeAllConnections();server.close() }
