// Use the copied app after detaching the disk image. No developer Node on the app's PATH.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const { _electron } = createRequire(resolve('package.json'))('playwright-core')
const [bundle, version, home] = process.argv.slice(2)
const dir = join(home, '试用工程 01')
mkdirSync(dir, { recursive: true })
const env = { HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: home + '/', TAICHU_PI_DIR: 'disabled' }
const node = join(bundle, 'Contents/Helpers/node')
const dist = join(bundle, 'Contents/Resources/app/dist')
function call(method, args, ...flags) {
  const cli = [join(dist, 'cli.js'), 'studio', dir, 'videopack', JSON.stringify({ method, args }), ...flags]
  return JSON.parse(execFileSync(node, cli, { env, cwd: '/', timeout: 15000 }))
}

async function exportDraft(film) {
  const { shot } = await import(pathToFileURL(join(dist, 'shared/video.js')))
  const [episode] = film.episodes
  episode.shots = [{ ...shot(1), frames: 50, caption: '试装', delay: 5, captionFrames: 25 }]
  call('save', film)
  const { job } = call('render', { episode: episode.id, draft: true, burn: true, fit: 'cover' })
  let draft
  for (let i = 0; i < 90; i++) {
    draft = call('state').jobs.find((item) => item.id === job)
    if (draft.phase === 'ready' || draft.phase === 'failed') break
    await wait(200)
  }
  assert.equal(draft.phase, 'ready', draft.detail)
  const movie = join(home, 'draft.mp4')
  const subtitle = join(home, 'draft.srt')
  for (const [id, file] of [[draft.media, movie], [draft.sidecar, subtitle]]) {
    call('deliver', { id }, '--file', file)
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), id)
  }
  const { streams } = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames', '-of', 'json', movie,
  ]))
  assert.equal(streams.find((s) => s.codec_type === 'video').nb_read_frames, '50')
  assert.ok(streams.some((s) => s.codec_type === 'audio'))
  assert.equal(readFileSync(subtitle, 'utf8'), '1\n00:00:00,200 --> 00:00:01,200\n试装\n\n')
}

const app = await _electron.launch({
  executablePath: join(bundle, 'Contents/MacOS/Taichu'),
  env,
  cwd: '/',
  args: ['--user-data-dir=' + join(home, 'profile')],
  timeout: 30000,
})
try {
  const info = await app.evaluate(({ app, BrowserWindow, dialog }, path) => {
    function quiet(w) {
      w.setFocusable(false)
      w.webContents.setBackgroundThrottling(false)
      w.setOpacity(0.01)
    }
    BrowserWindow.getAllWindows().forEach(quiet)
    app.on('browser-window-created', (_, w) => quiet(w))
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBoxSync = () => 1
    return { packaged: app.isPackaged, version: app.getVersion(), node: process.env.TAICHU_NODE }
  }, dir)
  assert.deepEqual(info, { packaged: true, version, node })
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('展开侧栏').click()
  await button('新建或打开工作区').click()
  await page.getByRole('button', { name: /新建工作区/ }).first().click()
  await page.locator('.online').waitFor()
  const studio = page.locator('aside .capLinks').getByText('短剧制作')
  await studio.click()
  await page.getByLabel('剧名', { exact: true }).fill('太初试用')
  await button('创建工程').click()
  const title = page.locator('.vp-top').getByText('太初试用', { exact: true })
  await title.waitFor()
  const before = call('state')
  assert.equal(before.project.name, '太初试用')
  await page.reload()
  await page.locator('.online').waitFor()
  if (!(await title.isVisible())) {
    await button('展开侧栏').click()
    await studio.click()
  }
  await title.waitFor()
  assert.deepEqual(call('state'), before)
  await exportDraft(before.project)
  assert.deepEqual(errors, [])
  console.log('试装通过，已核对版本、内置 Node、工程保存与重载、50 帧视频、音轨和字幕。')
} finally {
  await app.close()
}
