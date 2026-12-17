import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { workspace } from '../../../src/core/store.ts'
import { translate } from './translate.mjs'
const out = process.argv[2]
fs.mkdirSync(out,{recursive:true})
const home = fs.mkdtempSync('/tmp/tc-model-')
const dir = join(home,'作品'), profile = join(home,'profile')
fs.mkdirSync(join(home,'.taichu/local-ai'),{recursive:true,mode:0o700})
fs.symlinkSync(process.env.TAICHU_PI_DIR,join(home,'.taichu/local-ai/pi'))
fs.mkdirSync(dir)
const store = workspace(dir,true)
store.save({op:'save',workspaceId:store.snapshot().workspaceId,id:'goal',base:0,goal:{text:'MARK-GOAL'},useInChat:true})
const turns=()=> JSON.parse(fs.readFileSync(join(dir,'workspace.taichu.json'))).turns ?? []
const key = crypto.randomUUID(), events=[], servers=[]
let stage='init', fail=false, slow=false, app, p
async function listen(server) {
  servers.push(server)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
function log(row) {
  const line = JSON.stringify({stage,...row})
  assert(!line.includes(key))
  fs.appendFileSync(join(out,'requests.jsonl'),line+'\n')
  events.push(JSON.parse(line))
}
const origin=await listen(createServer(async(req,res)=>{
  let body=''
  req.setEncoding('utf8')
  for await(const chunk of req) body+=chunk
  const data=body && JSON.parse(body)
  const other=req.url.startsWith('/alt/')
  const auth=other ? req.headers['x-lab']===key : req.headers.authorization==='Bearer '+key
  const list=req.url===(other?'/alt/engines':'/v1/models')
  const ok=auth && (list || req.url===(other?'/alt/answer':'/v1/chat/completions'))
  const malformed=other && ok && !list && (!data.history.every(([,text])=>typeof text==='string') || data.engine!=='beta' || !data.limit)
  const status=!ok?403:malformed?422:fail?400:200
  log({path:req.url,auth,status,body:data})
  if(status!==200) return res.writeHead(status).end(other?'{"fault":"refused"}':'{"error":{"message":"test"}}')
  if(list) return res.end(JSON.stringify(other?{ids:['beta']}:{data:[{id:'alpha'}]}))
  const probe=body.includes('Reply with the JSON object')
  const parts=probe?['{"ok":true}']:['已经','核对']
  res.writeHead(200,{'Content-Type':other?'application/x-ndjson':'text/event-stream'})
  for (const part of parts) {
    res.write(other?JSON.stringify({part})+'\n':'data: '+JSON.stringify({
      id:'a',object:'chat.completion.chunk',model:'alpha',choices:[{index:0,delta:{content:part},finish_reason:null}]
    })+'\n\n')
    await delay(slow?1700:140)
    if(res.destroyed) return
  }
  res.end(other?'{"end":true}\n':'data: {"id":"a","object":"chat.completion.chunk","model":"alpha","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
}))
const adapted=await listen(translate(origin+'/alt',key))
const api = action => p.evaluate(a=>window.taichu.model(a),action)
const button=name=>p.getByRole('button',{name,exact:true})
const field=()=>p.getByLabel('对话消息')
const engine=()=>p.locator('.engine').innerText()
async function launch() {
  app=await _electron.launch({args:['dist/desktop/main.js',dir,'--user-data-dir='+profile],
    env:{HOME:home,PATH:process.env.PATH,TAICHU_NODE:process.execPath}})
  p=await app.firstWindow()
  p.setDefaultTimeout(10500)
  await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1})
  await p.locator('.online').waitFor()
}
async function save(name,baseUrl,modelId,list=true) {
  const draft={name,baseUrl,modelId,key,provider:'OpenAI 兼容',id:''}
  if(list) {
    assert.deepEqual((await api({op:'list',draft})).ids,[modelId])
    assert.deepEqual(await api({op:'probe',draft}),{})
    assert(!JSON.stringify(events.at(-1)).includes('MARK-'))
  }
  const result=await api({op:'save',draft})
  assert(result.saved,JSON.stringify(result))
  return result.saved
}
async function use(id,name,bad=false) {
  const result=await api({op:'use',id})
  await p.locator('.engine').getByText(name,{exact:true}).waitFor()
  console.log(stage,result,await engine())
  assert.equal(!!result.error,bad)
}
async function send(text) {
  await field().fill(text)
  await field().press('Enter')
}
async function complete(n) {
  await button('发送消息').waitFor()
  assert.equal(turns().length,n)
  assert.equal(turns().at(-1).reply,'已经核对')
  assert(!fs.readFileSync(join(dir,'workspace.taichu.json'),'utf8').includes('MARK-FILE'))
}
try {
  await launch()
  stage='A'
  const a=await save('甲',origin+'/v1','alpha')
  await use(a,'甲')
  await p.locator('input[accept*=".txt"]').setInputFiles({name:'guide.txt',mimeType:'text/plain',buffer:Buffer.from('MARK-FILE')})
  await send('MARK-TEXT')
  await complete(1)
  for(const m of ['MARK-TEXT','MARK-FILE','MARK-GOAL']) assert(JSON.stringify(events.at(-1)).includes(m))
  stage='B-raw'
  const raw=await save('未适配',origin+'/alt','beta',false)
  await use(raw,'甲',true)
  await api({op:'remove',id:raw})
  stage='A-after-failure'
  await send('核对试片')
  await complete(2)
  assert(!JSON.stringify(events.at(-1)).includes('MARK-FILE'))
  stage='A-stop'
  slow=true
  await send('暂停试片')
  await p.getByText('已经',{exact:true}).last().waitFor()
  assert(await p.locator('.engine').isDisabled())
  await button('停止回复').click()
  await button('重试').waitFor()
  assert.equal(turns().length,2)
  slow=false
  stage='A-retry'
  await button('重试').click()
  await complete(3)
  stage='B'
  const b=await save('乙',adapted+'/v1','beta')
  await use(b,'乙')
  stage='B-chat'
  await send('核对试片')
  await complete(4)
  const wire=JSON.stringify(events.at(-1))
  assert(wire.includes('MARK-TEXT') && !wire.includes('MARK-FILE'))
  stage='B-fail'
  fail=true
  await send('重发试片')
  await button('重试').waitFor()
  assert.equal(turns().length,4)
  fail=false
  stage='B-retry'
  await button('重试').click()
  await complete(5)
  await p.screenshot({path:join(out,'model.png')})
  stage='B-reopen'
  await app.close()
  app=null
  await delay(3400)
  await launch()
  assert.equal((await engine()).trim(),'乙')
  console.log('reopen probes',events.filter(x=>x.stage===stage).length)
  await send('重开试片')
  await complete(6)
  stage='remove'
  await use(a,'甲')
  assert.deepEqual(await api({op:'remove',id:b}),{})
  const saved=fs.readFileSync(join(profile,'taichu-model.json'),'utf8')
  assert(!saved.includes(key))
  assert.equal(JSON.parse(saved).profiles.length,1)
  assert((await api({op:'use',id:b})).error)
  await send('回到甲')
  await complete(7)
  for(const s of ['A-stop','A-retry','B-chat','B-fail','B-retry']) assert.equal(events.filter(e=>e.stage===s).length,1)
  assert(events.every(e=>!e.body?.tools?.length))
  console.log('passed',turns().length,events.length)
} catch(e) {
  console.error(stage,(await p?.locator('body').innerText())?.slice(-450))
  throw e
} finally {
  await app?.close()
  for(const server of servers){server.closeAllConnections();server.close()}
  fs.rmSync(home,{force:true,recursive:true})
}
