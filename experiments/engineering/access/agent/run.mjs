import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFileSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { request } from '../../../../src/shared/client.ts'
import { setTimeout as sleep } from 'node:timers/promises'

const out = mkdtempSync(join(process.argv[2] || '/tmp', 'ag-'))
console.log(out)
const dir = join(out, 'work')
const trace = join(out, 'trace.jsonl')
writeFileSync(trace, '')
const events = () => readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(x => JSON.parse(x))
const record = event => appendFileSync(join(out, 'events.jsonl'),JSON.stringify({ at: Date.now(), ...event })+'\n')
const model = 'route-fixed'
const requests = []
const responses = []
const server = createServer(async (req,res) => {
  let body = ''
  for await (const part of req) body += part
  const data = JSON.parse(body)
  const id = requests.length
  record({ id, path:req.url, data })
  requests.push(data)
  const reply = (content,status=200) => {
    record({ id, content, status, disconnected:res.destroyed })
    if (status !== 200) return res.writeHead(status).end('{"error":{"message":"synthetic"}}')
    const message = { role:'assistant', content }
    const choice = { index:0, finish_reason:'stop', ...(data.stream ? {delta:message} : {message}) }
    const payload = JSON.stringify({ id:String(id), model, object:data.stream?'chat.completion.chunk':'chat.completion', choices:[choice] })
    res.writeHead(status,{'Content-Type':data.stream?'text/event-stream':'application/json'})
    res.end(data.stream?'data: '+payload+'\n\ndata: [DONE]\n\n':payload)
  }
  responses.push(reply)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const port = server.address().port
const env = {
  PATH:process.env.PATH, HOME:out, TRACE:trace, TAICHU_NODE:process.execPath,
  TAICHU_PI_DIR:process.env.TAICHU_PI_DIR || join(process.env.HOME,'.taichu/local-ai/pi'),
  TAICHU_PI_PORT:String(port), TAICHU_PI_MODEL_ID:model, TAICHU_VALIDATION:'1'
}
process.env.HOME = out
const core = spawn(process.execPath,['--import','./experiments/engineering/access/agent/observe.mjs','dist/core/main.js',dir,'--init'], {env,stdio:['ignore','pipe','inherit']})
let app,p
const snap = async () => (await request(dir,{op:'open'})).snapshot
const turns = () => JSON.parse(readFileSync(join(dir,'workspace.taichu.json'),'utf8')).turns || []
let count = 0
async function next(route, pattern) {
  const i = count++
  for(let j=0;j<400&&!requests[i];j++) await sleep(20)
  const data = requests[i]
  assert(data,'Missing '+route+' '+i+' '+pattern)
  assert.equal(data.model,model)
  assert.equal(data.stream,route==='pi')
  assert(!data.tools?.length)
  assert.equal(data.messages.at(-1).role,'user')
  assert.equal(Array.isArray(data.messages.at(-1).content),route==='pi')
  if (route==='direct') assert.equal(typeof data.messages.at(-1).content,'string')
  assert.match(JSON.stringify(data.messages.at(-1)),pattern)
  return responses[i]
}
try {
  await once(core.stdout,'data')
  app = await _electron.launch({args:['dist/desktop/main.js',dir,'--user-data-dir='+join(out,'profile'),'-ApplePersistenceIgnoreState','YES'],env})
  p = await app.firstWindow()
  p.setDefaultTimeout(8000)
  await app.evaluate(({ BrowserWindow, dialog })=>{
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  const button = name => p.getByRole('button',{ name,exact:true })
  const click = name => button(name).click()
  const selector = p.getByRole('combobox',{name:'选择 Agent'})
  const send = async text => {
    const field = p.getByRole('textbox',{name:'对话消息'})
    await field.fill(text)
    await field.press('Enter')
  }
  async function chat(route,text) {
    await send(text)
    const value = '回应-'+text
    ;(await next(route,new RegExp(text)))(value)
    await p.locator('.answer').last().getByText(value,{exact:true}).waitFor()
    await button('发送消息').waitFor()
    assert.equal(turns().at(-1).reply,value)
  }
  await p.locator('.online').waitFor()
  assert.match((await snap()).agent.name,/Pi 1.10.0/)
  await chat('pi','起始问候')
  await p.screenshot({path:join(out,'initial.png')})
  assert.equal(await selector.count(),1,'Agent selector adjacent to model')
  assert.equal(await selector.inputValue(),'pi')
  const draws = () => events().filter(e=>e.draw)
  async function state(route) {
    const s = await snap()
    assert.equal(s.agent.kind,route)
    assert.equal(s.agent.modelId,model)
    assert.equal(s.agent.port,port)
    assert.equal(await selector.inputValue(),route)
    assert.equal((await p.locator('.model .engine .cut').innerText()).trim(),model)
    record({ state:s.agent, turns:turns().length, draws:draws().length })
  }
  async function busy(agent) {
    const {workspaceId,epoch} = await snap()
    await assert.rejects(request(dir,{op:'agent',workspaceId,epoch,agent}),/MODEL_BUSY/)
    assert.equal(requests.length,count)
    record({blocked:agent})
  }
  async function canvas(red,amount,label) {
    const data = await p.locator('canvas').evaluate(c=>Array.from(c.getContext('2d').getImageData(0,0,16,16).data))
    record({label,draws:draws().length,rgba:data})
    assert.equal(draws().length,amount)
    assert.deepEqual(data,Array(256).fill([red,0,0,255]).flat())
  }
  async function switchTo(route,from,fail=false) {
    await selector.selectOption(route)
    const probe = await next(route,/Reply with the JSON object/)
    assert.equal((await snap()).agent.kind,from)
    probe('{"ok":true}',fail?400:200)
    if(fail) await p.getByText(/模型连接失败/).waitFor()
    await p.waitForFunction(r=>{
      const el=document.querySelector('[aria-label="选择 Agent"]')
      return el&&!el.disabled&&el.value===r
    },fail?from:route)
    await state(fail?from:route)
  }
  async function race(route,order) {
    const before=turns().length
    const id=route+'-'+order
    await send('竞态-'+id)
    const older=await next(route,new RegExp(id))
    assert(await selector.isDisabled())
    await busy(route==='pi'?'direct':'pi')
    await click('停止回复')
    await p.getByText('已停止回复').waitFor()
    assert.equal(turns().length,before)
    await click('重试')
    const newer=await next(route,new RegExp(id))
    const a = requests.at(-2).messages.at(-1)
    const b = requests.at(-1).messages.at(-1)
    assert.deepEqual(a,b)
    if(order==='early') {
      older('旧结果-'+id)
      await sleep(180)
      assert.equal(turns().length,before)
      assert(await selector.isDisabled())
    }
    newer('新结果-'+id)
    await p.locator('.answer').last().getByText('新结果-'+id,{exact:true}).waitFor()
    if(order==='late') older('旧结果-'+id)
    await sleep(200)
    assert.equal(turns().length,before+1)
    assert.equal(turns().at(-1).reply,'新结果-'+id)
    assert(!JSON.stringify(turns()).includes('旧结果'))
    await state(route)
  }
  async function exercise(route) {
    const other = route==='pi'?'direct':'pi'
    const initial=draws().length
    await state(route)
    await chat(route,'你好'+route)
    await send('把音量调到 3')
    await p.locator('.answer').last().getByText(/没有可用/).waitFor()
    await canvas(50,initial,route+' missing')
    assert.equal(requests.length,count)
    const before=turns().length
    await send('把亮度调到 3')
    const choose=await next(route,/选择一个匹配的画布动作/)
    choose('{"action":"gain"}')
    const forged=await next(route,/根据用户请求生成控件/)
    forged('{"action":"gain","type":"slider","value":3,"authorized":true}')
    await p.getByText('输入或产物校验失败。').waitFor()
    assert.equal(await button('授权并应用').count(),0)
    assert.equal(turns().length,before)
    await canvas(50,initial,route+' forged')
    const proposal = async () => {
      await send('把亮度调到 3')
      const select = await next(route,/选择一个匹配的画布动作/)
      select('{"action":"gain"}')
      const propose = await next(route,/根据用户请求生成控件/)
      propose('{"action":"gain","type":"slider","value":3}')
      await button('拒绝').waitFor()
      await busy(other)
      await canvas(50,initial,route+' review')
    }
    await proposal()
    await click('拒绝')
    await button('拒绝').waitFor({state:'hidden'})
    await canvas(50,initial,route+' rejected')
    await click('首页')
    await proposal()
    await click('授权并应用')
    const reply = await next(route,/Verified canvas red channel: 150/)
    await busy(other)
    await canvas(150,initial+1,route+' authorized')
    reply('{"action":"gain","type":"slider","value":2}')
    await p.getByText(new RegExp('已回传 '+(route==='pi'?'Pi':'Direct'))).waitFor()
    await canvas(150,initial+1,route+' feedback')
    await click('撤销应用')
    await p.getByText('已撤销本次应用。').waitFor()
    await canvas(50,initial+2,route+' undo')
    await click('首页')
    await race(route,'early')
    await race(route,'late')
  }
  const {workspaceId,epoch}=await snap()
  await assert.rejects(request(dir,{op:'agent',workspaceId,epoch,agent:'unknown'}),/DENIED/)
  await exercise('pi')
  await switchTo('direct','pi',true)
  await chat('pi','保留服务甲')
  await switchTo('direct','pi')
  await exercise('direct')
  await switchTo('pi','direct',true)
  await chat('direct','保留服务乙')
  await switchTo('pi','direct')
  await chat('pi','回到默认')
  await state('pi')
  const launches=events().filter(e=>e.pid)
  assert(launches.every(e=>e.rpc&&e.noTools))
  assert.equal(launches.length,requests.filter(r=>r.stream).length)
  assert.equal(requests.length,count)
  assert.deepEqual(draws().map(d=>d.draw.value),[3,1,3,1])
  console.log({count,pi:launches.length,direct:count-launches.length,draws:draws().length,turns:turns().length})
} catch(e) {
  console.error(e)
  if(p) console.error((await p.locator('body').innerText()).slice(-500))
  throw e
} finally {
  await app?.close()
  core.kill()
  server.closeAllConnections()
  server.close()
}
