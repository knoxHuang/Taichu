import { fixture } from '../../../tests/support.ts'
import { workspace } from '../../../dist/core/store.js'
import { selection, studioCall } from '../../../dist/shared/studioClient.js'
import { request } from '../../../dist/shared/client.js'
import { data, turns, threads } from './sample.mjs'
import { state } from './measure.mjs'
import { join } from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
const out = fs.mkdtempSync('/tmp/taichu-return-desktop-')
console.log(out)
let clean, app, p
const f = fixture({
  after(fn) {
    clean = fn
  },
})
process.env.HOME = f.home
f.env.TAICHU_PI_DIR = 'disabled'
const results = {}
try {
  const [dir, other] = ['留灯', '新工作区'].map((n) => join(f.home, n))
  const profile = join(f.home, 'profile')
  for (const d of [dir, other, profile]) fs.mkdirSync(d)
  const w = workspace(dir, true)
  for (const t of turns(0)) w.appendTurn(t)
  const blank = workspace(other, true)
  fs.writeFileSync(
    join(profile, 'taichu-recent.json'),
    JSON.stringify([
      { directory: fs.realpathSync(other), workspaceId: blank.snapshot().workspaceId },
    ]),
  )
  await f.core(dir, '', 'dist/core/main.js').ready
  const snapshot = (await request(dir, { op: 'open' })).snapshot
  assert.equal(
    (
      await studioCall(snapshot, selection(snapshot, 'videopack'), {
        method: 'save',
        args: data(0),
        command: crypto.randomUUID(),
      })
    ).error,
    undefined,
  )
  app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile],
    env: f.env,
  })
  p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setFocusable(false)
    win.setSize(1280, 800)
    dialog.showMessageBoxSync = () => 1
  })
  await p.emulateMedia({ reducedMotion: 'reduce' })
  p.setDefaultTimeout(5000)
  const hit = (name) => p.getByRole('button', { name, exact: true }).click()
  const input = p.locator('.composer textarea')
  const link = p.locator('aside .workspaceItem').getByText('末班车')
  const open = async () => {
    await link.click()
    await p.locator('.vp-top').getByText('末班车').waitFor()
  }
  const shot = async (n) => p.screenshot({ path: join(out, n + '.png'), scale: 'css' })
  const dest = async () => {
    await input.waitFor()
    return {
      title: await p.locator('.top strong').allInnerTexts(),
      draft: await input.inputValue(),
      welcome: await p.locator('.welcome').isVisible(),
    }
  }
  await link.waitFor()
  await input.fill('未发送的构图说明')
  await open()
  await hit('首页')
  results.draft = await dest()
  assert.equal(results.draft.draft, '未发送的构图说明')
  await hit(threads[0])
  await input.fill('保留这句')
  await open()
  await p.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
  await p.locator('.vp-top .vp-tabs').getByText('分镜', { exact: true }).click()
  await hit('定位镜头 3')
  await p.getByLabel('镜头名称', { exact: true }).fill('未保存的镜名')
  await hit('对白')
  await p.getByLabel('定位帧').press('PageUp')
  results.before = await p.evaluate(state)
  const top = p.locator('.vp-top')
  assert.equal(await top.locator('button[title="返回工作台"], i').count(), 0)
  await shot('full')
  await hit('专注模式')
  await shot('focus-from-full')
  assert.equal(await top.locator('[title="返回工作台"]').count(), 0)
  await hit('退出专注')
  await hit('首页')
  results.back = await dest()
  await open()
  await hit('首页')
  results.logo = await dest()
  assert.deepEqual(results.back, results.logo)
  assert.deepEqual(results.logo.title, [threads[0]])
  assert.equal(results.logo.draft, '保留这句')
  await hit('素材')
  await open()
  await hit('首页')
  results.fromAssets = await dest()
  assert.deepEqual(results.back, results.fromAssets)
  await open()
  await hit('收起侧栏')
  assert.equal(await p.getByRole('button', { name: '首页', exact: true }).count(), 0)
  await shot('compact')
  assert.equal(await top.locator('[title="返回工作台"]').count(), 0)
  await hit('查看对话')
  await p.locator('#quickThreads').getByText(threads[0], { exact: true }).click()
  results.compact = await dest()
  await open()
  await hit('专注模式')
  await shot('focus')
  assert.equal(await top.locator('[title="返回工作台"]').count(), 0)
  await hit('退出专注')
  await hit('查看对话')
  await p.locator('#quickThreads').getByText(threads[0], { exact: true }).click()
  results.focus = await dest()
  assert.deepEqual(results.compact, results.logo)
  assert.deepEqual(results.focus, results.logo)
  await open()
  await hit('专注模式')
  await p.keyboard.press('Escape')
  await p.locator('.compactNav').waitFor()
  assert.equal(await top.locator('[title="返回工作台"]').count(), 0)
  results.escaped = await p.evaluate(state)
  assert.deepEqual(results.before, results.escaped)
  await hit('展开侧栏')
  await hit('新对话')
  results.newChat = await dest()
  assert(results.newChat.welcome && results.newChat.draft === '')
  await p.locator('.sessions .child').getByText(threads[0], { exact: true }).click()
  assert.deepEqual(await dest(), results.logo)
  await open()
  await p.keyboard.press('Meta+k')
  await p.locator('dialog[open] input').fill('留灯')
  await p.locator('dialog[open] .result').first().click()
  results.searchSelf = await dest()
  assert.deepEqual(results.searchSelf, results.logo)
  await open()
  p.once('dialog', (d) => d.dismiss())
  await hit('切换工作区')
  await hit('新工作区')
  assert.deepEqual(await p.evaluate(state), results.before)
  p.once('dialog', (d) => d.accept())
  await hit('切换工作区')
  await hit('新工作区')
  await p.getByText('暂无对话或工程').waitFor()
  await hit('短剧制作')
  await p.getByLabel('剧名', { exact: true }).fill('未创建的工程')
  assert(await top.isHidden())
  await shot('empty-full')
  await hit('收起侧栏')
  await hit('查看对话')
  await p.getByText('当前工作区暂无对话').waitFor()
  await shot('empty')
  await p.keyboard.press('Escape')
  assert(await top.isHidden())
  await hit('展开侧栏')
  await hit('首页')
  results.empty = await dest()
  await hit('短剧制作')
  assert.equal(await p.getByLabel('剧名', { exact: true }).inputValue(), '未创建的工程')
  console.log(results)
  fs.writeFileSync(join(out, 'desktop.json'), JSON.stringify(results, null, 2))
} catch (e) {
  if (p) await p.screenshot({ path: join(out, 'error.png') })
  throw e
} finally {
  await app?.close()
  await clean()
}
