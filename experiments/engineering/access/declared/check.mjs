import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { workspace } from '../../../../src/core/store.ts'

const out = resolve(process.argv[2])
const mode = process.argv[3]
assert(['baseline', 'search', 'both', 'models', 'empty', 'invalid'].includes(mode))
fs.mkdirSync(out, { recursive: true })
const cwd = fs.mkdtempSync(join(out, mode + '-'))
const env = {
  PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, TAICHU_NODE: process.execPath,
  npm_config_offline: 'true', npm_config_update_notifier: 'false',
}
console.log(mode, cwd, process.version)
if (mode === 'baseline') {
  for (const f of ['src', 'package.json', 'tsconfig.json'])
    fs.cpSync(f, join(cwd, f), { recursive: true })
} else {
  for (const f of ['src', 'package.json', 'tsconfig.json'])
    fs.cpSync(f, join(cwd, f), { recursive: true })
  const pack = join(cwd, 'src/renderer/chat/additions')
  if (!['search', 'both'].includes(mode)) fs.unlinkSync(join(pack, 'search.json'))
  if (['search', 'empty'].includes(mode)) fs.unlinkSync(join(pack, 'models.json'))
  if (mode === 'invalid') {
    const bad = ['{', '{"action":"__proto__"}', '{"action":"search","script":"window.bad=true"}',
      '{"action":"constructor"}', '{"action":"models"}', 'null', '{"action":["search"]}']
    bad.forEach((data, i) => fs.writeFileSync(join(pack, i + '.json'), data))
  }
}
fs.symlinkSync(fs.realpathSync('node_modules'), join(cwd, 'node_modules'))
const start = Date.now()
execFileSync('npm', ['run', 'build'], { env, cwd, stdio: 'inherit' })
const built = Date.now()
console.log('build_ms', built - start)
const dir = join(cwd, 'workspace')
fs.mkdirSync(dir)
const data = workspace(dir, true)
data.appendTurn({ thread: 'a', id: 'one', text: '已存会话', reply: '蓝莓山谷', files: [] })
data.appendTurn({ thread: 'b', id: 'two', text: '无关会话', reply: '水面', files: [] })
const app = await _electron.launch({
  args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(cwd, 'profile'), '--disable-background-networking'],
  cwd, env,
})
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  page.setDefaultTimeout(6000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const input = page.getByRole('textbox', { name: '对话消息' })
  const menu = page.getByRole('group', { name: '添加菜单' })
  const dialog = page.getByRole('dialog', { name: '搜索' })
  const query = dialog.getByRole('textbox')
  const draft = '草稿来自独立样本'
  async function checkDraft() {
    assert.equal(await input.inputValue(), draft)
    assert(await page.getByTitle('移除 目录.txt').isVisible())
  }
  async function checkSearch() {
    await query.waitFor()
    assert.equal(await query.inputValue(), '')
    assert(await query.evaluate(el => el === document.activeElement))
    assert(!await menu.isVisible())
    await query.fill('蓝莓山谷')
    assert.equal(await dialog.getByRole('button').count(), 2)
    await button('已存会话', dialog).waitFor()
  }
  await page.locator('.online').waitFor()
  await input.fill(draft)
  const chooser = page.waitForEvent('filechooser')
  await input.press('Meta+u')
  await (await chooser).setFiles({ name: '目录.txt', mimeType: 'text/plain', buffer: Buffer.from('本地附件') })
  await checkDraft()
  await button('搜索').click()
  await checkSearch()
  await button('关闭', dialog).click()
  await input.press('Meta+k')
  await checkSearch()
  await query.press('Escape')
  await checkDraft()
  console.log('PASS top search, Cmd+K, Cmd+U, draft')
  await button('添加').click()
  const structure = await menu.evaluate(el => [...el.children].map(c => [c.tagName, c.textContent]))
  console.log('menu', JSON.stringify(structure))
  const reference = join(out, 'original.json')
  if (mode === 'baseline') fs.writeFileSync(reference, JSON.stringify(structure))
  const search = ['baseline', 'search', 'both'].includes(mode)
  const models = ['models', 'both', 'invalid'].includes(mode)
  assert.equal(await button('搜索对话', menu).count(), +search, '搜索对话')
  assert.equal(await button('管理模型', menu).count(), +models, '管理模型')
  assert.deepEqual(structure.filter(([, s]) => !['搜索对话', '管理模型'].includes(s)),
    JSON.parse(fs.readFileSync(reference)))
  if (models) {
    await button('管理模型', menu).click()
    await button('添加模型').waitFor()
    await button('返回工作台').click()
    await checkDraft()
    console.log('PASS models and return')
    await button('添加').click()
  }
  if (search) {
    for (const close of ['escape', 'button', 'backdrop']) {
      await button('搜索对话', menu).click()
      await checkSearch()
      if (close === 'escape') await query.press('Escape')
      if (close === 'button') await button('关闭', dialog).click()
      if (close === 'backdrop') await page.mouse.click(5, 5)
      await dialog.waitFor({ state: 'hidden' })
      assert(await input.evaluate(el => el === document.activeElement), close)
      await checkDraft()
      console.log('PASS focus and draft', close)
      await button('添加').click()
    }
    await button('搜索对话', menu).click()
    await checkSearch()
  } else {
    await page.keyboard.press('Escape')
    await input.press('Control+k')
    await checkSearch()
  }
  await button('已存会话', dialog).click()
  await page.locator('.answer').getByText('蓝莓山谷').waitFor()
  assert.equal(await input.inputValue(), '')
  await page.getByTitle(draft, { exact: true }).click()
  await checkDraft()
  assert.deepEqual(errors, [])
  assert(!await page.evaluate(() => window.bad))
  console.log('PASS thread navigation, draft restoration and no JS errors')
} finally {
  await app.close()
  console.log('electron_ms', Date.now() - built)
}
