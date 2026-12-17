// Input: the disposable root printed by product.mjs. Only write to a fresh copy.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { control } from './control.mjs'
import { currentRender, timeline, visualInputs } from '../../src/shared/video.ts'
import { criteriaHash } from '../../src/core/packs/videopack/preproduction.ts'
import { impact } from '../../src/renderer/video/impact.ts'

const source = process.argv[2]
const hash = (path) => createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const film = hash(join(source, 'film.mp4'))
const dir = fs.mkdtempSync('/tmp/vp-revision-')
console.log(dir)
fs.cpSync(join(source, 'cut'), dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
process.env.TAICHU_PI_DIR = 'disabled'
for (const k of ['PI_PORT', 'MCP_CONFIG', 'VIDEO_TRACE', 'COMFY_PORT']) delete process.env['TAICHU_' + k]
const first = (p) => p.episodes[0]
let initial, render, opinion
const file = (id) => join(dir, '.taichu-studios/videopack/media', id + '.mp4')
await control(dir, async ({ read, task }) => {
  initial = (await read()).project
  const e = first(initial)
  assert.deepEqual(e.shots.map((s) => s.frames), [40, 40, 40, 25])
  render = (await read()).jobs.find((j) => j.method === 'render' && j.media === film)
  assert(currentRender(await read(), e, render))
  opinion = await task('markFrame', {
    episode: e.id, render: render.id, frame: 57, status: '待改', text: '核对动作',
  })
  assert.equal(opinion.output.shot, e.shots[1].id)
  const unburned = await task('render', {
    episode: e.id, draft: false, burn: false, fit: 'cover', review: true,
  })
  assert.equal(unburned.recipe.request.basis, render.recipe.request.basis)
  assert.equal(unburned.recipe.request.criteria, render.recipe.request.criteria)
  assert.equal(render.output.burned, true)
  assert.equal(unburned.output.burned, false)
  assert.notEqual(unburned.media, film)
  const frames = (id) => execFileSync('ffmpeg', [
    '-v', 'error', '-i', file(id), '-an', '-f', 'framemd5', '-',
  ]).toString().split('\n').filter((l) => l && !l.startsWith('#'))
  const a = frames(film), b = frames(unburned.media)
  assert.equal(a.length, 145)
  assert.equal(b.length, 145)
  const changed = a.flatMap((f, i) => f === b[i] ? [] : [i])
  console.log('same basis and criteria, different outputs', changed.length, 'frames differ',
    'identical outside cue:', changed.every((i) => i < 40))
  // Keep the off-cue mismatch visible. Measure the actual caption region separately.
  const crop = (id) => execFileSync('ffmpeg', [
    '-v', 'error', '-i', file(id), '-an', '-vf', 'crop=480:176:400:534,extractplanes=y',
    '-f', 'rawvideo', '-',
  ], { maxBuffer: 16 * 1024 ** 2 })
  const ink = crop(film), clean = crop(unburned.media)
  const counts = a.map((_, i) => {
    let n = 0
    for (let k = i * 480 * 176; k < (i + 1) * 480 * 176; k++)
      if (Math.abs(ink[k] - clean[k]) > 60) n++
    return n
  })
  assert(counts.slice(0, 40).every((v) => v > 1000))
  assert(counts.slice(40).every((v) => v === 0))
  assert.notEqual(render.output.pictureKey, unburned.output.pictureKey)
  assert.equal(render.sidecar, unburned.sidecar)
  console.log('caption mask inside/outside', Math.min(...counts.slice(0, 40)), Math.max(...counts.slice(40)))
})

// Compare reuse eligibility. No branch means that a human has approved a film.
function eligibility(state, j, includeDependencies) {
  const p = state.project, e = first(p)
  if (!currentRender(state, e, j)) return '重新合成'
  const q = j.recipe.request
  if (q.burn !== (p.captions.enabled && p.captions.burn !== false) || q.fit !== (p.fit ?? 'cover'))
    return '其他规格'
  if (q.criteria !== criteriaHash(p, e.id)) return '重新审片'
  if (includeDependencies && e.shots.some((s, i) =>
    visualInputs(initial, first(initial).shots[i]) !== visualInputs(p, s))) return '复核设定'
  return '可供复用'
}
for (const [label, change, expected] of [
  ['标准', (p) => first(p).shots[1].acceptance = { required: '绿衣女孩把钥匙放在桌上' }, '重新审片'],
  ['字幕', (p) => first(p).shots[1].caption = '回家', '重新合成'],
  ['他集', (p) => p.episodes[1].name = '另一个故事', '可供复用'],
  ['人物', (p) => p.cast[0].look = '黄衣短发', '复核设定'],
  ['基线', () => {}, '可供复用'],
]) {
  const next = structuredClone(initial)
  change(next)
  await control(dir, async ({ call }) => { await call('save', next) })
  await control(dir, async ({ read }) => {
    const state = await read()
    assert.deepEqual(state.project, next)
    assert.deepEqual(state.jobs.find((j) => j.id === opinion.id).output, opinion.output)
    const j = state.jobs.find((j) => j.id === render.id)
    const alt = state.jobs.find((x) => x.method === 'render' && x.id !== render.id)
    if (label === '基线') assert.equal(eligibility(state, alt, true), '其他规格')
    console.log(label, 'current', currentRender(state, first(next), j),
      'two keys + options', eligibility(state, j, false), 'with refs', eligibility(state, j, true))
    assert.equal(eligibility(state, j, true), expected)
    assert.equal(hash(file(j.media)), film)
    assert.equal(hash(file(alt.media)), alt.media)
  })
}

// A single constant-gain edit. Compare intersecting timeline intervals, not encoded output bytes.
const rows = timeline(first(initial))
const track = first(initial).sounds[0]
const start = rows.find((x) => x.shot.id === track.anchor).start + track.offset
const quieter = structuredClone(initial)
first(quieter).sounds[0].gain = 25
const affected = rows.filter((r) => r.start < start + track.frames && start < r.end)
assert.deepEqual(affected.map((r) => r.index + 1), [3])
await control(dir, async ({ read, call, task }) => {
  const before = await read()
  const flagged = impact(initial, quieter, before)[0].rows.filter((r) => r.reasons.includes('声音或字幕区间变化'))
  assert.deepEqual(flagged.map((r) => r.index + 1), [3])
  await call('save', quieter)
  const mix = await task('render', {
    episode: first(initial).id, draft: false, fit: 'cover', burn: true, review: true,
  })
  const pcm = (id) => execFileSync('ffmpeg', [
    '-v', 'error', '-i', file(id), '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-',
  ])
  const a = pcm(film), b = pcm(mix.media)
  const peakDelta = rows.map((r) => {
    let peak = 0
    for (let i = r.start * 1920; i < r.end * 1920; i++)
      peak = Math.max(peak, Math.abs(a.readInt16LE(i * 2) - b.readInt16LE(i * 2)))
    return peak
  })
  console.log('current flags', flagged.length, 'intersections', affected.length, 'PCM peak deltas', peakDelta)
  assert(peakDelta[2] > 500 && [0, 1, 3].every((i) => peakDelta[i] < 20))
  await call('undo')
  assert.deepEqual((await read()).project, initial)
})

const old = rows.find((r) => r.shot.id === opinion.output.shot)
const offset = opinion.output.frame - old.start
function relocate(e) {
  const row = timeline(e).find((r) => r.shot.id === old.shot.id)
  if (!row || row.shot.trim !== old.shot.trim || row.shot.fit !== old.shot.fit ||
      row.shot.media !== old.shot.media || offset >= row.shot.frames) return null
  return row.start + offset
}
for (const [change, expected] of [
  [(a) => a[0].frames += 10, 67],
  [(a) => a.reverse(), 82],
  [(a) => a.splice(1, 1), null],
  [(a) => a[1].frames = 17, null],
  [(a) => a[1].trim++, null],
  [(a) => a[1].media = a[3].media, null],
]) {
  const e = structuredClone(first(initial))
  change(e.shots)
  assert.equal(relocate(e), expected)
}
console.log('anchor offsets: +10, reorder, delete, shorten, trim and replacement OK')

// Only a direct, field-local title request. Never merge a model-generated project wholesale.
function proposeTitle(p, value) {
  const copy = structuredClone(p)
  const s = copy.episodes.find((e) => e.id === first(initial).id)?.shots.find((s) => s.id === old.shot.id)
  if (!s || s.locked || s.title !== old.shot.title) return
  s.title = value
  return copy
}
await control(dir, async ({ read, call }) => {
  const base = await read()
  const other = structuredClone(base.project)
  other.episodes[1].name = '保留手改'
  await call('save', other)
  const latest = await read()
  const proposal = proposeTitle(latest.project, '相逢')
  assert.deepEqual((await read()).project, other)
  await assert.rejects(call('save', proposal, undefined, undefined, base.revision), /CONFLICT/)
  await call('save', proposal, undefined, undefined, latest.revision)
  const expected = structuredClone(other)
  first(expected).shots[1].title = '相逢'
  assert.deepEqual((await read()).project, expected)
  for (const edit of [(s) => s.locked = true, (s) => s.title = '手工标题']) {
    const input = structuredClone(other)
    edit(first(input).shots[1])
    assert.equal(proposeTitle(input, '相逢'), undefined)
  }
  await call('undo')
  assert.deepEqual((await read()).project, other)
  console.log('title reproposal: stale base refused, unrelated edit preserved, conflicts held, undo OK')
})
