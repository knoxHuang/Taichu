// Exercise the built desktop in private workspaces. The native file choice is simulated.
import { fixture } from '../../../tests/support.ts'
import { workspace } from '../../../dist/core/store.js'
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { join } from 'node:path'

const out = fs.mkdtempSync('/tmp/taichu-picker-')
console.log(out)
let clean, app
const f = fixture({
  after(fn) {
    clean = fn
  },
})
const dir = join(f.home, '留灯'),
  second = join(f.home, '一滴'),
  profile = join(f.home, 'profile')
try {
  for (const path of [dir, second, profile]) fs.mkdirSync(path)
  workspace(dir, true)
  const chat = workspace(second, true)
  chat.appendTurn({
    id: 'seed',
    thread: 'one',
    text: '雨声从哪一幕开始？',
    reply: '从第一幕开始。',
    files: [],
  })
  fs.writeFileSync(
    join(profile, 'taichu-recent.json'),
    JSON.stringify([
      { directory: fs.realpathSync(second), workspaceId: chat.snapshot().workspaceId },
    ]),
  )
  const file = join(f.home, '音轨.wav')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=44100:cl=mono',
    '-t',
    '1',
    file,
  ])
  app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile],
    env: { ...f.env, TAICHU_PI_DIR: 'disabled' },
  })
  const p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }, file) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setFocusable(false)
    win.setSize(1100, 720)
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  p.setDefaultTimeout(8000)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const hit = (name) => p.getByRole('button', { name, exact: true }).click()
  const current = p.locator('.workspaceName')
  const shot = async (name) => {
    await p.mouse.move(8, 8)
    await p.screenshot({ path: join(out, name + '.png'), scale: 'css' })
    console.log(name, (await p.locator('body').innerText()).replaceAll('\n', ' | ').slice(0, 300))
  }
  await p.locator('.workspaceRow').getByText('留灯').waitFor()
  await p.getByText('暂无对话或工程').waitFor()
  assert.equal(await current.getAttribute('aria-expanded'), null)
  assert.equal(await current.locator('svg').count(), 0)
  await shot('empty')
  await hit('新建或打开工作区')
  await shot('add')
  await p.keyboard.press('Escape')
  await hit('切换工作区')
  await p.locator('.picker').getByText('一滴').waitFor()
  assert.equal(await p.locator('.picker').getByText('留灯').count(), 0)
  const popup = await p.locator('.picker').boundingBox()
  const aside = await p.locator('aside').boundingBox()
  assert(popup && aside && popup.x >= aside.x + aside.width)
  await shot('switcher')
  await p.keyboard.press('Escape')
  await hit('短剧制作')
  await p.getByLabel('剧名', { exact: true }).fill('末班车')
  await hit('创建工程')
  await p.locator('.vp-top').getByText('末班车').waitFor()
  await p.locator('.vp-tabs').getByText('素材').click()
  await hit('导入本机素材')
  await p
    .getByText(/已完成/)
    .first()
    .waitFor()
  await p.locator('.vp-tabs').getByText('素材').click()
  await p.locator('.vp-asset').getByText('音轨.wav').waitFor()
  await shot('media')
  await hit('首页')
  await p.locator('.welcome').waitFor()
  const project = p.locator('.workspaceItem').getByText('末班车')
  await project.waitFor()
  await shot('project')
  await current.click()
  await project.waitFor({ state: 'hidden' })
  assert.equal(await current.getAttribute('aria-expanded'), 'false')
  assert.equal(await p.locator('.picker').count(), 0)
  await shot('folded')
  await current.click()
  await project.waitFor()
  await hit('当前工作区操作')
  await shot('manage')
  await hit('工作区指令')
  await p.locator('#workspaceInstructions').waitFor()
  await hit('返回工作台')
  await hit('素材')
  await p.getByText('当前工作区还没有已发布的产物。').waitFor()
  await shot('assets')
  await hit('当前工作区操作')
  await hit('当前工作区记录')
  await p.getByText('暂无工作区记录').waitFor()
  await shot('records')
  await p.keyboard.press('Escape')
  await hit('切换工作区')
  await hit('一滴')
  await current.getByText('一滴').waitFor()
  await p.locator('.threadRow').getByText('雨声从哪一幕开始？').waitFor()
  await shot('chat')
  await hit('切换工作区')
  await hit('留灯')
  await p.locator('.workspaceRow').getByText('留灯').waitFor()
  assert.equal(await p.locator('.threadRow').count(), 0)
  await project.click()
  await p.locator('.vp-top').getByText('末班车').waitFor()
  await p.locator('.vp-tabs').getByText('素材').click()
  await p.locator('.vp-asset').getByText('音轨.wav').waitFor()
  console.log('Reopened project and media after switching')
  await hit('首页')
  await hit('能力')
  await hit('停用')
  await p.locator('aside').getByText('短剧制作已停用').waitFor()
  assert.equal(await p.getByText('暂无对话或工程').count(), 0)
  await hit('启用')
  await project.waitFor()
  await hit('首页')
  await current.click()
  await hit('切换工作区')
  await hit('一滴')
  await p.locator('.threadRow').getByText('雨声从哪一幕开始？').waitFor()
  await hit('切换工作区')
  await hit('留灯')
  await p.locator('aside').getByText('短剧工程', { exact: true }).waitFor()
  assert.equal(await current.getAttribute('aria-expanded'), 'false')
  await current.click()
  await project.waitFor()
  const damaged = join(f.home, '损坏样例')
  fs.mkdirSync(damaged)
  workspace(damaged, true)
  const root = join(damaged, '.taichu-studios', 'videopack')
  fs.mkdirSync(root, { recursive: true })
  const broken = join(root, 'project.sqlite')
  fs.writeFileSync(broken, 'unreadable')
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, damaged)
  await hit('新建或打开工作区')
  await hit('打开工作区')
  await p.getByText('短剧工程状态未知').waitFor()
  assert.equal(await p.getByText('暂无对话或工程').count(), 0)
  assert.equal(await current.getAttribute('aria-expanded'), null)
  assert.equal(fs.readFileSync(broken, 'utf8'), 'unreadable')
  await shot('unreadable')
} finally {
  await app?.close()
  await clean()
}
