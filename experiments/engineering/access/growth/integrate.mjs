import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {renameSync} from 'node:fs'
import {join} from 'node:path'
import {_electron} from 'playwright-core'
import {fixture} from '../../../../tests/support.ts'
import captions from './captions.ts'

test('frozen host: reject, deny, publish, remove, reopen',async t=>{
  const f=fixture(t)
  const expected='[["b","a",2],["b","c",2]]'
  const large={cues:Array.from({length:24},(_,i)=>({id:String.fromCharCode(97+i).repeat(12),start:0,end:86400000}))}
  const bytes=Buffer.byteLength(await captions.run(large))
  assert.ok(bytes>8192 && JSON.stringify(large).length<4000)
  console.log('valid expansion',JSON.stringify(large).length,bytes)
  let saved
  for(const stage of ['full','removed']){
    if(stage==='removed'){
      renameSync('src/core/packs/captions.ts','captions.off')
      execFileSync(process.execPath,['experiments/engineering/access/seal.mjs','loom','count','press'])
    }
    const core=f.core()
    let app
    try{
      await core.ready
      const state=await f.cli('open',f.dir)
      console.log(stage,state.panels.map(p=>p.id))
      assert.equal(state.panels.length,stage==='full'?4:3)
      app=await _electron.launch({args:['dist/desktop/main.js',f.dir,'--user-data-dir='+join(f.home,stage)],env:f.env})
      const p=await app.firstWindow()
      p.setDefaultTimeout(6000)
      const button=name=>p.getByRole('button',{name,exact:true})
      await p.locator('.online').waitFor()
      await button('添加').click()
      await p.getByRole('group',{name:'添加菜单'}).waitFor()
      if(stage==='removed'){
        assert.equal(await button(captions.title).count(),0)
        assert.deepEqual(state.records,[saved])
        assert.equal(createHash('sha256').update(state.records[0].body).digest('hex'),saved.sha)
        console.log('reopened',saved.sha)
        await button('统计各列').click()
      }else await button(captions.title).click()
      const input=p.getByLabel('结构化参数')
      await input.waitFor()
      const publish=async (accept,ok)=>{
        await app.evaluate(({dialog},response)=>{dialog.showMessageBox=async()=>({response})},+accept)
        await button('核对并发布').click()
        const status=p.locator('dialog[open] [role=status]')
        await status.filter({hasText:/./}).waitFor()
        await p.waitForFunction(()=>!document.querySelector('dialog[open] .primary').disabled)
        const result=await status.innerText()
        console.log('receipt',result)
        assert.equal(result==='已发布',ok)
      }
      if(stage==='full'){
        await input.fill(captions.example)
        await publish(false,false)
        await input.fill('{"cues":[]}')
        await publish(true,false)
        await input.fill(JSON.stringify(large))
        await publish(true,false)
        assert.equal(f.manifest().records?.length??0,0)
        await input.fill(captions.example)
        await publish(true,true)
        ;[saved]=f.manifest().records
        assert.equal(saved.body,expected)
        assert.equal(saved.provider,'captions')
        console.log('published',saved.body,saved.sha)
      }else{
        await publish(true,true)
        const records=f.manifest().records
        assert.equal(records.length,2)
        assert.deepEqual(records[0],saved)
        assert.equal(records[1].body,'[1]')
      }
    }finally{
      await app?.close()
      core.child.kill()
      await core.exit
    }
  }
})
