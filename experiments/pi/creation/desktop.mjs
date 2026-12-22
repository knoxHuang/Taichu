import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture } from '../../../tests/support.ts'
import { request } from '../../../src/shared/client.ts'
import { runtime } from '../../../src/shared/piRuntime.ts'
import { original } from '../discovery/cases.mjs'

assert(runtime()?.nativeTools, '配置本机 Pi 和 MLX')
const root = resolve(process.env.TAICHU_CREATION_APP ?? '.')
const evidence = fs.mkdtempSync('/private/tmp/taichu-creation-')
console.log('Evidence', evidence)

async function session(t) {
  let app
  t.after(async () => {
    if (!app) return
    await app.evaluate(() => globalThis.decideRough?.({ response: 0, checkboxChecked: false }))
      .catch(() => {})
    await app.close()
  })
  const f = fixture(t)
  const home = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    if (home) process.env.HOME = home
    else delete process.env.HOME
  })
  f.env.TAICHU_VIDEO_TRACE = join(evidence, t.name + '.operations')
  const start = async () => {
    f.env.NODE_OPTIONS = '--import=' + new URL('../../videopack/trace.mjs', import.meta.url).href
    const service = f.core(f.dir, '', join(root, 'dist/core/main.js'))
    delete f.env.NODE_OPTIONS
    await service.ready
    return service
  }
  let core = await start()
  const startDesktop = async () => {
    app = await _electron.launch({
      args: [
        join(root, 'dist/desktop/main.js'),
        f.dir,
        '--user-data-dir=' + join(f.home, 'profile'),
      ],
      env: f.env,
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(35000)
    page.on('pageerror', (error) => t.diagnostic(error.message))
    await page.locator('.online').waitFor()
    return page
  }
  return {
    page: await startDesktop(),
    dir: f.dir,
    manifest: f.manifest,
    async captureProduction() {
      await app.evaluate(({ dialog }) => {
        const original = dialog.showMessageBox
        dialog.showMessageBox = (window, options) => {
          if (!options.buttons?.some((label) => ['制作草片', '生成提案'].includes(label)))
            return original(window, options)
          globalThis.roughApproval = options
          return new Promise((resolve) => { globalThis.decideRough = resolve })
        }
      })
    },
    async productionPrompt() {
      for (let i = 0; i < 40; i++) {
        const prompt = await app.evaluate(() => globalThis.roughApproval)
        if (prompt) return prompt
        await new Promise((resolve) => setTimeout(resolve, 125))
      }
      assert.fail('未收到制作确认')
    },
    approveProduction: (response) => app.evaluate((_, choice) => {
      const decide = globalThis.decideRough
      delete globalThis.roughApproval
      delete globalThis.decideRough
      decide({ response: choice, checkboxChecked: false })
    }, response),
    read: (id) => f.cli('studio', f.dir, id, '{"method":"state"}'),
    async saveManually(id, project) {
      return f.cli(
        'studio',
        f.dir,
        id,
        JSON.stringify({ method: 'save', args: project }),
        '--revision',
        '0',
      )
    },
    async disable(id) {
      const { workspaceId, studios } = await f.cli('open', f.dir)
      const { generation } = studios.find((p) => p.id === id)
      await request(f.dir, { op: 'toggle', workspaceId, generation, enable: false })
    },
    async reopen() {
      await app.close()
      app = undefined
      core.child.kill()
      await core.exit
      core = await start()
      return startDesktop()
    },
  }
}
async function send(page, text) {
  const input = page.getByLabel('对话消息', { exact: true })
  await input.fill(text)
  await input.press('Enter')
}
const scopeReview = (page) => page.getByRole('group', { name: '第 1 步：确认需求' })
const review = (page) => page.getByRole('group', { name: '确认新建工程' })
async function confirmBrief(w, text) {
  const { page } = w
  await scopeReview(page).getByText(text, { exact: true }).waitFor()
  assert.equal(await review(page).count(), 0)
  assert.equal((await w.read('videopack')).revision, 0)
  await scopeReview(page).getByRole('button', { name: '确认需求' }).click()
  await review(page).getByText('第 2 步：确认方案', { exact: true }).waitFor()
}
async function answer(page, text) {
  await page
    .locator('.messages article:not(.streaming) .answer')
    .last()
    .filter({ hasText: text })
    .waitFor()
}
const screenshot = (page, name) =>
  page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' })

async function openStudio(page, label) {
  const expand = page.getByRole('button', { name: '展开侧栏', exact: true })
  if (await expand.isVisible()) await expand.click()
  await page.locator('aside .capLinks').getByText(label, { exact: true }).click()
}
test('video', async (t) => {
  const w = await session(t)
  const { page } = w
  await send(page, original)
  await page.getByRole('status').filter({ hasText: /^正在理解需求$/u }).waitFor()
  await confirmBrief(w, original)
  await review(page)
    .getByText(/9:16 · 25 fps · 3 镜/)
    .waitFor()
  assert.equal((await w.read('videopack')).revision, 0)
  await screenshot(page, 'video-confirm')
  await review(page).getByRole('button', { name: '确认创建' }).click()
  await page.locator('.studioSurface:visible .vp-top').waitFor()
  await answer(page, '已创建并保存短剧制作工程')
  await page.locator('.messages article').filter({ hasText: original }).waitFor()
  const saved = await w.read('videopack')
  assert.equal(saved.revision, 1)
  assert.equal(saved.project.idea, original)
  assert.deepEqual(saved.jobs, [])
  const [episode] = saved.project.episodes
  assert.equal(episode.shots.length, 3)
  assert.match(episode.script, /双鱼/u)
  assert.match(episode.script, /天秤/u)
  assert.equal(episode.shots.map((s) => s.action).join('\n'), episode.script)
  await screenshot(page, 'video-opened')
  const reopened = await w.reopen()
  await openStudio(reopened, '短剧制作')
  await reopened.locator('.vp-top').getByText(saved.project.name, { exact: true }).waitFor()
  assert.deepEqual((await w.read('videopack')).project, saved.project)
  await screenshot(reopened, 'video-reopened')
  console.log('Video saved and reopened', saved.project.name)
})
async function createForRough(w) {
  const { page } = w
  await w.captureProduction()
  const text = original + '，先做一版有声草片。'
  await send(page, text)
  await confirmBrief(w, text)
  await review(page).getByText(/另行确认制作本机有声草片/).waitFor()
  assert.deepEqual((await w.read('videopack')).jobs, [])
  await review(page).getByRole('button', { name: '确认创建' }).click()
  await page.locator('.studioSurface:visible .vp-top').waitFor().catch(async (error) => {
    const body = (await page.locator('body').innerText()).slice(-1200)
    throw new Error(body, { cause: error })
  })
  await answer(page, '已创建并保存短剧制作工程')
  const saved = await w.read('videopack')
  assert.equal(saved.revision, 1)
  assert.deepEqual(saved.jobs, [])
  const prompt = await w.productionPrompt()
  assert.equal(prompt.message, '制作本机有声草片？')
  assert.match(prompt.detail, /3 镜[\s\S]+系统旁白/)
  return saved
}

test('rough from the same conversation', async (t) => {
  const w = await session(t)
  const { page } = w
  const saved = await createForRough(w)
  const initial = w.manifest().turns.at(-1)
  const thread = initial.thread
  assert.equal(await page.getByRole('textbox', { name: '对话消息', exact: true }).count(), 1)
  assert.equal(await page.getByRole('textbox', { name: '导演消息', exact: true }).count(), 0)
  await w.approveProduction(1)
  const log = page.getByRole('log', { name: '对话记录' })
  await log.getByRole('button', { name: /^草片任务 / }).click()
  const task = page.getByRole('region', { name: '本集草片任务' })
  await task.waitFor()
  const ready = task.getByText('草片候选 · 尚未采用', { exact: true })
  const failed = page.locator('.dd-exchange .vp-error').first()
  await ready.or(failed).first().waitFor({ timeout: 120000 })
  if (!(await ready.isVisible())) assert.fail(await failed.textContent())
  const state = await w.read('videopack')
  const job = state.jobs.find((item) => item.method === 'produce' && item.phase === 'ready')
  assert(job?.media)
  assert.deepEqual(job.conversation, { thread, after: initial.id, attached: true })
  assert.equal(job.target, saved.project.episodes[0].id)
  assert.equal(job.base, saved.revision)
  assert.equal(state.revision, saved.revision)
  assert.deepEqual(state.project, saved.project)
  const shots = saved.project.episodes[0].shots
  const candidate = job.output.candidate.episodes[0].shots
  assert.deepEqual(candidate.map(({ id, action }) => ({ id, action })),
    shots.map(({ id, action }) => ({ id, action })))
  assert(candidate.every((shot) => shot.reference && shot.voice))
  const media = state.assets.find(({ id }) => id === job.media)
  assert(media)
  const file = join(w.dir, '.taichu-studios', 'videopack', 'media', media.sha + '.' + media.ext)
  const evidenceFile = join(evidence, 'rough.mp4')
  fs.copyFileSync(file, evidenceFile)
  const probe = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', evidenceFile,
  ], { encoding: 'utf8' }))
  assert.deepEqual(probe.streams.map(({ codec_type }) => codec_type), ['video', 'audio'])
  assert(+probe.format.duration >= 3)
  await task.getByRole('button', { name: '看草片', exact: true }).click()
  const playback = page.locator('.dd-stage video').first()
  await playback.waitFor({ timeout: 10000 })
  await playback.evaluate((video) => { video.muted = true })
  await page.getByTitle('播放整集', { exact: true }).first().click()
  await page.waitForFunction(() => document.querySelector('.dd-stage video')?.currentTime > 0.1)
  await page.locator('.dd-canvas').getByRole('button', { name: '采用此版', exact: true }).waitFor()
  await screenshot(page, 'rough-playing')
  await page.locator('.dd-shots button').first().click()
  const target = page.getByLabel('导演目标', { exact: true })
  assert.equal(await target.inputValue(), shots[0].id)
  await page.getByRole('button', { name: '移除导演目标' }).click()
  await page.getByRole('button', { name: '关联导演目标' }).click()
  assert.equal(await target.inputValue(), shots[0].id)
  await page.getByTitle('制作选项', { exact: true }).click()
  await page.getByLabel('制作方式').selectOption('plan')
  await page.getByLabel('仅允许修改镜名').check()
  await send(page, '把当前第 1 镜改名为「潮声」，只改镜名。')
  assert.equal((await w.productionPrompt()).message, '委托本机导演拟定方案？')
  await w.approveProduction(1)
  const followUp = log.locator('.studioTaskCard').first()
  await followUp.getByText('修改候选 · 尚未采用', { exact: true }).waitFor({ timeout: 60000 })
  const changed = (await w.read('videopack')).jobs.find((j) =>
    j.method === 'produce' && j.id !== job.id && j.phase === 'ready',
  )
  assert.equal(changed.recipe.request.focus, shots[0].id)
  assert.deepEqual(changed.conversation, { thread, after: initial.id })
  assert.equal(changed.output.candidate.episodes[0].shots[0].title, '潮声')
  await page.getByRole('button', { name: '助手', exact: true }).click()
  await page.getByRole('heading', { name: '导演助手' }).waitFor()
  assert.equal(await page.getByRole('textbox', { name: '创作要求', exact: true }).count(), 0)
  await send(page, '只分析当前镜头的画面动作，不修改工程。')
  const analysis = log.locator('.studioTaskCard').nth(1)
  await analysis.getByRole('status').waitFor({ timeout: 30000 })
  await analysis.getByRole('button', { name: '停止', exact: true }).waitFor({ state: 'hidden', timeout: 30000 })
  const observation = (await w.read('videopack')).jobs.find((j) => j.method === 'direct')
  assert.equal(observation.phase, 'ready', observation.detail)
  assert.equal(observation.conversation.thread, thread)
  assert.equal(observation.output.edits.length, 0)
  await page.getByRole('button', { name: '分镜', exact: true }).click()
  const field = page.getByLabel('时长 · 秒', { exact: true })
  await field.fill('6')
  await page.locator('.selectionChip').waitFor()
  await send(page, '再缩短一秒')
  await page.locator('.studioDecision').getByText(/6 → 5 秒/).waitFor()
  await page.getByRole('button', { name: '确认预览' }).click()
  await answer(page, '已核对预览')
  assert.equal(await field.inputValue(), '5')
  await page.getByRole('button', { name: '撤销本次调整' }).click()
  assert.equal(await field.inputValue(), '6')
  assert.equal(w.manifest().turns.at(-1).thread, thread)
  assert.deepEqual((await w.read('videopack')).project, saved.project)
  await page.getByTitle('撤销', { exact: true }).click()
  assert.equal(await field.inputValue(), String(shots[0].frames / 25))
  console.log('Rough cut', evidenceFile, probe.format.duration, 'seconds, original revision', state.revision)
})

test('decline rough and switch while awaiting approval', async (t) => {
  for (const move of [false, true]) {
    await t.test(move ? 'switch workspace' : 'decline production', async (step) => {
      const w = await session(step)
      const saved = await createForRough(w)
      if (move) await w.page.evaluate(() => window.taichu.choose('temporary'))
      await w.approveProduction(move ? 1 : 0)
      if (move) await w.page.getByRole('button', { name: '选择工作区' }).waitFor()
      else await w.page.getByRole('alert').getByText('已取消制作，短剧工程已保存。').waitFor()
      assert.deepEqual((await w.read('videopack')).jobs, [])
      assert.deepEqual((await w.read('videopack')).project, saved.project)
    })
  }
})

test('podcast', async (t) => {
  const w = await session(t)
  const { page } = w
  await send(page, '帮我创建一个播客节目')
  await answer(page, '节目音量要设为多少点')
  assert.equal((await w.read('podcast')).revision, 0)
  await send(page, '60点')
  await review(page)
    .getByText(/节目音量 60 点/)
    .waitFor()
  assert.equal((await w.read('podcast')).revision, 0)
  await screenshot(page, 'podcast-confirm')
  await review(page).getByRole('button', { name: '确认创建' }).click()
  const volume = page.locator('.studioSurface:visible').getByLabel('节目音量', { exact: true })
  await volume.waitFor()
  await answer(page, '已创建并保存播客工程')
  const saved = await w.read('podcast')
  assert.equal(saved.revision, 1)
  assert.deepEqual(saved.project, { volume: 60 })
  assert.equal((await w.read('videopack')).revision, 0)
  const reopened = await w.reopen()
  await openStudio(reopened, '播客')
  await reopened.getByLabel('节目音量', { exact: true }).waitFor()
  await reopened.waitForFunction(
    () => document.querySelector('[aria-label="节目音量"]')?.value === '60',
  )
  assert.deepEqual((await w.read('podcast')).project, saved.project)
  await screenshot(reopened, 'podcast-reopened')
})
test('cancel and decline', async (t) => {
  const w = await session(t)
  await send(w.page, '帮我创建一个播客节目')
  await answer(w.page, '节目音量要设为多少点')
  await send(w.page, '取消')
  await answer(w.page, '已取消新建请求')
  assert.equal((await w.read('podcast')).revision, 0)
  await send(w.page, '给我新建一个播客节目，音量设为60点')
  await review(w.page).getByRole('button', { name: '拒绝' }).click()
  await answer(w.page, '未确认保存，工程未创建')
  assert.equal((await w.read('podcast')).revision, 0)

  await send(w.page, original)
  await scopeReview(w.page).getByRole('button', { name: '取消', exact: true }).click()
  await answer(w.page, '未确认需求，已取消新建请求')
  assert.equal((await w.read('videopack')).revision, 0)

  const input = w.page.getByRole('textbox', { name: '对话消息', exact: true })
  await send(w.page, original)
  await scopeReview(w.page).getByRole('button', { name: '编辑需求' }).click()
  await answer(w.page, '未确认需求，已取消新建请求')
  assert.equal(await input.inputValue(), original)
  assert.equal((await w.read('videopack')).revision, 0)
  await input.press('Enter')
  await confirmBrief(w, original)
  await review(w.page).getByRole('button', { name: '拒绝' }).click()
  await answer(w.page, '未确认保存，工程未创建')
  assert.equal((await w.read('videopack')).revision, 0)
  assert.equal(await w.page.locator('.studioSurface:visible').count(), 0)
})
test('existing and unavailable', async (t) => {
  const w = await session(t)
  await send(w.page, original)
  await confirmBrief(w, original)
  await review(w.page).getByRole('button', { name: '确认创建' }).waitFor()
  // Another authorized caller saves before the confirmation. Its revision must survive.
  const sample = JSON.parse(
    fs.readFileSync('src/core/packs/videopack/check.json', 'utf8'),
  ).project
  await w.saveManually('videopack', sample)
  const before = await w.read('videopack')
  await review(w.page).getByRole('button', { name: '确认创建' }).click()
  await w.page.locator('.chatError').filter({ hasText: '工作区已被外部修改' }).waitFor()
  assert.equal((await w.read('videopack')).revision, before.revision)
  assert.deepEqual((await w.read('videopack')).project, before.project)
  await w.disable('podcast')
  await send(w.page, '只聊创意，不创建。用一句话说说双鱼男与天秤女相遇的场景。')
  await answer(w.page, '本轮未创建工程')
  await answer(w.page, '播客（已停用）')
  assert.equal((await w.read('videopack')).revision, 1)
  assert.equal(await w.page.locator('.studioSurface:visible').count(), 0)
})
