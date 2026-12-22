import { once } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture, controlSpec, controlHost, controlledModels, piTestConfigured as configured } from './support.ts'
import { registry } from '../src/core/registry.ts'
import { parseTool } from '../src/core/canvasProposal.ts'
import { canvasModel } from './fixtures/textModel.ts'
import { workspace } from '../src/core/store.ts'

const declared = registry([{ id: 'control', manifest: JSON.stringify(controlSpec()) }]).entries.get(
  'control',
)!.provider
assert.equal(declared.kind, 'canvas')
const preview = declared
async function testHost(f: ReturnType<typeof fixture>, store: ReturnType<typeof workspace>) {
  controlHost(f)
  const { workspaceHost }: typeof import('../src/core/workspaceHost.ts') = await import(
    join(f.home, 'src/core/workspaceHost.ts')
  )
  return workspaceHost(store, () => {})
}
test('G6: goal and output must agree exactly', () => {
  const raw = JSON.stringify({ action: preview.action, type: 'slider', value: 3 })
  assert.equal(parseTool(raw, preview, '把数值调到 3', 1).value, 3)
  for (const goal of ['音量调到3', '数值8', '不要把数值调到3', '数值2，音量3'])
    assert.throws(() => parseTool(raw, preview, goal, 1), /MISSING/)
  const good = { action: 'control', type: 'slider', value: 3 }
  for (const change of [
    { value: 2 },
    { value: '3' },
    { value: 3.1 },
    { value: 8 },
    { action: 'volume' },
    { type: ['slider', 'script'] },
    { type: [] },
    { type: ['slider', 'slider'] },
    { script: '' },
    { unit: 'px' },
  ])
    assert.throws(
      () => parseTool(JSON.stringify({ ...good, ...change }), preview, '数值3', 1),
      /BAD_OUTPUT|MISSING/,
    )
})

test('G7: forged tool descriptions cannot restore privileges', (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const tool = parseTool('{"action":"control","type":"slider","value":3}', preview, '数值3', 1)
  store.setTool(tool)
  const m = JSON.parse(fs.readFileSync(f.file, 'utf8'))
  for (const change of [
    { unit: 'px' },
    { version: 2 },
    { ticket: 'stale' },
    { value: '3' },
    { script: 'x' },
  ]) {
    fs.writeFileSync(f.file, JSON.stringify({ ...m, tool: { ...tool, ...change } }))
    assert.throws(() => workspace(f.dir, false), /INVALID/)
  }
})

test(
  'G6/G7: real Pi, consent, canvas readback, feedback, offline reuse and removal',
  { skip: !configured() },
  async (t) => {
    const f = fixture(t)
    const requests = controlledModels ? await canvasModel(t, f) : undefined
    const { entry } = controlHost(f)
    for (const mode of ['live', 'offline']) {
      if (mode === 'offline') {
        delete f.env.TAICHU_PI_DIR
        delete f.env.TAICHU_PI_PORT
      }
      const core = f.core(f.dir, '', entry)
      await core.ready
      const app = await _electron.launch({
        args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, mode)],
        env: f.env as Record<string, string>,
      })
      try {
        const page = await app.firstWindow()
        page.setDefaultTimeout(7000)
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        const reading = async () => Number(await page.locator('.viewer > output').innerText())
        await button('展开侧栏').click()
        await button('项目工作空间').click()
        const shot = async (name: string) => {
          if (process.env.TAICHU_PI_SCREEN)
            await page.screenshot({
              path: join(process.env.TAICHU_PI_SCREEN, name + '.png'),
              scale: 'css',
            })
        }
        if (mode === 'live') {
          const input = page.getByRole('textbox', { name: '创作指令' })
          await input.fill('把音量调到 3')
          await button('生成提案').click()
          await page
            .getByRole('status')
            .filter({ hasText: /当前能力无法安全完成|输入或产物校验失败/ })
            .waitFor()
          assert.equal(await reading(), 1)
          assert.equal(await button('授权并应用').count(), 0)
          await input.fill('把数值调到 2')
          await button('生成提案').click()
          await page.getByText('数值　1 → 2').waitFor()
          await button('拒绝').click()
          await input.fill('把数值调到 3，组合滑杆和数字输入框')
          await button('生成提案').click()
          await button('拒绝').waitFor()
          assert.equal(await page.getByRole('slider').count(), 2)
          assert.equal(await page.getByRole('spinbutton').inputValue(), '3')
          await button('拒绝').click()
          await button('生成提案').waitFor()
          assert.equal(await button('拒绝').count(), 0)
          assert.equal(await reading(), 1)
          await input.fill('把数值调到 3')
          await button('生成提案').click()
          await button('保存工具').click()
          await button('删除工具').waitFor()
          await shot('proposal')
          assert.equal(await reading(), 1)
          await button('授权并应用').click()
          await page.getByText(/已回传 Pi/).waitFor()
          assert.equal(await reading(), 3)
          await shot('verified')
          assert.deepEqual(JSON.parse(fs.readFileSync(f.file, 'utf8')).tool, {
            type: 'slider',
            value: 3,
            action: 'control',
            unit: 'integer',
            provider: 'control',
            version: 1,
          })
        } else {
          await button('授权当前画布预览').waitFor()
          assert.equal(await button('生成提案').count(), 0)
          assert.equal(await reading(), 1)
          await page.getByRole('slider', { name: '已保存的数值' }).press('ArrowRight')
          await button('授权当前画布预览').click()
          await page.getByText(/数值 4/).waitFor()
          assert.equal(await reading(), 4)
          assert.equal(f.manifest().artifacts, undefined)
          await button('停用').click()
          await button('启用').waitFor()
          assert.equal(await button('授权当前画布预览').count(), 0)
          await button('启用').click()
          await button('授权当前画布预览').waitFor()
          assert.equal(await reading(), 1)
          await button('授权当前画布预览').click()
          await page.getByText(/数值 3/).waitFor()
          assert.equal(await reading(), 3)
          await button('删除工具').click()
          await button('删除工具').waitFor({ state: 'detached' })
          assert.equal(JSON.parse(fs.readFileSync(f.file, 'utf8')).tool, undefined)
        }
      } finally {
        await app.close()
        core.child.kill()
        await core.exit
      }
    }
    await f.core().ready
    if (requests) {
      assert.equal(requests.length, 5)
      assert.equal(requests.at(-1)?.prompt, 'Verified control value: 3. Acknowledge the reading in JSON.')
    }
    const cold = await f.cli('open', f.dir)
    assert.equal(cold.tool, undefined)
    assert.equal(cold.pi, false)
  },
)

test(
  'G6: real RPC with injected feedback, revoked ticket, HTTP 400 and abort',
  { skip: !configured() },
  async (t) => {
    const { createServer } = await import('node:http')
    const { Socket } = await import('node:net')
    const f = fixture(t)
    fs.mkdirSync(f.dir)
    const store = workspace(f.dir, true)
    let reply = '3',
      requests = 0
    const server = createServer(async (req, res) => {
      let body = ''
      for await (const b of req) body += b
      const data = JSON.parse(body)
      assert.equal(data.tools?.length ?? 0, 0)
      requests++
      if (reply === 'slow') return
      if (reply === 'error') {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end('{"error":{"message":"test"}}')
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const content = JSON.stringify(
        body.includes('选择一个匹配的画布动作')
          ? { action: 'control' }
          : { action: 'control', type: 'slider', value: Number(reply) },
      )
      res.end(
        'data: ' +
          JSON.stringify({
            id: 'one',
            object: 'chat.completion.chunk',
            model: 'default_model',
            choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }],
          }) +
          '\n\ndata: [DONE]\n\n',
      )
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const port = process.env.TAICHU_PI_PORT
    const address = server.address()
    assert(address && typeof address !== 'string')
    process.env.TAICHU_PI_PORT = String(address.port)
    const host = await testHost(f, store)
    t.after(() => {
      host.stop()
      if (port === undefined) delete process.env.TAICHU_PI_PORT
      else process.env.TAICHU_PI_PORT = port
      server.closeAllConnections()
      server.close()
    })
    const { workspaceId, extensions: ps } = host.snapshot()
    const generation = ps!.find((p) => p.kind === 'canvas')!.generation
    const socket = new Socket()
    let mountKey = ''
    socket.write = (chunk: string | Uint8Array) => {
      mountKey = JSON.parse(chunk.toString()).mountKey
      return true
    }
    host.mount({ op: 'mount', workspaceId, generation, instance: 'canvas' }, socket)
    assert(mountKey && !JSON.stringify(host.snapshot()).includes(mountKey))
    const base = { workspaceId, generation, target: 'canvas', revision: 0 }
    const propose = (command: string) =>
      host.handle({ ...base, op: 'propose', command, text: '数值3' })
    for (const command of ['150', '2', 'revoke']) {
      reply = '3'
      await propose(command)
      const intent = { ...base, action: 'control', command, value: 3 }
      await assert.rejects(
        host.handle({ op: 'confirm', intent: { ...intent, value: 2 } }),
        /DENIED/,
      )
      const { ticket } = await host.handle({ op: 'confirm', intent })
      const run = () => host.handle({ op: 'execute', ticket: ticket! })
      if (command === 'revoke') {
        await host.handle({ op: 'dismiss', workspaceId, command })
        await assert.rejects(run(), /DENIED/)
      } else {
        assert.equal((await run()).draw?.value, 3)
        reply = command
        await assert.rejects(
          host.handle({ op: 'feedback', workspaceId, command, value: 1 }),
          /DENIED/,
        )
        const feedback = await host.handle({ op: 'feedback', workspaceId, command, value: 3 })
        assert.equal(feedback.draw, undefined)
        assert.equal(JSON.parse(feedback.explanation!).value, Number(command))
        await assert.rejects(run(), /DENIED/)
      }
    }
    reply = 'error'
    await assert.rejects(propose('error'), /PI_FAILED/)
    reply = 'slow'
    const pending = assert.rejects(propose('slow'), /CANCELLED/)
    for (let i = 0; i < 100 && requests < 7; i++) await new Promise((r) => setTimeout(r, 20))
    assert.equal(requests, 7)
    await host.handle({ op: 'dismiss', workspaceId, command: 'slow' })
    await pending
    reply = '3'
    assert.equal((await propose('retry')).tool?.value, 3)
    assert.equal(requests, 8)
    const change = (value: number) =>
      host.handle({ op: 'revise', workspaceId, command: 'retry', value })
    await assert.rejects(change(9), /INVALID_INPUT/)
    const intent = { ...base, action: 'control', command: 'retry', value: 3 }
    assert.equal((await change(2)).tool?.value, 2)
    await assert.rejects(host.handle({ op: 'confirm', intent }), /DENIED/)
    const approved = await host.handle({ op: 'confirm', intent: { ...intent, value: 2 } })
    await assert.rejects(change(1), /DENIED/)
    assert.equal((await host.handle({ op: 'execute', ticket: approved.ticket! })).draw?.value, 2)
    await host.handle({ op: 'dismiss', workspaceId, command: 'retry' })
    await assert.rejects(change(1), /DENIED/)
    const grant = () => host.handle({ op: 'authorize', intent: { ...intent, command: 'manual' } })
    const old = await grant()
    const peer = new Socket()
    peer.write = () => true
    host.mount({ op: 'mount', workspaceId, generation, instance: 'peer' }, peer)
    const other = await host.handle({
      op: 'authorize',
      intent: { ...intent, target: 'peer', command: 'peer-draw' },
    })
    const revoking = await host.handle({ op: 'cancel', workspaceId, generation, command: 'retry' })
    assert.equal(revoking.snapshot.revocations?.[0].phase, 'pending')
    const ack = {
      op: 'viewAck' as const,
      workspaceId,
      generation,
      target: 'canvas',
      command: 'retry',
      outcome: 'restored' as const,
      value: 1,
      edit: 2,
      mountKey,
      reading: '1',
    }
    await assert.rejects(host.handle({ ...ack, edit: 0 }), /DENIED/)
    await assert.rejects(host.handle({ ...ack, target: 'other' }), /DENIED/)
    await assert.rejects(host.handle({ ...ack, reading: '2' }), /BAD_OUTPUT/)
    await assert.rejects(grant(), /VIEW_PENDING/)
    assert.equal(
      (await host.handle({ op: 'execute', ticket: other.ticket! })).draw?.command,
      'peer-draw',
    )
    peer.emit('close')
    await assert.rejects(grant(), /VIEW_PENDING/)
    await host.handle(ack)
    await assert.rejects(host.handle(ack), /DENIED/)
    await assert.rejects(host.handle({ op: 'execute', ticket: old.ticket! }), /DENIED/)
    assert((await grant()).ticket)
    // Same initial value, unrelated source command. Only the original draw may update its turn.
    const state = host.snapshot()
    const chat = await host.chat(
      {
        op: 'chat',
        workspaceId,
        epoch: state.epoch,
        modelGeneration: state.modelGeneration!,
        id: 'turn',
        thread: 'thread',
        parent: null,
        text: '数值调到3',
        files: [],
        canvases: [{ ...base, value: 1 }],
      },
      new AbortController().signal,
      () => {},
      async () => ({ error: 'DENIED' }),
    )
    const command = chat?.offer!.command!
    const permit = await host.handle({
      op: 'confirm',
      intent: { ...base, action: 'control', value: 3, command },
    })
    await host.handle({ op: 'execute', ticket: permit.ticket! })
    await host.handle({ op: 'feedback', workspaceId, command, value: 3 })
    const undo = { ...base, op: 'undone' as const, value: 1, command: 'undo' }
    await host.handle({ ...undo, sourceCommand: 'old' })
    assert.doesNotMatch(host.snapshot().turns!.at(-1)!.reply, /已撤销/)
    await host.handle({ ...undo, sourceCommand: command })
    assert.match(host.snapshot().turns!.at(-1)!.reply, /已撤销/)
  },
)

test('G7: deleting or rebinding a saved tool invalidates pending authorizations', async (t) => {
  const { Socket } = await import('node:net')
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const host = await testHost(f, store)
  const { workspaceId, extensions: ps } = host.snapshot()
  const generation = ps!.find((p) => p.kind === 'canvas')!.generation
  const socket = new Socket()
  socket.write = () => true
  host.mount({ op: 'mount', workspaceId, generation, instance: 'A' }, socket)
  const intent = {
    workspaceId,
    generation,
    target: 'A',
    revision: 0,
    value: 3,
    action: 'control',
    command: 'apply',
  }
  const reuse = () => host.handle({ op: 'reuse', intent })
  await assert.rejects(reuse(), /DENIED/)
  const tool = parseTool(
    '{"action":"control","type":["slider","number"],"value":3}',
    preview,
    '数值3',
    1,
  )
  for (const patch of [
    { action: 'other' },
    { provider: 'missing' },
    { unit: 'percent' },
    { type: 'color' as const },
    { value: 8 },
  ]) {
    store.setTool({ ...tool, ...patch })
    await assert.rejects(reuse(), /DENIED/)
  }
  store.setTool(tool)
  const { ticket } = await reuse()
  await host.handle({ op: 'forget', workspaceId, command: 'delete' })
  await assert.rejects(host.handle({ op: 'execute', ticket: ticket! }), /DENIED/)
  store.setTool(tool)
  // A second target must require a fresh grant while A stays live.
  const second = new Socket()
  second.write = () => true
  host.mount({ op: 'mount', workspaceId, generation, instance: 'B' }, second)
  const tryA = await host.handle({
    op: 'reuse',
    intent: { ...intent, previewSeq: 1, command: 'duplicate' },
  })
  const tryB = await host.handle({
    op: 'reuse',
    intent: { ...intent, previewSeq: 1, target: 'B', command: 'duplicate' },
  })
  await host.handle({ op: 'execute', ticket: tryA.ticket! })
  await assert.rejects(host.handle({ op: 'execute', ticket: tryB.ticket! }), /ID_MISMATCH/)
  const prior = await reuse()
  const next = await host.handle({ op: 'reuse', intent: { ...intent, target: 'B', command: 'b' } })
  assert.notEqual(prior.ticket, next.ticket)
  socket.emit('close')
  await assert.rejects(host.handle({ op: 'execute', ticket: prior.ticket! }), /DISABLED|DENIED/)
  await assert.rejects(reuse(), /DENIED/)
  assert.equal((await host.handle({ op: 'execute', ticket: next.ticket! })).draw?.command, 'b')
  second.emit('close')
  assert.equal(host.snapshot().artifacts, undefined)
  host.stop()
})
