import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { _electron } from 'playwright-core'
import { request } from '../../../src/shared/client.ts'
import { randomUUID } from 'node:crypto'
import { selection, studioCall } from '../../../src/shared/studioClient.ts'
import { relay } from '../../../src/desktop/modelService.ts'
import { fixture } from '../../../tests/support.ts'

const evidence = fs.mkdtempSync('/private/tmp/taichu-remote-creation-')
const pi = process.env.TAICHU_PI_DIR || join(homedir(), '.taichu/local-ai/pi')
const live = process.env.TAICHU_CREATION_SOL === '1'
const modelId = live ? 'codex/gpt-6.2-sol' : 'codex/controlled'
const brief = '「帮我创建一部定格玩偶风的《雨夜末班车》，小狐狸戴着黄围巾在雨夜等车，用三镜讲完，先做一版有声草片。'
const discussion = brief + '」这句够清楚吗？只讨论场景，不要新建。'
const createOnly = process.env.TAICHU_CREATION_ONLY === '1'
const creationBrief = createOnly ? '帮我创建一个卡通短剧，题材你来决定' : brief
const invalidProposal = '请从能力目录选择一个不存在的创作入口。'
const existingProject = '再创建一部独立短剧《企鹅值夜班》，企鹅老板用保温杯救醒打瞌睡的猫。'
const secondName = '企鹅值夜班'
const unrelated = '请用一句话描述我桌上的蓝色书签。'
const shots = [
  { action: '小狐狸戴着黄围巾在车站等车。', prompt: 'A small fox waiting at a bus stop in rain.', line: '' },
  { action: '车灯照亮水洼。', prompt: 'A puddle reflecting a pair of warm headlights.', line: '' },
  { action: '小狐狸抬头看向车灯。', prompt: 'The fox tilts its head toward the arriving bus.', line: '车来了。' },
]
console.log('证据目录', evidence)

test('文字网关的短剧确认、草片与原会话', { timeout: 150000 }, async (t) => {
  const f = fixture(t)
  const prompts = []
  let target = 'http://127.0.0.1:3425/v1'
  if (!live) {
    const peer = createServer(async (req, res) => {
      if (req.url === '/api/hello') return res.end('{"name":"magpie"}')
      if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const payload = JSON.parse(Buffer.concat(chunks).toString())
        const flatten = (content) => typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('')
        const system = payload.messages.filter((m) => m.role === 'system').map((m) => flatten(m.content)).join('\n')
        assert(!payload.tools?.length)
        const route = system.includes('工作区已审核的创作入口')
        const draft = system.includes('恰好三项')
        const user = flatten(payload.messages.findLast((m) => m.role === 'user')?.content).trimEnd()
        const second = user.endsWith(existingProject)
        const action = !route ? undefined : user.endsWith(invalidProposal) ? 'unknown_create'
          : second || user.endsWith(creationBrief) ? 'video_create' : undefined
        if (route) assert.match(system, /video_create/)
        prompts.push(action ?? (draft ? '分镜' : '普通对话'))
        const content = action ? 'TAICHU_ACTION ' + JSON.stringify({ action }) : draft
          ? JSON.stringify({ title: second ? secondName : '雨夜末班车', style: '定格玩偶', shots, makeDraft: !createOnly && !second })
          : '雨声由远到近。'
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        const chunksOfText = action ? [content.slice(0, 4), content.slice(4, 14), content.slice(14)] : [content]
        res.end(chunksOfText.map((chunk, i) => 'data: ' + JSON.stringify({
          id: 'draft', object: 'chat.completion.chunk', model: payload.model,
          choices: [{ index: 0, delta: { role: 'assistant', content: chunk },
            finish_reason: i === chunksOfText.length - 1 ? 'stop' : null }],
        }) + '\n\n').join('') + 'data: [DONE]\n\n')
      } catch { res.writeHead(500).end() }
    })
    peer.listen(0, '127.0.0.1')
    await once(peer, 'listening')
    target = `http://127.0.0.1:${peer.address().port}/v1`
    t.after(() => { peer.closeAllConnections(); peer.close() })
  }
  const connection = await relay({ provider: 'Magpie', modelId, name: live ? 'GPT 6.2 Sol' : '受控网关', baseUrl: target }, 'magpie-taichu')
  t.after(connection.stop)
  Object.assign(f.env, {
    TAICHU_PI_DIR: pi,
    TAICHU_PI_PORT: String(connection.endpoint.port),
    TAICHU_PI_MODEL_ID: modelId,
    TAICHU_PI_MODEL_NAME: connection.endpoint.name,
    TAICHU_RELAY_TOKEN: connection.endpoint.relayToken,
    TAICHU_REMOTE: '1',
  })
  delete f.env.TAICHU_AGENT
  delete f.env.TAICHU_COMFY_PORT
  let core = f.core(f.dir, '', 'dist/core/main.js')
  await core.ready
  const priorHome = process.env.HOME
  process.env.HOME = f.home
  t.after(() => { if (priorHome === undefined) delete process.env.HOME; else process.env.HOME = priorHome })
  const app = await _electron.launch({ args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')], env: f.env })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(live ? 55000 : 10000)
    await page.locator('.online').waitFor()
    const open = (await request(f.dir, { op: 'open' })).snapshot
    assert.equal(open.agent.modelId, modelId)
    assert.equal(open.nativeTools, undefined)
    const state = () => f.cli('studio', f.dir, 'videopack', '{"method":"state"}')
    const composer = page.getByRole('textbox', { name: '对话消息', exact: true })
    const answers = page.locator('.messages article:not(.streaming) .answer')
    await composer.fill(discussion)
    await composer.press('Enter')
    if (live) await answers.first().waitFor()
    else await answers.getByText('雨声由远到近。', { exact: true }).waitFor()
    assert.equal(await page.getByRole('group', { name: '确认新建工程' }).count(), 0)
    assert.equal((await state()).revision, 0)
    assert.equal(f.manifest().turns.at(-1).text, discussion)
    if (!live) {
      assert.deepEqual(prompts, ['普通对话'])
      await composer.fill(invalidProposal)
      await composer.press('Enter')
      await answers.getByText(/当前没有匹配的新建入口/).waitFor()
      assert.deepEqual(prompts, ['普通对话', 'unknown_create'])
      assert.equal((await state()).revision, 0)
    }
    await app.evaluate(({ dialog }) => {
      const before = dialog.showMessageBox
      dialog.showMessageBox = (window, options) => {
        if (!options.buttons?.includes('制作草片')) return before(window, options)
        globalThis.productionQuestion = options
        return new Promise((resolve) => { globalThis.answerProduction = resolve })
      }
    })
    const productionPrompt = async () => {
      for (let i = 0; i < 40; i++) {
        const question = await app.evaluate(() => globalThis.productionQuestion)
        if (question) return question
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      assert.fail('没有收到制作确认')
    }
    const confirmBrief = async () => {
      const step = page.getByRole('group', { name: '第 1 步：确认需求' })
      await step.getByRole('button', { name: '确认需求', exact: true }).click({ timeout: 55000 })
    }
    await composer.fill(creationBrief)
    await composer.press('Enter')
    await confirmBrief()
    const review = page.getByRole('group', { name: '确认新建工程' })
    await review.getByText(/25 fps/).waitFor()
    assert(!((await page.locator('.messages').innerText()).includes('TAICHU_ACTION')))
    assert.equal((await state()).revision, 0)
    if (!live) {
      await review.getByRole('button', { name: '拒绝', exact: true }).click()
      await page.getByText('未确认保存，工程未创建。', { exact: true }).waitFor()
      assert.equal((await state()).revision, 0)
      assert.equal((await state()).jobs.length, 0)
      await composer.fill(creationBrief)
      await composer.press('Enter')
      await confirmBrief()
      await review.getByText(/25 fps/).waitFor()
    }
    await page.screenshot({ path: join(evidence, 'create.png') })
    await review.getByRole('button', { name: '确认创建' }).click()
    await page.getByText(/已创建并保存短剧制作工程/).waitFor()
    const saved = await state()
    assert.equal(saved.revision, 1)
    assert.equal(saved.project.episodes[0].shots.length, 3)
    assert(saved.project.episodes[0].shots.some((shot) => shot.line))
    assert.equal(saved.project.idea, creationBrief)
    assert.equal(saved.jobs.length, 0)
    const origin = f.manifest().turns.at(-1)
    assert.equal(origin.text, creationBrief)
    assert.equal(f.manifest().studioThreads?.videopack, origin.thread)
    if (createOnly) {
      assert.equal(await app.evaluate(() => !!globalThis.productionQuestion), false)
      const stage = page.locator('.dd-empty:visible')
      await stage.getByRole('heading', { name: '分镜已保存' }).waitFor()
      await page.screenshot({ path: join(evidence, 'first-draft.png') })
      const openStudio = async () => {
        const link = page.locator('aside .capLinks').getByText('短剧制作', { exact: true })
        if (!(await link.isVisible())) await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
        await link.click()
      }
      const projectLog = page.getByRole('log', { name: '对话记录' })
      await page.getByRole('button', { name: '新对话', exact: true }).click()
      await composer.fill(unrelated)
      await composer.press('Enter')
      await answers.first().waitFor()
      await openStudio()
      await projectLog.getByText(/已创建并保存短剧制作工程/).waitFor()
      assert.equal(await projectLog.getByText(unrelated, { exact: true }).count(), 0)
      await page.getByTitle(`《${saved.project.name}》 · 第 01 集`).waitFor()
      await page.locator('.assistant .bar').getByText(saved.project.name, { exact: true }).waitFor()
      await page.screenshot({ path: join(evidence, 'project-conversation.png') })
      await page.getByRole('button', { name: '首页', exact: true }).click()
      await projectLog.getByText(unrelated, { exact: true }).waitFor()
      await page.reload()
      await page.locator('.online').waitFor()
      await openStudio()
      await projectLog.getByText(/已创建并保存短剧制作工程/).waitFor()
      assert.equal(await projectLog.getByText(unrelated, { exact: true }).count(), 0)
      const start = stage.getByRole('button', { name: '制作占位预览', exact: true })
      await start.click()
      assert.match((await productionPrompt()).detail, /占位/)
      assert.equal((await state()).jobs.length, 0)
      await app.evaluate(() => {
        globalThis.answerProduction({ response: 0, checkboxChecked: false })
        delete globalThis.productionQuestion
      })
      await start.click()
    }
    assert.match((await productionPrompt()).detail, /占位/)
    assert.equal((await state()).jobs.length, 0)
    await app.evaluate(() => globalThis.answerProduction({ response: 1, checkboxChecked: false }))
    const task = page.getByRole('region', { name: '本集草片任务' })
    const watch = task.getByRole('button', { name: '看草片', exact: true })
    const history = page.getByRole('button', { name: '任务记录', exact: true })
    await watch.or(history).first().waitFor({ timeout: 45000 })
    if (await history.isVisible()) await history.click()
    await watch.waitFor({ timeout: 45000 })
    const latest = await state()
    const result = latest.jobs.find((job) => job.method === 'produce' && job.phase === 'ready')
    assert(result?.media)
    assert.deepEqual(result.conversation, createOnly ? { thread: origin.thread, after: origin.id }
      : { thread: origin.thread, after: origin.id, attached: true })
    assert.deepEqual(latest.project, saved.project)
    assert.equal(latest.revision, 1)
    const output = latest.assets.find((asset) => asset.id === result.media)
    const path = join(evidence, 'rough.mp4')
    fs.copyFileSync(join(f.dir, '.taichu-studios/videopack/media', output.sha + '.' + output.ext), path)
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', path, '-f', 'null', '-'])
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', path], { encoding: 'utf8' }))
    assert.deepEqual(probe.streams.map((stream) => stream.codec_type), ['video', 'audio'])
    await watch.click()
    await page.locator('.dd-stage video').first().waitFor()
    await page.screenshot({ path: join(evidence, 'rough.png') })
    if (!live) {
      const home = page.getByRole('button', { name: '首页', exact: true })
      const top = page.locator('.studioSurface .vp-top:visible')
      const savedProject = (title) => page.locator('aside .workspaceItem').getByText(title, { exact: true })
      const log = page.getByRole('log', { name: '对话记录' })
      await home.click()
      if (createOnly) await page.getByRole('button', { name: '新对话', exact: true }).click()
      await composer.fill(existingProject)
      await composer.press('Enter')
      await confirmBrief()
      await review.getByText(new RegExp(secondName)).waitFor()
      const snapshot = async () => (await request(f.dir, { op: 'open' })).snapshot
      assert.equal((await snapshot()).studios.find((p) => p.id === 'videopack').projects?.length ?? 0, 0)
      assert.deepEqual(await state(), latest)
      await review.getByRole('button', { name: '确认创建' }).click()
      await top.getByText(secondName, { exact: true }).waitFor()
      await log.getByText(existingProject, { exact: true }).waitFor()
      assert.equal(await log.getByText(creationBrief, { exact: true }).count(), 0)
      const current = await snapshot()
      const [projectId] = current.studios.find((p) => p.id === 'videopack').projects
      assert.equal(Object.keys(f.manifest().studioThreads).length, 2)
      assert.notEqual(f.manifest().studioThreads.videopack, f.manifest().studioThreads['videopack/' + projectId])
      const scopedState = () => f.cli('studio', f.dir, 'videopack', '{"method":"state"}', '--project', projectId)
      const second = await scopedState()
      assert.equal(second.project.name, secondName)
      assert.equal(second.project.idea, existingProject)
      assert.equal(second.revision, 1)
      assert.equal(second.jobs.length, 0)
      assert.equal(second.assets.length, 0)
      assert.deepEqual(await state(), latest)
      const primary = selection(current, 'videopack', latest.revision)
      const extra = selection(current, 'videopack', second.revision, projectId)
      const edited = structuredClone(second.project)
      edited.episodes[0].shots[0].action = '企鹅老板举起保温杯。'
      const command = randomUUID()
      const edit = { method: 'save', args: edited, command }
      const restarted = await studioCall(current, primary, {
        method: 'produce',
        command: randomUUID(),
        args: { episode: latest.project.episodes[0].id, existingDraft: true, picture: 'assets' },
      })
      assert(restarted.job)
      const background = (await state()).jobs.find((job) => job.id === restarted.job)
      assert(['queued', 'running', 'checking'].includes(background.phase))
      assert.equal((await studioCall(current, extra, edit)).error, undefined)
      assert.equal((await scopedState()).project.episodes[0].shots[0].action, edited.episodes[0].shots[0].action)
      await assert.rejects(studioCall(current, primary, edit), /ID_MISMATCH/)
      assert.equal((await studioCall(current, extra, edit)).replayed, true)
      const undo = await studioCall(current, { ...extra, base: 2 }, { method: 'undo', command: randomUUID() })
      assert.equal(undo.error, undefined)
      assert.deepEqual((await scopedState()).project, second.project)
      assert.deepEqual((await state()).project, latest.project)
      await savedProject(saved.project.name).click()
      await top.getByText(saved.project.name, { exact: true }).waitFor()
      await log.getByText(creationBrief, { exact: true }).waitFor()
      assert.equal(await log.getByText(existingProject, { exact: true }).count(), 0)
      await savedProject(secondName).click()
      await top.getByText(secondName, { exact: true }).waitFor()
      await log.getByText(existingProject, { exact: true }).waitFor()
      assert.equal(await log.locator('.studioTaskCard').count(), 0)
      await page.screenshot({ path: join(evidence, 'two-projects.png') })
      for (let i = 0; i < 70 && !(await state()).jobs.some((j) => j.id === restarted.job && j.phase === 'ready'); i++)
        await new Promise((resolve) => setTimeout(resolve, 125))
      assert.equal((await state()).jobs.find((j) => j.id === restarted.job).phase, 'ready')
      core.child.kill()
      await core.exit
      core = f.core(f.dir, '', 'dist/core/main.js')
      await core.ready
      await page.reload()
      await page.locator('.online').waitFor()
      const link = savedProject(secondName)
      if (!(await link.isVisible())) await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
      await link.click()
      await top.getByText(secondName, { exact: true }).waitFor()
      await log.getByText(existingProject, { exact: true }).waitFor()
      const after = await snapshot()
      assert.deepEqual(after.studios.find((p) => p.id === 'videopack').projects, [projectId])
      assert.equal((await studioCall(after, selection(after, 'videopack', 1, projectId), edit)).replayed, true)
      assert.deepEqual((await scopedState()).project, second.project)
      assert.equal((await scopedState()).jobs.length, 0)
      assert.deepEqual((await state()).project, latest.project)
      assert((await state()).jobs.some((j) => j.id === restarted.job && j.phase === 'ready'))
      assert.deepEqual(prompts, [
        '普通对话', 'unknown_create', 'video_create', '分镜', 'video_create', '分镜',
        ...(createOnly ? ['普通对话'] : []), 'video_create', '分镜',
      ])
    }
    fs.writeFileSync(join(evidence, 'result.json'), JSON.stringify({ live, modelId, prompts, probe, origin: origin.id, result: result.id }, null, 2) + '\n')
  } catch (error) {
    const page = await app.firstWindow()
    console.log('失败现场', (await page.locator('body').innerText()).slice(-2500), prompts)
    await page.screenshot({ path: join(evidence, 'failed.png') }).catch(() => {})
    throw error
  } finally {
    await app.evaluate(({ dialog }) => {
      globalThis.answerProduction?.({ response: 0, checkboxChecked: false })
      dialog.showMessageBoxSync = () => 1
    }).catch(() => {})
    await app.close()
  }
})
