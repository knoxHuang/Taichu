import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { create } from '../../../src/core/packs/videopack/create.ts'
import { schema } from '../../../src/core/packs/videopack/model.ts'

const live = process.env.TAICHU_CREATION_SOL === '1'
const desktop = process.env.TAICHU_CREATION_WAN === '1'
const fixtureBrief = [
  '题材：雨天邮局动画。',
  '主角：见习邮差兔和一只坚持坐在收件箱里的灰鸽。',
  '核心冲突：停电后，两人要用手电筒认出被雨水打湿的地址。',
  '画风：剪纸卡通，蓝灰雨景和暖黄灯光。',
  '共5集，每集30秒。',
  '请输出全剧梗概和分集大纲，再对第1集做8镜分镜。',
].join('\n')
const brief = live && process.env.TAICHU_CREATION_BRIEF_FILE
  ? readFileSync(process.env.TAICHU_CREATION_BRIEF_FILE, 'utf8').trimEnd()
  : fixtureBrief

const plan = {
  title: '雨天的地址',
  style: '蓝灰与暖黄剪纸卡通',
  synopsis: '停电后的邮局积下了一叠湿信，见习邮差兔和灰鸽合力辨认地址。',
  episodes: [
    { name: '窗边停电', outline: '邮局突然停电，见习邮差兔从收件箱里借走灰鸽的手电筒。' },
    { name: '歪斜的门牌', outline: '灰鸽飞去核对被暴雨吹歪的门牌。' },
    { name: '两封相似的信', outline: '邮差兔用信封折痕分辨两封地址相同的信。' },
    { name: '渡桥', outline: '两人用备用邮袋护住即将被淋湿的信，沿木桥返回。' },
    { name: '雨停了', outline: '邮局恢复供电，灰鸽接到一封给自己的感谢信。' },
  ],
  shots: [
    '见习邮差兔把湿信放到窗边。',
    '台灯闪烁两次，熄灭了。',
    '邮差兔掂着一封湿信，侧耳听屋顶雨声。',
    '灰鸽叼着手电筒，从收件箱里跳出来。',
    '邮差兔把湿信在桌上摊平。',
    '手电光扫过信封，最后停在门牌号上。',
    '灰鸽伸出翅尖，指向窗外的小桥。',
    '邮差兔把信放进邮袋，和灰鸽走进雨里。',
  ].map((action, i) => ({ action, prompt: `剪纸卡通邮局，${action}`, ...(i === 2 ? { line: '这封得快一点送。' } : {}) })),
  makeDraft: false,
}

function checkProject(project) {
  assert(schema.safeParse(project).success)
  assert.equal(project.idea, brief)
  assert.equal(project.episodes.length, 5)
  assert.equal(new Set(project.episodes.map((episode) => episode.name)).size, 5)
  assert(project.episodes.every((episode) => episode.name.trim() && episode.script.trim()))
  assert.match(project.episodes[0].script, /全剧梗概/)
  assert.deepEqual(project.episodes.map((episode) => episode.shots.length), [8, 0, 0, 0, 0])
  assert.equal(project.episodes[0].shots.reduce((sum, shot) => sum + shot.frames, 0), 750)
}

if (!live && !desktop) {
  test('生成五集大纲并校验首集八镜的时间轴', async () => {
    const result = await create(brief, { remote: true, ask: async (system, user) => {
      assert.equal(user, brief)
      assert.match(system, /只写第 1 集，恰好 8 项/)
      return '```json\n' + JSON.stringify(plan) + '\n```'
    } })
    checkProject(result.project)
    assert.deepEqual(result.project.episodes.map((episode) => episode.name), plan.episodes.map((episode) => episode.name))
    assert.deepEqual(result.project.episodes[0].shots.map(({ frames }) => frames), [94, 94, 93, 94, 94, 94, 93, 94])
    assert.equal(result.next, undefined)
    assert.match(result.summary, /第 1 集分镜 · 8 镜 · 30 秒/)
    assert.match(result.summary, /8\. 26\.24–30 秒/)
    for (const { name } of plan.episodes) assert(result.summary.includes(name))
    for (const output of [
      '无效回复',
      JSON.stringify({ ...plan, episodes: plan.episodes.slice(0, 4) }),
      JSON.stringify({ ...plan, shots: plan.shots.slice(0, 7) }),
      JSON.stringify({ ...plan, shots: [...plan.shots, plan.shots[0]] }),
    ]) {
      await assert.rejects(create(brief, { remote: true, ask: async () => output }), /没有得到完整的 5 集大纲和第 1 集的 8 镜分镜/)
    }
    const variant = '灰鸽帮见习邮差辨认信封。共五集，单集时长为３０秒。对第二集做八个镜头的分镜。'
    const second = await create(variant, { ask: async (system) => {
      assert.match(system, /只写第 2 集，恰好 8 项/)
      return JSON.stringify(plan)
    } })
    assert.deepEqual(second.project.episodes.map((episode) => episode.shots.length), [0, 8, 0, 0, 0])
    assert.equal(second.project.episodes[1].shots.reduce((sum, shot) => sum + shot.frames, 0), 750)
    await assert.rejects(create(brief + '每镜4秒。', { remote: true, ask: async () => assert.fail('时长冲突应在请求模型前发现') }), /各镜头时长之和/)
    const outlines = await create('灰鸽帮见习邮差辨认信封。共5集，每集30秒，只写分集大纲。', {
      remote: true, ask: async () => JSON.stringify({ ...plan, shots: [] }),
    })
    assert.deepEqual(outlines.project.episodes.map((episode) => episode.shots.length), [0, 0, 0, 0, 0])
  })

  test('旧版三镜创建继续单独提议草片', async () => {
    const request = '新建邮差和灰鸽在雨中送信的短剧，用三镜讲完，每镜4秒，做一版有声草片。'
    const remote = await create(request, {
      remote: true,
      services: { generation: 'Wan' },
      ask: async (system) => {
        assert.match(system, /恰好三项/)
        return JSON.stringify({ title: plan.title, style: plan.style, shots: plan.shots.slice(0, 3), makeDraft: true })
      },
    })
    const [episode] = remote.project.episodes
    assert.deepEqual(episode.shots.map(({ frames }) => frames), [100, 100, 100])
    assert.deepEqual(remote.next, { method: 'produce', args: { episode: episode.id, existingDraft: true, picture: 'wan' } })
    const local = await create(request, { ask: async () => [plan.title, ...plan.shots.slice(0, 3).map(({ action }) => action)].join('\n') })
    assert.equal(local.project.episodes[0].shots.length, 3)
    assert.deepEqual(local.next, { method: 'produce', args: { episode: local.project.episodes[0].id, existingDraft: true } })
  })
} else {
  test(live ? '真实 Sol 生成并保存五集八镜提案' : '八镜从确认需求到批准制作、播放和单镜重制', { timeout: 240000 }, async (t) => {
    const { _electron } = await import('playwright-core')
    const { relay } = await import('../../../src/desktop/modelService.ts')
    const { fixture } = await import('../../../tests/support.ts')
    const { request } = await import('../../../src/shared/client.ts')
    const f = fixture(t)
    const modelId = 'codex/gpt-6.2-sol'
    const evidence = mkdtempSync(join(tmpdir(), 'taichu-office-series-'))
    console.log('证据目录', evidence)
    const peer = desktop ? await (await import('../../../tests/fixtures/videoService.ts')).videoService(t) : undefined
    let preparing = false
    const requests = live ? undefined : await (await import('../../../tests/fixtures/textModel.ts')).textModel(t, f,
      (prompt) => prompt.trimEnd().endsWith(brief) ? preparing ? JSON.stringify(plan) : 'TAICHU_ACTION {"action":"video_create"}' : null,
    )
    if (live) {
      const connection = await relay({ provider: 'Magpie', modelId, name: 'GPT 6.2 Sol', baseUrl: 'http://127.0.0.1:3425/v1' }, 'magpie-taichu')
      t.after(connection.stop)
      Object.assign(f.env, {
        TAICHU_PI_PORT: String(connection.endpoint.port),
        TAICHU_PI_MODEL_ID: modelId,
        TAICHU_PI_MODEL_NAME: connection.endpoint.name,
        TAICHU_RELAY_TOKEN: connection.endpoint.relayToken,
      })
    } else delete f.env.TAICHU_RELAY_TOKEN
    Object.assign(f.env, {
      TAICHU_PI_DIR: process.env.TAICHU_PI_DIR || join(homedir(), '.taichu/local-ai/pi'),
      TAICHU_REMOTE: '1',
    })
    delete f.env.TAICHU_AGENT
    delete f.env.TAICHU_COMFY_PORT
    await f.core(f.dir, '', 'dist/core/main.js').ready
    const priorHome = process.env.HOME
    process.env.HOME = f.home
    t.after(() => { if (priorHome === undefined) delete process.env.HOME; else process.env.HOME = priorHome })
    const app = await _electron.launch({ args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')], env: f.env })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(55000)
      await page.locator('.online').waitFor()
      const state = () => f.cli('studio', f.dir, 'videopack', '{"method":"state"}')
      const composer = page.getByRole('textbox', { name: '对话消息', exact: true })
      const send = async (text) => { await composer.fill(text); await composer.press('Enter') }
      await send(brief)
      const scope = page.getByRole('group', { name: '第 1 步：确认需求' })
      await scope.getByText(brief.split('\n')[0], { exact: false }).last().waitFor()
      assert.equal((await state()).revision, 0)
      if (requests) assert.equal(requests.length, 1)
      await page.screenshot({ path: join(evidence, 'brief.png') })
      preparing = true
      await scope.getByRole('button', { name: '确认需求', exact: true }).click()
      const review = page.getByRole('group', { name: '确认新建工程' })
      await review.getByText(/第 1 集分镜 · 8 镜 · 30 秒/).waitFor({ timeout: 80000 })
      assert.equal((await state()).revision, 0)
      await page.screenshot({ path: join(evidence, 'proposal.png') })
      await review.getByRole('button', { name: '确认创建' }).click()
      await page.getByText(/已创建并保存短剧制作工程/).waitFor()
      const saved = await state()
      assert.equal(saved.revision, 1)
      assert.equal(saved.jobs.length, 0)
      checkProject(saved.project)
      const origin = f.manifest().turns.at(-1)
      assert.equal(origin.text, brief)
      assert.equal(f.manifest().studioThreads?.videopack, origin.thread)
      writeFileSync(join(evidence, 'project.json'), JSON.stringify(saved.project, null, 2))
      await page.screenshot({ path: join(evidence, 'saved.png') })
      if (desktop) {
        assert(peer)
        await app.evaluate(({ dialog }) => {
          const previous = dialog.showMessageBox
          dialog.showMessageBox = (window, options) => {
            if (!options.buttons?.some((button) => ['制作草片', '提交到本机'].includes(button)))
              return previous(window, options)
            globalThis.roughPrompt = options
            return new Promise((resolve) => { globalThis.roughAnswer = resolve })
          }
        })
        const confirmation = async () => {
          for (let i = 0; i < 80; i++) {
            const prompt = await app.evaluate(() => globalThis.roughPrompt)
            if (prompt) return prompt
            await new Promise((resolve) => setTimeout(resolve, 60))
          }
          assert.fail('没有收到草片确认')
        }
        const choice = (response) => app.evaluate((_, response) => {
          globalThis.roughAnswer({ response, checkboxChecked: false })
          delete globalThis.roughPrompt
        }, response)
        const steps = page.getByRole('navigation', { name: '短剧制作步骤' })
        const director = page.locator('.directorControls')
        await steps.getByRole('button', { name: /制作与预览/ }).waitFor()
        await send('开始')
        await director.getByRole('button', { name: '连接 Wan', exact: true }).waitFor()
        assert.equal((await state()).jobs.length, 0)
        assert.equal(peer.posts.length, 0)
        await director.getByRole('button', { name: '制作占位预览', exact: true }).click()
        assert.match((await confirmation()).message, /占位/)
        await choice(0)
        assert.equal((await state()).jobs.length, 0)
        const { snapshot } = await request(f.dir, { op: 'open' })
        await request(f.dir, { op: 'wan', workspaceId: snapshot.workspaceId, epoch: snapshot.epoch, port: Number(peer.port) })
        await page.locator('.dd-empty').getByRole('button', { name: '制作本集草片', exact: true }).waitFor()
        await send('开始')
        const wan = await confirmation()
        assert.match(wan.message, /Wan 2.2/)
        assert.match(wan.detail, /8 镜/)
        assert.equal((await state()).jobs.length, 0)
        assert.equal(peer.posts.length, 0)
        await composer.press('Enter')
        await choice(1)
        const task = page.getByRole('region', { name: '本集草片任务' })
        const tabs = page.getByRole('group', { name: '导演台视图' })
        const previewTab = tabs.getByRole('button', { name: '预览', exact: true })
        assert.equal(await tabs.getByRole('button', { name: '草片任务', exact: true }).count(), 0)
        const log = page.getByRole('log', { name: '对话记录' })
        const shortcut = log.getByRole('button', { name: '草片任务 制作中', exact: true })
        await task.getByText(/第 1\/8 镜/).waitFor()
        assert.equal(await previewTab.getAttribute('aria-pressed'), 'true')
        const meter = task.getByRole('progressbar', { name: '制作进度' })
        await meter.waitFor()
        assert.equal(await meter.getAttribute('value'), '0')
        assert.equal(await meter.getAttribute('max'), '8')
        const shots = page.getByRole('group', { name: '分镜卡片', exact: true })
        const shotDetails = page.getByRole('complementary', { name: '镜头详情', exact: true })
        const closeDetails = shotDetails.getByRole('button', { name: '关闭镜头详情', exact: true })
        const generateShot = shotDetails.getByRole('button', { name: '生成本镜候选', exact: true })
        const adjustShot = shotDetails.getByText('调整生成输入', { exact: true })
        const shotAction = shotDetails.getByLabel('画面与动作', { exact: true })
        const firstRunning = shots.getByRole('button', { name: /^第 1 镜 制作中/ })
        await firstRunning.locator('progress').waitFor()
        assert.equal(await firstRunning.locator('progress').getAttribute('value'), '20')
        await task.getByRole('button', { name: '暂停制作', exact: true }).waitFor()
        await task.getByRole('button', { name: '取消制作', exact: true }).waitFor()
        await task.getByText('制作详情', { exact: true }).waitFor()
        const records = task.getByRole('region', { name: '制作记录', exact: true })
        assert.equal(await records.isVisible(), false)
        const heading = await task.locator('.dd-task-heading').boundingBox()
        const toolbar = await page.locator('.dd-bar').boundingBox()
        assert(heading && toolbar && heading.y - (toolbar.y + toolbar.height) <= 24)
        await shortcut.waitFor()
        assert.equal(await log.getByRole('progressbar').count(), 0)
        assert.equal(await log.getByRole('button', { name: '暂停制作' }).count(), 0)
        await page.screenshot({ path: join(evidence, 'task-wide.png') })
        const wide = await page.evaluate(() => [innerWidth, innerHeight])
        const resize = (size) => app.evaluate(({ BrowserWindow }, [width, height]) =>
          BrowserWindow.getAllWindows()[0].setContentSize(width, height), size,
        )
        await resize([775, 600])
        await page.locator('.studioChatOnly').waitFor()
        await shortcut.click()
        await page.locator('.studioChatOnly').waitFor({ state: 'hidden' })
        await meter.waitFor()
        await shots.waitFor()
        await page.screenshot({ path: join(evidence, 'task-narrow.png') })
        const details = task.getByText('制作详情', { exact: true })
        await details.click()
        await task.getByRole('heading', { name: '制作计划', exact: true }).waitFor()
        await records.getByText(/配音实测/).waitFor()
        assert.equal(await records.getByText('observed_audio', { exact: true }).isVisible(), false)
        await records.getByText(/原始回执 · /).click()
        await records.getByText('observed_audio', { exact: true }).waitFor()
        await details.click()
        await resize(wide)
        assert.equal(peer.posts.length, 1)
        const running = await state()
        assert.equal(running.jobs.find((job) => job.method === 'produce')?.phase, 'running')
        assert.equal(running.jobs.find((job) => job.method === 'produce')?.media, undefined)
        peer.complete.add(peer.posts[0])
        await task.getByText(/第 2\/8 镜/).waitFor()
        assert.equal(peer.posts.length, 2)
        assert.equal(await meter.getAttribute('aria-valuetext'), '已完成 1 / 8 镜')
        const firstShot = shots.getByRole('button', { name: '预览第 1 镜', exact: true })
        await firstShot.locator('img').waitFor()
        assert.equal(await shots.getByRole('button', { name: '预览第 2 镜', exact: true }).count(), 0)
        assert.equal(await task.getByRole('button', { name: '看草片', exact: true }).count(), 0)
        await firstShot.click()
        const video = task.getByLabel('第 1 镜画面', { exact: true })
        await video.waitFor()
        await page.waitForFunction(() => {
          const clip = document.querySelector('.dd-shot-preview video')
          return clip && !clip.paused && clip.currentTime > 0.2
        })
        await page.screenshot({ path: join(evidence, 'shot-while-generating.png') })
        const partial = await state()
        const parent = partial.jobs.find((job) => job.method === 'produce')
        assert.equal(parent?.phase, 'running')
        assert.equal(parent?.media, undefined)
        const first = partial.jobs.find((job) => job.parent === parent.id && job.target === saved.project.episodes[0].shots[0].id && job.phase === 'ready')
        assert(first?.media)
        assert.equal(new URL(await video.getAttribute('src')).pathname.split('/').at(-1), first.media)
        assert.deepEqual(partial.project, saved.project)
        await shotDetails.waitFor()
        await shotDetails.getByText(/^本版生成输入 · /).click()
        await shotDetails.getByText('已按原任务号核验生成请求', { exact: true }).waitFor()
        await shotDetails.getByText('任务记录', { exact: true }).click()
        await shotDetails.getByText(`任务号 · ${first.id}`, { exact: true }).waitFor()
        await adjustShot.click()
        assert.equal(await shotAction.isDisabled(), true)
        assert.equal(await generateShot.isDisabled(), true)
        if (!live) {
          const turnCount = f.manifest().turns.length
          await shotDetails.getByRole('button', { name: '与 AI 讨论本镜', exact: true }).click()
          await composer.waitFor()
          assert.equal(await composer.inputValue(),
            `我在检查第 1 镜「${saved.project.episodes[0].shots[0].title}」。画面动作是：${saved.project.episodes[0].shots[0].action}\n请建议怎样改写这一镜的画面描述。`)
          assert.equal(f.manifest().turns.length, turnCount)
          assert.equal(requests.length, 2)
          assert.equal(peer.posts.length, 2)
          assert.deepEqual((await state()).project, partial.project)
          await composer.fill('')
        }
        await closeDetails.click()
        await shotDetails.waitFor({ state: 'hidden' })
        await task.getByRole('button', { name: '关闭镜头预览', exact: true }).click()
        assert.equal(await video.count(), 0)
        peer.behavior.completeNext = true
        peer.complete.add(peer.posts[1])
        const rough = task.getByRole('button', { name: '看草片', exact: true })
        await rough.waitFor({ timeout: 100000 })
        await rough.click()
        const player = page.locator('.dd-stage video')
        await player.waitFor()
        assert.equal(await previewTab.getAttribute('aria-pressed'), 'true')
        assert.equal(await task.count(), 0)
        await page.getByRole('button', { name: '任务记录', exact: true }).click()
        await rough.waitFor()
        assert.equal(await previewTab.getAttribute('aria-pressed'), 'true')
        await task.getByRole('button', { name: '返回当前', exact: true }).click()
        await player.waitFor()
        const cut = await state()
        assert.equal(cut.jobs.filter((job) => job.method === 'produce').length, 1)
        assert.equal(peer.posts.length, 8)
        const before = cut.jobs.find((job) => job.method === 'produce' && job.phase === 'ready')
        assert(before?.media)
        const asset = cut.assets.find((item) => item.id === before.media)
        const file = join(f.dir, '.taichu-studios', 'videopack', 'media', `${asset.sha}.${asset.ext}`)
        execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-'])
        assert.equal(asset.frames, 750)
        assert.equal(asset.hasAudio, true)
        await page.screenshot({ path: join(evidence, 'playing.png') })
        await steps.getByRole('button', { name: /确认需求/ }).click()
        assert.equal(await page.getByLabel('创作要求').inputValue(), brief)
        await steps.getByRole('button', { name: /核对分镜/ }).click()
        await page.getByLabel('画面与动作', { exact: true }).fill('邮差兔将信封放在窗边的木桌上。')
        await page.keyboard.press('Meta+s')
        await page.getByText('已保存', { exact: true }).waitFor()
        assert.equal((await state()).revision, 2)
        await steps.getByRole('button', { name: /制作与预览/ }).click()
        await page.locator('.dd-bar').getByRole('button', { name: '草片', exact: true }).click()
        await page.getByText('正在查看旧草片。可以按当前分镜重新制作。').waitFor()
        await page.getByRole('button', { name: '制作本集草片', exact: true }).click()
        assert.match((await confirmation()).detail, /8 镜/)
        assert.equal(peer.posts.length, 8)
        await choice(1)
        await rough.waitFor({ timeout: 100000 })
        const history = task.getByRole('combobox', { name: '选择草片任务' })
        const revised = await state()
        assert.equal(peer.posts.length, 9)
        assert.equal(revised.jobs.filter((job) => job.method === 'produce' && job.phase === 'ready').length, 2)
        assert(revised.assets.some((entry) => entry.id === before.media))
        const after = revised.jobs.find((job) => job.method === 'produce' && job.base === 2 && job.phase === 'ready')
        assert(after?.media)
        assert.equal(await history.inputValue(), after.id)
        await history.selectOption(before.id)
        await rough.click()
        await page.locator('.dd-stage video').waitFor()
        assert.equal(await page.locator('.dd-bar').getByRole('button', { name: '草片', exact: true })
          .getAttribute('aria-pressed'), 'true')
        assert.equal(revised.assets.find((entry) => entry.id === after.media)?.frames, 750)
        assert(revised.project.episodes[0].shots.every((shot) => !shot.media))
        assert.deepEqual(revised.project.episodes[0].shots.slice(1), saved.project.episodes[0].shots.slice(1))

        const selected = revised.project.episodes[0].shots[0]
        const currentCard = shots.getByRole('button', { name: '选中第 1 镜', exact: true })
        await currentCard.click()
        await shotDetails.waitFor()
        await adjustShot.click()
        const newAction = '灰鸽抬起右翅，在窗边木桌上展开一封湿信。'
        await shotAction.fill(newAction)
        const supplement = shotDetails.getByLabel('补充提示词', { exact: true })
        assert.equal(await supplement.inputValue(), selected.prompt)
        assert(selected.prompt)
        await shotDetails.getByRole('button', { name: '清空本镜补充提示词', exact: true }).click()
        assert.equal(await supplement.inputValue(), '')
        await shotDetails.getByLabel('生成尺寸', { exact: true }).selectOption('384')
        await shotDetails.getByText('采样参数', { exact: true }).click()
        await shotDetails.getByLabel('随机种子', { exact: true }).fill('123')
        assert.equal((await state()).revision, revised.revision)
        assert.equal(await generateShot.count(), 0)
        await shotDetails.getByRole('button', { name: '保存修改', exact: true }).click()
        await generateShot.waitFor()
        const edited = await state()
        const expectedEdit = structuredClone(revised.project)
        Object.assign(expectedEdit.episodes[0].shots[0], { action: newAction, prompt: '' })
        assert.equal(edited.revision, revised.revision + 1)
        assert.deepEqual(edited.project, expectedEdit)
        assert.equal(peer.posts.length, 9)
        peer.behavior.completeNext = false
        await generateShot.click()
        const singlePrompt = await confirmation()
        assert.match(singlePrompt.message, /提交 1 镜/)
        assert.match(singlePrompt.detail, /第 1 镜/)
        assert.doesNotMatch(singlePrompt.detail, /第 2 镜/)
        assert.equal(peer.posts.length, 9)
        assert.equal((await state()).revision, edited.revision)
        await choice(1)
        await shotDetails.getByRole('button', { name: '取消任务', exact: true }).waitFor()
        let posted
        for (let attempt = 0; attempt < 200 && !posted; attempt++) {
          posted = peer.posts[9]
          if (!posted) await new Promise((resolve) => setTimeout(resolve, 50))
        }
        assert(posted)
        assert.equal(peer.posts.length, 10)
        const generating = await state()
        assert.equal(generating.revision, edited.revision)
        assert.deepEqual(generating.project, edited.project)
        peer.complete.add(posted)
        const size = '384 × 672'
        const candidateCard = shotDetails.locator('.vp-take').filter({ has: page.getByText(size, { exact: true }) })
        const adoptShot = candidateCard.getByRole('button', { name: '采用', exact: true })
        await adoptShot.waitFor()
        const ready = await state()
        const generated = ready.jobs.find((job) => job.method === 'generate' && !job.parent && job.target === selected.id && job.phase === 'ready')
        assert(generated?.media)
        assert.equal(generated.external, posted)
        assert.equal(generated.recipe.request.seed, 123)
        assert(generated.recipe.request.prompt.includes(newAction))
        assert(!generated.recipe.request.prompt.includes(selected.prompt))
        assert.equal(ready.revision, edited.revision)
        assert.deepEqual(ready.project, edited.project)
        assert.notEqual(generated.media, first.media)
        await candidateCard.getByRole('button', { name: '对比', exact: true }).click()
        const comparison = page.getByLabel('第 1 镜画面', { exact: true })
        await comparison.waitFor()
        assert.equal(new URL(await comparison.getAttribute('src')).pathname.split('/').at(-1), generated.media)
        const inputs = shotDetails.locator('details.vp-take').filter({ hasText: '本版生成输入' })
        await inputs.locator('summary').first().click()
        await inputs.getByText('已按原任务号核验生成请求', { exact: true }).waitFor()
        assert((await inputs.innerText()).includes(newAction))
        assert.equal((await state()).revision, edited.revision)
        await page.screenshot({ path: join(evidence, 'shot-comparison.png') })
        await candidateCard.getByRole('button', { name: '返回当前', exact: true }).click()
        await comparison.waitFor({ state: 'hidden' })
        await adoptShot.click()
        await candidateCard.getByRole('button', { name: '已采用', exact: true }).waitFor()
        const adopted = await state()
        const expectedAdoption = structuredClone(edited.project)
        const generatedAsset = adopted.assets.find((entry) => entry.id === generated.media)
        assert(generatedAsset)
        Object.assign(expectedAdoption.episodes[0].shots[0], {
          media: generated.media,
          take: generated.id,
          fit: generatedAsset.frames < selected.frames ? 'hold' : 'cut',
          trim: 0,
        })
        assert.equal(adopted.revision, edited.revision + 1)
        assert.deepEqual(adopted.project, expectedAdoption)
        await closeDetails.click()
        await page.getByRole('button', { name: '任务记录', exact: true }).click()
        await history.selectOption(before.id)
        await rough.click()
        await player.waitFor()
        assert.equal(new URL(await player.getAttribute('src')).pathname.split('/').at(-1), before.media)
        await page.reload()
        await page.locator('.online').waitFor()
        const expand = page.getByRole('button', { name: '展开侧栏', exact: true })
        if (await expand.isVisible()) await expand.click()
        await page.locator('aside').getByText(plan.title, { exact: true }).click()
        await shots.getByRole('button', { name: '选中第 1 镜', exact: true }).click()
        await shotDetails.waitFor()
        await shotDetails.getByText(/本版生成输入 · 已完成/).click()
        await shotDetails.getByText('已按原任务号核验生成请求', { exact: true }).waitFor()
        assert.deepEqual((await state()).project, expectedAdoption)
        assert.equal(peer.posts.length, 10)
        assert.equal(requests.length, 2)
        writeFileSync(join(evidence, 'flow-result.json'), JSON.stringify({
          first: { job: before.id, frameCount: asset.frames, media: before.media, prompts: 8 },
          changed: { job: after.id, media: after.media, prompts: 1 },
          shot: { job: generated.id, media: generated.media, prompts: 1, revision: adopted.revision },
        }, null, 2))
      }
    } catch (error) {
      const page = await app.firstWindow()
      console.log('失败现场', (await page.locator('body').innerText()).slice(-3600))
      console.log('制作状态', (await f.cli('studio', f.dir, 'videopack', '{"method":"state"}')).jobs.map(({ method, phase, detail }) => ({ method, phase, detail })), peer?.posts.length)
      await page.screenshot({ path: join(evidence, 'failed.png') }).catch(() => {})
      throw error
    } finally {
      await app.evaluate(({ dialog }) => {
        globalThis.roughAnswer?.({ response: 0, checkboxChecked: false })
        dialog.showMessageBoxSync = () => 1
      }).catch(() => {})
      await app.close()
    }
  })
}
