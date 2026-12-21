import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture, controlHost, actionHost } from './support.ts'
import { bundleActions } from '../scripts/bundle-actions.ts'

function mixed(f: ReturnType<typeof fixture>) {
  const { entry } = actionHost(f, 'first')
  controlHost(f)
  bundleActions(f.home, ['control', 'first'])
  return entry
}
async function desktop(f: ReturnType<typeof fixture>, entry: string, profile: string) {
  const core = f.core(f.dir, '', entry)
  await core.ready
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, profile)],
    env: f.env as Record<string, string>,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const reading = () => page.locator('.viewer > output').innerText()
  const shot = async (name: string) => {
    if (process.env.TAICHU_PI_SCREEN)
      await page.screenshot({
        path: join(process.env.TAICHU_PI_SCREEN, name + '.png'),
        scale: 'css',
      })
  }
  async function close() {
    await app.close()
    core.child.kill()
    await core.exit
  }
  await button('展开侧栏').click()
  return { page, app, button, reading, shot, close }
}

test('Workbench: saved workspace data and independent artifact tiles survive navigation', async (t) => {
  const f = fixture(t)
  // Retain coverage of offline instruction editing with extensions enabled.
  delete f.env.TAICHU_PI_DIR
  const { app, page, button, close, shot } = await desktop(f, mixed(f), 'navigation')
  try {
    await button('设置').click()
    await page.getByRole('textbox', { name: '项目偏好' }).fill('把数值调到 3')
    await button('保存项目偏好').click()
    await page.getByText('修订 1', { exact: true }).waitFor()
    await button('返回工作台').click()
    await button('项目').click()
    assert.equal(await page.locator('.tabs').getByText('创作目标').count(), 0)
    const slider = page.getByRole('slider', { name: '数值', exact: true })
    for (const [i, key] of ['ArrowRight', 'ArrowRight'].entries()) {
      await slider.press(key)
      await page.getByText('数值 ' + (i + 2), { exact: true }).waitFor()
      await f.cli('run', f.dir, 'first', JSON.stringify({ id: 'entry', count: i + 1 }))
      await page.locator('.artifact').nth(i).waitFor()
    }
    await shot('workspace')
    await button('关闭测试任务 first').click()
    assert.equal(await page.locator('.tabs').getByText('测试任务 first').count(), 0)
    assert.equal(await slider.inputValue(), '3')
    await button('关闭参数面板').press('Enter')
    await page.waitForFunction(() => document.activeElement?.matches('.composer textarea'))
    await page.getByRole('textbox', { name: '对话消息' }).waitFor()
    assert.equal(await page.locator('aside').getByText('参数面板').count(), 0)
    await button('能力').click()
    await button('进入参数面板').click()
    await page.getByText(/数值 3/).waitFor()
    assert.equal(await page.locator('.tabs').getByText('测试任务 first').count(), 0)
    await button('添加').click()
    await page.locator('.popup').getByText('测试任务 first').click()
    await button('关闭测试任务 first').press('Enter')
    await page.waitForFunction(() =>
      document.activeElement?.matches('.projectTab button[aria-pressed="true"]'),
    )
    await page.getByText(/数值 3/).waitFor()
    assert.equal(f.manifest().artifacts.length, 2)
    await button('添加').click()
    await page.locator('.popup').getByText('测试任务 first').click()
    await page.locator('.tabs').getByText('参数面板').click()
    await button('能力').click()
    const catalog = page.locator('.catalog')
    await catalog.getByText('已接入 2 项').waitFor()
    const builtins = catalog.locator('section').filter({ hasText: '所有工作区' })
    const edge = await builtins.locator('h3 small').evaluate((el) => el.getBoundingClientRect().right)
    const gaps = await builtins
      .getByRole('switch')
      .evaluateAll((els, right) => els.map((el) => right - el.getBoundingClientRect().right), edge)
    assert.deepEqual(gaps, [1, 1, 1])
    assert.equal(await catalog.locator('h1').innerText(), '能力管理器')
    assert.equal(
      await catalog.locator('.viewer,.inspector,.desk,textarea,input[type=range]').count(),
      0,
    )
    assert.equal(await page.getByRole('slider').count(), 0)
    const filter = catalog.getByRole('textbox', { name: '搜索能力' })
    await filter.fill('first')
    assert.equal(await catalog.getByRole('article').count(), 1)
    await catalog.getByText('测试任务 first').waitFor()
    await filter.fill('不存在')
    await catalog.getByText('未找到匹配能力').waitFor()
    await filter.fill('')
    await shot('capabilities')
    await button('首页').click()
    assert.equal(await page.getByRole('textbox', { name: '对话消息' }).inputValue(), '')
    assert.equal(await page.locator('.sessions .child').count(), 0)
    assert.equal(f.manifest().goal.text, '把数值调到 3')
    await shot('home')
    await button('展开侧栏').click()
    const published = page.locator('.workspaceItem').filter({ hasText: '已发布产物' })
    assert.equal(await published.locator('small').innerText(), '2')
    await published.click()
    const cards = page.locator('.home .card')
    assert.equal(await cards.count(), 2)
    for (const [i, a] of f.manifest().artifacts.slice().reverse().entries()) {
      assert.equal(await cards.nth(i).locator('b').getAttribute('title'), a.id + '.txt')
      assert.equal((await f.cli('result', f.dir, a.id)).body, 'entry'.repeat(2 - i))
    }
    await shot('assets')
    await cards.nth(0).click()
    await page.getByText('文件信息').waitFor()
    await button('关闭文件').click()
    await page.getByText(/数值 3/).waitFor()
    await page.locator('.artifact').first().click()
    await button('返回编辑').click()
    await page.getByText(/数值 3/).waitFor()
    await button('素材').click()
    assert.equal(await page.locator('.home .card').count(), 2)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 600))
    for (const label of ['首页', '能力', '项目']) {
      await button(label).click()
      assert(await page.evaluate(() => document.body.scrollWidth === innerWidth))
    }
    await shot('compact')
  } finally {
    await close()
  }
})

test('Workbench: zoom and layout switches reverse from the current frame without changing the artwork', async (t) => {
  const f = fixture(t)
  const { page, button, close, reading } = await desktop(f, mixed(f), 'layout-motion')
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await button('项目').click()
    await page.waitForFunction(() => document.querySelector('input[type=range]:enabled'))
    const before = await reading()
    // Sample within one task so this checks continuity even on slow machines.
    async function reverse(selector: string, forward: string, back: string) {
      const bounds = await page.evaluate(
        ({ selector, forward, back }) => {
          const el = document.querySelector(selector)!
          const width = () => el.getBoundingClientRect().width
          const start = width()
          const trigger = (name: string) => {
            document.querySelector<HTMLButtonElement>('[aria-label="' + name + '"]')!.click()
            const animation = el.getAnimations().find((a) => a.id === 'layout-move')!
            const duration = Number(animation.effect!.getTiming().duration)
            if (duration < 100 || duration > 250)
              throw Error('Unexpected motion duration: ' + duration)
            animation.pause()
            return { animation, duration }
          }
          const first = trigger(forward)
          first.animation.currentTime = first.duration * 0.35
          const midway = width()
          const second = trigger(back)
          const reversed = width()
          second.animation.finish()
          return { start, midway, reversed, end: width() }
        },
        { selector, forward, back },
      )
      assert.ok(Math.abs(bounds.start - bounds.midway) > 1)
      assert.ok(Math.abs(bounds.midway - bounds.reversed) < 1)
      assert.ok(Math.abs(bounds.end - bounds.start) < 1)
    }
    await reverse('.viewer', '放大', '还原')
    assert.deepEqual(await reading(), before)
    await f.cli('run', f.dir, 'first', JSON.stringify({ id: 'entry', count: 1 }))
    await page.locator('.artifact').waitFor()
    await button('素材').click()
    await reverse('.card .cover', '列表', '网格')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await button('列表').click()
    assert.equal(await page.locator('.card .cover').evaluate((el) => el.getAnimations().length), 0)
    assert.equal(await page.locator('.cards.compact').count(), 1)
    await button('项目').click()
    await button('放大').click()
    assert.equal(await page.locator('.viewer.large').evaluate((el) => el.getAnimations().length), 0)
    await button('还原').click()
    assert.deepEqual(await reading(), before)
  } finally {
    await close()
  }
})

test('Workbench: stable navigation, reversible chat, split sizing and local discussion', async (t) => {
  const f = fixture(t)
  f.env.TAICHU_PI_DIR = 'disabled'
  const { page, app, button, close, reading, shot } = await desktop(
    f,
    mixed(f),
    'conversation-split',
  )
  const settle = () =>
    page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().map((a) => a.finished))
    })
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    await page.locator('.online').waitFor()
    const input = page.getByLabel('对话消息')
    await input.fill('原有草稿')
    // Navigation must preserve the settled draft, independent of stray keystrokes.
    await input.blur()
    assert.equal(await input.inputValue(), '原有草稿')
    await settle()
    const nav = await page.locator('aside').boundingBox()
    const frames = await page.evaluate(async () => {
      const field = document.querySelector('.composer')!
      const position = () => field.getBoundingClientRect().toJSON()
      const click = async (name: string) => {
        document.querySelector<HTMLButtonElement>('[aria-label="' + name + '"]')!.click()
        await Promise.resolve()
        const animation = field.getAnimations().find((a) => a.id === 'conversation-move')!
        animation.pause()
        return animation
      }
      const start = position()
      const move = await click('项目')
      move.currentTime = Number(move.effect!.getTiming().duration) * 0.3
      const middle = position()
      const returning = await click('展开对话')
      const reverse = position()
      returning.finish()
      return { start, middle, reverse, end: position() }
    })
    for (const key of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(frames.middle[key] - frames.reverse[key]) < 1, key)
      assert.ok(Math.abs(frames.start[key] - frames.end[key]) < 1, key)
    }
    assert(frames.start.width > frames.middle.width)
    assert(frames.start.x < frames.middle.x)
    await button('项目').click()
    await page.locator('.liveControl input:enabled').waitFor()
    await settle()
    assert.deepEqual(await page.locator('aside').boundingBox(), nav)
    assert.equal(await input.inputValue(), '原有草稿')
    const left = page.getByRole('separator', { name: '调整左侧栏宽度' })
    assert(await left.isVisible())
    const leftWidth = () =>
      page.locator('aside').evaluate((el) => el.getBoundingClientRect().width)
    const original = await leftWidth()
    const grip = (await left.boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 100)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2 + 85, grip.y + 110, { steps: 4 })
    await page.mouse.up()
    assert.equal(await leftWidth(), original + 85)
    await left.press('ArrowLeft')
    assert.equal(await leftWidth(), original + 61)
    await button('搜索').click()
    assert.equal(await leftWidth(), original + 61)
    await page.keyboard.press('Escape')
    await button('收起侧栏').click()
    await settle()
    assert(await left.isHidden())
    await button('展开侧栏').click()
    await settle()
    assert.equal(await leftWidth(), original + 61)
    await left.dblclick()
    assert.equal(await leftWidth(), original)
    const split = page.getByRole('separator', { name: '调整画布与对话宽度' })
    const width = () => page.locator('.assistant').evaluate((el) => el.clientWidth)
    const initial = await width()
    const rect = (await split.boundingBox())!
    await page.mouse.move(rect.x + 5, rect.y + 120)
    await page.mouse.down()
    await page.mouse.move(rect.x - 100, rect.y + 120, { steps: 4 })
    await page.mouse.up()
    await settle()
    assert((await width()) > initial + 80)
    await split.press('Enter')
    await settle()
    assert.equal(await width(), initial)
    const canvas = page.locator('.viewer > output')
    await page.locator('.liveControl input:enabled').press('End')
    await page.getByText(/数值 4/).waitFor()
    const readings = await reading()
    await canvas.click({ position: { x: 20, y: 30 } })
    await page.getByLabel('标注内容').fill('这一处如何调整？')
    await shot('point')
    await button('带入对话').click()
    assert.match(await input.inputValue(), /^原有草稿\n.*横向.*纵向.*这一处如何调整？/)
    assert.deepEqual(await reading(), readings)
    assert.equal(f.manifest().turns, undefined)
    assert.equal(f.manifest().artifacts, undefined)
    await button('展开对话').click()
    await button('继续编辑画布').click()
    await settle()
    assert.match(await input.inputValue(), /这一处如何调整/)
    const height = await canvas.evaluate((c) => c.clientHeight)
    await button('工具').click()
    await settle()
    assert((await canvas.evaluate((c) => c.clientHeight)) > height)
    await button('工具').click()
    await button('专注画布').click()
    await settle()
    assert(await input.isHidden())
    await button('还原布局').click()
    await settle()
    assert(await input.isVisible())
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const [w, h] of [
      [775, 540],
      [1024, 768],
      [1280, 800],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
        [w, h],
      )
      await page.waitForFunction((w) => innerWidth === w, w)
      await left.press('ArrowRight')
      await split.press('ArrowLeft')
      const layout = await page.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect()
        const chat = box('.assistant'),
          main = box('main'),
          controls = box('.inspector'),
          view = box('.viewer')
        return {
          full: Math.abs(main.height - chat.height) < 1 && Math.abs(chat.top - main.top) < 1,
          separate: controls.right <= chat.left && controls.top >= view.bottom - 1,
          fits: document.body.scrollWidth === innerWidth && view.width >= 280 && chat.width >= 260,
        }
      })
      assert.deepEqual(layout, { full: true, separate: true, fits: true })
      await left.press('Enter')
      await split.press('Enter')
    }
    await button('展开对话').click()
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
  } finally {
    await close()
  }
})

test('Workbench: the same discussion stays anchored between home and the project', async (t) => {
  const f = fixture(t)
  f.env.TAICHU_PI_DIR = 'disabled'
  fs.mkdirSync(f.dir)
  const { workspace } = await import('../src/core/store.ts')
  const history = workspace(f.dir, true)
  for (let n = 0; n < 20; n++)
    history.appendTurn({
      id: 'turn-' + n,
      thread: 'long',
      text: '场景 ' + n,
      reply: '晨光逐渐照亮山谷。'.repeat(10),
      files: [],
    })
  const { page, button, close } = await desktop(f, mixed(f), 'anchor')
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('.threadRow .child').click()
    await page.locator('.messages article').last().waitFor()
    const first = () =>
      page.locator('.messages').evaluate((log) => {
        const top = log.getBoundingClientRect().top
        return Array.from(log.children).findIndex(
          (node) => node.getBoundingClientRect().bottom > top,
        )
      })
    await page.locator('.messages').evaluate((log) => {
      log.scrollTop = log.scrollHeight / 3
    })
    await page.waitForFunction(() => document.querySelector('.messages')!.scrollTop > 0)
    async function alignment() {
      const result = await page
        .locator('.messages article')
        .first()
        .evaluate((row) => {
          const bounds = row.getBoundingClientRect()
          const rect = (selector: string) => row.querySelector(selector)!.getBoundingClientRect()
          return {
            questionRight: Math.abs(rect('.question').right - bounds.right) < 1,
            answerLeft: Math.abs(rect('.answer').left - bounds.left) < 1,
            separated:
              rect('.question').left > bounds.left + 20 && rect('.answer').right < bounds.right,
            editRight: Math.abs(rect('.promptRow .messageActions').right - bounds.right) < 1,
            overflow: row.scrollWidth > row.clientWidth + 1,
          }
        })
      assert.deepEqual(result, {
        questionRight: true,
        answerLeft: true,
        separated: true,
        editRight: true,
        overflow: false,
      })
    }
    const at = await first()
    assert(at > 0 && at < 15)
    await alignment()
    await button('项目').click()
    await page.locator('.studio .viewer > output').waitFor()
    await alignment()
    assert.equal(await first(), at)
    await button('展开对话').click()
    assert.equal(await first(), at)
  } finally {
    await close()
  }
})
