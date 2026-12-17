// Original film. Only the test runner accepts local dialogs in its disposable window.
// The reference script, target frame count and validation checks precede inference.
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/vp-return-')
console.log(root)
const dir = join(root, 'film')
const ux = process.argv.includes('--ux')
const name = ux ? '海风带来的照片' : '空房子的回信'
const ending = ux ? '爸，我找到这片海了。' : '再见，老朋友。'
const text = ux
  ? '一集，4个镜头，每镜4秒。拍有配乐的剪纸短剧《海风带来的照片》。唯一的角色是穿红色外套的短发女孩小秋。四镜都在傍晚的海边码头。小秋独自站在岸边，低头看一张老照片。她发现海面那座灯塔和照片上的一模一样。因为认出了灯塔，小秋抬起头，朝海面挥手。全片配音仅一句，最后一句台词“爸，我找到这片海了。”'
  : '一集，4个镜头，每镜4秒。拍一部有配乐的剪纸短剧《空房子的回信》。只有一个角色。四镜都在同一间搬空的旧屋室内。穿蓝色外套的短发女孩小满站在熄灭的壁灯下。临走前，小满向老房子挥手告别。因为小满挥手，原本熄灭的壁灯忽然亮起。小满看着亮着的壁灯，知道老房子也在向她道别。全片配音仅一句，最后一句台词“再见，老朋友。”'
let expected
await control(dir, async ({ read, call }) => {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  const errors = []
  const hit = (name) => page.getByRole('button', { name, exact: true }).click()
  const snap = async (n) => page.screenshot({ path: join(root, n + '.png'), scale: 'css' })
  page.on('pageerror', (e) => errors.push(e.message))
  const job = async (base) => {
    let last
    for (let k = 0; k < 1200; k++) {
      const j = (await read()).jobs.find((j) => j.method === 'produce' && j.id !== base)
      if (j && last !== j.detail) {
        last = j.detail
        console.log(j.phase, j.progress, last)
      }
      if (j && ['ready', 'failed', 'cancelled', 'unknown'].includes(j.phase)) {
        writeFileSync(join(root, base ? 'final.json' : 'plan.json'), JSON.stringify(j, null, 2))
        assert.equal(j.phase, 'ready', j.detail)
        return j
      }
      await sleep(500)
    }
    throw Error('production timeout')
  }
  try {
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBox = async (_, o) => ({
        response: o.buttons?.some((s) => s === '批准本次范围' || s === '生成提案') ? 1 : 0,
      })
    })
    await page.locator('.online').waitFor()
    await hit('短剧制作')
    assert.equal((await read()).assets.length, 0)
    await page.getByLabel('剧名', { exact: true }).fill(name)
    await page.getByLabel('故事梗概', { exact: true }).fill(text)
    await page.getByLabel('制作方式').selectOption('plan')
    await page.getByLabel('画幅', { exact: true }).selectOption('16:9')
    await page.locator('.vp-start summary').click()
    await page.getByLabel('核对原文因果与分镜').check()
    await page.getByLabel('审片模型').selectOption('local')
    await page.getByLabel('允许审片后额外返工一镜并复审').check()
    await page.getByLabel(/同一镜额度内/).check()
    await page.locator('.vp-start summary').click()
    await hit('交给导演')
    const plan = await job()
    assert.equal(plan.output.phase, 'proposal')
    assert.equal(plan.output.plots.length, 1)
    assert.equal((await read()).assets.length, 0)
    assert.equal((await read()).project.episodes[0].shots.length, 0)
    const shots = plan.output.candidate.episodes[0].shots
    assert.deepEqual(
      shots.map((s) => s.frames),
      [100, 100, 100, 100],
    )
    assert(plan.output.queue.some((row) => row.key.startsWith('rough-')))
    await page
      .getByText(/原文与分镜核对 ·/)
      .first()
      .click()
    await snap('plot')
    await hit('继续到成片')
    const final = await job(plan.id)
    const result = final.output
    assert(result.final)
    assert.equal(result.vision, 'Qwen3-VL-8B-Instruct-4bit')
    assert.deepEqual(result.plots, plan.output.plots)
    assert.equal(result.audits[0].samples.length, 4)
    const manual = await read()
    assert.equal(manual.project.episodes[0].shots.length, 0)
    assert(result.queue.every((x) => ['已完成', '复用'].includes(x.status)))
    assert.equal(manual.jobs.filter((x) => x.method === 'storyAudit').length, 1)
    await page
      .locator('.dd-exchange')
      .last()
      .getByText(/制作计划 ·/)
      .click()
    await snap('plan')
    await page.locator('.dd-canvas').getByRole('button', { name: '审片', exact: true }).click()
    await page
      .getByText(/实测混音 ·/)
      .first()
      .waitFor()
    await snap('read')
    await page
      .locator('.dd-exchange')
      .last()
      .getByRole('button', { name: '采用此版', exact: true })
      .click()
    for (let i = 0; i < 80 && (await read()).revision === manual.revision; i++) await sleep(100)
    expected = (await read()).project
    assert.deepEqual(expected, result.candidate)
    const e = expected.episodes[0]
    assert.equal(e.shots.filter((x) => x.voice).length, 1)
    assert.equal(e.shots[3].line, ending)
    assert(e.sounds.some((a) => a.role === 'music'))
    assert.deepEqual(errors, [])
    await call('deliver', { id: result.final }, join(root, 'film.mp4'))
    await call('deliver', { id: result.sidecar }, join(root, 'film.srt'))
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(root, 'film.mp4')))
        .digest('hex'),
      result.final,
    )
    assert(readFileSync(join(root, 'film.srt'), 'utf8').includes(ending))
  } catch (e) {
    await snap('failure')
    throw e
  } finally {
    await app.close()
  }
})
await control(dir, async ({ read }) => assert.deepEqual((await read()).project, expected))
const streams = JSON.parse(
  execFileSync('ffprobe', [
    '-v',
    'error',
    '-count_frames',
    '-show_streams',
    '-of',
    'json',
    join(root, 'film.mp4'),
  ]),
).streams
assert.equal(+streams.find((x) => x.codec_type === 'video').nb_read_frames, 400)
assert(Math.abs(+streams.find((x) => x.codec_type === 'audio').duration - 16) < 0.05)
console.log('PASS 400 decoded frames, 16s audio, subtitle, adoption, cold start')
