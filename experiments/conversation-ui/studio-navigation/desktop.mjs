import { fixture } from '../../../tests/support.ts'
import { videoService } from '../../../tests/fixtures/videoService.ts'
import { workspace } from '../../../dist/core/store.js'
import { selection, studioCall, studioRead } from '../../../dist/shared/studioClient.js'
import { request } from '../../../dist/shared/client.js'
import { names, titles, data, turns, threads } from './sample.mjs'
import { sizes, measure, state } from './measure.mjs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
const out = fs.mkdtempSync('/tmp/taichu-studio-nav-')
console.log(out)
const end = [],
  t = { after: (fn) => end.unshift(fn) },
  f = fixture(t)
process.env.HOME = f.home
let app, p
const metrics = { layout: [], toggles: [] }
const record = () => fs.writeFileSync(join(out, 'desktop.json'), JSON.stringify(metrics, null, 2))
const shot = async (name) => p.screenshot({ path: join(out, name + '.png'), scale: 'css' })
try {
  const peer = await videoService(t)
  f.env.TAICHU_PI_DIR = 'disabled'
  f.env.TAICHU_COMFY_PORT = peer.port
  const dirs = names.map((n) => join(f.home, n)),
    [dir, other] = dirs
  const get = async (path) => (await request(path, { op: 'open' })).snapshot
  const read = async () => studioRead(dir, selection(await get(dir), 'videopack'))
  const project = data(0)
  async function act(path, method, args, file) {
    const s = await get(path),
      scope = selection(s, 'videopack')
    const rev = (await studioRead(path, scope)).revision
    const result = await studioCall(
      s,
      { ...scope, base: rev },
      { method, args, command: crypto.randomUUID() },
      file,
    )
    assert(!result.error, result.error)
    return result.job
  }
  async function job(id) {
    for (let i = 0; i < 200; i++) {
      const j = (await read()).jobs.find((x) => x.id === id)
      if (j?.phase === 'ready') return j
      if (j?.phase === 'failed') throw Error(j.detail)
      await wait(60)
    }
    throw Error('Task timeout')
  }
  for (const [i, folder] of dirs.entries()) {
    fs.mkdirSync(folder)
    const w = workspace(folder, true)
    for (const turn of turns(i)) w.appendTurn(turn)
    await f.core(folder, '', 'dist/core/main.js').ready
    await act(folder, 'save', i ? data(1) : project)
  }
  // Optionally use the same station boards as the offline study in the real editor.
  const boards = process.argv.includes('--boards')
  const shots = project.episodes[1].shots
  let input = ['-f', 'lavfi', '-i', 'testsrc2=size=288x512:rate=25']
  if (boards) {
    const { station } = await import('./station.mjs')
    const { createCanvas, loadImage } = await import('@napi-rs/canvas')
    for (const [i, s] of shots.entries()) {
      const image = await loadImage(Buffer.from(decodeURIComponent(station(i).split(',')[1])))
      const canvas = createCanvas(540, 960)
      canvas.getContext('2d').drawImage(image, 0, 0)
      const file = join(f.home, s.title + '.png')
      fs.writeFileSync(file, canvas.toBuffer('image/png'))
      if (i === 2) input = ['-loop', '1', '-framerate', '25', '-i', file]
      else s.media = (await job(await act(dir, 'import', undefined, file))).media
    }
  }
  const clip = join(f.home, '末班车进站.mp4')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    ...input,
    '-pix_fmt',
    'yuv420p',
    '-t',
    '5',
    '-c:v',
    'libx264',
    clip,
  ])
  project.episodes[1].shots[2].media = (await job(await act(dir, 'import', undefined, clip))).media
  await act(dir, 'save', project)
  const profile = join(f.home, 'profile')
  fs.mkdirSync(profile)
  fs.writeFileSync(
    join(profile, 'taichu-recent.json'),
    JSON.stringify([
      { directory: fs.realpathSync(other), workspaceId: (await get(other)).workspaceId },
    ]),
  )
  app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile],
    env: f.env,
  })
  p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  p.setDefaultTimeout(6000)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const hit = (name) => p.getByRole('button', { name, exact: true }).click()
  const link = p.locator('.workspaceItem').getByText(titles[0])
  const open = async () => {
    await link.click()
    await p.locator('.vp-top').getByText(titles[0]).waitFor()
  }
  const seek = p.getByLabel('定位帧')
  const search = async (query) => {
    await p.keyboard.press('Meta+k')
    await p.locator('dialog[open] input').fill(query)
    const result = p.locator('dialog[open] .result')
    const labels = await result.allInnerTexts()
    if (!labels.length) await p.keyboard.press('Escape')
    else await result.first().click()
    return labels.map((s) => s.split('/').pop())
  }
  const cdp = await p.context().newCDPSession(p)
  const size = async (width, height) =>
    cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
  await link.waitFor()
  await p.locator('.composer textarea').fill('工作台草稿')
  await open()
  await p.locator('.nav:visible').waitFor()
  await p.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
  await p.locator('.vp-top .vp-tabs').getByText('分镜', { exact: true }).click()
  await hit('定位镜头 3')
  await p.waitForFunction(() => document.querySelector('.vp-picture video')?.readyState >= 2)
  async function check(width, mode) {
    await p.mouse.move(2, 2)
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const m = await p.evaluate(measure)
    const excess = await p.locator('aside').evaluate((el) => el.scrollWidth - el.clientWidth)
    assert.equal(excess, 0, 'Global sidebar overflow at ' + width)
    console.log(width, mode, m.global, m.image, m.timeline, m.overflow, m.transport)
    assert.equal(await p.locator('.vp-top > [title="返回工作台"], .vp-top > i').count(), 0)
    assert.equal(await p.locator('.vp-top > strong:first-child').count(), 1)
    const name = mode + '-' + width
    if (boards)
      await p.waitForFunction(() =>
        [...document.querySelectorAll('.vp-lane img')].every((img) => img.naturalWidth > 0),
      )
    await shot(name)
    assert.deepEqual(m.overflow, [], name)
    assert.equal(m.transport, 5, name)
    return { width, mode, ...m }
  }
  for (const [width, height] of [...sizes, [979, 768], [980, 768]]) {
    await size(width, height)
    const m = await check(width, 'desktop')
    assert.equal(
      m.global,
      width < 980 ? 48 : Math.round(Math.max(184, Math.min(238, width * 0.165))),
    )
    metrics.layout.push(m)
    await hit('专注模式')
    const focus = await check(width, 'focus')
    assert.equal(focus.global, 0)
    metrics.toggles.push(focus)
    await p.keyboard.press('Escape')
    await p.getByTitle('专注模式').waitFor()
    assert.equal((await p.evaluate(measure)).global, m.global)
  }
  for (const width of [775, 820, 875, 901, 950, 1024, 1140, 1200, 1280, 1440, 1920]) {
    await size(width, 768)
    if (await p.locator('.compactNav').count()) await hit('展开侧栏')
    const wide = await check(width, 'expanded')
    assert(wide.global >= 184)
    await hit('收起侧栏')
    const slim = await check(width, 'compact')
    assert.equal(slim.global, 48)
    metrics.toggles.push(wide, slim)
  }
  await size(775, 540)
  await p.locator('.compactNav').waitFor()
  await hit('专注模式')
  await hit('退出专注')
  await p.locator('.compactNav').waitFor()
  await hit('查看对话')
  await p.locator('#quickThreads').getByText('工作台草稿').click()
  await p.locator('.composer textarea').waitFor()
  metrics.draft = await p.locator('.composer textarea').inputValue()
  await open()
  await p.locator('.compactNav').waitFor()
  await hit('查看对话')
  await p.locator('#quickThreads').getByText(threads[0]).waitFor()
  await shot('thread-menu')
  await p.keyboard.press('Escape')
  await p.locator('#quickThreads').waitFor({ state: 'hidden' })
  await hit('切换工作区')
  await p.locator('.picker').getByText('一滴').waitFor()
  await shot('workspace-menu')
  await p.keyboard.press('Escape')
  await p.getByLabel('镜头名称', { exact: true }).fill('尚未保存')
  await p.locator('.vp-inspector .vp-tabs').getByText('对白').click()
  await p.locator('.vp-left .vp-tabs').getByText('素材').click()
  await seek.press('Home')
  await seek.press('PageUp')
  await p.locator('.vp-scroll').evaluate((el) => (el.scrollLeft = 18))
  await p.getByTitle('播放本镜').click()
  await p.waitForFunction(() => +document.querySelector('[aria-label=定位帧]').value > 15)
  metrics.before = await p.evaluate(state)
  const video = await p.locator('.vp-picture video').elementHandle()
  await hit('查看对话')
  await hit(threads[0])
  await p.locator('.composer textarea').waitFor()
  metrics.videoConnected = await video.evaluate((el) => el.isConnected)
  assert(await video.evaluate((el) => el.paused))
  await p.locator('.composer textarea').fill('待确认的灯光')
  const stopped = await p.evaluate(state)
  assert(!stopped.playing)
  await wait(150)
  assert.equal((await p.evaluate(state)).frame, stopped.frame)
  await p.getByText(/从第二集第三镜开始/).waitFor()
  await open()
  await p.waitForFunction(() => document.querySelector('.vp-picture video')?.readyState >= 2)
  metrics.after = await p.evaluate(state)
  assert.deepEqual(metrics.after, { ...stopped, scroll: metrics.before.scroll })
  assert(Number(metrics.after.frame) >= Number(metrics.before.frame))
  assert.equal(metrics.after.scroll, 18)
  assert(await video.evaluate((el) => el.paused && el.currentTime > 0))
  metrics.videoTime = await video.evaluate((el) => el.currentTime)
  assert.equal(metrics.after.panel, '对白')
  assert.equal(metrics.after.rail, '素材')
  assert(metrics.videoConnected)
  await shot('resumed')
  const library = p.locator('.vp-left')
  assert.equal(await library.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
  await hit('展开侧栏')
  assert.equal(await library.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
  await hit('收起侧栏')
  await hit('素材')
  await p.locator('.home h1').waitFor()
  await open()
  assert.deepEqual(await p.evaluate(state), metrics.after)
  await p.locator('.vp-inspector .vp-tabs').getByText('镜头', { exact: true }).click()
  metrics.shotTitle = await p.getByLabel('镜头名称', { exact: true }).inputValue()
  assert.equal(metrics.before.episode, 1)
  assert.equal(metrics.before.shot, '定位镜头 3')
  assert.equal(metrics.after.shot, metrics.before.shot)
  assert.equal(metrics.shotTitle, '尚未保存')
  assert.equal(metrics.draft, '工作台草稿')
  console.log(metrics)
  record()
  await p.locator('.vp-top .vp-tabs').getByText('剧本').click()
  metrics.chatResult = await search('雨声从哪一幕开始')
  await p.getByText(/从第二集第三镜开始/).waitFor()
  await open()
  metrics.scriptAfterSearch = await p.evaluate(state)
  assert.equal(metrics.scriptAfterSearch.view, '剧本')
  await hit('展开侧栏')
  await size(1280, 800)
  await p.locator('.sessions .child').getByText(threads[0], { exact: true }).click()
  assert.equal(await p.locator('.composer textarea').inputValue(), '待确认的灯光')
  await open()
  metrics.assetResult = await search('素材')
  metrics.projectResult = await search('末班车')
  await p.locator('.vp-top .vp-tabs').getByText('分镜').click()
  await hit('素材')
  await p.locator('.home h1').waitFor()
  await open()
  metrics.afterAssets = await p.evaluate(state)
  p.once('dialog', async (d) => {
    metrics.confirm = d.message()
    await d.dismiss()
  })
  metrics.workspaceResult = await search('一滴')
  await p.locator('dialog[open]').waitFor({ state: 'hidden' })
  metrics.cancelled = await p.evaluate(state)
  assert.equal(metrics.cancelled.dirty, '未保存')
  p.once('dialog', (d) => d.accept())
  await hit('切换工作区')
  await p.locator('.picker').getByText('一滴').click()
  const second = p.locator('.workspaceItem').getByText(titles[1])
  await second.waitFor()
  await second.click()
  await p.locator('.vp-top').getByText(titles[1]).waitFor()
  await hit('切换工作区')
  await hit('留灯')
  await open()
  await p.locator('.vp-top .vp-tabs').getByText('分镜', { exact: true }).click()
  metrics.cross = await p.evaluate(state)
  assert.equal(metrics.cross.episode, 0)
  assert.equal(metrics.cross.shot, '定位镜头 1')
  assert.equal(metrics.cross.frame, '0')
  assert.equal((await read()).project.episodes[1].shots[2].title, '末班车进站')
  record()
  const e = project.episodes[0]
  const id = await act(dir, 'generate', {
    episode: e.id,
    shot: e.shots[0].id,
    seed: 42,
    width: 288,
    length: 17,
    steps: 8,
    reference: 'none',
  })
  for (let i = 0; i < 100 && !peer.posts.length; i++) await wait(30)
  assert.deepEqual(peer.posts, [id])
  await hit('素材')
  await p.locator('.home h1').waitFor()
  metrics.during = (await read()).jobs.find((j) => j.id === id).phase
  await hit('切换工作区')
  await hit('一滴')
  await second.waitFor()
  peer.complete.add(id)
  metrics.finished = (await job(id)).phase
  await hit('切换工作区')
  await hit('留灯')
  await open()
  await p.locator('.vp-top .vp-tabs').getByText('分镜', { exact: true }).click()
  await p.locator('.vp-left .vp-tabs').getByText('任务').click()
  await p
    .locator('.vp-take')
    .first()
    .getByText(/已完成/)
    .first()
    .waitFor()
  metrics.jobs = {
    posts: peer.posts.length,
    cancelled: peer.cancelled.length,
    adopted: !!(await read()).project.episodes[0].shots[0].media,
  }
  assert.deepEqual(metrics.jobs, { posts: 1, cancelled: 0, adopted: false })
  assert.equal(metrics.finished, 'ready')
  console.log(metrics)
  record()
} catch (e) {
  record()
  if (p) {
    await shot('failure')
    console.log((await p.locator('body').innerText()).slice(-550))
  }
  throw e
} finally {
  await app?.close()
  for (const fn of end) await fn()
}
