import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture, controlHost, controlledModels, piTestConfigured as configured } from './support.ts'
import { textModel } from './fixtures/textModel.ts'
import { chatPrompt } from '../src/core/chatPrompt.ts'
import { workspace } from '../src/core/store.ts'
import type { ChatTurn } from '../src/shared/protocol.ts'

async function launch(f: ReturnType<typeof fixture>, mode: string, expandSidebar = true) {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, mode)],
    env: f.env as Record<string, string>,
  })
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  page.setDefaultTimeout(25000)
  const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
  try {
    await page.locator('.online').waitFor()
    if (expandSidebar) await hit('展开侧栏')
  } catch (e) {
    await app.close()
    throw e
  }
  return { app, page, hit }
}

test('Chat: keep ordinary messages intact and do not replay an echoed question as an answer', () => {
  const q = '你是什么模型？用的是什么 agent ？'
  const history = [
    { id: 'a', thread: 'one', files: [], text: q, reply: '我是什么模型? 用的是什么 AGENT?' },
  ]
  assert.equal(chatPrompt([], q, []), q)
  assert.doesNotMatch(chatPrompt([], '/help', []), /^\//)
  const next = chatPrompt(history, '请回答我的问题', [])
  assert.ok(next.includes(q))
  assert.ok(!next.includes(history[0].reply))
  const answered = history[0].reply + ' 我使用的是本地模型。'
  assert.ok(chatPrompt([{ ...history[0], reply: answered }], '继续', []).includes(answered))
})

test('Chat: legacy workspace remains readable, damaged turns cannot be loaded', (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const turn = { id: 'one', thread: 'a', text: '输入', reply: '回复', files: [] }
  store.appendTurn(turn)
  const saved = f.manifest()
  assert.deepEqual(workspace(f.dir, false).snapshot().turns, [turn])
  for (const turns of [
    [turn, turn],
    [{ ...turn, reply: '' }],
    [{ ...turn, stopped: false }],
    [{ ...turn, stopped: true, tags: ['/compact'] }],
    [{ ...turn, files: [{ name: 'secret', text: 'raw' }] }],
    {},
  ]) {
    fs.writeFileSync(f.file, JSON.stringify({ ...saved, turns }))
    assert.throws(() => workspace(f.dir, false), /INVALID/)
  }
})

test(
  'Chat: Electron and real Pi with controlled stream, scroll, retry, attachment isolation and offline history',
  { skip: !configured(), timeout: 60000 },
  async (t) => {
    const f = fixture(t)
    const bodies: string[] = []
    let partial = ''
    let append!: (text: string) => void
    const server = createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      bodies.push(body)
      if (bodies.length === 2) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end('{"error":{"message":"test"}}')
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const chunk = (content: string, finish_reason: string | null) =>
        'data: ' +
        JSON.stringify({
          id: 'chat',
          object: 'chat.completion.chunk',
          model: 'default_model',
          choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason }],
        }) +
        '\n\n'
      if (bodies.length === 1) {
        append = (text) => {
          partial += text
          res.write(chunk(text, null))
        }
        append('未完成的回复')
        return
      }
      if (bodies.length === 8) {
        res.end(chunk('我是什么', null) + chunk('模型？', 'stop') + 'data: [DONE]\n\n')
        return
      }
      res.end(chunk(bodies.length === 4 ? '第二轮回复' : '正式回复', 'stop') + 'data: [DONE]\n\n')
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    Object.assign(f.env, {
      TAICHU_PI_PORT: String((server.address() as import('node:net').AddressInfo).port),
    })
    const core = f.core()
    await core.ready
    const { app, page, hit } = await launch(f, 'stream', false)
    try {
      const input = page.getByRole('textbox', { name: '对话消息' })
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.locator('aside').waitFor({ state: 'hidden' })
      await input.fill('第一轮问题')
      const file = join(f.home, 'reference.txt')
      fs.writeFileSync(file, '仅限本轮的文件内容')
      const [picker] = await Promise.all([page.waitForEvent('filechooser'), input.press('Meta+u')])
      await picker.setFiles(file)
      await page.locator('.refs').getByText('reference.txt').waitFor()
      assert(await page.locator('aside').isHidden())
      const motion = await page.evaluate(async () => {
        const panel = document.querySelector('aside')!
        const field = document.querySelector('.composer')!
        const start = field.getBoundingClientRect()
        document.querySelector<HTMLButtonElement>('[aria-label="发送消息"]')!.click()
        await Promise.resolve()
        const slide = panel.getAnimations().find((a) => a.id === 'sidebar-enter')!
        const move = field.getAnimations().find((a) => a.id === 'conversation-move')!
        for (const animation of [slide, move]) {
          animation.pause()
          animation.currentTime = 140
        }
        const middle = field.getBoundingClientRect()
        const rail = panel.getBoundingClientRect()
        slide.finish()
        move.finish()
        const end = field.getBoundingClientRect()
        return {
          centered: Math.abs(start.left + start.width / 2 - innerWidth / 2) < 1,
          sliding: rail.left < 0 && rail.right > 0,
          moving: start.top < middle.top && middle.top < end.top,
          docked: end.bottom > innerHeight - 32 && end.left > start.left,
          duration: move.effect!.getTiming().duration,
        }
      })
      assert.deepEqual(motion, {
        centered: true,
        sliding: true,
        moving: true,
        docked: true,
        duration: 350,
      })
      await page.locator('.answer').getByText('未完成的回复').waitFor()
      await input.press('ArrowUp')
      assert.equal(await input.inputValue(), '第一轮问题')
      assert.equal(await page.locator('.refs').count(), 0)
      await input.press('ArrowDown')
      assert.equal(await input.inputValue(), '')
      assert.equal(bodies.length, 1)
      const log = page.locator('.messages')
      const scrollFromBottom = (gap: number) =>
        log.evaluate((el, gap) => {
          const moved = new Promise<number>((done) =>
            el.addEventListener('scroll', () => done(el.scrollTop), { once: true }),
          )
          el.scrollTop = el.scrollHeight - el.clientHeight - gap
          return moved
        }, gap)
      const position = async (marker: string) => {
        await log.getByText(marker).waitFor()
        return log.evaluate(async (el) => {
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
          return { top: el.scrollTop, gap: el.scrollHeight - el.clientHeight - el.scrollTop }
        })
      }
      // Lines can arrive before the previous automatic scroll event is delivered.
      for (let i = 0; i < 60; i++) {
        append('\n第' + i + '行')
        await sleep(5)
      }
      const end = await position('第59行')
      assert(end.top > 24 && Math.abs(end.gap) < 2, JSON.stringify(end))
      const paused = await scrollFromBottom(24)
      append('\n上翻阅读')
      assert.equal((await position('上翻阅读')).top, paused)
      await scrollFromBottom(0)
      append('\n继续跟随')
      assert(Math.abs((await position('继续跟随')).gap) < 2)
      assert.equal(f.manifest().turns, undefined)
      assert.ok(await input.evaluate((el) => el === document.activeElement))
      await input.press('Escape')
      await log.getByText('已停止', { exact: true }).waitFor()
      assert.ok(await input.evaluate((el) => el === document.activeElement))
      assert.equal(await input.inputValue(), '')
      assert.equal(await page.locator('.chatError').count(), 0)
      assert.deepEqual(await log.locator('.answer').allTextContents(), [partial])
      const stopped = f.manifest().turns
      assert.equal(stopped.length, 1)
      assert.equal(stopped[0].stopped, true)
      assert.equal(stopped[0].reply, partial)
      assert.deepEqual(stopped[0].files, ['reference.txt'])
      await input.fill('根据补充资料续写')
      const [extra] = await Promise.all([page.waitForEvent('filechooser'), input.press('Meta+u')])
      await extra.setFiles({
        name: 'extra.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('补充原文'),
      })
      await page.locator('.refs').getByText('extra.txt').waitFor()
      await input.press('Enter')
      await page
        .getByRole('alert')
        .filter({ hasText: /本地 Pi 未配置或未返回有效结果/ })
        .waitFor()
      assert.ok(await input.evaluate((el) => el === document.activeElement))
      assert.deepEqual(f.manifest().turns, stopped)
      await hit('Agent 设置')
      await page.getByRole('heading', { name: 'Agent', exact: true }).waitFor()
      await hit('返回工作台')
      await page.locator('.refs').getByText('extra.txt').waitFor()
      assert.equal(await input.inputValue(), '根据补充资料续写')
      assert.equal(bodies.length, 2)
      await hit('重试')
      await page.getByText('2 轮', { exact: true }).waitFor()
      assert.ok(await input.evaluate((el) => el === document.activeElement))
      assert.deepEqual(f.manifest().turns[1].files, ['extra.txt'])
      assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /仅限本轮|补充原文/)
      await input.fill('接着写')
      await input.press('Enter')
      await page.getByText('3 轮', { exact: true }).waitFor()
      const turns: ChatTurn[] = f.manifest().turns
      assert.equal(turns.length, 3)
      assert(turns.every((turn) => turn.thread === turns[0].thread))
      assert.equal(f.manifest().revision, 0)
      assert.equal(await page.locator('.messages').count(), 1)
      assert.deepEqual(
        await page.locator('.answer').allTextContents(),
        turns.map((t) => t.reply),
      )
      if (process.env.TAICHU_PI_SCREEN)
        await page.screenshot({
          path: join(process.env.TAICHU_PI_SCREEN, 'conversation.png'),
          scale: 'css',
        })
      await hit('新对话')
      assert.equal(await page.locator('.answer').count(), 0)
      assert(await page.getByRole('button', { name: '新对话', exact: true }).isVisible())
      assert.equal(await page.locator('aside').getAttribute('aria-hidden'), 'false')
      await input.press('ArrowUp')
      assert.equal(await input.inputValue(), '')
      await input.fill('另一段对话')
      await input.press('Enter')
      await page.getByText('1 轮', { exact: true }).waitFor()
      assert.equal(bodies.length, 5)
      assert.match(bodies[0], /仅限本轮的文件内容/)
      for (const body of bodies.slice(1, 3)) {
        assert.match(body, /补充原文/)
        assert.doesNotMatch(body, /仅限本轮/)
        const prompt = JSON.parse(body).messages.at(-1).content[0].text
        const history = JSON.parse(prompt.match(/^本次对话历史：(.+)$/m)[1])
        assert.deepEqual(history, [{ user: '第一轮问题', assistant: partial, stopped: true }])
      }
      assert.match(bodies[3], /第一轮问题/)
      assert.match(bodies[3], /正式回复/)
      assert.doesNotMatch(bodies[3], /仅限本轮|补充原文/)
      assert.doesNotMatch(bodies[4], /第一轮问题|正式回复|仅限本轮|未完成的回复/)
      assert.equal(f.manifest().turns.length, 4)
      assert.equal(await page.getByRole('button', { name: '设为创作目标' }).count(), 0)
      await hit('设置')
      const editor = page.getByRole('textbox', { name: '项目偏好' })
      const personal = page.getByRole('textbox', { name: '个性化' })
      await personal.fill('喜欢短句，少用形容词')
      await page.getByLabel('启用个性化').check()
      await hit('保存个性化')
      await page.getByRole('button', { name: '取消编辑个性化' }).waitFor({ state: 'hidden' })
      assert.equal(f.manifest().revision, 0)
      assert.equal(await editor.inputValue(), '')
      await editor.fill('每个故事都要包含纸飞机')
      await page.getByLabel('启用项目偏好').check()
      await hit('保存项目偏好')
      await page.getByText('修订 1', { exact: true }).waitFor()
      await hit('返回工作台')
      assert.equal(await page.locator('.pinned').count(), 0)
      assert.equal(await page.getByText('每个故事都要包含纸飞机').count(), 0)
      await hit('新对话')
      await hit('查看上下文')
      await hit('查看上下文详情')
      assert.match(
        await page.getByRole('group', { name: '本轮上下文' }).innerText(),
        /个性化 · 项目偏好/,
      )
      await page.keyboard.press('Escape')
      await hit('添加')
      assert.equal(
        await page
          .locator('.popup')
          .getByText(/创作目标|项目偏好/)
          .count(),
        0,
      )
      await page.getByRole('button', { name: /计划模式/ }).click()
      await input.fill('做一部短片')
      await input.press('Enter')
      await page.getByText('1 轮', { exact: true }).waitFor()
      assert.match(bodies[5], /纸飞机/)
      assert.match(bodies[5], /喜欢短句/)
      assert.match(bodies[5], /项目偏好优先于个性化/)
      assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /喜欢短句/)
      assert.match(bodies[5], /计划模式/)
      assert.equal(f.manifest().turns.at(-1).plan, true)
      await hit('设置')
      await page.getByLabel('启用项目偏好').uncheck()
      await hit('保存项目偏好')
      await page.getByText('修订 2', { exact: true }).waitFor()
      await hit('返回工作台')
      await input.fill('下一轮')
      await input.press('Enter')
      await page.getByText('2 轮', { exact: true }).waitFor()
      assert.doesNotMatch(bodies[6], /纸飞机|计划模式/)
      assert.match(bodies[6], /喜欢短句/)
      assert.equal(f.manifest().goal.text, '每个故事都要包含纸飞机')
      assert.equal(f.manifest().revision, 2)
      const before = f.manifest().turns
      await hit('设置')
      await page.getByLabel('启用个性化').uncheck()
      await hit('保存个性化')
      await hit('返回工作台')
      await input.fill('你是什么模型？')
      await input.press('Enter')
      await page.getByText(/模型只重复了问题/).waitFor()
      assert.equal(await page.locator('.chatError').getByRole('button').count(), 1)
      assert.deepEqual(f.manifest().turns, before)
      assert.doesNotMatch(bodies[7], /纸飞机|喜欢短句/)
      assert.equal(await input.inputValue(), '你是什么模型？')
      await hit('重试')
      await page.getByText('3 轮', { exact: true }).waitFor()
      assert.equal(f.manifest().turns.length, before.length + 1)
      for (const body of bodies) assert.equal(JSON.parse(body).tools?.length ?? 0, 0)
      await hit('搜索')
      await page.getByRole('combobox', { name: '侧栏搜索' }).fill('第一轮问题')
      await page.getByRole('group', { name: '对话' }).getByRole('option').click()
      assert.deepEqual(
        await page.locator('.answer').allTextContents(),
        turns.map((t) => t.reply),
      )
    } finally {
      await app.close()
      core.child.kill()
      await core.exit
    }
    delete f.env.TAICHU_PI_DIR
    await f.core().ready
    const offline = await launch(f, 'offline')
    try {
      await offline.hit('第一轮问题')
      await offline.page.locator('.messages').waitFor()
      await offline.page.getByText('已停止', { exact: true }).waitFor()
      assert.deepEqual(await offline.page.locator('.answer').allTextContents(), [
        partial,
        '正式回复',
        '第二轮回复',
      ])
      assert(await offline.page.getByRole('button', { name: '发送消息' }).isDisabled())
    } finally {
      await offline.app.close()
    }
  },
)

test('Chat: archive is reversible, deletion checks the exact thread and last turn', (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const { epoch, workspaceId } = store.snapshot()
  const a = { id: '1', thread: 'one', text: 'a', reply: 'b', files: [] }
  const b = { ...a, id: '2', thread: 'two' }
  store.appendTurn(a)
  store.appendTurn(b)
  const request = {
    op: 'thread' as const,
    workspaceId,
    epoch,
    thread: 'one',
    last: '1',
    archived: false,
  }
  assert.throws(
    () => store.changeThread({ ...request, action: 'delete', epoch: 'stale' }),
    /CHANGED/,
  )
  store.changeThread({ ...request, action: 'archive' })
  assert.throws(() => store.changeThread({ ...request, action: 'delete' }), /CHAT_CHANGED/)
  assert.deepEqual(workspace(f.dir, false).snapshot().archivedThreads, ['one'])
  const archived = {
    ...request,
    archived: true,
    expectedArchivedAt: store.snapshot().archivedAt!.one,
  }
  store.changeThread({ ...archived, action: 'restore' })
  store.changeThread({ ...request, action: 'archive' })
  assert.throws(() => store.changeThread({ ...archived, action: 'delete' }), /CHAT_CHANGED/)
  store.changeThread({
    ...archived,
    action: 'restore',
    expectedArchivedAt: store.snapshot().archivedAt!.one,
  })
  store.appendTurn({ ...a, id: '3' })
  assert.throws(() => store.changeThread({ ...request, action: 'delete' }), /CHAT_CHANGED/)
  store.changeThread({ ...request, action: 'delete', last: '3' })
  assert.deepEqual(workspace(f.dir, false).snapshot().turns, [b])
  assert.equal(f.manifest().revision, 0)
})

test('Chat: Electron archives, reopens, restores and deletes only the selected conversation', async (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const a = { id: '1', thread: 'one', text: '画面构图', reply: '先画剪影', files: [] }
  store.appendTurn(a)
  store.appendTurn({ ...a, id: '2', thread: 'two', text: '场景设计' })
  const core = f.core()
  await core.ready
  const first = await launch(f, 'a')
  try {
    await first.hit('场景设计')
    const row = first.page.locator('.threadRow').filter({ hasText: '画面构图' })
    await row.hover()
    const archive = row.getByRole('button', { name: '归档会话 画面构图' })
    await archive.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    assert.equal(await archive.evaluate((el) => getComputedStyle(el).opacity), '1')
    if (process.env.TAICHU_PI_SCREEN)
      await first.page.screenshot({
        path: join(process.env.TAICHU_PI_SCREEN, 'archive-hover.png'),
        scale: 'css',
      })
    await archive.click()
    await row.waitFor({ state: 'detached' })
    assert.ok(Date.parse(f.manifest().archivedAt.one))
    assert.equal(await first.page.locator('dialog[open]').count(), 0)
    assert.equal(await first.page.locator('.question').innerText(), '场景设计')
    assert.equal(await first.page.locator('.threadRow').count(), 1)
    assert.equal(f.manifest().turns.length, 2)
  } finally {
    await first.app.close()
    core.child.kill()
    await core.exit
  }
  await f.core().ready
  const { page, app, hit } = await launch(f, 'b')
  try {
    await hit('设置')
    await hit('归档')
    const filter = page.getByRole('searchbox', { name: '搜索已归档的会话' })
    await filter.fill('没有结果')
    await page.getByText('没有匹配的会话').waitFor()
    await filter.fill('构图')
    assert.equal(
      await page.locator('.archiveRow time').getAttribute('datetime'),
      f.manifest().archivedAt.one,
    )
    await page.getByLabel('会话类型').selectOption('plan')
    await page.getByText('没有匹配的会话').waitFor()
    await page.getByLabel('会话类型').selectOption('all')
    await hit('取消归档')
    await page.getByText('没有匹配的会话').waitFor()
    await hit('返回工作台')
    await page.locator('.answer').waitFor()
    assert.equal(await page.locator('.threadRow').count(), 2)
    const archive = page.getByRole('button', { name: '归档会话 画面构图' })
    await archive.focus()
    await archive.press('Enter')
    await archive.waitFor({ state: 'detached' })
    await hit('设置')
    await hit('归档')
    await hit('删除')
    await hit('取消')
    assert.equal(f.manifest().turns.length, 2)
    await hit('删除')
    await hit('确认删除')
    await page.getByText('暂无已归档的会话').waitFor()
    assert.deepEqual(
      f.manifest().turns.map((x: ChatTurn) => x.thread),
      ['two'],
    )
    assert.equal(f.manifest().revision, 0)
  } finally {
    await app.close()
  }
})

test(
  controlledModels
    ? 'Chat: real Pi carries short messages, runtime identity and legacy history across the loopback'
    : 'Chat: managed Qwen answers short messages and reports the actual runtime',
  {
    skip:
      !configured() ||
      (!controlledModels && process.env.TAICHU_PI_MODEL_NAME !== 'Qwen3-4B-Instruct-2507-4bit'),
    timeout: 90000,
  },
  async (t) => {
    const f = fixture(t)
    const question = '你是什么模型？用的是什么 agent ？'
    const rewrite = '把“夜晚的河面”改写成一句包含“月光”和“渔船”的场景描写。只给出改写后的句子。'
    const messages = ['测试', '123', '测试，你是什么 agent 什么模型？']
    const follow = '请回答我的问题'
    const inputs = [question, rewrite, ...messages, follow]
    const answers = [
      '当前是 Pi 与回环测试模型。',
      '一艘渔船划过铺满月光的河面。',
      '收到测试。',
      '收到数字。',
      '这轮由 Pi 与回环测试模型处理。',
      '历史问题的回答是 Pi 与回环测试模型。',
    ]
    const requests = controlledModels
      ? await textModel(t, f, (prompt) => {
          const input = prompt.split('\n\n当前用户消息\n\n').at(-1)!
          return answers[inputs.indexOf(input)] ?? null
        })
      : undefined
    const model = controlledModels ? /回环测试模型/ : /Qwen3-4B/i
    const prior = {
      id: 'old',
      thread: 'old',
      text: question,
      reply: '我是什么模型？用的是什么 agent ？',
      files: [],
    }
    fs.mkdirSync(f.dir)
    workspace(f.dir, true).appendTurn(prior)
    await f.core().ready
    const { app, page, hit } = await launch(f, 'identity')
    try {
      const input = page.getByRole('textbox', { name: '对话消息' })
      const engine = await page.locator('.engine').innerText()
      assert.match(await page.locator('.connection').innerText(), /Pi 1.10.0/)
      assert.match(engine, controlledModels ? model : /Qwen3-4B-Instruct-2507-4bit/)
      // A fresh thread exposed an echo that the previous multi-turn probe missed.
      await input.fill(question)
      await hit('发送消息')
      await page.getByText('1 轮', { exact: true }).waitFor()
      const identity = (await page.locator('.answer').last().innerText()).trim()
      assert.match(identity, /\bPi\b/i)
      assert.match(identity, model)
      if (requests) assert.equal(identity, answers[0])
      assert.equal(f.manifest().turns.at(-1).reply.trim(), identity)
      await input.fill(rewrite)
      await hit('发送消息')
      await page.getByText('2 轮', { exact: true }).waitFor()
      const rewritten = await page.locator('.answer').last().innerText()
      assert.match(rewritten, /月光/)
      assert.match(rewritten, /渔船/)
      assert.doesNotMatch(rewritten, /改写成一句|只给出改写/)
      if (process.env.TAICHU_PI_SCREEN)
        await page.screenshot({
          path: join(process.env.TAICHU_PI_SCREEN, 'answers.png'),
          scale: 'css',
        })
      if (requests) assert.equal(rewritten, answers[1])
      await hit('新对话')
      let last = ''
      for (const [i, q] of messages.entries()) {
        await input.fill(q)
        await hit('发送消息')
        await page.getByText(i + 1 + ' 轮', { exact: true }).waitFor()
        const answer = (await page.locator('.answer').last().innerText()).trim()
        assert.notEqual(answer, q)
        assert.notEqual(answer, last)
        if (requests) assert.equal(answer, answers[i + 2])
        last = answer
      }
      assert.match(last, /\bPi\b/i)
      assert.match(last, model)

      // The pre-fix conversation is oldest. It must be usable without modifying old messages.
      await page.locator('.threadRow .child').last().click()
      assert.equal(await page.locator('.answer').innerText(), prior.reply)
      await input.fill(follow)
      await hit('发送消息')
      await page.getByText('2 轮', { exact: true }).waitFor()
      const followup = await page.locator('.answer').last().innerText()
      assert.match(followup, /\bPi\b/i)
      assert.match(followup, model)
      const turns = f.manifest().turns
      assert.deepEqual(turns[0], prior)
      if (requests) {
        assert.equal(followup, answers[5])
        assert.deepEqual(
          turns.slice(1).map((turn: ChatTurn) => [turn.text, turn.reply]),
          inputs.map((input, i) => [input, answers[i]]),
        )
        assert.equal(requests.length, inputs.length)
        for (const { system } of requests)
          assert.match(system, /Agent 是 Pi 1\.10\.0（RPC），模型是 回环测试模型/)
        assert.equal(requests[0].prompt, question)
        assert.ok(requests[1].prompt.includes(answers[0]))
        assert.equal(requests[2].prompt, messages[0])
        assert.ok(requests[5].prompt.includes(question))
        assert.ok(!requests[5].prompt.includes(prior.reply))
      }
      if (process.env.TAICHU_PI_SCREEN)
        await page.screenshot({
          path: join(process.env.TAICHU_PI_SCREEN, 'followup.png'),
          scale: 'css',
        })
    } finally {
      await app.close()
    }
  },
)

test('Chat: settings filters archives across workspaces without switching the editor', async (t) => {
  const f = fixture(t)
  const other = join(f.home, '月球小镇')
  const seed = (dir: string, titles: string[]) => {
    fs.mkdirSync(dir)
    const store = workspace(dir, true)
    const { workspaceId, epoch } = store.snapshot()
    titles.forEach((text, i) => {
      const id = 'turn-' + i
      store.appendTurn({
        id,
        thread: id,
        text,
        reply: '已收到',
        files: [],
        ...(i === 1 ? { plan: true as const } : {}),
      })
      store.changeThread({
        op: 'thread',
        workspaceId,
        epoch,
        thread: id,
        last: id,
        archived: false,
        action: 'archive',
      })
    })
  }
  seed(f.dir, ['角色动作分镜', '制作计划初稿'])
  seed(other, ['月光下的屋顶配色', '第一艘飞船抵达时的开场旁白', '小镇居民的对话'])
  const core = f.core()
  await core.ready
  const { app, page, hit } = await launch(f, 'archive-filter')
  try {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, other)
    await hit('新建或打开工作区')
    await hit('打开工作区')
    await page.locator('.workspaceRow').getByText('月球小镇').waitFor()
    core.child.kill()
    await core.exit
    await hit('设置')
    await hit('归档')
    await page.locator('.archivePage').waitFor()
    assert.equal(await page.locator('.archiveGroup').count(), 2)
    assert.equal(await page.locator('.archiveRow').count(), 5)
    if (process.env.TAICHU_PI_SCREEN)
      await page.screenshot({
        path: join(process.env.TAICHU_PI_SCREEN, 'settings-archive.png'),
        scale: 'css',
      })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(775, 540))
    assert(await page.locator('.archivePage').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.getByLabel('筛选工作区').selectOption({ label: 'workspace' })
    assert.equal(await page.locator('.archiveRow').count(), 2)
    await page.getByLabel('会话类型').selectOption('plan')
    await hit('取消归档')
    await page.getByText('没有匹配的会话').waitFor()
    assert.deepEqual(f.manifest().archivedThreads, ['turn-0'])
    await page.getByLabel('会话类型').selectOption('all')
    await hit('删除')
    await hit('确认删除')
    await page.getByText('没有匹配的会话').waitFor()
    assert.equal(f.manifest().turns.length, 1)
    await hit('返回工作台')
    assert.equal(await page.locator('.workspaceName').innerText(), '月球小镇')
    assert.equal(
      JSON.parse(fs.readFileSync(join(other, 'workspace.taichu.json'), 'utf8')).turns.length,
      3,
    )
  } finally {
    await app.close()
  }
})

test(
  'Chat: explicit editor adjustments update visible controls without model output',
  { skip: !configured() },
  async (t) => {
    const f = fixture(t)
    const { entry } = controlHost(f)
    let requests = 0
    let release!: () => void
    const server = createServer((_req, res) => {
      requests++
      const chunk = {
        id: 'mock',
        object: 'chat.completion.chunk',
        model: 'default_model',
        choices: [
          { index: 0, delta: { role: 'assistant', content: '改为 2 吧' }, finish_reason: 'stop' },
        ],
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(
        'data: ' +
          JSON.stringify({
            ...chunk,
            choices: [
              {
                index: 0,
                delta: { role: 'assistant', content: '数值调成 1' },
                finish_reason: null,
              },
            ],
          }) +
          '\n\n',
      )
      release = () => res.end('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n')
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const addr = server.address()
    assert(addr && typeof addr !== 'string')
    f.env.TAICHU_PI_PORT = String(addr.port)
    await f.core(f.dir, 'view-order', entry).ready
    const { app, page, hit } = await launch(f, 'edits')
    try {
      const input = page.getByLabel('对话消息')
      const send = async (text: string) => {
        const n = await page.locator('.messages article').count()
        await input.fill(text)
        await input.press('Enter')
        const row = page.locator('.messages article:not(.streaming)').nth(n)
        await row.waitFor()
        return row.locator('.answer').innerText()
      }
      const reading = async () => Number(await page.locator('.viewer > output').innerText())
      await hit('项目')
      const slider = page.locator('.liveControl input:enabled')
      await slider.press('End')
      await page.locator('.viewer').getByText('数值 4', { exact: true }).waitFor()
      await slider.press('ArrowLeft')
      await page.locator('.viewer').getByText('数值 3', { exact: true }).waitFor()
      const rule = page.getByRole('button', { name: '批准策略' })
      const choose = async (mode: string) => {
        await rule.click()
        await page.getByRole('menuitemradio', { name: new RegExp('^' + mode) }).click()
      }
      await app.evaluate(({ dialog }) => {
        const prompts: string[] = []
        Object.assign(globalThis, { prompts })
        dialog.showMessageBox = async (
          _win: unknown,
          options?: import('electron').MessageBoxOptions,
        ) => {
          if (!options || options.defaultId !== 0 || options.cancelId !== 0)
            throw Error('unsafe defaults')
          prompts.push(options.message)
          return { response: prompts.length === 1 ? 0 : 1, checkboxChecked: false }
        }
      })
      const prompts = () => app.evaluate(() => Reflect.get(globalThis, 'prompts') as string[])
      assert.match((await rule.getAttribute('title')) ?? '', /请求批准/)
      await input.fill('请把画布数值调高到 4。')
      assert.match((await rule.getAttribute('title')) ?? '', /提案待审/)
      await input.fill('数值调到 3')
      assert.match((await rule.getAttribute('title')) ?? '', /本机核对/)
      await input.fill('改为 2 吧')
      await hit('批准策略')
      await page.getByText(/批准后才将当前画布调到 2/).waitFor()
      await page.keyboard.press('Escape')
      assert.equal(await reading(), 3)
      await hit('暂停')
      assert.match((await rule.getAttribute('title')) ?? '', /不调整/)
      await hit('继续')
      await slider.waitFor()
      assert.match((await rule.getAttribute('title')) ?? '', /预览前确认/)
      await input.press('Enter')
      await page.getByText('未批准预览，画布未修改。', { exact: true }).waitFor()
      assert.equal(await input.inputValue(), '改为 2 吧')
      assert.equal(await reading(), 3)
      assert.equal(f.manifest().turns, undefined)
      const hold = join(f.home, 'hold-2')
      fs.writeFileSync(hold, '')
      await input.fill('改为 2 吧')
      await input.press('Enter')
      for (let i = 0; i < 200 && !fs.existsSync(hold + '.waiting'); i++)
        await new Promise((r) => setTimeout(r, 10))
      assert(fs.existsSync(hold + '.waiting'))
      await hit('停止回复')
      fs.unlinkSync(hold)
      await page.getByText('已停止回复', { exact: true }).waitFor()
      for (let i = 0; i < 200 && !fs.existsSync(hold + '.released'); i++)
        await new Promise((r) => setTimeout(r, 10))
      assert(fs.existsSync(hold + '.released'))
      await slider.waitFor()
      assert.equal(await reading(), 3)
      await choose('帮我批准')
      await page.locator('.ruleButton[data-mode=auto]').waitFor()
      assert.match((await rule.getAttribute('title')) ?? '', /直接预览/)
      const reply = await send('改为 2 吧')
      assert.deepEqual(await prompts(), [
        '应用本次画布调整？',
        '应用本次画布调整？',
        '允许太初自动批准低风险操作？',
      ])
      assert.equal(await slider.inputValue(), '2')
      assert.equal(await reading(), 2)
      assert.match(reply, /数值.*3.*2/)
      await hit('撤销应用')
      await page.locator('.viewer').getByText('数值 3', { exact: true }).waitFor()
      assert.equal(await reading(), 3)
      assert.equal(await slider.inputValue(), '3')
      assert.match(await send('数值调到 9'), /1.*4/)
      await hit('暂停')
      assert.match(await send('改为 2 吧'), /暂不可调/)
      await hit('继续')
      assert.equal(await slider.inputValue(), '3')
      assert.equal(requests, 0)
      await choose('请求批准')
      await page.locator('.ruleButton[data-mode=ask]').waitFor()
      await input.fill('不要将数值调成 2，请解释原理')
      assert.match((await rule.getAttribute('title')) ?? '', /文字回复/)
      await input.press('Enter')
      await page.locator('.streaming .answer').getByText('数值调成 1').waitFor()
      assert.equal(await slider.inputValue(), '3')
      await input.fill('数值调成 2')
      await input.press('Enter')
      await page.locator('.followUps').getByText('数值调成 2').waitFor()
      await input.fill('现在数值是多少？')
      await input.press('Alt+Enter')
      await slider.press('ArrowRight')
      release()
      await page.getByText(/未能确认调整/).waitFor()
      await page.getByText(/未能确认当前读数/).waitFor()
      assert.equal(requests, 1)
      assert.equal(await slider.inputValue(), '4')
      assert.equal(await reading(), 4)
    } finally {
      await app.close()
    }
  },
)
