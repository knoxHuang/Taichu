// Drive an empty persistent workspace through the real Electron views.
// Only native file pickers are redirected to this disposable fixture.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { join, resolve, basename } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { control } from './control.mjs'

const [image, video, audio] = process.argv.slice(2).map((p) => resolve(p))
const root = fs.mkdtempSync('/tmp/tcv-input-')
console.log(root)
const sha = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const sources = [image, video, audio]
const original = sources.map(sha)
await control(join(root, 'project'), async ({ dir, read }) => {
  const start = performance.now()
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
    env: { ...process.env, HOME: process.env.HOME, TAICHU_NODE: process.execPath },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name, group = page) => group.getByRole('button', { name, exact: true }).click()
  const screenshot = (name) =>
    page.screenshot({ path: join(root, name + '.png'), animations: 'disabled', scale: 'css' })
  async function job(method, prior = 0) {
    for (let i = 0; i < 400; i++) {
      const jobs = (await read()).jobs.filter((j) => j.method === method)
      if (jobs.length > prior) {
        const j = jobs[0]
        if (j.phase === 'ready') return j
        if (!['running', 'queued', 'checking'].includes(j.phase)) throw Error(j.detail)
      }
      await wait(100)
    }
    assert.fail('No confirmed ' + method + ' after ' + prior)
  }
  try {
    await app.evaluate(({ BrowserWindow, dialog }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setFocusable(false)
      win.setContentSize(1240, 800)
      dialog.showMessageBoxSync = () => 1
    })
    await page.locator('.online').waitFor()
    await click('短剧制作')
    await page.getByLabel('剧名').fill('末班车')
    await page.getByLabel('故事梗概').fill('最后一个雨夜，街边的店门迟迟没有关。')
    await page.getByLabel('画幅').selectOption('1:1')
    await screenshot('create')
    await click('创建工程')
    await page.locator('.vp-left').waitFor()
    const media = page.locator('.vp-asset')
    await click('素材')
    await app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async (_win, options) => {
        if (!options.properties.includes('multiSelections')) throw Error('Missing batch picker')
        return { canceled: false, filePaths: paths }
      }
    }, sources)
    await click('导入本机素材')
    for (let i = 0; i < 150; i++) {
      const complete = (await read()).jobs.filter(
        (j) => j.method === 'import' && j.phase === 'ready',
      )
      if (complete.length === 3) break
      await wait(80)
    }
    const imported = await read()
    assert.deepEqual(imported.jobs.map((j) => j.media).sort(), [...original].sort())
    await click('素材')
    for (const [i, src] of sources.slice(0, 2).entries()) {
      const row = media.filter({ hasText: basename(src) })
      await row.waitFor()
      await click(i === 0 ? '添加为镜头' : '加一镜', row)
    }
    await screenshot('imports')
    const inspector = page.locator('.vp-inspector')
    await page.getByLabel('素材入点 · 秒').fill('0.16')
    await page.getByLabel('时长 · 秒', { exact: true }).fill('2.4')
    await page.getByLabel('镜头名称').fill('低头')
    const cursor = page.getByLabel('定位帧')
    await cursor.press('Home')
    for (let i = 0; i < 12; i++) await cursor.press('ArrowRight')
    assert.equal(await cursor.inputValue(), '12')
    await page.getByTitle('按当前帧拆分').click()
    assert.equal(await page.locator('.vp-lane:first-child button').count(), 3)
    await page.getByTitle('镜头前移').click()
    await page.getByTitle('镜头后移').click()
    await click('对白', inspector)
    await page.getByLabel('字幕文本').fill('雨声停了。')
    await click('混音', inspector)
    await page.getByLabel('添加音轨').selectOption(original[2])
    await page.getByLabel('类别').selectOption('fx')
    await page.getByTitle('保存工程').click()
    await page.getByText('已保存', { exact: true }).waitFor()
    const s = await read()
    const ep = s.project.episodes[0]
    assert.deepEqual(
      ep.shots.map((x) => [x.trim, x.frames]),
      [
        [0, 100],
        [4, 12],
        [16, 48],
      ],
    )
    assert.equal(ep.shots[2].caption, '雨声停了。')
    assert.equal(ep.sounds[0].asset, original[2])
    await screenshot('timeline')
    await click('审片')
    await page.getByLabel('画面适配').selectOption('contain')
    await page.getByLabel('成片短边').selectOption('720')
    await click('合成成片')
    const output = await job('render')
    await page.waitForFunction(() => document.querySelector('.vp-player video')?.readyState >= 2)
    await screenshot('review')
    for (const [suffix, expected] of [
      ['mp4', output.media],
      ['srt', output.sidecar],
    ]) {
      const name = join(root, 'cut.' + suffix)
      await app.evaluate(({ dialog }, name) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: name })
      }, name)
      await click('另存 ' + suffix.toUpperCase())
      for (let i = 0; i < 100 && !fs.existsSync(name); i++) await wait(30)
      assert.equal(sha(name), expected)
    }
    const report = JSON.parse(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-count_frames',
        '-show_entries',
        'stream=width,height,codec_type,duration,nb_read_frames',
        '-of',
        'json',
        join(root, 'cut.mp4'),
      ]),
    )
    assert.deepEqual(
      report.streams.map((x) => x.codec_type),
      ['video', 'audio'],
    )
    const v = report.streams[0]
    assert.deepEqual([v.width, v.height, +v.nb_read_frames], [720, 720, 160])
    assert.equal(
      fs.readFileSync(join(root, 'cut.srt'), 'utf8'),
      '1\n00:00:04,480 --> 00:00:06,400\n雨声停了。\n\n',
    )
    await page.reload()
    await page.locator('.online').waitFor()
    await click('短剧制作')
    await page.locator('.vp-row').nth(2).click()
    assert.equal(await page.getByLabel('镜头名称').inputValue(), '低头 · 后段')
    assert.deepEqual(sources.map(sha), original)
    assert.deepEqual(errors, [])
    console.log(
      JSON.stringify({
        elapsedMs: performance.now() - start,
        streams: report.streams,
        media: output.media,
        sidecar: output.sidecar,
        original,
      }),
    )
  } catch (err) {
    await screenshot('error')
    console.error((await page.locator('body').innerText()).slice(-820))
    throw err
  } finally {
    await app.close()
  }
})
