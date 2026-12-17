import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { workspace } from '../../../src/core/store.ts'

const removed = process.argv.includes('--removed')
const root = resolve(process.argv.slice(2).find(a => !a.startsWith('--')) ?? tmpdir())
mkdirSync(root, { recursive: true })
const home = mkdtempSync(join(root, 'direct-'))
console.log(home)
const dir = join(home, 'workspace')
mkdirSync(dir)
const title = '云层色调'
const draft = '未发送的薄荷草稿'
workspace(dir, true).appendTurn({
  id: 'first', thread: 'sky', text: title, reply: '试试琥珀色。', files: [],
})
const app = await _electron.launch({
  args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(home, 'profile')],
  env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, TAICHU_NODE: process.execPath },
})
try {
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  page.setDefaultTimeout(8000)
  const button = (name, owner = page) => owner.getByRole('button', { name, exact: true })
  const input = page.getByRole('textbox', { name: '对话消息' })
  const menu = page.getByRole('group', { name: '添加菜单' })
  const search = button('搜索对话', menu)
  const modal = page.getByRole('dialog', { name: '搜索' })
  const query = modal.getByRole('textbox')
  const focused = async el => assert(await el.evaluate(e => document.activeElement === e), String(el))
  async function checkOpen() {
    await query.waitFor()
    await focused(query)
    assert.equal(await query.inputValue(), '')
    assert.equal(await button('添加').getAttribute('aria-expanded'), 'false')
  }
  async function checkDraft() {
    await modal.waitFor({ state: 'hidden' })
    await focused(input)
    assert.equal(await input.inputValue(), draft)
    await page.getByTitle('移除 notes.txt').waitFor()
  }
  await page.locator('.online').waitFor()
  await input.fill(draft)
  await page.locator('input[type=file][accept*=".txt"]').setInputFiles({
    name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('薄荷'),
  })
  for (const key of ['Meta+k', 'Control+k']) {
    await input.press(key)
    await checkOpen()
    await query.fill('不会命中')
    await modal.getByText('无匹配内容').waitFor()
    await page.keyboard.press('Escape')
    await checkDraft()
    console.log(key, 'OK')
  }
  await button('搜索').click()
  await query.waitFor()
  await query.fill('上次查询')
  await button('关闭', modal).click()
  await button('添加').click()
  await menu.waitFor()
  await page.screenshot({ path: join(home, 'menu.png') })
  console.log('menu', await menu.evaluate(m => ({
    rows: Array.from(m.children, e => [e.textContent, e.offsetTop, e.offsetHeight]),
    height: m.offsetHeight,
  })))
  assert.equal(await search.count(), removed ? 0 : 1, '添加菜单中的搜索对话按钮数')
  if (removed) {
    await page.keyboard.press('Escape')
    await checkDraft()
  } else {
    await search.click()
    await checkOpen()
    await query.fill('琥珀')
    await button(title, modal).waitFor()
    await page.keyboard.press('Escape')
    await checkDraft()
    await button('添加').click()
    await search.press('Enter')
    await checkOpen()
    await button('关闭', modal).click()
    await checkDraft()
    await button('添加').click()
    await search.click()
    await checkOpen()
    await query.fill('琥珀')
    await button(title, modal).click()
    await page.getByText('试试琥珀色。', { exact: true }).waitFor()
    await input.press('Control+k')
    await query.fill('薄荷')
    await button(draft, modal).click()
    await checkDraft()
  }
  console.log(removed ? 'removed OK' : 'direct OK')
} finally {
  await app.close()
}
