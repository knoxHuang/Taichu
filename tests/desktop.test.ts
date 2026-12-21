import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { _electron } from 'playwright-core'
import { fixture as workspaceFixture, testWindow } from './support.ts'

// Exercise the same workspace settings without a model service.
function fixture(t: Parameters<typeof workspaceFixture>[0]) {
  const f = workspaceFixture(t)
  delete f.env.TAICHU_PI_DIR
  return f
}

async function desktop(f: ReturnType<typeof fixture>, dir?: string) {
  const app = await _electron.launch({
    args: [
      'dist/desktop/main.js',
      ...(dir ? [dir] : []),
      '--user-data-dir=' + join(f.home, 'desktop'),
    ],
    env: f.env as Record<string, string>,
    timeout: 12000,
  })
  const page = await app.firstWindow({ timeout: 6000 })
  const initialWindow = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const initial = {
      visible: win.isVisible(),
      focused: win.isFocused(),
      focusable: win.isFocusable(),
    }
    // Keep hardware keystrokes out of the editor even during visible debugging.
    win.setFocusable(false)
    return initial
  })
  page.setDefaultTimeout(6000)
  const goal = page.locator('.composer textarea, #workspaceInstructions')
  const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const records = () => hit('工作区记录')
  if (dir) {
    await page.locator('.online').waitFor()
    await hit('展开侧栏')
    await hit('设置')
    await page.getByRole('textbox', { name: '项目偏好' }).waitFor()
  }
  async function shows(value: string) {
    await page.waitForFunction(
      (v) =>
        document.querySelector<HTMLTextAreaElement>('.composer textarea, #workspaceInstructions')
          ?.value === v,
      value,
    )
  }
  async function close() {
    await app
      .evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1
      })
      .catch(() => {})
    await app.close()
  }
  return { app, page, goal, shows, close, records, initialWindow }
}

test('G1 desktop: create, save, refuse damaged workspace and preserve the session', async (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const { app, page, goal, shows, close, initialWindow } = await desktop(f)
  try {
    assert.equal(initialWindow.visible, testWindow === 'visible')
    if (testWindow === 'hidden') {
      assert.equal(initialWindow.focused, false)
      assert.equal(initialWindow.focusable, false)
    }
    const select = async (path: string) =>
      app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, path)
    await select(f.dir)
    const picker = page.getByRole('button', { name: '选择工作区' })
    const options = page.getByRole('group', { name: '工作区选择' })
    await picker.click()
    await options.getByText('暂无最近工作区').waitFor()
    assert(await page.locator('aside').isHidden())
    assert.equal(await options.locator('[aria-current=true]').innerText(), '不使用工作区')
    await options.getByText('新建工作区').click()
    const field = options.getByLabel('工作区名称')
    await field.fill('../bad')
    assert(await options.getByLabel('创建并切换').isDisabled())
    await field.press('Escape')
    await options.getByLabel('搜索工作区').press('Escape')
    await options.waitFor({ state: 'hidden' })
    assert(await picker.evaluate((e) => e === document.activeElement))
    await picker.click()
    await options.getByText('新建工作区').click()
    await field.fill('workspace')
    await field.press('Enter')
    await picker.getByText('workspace').waitFor()
    const quick = join(f.home, 'Taichu', 'Workspaces', 'workspace')
    assert(fs.existsSync(join(quick, 'workspace.taichu.json')))
    await page.getByRole('button', { name: '展开侧栏' }).click()
    await page.getByRole('button', { name: '新建或打开工作区' }).click()
    await page.getByRole('button', { name: '打开工作区', exact: true }).click()
    const recovery = page.getByRole('dialog', { name: '无法打开工作区' })
    await recovery.getByText(f.dir, { exact: true }).waitFor()
    assert.equal(await page.locator('main > [role=alert]').count(), 0)
    assert.equal(fs.existsSync(join(f.dir, 'workspace.taichu.json')), false)
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
    })
    await recovery.getByRole('button', { name: '选择其他目录' }).click()
    await recovery.getByRole('button', { name: '在此新建' }).click()
    await recovery.waitFor({ state: 'hidden' })
    assert(fs.existsSync(join(f.dir, 'workspace.taichu.json')))
    await select(f.dir)
    await page.locator('.workspaceRow [title="' + fs.realpathSync(f.dir) + '"]').waitFor()
    await picker.click()
    const search = options.getByLabel('搜索工作区')
    await options.getByText('Workspaces', { exact: true }).waitFor()
    assert.equal(await options.getByText('workspace', { exact: true }).count(), 2)
    await search.fill('missing')
    await options.getByText('无匹配工作区').waitFor()
    await search.fill('TAICHU/WORKSPACES/')
    await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    assert(await options.isVisible())
    await search.press('Enter')
    await page.locator('.workspaceRow [title="' + fs.realpathSync(quick) + '"]').waitFor()
    await picker.click()
    await search.press('ArrowDown')
    assert(
      await options
        .locator('button[aria-current=true]')
        .evaluate((e) => e === document.activeElement),
    )
    await options.getByText('打开工作区…').click()
    await page.locator('.workspaceRow [title="' + fs.realpathSync(f.dir) + '"]').waitFor()
    await page.locator('.workspaceRow').getByText('workspace').waitFor()
    await shows('')
    await page.locator('.online').waitFor()
    await page.getByRole('button', { name: '当前工作区操作' }).click()
    await page.getByRole('button', { name: '项目偏好', exact: true }).click()
    await page.waitForFunction(() => document.activeElement?.id === 'workspaceInstructions')
    await goal.fill('桌面第一次保存')
    await page.getByRole('button', { name: /保存项目偏好/ }).click()
    await page.getByText('修订 1', { exact: true }).waitFor()
    assert.equal((await f.cli('open', f.dir)).goal.text, '桌面第一次保存')
    const broken = join(f.home, 'damaged')
    fs.mkdirSync(broken)
    await select(broken)
    for (const [raw, msg] of [
      ['{', /清单损坏/],
      ['{"version":9}', /版本不兼容/],
    ] as const) {
      fs.writeFileSync(join(broken, 'workspace.taichu.json'), raw)
      await page.getByRole('button', { name: '返回工作台' }).click()
      await page.getByRole('button', { name: '新建或打开工作区' }).click()
      await page.getByRole('button', { name: '打开工作区', exact: true }).click()
      await page.getByText(msg).waitFor()
      assert.equal(fs.readFileSync(join(broken, 'workspace.taichu.json'), 'utf8'), raw)
      await page.locator('.online').waitFor()
      await page.getByRole('button', { name: '设置' }).click()
      await shows('桌面第一次保存')
    }
    await f.cli('save', f.dir, '旧会话还能写')
    await shows('旧会话还能写')
  } finally {
    await close()
  }
})

test('G2 desktop: dirty editor, CLI conflict, bidirectional deliveries, Core death', async (t) => {
  const f = fixture(t)
  const core = f.core()
  await core.ready
  await f.cli('save', f.dir, '第一版')
  const { page, goal, shows, close, records } = await desktop(f, f.dir)
  try {
    await shows('第一版')
    await goal.fill('不丢掉我的输入')
    // Keep the dirty draft, but don't leave it accepting keystrokes while the CLI starts.
    await goal.blur()
    await f.cli('save', f.dir, '命令行的版本')
    await page.locator('.conflict').waitFor()
    assert.equal(await goal.inputValue(), '不丢掉我的输入')
    assert.equal(await page.locator('.conflict pre').innerText(), '命令行的版本')
    await page.getByText('保留我的输入，继续编辑').click()
    const watch = spawn(process.execPath, ['src/cli.ts', 'watch', f.dir], { env: f.env })
    try {
      const stream = createInterface({ input: watch.stdout })[Symbol.asyncIterator]()
      assert.equal(JSON.parse((await stream.next()).value!).snapshot.revision, 2)
      await page.getByRole('button', { name: /保存项目偏好/ }).click()
      const event = JSON.parse((await stream.next()).value!)
      assert.equal(event.snapshot.goal.text, '不丢掉我的输入')
      assert.equal(event.added.length, 1)
    } finally {
      watch.kill()
    }
    await page.getByText('修订 3', { exact: true }).waitFor()
    core.child.kill('SIGKILL')
    await core.exit
    const next = f.core()
    await next.ready
    await f.cli('save', f.dir, '重连后只出现一次', '--id', 'reconnect', '--revision', '3')
    await f.cli('save', f.dir, '重连后只出现一次', '--id', 'reconnect', '--revision', '3')
    await shows('重连后只出现一次')
    await records()
    assert.equal(await page.locator('li').count(), 4)
    assert.equal(await page.locator('code[title="reconnect"]').count(), 1)
    if (process.env.TAICHU_SCREENSHOT)
      await page.screenshot({ path: process.env.TAICHU_SCREENSHOT, scale: 'css' })
    await close()
    assert.equal((await f.cli('open', f.dir)).pid, next.child.pid)
  } finally {
    if (!page.isClosed()) await close()
  }
})

test('G2 desktop: missing last event, focus reconciliation, duplicate and reordered snapshots', async (t) => {
  const f = fixture(t)
  await f.core(f.dir, 'delivery').ready
  const { app, page, goal, shows, close, records } = await desktop(f, f.dir)
  try {
    await shows('')
    await f.cli('save', f.dir, 'missed')
    assert.equal(await goal.inputValue(), '')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].emit('focus')
    })
    await shows('missed')
    await f.cli('save', f.dir, 'newest')
    await shows('newest')
    await page.evaluate('window.taichu.refresh()')
    assert.equal(await goal.inputValue(), 'newest')
    await records()
    assert.equal(await page.locator('li').count(), 2)
  } finally {
    await close()
  }
})

test('G2 desktop: commit persisted before lost CLI reply, original ID after restart', async (t) => {
  const f = fixture(t)
  const first = f.core()
  await first.ready
  await f.cli('save', f.dir, 'initial')
  first.child.kill()
  await first.exit
  const interrupted = f.core(f.dir, 'after')
  await interrupted.ready
  const { page, shows, close, records } = await desktop(f, f.dir)
  try {
    await shows('initial')
    const args = ['save', f.dir, 'updated', '--id', 'save-2', '--revision', '1']
    await f.rejects('OFFLINE', ...args)
    assert.equal((await interrupted.exit).signal, 'SIGKILL')
    const retry = await f.cli(...args)
    assert.equal(retry.replayed, true)
    await shows('updated')
    await records()
    assert.equal(await page.locator('li').count(), 2)
    assert.equal(f.manifest().revision, 2)
  } finally {
    await close()
  }
})
test('Workbench: empty launch, temporary drafts, scoped saves and workspace switching', async (t) => {
  const f = fixture(t)
  const { createScratch, subscribe } = await import('../src/shared/client.ts')
  const home = process.env.HOME
  process.env.HOME = f.home
  try {
    const scratch = await createScratch(f.home)
    const other = await subscribe(scratch.directory, { change() {}, closed() {} })
    scratch.release()
    assert.equal((await f.cli('open', scratch.directory)).workspaceId, other.snapshot.workspaceId)
    assert(fs.existsSync(join(scratch.directory, '.taichu.lock')))
    other.close()
    for (let n = 0; n < 200 && fs.existsSync(scratch.directory); n++)
      await new Promise((r) => setTimeout(r, 10))
    assert(!fs.existsSync(scratch.directory))
  } finally {
    process.env.HOME = home
  }
  const other = join(f.home, 'other')
  fs.mkdirSync(f.dir)
  fs.mkdirSync(other)
  await f.cli('init', other)
  await f.cli('save', other, '另一个目标')
  const { app, page, goal, shows, close } = await desktop(f)
  const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const select = (path: string) =>
    app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: !path, filePaths: path ? [path] : [] })
    }, path)
  const menu = () => page.locator('.where .workspace').click()
  try {
    await hit('展开侧栏')
    await hit('设置')
    const personal = page.getByRole('textbox', { name: '个性化' })
    assert(
      (await page.evaluate(() => window.taichu.savePersonalization('长'.repeat(4001), true))).error,
    )
    await personal.fill('先给结论')
    assert.equal(await page.getByRole('textbox', { name: '项目偏好' }).count(), 0)
    await page.getByLabel('启用个性化').check()
    await personal.press('Meta+s')
    await page.getByRole('button', { name: '取消编辑个性化' }).waitFor({ state: 'hidden' })
    await hit('返回工作台')
    await hit('收起侧栏')
    await page.locator('aside').waitFor({ state: 'hidden' })
    const main = await page.locator('main').boundingBox()
    assert.equal(main?.width, await page.evaluate(() => window.innerWidth))
    await hit('展开侧栏')
    await hit('添加')
    const popup = page.locator('.popup')
    const bounds = await popup.boundingBox()
    const entry = await page.locator('.entry').boundingBox()
    assert(
      bounds &&
        entry &&
        bounds.width === 336 &&
        bounds.x === entry.x &&
        bounds.y >= 0 &&
        Math.abs(entry.y - bounds.y - bounds.height - 6) < 1,
    )
    assert.equal(await page.locator('canvas,.sessions button').count(), 0)
    assert(await popup.getByText('计划模式').isDisabled())
    await hit('管理能力')
    await page.locator('.catalog').getByText('尚未接入能力包').waitFor()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    await hit('只保留管理器')
    await page.locator('.catalog').getByText(/已启用 0 /).waitFor()
    await hit('首页')
    await page.locator('aside').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.top').innerText(), '')
    assert.equal(await page.locator('.composer').count(), 0)
    assert(await page.getByRole('button', { name: '打开工作区', exact: true }).isVisible())
    await hit('创建能力包')
    await page.getByRole('heading', { name: '你想创建什么能力？' }).waitFor()
    await page.locator('.wizardTop').getByText('能力管理器').click()
    await hit('首页')
    await hit('选择能力')
    await page.getByRole('switch', { name: '素材' }).click()
    await page.locator('.catalog').getByText(/已启用 1 /).waitFor()
    await hit('首页')
    await page.locator('.homePacks').getByText('素材').click()
    await page.getByText('当前工作区还没有已发布的产物。').waitFor()
    await hit('能力')
    await hit('恢复默认')
    await page.getByRole('button', { name: '打开通用对话' }).waitFor()
    await hit('首页')
    await goal.fill('留在临时对话')
    await hit('展开侧栏')
    await hit('新对话')
    await shows('')
    assert(await page.getByRole('button', { name: '收起侧栏' }).isVisible())
    assert.equal(await page.getByText('创作目标').count(), 0)
    await goal.fill('临时消息')
    await hit('最近对话列表')
    assert(await page.locator('.sessions').isHidden())
    await select('')
    await menu()
    await hit('新建工作区')
    await hit('新建工作区…')
    await shows('临时消息')
    assert(!fs.existsSync(f.file))
    await select(f.dir)
    await menu()
    await hit('新建工作区')
    await hit('新建工作区…')
    await page.locator('.online').waitFor()
    await shows('')
    assert.equal(await page.locator('aside').getByText('workspace', { exact: true }).count(), 1)
    assert.equal(await page.locator('.homeMeta .workspace').innerText(), 'workspace')
    assert.equal(await page.locator('.top strong').count(), 0)
    await hit('收起侧栏')
    await page.locator('aside').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.top').innerText(), '')
    await hit('展开侧栏')
    const name = page.locator('.workspaceName')
    await page.getByText('暂无对话或工程').waitFor()
    assert.equal(await name.innerText(), 'workspace')
    assert.equal(await name.getAttribute('aria-expanded'), null)
    assert.equal(await name.locator('svg').count(), 0)
    await hit('工作区列表')
    assert(await page.locator('#workspaceList').isHidden())
    await hit('工作区列表')
    assert.equal(await page.locator('#workspaceList').getByText('workspace').count(), 1)
    assert.equal(await page.locator('.workspaceChoices>button').count(), 0)
    assert.equal(await page.locator('aside').getByText('不使用工作区').count(), 0)
    assert.equal(await page.locator('.picker').count(), 0)
    await goal.fill('未发送消息')
    const contents = page.locator('#workspaceList #workspaceContents')
    await contents.getByText('未发送消息').waitFor()
    await hit('工作区列表')
    assert(await contents.isHidden())
    await hit('工作区列表')
    assert(await contents.isVisible())
    await name.click()
    assert.equal(await name.getAttribute('aria-expanded'), 'false')
    assert(await contents.isHidden())
    assert.equal(await page.locator('.picker:not([inert])').count(), 0)
    await name.press('Enter')
    await contents.getByText('未发送消息').waitFor()
    assert.equal(await name.getAttribute('aria-expanded'), 'true')
    await hit('当前工作区操作')
    await page.getByRole('group', { name: '当前工作区操作' }).getByText('不使用工作区').click()
    await page.getByRole('button', { name: '最近对话列表' }).waitFor()
    assert(await page.locator('.sessions').isHidden())
    await hit('最近对话列表')
    await page.locator('.sessions').getByText('留在临时对话').waitFor()
    await page.locator('.workspaceChoices').getByText('workspace', { exact: true }).click()
    await shows('未发送消息')
    await goal.fill('')
    await page.getByText('暂无对话或工程').waitFor()
    assert.equal(await name.getAttribute('aria-expanded'), null)
    await goal.fill('未发送消息')
    await goal.press('Enter')
    await goal.press('Meta+s')
    assert.equal(f.manifest().revision, 0)
    assert.equal(f.manifest().goal.text, '')
    await hit('设置')
    await shows('')
    await goal.fill('第一份指令')
    assert.equal(await personal.inputValue(), '先给结论')
    assert(await page.getByLabel('启用个性化').isChecked())
    await goal.press('Meta+s')
    await page.getByText('修订 1', { exact: true }).waitFor()
    const first = f.manifest()
    assert.equal(first.goal.text, '第一份指令')
    await goal.fill('工作区内未保存的输入')
    await hit('返回工作台')
    await select(other)
    await hit('新建或打开工作区')
    await page.getByLabel('工作区名称').waitFor()
    assert(await page.getByRole('button', { name: '新建工作区…' }).isVisible())
    assert(await page.getByRole('button', { name: '打开工作区', exact: true }).isVisible())
    assert.equal(await page.locator('.popup.picker').count(), 0)
    await hit('打开工作区')
    await page.locator('.workspaceRow').getByText('other').waitFor()
    await shows('')
    await hit('设置')
    await shows('另一个目标')
    assert.equal(await personal.inputValue(), '先给结论')
    assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /先给结论/)
    const result = await page.evaluate(
      ({ directory, workspaceId }) =>
        window.taichu.save({ directory, workspaceId }, 'wrong', 1, '错误的工作区'),
      { directory: f.dir, workspaceId: first.workspaceId },
    )
    assert(result.error)
    assert.equal((await f.cli('open', other)).goal.text, '另一个目标')
    assert.equal(f.manifest().revision, 1)
    await f.cli('save', f.dir, '命令行更新')
    await hit('返回工作台')
    await hit('搜索')
    const search = page.getByRole('combobox', { name: '侧栏搜索' })
    await search.fill('workspace')
    const spaces = page.getByRole('group', { name: '工作区', exact: true })
    assert.deepEqual(await spaces.getByRole('option').allTextContents(), ['workspace'])
    await spaces.getByRole('option', { name: 'workspace' }).click()
    await page.locator('.workspaceRow').getByText('workspace').waitFor()
    assert.match(await goal.inputValue(), /未发送消息/)
    await hit('设置')
    await shows('工作区内未保存的输入')
    await page.locator('.conflict').waitFor()
    assert(await page.getByRole('button', { name: '保存项目偏好' }).isDisabled())
    await hit('采用新版本')
    await shows('命令行更新')
    await hit('返回工作台')
    await menu()
    await page.locator('.spacePicker').getByText('不使用工作区').click()
    await page.locator('.sessions').getByText('留在临时对话').click()
    await shows('留在临时对话')
    await hit('搜索')
    await search.fill('other')
    await search.press('Enter')
    await page.locator('.workspaceRow').getByText('other').waitFor()
    await shows('')
    await hit('新对话')
    await goal.fill('另一份草稿')
    await hit('添加')
    await hit('放弃草稿…')
    await hit('放弃草稿')
    await shows('')
    assert.equal((await f.cli('open', other)).goal.text, '另一个目标')
    await hit('设置')
    await shows('另一个目标')
    await goal.fill('')
    await hit('清空项目偏好')
    await page.getByRole('dialog', { name: '清空项目偏好' }).waitFor()
    await page.locator('dialog[open]').getByText('取消').click()
    assert.equal((await f.cli('open', other)).goal.text, '另一个目标')
    await goal.fill('确认更新的目标')
    await hit('保存项目偏好')
    await page.getByText('修订 2', { exact: true }).waitFor()
    assert.equal((await f.cli('open', other)).goal.text, '确认更新的目标')
    assert.equal(f.manifest().goal.text, '命令行更新')
    // Inactive buffers still need close protection even after a successful save here.
    const warned = await app.evaluate(({ dialog, BrowserWindow }) => {
      let asked = false
      dialog.showMessageBoxSync = () => {
        asked = true
        return 0
      }
      BrowserWindow.getAllWindows()[0].close()
      return asked
    })
    assert.equal(warned, true)
    await shows('确认更新的目标')
  } finally {
    await close()
  }
})

test('Workbench: chat attachments stay separate from optional settings and never persist on save', async (t) => {
  const f = fixture(t)
  await f.cli('init', f.dir)
  const first = await desktop(f, f.dir)
  try {
    await first.page.getByRole('button', { name: '返回工作台' }).click()
    const { page, goal } = first
    const reference = join(f.home, 'local-reference.txt')
    fs.writeFileSync(reference, 'not part of the goal')
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), goal.press('Meta+u')])
    await picker.setFiles(reference)
    await page.locator('.refs').getByText('local-reference.txt').waitFor()
    await page.getByRole('button', { name: '设置' }).click()
    await goal.fill('第一行')
    await page.getByRole('textbox', { name: '个性化' }).fill('应用级偏好')
    await page.getByLabel('启用个性化').check()
    await page.getByRole('button', { name: '保存个性化' }).click()
    await page.getByRole('button', { name: '取消编辑个性化' }).waitFor({ state: 'hidden' })
    assert.equal(await goal.inputValue(), '第一行')
    await goal.press('End')
    await goal.press('Shift+Enter')
    await goal.pressSequentially('draft')
    await goal.press('Meta+s')
    await page.getByText('修订 1', { exact: true }).waitFor()
    assert.equal(f.manifest().goal.text, '第一行\ndraft')
    assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /local-reference|not part of the goal/)
  } finally {
    await first.close()
  }
  const second = await desktop(f, f.dir)
  try {
    await second.shows('第一行\ndraft')
    const personal = second.page.getByRole('textbox', { name: '个性化' })
    assert.equal(await personal.inputValue(), '应用级偏好')
    assert(await second.page.getByLabel('启用个性化').isChecked())
    assert.doesNotMatch(fs.readFileSync(f.file, 'utf8'), /应用级偏好/)
    assert.equal(await second.page.locator('.refs').count(), 0)
    await second.records()
    assert.equal(await second.page.locator('dialog li').count(), 1)
    await second.page.keyboard.press('Escape')
    await second.goal.fill('')
    await second.page.getByRole('button', { name: '清空项目偏好' }).click()
    await second.page.getByRole('button', { name: '确认清空' }).click()
    await second.page.getByText('修订 2', { exact: true }).waitFor()
    assert.equal(f.manifest().goal.text, '')
    assert.equal(f.manifest().useGoalInChat, undefined)
    assert.equal(await personal.inputValue(), '应用级偏好')
    await personal.fill('')
    await second.page.getByRole('button', { name: '清空个性化' }).click()
    await second.page.getByRole('dialog', { name: '清空个性化' }).waitFor()
    await second.page.getByRole('button', { name: '确认清空' }).click()
    await second.page.locator('dialog[open]').waitFor({ state: 'hidden' })
    assert(!(await second.page.getByLabel('启用个性化').isChecked()))
    assert.equal(f.manifest().revision, 2)
  } finally {
    await second.close()
  }
})

test('Workbench: reversible motion, inert exits and reduced motion', async (t) => {
  const { page, close } = await desktop(fixture(t))
  const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const settle = () =>
    page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().map((animation) => animation.finished))
    })
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.locator('.welcome').waitFor()
    const input = page.getByRole('textbox', { name: '对话消息' })
    await input.fill('保留草稿')
    assert(await page.locator('aside').isHidden())
    await hit('展开侧栏')
    await settle()
    // Start the reverse action inside the transition, independently of machine speed.
    const middle = await page.evaluate(async () => {
      const nav = document.querySelector('aside')!
      const width = nav.getBoundingClientRect().width
      nav.querySelector<HTMLButtonElement>('[aria-label="收起侧栏"]')!.click()
      await Promise.resolve()
      const slide = nav
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'margin-left')!
      slide.currentTime = Number(slide.effect!.getTiming().duration) / 2
      const x = nav.getBoundingClientRect().left
      document.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"]')!.click()
      return x < 0 && x > -width
    })
    assert.ok(middle)
    await settle()
    assert.equal((await page.locator('aside').boundingBox())?.x, 0)
    await hit('添加')
    await settle()
    const prior = await page.evaluate(async () => {
      const menu = document.querySelector<HTMLElement>('.popup')!
      const trigger = document.querySelector<HTMLButtonElement>('[aria-label="添加"]')!
      trigger.click()
      await Promise.resolve()
      const inert = menu.inert
      const fade = menu
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'opacity')!
      fade.currentTime = Number(fade.effect!.getTiming().duration) / 2
      const opacity = Number(getComputedStyle(menu).opacity)
      trigger.click()
      return { inert, opacity }
    })
    assert.ok(prior.inert && prior.opacity > 0 && prior.opacity < 1)
    await settle()
    await page.getByRole('group', { name: '添加菜单' }).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.popup').waitFor({ state: 'detached' })
    assert.equal(await input.inputValue(), '保留草稿')
    assert.equal(await input.evaluate((e) => e === document.activeElement), true)
    // Inspect the opening frame. Waiting for transitions would miss a remounted, faded header.
    await settle()
    const frames = await page.evaluate(async () => {
      const trigger = document.querySelector<HTMLButtonElement>('.brandrow [aria-label="搜索"]')!
      const header = trigger.parentElement!
      const message = document.querySelector('.composer textarea')!
      const origin = trigger.getBoundingClientRect()
      const frames = []
      for (const open of [true, false, true, false]) {
        document
          .querySelector<HTMLButtonElement>('aside:not([hidden]) .brandrow [aria-label="搜索"]')!
          .click()
        await Promise.resolve()
        const button = document.querySelector('aside:not([hidden]) .brandrow [aria-label="搜索"]')!
        const rect = button.getBoundingClientRect()
        const nav = button.closest('aside')!
        frames.push({
          toggled: !!nav.querySelector('.sidebarField') === open,
          stable:
            button === trigger &&
            button.parentElement === header &&
            origin.x === rect.x &&
            origin.y === rect.y &&
            message === document.querySelector('.composer textarea'),
          animations: nav
            .getAnimations({ subtree: true })
            .filter((a): a is CSSAnimation => a instanceof CSSAnimation)
            .map((a) => a.animationName),
        })
      }
      return frames
    })
    for (const frame of frames)
      assert.deepEqual(frame, { toggled: true, stable: true, animations: [] })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await page.locator('.workspaceList input').count(), 0)
    await hit('工作区列表')
    const trigger = page.getByRole('button', { name: '搜索', exact: true })
    const icon = await trigger.boundingBox()
    await hit('搜索')
    assert.deepEqual(await trigger.boundingBox(), icon)
    const search = page.getByRole('combobox', { name: '侧栏搜索' })
    assert.equal(await page.locator('dialog[open]').count(), 0)
    assert(await search.evaluate((e) => e === document.activeElement))
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
    await search.fill('无此结果')
    await page.getByText('无匹配内容').waitFor()
    await search.press('Enter')
    await search.fill('草稿')
    assert.deepEqual(await page.getByRole('option').allTextContents(), ['保留草稿'])
    await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    assert(await search.isVisible())
    await search.press('Escape')
    await page.locator('aside [aria-label="搜索"]:focus').waitFor()
    assert(await page.locator('#workspaceList').isHidden())
    assert.equal(await input.inputValue(), '保留草稿')
    await hit('收起侧栏')
    await page.keyboard.press('Meta+k')
    assert(await search.evaluate((e) => e === document.activeElement))
    await hit('退出搜索')
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
    assert.equal(await page.locator('main').evaluate((e) => e.clientWidth === innerWidth), true)
  } finally {
    await close()
  }
})
