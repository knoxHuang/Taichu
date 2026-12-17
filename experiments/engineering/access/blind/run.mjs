import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { _electron } from 'playwright-core'
import { fixture } from '../../../../tests/support.ts'

const out = resolve(process.argv[2] || '../blind-out')
const sample = JSON.parse(fs.readFileSync(join(out, 'frozen.json'), 'utf8'))
const digest = body => createHash('sha256').update(body).digest('hex')
const mark = (step, detail) => console.log(JSON.stringify({ step, ms: Math.round(performance.now()), detail }))
test('press sheet plan', async t => {
  const f = fixture(t)
  f.env.TAICHU_PI_DIR = 'disabled'
  delete f.env.TAICHU_PI_PORT
  delete f.env.TAICHU_VALIDATION
  const root = join(f.home, 'project')
  for (const dir of ['src/core','src/shared']) fs.cpSync(dir, join(root,dir), {recursive:true})
  const entry = join(root, 'src/core/main.ts')
  const seal = (...names) => {
    execFileSync(process.execPath,[resolve('experiments/engineering/access/seal.mjs'), ...names], {cwd:root, env:f.env})
    mark('seal',fs.readFileSync(join(root,'src/core/sealed.ts'),'utf8'))
  }
  async function desktop(stage, action) {
    const core = f.core(f.dir,'',entry)
    let app
    try {
      await core.ready
      const state = await f.cli('open', f.dir)
      assert.deepEqual(state.extensions,[])
      assert.deepEqual(state.panels.map(p=>p.title),stage === 'loaded' ? [sample.name] : [])
      app = await _electron.launch({args:['dist/desktop/main.js',f.dir,'--user-data-dir='+join(f.home, stage)], env:f.env})
      const page = await app.firstWindow()
      page.setDefaultTimeout(5000)
      const button = name => page.getByRole('button',{name,exact:true})
      const menu = page.getByRole('group',{name:'添加菜单'})
      const open = async () => {
        await button('添加').click()
        await menu.waitFor()
        return menu.getByRole('button',{name:sample.name})
      }
      const shot = name => page.screenshot({path:join(out,name+'.png'),scale:'css'})
      await page.getByLabel('对话消息').waitFor()
      const item = await open()
      await shot(stage)
      mark(stage,{menu:await menu.innerText(),records:state.records?.length ?? 0})
      if (stage !== 'loaded') assert.equal(await item.count(),0)
      if (action) await action({app, page, button, item, open, shot, state})
    } finally {
      if (app) await app.close()
      core.child.kill()
      await core.exit
    }
  }
  seal()
  await desktop('empty')
  assert.equal(f.manifest().records?.length ?? 0,0)
  mark('empty passed')
  if(process.argv.includes('--empty')) return
  seal('press')
  const input = JSON.stringify(sample.input)
  const readRecord = () => {
    const records = f.manifest().records
    assert.equal(records.length,1)
    const rec = records[0]
    assert.equal(rec.provider,'press')
    assert.equal(rec.version,1)
    assert.equal(rec.sha,digest(rec.body))
    assert.equal(rec.source,digest(input))
    assert.deepEqual(JSON.parse(rec.body), sample.expected)
    return rec
  }
  await desktop('loaded', async ({app, page, button, item, open, shot, state}) => {
    await item.click()
    const panel = page.getByRole('dialog',{name:sample.name})
    await panel.waitFor()
    const params = panel.getByLabel('结构化参数')
    const before = digest(fs.readFileSync(f.file))
    const submit = async (data,response,expected) => {
      await params.fill(data)
      // Replace only the OS modal. Exercise the actual menu, IPC, confirmation branch and writer.
      await app.evaluate(({dialog},response) => {
        globalThis.promptArgs = []
        dialog.showMessageBox = async (_win,args) => {
          globalThis.promptArgs.push(args)
          return {response}
        }
      },response)
      await button('核对并发布').click()
      await panel.getByText(expected,{exact:true}).waitFor()
      const args = await app.evaluate(() => globalThis.promptArgs)
      assert.deepEqual(args,[{message:sample.name+' · 发布独立记录？',detail:data,buttons:['取消','授权发布'],defaultId:0,cancelId:0}])
      mark(expected,{response,detail:data,records:f.manifest().records?.length ?? 0})
      if(expected !== '已发布') assert.equal(digest(fs.readFileSync(f.file)),before)
    }
    await submit(input,0,'任务已取消，未发布结果。')
    await shot('cancel')
    await submit(JSON.stringify({...sample.input,...sample.invalid}),1,'输入或产物校验失败。')
    await shot('invalid')
    await submit(input,1,'已发布')
    const record = readRecord()
    await panel.getByText(record.body,{exact:true}).waitFor()
    mark('published',record)
    await shot('published')
    await button('停用此包').click()
    await panel.waitFor({state:'detached'})
    assert.equal(await (await open()).count(),0)
    await shot('disabled')
    const [p] = (await f.cli('open',f.dir)).panels
    assert.equal(p.enabled,false)
    assert.notEqual(p.generation,state.panels[0].generation)
    process.env.HOME = f.home
    const { request } = await import('../../../../src/shared/client.ts')
    await assert.rejects(request(f.dir, {op:'panel',mode:'publish',input,id:'press',generation:state.panels[0].generation,
      epoch:state.epoch,workspaceId:state.workspaceId,command:crypto.randomUUID(),base:state.revision}),{message:'DENIED'})
    assert.deepEqual(readRecord(),record)
    mark('disabled, old generation denied')
  })
  fs.renameSync(join(root,'src/core/packs/press.ts'),join(f.home,'removed.ts'))
  seal()
  await desktop('removed',async ({state}) => {
    assert.deepEqual(state.records,[readRecord()])
    await f.cli('save',f.dir,'缺包复开')
    assert.equal(f.manifest().goal.text,'缺包复开')
    assert.deepEqual(state.records,[readRecord()])
    fs.copyFileSync(f.file,join(out,'reopened.json'))
    mark('reopened and saved',readRecord())
  })
})

if (!process.argv.includes('--empty')) test('press boundaries', async () => {
  const {default: pack} = await import('../../../../src/core/packs/press.ts')
  const {input, invalid} = sample
  for (const patch of [invalid,{quantity:0},{rotate:'true'},{card:null},{gap:-1},{extra:1}])
    assert.equal(pack.valid({...input,...patch}),false)
  const cases = [
    [{...input,rotate:false},{rotation:0,columns:4,rows:4,perSheet:16,sheets:37,extra:11}],
    [{...input,paper:{w:116,h:80,margin:10},quantity:1},{rotation:0,columns:1,rows:1,perSheet:1,sheets:1,extra:0}],
  ]
  for (const [job,expected] of cases) {
    assert.ok(pack.valid(job))
    const pending = pack.run(job)
    assert.ok(pending instanceof Promise)
    const body = await pending
    assert.deepEqual(JSON.parse(body),expected)
    assert.ok(pack.verify(job,body))
    assert.equal(pack.verify(job,JSON.stringify({...expected,sheets:0})),false)
  }
  mark('6 rejected inputs, 2 valid variants, 2 tampered plans rejected')
})
