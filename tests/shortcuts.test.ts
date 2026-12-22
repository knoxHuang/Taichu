import { skillLibrary } from '../src/core/skills.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture, controlHost, piTestConfigured as configured } from './support.ts'
import { workspace } from '../src/core/store.ts'
import { publish } from '../src/core/artifacts.ts'
import { chatPrompt } from '../src/core/chatPrompt.ts'
import { draftQuestions } from '../src/core/studio/draftIntent.ts'
import { resolveContext } from '../src/core/chatContext.ts'
import type { ChatRequest } from '../src/shared/protocol.ts'
import { shortcutAt } from '../src/renderer/chat/shortcuts.ts'

function skills(home: string) {
  for (const [name, description, body] of [
    ['需求梳理', 'brief', '先梳理目标'],
    ['分镜设计', 'storyboard', '用分镜表给出镜头和时长'],
    ['配色建议', 'palette', '提供色板'],
    ['rewrite', 'rewrite', '先给改写稿'],
  ]) {
    const path = join(home, '.agents', 'skills', name)
    fs.mkdirSync(path, { recursive: true })
    fs.writeFileSync(
      join(path, 'SKILL.md'),
      ['---', 'name: ' + name, 'description: ' + description, '---', body].join('\n'),
    )
  }
}

test('agent skills: portable frontmatter, distinct sources, stale or unsafe files', (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const write = (base: string, root: string, body: string) => {
    const dir = join(base, root, 'skills', 'sample')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      join(dir, 'SKILL.md'),
      '---\nname: sample\ndescription: >-\n  Real skill\n  description\n---\n' + body,
    )
    return dir
  }
  const dir = write(f.dir, '.agents', 'project')
  for (const root of ['.agents', '.codex', '.pi/agent', '.dsh', '.claude'])
    write(f.home, root, 'personal')
  fs.symlinkSync(join(f.home, '.codex/skills/sample'), join(f.dir, '.agents/skills/escape'))
  const library = skillLibrary(f.dir, f.home)
  const list = library.scan()
  assert.equal(list.length, 2)
  assert.deepEqual(list[0].sources, ['项目 · 通用'])
  assert.equal(list[1].sources.length, 5)
  assert.equal(list[0].description, 'Real skill description')
  assert.equal(library.resolve(list[0].id).body, 'project')
  fs.appendFileSync(join(dir, 'SKILL.md'), 'changed')
  assert.throws(() => library.resolve(list[0].id), /CHAT_REFERENCE/)
  assert.equal(library.resolve(list[1].id).body, 'personal')
})

test('shortcuts: caret boundaries, ordinary text and context integrity', (t) => {
  for (const text of [
    'https://example.com',
    'mail@sample',
    'C++',
    '3+2',
    '$100',
    '/tmp/x',
    '`$code',
    'hello /model ',
  ])
    assert.equal(shortcutAt(text, text.length), undefined, text)
  assert.deepEqual(shortcutAt('请用$分镜调整', 5), {
    section: '$',
    query: '分镜',
    start: 2,
    end: 5,
  })
  const f = fixture(t)
  skills(f.home)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const state = store.snapshot()
  const bytes = Buffer.from('current-only')
  const file = publish(
    f.dir,
    {
      kind: 'txt',
      action: 'report',
      source: 'a'.repeat(64),
      provider: 'demo',
      generation: 'g',
      command: 'c',
      version: 1,
      format: 1,
      revision: 0,
    },
    bytes,
  )
  store.publish(file)
  const request: ChatRequest = {
    op: 'chat',
    modelGeneration: 'fixture',
    workspaceId: state.workspaceId,
    epoch: state.epoch,
    id: 'a',
    thread: 'x',
    text: '给我建议',
    files: [],
    parent: null,
  }
  const library = skillLibrary(f.dir, f.home)
  const rewrite = library.scan().find((k) => k.name === 'rewrite')!
  const resolve = (picks: unknown) =>
    resolveContext(store.snapshot(), { ...request, picks } as ChatRequest, library)
  for (const bad of [
    ['$absent'],
    ['workspace', 'workspace'],
    ['artifact:../file'],
    ['goal:1'],
    ['/model'],
    ['/compact'],
    [null],
    [{ path: 'private' }],
  ]) {
    assert.throws(() => resolve(bad), /CHAT_REFERENCE|CHAT_INVALID/)
  }
  const key = 'artifact:' + file.id
  const info = resolve(['$' + rewrite.id, key])
  assert.match(JSON.stringify(info.references), /current-only/)
  assert.match(info.guidance.join(''), /改写稿/)
  assert(!info.allowProposal)
  assert.throws(
    () =>
      resolveContext(store.snapshot(), {
        ...request,
        picks: [key],
        files: [{ name: 'x.txt', text: 'x'.repeat(8192) }],
      }),
    /CHAT_BUDGET/,
  )
  const path = join(f.dir, '.taichu-artifacts', file.id + '.txt')
  fs.renameSync(path, path + '.old')
  fs.writeFileSync(path, Buffer.alloc(bytes.length))
  assert.throws(() => resolve([key]), /BAD_OUTPUT/)
  const turn = { id: 'one', thread: 'x', text: 'old-only', reply: 'old-answer', files: [] }
  const summary = { ...turn, id: 'two', text: '总结', reply: 'new-only', tags: ['/compact'] }
  const next = chatPrompt([turn, summary], 'continue', [])
  assert.match(next, /new-only/)
  assert.doesNotMatch(next, /old-only/)

  const questions = draftQuestions()
  const editor = {
    kind: 'studio' as const,
    target: 't',
    generation: 'g',
    base: 1,
    bindingId: 'same',
    label: '选区',
    values: { level: 2 },
  }
  const ask = { ...request, editor, text: '再减 1', approvalVersion: 'a' }
  const answer = { ...ask, text: '亮度', parent: ask.id, id: 'b' }
  const parts = { mode: 'subtract' as const, amount: 1 }
  for (const patch of [
    { parent: 'other' },
    { modelGeneration: 'stale' },
    { approvalVersion: 'stale' },
    { editor: { ...editor, bindingId: 'new' } },
    { editor: { ...editor, base: 2 } },
    { editor: { ...editor, target: 'other' } },
    { editor: { ...editor, generation: 'other' } },
    { editor: { ...editor, values: { level: 3 } } },
    { editor: undefined },
  ]) {
    questions.remember(ask, parts)
    assert.equal(questions.take({ ...answer, ...patch }), undefined)
    assert.equal(questions.take(answer), undefined)
  }
  questions.remember(ask, parts)
  assert.equal(questions.take({ ...answer, thread: 'different' }), undefined)
  assert.deepEqual(questions.take(answer), parts)
  assert.equal(questions.take(answer), undefined)
})

test(
  'shortcuts: Electron, real Pi, selections, retry, single-turn context and compaction',
  { skip: !configured(), timeout: 45000 },
  async (t) => {
    const f = fixture(t)
    skills(f.home)
    const requests: string[] = []
    const server = createServer(async (req, res) => {
      let raw = ''
      for await (const data of req) raw += data
      const body = JSON.parse(raw)
      assert.equal(body.tools?.length ?? 0, 0)
      requests.push(JSON.stringify(body.messages))
      if (requests.length === 1) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end('{"error":{"message":"fixture"}}')
        return
      }
      const delta = { role: 'assistant', content: '回复-' + requests.length }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.end(
        'data: ' +
          JSON.stringify({
            id: 'local',
            object: 'chat.completion.chunk',
            model: 'default_model',
            usage:
              requests.length === 2
                ? { prompt_tokens: 120, completion_tokens: 8, total_tokens: 128 }
                : undefined,
            choices: [{ index: 0, delta, finish_reason: 'stop' }],
          }) +
          '\n\ndata: [DONE]\n\n',
      )
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const addr = server.address()
    assert(addr && typeof addr !== 'string')
    Object.assign(f.env, { TAICHU_PI_PORT: String(addr.port) })
    fs.mkdirSync(f.dir)
    const store = workspace(f.dir, true)
    const { workspaceId } = store.snapshot()
    store.save({
      op: 'save',
      workspaceId,
      id: 'one',
      goal: { text: '只在指定轮次引用的内容' },
      base: 0,
    })
    store.appendTurn({
      id: 'long',
      thread: 'long',
      text: '超长对话',
      reply: '长'.repeat(8100),
      files: [],
    })
    await f.core(f.dir, '', controlHost(f).entry).ready
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
      env: f.env as Record<string, string>,
    })
    try {
      const page = await app.firstWindow()
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBoxSync = () => 1
      })
      page.setDefaultTimeout(5700)
      const b = (name: string) => page.getByRole('button', { name, exact: true })
      const input = page.getByRole('textbox', { name: '对话消息' })
      const popup = page.locator('.shortcutMenu:not([inert])')
      const choose = async (text: string, press = 'Enter') => {
        await input.fill(text)
        await popup.waitFor()
        await input.press(press)
        await popup.waitFor({ state: 'hidden' })
      }
      await page.locator('.online').waitFor()
      assert.deepEqual(
        await page.evaluate(() => window.taichu.savePersonalization('默认使用第三人称', true)),
        {},
      )
      const bounds = await page.locator('.composer').boundingBox()
      const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      assert(bounds && Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) < 1)
      assert(bounds.y > viewport.height / 2 && bounds.y + bounds.height < viewport.height * 0.8)
      await b('展开侧栏').click()
      await b('超长对话').click()
      await b('查看上下文').click()
      const context = page.getByRole('group', { name: '本轮上下文' })
      const details = () => b('查看上下文详情').click()
      assert.match(await context.innerText(), /暂无用量记录/)
      assert.doesNotMatch(await context.innerText(), /0% 已用|已用 0 Token/)
      assert.doesNotMatch(await context.innerText(), /预计带入/)
      await details()
      assert.match(await context.innerText(), /预计带入 0 \/ 1 轮[\s\S]*第 1 轮过长/)
      assert(await b('压缩对话').isDisabled())
      await b('新建对话').click()
      await input.fill('/')
      await popup.getByText('/model').waitFor()
      await input.press('ArrowDown')
      await input.press('Enter')
      await b('关闭计划模式').click()
      await input.fill('$')
      await input.press('Escape')
      assert.equal(await input.inputValue(), '$')
      await choose('$分镜', 'Tab')
      await b('移除 $分镜设计').waitFor()
      await choose('@项目偏好')
      await b('移除 @项目偏好').waitFor()
      await input.fill('故事第一句')
      await b('查看上下文').click()
      await details()
      assert.match(await context.innerText(), /分镜设计.*项目偏好/)
      assert(await b('压缩对话').isDisabled())
      await page.keyboard.press('Escape')
      await b('新对话').click()
      assert.equal(await page.locator('.pickChip').count(), 0)
      await page.locator('.threadRow').getByText('故事第一句').click()
      assert.equal(await page.locator('.pickChip').count(), 2)
      await input.press('Enter')
      await b('重试').click()
      await page.getByText('回复-2', { exact: true }).waitFor()
      assert.equal(requests.length, 2)
      for (const body of requests) {
        assert.match(body, /默认使用第三人称/)
        assert.match(body, /用分镜表/)
        assert.match(body, /只在指定轮次引用的内容/)
      }
      assert.deepEqual(f.manifest().turns.at(-1).tags, ['$分镜设计', '@项目偏好'])
      assert(!JSON.stringify(f.manifest().turns).includes('用分镜表'))
      await b('查看上下文').click()
      assert.match(await context.innerText(), /128 Token，窗口容量未知/)
      assert.doesNotMatch(await context.innerText(), /% 已用|返回输入/)
      assert(!JSON.stringify(f.manifest()).includes('contextUsage'))
      await details()
      assert.match(await context.innerText(), /预计带入 1 \/ 1 轮/)
      await b('压缩对话').click()
      await b('移除 /compact').click()
      await choose('/compact')
      await b('移除 /compact').waitFor()
      assert.equal(requests.length, 2)
      await input.press('Enter')
      await page.getByText('回复-3', { exact: true }).waitFor()
      assert.match(requests[2], /交接摘要/)
      assert.match(requests[2], /故事第一句/)
      assert.doesNotMatch(requests[2], /用分镜表|只在指定轮次|默认使用第三人称/)
      await choose('/context')
      assert.match(await context.innerText(), /暂无用量记录/)
      assert.doesNotMatch(await context.innerText(), /0% 已用|已用 0 Token/)
      assert.doesNotMatch(await context.innerText(), /128 Token/)
      await details()
      assert.match(await context.innerText(), /预计带入 1 \/ 2 轮[\s\S]*从摘要开始/)
      await page.keyboard.press('Escape')
      await input.fill('接着讲')
      await input.press('Enter')
      await page.getByText('回复-4', { exact: true }).waitFor()
      assert.match(requests[3], /回复-3/)
      assert.match(requests[3], /默认使用第三人称/)
      assert.doesNotMatch(requests[3], /只在指定轮次/)
      assert.doesNotMatch(requests[3], /故事第一句/)
      const recall = async (key: string, expected: string) => {
        await input.press(key)
        assert.equal(await input.inputValue(), expected)
      }
      await recall('Shift+ArrowUp', '')
      await input.dispatchEvent('keydown', { key: 'ArrowUp', isComposing: true })
      assert.equal(await input.inputValue(), '')
      await recall('ArrowUp', '接着讲')
      // Skip the generated summary prompt and do not restore the old skill or reference.
      await recall('ArrowUp', '故事第一句')
      await recall('ArrowUp', '故事第一句')
      assert.equal(await page.locator('.pickChip').count(), 0)
      await recall('ArrowDown', '接着讲')
      await recall('ArrowDown', '')
      assert.equal(requests.length, 4)
      await input.fill('草稿第一行\n第二行')
      await recall('ArrowUp', '草稿第一行\n第二行')
      assert(await input.evaluate((el: HTMLTextAreaElement) => el.selectionStart <= 5))
      await input.fill('')
      await b('项目').click()
      const slider = page.locator('.liveControl input:enabled')
      await slider.press('End')
      await page.getByText('数值 4', { exact: true }).waitFor()
      await input.fill('@')
      await popup.getByText('参数面板 · 4').click()
      await input.fill('解释当前读数')
      await input.press('Enter')
      await page.getByText('回复-5', { exact: true }).waitFor()
      assert.match(requests[4], /参数面板/)
      await recall('ArrowUp', '解释当前读数')
      assert.equal(await page.locator('.pickChip').count(), 0)
      await page.keyboard.insertText('及单位')
      await recall('ArrowDown', '解释当前读数及单位')
      await input.press('Enter')
      await page.getByText('回复-6', { exact: true }).waitFor()
      assert.deepEqual(
        f
          .manifest()
          .turns.slice(-2)
          .map((t: { text: string }) => t.text),
        ['解释当前读数', '解释当前读数及单位'],
      )
      await choose('@画布')
      await slider.press('Home')
      await page.getByText('数值 1', { exact: true }).waitFor()
      await input.fill('不应发送')
      await input.press('Enter')
      await page.getByText(/引用已变化/).waitFor()
      assert.equal(requests.length, 6)
      assert.equal(workspace(f.dir, false).snapshot().turns?.length, 6)
    } finally {
      await app.close()
    }
  },
)

test('shortcuts: narrow viewport, search, cursor insertion, menus', async (t) => {
  const f = fixture(t)
  skills(f.home)
  f.env.TAICHU_PI_DIR = 'disabled'
  await f.core().ready
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'user')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow, dialog }) => {
      dialog.showMessageBoxSync = () => 1
      const win = BrowserWindow.getAllWindows()[0]
      win.setFocusable(false)
      win.setContentSize(775, 540)
    })
    page.setDefaultTimeout(5000)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('.online').waitFor()
    const field = page.getByLabel('对话消息')
    const b = (name: string) => page.getByRole('button', { name, exact: true })
    const menu = page.locator('.shortcutMenu:not([inert])')
    const centeredMenu = async () => {
      const entry = await page.locator('.composer').boundingBox()
      const area = await menu.boundingBox()
      assert(entry && area)
      assert(Math.abs(entry.x + entry.width / 2 - 775 / 2) < 1)
      assert(entry.y > 270 && entry.y + entry.height < 440)
      assert(
        area.y >= 34 &&
          area.y + area.height <= entry.y &&
          area.x >= 0 &&
          area.x + area.width <= 775,
      )
    }
    await field.fill('前文 后文')
    await field.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(3, 3))
    await page.keyboard.insertText('$')
    await centeredMenu()
    await page.keyboard.insertText('分镜')
    await field.press('Enter')
    await b('移除 $分镜设计').waitFor()
    assert.equal(await field.inputValue(), '前文 后文')
    await field.press('Home')
    await field.press('Backspace')
    assert.equal(await page.locator('.pickChip').count(), 0)
    await b('添加').click()
    const menuBounds = async () => ({
      panel: await menu.boundingBox(),
      tabs: await menu.locator('.shortcutTabs').boundingBox(),
      hint: await menu.locator('.shortcutHint').boundingBox(),
    })
    const initial = await menuBounds()
    for (const name of ['命令', '引用', '添加', '技能']) {
      await b(name + '列表').click()
      assert.deepEqual(await menuBounds(), initial, name)
    }
    await page.getByLabel('搜索快捷项').fill('找不到这个技能')
    await menu.getByText('没有匹配的技能').waitFor()
    assert.deepEqual(await menuBounds(), initial)
    await page.getByLabel('搜索快捷项').fill('palette')
    assert.deepEqual(await menuBounds(), initial)
    await menu.getByText('配色建议').click()
    await b('移除 $配色建议').click()
    await field.fill('/model')
    await field.press('Enter')
    const picker = page.getByRole('group', { name: '选择模型' })
    const panel = await picker.boundingBox()
    const engine = page.locator('.engine')
    const trigger = await engine.boundingBox()
    const composer = await page.locator('.composer').boundingBox()
    assert(panel && trigger && composer)
    const approval = b('批准策略')
    const context = b('查看上下文')
    const left = await approval.boundingBox()
    const ring = await context.boundingBox()
    assert(left && ring)
    const middle = composer.x + composer.width / 2
    assert(left.x + left.width < middle && middle < ring.x)
    assert(ring.x + ring.width <= trigger.x)
    assert.equal(panel.x + panel.width, composer.x + composer.width)
    const center = trigger.x + trigger.width / 2
    assert(panel.x <= center && center <= panel.x + panel.width)
    assert(panel.y >= 34 && panel.y + panel.height <= composer.y && panel.x + panel.width <= 775)
    await page.keyboard.press('Escape')
    await engine.press('Enter')
    await picker.waitFor()
    assert.equal(await engine.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
    await page.keyboard.press('Escape')
    await b('添加').press('Tab')
    assert(await approval.evaluate((el) => el === document.activeElement))
    await approval.press('Tab')
    assert(await context.evaluate((el) => el === document.activeElement))
    const tip = await page.getByRole('tooltip').boundingBox()
    assert(tip && tip.x >= 0 && tip.x + tip.width <= 775)
    assert.equal(ring.y - tip.y - tip.height, 6)
    await context.press('Enter')
    const info = await page.getByRole('group', { name: '本轮上下文' }).boundingBox()
    assert(info && info.x + info.width === composer.x + composer.width)
    await page.keyboard.press('Escape')
    await approval.click()
    // The popover becomes visible before its toggle event positions it.
    await page.waitForFunction(() =>
      !!document.querySelector<HTMLElement>('.approvalPanel:popover-open')?.style.left,
    )
    const policy = await page.locator('.approvalPanel:popover-open').boundingBox()
    assert(policy && policy.x === composer.x)
    await page.keyboard.press('Escape')
    await field.fill('+')
    await centeredMenu()
    await field.press('Escape')
    await field.fill('@找不到这个名字')
    await menu.getByText('没有匹配的引用').waitFor()
    await field.press('Escape')
    assert.equal(await field.inputValue(), '@找不到这个名字')
    assert.equal(f.manifest().turns, undefined)
  } finally {
    await app.close()
  }
})
