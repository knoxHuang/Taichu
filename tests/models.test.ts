import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { relay } from '../src/desktop/modelService.ts'
import { fixture, controlledModels, piTestConfigured } from './support.ts'
import { workspace } from '../src/core/store.ts'
import { compatible, inferenceLabel, runnersFor, serviceURL } from '../src/shared/models.ts'
import { validEndpoint } from '../src/shared/protocol.ts'

const root = join(homedir(), '.taichu/local-ai')
const small = 'Qwen3-0.6B-4bit'
const large = 'Qwen3-4B-Instruct-2507-4bit'

test('Models: validate local ports, multilingual names and HTTPS service addresses', () => {
  const e = { port: 12999, name: 'local', modelId: 'models/qwen-4b' }
  assert.equal(validEndpoint(e), true)
  assert.equal(validEndpoint({ ...e, name: '写作模型' }), true)
  const codex = {
    ...e,
    modelId: 'codex/test',
    agent: 'codex' as const,
    remote: true,
    relayToken: 'a'.repeat(64),
  }
  assert.equal(validEndpoint(codex), true)
  assert.equal(validEndpoint({ ...codex, remote: false }), false)
  assert.equal(validEndpoint({ ...codex, relayToken: undefined }), false)
  assert.equal(compatible('codex', { provider: 'OpenAI', modelId: codex.modelId }), false)
  assert.equal(compatible('codex', { provider: 'Magpie', modelId: codex.modelId }), true)
  const gateway = { provider: 'Magpie', modelId: codex.modelId }
  const cli = { id: 'codex', installed: true } as const
  assert.deepEqual(runnersFor([cli], gateway, 'pi'), ['codex'])
  assert.deepEqual(runnersFor([cli], { ...gateway, provider: 'OpenAI 兼容' }, 'pi'), [])
  assert.deepEqual(runnersFor([cli, { id: 'pi', installed: true }], gateway, 'pi'), ['pi', 'codex'])
  const entry = {
    id: 'local',
    name: 'test',
    modelId: 'test',
    remote: false,
    baseUrl: 'http://127.0.0.1:3425/v1',
  }
  assert.equal(inferenceLabel({ ...entry, provider: 'OpenAI 兼容' }), '上游未知')
  assert.equal(inferenceLabel({ ...entry, provider: 'Magpie' }), '网关转发')
  assert.equal(inferenceLabel({ ...entry, provider: 'MLX' }), '本机推理')
  for (const base of [
    'http://cloud.example',
    'https://user:key@cloud.example',
    'file:///tmp/x',
    'https://example.org/a?key=bad',
  ])
    assert.equal(serviceURL(base), undefined)
  assert.equal(serviceURL('http://127.0.0.1:1234/v1/')?.base, 'http://127.0.0.1:1234/v1')
  for (const port of [80, 65536, 1111.1, NaN]) assert.equal(validEndpoint({ ...e, port }), false)
  for (const modelId of ['', '../x', '/tmp/x', 'bad model', '--help', 'name\nbit'])
    assert.equal(validEndpoint({ ...e, modelId }), false)
})
test(
  controlledModels
    ? 'Models: launch a controlled local process, verify real Pi, preserve service on failure, switch and reopen'
    : 'Models: launch native MLX, verify Pi, preserve a working service on failure, switch and reopen',
  {
    skip: controlledModels
      ? !piTestConfigured()
      : process.platform !== 'darwin' ||
        ![small, large].every((m) => fs.existsSync(join(root, m, 'model.safetensors'))),
    timeout: 90000,
  },
  async (t) => {
    const f = fixture(t)
    for (const key of Object.keys(f.env))
      if (key.startsWith('TAICHU_PI_')) delete f.env[key]
    const models = join(f.home, '.taichu/local-ai')
    fs.mkdirSync(join(f.home, '.taichu'), { mode: 0o700 })
    if (controlledModels) {
      fs.mkdirSync(join(models, 'python/bin'), { recursive: true })
      fs.symlinkSync(process.env.TAICHU_PI_DIR!, join(models, 'pi'))
      const launcher = fileURLToPath(new URL('./fixtures/mlxProcess.ts', import.meta.url))
      const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'"
      fs.writeFileSync(
        join(models, 'python/bin/python'),
        '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(launcher) + ' "$@"\n',
        { mode: 0o700 },
      )
      for (const model of [small, large]) {
        const folder = join(models, model)
        fs.mkdirSync(folder)
        fs.writeFileSync(join(folder, 'config.json'), '{"max_position_embeddings":16384}')
        fs.writeFileSync(join(folder, 'tokenizer_config.json'), '{}')
        fs.writeFileSync(join(folder, 'model.safetensors'), '')
      }
    } else fs.symlinkSync(root, models)
    const processEvents = (model: string) =>
      fs.readFileSync(join(models, model, 'fixture-requests'), 'utf8').trim().split('\n')
    fs.mkdirSync(f.dir)
    const store = workspace(f.dir, true)
    store.appendTurn({
      id: 'a',
      thread: 'a',
      text: 'private-test-message',
      reply: 'private-test-answer',
      files: [],
    })
    const initial = fs.readFileSync(f.file, 'utf8')
    const payloads: string[] = []
    let failing = true
    let gatewayUp = true
    let gatewayLimit: number | undefined
    let omitSecond = false
    const seen: string[] = []
    const token = 'mock-key-' + crypto.randomUUID()
    const server = createServer(async (req, res) => {
      if (req.headers.authorization === 'Bearer ' + token) seen.push(req.url!)
      if (req.url === '/api/hello') return res.end(gatewayUp ? '{"name":"magpie"}' : '{}')
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        const ids =
          req.headers.authorization === 'Bearer magpie-taichu'
            ? ['codex/one', 'codex/two']
            : omitSecond
              ? ['custom-model']
              : ['custom-model', 'second-model']
        return res.end(
          JSON.stringify({
            data: ids.map((id) => ({
              id,
              context_window: id === 'custom-model' ? 10000 : undefined,
              context_length: id === 'codex/two' ? gatewayLimit : undefined,
            })),
          }),
        )
      }
      let body = ''
      for await (const b of req) body += b
      payloads.push(body)
      if (failing) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end('{"error":{"message":"unavailable"}}')
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.end(
        'data: ' +
          JSON.stringify({
            id: 'check',
            object: 'chat.completion.chunk',
            model: 'custom-model',
            usage: {
              prompt_tokens: 3600,
              completion_tokens: 100,
              total_tokens: 3700,
              prompt_tokens_details: { cached_tokens: 800 },
            },
            choices: [
              {
                index: 0,
                delta: { role: 'assistant', content: '{"ok":true}' },
                finish_reason: 'stop',
              },
            ],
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
    // No weights, active model or workspace. Trying a new service must not
    // send a probe or lose the offline draft.
    const clean = join(f.home, 'clean')
    const local = join(clean, '.taichu/local-ai')
    fs.mkdirSync(local, { recursive: true, mode: 0o700 })
    fs.symlinkSync(join(models, 'pi'), join(local, 'pi'))
    const trial = await _electron.launch({
      args: ['dist/desktop/main.js', '--user-data-dir=' + join(clean, 'profile')],
      env: { ...f.env, HOME: clean } as Record<string, string>,
    })
    try {
      const page = await trial.firstWindow()
      page.setDefaultTimeout(9000)
      const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
      const field = page.getByLabel('对话消息')
      await field.fill('保留离线草稿')
      await hit('选择模型')
      await hit('添加模型')
      const addr = server.address()
      assert(addr && typeof addr !== 'string')
      await page.getByLabel('Base URL').fill('http://127.0.0.1:' + addr.port + '/v1')
      await hit('获取列表')
      await page.getByRole('checkbox', { name: 'custom-model' }).check()
      await page.getByRole('checkbox', { name: 'second-model' }).check()
      await page.getByLabel('显示名称 custom-model').fill('提纲')
      await page.getByLabel('显示名称 second-model').fill('分镜')
      await page.getByLabel('测试模型').selectOption('second-model')
      await hit('保存并试用')
      await page.locator('.engine').getByText(/分镜/).waitFor()
      assert.equal(await field.inputValue(), '保留离线草稿')
      await page.getByRole('button', { name: '查看上下文' }).hover()
      assert.match(await page.getByRole('tooltip').innerText(), /已用 0 Token/)
      assert.equal(payloads.slice().length, 0)
      await field.fill('')
      await page.locator('.engine').click()
      await page.locator('.modelPicker').getByText('提纲').waitFor()
    } finally {
      await trial.evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1
      })
      await trial.close()
    }
    const dir = join(f.home, 'profile')
    for (const reopen of [false, true]) {
      const app = await _electron.launch({
        args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + dir],
        env: f.env as Record<string, string>,
      })
      try {
        const page = await app.firstWindow({ timeout: 35000 })
        page.setDefaultTimeout(21000)
        const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
        await page.locator('.engine').waitFor()
        const engine = await page.locator('.engine').innerText()
        assert.ok(engine.includes(reopen ? small : large), engine)
        if (controlledModels && reopen)
          assert.equal(processEvents(small).filter((event) => event === 'ready').length, 2)
        const shot = async (name: string) => {
          if (process.env.TAICHU_PI_SCREEN)
            await page.screenshot({
              path: join(process.env.TAICHU_PI_SCREEN, name + '.png'),
              scale: 'css',
            })
        }
        const url =
          'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/v1'
        const row = (name: string) => page.locator('.modelRow').filter({ hasText: name })
        await page.locator('.engine').click()
        if (reopen) {
          const prior = payloads.length
          await shot('quick')
          await page.locator('.modelPicker').getByText('写作助手').click()
          await page.locator('.engine').getByText('写作助手').waitFor()
          assert.equal(payloads.length, prior)
          const activeState = await f.cli('open', f.dir)
          assert.equal(activeState.agent.remote, false)
          assert.match(await page.locator('.engine').innerText(), /上游未知/)
          assert.equal(activeState.nativeTools, undefined)
          await hit('批准策略')
          assert.equal(await page.getByRole('menuitemradio', { disabled: false }).count(), 4)
          await page.keyboard.press('Escape')
          assert.ok(seen.includes('/v1/chat/completions'))
          const chat = page.getByRole('textbox', { name: '对话消息' })
          await chat.fill('/context')
          await chat.press('Enter')
          const summary = await page.locator('.contextSummary').innerText()
          assert.match(summary, /0% 已用[\s\S]*已用 0，共 10K Token[\s\S]*剩余 100%/)
          assert.doesNotMatch(summary, /上次请求|用量未知/)
          await hit('查看上下文详情')
          await page
            .locator('.shortcutInfo')
            .getByText(/无法确认推理位置/)
            .waitFor()
          await page.keyboard.press('Escape')
          await chat.fill('测试自定义服务的消息')
          await chat.press('Enter')
          await page.getByText('1 轮', { exact: true }).waitFor()
          const ring = page.getByRole('button', { name: '查看上下文' })
          assert.equal(await ring.getAttribute('data-level'), 'normal')
          await ring.hover()
          const tip = page.getByRole('tooltip')
          assert.match(await tip.innerText(), /37% 已用（剩余 63%）/)
          await ring.click()
          assert.match(await page.locator('.contextSummary').innerText(), /已用 3.7K，共 10K Token/)
          await page.keyboard.press('Escape')
          assert.equal(JSON.parse(payloads.at(-1)!).model, 'custom-model')
          assert.match(payloads.at(-1)!, /测试自定义服务的消息/)
          assert.doesNotMatch(payloads.at(-1)!, /taichu-agent-|private-test/)
          assert.equal(fs.readFileSync(f.file, 'utf8').includes(token), false)
          await hit('当前工作区操作')
          await hit('当前工作区记录')
          await page.getByRole('dialog', { name: '工作区记录' }).waitFor()
          await hit('关闭')
          await hit('设置')
          await shot('general')
          await hit('模型')
          await hit('编辑 写作助手')
          assert.equal(await page.getByLabel('API Key').inputValue(), '')
          await page.getByLabel('Base URL').fill(url + '/changed')
          assert(await page.getByRole('button', { name: '保存并应用' }).isDisabled())
          await hit('获取列表')
          await page.getByText(/地址已改变/).waitFor()
          assert.ok(!seen.some((path) => path.includes('changed')))
          await page.getByLabel('Base URL').fill(url)
          await page.getByLabel('显示名称').fill('写作模型')
          await hit('保存并应用')
          await page.getByText(/当前使用 写作模型/).waitFor()
          await hit('编辑 写作模型')
          await hit('获取列表')
          await page.getByRole('checkbox', { name: 'second-model' }).check()
          await page.getByLabel('显示名称 second-model').fill('校对助手')
          await hit('保存并应用')
          await row('校对助手').waitFor()
          await hit('编辑 写作模型')
          await page.getByLabel('API Key').fill(token + '-rotated')
          await hit('获取列表')
          await page.getByText(/已恢复 2 个原有选择/).waitFor()
          assert.equal(await page.locator('.choices input:checked').count(), 2)
          await hit('保存并应用')
          await page.getByRole('dialog').waitFor({ state: 'hidden' })
          await row('校对助手').waitFor()
          await hit('编辑 写作模型')
          await page.getByLabel('API Key').fill(token)
          omitSecond = true
          await hit('获取列表')
          await page.getByText(/已恢复 1 个原有选择/).waitFor()
          assert(await page.getByRole('button', { name: '保存并应用' }).isDisabled())
          await page.getByRole('checkbox', { name: /确认保存后移除 second-model/ }).check()
          omitSecond = false
          await hit('保存并应用')
          await page.getByRole('dialog').waitFor({ state: 'hidden' })
          assert.equal(payloads.length, prior + 1)
          await hit('移除 绘本助手')
          await hit('确认移除')
          await row('绘本助手').waitFor({ state: 'detached' })
          assert.equal(
            JSON.parse(fs.readFileSync(join(dir, 'taichu-model.json'), 'utf8')).profiles.length,
            1,
          )
          await hit('Agent')
          await hit('重新扫描')
          await page.getByText('扫描完成。').waitFor()
          await page
            .locator('.agentRow')
            .filter({ hasText: 'Pi 1.10.0' })
            .getByText('使用中')
            .waitFor()
          await hit('模型')
          await hit('添加模型')
          await page.getByLabel('服务提供商').selectOption('Magpie')
          await page.getByLabel('Base URL').fill(url)
          assert.equal(await page.getByLabel('API Key').count(), 0)
          await hit('获取列表')
          for (const id of ['codex/one', 'codex/two'])
            await page.getByRole('checkbox', { name: id }).check()
          await hit('刷新列表')
          await page.getByText(/已获取 2 个模型/).waitFor()
          assert.equal(await page.locator('.choices input:checked').count(), 2)
          const beforeProbe = payloads.length
          await page.getByLabel('测试模型').selectOption('codex/two')
          await app.evaluate(({ dialog }) => {
            dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
          })
          await hit('测试连接')
          await page.getByText('codex/two 连接正常，已收到模型回复。').waitFor()
          assert.equal(payloads.length, beforeProbe + 1)
          assert.equal(JSON.parse(payloads.at(-1)!).model, 'codex/two')
          assert.doesNotMatch(payloads.at(-1)!, /测试自定义服务的消息|private-test/)
          await shot('test-model')
          await page.getByLabel('搜索模型').fill('two')
          assert.equal(await page.locator('.choices label').count(), 1)
          await hit('保存')
          const group = page.locator('.modelGroup').filter({ hasText: 'Magpie' })
          await group.getByText('codex/two', { exact: true }).waitFor()
          assert.equal(await group.locator('.modelRow').count(), 2)
          const denied = await page.evaluate(
            (baseUrl) =>
              window.taichu.model({
                op: 'save',
                draft: { id: '', name: '', provider: 'Magpie', baseUrl, modelId: 'codex/unlisted' },
              }),
            url,
          )
          assert.match(denied.error ?? '', /列表/)
          const before = payloads.length
          assert.equal(before, beforeProbe + 1)
          await app.evaluate(({ dialog }) => {
            dialog.showMessageBox = async () => {
              throw Error('unexpected switch prompt')
            }
          })
          gatewayUp = false
          await hit('切换到 codex/one')
          await page.getByText(/已切换到 codex\/one/).waitFor()
          const switched = await f.cli('open', f.dir)
          assert.equal(switched.agent.remote, true)
          assert.equal(switched.agent.modelId, 'codex/one')
          assert.equal(switched.nativeTools, undefined)
          await shot('gateway-settings')
          await hit('返回工作台')
          // Policy is selectable even when this gateway has neither native tools nor a canvas.
          await app.evaluate(({ dialog }) => {
            const prompts: string[] = []
            Object.assign(globalThis, { prompts })
            const previous = dialog.showMessageBox
            dialog.showMessageBox = async (
              _win: unknown,
              options?: import('electron').MessageBoxOptions,
            ) => {
              if (options?.defaultId !== 0 || options.cancelId !== 0) throw Error('unsafe defaults')
              prompts.push(options.message)
              if (prompts.length === 3) dialog.showMessageBox = previous
              return { response: prompts.length === 1 ? 0 : 1, checkboxChecked: false }
            }
          })
          const choose = async (mode: string) => {
            await hit('批准策略')
            await page.getByRole('menuitemradio', { name: new RegExp('^' + mode) }).click()
          }
          await choose('仅对话')
          await page.locator('.ruleButton[data-mode=chat]').waitFor()
          await choose('请求批准')
          await page.locator('.ruleButton[data-mode=ask]').waitFor()
          await choose('帮我批准')
          await page.evaluate(() => window.taichu.refresh())
          assert(await page.locator('.ruleButton[data-mode=ask]').isVisible())
          await choose('帮我批准')
          await page.locator('.ruleButton[data-mode=auto]').waitFor()
          await choose('完全访问权限')
          await page.locator('.ruleButton[data-mode=full]').waitFor()
          assert.deepEqual(await app.evaluate(() => Reflect.get(globalThis, 'prompts')), [
            '允许太初自动批准低风险操作？',
            '允许太初自动批准低风险操作？',
            '启用完全访问权限？',
          ])
          const rejected = await page.evaluate(async () => {
            const state = new Promise<import('../src/desktop/bridge.ts').DesktopState>(
              (resolve) => {
                const off = window.taichu.listen((s) => {
                  off()
                  resolve(s)
                })
              },
            )
            await window.taichu.refresh()
            const { snapshot, approval } = await state
            const { directory, workspaceId, epoch, modelGeneration } = snapshot!
            return window.taichu.chat(
              { directory, workspaceId },
              {
                op: 'chat',
                id: 'restricted',
                thread: 'restricted',
                parent: null,
                workspaceId,
                epoch,
                modelGeneration: modelGeneration!,
                approvalVersion: approval!.version,
                text: '查询工作区',
                files: [],
                picks: ['/tools'],
              },
              () => {},
            )
          })
          assert.match(rejected.error ?? '', /本轮工具仅限本机模型/)
          assert.equal(payloads.length, before)
          await page.locator('.engine').click()
          const filter = page.getByLabel('搜索模型或 Agent')
          await filter.fill('Pi magpie two')
          assert.equal(await page.locator('.modelOptions button').count(), 1)
          await filter.fill('magpie two')
          assert.equal(await page.locator('.modelOptions').getByText('codex/one').count(), 0)
          await page
            .locator('.modelPicker')
            .getByRole('button', { name: /^Pi · codex\/two/ })
            .click()
          await page
            .locator('.engine')
            .getByText(/codex\/two/)
            .waitFor()
          assert.equal(payloads.length, before)
          assert.equal(await ring.getAttribute('data-level'), 'unknown')
          assert(await page.locator('.ruleButton[data-mode=ask]').isVisible())
          const question = '网关恢复后重试'
          await chat.fill(question)
          await chat.press('Enter')
          await page
            .locator('.chatError')
            .getByText(/未连接到 Magpie/)
            .waitFor()
          assert.equal(await chat.inputValue(), question)
          assert.equal(payloads.length, before)
          await shot('chat-failure')
          await hit('模型设置')
          await page.getByRole('heading', { name: '模型', exact: true }).waitFor()
          await page.getByText('当前使用 codex/two').waitFor()
          await page.locator('.modelProblem').getByText('codex/two', { exact: true }).waitFor()
          await hit('返回工作台')
          assert.equal(await chat.inputValue(), question)
          assert.equal(payloads.length, before)
          gatewayUp = true
          gatewayLimit = 20000
          await hit('重试')
          await page.getByText('2 轮', { exact: true }).waitFor()
          assert.equal(payloads.length, before + 1)
          assert.equal(JSON.parse(payloads.at(-1)!).model, 'codex/two')
          assert.match(payloads.at(-1)!, /网关恢复后重试/)
          assert.equal(await page.locator('.chatError').count(), 0)
          await ring.hover()
          await tip.getByText('已用 3.7K，共 20K Token').waitFor()
          assert.match(await tip.innerText(), /18% 已用/)

          // The Codex CLI sometimes precedes its first message with tool metadata.
          // Only the original instructions and the final user message may cross the relay.
          const connection = await relay(
            { id: 'test', name: 'Sol', modelId: 'codex/two', baseUrl: url, provider: 'Magpie' },
            'magpie-taichu',
            'codex',
          )
          try {
            const message = (role: string, text: string) => ({
              type: 'message',
              role,
              content: [{ type: 'input_text', text }],
            })
            const instructions = message('developer', 'only these instructions')
            const user = message('user', 'only this question')
            const metadata = {
              type: 'additional_tools',
              role: 'developer',
              tools: ['private-tool'],
            }
            const forward = async (input: unknown[]) => {
              const { port, relayToken } = connection.endpoint
              const response = await fetch('http://127.0.0.1:' + port + '/v1/responses', {
                method: 'POST',
                headers: { Authorization: 'Bearer ' + relayToken },
                body: JSON.stringify({ model: 'codex/two', stream: true, input }),
              })
              await response.text()
              return response.status
            }
            const start = payloads.length
            for (const prefix of [[], [metadata]]) {
              assert.equal(
                await forward([
                  ...prefix,
                  instructions,
                  message('developer', 'private context'),
                  message('user', 'private environment'),
                  user,
                ]),
                200,
              )
              assert.deepEqual(JSON.parse(payloads.at(-1)!), {
                model: 'codex/two',
                stream: true,
                store: false,
                instructions: 'only these instructions',
                input: [{ role: 'user', content: user.content }],
              })
            }
            assert.equal(await forward([metadata, user]), 400)
            assert.equal(await forward([user, instructions, user]), 400)
            assert.equal(payloads.length, start + 2)
          } finally {
            connection.stop()
          }
          continue
        }
        await hit('管理模型')
        await hit('检查连接')
        await page.getByText(/连接正常/).waitFor()
        if (controlledModels) {
          const events = processEvents(large)
          assert.equal(events[0], 'ready')
          assert.ok(events.includes('completion'))
        }
        await hit('添加模型')
        await app.evaluate(({ dialog }) => {
          dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
        })
        assert(await page.getByRole('button', { name: '测试连接' }).isDisabled())
        await page.getByLabel('服务提供商').selectOption('OpenAI')
        assert.equal(await page.getByLabel('Base URL').inputValue(), 'https://api.openai.com/v1')
        await page.getByLabel('Base URL').fill('https://example.invalid/v1')
        await hit('获取列表')
        await page.getByText('已取消请求。').waitFor()
        await page.getByLabel('服务提供商').selectOption('OpenAI 兼容')
        await page.getByLabel('Base URL').fill(url)
        await page.getByLabel('显示名称').fill('写作助手')
        await page.getByLabel('API Key').fill(token)
        await hit('获取列表')
        assert.equal(await page.getByPlaceholder('输入模型 ID').count(), 0)
        await page.getByRole('checkbox', { name: 'custom-model' }).check()
        await hit('测试连接')
        await page.getByText(/拒绝访问|连接失败|请求失败/).waitFor()
        await page.getByText(/当前使用 Qwen3-4B/).waitFor()
        assert.ok(payloads.length)
        assert.equal(JSON.parse(payloads[0]).model, 'custom-model')
        assert.doesNotMatch(payloads.join(''), /private-test/)
        failing = false
        await hit('测试连接')
        await page
          .locator('.modelDialog')
          .getByText(/连接正常/)
          .waitFor()
        await shot('add')
        await hit('保存')
        await row('写作助手').waitFor()
        await hit('添加模型')
        await page.getByLabel('Base URL').fill(url)
        await page.getByLabel('显示名称').fill('绘本助手')
        await page.getByLabel('API Key').fill(token)
        await hit('获取列表')
        await page.getByRole('checkbox', { name: 'second-model' }).check()
        await hit('保存')
        await row('绘本助手').waitFor()
        await shot('models')
        const imported = join(f.home, '本地示例')
        fs.mkdirSync(imported)
        for (const name of ['config.json', 'tokenizer_config.json', 'model.safetensors'])
          fs.symlinkSync(join(models, small, name), join(imported, name))
        await app.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, imported)
        await hit('添加本地目录')
        await row('本地示例').waitFor()
        await hit('移除 本地示例')
        await hit('确认移除')
        await row('本地示例').waitFor({ state: 'detached' })
        assert.ok(fs.existsSync(join(imported, 'model.safetensors')))
        await hit('切换到 写作助手')
        await page.getByText(/已切换到 写作助手/).waitFor()
        assert.ok(seen.includes('/v1/models'))
        assert.ok(seen.includes('/v1/chat/completions'))
        await hit('切换到 ' + small)
        await page.getByText(/已切换到 Qwen3-0.6B/).waitFor()
        if (controlledModels) {
          assert.deepEqual(processEvents(small), ['ready'])
          await hit('检查连接')
          await page.getByText(/连接正常/).waitFor()
          assert.deepEqual(processEvents(small), ['ready', 'completion'])
        }
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setSize(775, 540),
        )
        await hit('添加模型')
        await shot('small')
        assert.ok(
          await page
            .locator('.modelDialog .primary')
            .evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight),
        )
        await hit('取消')
        assert.equal(fs.readFileSync(f.file, 'utf8'), initial)
        const raw = fs.readFileSync(join(dir, 'taichu-model.json'), 'utf8')
        assert.equal(raw.includes(token), false)
        assert.equal(JSON.parse(raw).selected, 'mlx:' + small)
        assert.equal(JSON.parse(raw).profiles.length, 2)
      } catch (e) {
        const page = app.windows()[0]
        if (page) console.log((await page.locator('body').innerText()).slice(-600))
        throw e
      } finally {
        await app.close()
      }
    }
  },
)
