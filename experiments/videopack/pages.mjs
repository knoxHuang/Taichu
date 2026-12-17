// Exercise the persistent director panel in the built desktop on an isolated copy.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { observe } from './observe.mjs'
import { control } from './control.mjs'
const [input, mode = 'pages', request] = process.argv.slice(2)
const root = mkdtempSync('/tmp/taichu-tabs-')
console.log(root)
const dir = join(root, 'cut')
cpSync(resolve(input), dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
if (['memory', 'criteria', 'library-flow', 'assessment'].includes(mode)) {
  delete process.env.TAICHU_VIDEO_TRACE
  process.env.TAICHU_PI_DIR = 'disabled'
  delete process.env.TAICHU_PI_PORT
} else if (!['vision', 'workflow'].includes(mode)) {
  process.env.TAICHU_VIDEO_TRACE = join(root, 'trace.jsonl')
  await observe(join(root, 'received.jsonl'))
}
let result
await control(dir, async ({ read, call, task }) => {
  if (mode === 'assessment') {
    const p = (await read()).project
    assert.equal(p.name, '走廊来信')
    await task('render', {
      episode: p.episodes[0].id,
      draft: false,
      burn: false,
      fit: 'cover',
      review: true,
    })
  }
  const initial = mode === 'library-flow' ? await read() : undefined
  if (initial) {
    assert.equal(initial.project.name, '逆着人流')
    const p = structuredClone(initial.project)
    p.cast[0].look = '改稿测试 · 保持绿衣'
    p.memory = {
      chapters: [{ name: '一', text: '站台' }],
      identities: [],
      continuity: [
        { episode: p.episodes[0].id, chapters: [1], time: '晚上', revealed: '告别', state: '站台' },
      ],
    }
    await call('save', p)
  }
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const capture = async (name) => {
    await sleep(300)
    await page.screenshot({ path: join(root, name + '.png'), scale: 'css' })
  }
  const click = (name, area = page) => area.getByRole('button', { name, exact: true }).click()
  const nav = (name) => click(name, page.locator('.vp-top'))
  const input = page.getByLabel('导演消息')
  const errors = []
  const size = async (w, h) => {
    await app.evaluate(
      ({ BrowserWindow }, sz) => BrowserWindow.getAllWindows()[0].setSize(...sz),
      [w, h],
    )
    await sleep(420)
  }
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBox = async (_, o) => ({
        response: o.buttons?.includes('批准本次范围') ? 1 : 0,
        checkboxChecked: false,
      })
    })
    await page.locator('.online').waitFor()
    await click('短剧制作')
    await input.waitFor()
    if (mode === 'whale' && (await read()).revision === 1) {
      const initial = (await read()).jobs.find(
        (j) => j.method === 'produce' && j.phase === 'ready' && j.output.final,
      )
      assert(initial)
      await page.locator('.dd-stage video').waitFor()
      await capture('reopen')
      await click('采用此版')
      for (let k = 0; k < 80 && (await read()).revision === 1; k++) await sleep(100)
      assert.deepEqual((await read()).project, initial.output.candidate)
      console.log('recovered stored Wan candidate in desktop', initial.id)
    }
    const send = async (view, text) => {
      await nav(view)
      const before = await read()
      await input.fill(text)
      await click('发送给导演')
      let job, detail
      for (let i = 0; i < 2200; i++) {
        const now = await read()
        job = now.jobs.find(
          (j) => j.method === 'produce' && !before.jobs.some((b) => b.id === j.id),
        )
        if (job && job.detail !== detail) {
          detail = job.detail
          console.log(view, job.phase, detail)
        }
        if (job && ['ready', 'failed', 'cancelled', 'unknown'].includes(job.phase)) break
        await sleep(400)
      }
      assert(job)
      writeFileSync(join(root, view + '.json'), JSON.stringify(job, null, 2))
      assert.deepEqual((await read()).project, before.project)
      await capture(view + '-result')
      assert.equal(job.recipe.request.page, view)
      assert.equal(job.phase, 'ready', job.detail)
      console.log(job.output.plan)
      return job
    }
    async function accept(j) {
      await click('采用此版', page.locator('.dd-exchange').last())
      for (let k = 0; k < 70 && (await read()).revision === j.base; k++) await sleep(100)
      assert.deepEqual((await read()).project, j.output.candidate)
    }
    if (mode === 'assessment') {
      await size(1280, 860)
      const saved = await read()
      assert.equal(saved.project.name, '走廊来信')
      await nav('设定')
      const first = page.locator('.vp-gallery .vp-criteria').first()
      await first.locator('summary').first().click()
      await first.locator('.vp-samples img').first().waitFor()
      assert.equal(await first.locator('.vp-samples img').count(), 2)
      assert.equal(
        await first.locator('.vp-samples button:disabled').filter({ hasText: '使用此图' }).count(),
        1,
      )
      await capture('styles')
      await nav('审片')
      const review = page.locator('.vp-review')
      const video = review.locator('video').first()
      await video.waitFor()
      await video.evaluate((v) => {
        v.pause()
        v.currentTime = 1.64
      })
      await sleep(440)
      const before = await review.locator('output.vp-mono').textContent()
      assert.equal(before, '00:01:16')
      const version = review.getByLabel('回放版本')
      await version.selectOption({ index: 1 })
      await review.getByText(before, { exact: true }).waitFor()
      await version.selectOption({ index: 0 })
      await review.getByText(before, { exact: true }).waitFor()
      await review.getByText(/选片记录 ·/).click()
      await review.getByLabel('创作者自报用时').selectOption('导演辅助')
      await review.getByLabel('主动操作秒数').fill('12')
      await review.getByLabel('等待秒数').fill('9')
      await review.getByLabel('选片理由').fill('自动化验收测试，非用户意见')
      await click('选定', review)
      await review.getByText('选片记录 · 选定', { exact: true }).waitFor()
      await capture('ballot')
      const updated = await read()
      assert.deepEqual(updated.project, saved.project)
      const votes = updated.jobs.filter((j) => j.method === 'evaluateTake' && j.output.session)
      assert.equal(votes.length, 2)
      assert.deepEqual(votes[0].output.session, {
        mode: '导演辅助',
        activeMs: 12000,
        waitingMs: 9000,
      })
      assert.notEqual(votes[0].target, votes[1].target)
      assert.equal(votes[0].output.criteria, votes[1].output.criteria)
      await nav('分镜')
      await page
        .locator('.vp-inspector')
        .getByText(/道具与状态 ·/)
        .click()
      await capture('facts')
      assert.deepEqual(errors, [])
      console.log('styles, ballot, continuity OK')
    } else if (mode === 'library-flow') {
      const canvas = page.locator('.dd-canvas')
      const saved = initial.versions.find((v) => v.current)
      const first = initial.project.episodes[0]
      await page.evaluate(() => {
        window.confirm = (message) => message.startsWith('只恢复「方宁」的共享设定')
      })
      await page.getByTitle('版本记录', { exact: true }).click()
      await page.getByLabel('保存版本').selectOption(String(saved.id))
      await click('只恢复角色 · ' + initial.project.cast[0].name)
      async function committed(revision) {
        for (let n = 0; n < 60; n++) {
          const current = await read()
          if (current.revision === revision) return current
          await sleep(100)
        }
        throw Error('save did not arrive')
      }
      const restored = await committed(initial.revision + 2)
      assert.deepEqual(restored.project.cast, initial.project.cast)
      assert(restored.project.memory)
      await nav('导演台')
      await click('清单', canvas)
      await canvas.getByText(/编辑本集记忆/).click()
      await page.getByLabel('集末状态').fill('夜间，列车离开月台')
      await click('保存后重排')
      assert.equal(
        (await committed(restored.revision + 1)).project.memory.continuity[0].state,
        '夜间，列车离开月台',
      )
      await click('资产', canvas)
      const candidates = restored.assets.filter(
        (x) => !x.internal && ['video', 'image'].includes(x.kind),
      )
      assert(candidates.length >= 2)
      const list = canvas.locator('.vp-asset button[aria-pressed]')
      await list.nth(1).click()
      await list.nth(0).click()
      await click('追加到本集末尾')
      await page.getByTitle('保存工程', { exact: true }).click()
      const next = await committed(restored.revision + 2)
      await page.locator('.vp-message').filter({ hasText: '已保存' }).waitFor()
      await page.getByTitle('保存工程', { exact: true }).evaluate((button) => {
        if (!button.disabled) throw Error('draft still open')
      })
      await sleep(250)
      const shots = next.project.episodes[0].shots
      assert.deepEqual(shots.slice(0, first.shots.length), first.shots)
      assert.deepEqual(
        shots.slice(-2).map((s) => s.media),
        [candidates[1].id, candidates[0].id],
      )
      assert.deepEqual(errors, [])
      console.log('standalone setting, continuity, reverse batch OK')
    } else if (mode === 'workflow') {
      // Known wrong-person example. All operations are confined to the disposable copy.
      const prior = await read()
      const ep = prior.project.episodes[0]
      assert.equal(ep.shots.length, 6)
      assert.equal(prior.project.name, '逆着人流')
      await size(1440, 920)
      await nav('导演台')
      await click('选中第 3 镜')
      await nav('分镜')
      await page.getByText('绘本调度 · 人物、动作与道具', { exact: true }).click()
      await page.getByLabel('方宁的动作').selectOption('wave')
      await page.getByLabel('许岚的动作').selectOption('look')
      await capture('blocking')
      await nav('导演台')
      const canvas = page.locator('.dd-canvas')
      await click('清单', canvas)
      await click('保存后重排')
      await page.getByRole('button', { name: '制作所选候选' }).waitFor()
      const saved = await read()
      assert.equal(saved.revision, prior.revision + 1)
      assert.equal(saved.project.episodes[0].shots[2].blocking.roles.length, 2)
      await page.getByLabel('第3镜画面', { exact: true }).check()
      await page
        .getByLabel('改稿对照版')
        .selectOption(String(prior.versions.find((v) => v.current).id))
      await canvas.locator('.vf-impact summary').click()
      await capture('work')
      await size(775, 710)
      assert(
        await canvas.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 2 &&
            el.querySelector('.vf').scrollWidth <= el.querySelector('.vf').clientWidth + 2,
        ),
      )
      await capture('small')
      await size(1440, 920)
      await click('制作所选候选')
      let job
      for (let i = 0; i < 900; i++) {
        job = (await read()).jobs.find((j) => j.method === 'produce' && j.base === saved.revision)
        if (job && ['ready', 'failed', 'cancelled'].includes(job.phase)) break
        await sleep(200)
      }
      assert.equal(job?.phase, 'ready', job?.detail)
      assert.equal(job.output.plan.op, 'work')
      assert(job.output.final)
      const candidate = job.output.candidate.episodes[0]
      assert.deepEqual((await read()).project, saved.project)
      assert.deepEqual(candidate.sounds, ep.sounds)
      for (const [i, item] of ep.shots.entries()) {
        if (i !== 2) assert.deepEqual(candidate.shots[i], item)
        else assert.notEqual(candidate.shots[i].media, item.media)
      }
      const animate = (await read()).jobs.filter(
        (j) => j.parent === job.id && j.method === 'animate',
      )
      assert.equal(animate.length, 1)
      assert.deepEqual(
        animate[0].output.actors.map((a) => [a.name, a.gesture]),
        [
          ['方宁', 'wave'],
          ['许岚', 'look'],
        ],
      )
      await accept(job)
      await call('deliver', { id: job.output.final }, join(root, 'film.mp4'))
      await nav('审片')
      const player = page.locator('.vp-player video')
      await player.evaluate((v) => {
        v.pause()
        v.currentTime = 12.5
      })
      await sleep(600)
      await page.getByText(/逐帧意见 ·/).click()
      const message = '让女儿的回应慢半拍。'
      await page.getByLabel('本帧审片意见').fill(message)
      await click('标为待改')
      await page.getByRole('button', { name: '带到导演对话' }).waitFor()
      const note = (await read()).jobs.find((j) => j.method === 'markFrame')
      assert.equal(note.output.shot, ep.shots[2].id)
      assert.equal(note.output.media, job.output.final)
      await capture('notes')
      await click('带到导演对话')
      assert.equal(await input.inputValue(), message)
      assert.equal(await page.getByLabel('导演目标').inputValue(), ep.shots[2].id)
      assert.deepEqual(errors, [])
      console.log('replacement', job.output.final, 'mark', note.output.frame)
    } else if (mode === 'criteria') {
      await size(1440, 940)
      const prior = await read()
      await nav('导演台')
      const canvas = page.locator('.dd-canvas')
      await click('审片', canvas)
      assert.match(await canvas.innerText(), /盲读/)
      await canvas.getByText('逐项证据与人工评审', { exact: true }).first().click()
      await capture('facts')
      await nav('分镜')
      const section = page.locator('.vp-criteria')
      await section.locator('summary').click()
      const field = section.getByLabel('必须看见')
      await field.fill('人物必须抱着书')
      await section.getByLabel('表现要求').fill('脚步放慢')
      await section.getByLabel('审美偏好').fill('暖色纸张')
      await capture('criteria')
      await page.getByTitle('保存工程', { exact: true }).click()
      for (let n = 0; n < 70 && (await read()).revision === prior.revision; n++) await sleep(100)
      const saved = await read()
      const expected = structuredClone(prior.project)
      expected.episodes[0].shots[0].acceptance = {
        required: '人物必须抱着书',
        performance: '脚步放慢',
        preference: '暖色纸张',
      }
      assert.deepEqual(saved.project, expected)
      assert.equal(saved.jobs.length, prior.jobs.length)
      await page.getByText('未保存', { exact: true }).waitFor({ state: 'hidden' })
      await nav('导演台')
      assert.deepEqual(errors, [])
    } else if (mode === 'memory') {
      const before = await read()
      await size(1440, 940)
      await nav('导演台')
      const canvas = page.locator('.dd-canvas')
      await click('剧本', canvas)
      await canvas.getByText('导演记忆 · 本集场记').click()
      const ledger = canvas.locator('details').first()
      assert.equal(await ledger.locator('.dd-result').count(), 6)
      const rows = await ledger.locator('.dd-result').allInnerTexts()
      assert(rows.every((row) => row.includes('场记 · 林青 · 金衣 · 扎发')))
      assert.deepEqual(
        rows.map((row) => row.includes('信（已拆）')),
        [false, false, false, true, true, true],
      )
      await capture('memory')
      await ledger.locator('.dd-result').last().scrollIntoViewIfNeeded()
      await capture('continuity')
      await click('审片', canvas)
      assert.match(await canvas.innerText(), /盲读 ·/)
      assert.match(await canvas.innerText(), /混音转写 ·/)
      await capture('review')
      await canvas.getByRole('button', { name: '定位这一镜' }).nth(3).click()
      await canvas.locator('video').waitFor()
      await capture('position')
      assert.deepEqual((await read()).project, before.project)
    } else if (mode === 'pages' || mode === 'layout') {
      await input.fill('保留这份导演草稿')
      const tabs = ['导演台', '剧本', '设定', '分镜', '助手', '审片']
      for (const [w, h] of [
        [1440, 900],
        [1024, 720],
        [775, 590],
      ]) {
        await size(w, h)
        for (const name of tabs) {
          await nav(name)
          await capture(w + '-' + name)
          const chat = await page.locator('.dd-chat').boundingBox()
          const left = await page
            .locator(name === '导演台' ? '.dd-canvas' : '.dd-workspace')
            .boundingBox()
          assert(
            chat.width >= 230 && chat.x >= left.x + left.width - 1 && chat.x + chat.width <= w + 1,
          )
          assert.equal(await input.inputValue(), '保留这份导演草稿')
          const overflow = await page
            .locator(
              '.dd,.dd-chat,.dd-tools,.dd-input,.vp-work,.vp-form,.vp-inspector,.vp-monitor,.vp-review',
            )
            .evaluateAll((nodes) =>
              nodes
                .filter((n) => n.clientWidth && n.scrollWidth - n.clientWidth > 2)
                .map((n) => [n.className, n.clientWidth, n.scrollWidth]),
            )
          console.log(name, w, overflow)
          if (overflow.length) errors.push([name, w, overflow])
        }
      }
      await click('收起导演对话')
      await nav('分镜')
      await click('展开导演对话')
      assert.equal(await input.inputValue(), '保留这份导演草稿')
      await size(1330, 830)
      if (mode === 'pages') {
        const original = (await read()).project
        let job = await send('剧本', '把剧名改成《海上来信》，保留原分镜。')
        const expected = structuredClone(original)
        expected.name = '海上来信'
        assert.deepEqual(job.output.candidate, expected)
        await accept(job)
        job = await send('设定', '把统一风格改为「暖色水彩」，保留所有镜头。')
        expected.style = '暖色水彩'
        assert.deepEqual(job.output.candidate, expected)
        await accept(job)
        await nav('分镜')
        await page.locator('.vp-list .vp-row').nth(1).click()
        job = await send('分镜', '把这镜的景别改成特写。')
        expected.episodes[0].shots[1].framing = '特写'
        assert.deepEqual(job.output.candidate, expected)
        await accept(job)
        job = await send('助手', '只分析当前镜头的画面动作，不要改动。')
        assert.equal(job.output.phase, 'question')
        assert(job.output.trace.some((t) => t.action === 'inspect_cut'))
        assert.deepEqual((await read()).project, expected)
        job = await send('审片', '合成整集成片并检查当前版本。')
        assert.equal(job.output.plan.op, 'screen')
        assert(job.output.final)
        await click('看成片', page.locator('.dd-exchange').last())
        await page.locator('.dd-stage video').waitFor()
        await capture('playback')
      }
      assert.deepEqual(errors, [])
    } else if (mode === 'finish') {
      const prior = await read()
      const ep = prior.project.episodes[0]
      const s = ep.shots[1]
      await nav('分镜')
      await page.locator('.vp-list .vp-row').nth(1).click()
      await click('生成', page.locator('.vp-inspector'))
      await click('核对尾帧并续接')
      const joined = page
        .locator('.vp-inspector .vp-take')
        .filter({ hasText: /· 尾帧续接/ })
        .first()
      await joined.waitFor({ timeout: 30000 })
      const take = (await read()).jobs.find((j) => j.method === 'joinTake' && j.phase === 'ready')
      assert.equal(take.output.joined, 73)
      assert.deepEqual((await read()).project, prior.project)
      await capture('join')
      await click('采用', joined)
      for (let i = 0; i < 80 && (await read()).revision === prior.revision; i++) await sleep(100)
      const applied = (await read()).project
      const expected = structuredClone(prior.project)
      Object.assign(expected.episodes[0].shots[1], {
        media: take.media,
        take: take.id,
        fit: 'stretch',
      })
      assert.deepEqual(applied, expected)
      const job = await send('审片', request)
      assert.equal(job.output.plan.op, 'output')
      assert.equal(job.output.plan.grade, 'cool')
      expected.grade = 'cool'
      assert.deepEqual(job.output.candidate, expected)
      await accept(job)
      await call('deliver', { id: job.media }, join(root, 'film.mp4'))
      await call('deliver', { id: job.sidecar }, join(root, 'film.srt'))
      await click('看成片', page.locator('.dd-exchange').last())
      await page.locator('.dd-stage video').waitFor()
      await click('播放整集')
      await sleep(600)
      await capture('finished')
    } else {
      if (mode === 'novel')
        await page.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
      await nav('审片')
      await click('制作选项')
      await page.getByLabel('审片模型').selectOption('local')
      if (mode !== 'check') await page.getByLabel(/允许审片后/).check()
      await capture('delegation')
      const before = await read()
      const job = await send('审片', request)
      assert.equal(job.output.plan.op, 'screen')
      assert(job.output.audits[0].samples.length)
      const r = job.output
      if (mode === 'vision') {
        const first = r.audits[0]
        const state = await read()
        const observation = state.jobs.find((x) => x.id === first.job)
        const original = before.jobs.find(
          (x) => x.method === 'produce' && x.adoptedRevision && x.output?.final,
        )
        assert.equal(original.output.final, first.media)
        assert.equal(observation.phase, 'ready')
        assert.equal(observation.recipe.request.vision, r.vision)
        assert(observation.provider.startsWith(r.vision + ' + '))
        assert.deepEqual(
          first.samples.map((x) => x.frames),
          original.output.audits.at(-1).samples.map((x) => x.frames),
        )
        assert.deepEqual(state.project, before.project)
        assert(r.audits.length <= 2)
        console.log(r.vision, observation.ended - observation.started, first.media)
        console.log(r.decisions)
        if (r.previous) await call('deliver', { id: r.previous }, join(root, 'before.mp4'))
      } else if (mode !== 'check') {
        assert.equal(r.audits.length, 2)
        assert.notEqual(r.previous, r.final)
        assert.equal(r.repairs.length, 1)
        assert(r.trace.some((t) => t.action === 'review_decision'))
        await call('deliver', { id: r.previous }, join(root, 'before.mp4'))
        await click('返工前', page.locator('.dd-exchange').last())
        await page.locator('.dd-stage video').waitFor()
        await capture('before')
        await click('返工后')
        await capture('after')
        if (mode === 'whale') {
          const expected = structuredClone(before.project),
            s = expected.episodes[0].shots[0]
          assert.equal(s.line, '回家了')
          s.line = ''
          s.delay = 0
          for (const k of ['voice', 'recording', 'speaker', 'caption', 'captionFrames']) delete s[k]
          assert.deepEqual(r.candidate, expected)
          assert(!r.trace.some((t) => ['generate', 'animate', 'speech'].includes(t.action)))
        }
        if (mode === 'novel') {
          assert.deepEqual(r.candidate.episodes[0], before.project.episodes[0])
          assert.equal(r.trace.filter((t) => t.action === 'animate').length, 1)
        }
        await accept(job)
        await click('撤销')
        await sleep(600)
        assert.deepEqual((await read()).project, before.project)
        await click('重做')
        await sleep(600)
        assert.deepEqual((await read()).project, r.candidate)
      }
      await call('deliver', { id: r.final }, join(root, 'film.mp4'))
      if (r.sidecar) await call('deliver', { id: r.sidecar }, join(root, 'film.srt'))
      await nav('导演台')
      await click('审片', page.locator('.dd-canvas'))
      if (mode === 'vision') {
        await page
          .locator('.dd-canvas')
          .getByText('本机视觉模型 · ' + r.vision, { exact: true })
          .waitFor()
        assert.deepEqual(errors, [])
      }
      await capture('analysis')
    }
    const state = await read()
    result = state.project
    writeFileSync(join(root, 'state.json'), JSON.stringify(state, null, 2))
  } catch (e) {
    await capture('error')
    console.error((await page.locator('body').innerText()).slice(-980))
    throw e
  } finally {
    await app.close()
  }
})
await control(dir, async ({ read }) => assert.deepEqual((await read()).project, result))
console.log('cold open OK')
