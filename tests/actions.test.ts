import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { _electron } from 'playwright-core'
import { actionHost, fixture } from './support.ts'
import { bundleActions } from '../scripts/bundle-actions.ts'
import { request } from '../src/shared/client.ts'
import { parse } from '../src/shared/manifest.ts'
import { compute } from '../src/core/records.ts'
import probe from './fixtures/record.ts'
import type { Snapshot } from '../src/shared/protocol.ts'

function local(t: TestContext) {
  const f = fixture(t)
  const home = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    process.env.HOME = home
  })
  f.env.TAICHU_PI_DIR = 'disabled'
  return f
}
const expected = 'b'
const inputs = (count: number) => JSON.stringify({ id: 'a', count })
test('standalone computation checks exact byte budget and refuses incorrect output', async () => {
  const run = (data: string, pack: import('../src/core/pack.ts').Pack = probe) =>
    compute(pack, data, new AbortController().signal)
  assert.equal((await run(inputs(65536))).length, 65536)
  for (const wrong of ['aa', 'b'])
    await assert.rejects(run(inputs(1), { ...probe, run: async () => wrong }), /BAD_OUTPUT/)
  let started = false
  await assert.rejects(
    run(inputs(65537), {
      ...probe,
      async run() {
        started = true
        return ''
      },
    }),
    /OUTPUT_LIMIT/,
  )
  assert.equal(started, false)
  await assert.rejects(
    run(inputs(1), {
      ...probe,
      async run() {
        return '错'.repeat(22000)
      },
    }),
    /OUTPUT_LIMIT/,
  )
  await assert.rejects(
    run(inputs(1), {
      ...probe,
      async run() {
        return '[]'
      },
    }),
    /BAD_OUTPUT/,
  )
})
test('three independent actions share tickets, receipts, large files and cold reads without code', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first', 'third', 'second')
  const core = f.core(f.dir, '', entry)
  await core.ready
  const s: Snapshot = await f.cli('open', f.dir)
  const { workspaceId } = s
  assert.equal(s.extensions!.length, 3)
  for (const p of s.extensions!) {
    assert.ok(p.kind === 'record' && p.ready)
    const r = await f.cli('run', f.dir, p.action, JSON.stringify({ id: p.id, count: 1 }))
    assert.equal(r.artifact.provider, p.id)
    assert.equal(r.artifact.action, p.action)
    assert.equal(r.artifact.kind, 'txt')
    assert.equal(r.artifact.format, 1)
    assert.equal((await f.cli('result', f.dir, r.artifact.id)).body, p.id)
  }
  const command = 'large'
  const run = (input: string) => ['run', f.dir, 'first', input, '--id', command, '--revision', '0']
  await f.rejects('ACTION_INPUT', ...run('{"id":"b","count":1,"grant":true}'))
  await f.rejects('INPUT_LIMIT', ...run('a'.repeat(4001)))
  await f.rejects('OUTPUT_LIMIT', ...run(inputs(65537)))
  assert.equal(f.manifest().artifacts.length, 3)
  const { artifact: a } = await f.cli(...run(inputs(11317)))
  assert.equal(a.bytes, 11317)
  assert.equal((await f.cli(...run(inputs(11317)))).replayed, true)
  await f.rejects('ID_MISMATCH', ...run(inputs(1)))
  const before = f.manifest()
  assert.equal(before.artifacts.length, 4)
  assert.ok(!JSON.stringify(before).includes('aaaaaaaaaaaa'))
  const p = s.extensions![0]
  const intent = {
    workspaceId,
    target: workspaceId,
    action: p.action,
    generation: p.generation,
    command: 'stale',
    revision: 0,
    input: inputs(1),
  }
  const permit = () => request(f.dir, { op: 'authorize', intent })
  const { ticket } = await permit()
  await request(f.dir, { op: 'toggle', workspaceId, generation: p.generation, enable: false })
  await assert.rejects(request(f.dir, { op: 'execute', ticket: ticket! }), /DENIED/)
  await assert.rejects(permit(), /DISABLED/)
  core.child.kill()
  await core.exit
  bundleActions(f.home, [])
  fs.renameSync(join(f.home, 'src/core/packs'), join(f.home, 'removed'))
  await f.core(f.dir, '', entry).ready
  const cold = await f.cli('open', f.dir)
  assert.deepEqual(cold.extensions, [])
  assert.deepEqual(cold.artifacts, before.artifacts)
  const { body } = await f.cli('result', f.dir, a.id)
  assert.equal(createHash('sha256').update(body).digest('hex'), a.sha)
  assert.equal(body, 'a'.repeat(11317))
  await f.cli('save', f.dir, 'after removal')
  assert.deepEqual(f.manifest().artifacts, before.artifacts)
  const path = join(f.dir, '.taichu-artifacts', a.id + '.txt')
  fs.chmodSync(path, 0o600)
  fs.writeFileSync(path, 'x'.repeat(a.bytes))
  await f.rejects('BAD_OUTPUT', 'result', f.dir, a.id)
  before.artifacts[0].format = 2
  assert.throws(() => parse(JSON.stringify(before)), /INVALID/)
})
test('bad version, duplicate, missing lazy module do not stop unrelated actions', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first', 'second', 'third')
  const path = join(f.home, 'src/core/packs/third/manifest.json')
  const raw = JSON.parse(fs.readFileSync(path, 'utf8'))
  fs.writeFileSync(path, JSON.stringify({ ...raw, version: 2 }))
  bundleActions(f.home, ['third', 'second', 'second', 'first'])
  const core = f.core(f.dir, '', entry)
  await core.ready
  const state = await f.cli('open', f.dir)
  assert.deepEqual(
    state.extensions.map((p: any) => p.id),
    ['first'],
  )
  assert.match(state.diagnostics.join(','), /incompatible/)
  assert.match(state.diagnostics.join(','), /duplicate/)
  core.child.kill()
  await core.exit
  bundleActions(f.home, ['first', 'second'])
  fs.renameSync(join(f.home, 'src/core/packs/second/index.ts'), join(f.home, 'removed.ts'))
  await f.core(f.dir, '', entry).ready
  const second = (await f.cli('open', f.dir)).extensions.find((p: any) => p.id === 'second')
  assert.ok(second.ready)
  await f.rejects('DISABLED', 'run', f.dir, second.action, second.example)
  const after = await f.cli('open', f.dir)
  assert.equal(after.extensions.find((p: any) => p.id === 'second').unavailable, 'load')
  assert.equal((await f.cli('run', f.dir, 'first', inputs(1))).artifact.provider, 'first')
})
test('desktop: reject, confirm, inspect and disable a structured action', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  await f.core(f.dir, '', entry).ready
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(4500)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('添加').click()
    await page.getByRole('group', { name: '添加菜单' }).getByText('测试任务 first').click()
    const publish = button('核对并发布')
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    })
    await publish.click()
    await page.getByText(/任务已取消/).waitFor()
    assert.equal(f.manifest().artifacts, undefined)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    await publish.click()
    await page.getByText(expected, { exact: true }).waitFor()
    // The assets list follows all publishers. The editor follows its own receipt.
    const desktop = f.manifest().artifacts[0]
    const other = await f.cli('run', f.dir, 'first', inputFor('other'))
    assert.equal((await f.cli('result', f.dir, other.artifact.id)).body, 'other')
    await page.locator('.artifact').nth(1).waitFor()
    assert.equal(await page.locator('article:not([hidden]) .recordText').innerText(), expected)
    await button('停用').click()
    await button('启用').waitFor()
    await button('添加').click()
    assert.equal(
      await page.getByRole('group', { name: '添加菜单' }).getByText('测试任务 first').count(),
      0,
    )
    await page.keyboard.press('Escape')
    await page.locator('.artifact[title="' + desktop.id + '.txt"]').click()
    await page.getByText(expected, { exact: true }).waitFor()
    assert.equal(f.manifest().artifacts.length, 2)
  } finally {
    await app.close()
  }
})

// Hold the actual worker in the isolated copy. It deliberately ignores cancellation.
function gate(f: ReturnType<typeof fixture>) {
  const folder = join(f.home, 'src/core/packs/first')
  fs.renameSync(join(folder, 'index.ts'), join(folder, 'original.ts'))
  fs.writeFileSync(
    join(folder, 'index.ts'),
    `
    import pack from './original.ts'
    import fs from 'node:fs'
    import {setTimeout as delay} from 'node:timers/promises'
    export default {...pack,async run(data,signal){
      const flag = new URL('./'+data.id,import.meta.url)
      fs.writeFileSync(flag,'started')
      while(fs.existsSync(flag)) await delay(10)
      return pack.run(data,signal)
    }}
  `,
  )
  return {
    release: (name: string) => fs.unlinkSync(join(folder, name)),
    async started(name: string) {
      for (let n = 0; n < 200 && !fs.existsSync(join(folder, name)); n++)
        await new Promise((r) => setTimeout(r, 10))
      assert.ok(fs.existsSync(join(folder, name)), name)
    },
  }
}

const inputFor = (id: string) => JSON.stringify({ id, count: 1 })

test('late record cannot publish after revoke, cancel or a different revision', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  const hold = gate(f)
  await f.core(f.dir, '', entry).ready
  const state = async () => (await request(f.dir, { op: 'open' })).snapshot
  for (const mode of ['save', 'cancel', 'disable']) {
    const { workspaceId, revision, extensions } = await state()
    const { generation, action } = extensions![0]
    const intent = {
      workspaceId,
      target: workspaceId,
      generation,
      action,
      input: inputFor(mode),
      command: mode,
      revision,
    }
    const permit = async () => (await request(f.dir, { op: 'authorize', intent })).ticket!
    const execute = async () => request(f.dir, { op: 'execute', ticket: await permit() })
    const pending = assert.rejects(execute(), mode === 'save' ? /DENIED/ : /CANCELLED/)
    await hold.started(mode)
    assert.ok(!JSON.stringify(await state()).includes('"input"'))
    await assert.rejects(execute(), /BUSY/)
    if (mode === 'save') await f.cli('save', f.dir, 'new target')
    else if (mode === 'disable')
      await request(f.dir, { op: 'toggle', workspaceId, generation, enable: false })
    else await request(f.dir, { op: 'cancel', workspaceId, generation, command: mode })
    if (mode === 'save') hold.release(mode)
    await pending
    const after = await state()
    assert.equal(after.artifacts, undefined)
    assert.deepEqual(after.running, [])
    assert.ok(!fs.existsSync(join(f.dir, '.taichu-artifacts')))
  }
})

test('a stalled package cannot exhaust the host or publish after timeout', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first', 'second')
  const hold = gate(f)
  await f.core(f.dir, '', entry).ready
  const s: Snapshot = await f.cli('open', f.dir)
  const otherProvider = s.extensions!.find((p) => p.id === 'second')!
  assert.ok(otherProvider.kind === 'record')
  const first = f.rejects('TIMEOUT', 'run', f.dir, 'first', inputFor('first'))
  const second = f.rejects('TIMEOUT', 'run', f.dir, 'first', inputFor('second'))
  await Promise.all([hold.started('first'), hold.started('second')])
  await f.rejects('TASK_BUSY', 'run', f.dir, 'first', inputFor('third'))
  // Computing without publication must consume the same per-provider budget.
  await f.rejects(
    'TASK_BUSY',
    'call',
    f.dir,
    'compute_first',
    JSON.stringify({ input: inputFor('extra') }),
  )
  const normal = await f.cli('run', f.dir, otherProvider.action, otherProvider.example)
  assert.equal(normal.artifact.provider, 'second')
  await Promise.all([first, second])
  hold.release('first')
  hold.release('second')
  assert.deepEqual((await f.cli('open', f.dir)).running, [])
  assert.deepEqual(f.manifest().artifacts, [normal.artifact])
})

test('desktop cancels its own command while a CLI invocation is running', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  const hold = gate(f)
  await f.core(f.dir, '', entry).ready
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(3000)
    const b = (name: string) => page.getByRole('button', { name, exact: true })
    await b('展开侧栏').click()
    await b('能力').click()
    await b('进入测试任务 first').click()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    const cli = f.cli('run', f.dir, 'first', inputFor('cli'), '--id', 'other', '--revision', '0')
    await hold.started('cli')
    await page.getByText('其他入口正在执行').waitFor()
    assert.equal(await b('取消任务').count(), 0)
    await b('核对并发布').click()
    await hold.started('b')
    await b('取消任务').click()
    await page.getByText(/任务已取消/).waitFor()
    assert.deepEqual(
      (await f.cli('open', f.dir)).running.map((job: { command: string }) => job.command),
      ['other'],
    )
    hold.release('cli')
    const { artifact } = await cli
    assert.equal(artifact.command, 'other')
    assert.deepEqual(f.manifest().artifacts, [artifact])
  } finally {
    await app.close()
  }
})

test('a lost execute reply recovers the original committed result without rerunning', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  await f.core(f.dir, 'lost-publication', entry).ready
  const args = ['run', f.dir, 'first', inputFor('lost'), '--id', 'lost', '--revision', '0']
  const first = await f.cli(...args)
  assert.equal(first.replayed, true)
  assert.equal(first.artifact.command, 'lost')
  const second = await f.cli(...args)
  assert.deepEqual(second.artifact, first.artifact)
  assert.deepEqual(f.manifest().artifacts, [first.artifact])
})

test(
  'Pi record suggestions validate the selected action and never publish',
  { skip: !process.env.TAICHU_PI_DIR || process.env.TAICHU_PI_DIR === 'disabled' },
  async (t) => {
    const { createServer } = await import('node:http')
    const f = local(t)
    const { entry } = actionHost(f, 'first')
    const hold = gate(f)
    let content = ''
    const server = createServer(async (req, res) => {
      let body = ''
      for await (const data of req) body += data
      const payload = JSON.parse(body)
      assert.equal(payload.tools?.length ?? 0, 0)
      assert.match(body, /测试任务 first/)
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.end(
        'data: ' +
          JSON.stringify({
            id: 'test',
            object: 'chat.completion.chunk',
            model: 'default_model',
            choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }],
          }) +
          '\n\ndata: [DONE]\n\n',
      )
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    Object.assign(f.env, {
      TAICHU_PI_DIR: process.env.TAICHU_PI_DIR,
      TAICHU_PI_PORT: String(address.port),
      TAICHU_PI_MODEL_ID: 'default_model',
    })
    await f.core(f.dir, '', entry).ready
    const s = await f.cli('open', f.dir)
    const { workspaceId, extensions } = s
    const p = extensions[0]
    const intent = {
      workspaceId,
      target: workspaceId,
      generation: p.generation,
      revision: 0,
      input: p.example,
      action: p.action,
      command: 'suggestion',
    }
    const suggest = () => request(f.dir, { op: 'suggest', intent, goal: '使用示例参数' })
    content = p.example
    assert.equal((await suggest()).suggestion, p.example)
    const run = (id: string) =>
      request(f.dir, {
        op: 'callTool',
        epoch: s.epoch,
        workspaceId,
        revision: 0,
        id,
        name: 'compute_first',
        args: { input: inputFor(id) },
      })
    const running = Promise.all([run('first'), run('second')])
    await Promise.all([hold.started('first'), hold.started('second')])
    try {
      await assert.rejects(suggest(), /TASK_BUSY/)
    } finally {
      hold.release('first')
      hold.release('second')
      await running
    }
    assert.equal((await suggest()).suggestion, p.example)
    content = JSON.stringify({ ...JSON.parse(p.example), ticket: 'fake' })
    await assert.rejects(suggest(), /ACTION_INPUT/)
    assert.equal(f.manifest().artifacts, undefined)
  },
)

test('desktop protects uncertain publication through missing-file recovery and renderer crash', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  await f.core(f.dir, 'lost-query', entry).ready
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'u')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(4500)
    const b = (name: string) => page.getByRole('button', { name, exact: true })
    await b('展开侧栏').click()
    await b('能力').click()
    await b('进入测试任务 first').click()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    // Fail the *first* automatic lookup, before any manual reconciliation.
    fs.writeFileSync(join(f.home, 'lose-file'), '')
    await b('核对并发布').click()
    await b('核对发布结果').waitFor()
    const second = f.manifest().artifacts[0]
    const missing = join(f.dir, '.taichu-artifacts', second.id + '.txt')
    assert.ok(fs.existsSync(missing + '.held'))
    assert.equal(await b('核对并发布').count(), 0)
    fs.renameSync(missing + '.held', missing)
    await b('核对发布结果').click()
    await b('核对并发布').waitFor()
    assert.equal(f.manifest().artifacts.length, 1)
    fs.unlinkSync(join(f.home, 'lose-file'))
    await b('核对并发布').click()
    await b('核对发布结果').waitFor()
    assert.equal(await b('核对并发布').count(), 0)
    const before = f.manifest().artifacts
    assert.equal(before.length, 2)
    const file = join(f.dir, '.taichu-artifacts', before[1].id + '.txt')
    fs.renameSync(file, file + '.held')
    await b('核对发布结果').click()
    await page.getByText(/无法读写工作区/).waitFor()
    assert.equal(await b('核对并发布').count(), 0)
    fs.renameSync(file + '.held', file)
    // A renderer crash must not forget the unresolved command or permit a second publication.
    await app.evaluate(
      ({ BrowserWindow }) =>
        new Promise<void>((resolve) => {
          const web = BrowserWindow.getAllWindows()[0].webContents
          web.once('did-finish-load', () => resolve())
          web.forcefullyCrashRenderer()
        }),
    )
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(`
      (async()=>{
        const button = text=>[...document.querySelectorAll('button')].find(b=>b.innerText===text)
        async function until(check) {
          for(let n=0;n<200;n++) {
            if(check())return
            await new Promise(resolve=>setTimeout(resolve,20))
          }
          throw Error(document.body.innerText)
        }
        await until(()=>document.querySelector('[aria-label="展开侧栏"]'))
        document.querySelector('[aria-label="展开侧栏"]').click()
        await until(()=>button('项目'))
        button('项目').click()
        await until(()=>button('核对发布结果'))
        if(button('核对并发布'))throw Error('duplicate publish enabled')
        button('核对发布结果').click()
        await until(()=>document.body.innerText.includes('已找到原发布结果。'))
      })()`),
    )
    assert.deepEqual(f.manifest().artifacts, before)
  } finally {
    await app.close()
  }
})

test('lost reply, manual query and replay all check the actual committed bytes', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  await f.core(f.dir, 'lost-file', entry).ready
  const { workspaceId, extensions } = await f.cli('open', f.dir)
  const p = extensions[0]
  const args = ['run', f.dir, p.action, p.example, '--id', 'missing', '--revision', '0']
  const intent = {
    action: p.action,
    command: 'missing',
    target: workspaceId,
    workspaceId,
    generation: p.generation,
    revision: 0,
    input: p.example,
  }
  const resolve = () =>
    request(f.dir, { op: 'resolve', intent, provider: p.id, version: p.version })
  await f.rejects('IO', ...args)
  const [a] = f.manifest().artifacts
  await assert.rejects(resolve(), /IO/)
  await f.rejects('IO', ...args)
  const path = join(f.dir, '.taichu-artifacts', a.id + '.txt')
  fs.writeFileSync(path, 'x'.repeat(a.bytes))
  await assert.rejects(resolve(), /BAD_OUTPUT/)
  await f.rejects('BAD_OUTPUT', ...args)
  fs.renameSync(path + '.held', path)
  assert.deepEqual((await resolve()).artifact, a)
  assert.equal(f.manifest().artifacts.length, 1)
})
