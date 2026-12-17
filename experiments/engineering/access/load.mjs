import { test } from 'node:test'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { fixture, isolatedHost } from '../../../tests/support.ts'
import { join } from 'node:path'
import fs from 'node:fs'
test('validation host, rapid input and missing packages',async t=>{
  const f=fixture(t)
  f.env.TAICHU_PI_DIR='disabled'
  const {entry,root}=isolatedHost(f,'tests/extensions/preview','tests/extensions/archive')
  for(const phase of ['both','gone']) {
    if(phase==='gone')fs.renameSync(root,root+'-removed')
    const c=f.core(f.dir,'',entry)
    await c.ready
    const app=await _electron.launch({args:['dist/desktop/main.js',f.dir,'--user-data-dir='+join(f.home,phase)],env:f.env})
    const p=await app.firstWindow()
    p.setDefaultTimeout(5000)
    const b=name=>p.getByRole('button',{name,exact:true})
    try {
      await p.locator('.online').waitFor()
      await b('添加').click()
      const menu=p.getByRole('group',{name:'添加菜单'})
      console.log(phase,await menu.innerText())
      if(phase==='gone'){
        assert.equal(await menu.getByText('亮度预览').count(),0)
        assert.equal((await f.cli('open',f.dir)).artifacts.length,1)
        await p.keyboard.press('Escape')
        continue
      }
      await menu.getByText('亮度预览').click()
      const range=p.locator('.liveControl input[type=range]:enabled')
      await range.waitFor()
      const measure=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getOSProcessId())
      const pid=await measure()
      const start=performance.now()
      const gap=await range.evaluate(async e=>{
        const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
        const start=performance.now()
        for(let i=0;i<80;i++){
          set.call(e,String(i%4+1))
          e.dispatchEvent(new Event('input',{bubbles:true}))
        }
        await new Promise(r=>requestAnimationFrame(r))
        return performance.now()-start
      })
      await p.getByText(/R 200/).waitFor()
      console.log('80 events to red=200',Math.round(performance.now()-start),'ms, first RAF',Math.round(gap))
      const px=()=>p.locator('canvas').evaluate(e=>e.getContext('2d').getImageData(0,0,1,1).data[0])
      assert.equal(await px(),200)
      await b('冻结快照').click()
      await p.locator('.artifact').first().waitFor()
      assert.equal(f.manifest().artifacts.length,1)
      await b('能力').click()
      const generations=new Set()
      for(let i=0;i<6;i++){
        await b('停用').click()
        await b('启用').waitFor()
        assert.equal(await p.locator('canvas').count(),0)
        await b('启用').click()
        await p.locator('canvas').waitFor({state:'attached'})
        generations.add((await f.cli('open',f.dir)).extensions.find(p=>p.id==='preview').generation)
      }
      assert.equal(generations.size,6)
      assert.equal(await measure(),pid)
      console.log('cycles',generations.size,'canvas',await p.locator('canvas').count(),'artifacts',f.manifest().artifacts.length)
    }finally{await app.close();c.child.kill();await c.exit}
  }
})
