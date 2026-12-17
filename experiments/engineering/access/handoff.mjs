import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { _electron } from 'playwright-core'
import { fixture } from '../../../tests/support.ts'
const root=import.meta.dirname
const spec=JSON.parse(fs.readFileSync(join(root,'loom.json')))
const out=resolve(process.argv[2])
fs.mkdirSync(out,{recursive:true})
const sha=body=>createHash('sha256').update(body).digest('hex')
test('Pi panel, two edits, downstream, physical removal and restore',async t=>{
  const f=fixture(t)
  const server=createServer(async(req,res)=>{
    let msg=''
    for await (const b of req) msg+=b
    const data=JSON.parse(msg)
    console.log('Pi',data.model,JSON.stringify(data.messages.at(-1)),data.tools?.length??0)
    assert(!data.tools?.length)
    assert(msg.includes(spec.action))
    const text=JSON.stringify(spec.input)
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.end('data: '+JSON.stringify({id:'a',object:'chat.completion.chunk',model:'panel',choices:[{index:0,delta:{content:text},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  Object.assign(f.env,{TAICHU_PI_PORT:String(server.address().port),TAICHU_PI_MODEL_ID:'panel'})
  const copy=join(f.home,'build')
  for(const dir of ['src/core','src/shared']) fs.cpSync(dir,join(copy,dir),{recursive:true})
  const records=()=>f.manifest().records??[]
  const read=record=>{
    const actual=records().find(r=>r.id===record.id)
    assert.deepEqual(actual,record)
    assert.equal(sha(actual.body),record.sha)
    return actual.body
  }
  let old,second
  for(const [phase,packs] of [['all',['loom','count','press']],['removed',['count','press']],['empty',[]],['restore',['loom']]]) {
    if(phase==='removed'){
      for(const name of ['loom','drawdown'])fs.renameSync(join(copy,'src/core/packs/'+name+'.ts'),join(f.home,name+'.ts'))
      delete f.env.TAICHU_PI_PORT
      f.env.TAICHU_PI_DIR='disabled'
    }
    if(phase==='restore') for(const name of ['loom','drawdown'])fs.renameSync(join(f.home,name+'.ts'),join(copy,'src/core/packs/'+name+'.ts'))
    execFileSync(process.execPath,[join(root,'seal.mjs'),...packs],{cwd:copy})
    const core=f.core(f.dir,'',join(copy,'src/core/main.ts'))
    await core.ready
    const app=await _electron.launch({args:['dist/desktop/main.js',f.dir,'--user-data-dir='+join(f.home,phase)],env:f.env})
    const p=await app.firstWindow()
    try {
      p.setDefaultTimeout(5500)
      await p.locator('.online').waitFor()
      await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1;dialog.showMessageBox=async()=>({response:0})})
      const b=name=>p.getByRole('button',{name,exact:true})
      const ink=p.getByLabel('结构化参数')
      const menu=async()=>{
        await b('添加').click()
        await p.getByRole('group',{name:'添加菜单'}).waitFor()
      }
      await menu()
      console.log(phase,await p.getByRole('group',{name:'添加菜单'}).innerText(),records().length)
      assert.equal(await b(spec.title).count(),+packs.includes('loom'))
      assert.equal(await b('统计各列').count(),+packs.includes('count'))
      await p.screenshot({path:join(out,phase+'.png'),scale:'css'})
      const publish=async(expected)=>{
        const n=records().length
        await b('核对并发布').click()
        await p.getByText('已发布',{exact:true}).waitFor()
        for(let i=0;i<60&&records().length===n;i++)await p.waitForTimeout(25)
        assert.equal(records().length,n+1)
        const r=records().at(-1)
        if(expected!==undefined)assert.equal(r.body,expected)
        console.log('published',r.id,r.provider,r.source,r.sha)
        return r
      }
      const permit=()=>app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1})})
      if(phase==='all'){
        await b(spec.title).click()
        await p.getByLabel('操作要求').fill(spec.action)
        await b('发送要求，生成参数').click()
        await p.getByText('请核对参数').waitFor()
        assert.deepEqual(JSON.parse(await ink.inputValue()),spec.input)
        await b('核对并发布').click()
        await p.getByText(/已取消/).waitFor()
        assert.equal(records().length,0)
        await permit()
        old=await publish(spec.expected)
        const edit=structuredClone(spec.input)
        edit.lifts[0].push(2)
        await ink.fill(JSON.stringify(edit))
        second=await publish()
        assert.notEqual(old.sha,second.sha)
        assert.equal(read(old),spec.expected)
        await p.screenshot({path:join(out,'edited.png'),scale:'css'})
        await b('停用此包').click()
        await ink.waitFor({state:'hidden'})
        await menu()
        assert.equal(await b(spec.title).count(),0)
        assert.equal(await b('印刷拼版单').count(),1)
        await p.screenshot({path:join(out,'disabled.png'),scale:'css'})
      }
      if(packs.includes('count')){
        await permit()
        await b('统计各列').click()
        const ref=phase==='all'?old:second
        await ink.fill(JSON.stringify(read(ref)))
        const result=await publish(JSON.stringify(phase==='all'?spec.counts:[4,6,2,6]))
        assert.equal(read(old),spec.expected)
        console.log('consumer',ref.id,result.body)
      }
      if(phase==='empty'||phase==='restore'){
        assert.equal(records().length,4)
        assert.equal(read(old),spec.expected)
        read(second)
        assert.deepEqual((await f.cli('open',f.dir)).records,records())
      }
    }catch(e){console.error((await p.locator('body').innerText()).slice(-600));throw e}
    finally{await app.close();core.child.kill();await core.exit}
  }
  fs.writeFileSync(join(out,'records.json'),JSON.stringify(records(),null,2))
})
