import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture } from '../../../tests/support.ts'

test('one old project: select, chat, fine-tune, freeze, offline reopen and look for undo',async t=>{
  const f=fixture(t)
  const out=process.argv[2]
  fs.mkdirSync(out,{recursive:true})
  const initial=f.core()
  await initial.ready
  await f.cli('save',f.dir,'旧项目 · 保留初始指令')
  initial.child.kill()
  await initial.exit
  const original=f.manifest()
  const replies=['{"action":"gain"}','{"action":"gain","type":"slider","value":2}','{"ok":true}']
  const prompts=[]
  const server=createServer(async(req,res)=>{
    let raw=''
    for await (const chunk of req) raw+=chunk
    const data=JSON.parse(raw)
    assert(!data.tools?.length)
    const content=replies[prompts.length]
    prompts.push(data.messages.at(-1).content[0].text)
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.end('data: '+JSON.stringify({id:'r',object:'chat.completion.chunk',model:'demo',choices:[{index:0,delta:{content},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  f.env.TAICHU_VALIDATION='1'
  f.env.TAICHU_PI_PORT=String(server.address().port)
  let first
  for(const stage of ['create','reopen']){
    if(stage==='reopen'){delete f.env.TAICHU_PI_PORT; f.env.TAICHU_PI_DIR='disabled'}
    const core=f.core()
    await core.ready
    const app=await _electron.launch({args:['dist/desktop/main.js',f.dir,'--user-data-dir='+join(f.home,stage)],env:f.env})
    const p=await app.firstWindow()
    p.setDefaultTimeout(7000)
    const b=name=>p.getByRole('button',{name,exact:true})
    const red=()=>p.locator('canvas').evaluate(e=>e.getContext('2d').getImageData(0,0,1,1).data[0])
    try{
      await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1})
      await b('添加').click()
      await p.getByRole('group',{name:'添加菜单'}).getByText('亮度预览').click()
      await p.locator('.liveControl input:enabled').waitFor()
      assert.equal(await red(),50)
      if(stage==='create'){
        await p.getByLabel('对话消息').fill('把画面调亮一点')
        await p.getByLabel('对话消息').press('Enter')
        const slider=p.getByRole('slider',{name:'候选亮度'})
        await slider.waitFor()
        assert.equal(await slider.inputValue(),'2')
        await slider.press('ArrowRight')
        assert.equal(await slider.inputValue(),'3')
        assert.equal(await red(),50)
        await b('授权并应用').click()
        await p.getByText(/已回传 Pi/).waitFor()
        assert.equal(await red(),150)
        await b('冻结快照').click()
        await p.locator('.artifact').first().waitFor()
        first=f.manifest().artifacts[0]
      }
      assert.deepEqual(f.manifest().artifacts,[first])
      assert.deepEqual(f.manifest().goal,original.goal)
      assert.equal(f.manifest().workspaceId,original.workspaceId)
      const bytes=fs.readFileSync(join(f.dir,'.taichu-artifacts',first.id+'.rgba'))
      assert.deepEqual(bytes,Buffer.alloc(1024,Buffer.from([150,0,0,255])))
      assert.equal(createHash('sha256').update(bytes).digest('hex'),first.sha)
      const undo=await b('撤销应用').count()
      console.log(stage,{undo,red:await red(),sha:first.sha,turns:f.manifest().turns.length})
      assert.equal(undo,stage==='create'?1:0)
      await p.screenshot({path:join(out,stage+'.png'),scale:'css'})
    }finally{await app.close();core.child.kill();await core.exit}
  }
  assert.equal(prompts.length,3)
  assert.match(prompts[2],/red channel: 150/)
  console.log(prompts)
})
