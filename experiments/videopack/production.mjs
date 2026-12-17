// Use the built desktop on a disposable workspace. Never change the supplied project.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { observe } from './observe.mjs'
import { control } from './control.mjs'
const [mode = 'edit', input, request] = process.argv
  .slice(2)
  .filter(
    (arg) =>
      ![
        '--record',
        '--foley',
        '--observe',
        '--study',
        '--positive',
        '--source',
        '--guided',
        '--keyed',
        '--scoped',
        '--resolve-pair',
        '--vocabulary',
        '--holdout',
        '--release',
      ].includes(arg),
  )
const release = process.argv.includes('--release')
if (release)
  assert(mode === 'local' && input === '-' && request && !process.argv.includes('--study'))
const study = process.argv.includes('--study')
const positive = process.argv.includes('--positive')
const source = process.argv.includes('--source')
const guided = process.argv.includes('--guided')
if (positive || source || guided) assert(study)
const holdout = process.argv.includes('--holdout')
if (holdout) assert(study && !positive)
const title = holdout ? '最后一班渡船' : '迟到的合照'
const line = holdout ? '明年春天见。' : '这次换我等你。'
const story = holdout
  ? '清晨，绿衣短发的阿青来到码头，手里紧握一封信。她迟迟不敢拆开，怕那是一封告别信。汽笛响了，阿青终于打开信封，抽出信纸，读完抬起头。穿白衣留长发的白露从远去的船上向阿青挥手。阿青朝渡船喊出信末的约定。'
  : '黄昏的车站，穿红衣的短发阿禾捧着一张旧照片等人。天黑了，她以为错过了末班车上的朋友，正要离开。忽然，穿蓝衣的长发小夏出现在站台，向她挥手。阿禾把照片递给小夏。'
if (study) assert(mode === 'local' && !request && input === '-')
assert(['edit', 'book', 'wan', 'local', 'assets', 'boards', 'assembly'].includes(mode))
const root = fs.mkdtempSync('/tmp/director-proof-')
console.log(root)
const dir = join(root, 'cut')
if (mode === 'edit')
  fs.cpSync(resolve(input), dir, { recursive: true, filter: (s) => !s.endsWith('.taichu.lock') })
if (release) delete process.env.TAICHU_VIDEO_TRACE
else process.env.TAICHU_VIDEO_TRACE = join(root, 'trace.jsonl')
const text =
  mode === 'edit'
    ? '第 8 段配乐减半，保留撞击声和雨声'
    : study
      ? '拍一部有配乐和拟音的剪纸短剧《' +
        title +
        '》。一集，6个镜头，每镜5秒。' +
        story +
        (positive
          ? '全片配音仅一句。最后一句台词“' + line + '”'
          : '除了最后一句台词“' + line + '”，全片无对白。')
      : request ||
        '根据原文改编为两集动画，每集两个镜头。保持原文时间顺序和人物身份，保留换装和回忆。'
if (!release) await observe(join(root, 'received.jsonl'), study, guided)
await control(dir, async ({ read, call }) => {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'desk')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => console.error(e))
  page.setDefaultTimeout(10000)
  const hit = (name) => page.getByRole('button', { name, exact: true }).click()
  const capture = async (name) => {
    await sleep(380)
    await page.screenshot({ path: join(root, name + '.png'), scale: 'css' })
  }
  // Capture only this test window. Keep presentation timestamps, including model waits.
  let recording = process.argv.includes('--record')
  const frames = []
  const monitor = (async () => {
    while (recording) {
      const at = performance.now()
      const path = join(root, 'frame-' + frames.length + '.jpg')
      await page.screenshot({ path, scale: 'css', quality: 84, timeout: 4000 })
      frames.push({ at, path })
      await sleep(125)
    }
  })().catch((e) => console.error(e))
  try {
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBox = async (_, options) => ({
        response: options.buttons?.includes('批准本次范围') ? 1 : 0,
        checkboxChecked: false,
      })
    })
    await page.locator('.online').waitFor()
    await hit('短剧制作')
    if (mode === 'edit' || mode === 'assets' || mode === 'boards' || mode === 'assembly') {
      if (mode === 'assets' || mode === 'boards' || mode === 'assembly') {
        if (mode === 'boards' || mode === 'assembly')
          await page.getByLabel('画幅', { exact: true }).selectOption('16:9')
        await hit('创建工程')
        await hit('导演台')
        const files = fs
          .readdirSync(input)
          .filter(
            (n) =>
              n.endsWith(mode === 'boards' ? '.png' : '.mp4') ||
              (mode === 'assembly' && n.endsWith('.aiff')),
          )
          .sort()
        await app.evaluate(
          ({ dialog }, filePaths) => {
            dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
          },
          files.map((n) => resolve(input, n)),
        )
        await hit('导入素材')
        for (let i = 0; i < 400; i++) {
          if (
            (await read()).jobs.filter((j) => j.method === 'import' && j.phase === 'ready')
              .length === files.length
          )
            break
          await sleep(120)
        }
        assert.equal(
          (await read()).jobs.filter((j) => j.method === 'import' && j.phase === 'ready').length,
          files.length,
        )
        await page.getByLabel('画面来源').selectOption(mode === 'assembly' ? 'assets' : mode)
      }
      await page.getByLabel('导演消息').fill(text)
      await capture('01')
      await hit('发送给导演')
    } else {
      if (mode === 'book') await page.locator('.vp-start input[type=file]').setInputFiles(input)
      if (source)
        await page.locator('.vp-start input[type=file]').setInputFiles({
          name: title + '.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from(story + '“' + line + '”'),
        })
      await page.getByLabel('故事梗概').fill(text)
      await page.getByLabel('画幅', { exact: true }).selectOption('16:9')
      if (mode === 'wan') await page.getByLabel('画面来源').selectOption('wan')
      if (
        study ||
        release ||
        process.argv.includes('--foley') ||
        process.argv.includes('--observe')
      ) {
        await page.locator('.vp-start summary').click()
        if (study || release) await page.getByLabel('新镜上限').selectOption('6')
        if (study || release || process.argv.includes('--foley'))
          await page.getByLabel('新故事自动拟音').check()
        if (study || release || process.argv.includes('--observe'))
          await page.getByLabel('审片模型').selectOption('local')
        if (study || release) await page.getByLabel('允许审片后额外返工一镜并复审').check()
        await page.locator('.vp-start summary').click()
      }
      await capture('01')
      await hit('交给导演')
    }
    await page.locator('.dd-exchange').first().waitFor()
    const initial = await read()
    await capture('02')
    let last = '',
      job
    for (let i = 0; i < 18000; i++) {
      const state = await read()
      job = state.jobs.find((j) => j.method === 'produce')
      assert(job)
      if (job.detail !== last) {
        last = job.detail
        console.log(job.phase, job.progress, last)
      }
      if (['ready', 'failed', 'cancelled', 'unknown'].includes(job.phase)) break
      await sleep(800)
    }
    const before = await read()
    fs.writeFileSync(join(root, 'candidate.json'), JSON.stringify(job, null, 2))
    assert.deepEqual(before.project, initial.project)
    await capture('03')
    assert.equal(job.phase, 'ready', job.detail)
    assert(job.output?.final, job.detail)
    await page.locator('.dd-stage video').waitFor()
    await hit('播放整集')
    await sleep(820)
    await capture('04')
    await hit('暂停整集')
    if (mode === 'edit') {
      await hit('原版')
      await sleep(420)
      const at = await page.locator('.dd-stage video').evaluate((v) => v.currentTime)
      await hit('候选')
      await sleep(300)
      const back = await page.locator('.dd-stage video').evaluate((v) => v.currentTime)
      console.log('compare', at, back)
      assert(Math.abs(at - back) < 0.041)
      await hit('选中第 8 镜')
      await capture('compare')
    }
    await hit('采用此版')
    await page
      .getByText(/已采用 · R/)
      .last()
      .waitFor()
    const after = await read()
    assert.deepEqual(after.project, job.output.candidate)
    if (mode === 'edit') {
      const expected = structuredClone(before.project),
        ep = expected.episodes[0]
      ep.sounds.find((a) => a.role === 'music').levels = [{ shot: ep.shots[7].id, percent: 50 }]
      assert.deepEqual(after.project, expected)
    }
    if (mode === 'assets') {
      assert.equal(
        after.jobs.filter((j) => ['generate', 'animate', 'illustrate'].includes(j.method)).length,
        0,
      )
      assert.deepEqual(
        after.project.episodes[0].shots.map((s) => [s.trim, s.frames]),
        Array(4).fill([8, 92]),
      )
    }
    if (mode === 'assembly') {
      const ep = after.project.episodes[0]
      assert.deepEqual(
        ep.shots.map((s) => [s.trim, s.frames]),
        [
          [8, 112],
          [8, 112],
          [8, 113],
          [8, 113],
        ],
      )
      assert.deepEqual(
        ep.shots.map((s) => s.title),
        ['01.mp4', '02.mp4', '03.mp4', '04.mp4'],
      )
      assert.equal(ep.shots[0].delay, 92)
      assert.equal(ep.shots[0].line, '到岸啦。')
      assert.equal(after.assets.find((a) => a.id === ep.shots[0].voice)?.frames, 27)
      assert.equal(
        after.jobs.filter((j) => ['animate', 'generate', 'speech', 'illustrate'].includes(j.method))
          .length,
        0,
      )
    }
    if (mode === 'book' && process.argv.includes('--foley')) {
      const episodes = after.project.episodes
      assert.equal(episodes.length, 2)
      const sheets = episodes.flatMap((ep) =>
        ep.shots.map(
          (s) => after.jobs.find((j) => j.media === s.media && j.method === 'animate').output,
        ),
      )
      assert.deepEqual(
        sheets.slice(0, 3).map((d) => d.actors[0].coat),
        ['red', 'blue', 'red'],
      )
      assert.equal(sheets[2].actors.length, 1)
      assert.equal(sheets[2].actors[0].gesture, 'open')
      assert.equal(sheets[3].boat, true)
      assert.equal(sheets[3].actors[0].name, '林舟')
      assert.equal(sheets[3].actors[1].name, '姐姐')
      assert.equal(sheets[3].actors[1].gesture, 'wave')
      assert.deepEqual(
        episodes.flatMap((e) => e.shots.map((s) => s.note.source)),
        [1, 2, 3, 3],
      )
      assert.deepEqual(
        episodes.flatMap((e) => e.shots.map((s) => s.line)),
        ['', '', '', '我就知道。'],
      )
      for (const ep of episodes) assert(ep.sounds.some((a) => a.role === 'fx'))
    }
    fs.writeFileSync(join(root, 'state.json'), JSON.stringify(after, null, 2))
    if (release) {
      const ep = after.project.episodes[0]
      assert.deepEqual(
        ep.shots.map((s) => s.frames),
        Array(6).fill(125),
      )
      const canvas = page.locator('.dd-canvas')
      const tab = async (name) => canvas.getByRole('button', { name, exact: true }).click()
      await tab('剧本')
      await canvas.getByText('导演记忆 · 本集场记').click()
      assert.match(await canvas.innerText(), /场记 ·/)
      await capture('memory')
      await tab('审片')
      for (const label of ['盲读 ·', '目标 ·', '核对 ·', '混音转写 ·'])
        assert((await canvas.innerText()).includes(label))
      await capture('review')
      await tab('预览')
      if (job.output.previous && job.output.previous !== job.media)
        await call('deliver', { id: job.output.previous }, join(root, 'before.mp4'))
    }
    await capture('05')
    await page.getByTitle('撤销', { exact: true }).click()
    for (let i = 0; i < 80 && (await read()).revision !== after.revision + 1; i++) await sleep(100)
    assert.deepEqual((await read()).project, before.project)
    await page.getByTitle('重做', { exact: true }).click()
    for (let i = 0; i < 80 && (await read()).revision !== after.revision + 2; i++) await sleep(100)
    assert.deepEqual((await read()).project, after.project)
    await call('deliver', { id: job.media }, join(root, 'film.mp4'))
    for (const [i, ep] of after.project.episodes.entries()) {
      if (!i) continue
      const film = after.jobs.find(
        (j) =>
          j.parent === job.id &&
          j.target === ep.id &&
          j.method === 'render' &&
          !j.recipe.request.draft,
      )
      assert(film)
      await call('deliver', { id: film.media }, join(root, 'episode-' + (i + 1) + '.mp4'))
      if (film.sidecar)
        await call('deliver', { id: film.sidecar }, join(root, 'episode-' + (i + 1) + '.srt'))
    }
    if (job.sidecar) await call('deliver', { id: job.sidecar }, join(root, 'film.srt'))
    recording = false
    await monitor
    for (const [w, h] of [
      [775, 590],
      [1024, 720],
      [1440, 900],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size),
        [w, h],
      )
      await capture('ui-' + w)
      const chat = await page.locator('.dd-chat').boundingBox()
      const canvas = await page.locator('.dd-canvas').boundingBox()
      assert(canvas.width > 0 && canvas.x + canvas.width <= chat.x + 1)
      assert(await page.locator('.dd').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      if (mode === 'edit') {
        const selected = await page
          .getByRole('button', { name: '选中第 8 镜', exact: true })
          .boundingBox()
        assert(selected.x >= canvas.x && selected.x + selected.width <= chat.x + 1)
        assert.equal(
          await page.getByLabel('导演目标').inputValue(),
          job.output.candidate.episodes[0].shots[7].id,
        )
      }
      console.log('layout', w, canvas.width, chat.width)
    }
  } catch (e) {
    if (!page.isClosed()) {
      console.log((await page.locator('body').innerText()).slice(-1300))
      await capture('failed')
    }
    throw e
  } finally {
    recording = false
    await monitor
    await app.close()
    if (frames.length > 1) {
      const list = join(root, 'frames.txt')
      fs.writeFileSync(
        list,
        frames
          .map(
            ({ path, at }, i) =>
              "file '" + path + "'\nduration " + ((frames[i + 1]?.at ?? at + 250) - at) / 1000,
          )
          .join('\n'),
      )
      execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        list,
        '-vf',
        'fps=15,pad=ceil(iw/2)*2:ceil(ih/2)*2',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        join(root, 'desktop.mp4'),
      ])
    }
  }
})
await control(dir, async ({ read }) => {
  const state = await read()
  const candidate = JSON.parse(fs.readFileSync(join(root, 'candidate.json')))
  assert.deepEqual(state.project, candidate.output.candidate)
  console.log('cold reopen', state.revision, 'ok')
})
