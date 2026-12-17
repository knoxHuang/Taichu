// Use a copy of the closed series. Request a real local Pi proposal, then go offline.
import { cpSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { setTimeout as wait } from 'node:timers/promises'
import { deliveryRender, storyChecks } from '../../dist/shared/video.js'
import { observe } from './observe.mjs'
import { control } from './control.mjs'

const root = mkdtempSync('/tmp/vp-tide-edit-')
console.log(root)
const dir = join(root, 'series'),
  source = process.argv[2]
cpSync(join(source, 'series'), dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
process.env.TAICHU_VIDEO_TRACE = join(root, 'trace')
await observe(join(root, 'calls'), true)
const nextTitle = '潮声有信'
let proposed, earlier, saved, revised, final
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const file = (i) => join(root, i + '.mp4')
await control(dir, async ({ read, call, task }) => {
  const before = await read(),
    p = before.project
  const e = p.episodes[2]
  assert.equal(e.name, '归来')
  assert.deepEqual(p.cast[0].aliases, '夏夏、海鸥')
  for (const ep of p.episodes) assert.deepEqual(storyChecks(p, ep), [])
  const bad = structuredClone(p)
  bad.episodes[0].shots[2].continuity[0].leave = '仍然密封'
  await call('save', bad)
  const mismatch = await read()
  const conflicts = mismatch.project.episodes.flatMap((ep) => storyChecks(mismatch.project, ep))
  assert.deepEqual(
    conflicts.map((x) => x.id),
    [e.shots[0].id],
  )
  assert.equal(before.reviewKeys[e.shots[1].id], mismatch.reviewKeys[e.shots[1].id])
  assert.notEqual(before.reviewKeys[e.shots[0].id], mismatch.reviewKeys[e.shots[0].id])
  await call('undo')
  assert.deepEqual((await read()).project, p)
  proposed = await task('produce', {
    episode: e.id,
    focus: e.shots[2].id,
    page: '导演台',
    titleOnly: true,
    mode: 'plan',
    text: '只把第 3 镜的镜名改为「' + nextTitle + '」，保留其他一切。',
  })
  assert.equal(proposed.output.plan.field, 'title')
  assert.equal(proposed.output.plan.value, nextTitle)
  assert.deepEqual((await read()).project, p)
  earlier = structuredClone(p)
  earlier.episodes[0].shots[0].title = '我在这里等你'
  earlier.episodes[0].shots[0].locked = true
  await call('save', earlier)
  await assert.rejects(call('adopt', { job: proposed.id }), /变化/)
  for (const change of [
    (s) => (s.title = '手工命名'),
    (s) => (s.locked = true),
    (s) => (s.title = nextTitle),
  ]) {
    const draft = structuredClone(earlier)
    change(draft.episodes[2].shots[2])
    await call('save', draft)
    await assert.rejects(call('produce', { repropose: proposed.id }), /手动|锁定|相同/)
    assert.deepEqual((await read()).project, draft)
    await call('undo')
  }
  console.log('isolated A/B, title conflict, lock, duplicate and stale adoption OK')
})
delete process.env.TAICHU_VIDEO_TRACE
process.env.TAICHU_PI_DIR = 'disabled'
delete process.env.TAICHU_PI_PORT
await control(dir, async ({ read, call }) => {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBox = async (_, o) => ({
        response: o.buttons?.includes('生成提案') ? 1 : 0,
      })
    })
    const hit = (name, area = page) => area.getByRole('button', { name, exact: true }).click()
    await page.locator('.online').waitFor()
    await hit('短剧制作')
    await page.getByLabel('剧集', { exact: true }).selectOption(earlier.episodes[2].id)
    await hit('导演台', page.locator('.vp-top'))
    await hit('在最新稿重提镜名')
    await page.getByRole('button', { name: '采用此版', exact: true }).last().waitFor()
    const check = await read()
    const fresh = check.jobs.find((x) => x.retryOf === proposed.id)
    assert.equal(fresh.phase, 'ready')
    assert.notEqual(fresh.command, proposed.command)
    saved = structuredClone(earlier)
    saved.episodes[2].shots[2].title = nextTitle
    assert.deepEqual(fresh.output.candidate, saved)
    assert.deepEqual(check.project, earlier)
    await page.screenshot({ path: join(root, 'rename.png') })
    await hit('采用此版', page.locator('.dd-exchange').last())
    for (let n = 0; n < 70 && (await read()).revision === check.revision; n++) await wait(100)
    assert.deepEqual((await read()).project, saved)
    await call('undo')
    assert.deepEqual((await read()).project, earlier)
    await call('redo')
    assert.deepEqual((await read()).project, saved)
    console.log('offline desktop reproposal and adoption OK', fresh.id)
  } finally {
    await app.close()
  }
})
await control(dir, async ({ read, call, task }) => {
  revised = structuredClone(saved)
  const e = revised.episodes[2],
    s = e.shots[2]
  s.blocking.roles[0].gesture = 'open'
  s.action = '小夏拆开林舟亲手递来的第二封信。'
  s.acceptance = { required: '打开信封，露出信纸' }
  await call('save', revised)
  const before = await read()
  const run = await task('produce', {
    episode: e.id,
    text: '只重做第三镜，拆开第二封信。',
    mode: 'auto',
    work: [{ shot: s.id, picture: true, voice: false }],
  })
  assert.equal(run.output.phase, 'review')
  assert.deepEqual((await read()).project, revised)
  await call('adopt', { job: run.id })
  const state = await read()
  final = state.project
  assert.deepEqual(
    state.jobs.filter((x) => x.parent === run.id && x.method === 'animate').map((x) => x.target),
    [s.id],
  )
  assert.notEqual(final.episodes[2].shots[2].media, s.media)
  assert.deepEqual(final.episodes.slice(0, 2), revised.episodes.slice(0, 2))
  assert.deepEqual(final.episodes[2].shots.slice(0, 2), e.shots.slice(0, 2))
  assert.equal(final.episodes[2].shots[2].voice, s.voice)
  assert.deepEqual(final.episodes[2].sounds, e.sounds)
  assert.equal(
    before.jobs.filter((x) => x.method === 'speech').length,
    state.jobs.filter((x) => x.method === 'speech').length,
  )
  await call('undo')
  assert.deepEqual((await read()).project, revised)
  await call('redo')
})
await control(dir, async ({ read, call }) => {
  const state = await read()
  assert.deepEqual(state.project, final)
  for (const [i, ep] of final.episodes.entries()) {
    assert.deepEqual(storyChecks(final, ep), [])
    const render = deliveryRender(state, ep)
    assert(render)
    for (const [k, ext] of [
      ['media', 'mp4'],
      ['sidecar', 'srt'],
    ]) {
      const name = i + 1 + '.' + ext
      await call('deliver', { id: render[k] }, join(root, name))
      assert.equal(digest(join(root, name)), render[k])
      if (i < 2 || ext === 'srt') assert.equal(digest(join(source, name)), render[k])
    }
  }
})
const raw = (path, args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-i', path, ...args, '-'], { maxBuffer: 5 * 1024 ** 2 })
const frames = (path) =>
  raw(path, ['-an', '-f', 'framemd5'])
    .toString()
    .split('\n')
    .filter((x) => x && !x.startsWith('#'))
const orig = join(source, '3.mp4')
const a = frames(orig),
  b = frames(file(3))
assert.equal(a.length, 300)
assert.equal(b.length, 300)
const changed = a.flatMap((x, i) => (x === b[i] ? [] : [i]))
console.log('decoded frame changes', changed.length, changed[0], changed.at(-1))
assert(changed.length && changed.every((n) => n >= 200))
const audio = ['-vn', '-ar', '48000', '-f', 's16le']
assert.deepEqual(raw(orig, audio), raw(file(3), audio))
console.log(
  'PASS three episodes, local edit, offline recovery, two original files and all audio/subtitles preserved',
)
