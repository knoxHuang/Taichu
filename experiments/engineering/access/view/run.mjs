import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { test } from 'node:test'
import { _electron } from 'playwright-core'
import { fixture } from '../../../../tests/support.ts'

const [mode, out] = process.argv.slice(2)
assert.ok(['text','grid','shared'].includes(mode))
const start = JSON.stringify({name:'波纹A',threading:[1,2,3,2],lifts:[[1,3],[2],[1,2]],repeat:2})
const changed = start.replace('[1,3]', '[1,3,2]')
const rows = '1,1,1,1,1\n2,0,1,0,1\n3,1,1,0,1\n4,1,1,1,1\n5,0,1,0,1\n6,1,1,0,1\n'
const csv = 'pick,w1,w2,w3,w4\n' + rows
const hash = s => createHash('sha256').update(s).digest('hex')

test('panel ' + mode, {timeout:30000}, async t => {
  const f = fixture(t)
  f.env = { HOME:f.home, PATH:process.env.PATH, TAICHU_NODE:process.execPath, TAICHU_PI_DIR:'disabled' }
  const core = f.core()
  await core.ready
  const app = await _electron.launch({
    args:['dist/desktop/main.js', f.dir, '--disable-background-networking', '--user-data-dir='+join(f.home,'profile')],
    env:f.env,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e=>errors.push(String(e)))
    await app.evaluate(({dialog})=>{
      globalThis.calls = []
      dialog.showMessageBox = async (_, options) => {
        const response = globalThis.calls.length === 0 ? 0 : 1
        globalThis.calls.push({...options,response})
        return { response, checkboxChecked:false }
      }
    })
    const button = name => page.getByRole('button',{name,exact:true})
    const click = name => button(name).click()
    const field = page.getByLabel('结构化参数')
    const shot = step => page.screenshot({path:join(out,mode+'-'+step+'.png'), scale:'css', animations:'disabled'})
    const open = async title => {
      await click('添加')
      await click(title)
      await field.waitFor()
      return field.inputValue()
    }
    const close = async () => {
      await click('关闭面板')
      await field.waitFor({state:'detached'})
    }
    const initial = await open('织纹排版')
    assert.equal(initial, start.replace('"repeat":2','"repeat":1'))
    const cell = button('第1纬第2综')
    async function edit() {
      await field.fill(start)
      if (mode === 'text') {
        assert.equal(await cell.count(),0)
        await field.fill(changed)
      } else {
        assert.equal(await cell.getAttribute('aria-pressed'),'false')
        await cell.click()
        assert.equal(await cell.getAttribute('aria-pressed'),'true')
      }
      assert.equal(await field.inputValue(),changed)
    }
    await field.fill('{')
    assert.equal(await cell.count(),0)
    await edit()
    await shot('edit')
    await close()
    const other = await open('统计各列')
    assert.equal(other, JSON.stringify('pick,w1\n1,1\n'))
    assert.equal(await cell.count(),0)
    await field.fill('"pick,w1\\n1,0\\n"')
    await close()
    const reopened = await open('织纹排版')
    console.log(JSON.stringify({mode,initial,start,changed,other,reopened}))
    assert.equal(reopened, mode==='shared' ? changed : initial)
    await shot('reopen')
    if (mode!=='shared') await edit()
    if (mode!=='text') assert.equal(await cell.getAttribute('aria-pressed'),'true')
    await click('核对并发布')
    await page.getByText('任务已取消，未发布结果。',{exact:true}).waitFor()
    assert.equal(f.manifest().records?.length ?? 0,0)
    assert.equal(await field.inputValue(),changed)
    await click('核对并发布')
    await page.getByText('已发布',{exact:true}).waitFor()
    assert.equal(await page.locator('dialog pre').textContent(),csv)
    await shot('publish')
    await close()
    assert.equal(await open('统计各列'), mode==='shared' ? '"pick,w1\\n1,0\\n"' : other)
    await field.fill(JSON.stringify(csv))
    await click('核对并发布')
    await page.getByText('已发布',{exact:true}).waitFor()
    await shot('count')
    const calls = await app.evaluate(()=>globalThis.calls)
    const records = f.manifest().records
    console.log(JSON.stringify({calls,records,errors}))
    assert.deepEqual(calls.map(c=>[c.detail,c.response]),[[changed,0],[changed,1],[JSON.stringify(csv),1]])
    for(const call of calls) {
      assert.deepEqual(call.buttons,['取消','授权发布'])
      assert.equal(call.defaultId,0)
      assert.equal(call.cancelId,0)
    }
    assert.deepEqual(records.map(r=>[r.provider,r.source,r.sha,r.body]), [
      ['loom',hash(changed),hash(csv),csv],
      ['count',hash(JSON.stringify(csv)),hash('[4,6,2,6]'),'[4,6,2,6]'],
    ])
    assert.deepEqual(errors,[])
  } finally {
    await app.close()
  }
})
