// Run on the closed film/ directory from return-light.mjs. Only our disposable
// Electron window receives scripted local approvals and author decisions.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'

const root = mkdtempSync('/tmp/vp-followup-')
console.log(root)
const dir = join(root, 'cut')
cpSync(process.argv[2], dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const input = '让小满手里拿着旧照片，保留蓝色外套。'
const ff = (file, ...args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-i', file, ...args, '-'], { maxBuffer: 8 * 1024 ** 2 })
const frames = (path) =>
  ff(path, '-an', '-f', 'framemd5')
    .toString()
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
const media = (name) => join(root, name + '.mp4')
let note, original, modified, approved, movie, decision

async function desktop(part, test) {
  await control(dir, async (client) => {
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile-' + part)],
      env: { ...process.env, TAICHU_NODE: process.execPath },
    })
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.setDefaultTimeout(9000)
    const click = (name, area = page) => area.getByRole('button', { name, exact: true }).click()
    const nav = (name) => click(name, page.locator('.vp-top'))
    const snap = (name) => page.screenshot({ path: join(root, name + '.png'), scale: 'css' })
    async function until(fn) {
      for (let k = 0; k < 120; k++) {
        const x = fn(await client.read())
        if (x) return x
        await sleep(100)
      }
      throw Error('state did not change')
    }
    const at = async (n) => {
      const video = page.locator('.vp-player video')
      await video.evaluate(
        (v, t) => {
          v.pause()
          v.currentTime = t
        },
        (n + 0.25) / 25,
      )
      await page.locator('.vp-player output').getByText('00:02:07').waitFor()
    }
    try {
      await app.evaluate(({ BrowserWindow, dialog }) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setFocusable(false)
        win.setSize(1440, 920)
        dialog.showMessageBox = async (_, o) => ({
          response: o.buttons?.includes('批准本次范围') && o.detail.includes('仅本机') ? 1 : 0,
        })
      })
      await page.locator('.online').waitFor()
      await click('短剧制作')
      await page.locator('.vp-top').waitFor()
      await page.evaluate(() => {
        window.confirm = (text) => text.includes('重新定位到当前第 57 帧')
      })
      await test({ ...client, page, click, nav, snap, until, at })
      assert.deepEqual(errors, [])
    } catch (err) {
      console.error(errors, (await page.locator('body').innerText()).slice(-1300))
      await snap('failed-' + part)
      throw err
    } finally {
      await app.close()
    }
  })
}

await desktop('draft', async ({ page, click, nav, read, call, until, at, snap }) => {
  const state = await read()
  assert.equal(state.project.name, '空房子的回信')
  const e = state.project.episodes[0]
  assert.deepEqual(
    e.shots.map((s) => s.frames),
    [100, 100, 100, 100],
  )
  original = state.jobs.find(
    (j) =>
      j.method === 'render' &&
      j.media &&
      j.media === state.jobs.find((x) => x.adoptedVersion)?.output.final,
  )
  await call('deliver', { id: original.media }, media('before'))
  assert.equal(digest(media('before')), original.media)
  await nav('审片')
  await at(57)
  await page.getByText(/逐帧意见 ·/).click()
  await page.getByLabel('本帧审片意见').fill(input)
  await click('标为待改')
  note = await until((s) =>
    s.jobs.find((j) => j.method === 'markFrame' && j.output?.text === input),
  )
  assert.equal(note.output.frame, 57)
  assert.equal(note.output.anchor.offset, 57)
  assert.equal(note.output.shot, e.shots[0].id)
  await click('带到导演对话')
  assert.equal(await page.getByLabel('导演消息').inputValue(), input)
  assert.equal(await page.getByLabel('导演目标').inputValue(), e.shots[0].id)
  await page.getByText('关联逐帧意见 · 仅限原镜头').waitFor()
  await snap('note')
  await click('取消关联')
  await page.getByLabel('导演消息').fill('')
  await click('选中第 3 镜')
  await nav('分镜')
  await page.getByTitle('锁定镜头', { exact: true }).click()
  await nav('导演台')
  await click('选中第 1 镜')
  await nav('分镜')
  await page.getByLabel('画面与动作').fill('小满穿蓝色外套，手里拿着旧照片，站在壁灯下。')
  await page.getByText('逐镜验收标准', { exact: true }).click()
  await page.getByLabel('必须看见').fill('手里拿着照片')
  await page.getByText('绘本调度 · 人物、动作与道具').click()
  await page.getByLabel('小满的动作').selectOption('hold')
  await page.getByLabel('小满的道具').selectOption('photo')
  await page.getByTitle('保存工程').click()
  modified = (await until((s) => s.revision > state.revision && s)).project
  assert(modified.episodes[0].shots[2].locked)
  assert.equal(modified.episodes[0].shots[0].blocking.roles[0].prop, 'photo')
  await nav('清单')
  await page.getByText(/要求或设定变化 · 待复审 · 第 1 镜/).waitFor()
  await snap('pending')
  console.log('draft, note and lock saved', note.id)
})

await desktop('work', async ({ page, click, nav, read, call, waitJob, until, snap }) => {
  const before = await read()
  assert.deepEqual(before.project, modified)
  const e = modified.episodes[0]
  await nav('清单')
  await page.getByText(/要求或设定变化 · 待复审 · 第 1 镜/).waitFor()
  // Reject a forged association with a different shot.
  await assert.rejects(
    call('produce', {
      episode: e.id,
      text: input,
      mode: 'auto',
      note: note.id,
      work: [{ shot: e.shots[1].id, picture: true, voice: false }],
    }),
    /原意见/,
  )
  for (const retry of [false, true]) {
    await nav('清单')
    await page.getByLabel('第1镜画面', { exact: true }).check()
    await page.getByLabel('关联待改意见').selectOption(note.id)
    if (retry) await page.getByLabel('合成后本机审片').check()
    const ids = new Set((await read()).jobs.map((x) => x.id))
    await click('制作所选候选')
    const run = await until((s) => s.jobs.find((j) => j.method === 'produce' && !ids.has(j.id)))
    assert.equal(run.recipe.request.note, note.id)
    const done = await waitJob(run.id)
    assert(done.output.final)
    const state = await read()
    assert.deepEqual(state.project, modified)
    const children = state.jobs.filter((j) => j.parent === run.id && j.method === 'animate')
    assert.deepEqual(
      children.map((j) => j.target),
      [e.shots[0].id],
    )
    const candidate = done.output.candidate.episodes[0]
    assert.deepEqual(candidate.shots.slice(1), e.shots.slice(1))
    assert.deepEqual(candidate.sounds, e.sounds)
    assert.notEqual(candidate.shots[0].media, e.shots[0].media)
    const view = page.locator('.dd-exchange').last()
    if (!retry) {
      await click('拒绝', view)
      await until((s) => s.jobs.some((j) => j.method === 'dismiss' && j.target === run.id))
      await assert.rejects(call('adopt', { job: run.id }), /已拒绝/)
      assert.deepEqual((await read()).project, modified)
      console.log('rejected and original retained')
    } else {
      const samples = done.output.audits[0].samples
      assert.equal(samples.length, 4)
      assert.equal(done.output.audits[0].media, done.output.final)
      if (samples[0].modelJudgment?.verdict === '缺失' && /画框/.test(samples[0].blind))
        assert.equal(samples[0].verdict, '存疑')
      assert.match(samples[3].heard, /再见.*老朋友/)
      console.log('actual first shot', samples[0].blind, samples[0].reason)
      writeFileSync(join(root, 'audit.json'), JSON.stringify(done.output.audits))
      await click('审片', page.locator('.dd-canvas'))
      await page
        .getByText(/逐项证据与人工评审/)
        .first()
        .waitFor()
      await snap('observed')
      await click('采用此版', view)
      approved = done.output.candidate
      const saved = await until((s) => s.revision > before.revision && s)
      assert.deepEqual(saved.project, approved)
      movie = saved.jobs.find(
        (j) => j.parent === run.id && j.method === 'render' && j.media === done.output.final,
      )
      await call('deliver', { id: movie.media }, media('after'))
      await call('deliver', { id: movie.sidecar }, join(root, 'after.srt'))
      assert.equal(digest(media('after')), movie.media)
      assert.equal(digest(join(root, 'after.srt')), original.sidecar)
      assert.equal(digest(media('before')), original.media)
      const a = frames(media('before')),
        b = frames(media('after'))
      assert.equal(a.length, 400)
      assert.equal(b.length, 400)
      const changes = a.flatMap((s, i) => (s === b[i] ? [] : [i]))
      console.log(
        'frame changes',
        changes.length,
        'outside',
        changes.filter((i) => i >= 100).length,
      )
      assert(changes.length > 0 && changes.every((i) => i < 100))
      const audio = (name) => ff(media(name), '-vn', '-ar', '48000', '-f', 's16le')
      assert.deepEqual(audio('before'), audio('after'))
      const light = ff(media('after'), '-an', '-vf',
        'scale=320:180,crop=6:6:234:40,scale=1:1,format=gray', '-f', 'rawvideo')
      assert.equal(light.length, 400)
      const transitions = []
      for (let i = 1; i < light.length; i++)
        if (Math.abs(light[i] - light[i - 1]) > 55) transitions.push(i)
      assert.deepEqual(transitions, [250])
      assert(light[250] > light[249] + 60)
      console.log('lamp frame 250', light[249], light[250])
      console.log('adopted, other shots and decoded audio preserved')
    }
  }
})

await desktop('decision', async ({ page, nav, at, click, read, until, call, snap }) => {
  assert.deepEqual((await read()).project, approved)
  await nav('审片')
  await at(57)
  await page.getByText(/逐帧意见 ·/).click()
  await page.getByText(/待重新定位 · 原第 57 帧/).waitFor()
  const args = {
    episode: approved.episodes[0].id,
    render: movie.id,
    previous: null,
    note: note.id,
    decision: null,
    frame: 57,
    reason: '复核照片',
  }
  await assert.rejects(call('reviewFrame', { ...args, relocate: false }), /定位/)
  const reason = page.getByLabel('逐帧复审或决定理由')
  await reason.fill('核对第 57 帧照片与人物站位。')
  await click('记录本帧复审')
  const proof = await until((s) => s.jobs.find((j) => j.method === 'reviewFrame'))
  assert.equal(proof.output.media, movie.media)
  await page.getByRole('button', { name: '关闭意见' }).waitFor()
  await reason.fill('验收样例，作者操作由脚本模拟。')
  await click('关闭意见')
  decision = await until((s) => s.jobs.find((j) => j.method === 'decideFrame'))
  assert.equal(decision.output.evidence, proof.id)
  await page.getByText('已处理 · 关闭').waitFor()
  await page.getByText('人工复审 · 记录整集意见').click()
  await page.getByLabel('整集复审意见').fill('测试回放已逐帧检查，保留模型存疑项。')
  await click('记录已复审')
  await page.getByText('本版已人工复审').waitFor()
  assert.equal((await read()).jobs.find((j) => j.method === 'reviewCut').output.shots.length, 4)
  await snap('closed')
  const saved = await read()
  await page.getByTitle('撤销', { exact: true }).click()
  const undone = await until((s) => s.revision > saved.revision && s)
  assert.deepEqual(undone.project, modified)
  await page.getByText(/待处理 1/).waitFor()
  await page.getByTitle('重做', { exact: true }).click()
  assert.deepEqual((await until((s) => s.revision > undone.revision && s)).project, approved)
  console.log('relocation, review, decision, undo, redo OK')
})
await desktop('restart', async ({ page, nav, read }) => {
  const s = await read()
  assert.deepEqual(s.project, approved)
  assert.deepEqual(
    s.jobs.find((x) => x.id === decision.id),
    decision,
  )
  await nav('审片')
  await page.getByText('本版已人工复审').waitFor()
  await page.getByText(/逐帧意见 · .*待处理 0/).click()
  await page.getByText('已处理 · 关闭').waitFor()
  console.log('PASS reopened, decisions and original receipts intact', decision.id)
})
