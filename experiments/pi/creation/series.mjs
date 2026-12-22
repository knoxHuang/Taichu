import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { create } from '../../../src/core/packs/videopack/create.ts'
import { schema } from '../../../src/core/packs/videopack/model.ts'

const live = process.env.TAICHU_CREATION_SOL === '1'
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

if (!live) {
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
  test('真实远程模型路由并确认保存五集短剧', { timeout: 150000 }, async (t) => {
    const { _electron } = await import('playwright-core')
    const { relay } = await import('../../../src/desktop/modelService.ts')
    const { fixture } = await import('../../../tests/support.ts')
    const f = fixture(t)
    const modelId = 'codex/gpt-6.2-sol'
    const evidence = mkdtempSync(join(tmpdir(), 'taichu-office-series-'))
    console.log('证据目录', evidence)
    const connection = await relay({ provider: 'Magpie', modelId, name: 'GPT 6.2 Sol', baseUrl: 'http://127.0.0.1:3425/v1' }, 'magpie-taichu')
    t.after(connection.stop)
    Object.assign(f.env, {
      TAICHU_PI_DIR: process.env.TAICHU_PI_DIR || join(homedir(), '.taichu/local-ai/pi'),
      TAICHU_PI_PORT: String(connection.endpoint.port),
      TAICHU_PI_MODEL_ID: modelId,
      TAICHU_PI_MODEL_NAME: connection.endpoint.name,
      TAICHU_RELAY_TOKEN: connection.endpoint.relayToken,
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
      await composer.fill(brief)
      await composer.press('Enter')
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
    } catch (error) {
      const page = await app.firstWindow()
      console.log('失败现场', (await page.locator('body').innerText()).slice(-2800))
      await page.screenshot({ path: join(evidence, 'failed.png') }).catch(() => {})
      throw error
    } finally { await app.close() }
  })
}
