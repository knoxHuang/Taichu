import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { join } from 'node:path'
import fs from 'node:fs'
import { _electron } from 'playwright-core'
import { nativeResponse } from '../src/core/agent/pi/tools.ts'
import { request } from '../src/shared/client.ts'
import { configured } from '../src/shared/piRuntime.ts'
import { actionHost, controlHost, fixture } from './support.ts'

test('Pi native: bind each dispatch and readback to the announced name, arguments and call ID', async () => {
  let resolve!: (text: string) => void
  const promise = new Promise<string>((done) => {
    resolve = done
  })
  let calls = 0
  const decoder = () =>
    nativeResponse(
      'q',
      {
        specs: [
          {
            name: 'read',
            description: 'sample',
            effect: 'read',
            version: 1,
            inputSchema: { type: 'object' },
          },
        ],
        async invoke() {
          calls++
          return 'verified'
        },
      },
      (_id, text) => resolve(text),
      () => assert.fail('bridge failed'),
    )
  const start = {
    type: 'response',
    id: 'q',
    command: 'prompt',
    success: true,
    data: { disposition: 'started' },
  }
  const call = { id: 'call', name: 'read', arguments: {}, type: 'toolCall' }
  const announce = {
    type: 'message_end',
    message: { role: 'assistant', content: [call], stopReason: 'toolUse' },
  }
  const execute = { type: 'tool_execution_start', toolCallId: 'call', toolName: 'read', args: {} }
  const bridge = {
    type: 'extension_ui_request',
    method: 'input',
    title: 'taichu.invoke',
    placeholder: 'call',
    id: 'bridge',
  }
  function send(...events: unknown[]) {
    const receive = decoder()
    for (const frame of [start, ...events]) receive(JSON.stringify(frame))
    return (e: unknown) => receive(JSON.stringify(e))
  }
  assert.throws(() => send(bridge), /PI_FAILED/)
  assert.throws(
    () =>
      send({ ...announce, message: { ...announce.message, content: [{ ...call, name: 'bash' }] } }),
    /PI_FAILED/,
  )
  assert.throws(() => send(announce, { ...execute, args: { extra: 1 } }), /PI_FAILED/)
  assert.throws(() => send(announce, execute, { ...bridge, placeholder: 'wrong' }), /PI_FAILED/)
  assert.equal(calls, 0)
  const next = send(announce, execute, bridge)
  assert.equal(await promise, 'verified')
  assert.throws(() => next(bridge), /PI_FAILED/)
  assert.throws(
    () =>
      next({
        ...execute,
        type: 'tool_execution_end',
        isError: false,
        result: { content: [{ type: 'text', text: 'forged' }] },
      }),
    /PI_FAILED/,
  )
  assert.equal(calls, 1)
})

type Frame = { tool: string; result?: { output?: string; value?: number }; error?: string }
type Choice = string | { name: string; args: object }
async function model(t: TestContext, choose: (previous: Frame[], tools: string[]) => Choice) {
  const f = fixture(t)
  const requests: Frame[][] = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const { messages, tools } = JSON.parse(text)
    const previous = messages
      .filter((m: { role: string }) => m.role === 'tool')
      .map((m: { content: string }) => JSON.parse(m.content))
    requests.push(previous)
    const choice = choose(
      previous,
      tools.map((v: { function: { name: string } }) => v.function.name),
    )
    const event = (delta: unknown, finish_reason: string | null) =>
      'data: ' +
      JSON.stringify({
        object: 'chat.completion.chunk',
        id: 'model',
        model: 'default_model',
        usage: finish_reason
          ? {
              prompt_tokens: finish_reason === 'stop' ? 500 : 70,
              completion_tokens: 10,
              total_tokens: finish_reason === 'stop' ? 510 : 80,
            }
          : undefined,
        choices: [{ index: 0, delta, finish_reason }],
      }) +
      '\n\n'
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write(event({ role: 'assistant' }, null))
    if (typeof choice === 'string') res.write(event({ content: choice }, 'stop'))
    else {
      res.write(
        event(
          {
            tool_calls: [
              {
                type: 'function',
                index: 0,
                id: 'call_' + requests.length,
                function: { name: choice.name, arguments: JSON.stringify(choice.args) },
              },
            ],
          },
          null,
        ),
      )
      res.write(event({}, 'tool_calls'))
    }
    res.end('data: [DONE]\n\n')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  f.env.TAICHU_PI_PORT = String(address.port)
  return { f, requests }
}

test(
  'Agent Skill: two reviewed computations share the real Pi loop, missing dependencies stop before dispatch',
  { skip: !configured() },
  async (t) => {
    const input = JSON.stringify({ id: 'a', count: 2 })
    let plain = false
    const { f, requests } = await model(t, (frames, tools) => {
      assert.deepEqual(tools.sort(), ['compute_first', 'compute_second'])
      if (plain) return '纯文本回答'
      if (!frames.length) return { name: 'compute_first', args: { input } }
      if (frames.length === 1)
        return {
          name: 'compute_second',
          args: { input: JSON.stringify({ id: frames[0].result!.output!, count: 2 }) },
        }
      return '结果 ' + frames[1].result!.output
    })
    const { entry } = actionHost(f, 'first', 'second')
    const old = process.env.HOME
    process.env.HOME = f.home
    t.after(() => {
      process.env.HOME = old
    })
    const skill = join(f.home, '.agents/skills/pair')
    fs.mkdirSync(skill, { recursive: true })
    fs.writeFileSync(
      join(skill, 'SKILL.md'),
      '---\nname: pair\ndescription: 组合测试\nmetadata:\n  taichu-tools: compute_first compute_second\n---\n按顺序调用两个工具。',
    )
    await f.core(f.dir, '', entry).ready
    const s = await f.cli('open', f.dir)
    const { workspaceId, epoch } = s
    const chat = {
      op: 'chat' as const,
      workspaceId,
      epoch,
      modelGeneration: s.modelGeneration,
      thread: 'one',
      id: 'first',
      parent: null,
      picks: ['/tools', '$' + s.shortcuts.skills[0].id],
      files: [],
      text: '按顺序执行',
    }
    await assert.rejects(request(f.dir, { ...chat, approval: 'chat' }), /APPROVAL/)
    await assert.rejects(
      request(f.dir, { ...chat, approval: 'chat', picks: ['workspace'] }),
      /APPROVAL/,
    )
    assert.equal(requests.length, 0)
    await assert.rejects(request(f.dir, { ...chat, plan: true }), /TOOL_MODE/)
    await assert.rejects(
      request(f.dir, { ...chat, files: [{ name: 'f', text: '修改参数' }] }),
      /TOOL_MODE/,
    )
    await assert.rejects(request(f.dir, { ...chat, modelGeneration: 'stale' }), /CHAT_CHANGED/)
    const result = await request(f.dir, chat)
    assert.match(result.snapshot.turns![0].reply, /结果 aaaa/)
    // A tool loop can contain several model calls. Only the final window counts.
    assert.deepEqual(result.snapshot.contextUsage?.one, { turn: 'first', used: 510 })
    const read = await f.cli(
      'call',
      f.dir,
      'compute_second',
      JSON.stringify({ input: JSON.stringify({ id: 'aa', count: 2 }) }),
    )
    assert.equal(read.result.output, 'aaaa')
    assert.equal(requests.at(-1)![1].result!.output, read.result.output)
    await f.rejects('ACTION_INPUT', 'call', f.dir, 'compute_second', '{"input":"{}","extra":true}')
    plain = true
    const answer = await request(f.dir, {
      ...chat,
      thread: 'other',
      id: 'plain',
      text: '只解释',
    })
    assert.match(answer.snapshot.turns!.at(-1)!.reply, /未调用工具[\s\S]*纯文本回答/)
    const generation = s.extensions.find((p: { id: string }) => p.id === 'second').generation
    await request(f.dir, { op: 'toggle', workspaceId, generation, enable: false })
    const blocked = await request(f.dir, { ...chat, id: 'second', parent: 'first' })
    assert.match(blocked.snapshot.turns!.at(-1)!.reply, /未就绪.*compute_second/)
    assert.equal(requests.length, 4)
    // Rebinding a loopback relay rotates the model even inside the same Core epoch.
    const changed = await request(f.dir, {
      op: 'model',
      workspaceId,
      epoch,
      apply: true,
      rebind: true,
      endpoint: {
        port: s.agent.port,
        name: 'another',
        modelId: 'default_model',
        relayToken: 'a'.repeat(64),
      },
    })
    assert.notEqual(changed.snapshot.modelGeneration, s.modelGeneration)
    assert.equal(changed.snapshot.nativeTools, undefined)
    await assert.rejects(
      request(f.dir, { ...chat, id: 'queued', thread: 'another', picks: undefined }),
      /CHAT_CHANGED/,
    )
    assert.equal(requests.length, 4)
    assert.equal(f.manifest().artifacts, undefined)
  },
)

// Real Pi and desktop; only the HTTP model and deliberate user decisions are controlled.
test(
  'Agent preview: the originating view must still own the input after explicit confirmation',
  { skip: !configured() },
  async (t) => {
    let wantsEdit = true
    let readOnly = true
    const { f, requests } = await model(t, (frames, tools) => {
      if (readOnly) {
        assert.deepEqual(tools.sort(), ['read_canvas', 'workspace_status'])
        return frames.length
          ? '当前数值 ' + frames[0].result!.value
          : { name: 'read_canvas', args: {} }
      }
      assert.deepEqual(tools.sort(), ['adjust_canvas', 'read_canvas', 'workspace_status'])
      if (!frames.length && wantsEdit) return { name: 'adjust_canvas', args: { value: 3 } }
      return '我声称已经发布了文件'
    })
    await f.core(f.dir, 'view-order', controlHost(f).entry).ready
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
      env: f.env as Record<string, string>,
    })
    try {
      const p = await app.firstWindow()
      p.setDefaultTimeout(5200)
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBoxSync = () => 1
        dialog.showMessageBox = async (
          _win: unknown,
          options?: import('electron').MessageBoxOptions,
        ) => {
          if (
            options?.buttons?.[1] !== '应用预览' ||
            options.defaultId !== 0 ||
            !options.detail?.includes('1 → 3')
          )
            throw Error('unbound')
          return new Promise((resolve) => {
            Object.assign(globalThis, {
              decide: (response: number) => {
                Reflect.deleteProperty(globalThis, 'decide')
                resolve({ response, checkboxChecked: false })
              },
            })
          })
        }
      })
      const waitReview = async () => {
        for (let i = 0; i < 200; i++) {
          if (await app.evaluate(() => Reflect.has(globalThis, 'decide'))) return
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        assert.fail('no native review')
      }
      const decide = (n: number) =>
        app.evaluate((_, value) => Reflect.get(globalThis, 'decide')(value), n)
      await p.locator('.online').waitFor()
      const hit = (name: string) => p.getByRole('button', { name, exact: true }).click()
      const input = p.getByLabel('对话消息')
      const level = p.locator('.liveControl input:enabled')
      const send = async (text = '数值调到 3') => {
        const n = await p.locator('.messages article').count()
        await input.fill('/tools')
        await p.getByRole('option', { name: /^\/tools/ }).click()
        await input.fill(text)
        const rule = p.getByRole('button', { name: '批准策略' })
        assert.equal(
          await rule.getAttribute('aria-description'),
          readOnly ? '只读工具' : '预览前确认',
        )
        assert.equal(
          await p.getByRole('button', { name: '查看上下文' }).getAttribute('aria-description'),
          '仅本轮',
        )
        await input.press('Enter')
        return p.locator('.messages article:not(.streaming) .answer').nth(n)
      }
      await hit('项目')
      await level.waitFor()
      assert.match(await (await send('数值是多少？')).innerText(), /当前数值 1/)
      readOnly = false
      const first = await send()
      await waitReview()
      assert.equal(await level.inputValue(), '1')
      await decide(0)
      assert.doesNotMatch(await first.innerText(), /已核对预览|我声称/)
      assert.equal(requests.at(-1)![0].error, 'DENIED')
      assert.equal(await level.inputValue(), '1')
      const stale = await send()
      await waitReview()
      await level.press('ArrowRight')
      await decide(1)
      assert.doesNotMatch(await stale.innerText(), /已核对预览|我声称/)
      assert.equal(await level.inputValue(), '2')
      await level.press('Home')
      const reading = p.locator('.viewer > output')
      await p.locator('.viewer').getByText('数值 1', { exact: true }).waitFor()
      const replaced = await send()
      await waitReview()
      await hit('返回对话')
      await hit('项目')
      await level.waitFor()
      await decide(1)
      assert.doesNotMatch(await replaced.innerText(), /已核对预览|我声称/)
      assert.equal(await level.inputValue(), '1')
      await reading.evaluate((el) => {
        el.textContent = 'wrong'
      })
      const corrupt = await send()
      assert.doesNotMatch(await corrupt.innerText(), /已核对预览|我声称/)
      assert.equal(await level.inputValue(), '1')
      await reading.evaluate((el) => {
        el.textContent = '1'
      })
      wantsEdit = false
      assert.match(await (await send()).innerText(), /未调用工具/)
      assert.equal(await level.inputValue(), '1')
      wantsEdit = true
      const accepted = await send()
      await waitReview()
      await decide(1)
      assert.match(await accepted.innerText(), /已核对预览/)
      assert.doesNotMatch(await accepted.innerText(), /我声称/)
      assert.equal(requests.at(-1)![0].result?.value, 3)
      assert.equal(await level.inputValue(), '3')
      assert.equal(await reading.innerText(), '3')
      await hit('撤销应用')
      await p.getByText('已撤销本次应用。').waitFor()
      assert.equal(await level.inputValue(), '1')
      assert.equal(f.manifest().artifacts, undefined)
      await send()
      await waitReview()
      await input.press('Escape')
      await p.getByRole('status').filter({ hasText: '已停止回复' }).waitFor()
      await decide(1)
      assert.equal(await level.inputValue(), '1')
      assert.equal(f.manifest().turns.length, 7)
      // Stop after native approval but before the ordinary draw reply arrives.
      await hit('新对话')
      await hit('项目')
      await level.waitFor()
      const flag = join(f.home, 'hold-3')
      fs.writeFileSync(flag, '')
      await send('数值调到 3')
      await waitReview()
      await decide(1)
      for (let i = 0; i < 250 && !fs.existsSync(flag + '.waiting'); i++)
        await new Promise((r) => setTimeout(r, 10))
      assert(fs.existsSync(flag + '.waiting'))
      await hit('停止回复')
      await p.getByRole('status').filter({ hasText: '已停止回复' }).waitFor()
      fs.unlinkSync(flag)
      for (let i = 0; i < 200 && !fs.existsSync(flag + '.released'); i++)
        await new Promise((r) => setTimeout(r, 10))
      assert(fs.existsSync(flag + '.released'))
      assert.equal(await reading.innerText(), '1')
      assert.equal(f.manifest().turns.length, 7)
      await app.evaluate(({ dialog }) => {
        dialog.showMessageBox = async (
          _win: unknown,
          options?: import('electron').MessageBoxOptions,
        ) => {
          if (options?.buttons?.[1] !== '允许自动批准') throw Error('unexpected prompt')
          return { response: 1, checkboxChecked: false }
        }
      })
      await hit('批准策略')
      await p.getByRole('menuitemradio', { name: /^帮我批准/ }).click()
      await p.locator('.ruleButton[data-mode=auto]').waitFor()
      await input.fill('数值调到 3')
      await input.press('Enter')
      await p
        .locator('.answer')
        .getByText(/已核对预览/)
        .last()
        .waitFor()
      assert.equal(await reading.innerText(), '3')
      assert.equal(requests.at(-1)![0].result?.value, 3)
    } finally {
      await app.close()
    }
  },
)
