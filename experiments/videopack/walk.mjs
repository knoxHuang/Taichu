// Exercise the compiled application against an independent copy of an existing VideoPack edit.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
const home = fs.mkdtempSync('/tmp/tcv-walk-')
const folder = join(home, 'cut')
console.log(home)
fs.cpSync(resolve(process.argv[2]), folder, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
async function launch() {
  const flags = {
    full: [],
    software: ['--disable-gpu'],
    composite: ['--disable-gpu-compositing'],
    decode: ['--disable-accelerated-video-decode'],
  }
  const mode = process.env.TAICHU_VIDEO_BACKEND || 'full'
  assert(Object.hasOwn(flags, mode))
  console.log('video', mode)
  const app = await _electron.launch({
    args: [
      process.env.TAICHU_VIDEO_ENTRY || 'dist/desktop/main.js',
      folder,
      ...(process.env.TAICHU_VIDEO_LOOPS
        ? flags[mode]
        : [
            '--disable-gpu',
            '--force-device-scale-factor=1',
            '--disable-partial-raster',
            '--run-all-compositor-stages-before-draw',
          ]),
      '--user-data-dir=' + join(home, 'profile'),
    ],
    env: { ...process.env, HOME: home, TAICHU_NODE: process.execPath },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 160))
  })
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  const hit = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const shot = async (name) => {
    await page.mouse.move(4, 4)
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      )
    })
    await page.screenshot({ path: join(home, name + '.png'), animations: 'disabled', scale: 'css' })
  }
  try {
    await page.locator('.online').waitFor()
    await hit('短剧制作')
    await page.locator('.vp-row').first().waitFor()
    await page.locator('.vp-row').nth(1).click()
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.vp-picture img,.vp-thumbnail img')].every(
        (i) => i.naturalWidth > 0,
      ),
    )
    for (const [w, h] of [
      [1280, 800],
      [775, 540],
      [1024, 768],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
        [w, h],
      )
      await page.waitForFunction((width) => innerWidth === width, w)
      await shot('edit' + w)
      const sizes = await page.evaluate(() => ({
        clipped: [
          ...document.querySelectorAll(
            '.vp-top,.vp-left,.vp-inspector,.vp-work,.vp-transport,.vp-monitor,.vp-tabs',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((el) => el.className),
        height: document.querySelector('.vp-picture').clientHeight,
      }))
      console.log(w, sizes)
      assert.deepEqual(sizes.clipped, [])
      assert(sizes.height > 120)
    }
    await page.locator('.vp-inspector').getByRole('button', { name: '生成', exact: true }).click()
    await shot('generate')
    await hit('助手')
    await page.getByLabel('查看范围').selectOption('episode')
    await shot('director')
    await hit('分镜')
    await hit('对白')
    await shot('voice')
    await hit('设定')
    await shot('cast')
    await hit('剧本')
    await shot('story')
    const memory = async () =>
      app.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .filter((m) => m.type === 'Tab' || m.type === 'GPU')
          .map((m) => ({ type: m.type, workingSetKiB: m.memory.workingSetSize })),
      )
    const loops = Number(process.env.TAICHU_VIDEO_LOOPS || 0)
    if (loops) console.log('before', await memory())
    await hit('审片')
    await page.waitForFunction(() => document.querySelector('.vp-player video')?.readyState >= 2)
    const passes = []
    for (let turn = 1; turn <= loops; turn++) {
      const playback = await page.evaluate(async (firstPlay) => {
        const v = document.querySelector('.vp-player video')
        v.muted = true
        if (!firstPlay) v.currentTime = 0
        else if (v.currentTime !== 0) throw Error('expected an unplayed version')
        const start = performance.now(),
          initial = v.getVideoPlaybackQuality()
        let first,
          prev = -1,
          frames = 0,
          worst = 0,
          cb
        function shown(now, info) {
          first ??= now - start
          if (prev >= 0) worst = Math.max(worst, info.mediaTime - prev)
          prev = info.mediaTime
          frames++
          cb = v.requestVideoFrameCallback(shown)
        }
        cb = v.requestVideoFrameCallback(shown)
        const end = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('did not end')), v.duration * 1600 + 5000)
          v.addEventListener(
            'ended',
            () => {
              clearTimeout(timeout)
              resolve()
            },
            { once: true },
          )
        })
        await v.play()
        await end
        v.cancelVideoFrameCallback(cb)
        const q = v.getVideoPlaybackQuality()
        return {
          duration: v.duration,
          first,
          seconds: (performance.now() - start) / 1000,
          callbackFrames: frames,
          worstGap: worst,
          initial: initial.totalVideoFrames,
          total: q.totalVideoFrames,
          decoded: q.totalVideoFrames - (firstPlay ? 0 : initial.totalVideoFrames),
          dropped: q.droppedVideoFrames - (firstPlay ? 0 : initial.droppedVideoFrames),
        }
      }, turn === 1)
      console.log('play', turn, JSON.stringify(playback), await memory())
      passes.push(playback)
    }
    await page.evaluate(async () => {
      const v = document.querySelector('.vp-player video')
      v.muted = true
      await v.play()
    })
    await page.waitForFunction(() => document.querySelector('.vp-player video').currentTime > 0.25)
    await page.evaluate(() => {
      const v = document.querySelector('.vp-player video')
      v.pause()
      v.currentTime = v.duration / 2
    })
    await page.waitForFunction(() => !document.querySelector('.vp-player video').seeking)
    const shown = () => page.locator('.vp-steps output').innerText()
    const current = await page
      .locator('.vp-player video')
      .evaluate((v) => Math.floor(v.currentTime * 25))
    await page.getByTitle('审片下一帧').click()
    const tc = (n) =>
      [Math.floor(n / 1500), Math.floor(n / 25) % 60, n % 25]
        .map((x) => String(x).padStart(2, '0'))
        .join(':')
    await page
      .locator('.vp-steps')
      .getByText(tc(current + 1), { exact: true })
      .waitFor()
    await page.getByTitle('审片上一帧').click()
    await page.locator('.vp-steps').getByText(tc(current), { exact: true }).waitFor()
    assert.equal(await shown(), tc(current))
    await shot('review')
    if (loops) {
      const seeks = await page.evaluate(async () => {
        const v = document.querySelector('.vp-player video')
        const samples = []
        for (const fraction of [0.02, 0.99, 0.6, 0.1, 0.25, 0.86, 0.74, 0.33, 0.14, 0.93]) {
          const index = Math.floor(v.duration * 25 * fraction),
            start = performance.now()
          const shown = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('seek timeout ' + index)), 4000)
            v.requestVideoFrameCallback((now, info) => {
              clearTimeout(timer)
              resolve(info.mediaTime)
            })
          })
          v.currentTime = (index + 0.25) / 25
          const actual = await shown
          samples.push({
            index,
            actual: Math.round(actual * 25),
            ms: +(performance.now() - start).toFixed(2),
          })
        }
        return samples
      })
      console.log('seeks', JSON.stringify(seeks))
      for (const row of seeks) assert.equal(row.actual, row.index)
    }
    await hit('分镜')
    if (loops) {
      await page.waitForFunction(() => !document.querySelector('.vp-player video'))
      console.log('after', await memory())
    }
    const name = page.getByLabel('镜头名称')
    const original = await name.inputValue()
    await name.fill('临时改名')
    await page.getByTitle('保存工程').click()
    await page.getByText('已保存', { exact: true }).waitFor()
    await page.getByTitle('撤销', { exact: true }).click()
    await page.waitForFunction(
      (value) => document.querySelector('.vp-inspector input:not([type=range])')?.value === value,
      original,
    )
    assert.equal(await name.inputValue(), original)
    await page.getByTitle('版本记录').click()
    const v = page.getByLabel('保存版本')
    const id = await v.locator('option').nth(1).getAttribute('value')
    await v.selectOption(id)
    await page.locator('.vp-change').getByText('临时改名', { exact: true }).first().waitFor()
    await shot('history')
    page.once('dialog', async (d) => {
      assert.equal(d.type(), 'confirm')
      await d.accept()
    })
    await hit('恢复为新版本')
    await page.getByText('已保存', { exact: true }).waitFor()
    await hit('分镜')
    assert.equal(await name.inputValue(), '临时改名')
    await page.getByTitle('撤销', { exact: true }).click()
    await page.waitForFunction(
      (value) => document.querySelector('.vp-inspector input:not([type=range])')?.value === value,
      original,
    )
    // Report every playback before judging; include the visible frame preloaded on the first run.
    for (const playback of passes) {
      assert(playback.first != null && playback.decoded >= Math.round(playback.duration * 25) - 2)
      assert(playback.dropped / playback.decoded < 0.02)
    }
    console.log('PASS')
  } catch (e) {
    await shot('error')
    console.log((await page.locator('body').innerText()).slice(-400))
    throw e
  } finally {
    await app.close()
  }
}
await launch()
