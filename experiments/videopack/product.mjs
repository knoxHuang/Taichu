// End-to-end, offline. Real Core, media, frame and sample checks. No customer workspace.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { control } from './control.mjs'
import {
  project,
  shot,
  episode,
  currentRender,
  storyChecks,
  checkCut,
  uid,
  bindMedia,
} from '../../dist/shared/video.js'
const root = mkdtempSync('/tmp/vp-product-')
console.log(root)
process.env.TAICHU_PI_DIR = 'disabled'
delete process.env.TAICHU_PI_PORT
delete process.env.TAICHU_COMFY_PORT
const dir = join(root, 'cut')
const ff = (...args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-n', ...args], { maxBuffer: 24 * 1024 ** 2 })
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const file = (id) => join(dir, '.taichu-studios/videopack/media', id)
const probe = (f) =>
  JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', f]),
  ).streams
const raw = join(root, 'arrival.mp4')
ff(
  '-f',
  'lavfi',
  '-i',
  'color=black:s=320x180:r=25:d=0.12',
  '-f',
  'lavfi',
  '-i',
  'color=yellow:s=320x180:r=25:d=1.4',
  '-filter_complex',
  '[0:v][1:v]concat=n=2:v=1:a=0',
  '-c:v',
  'libx264',
  raw,
)
const original = hash(raw)
let expected, film
await control(dir, async ({ read, call, task }) => {
  const p = project('走廊来信')
  p.idea = '她听到留言，点亮壁灯。'
  p.aspect = '16:9'
  p.resolution = 720
  const first = p.episodes[0],
    second = episode(2)
  p.episodes.push(second)
  p.cast = [
    { id: 'lin', name: '林', voice: 'Tingting', look: '绿衣短发' },
    { id: 'father', name: '父亲', voice: 'Grandpa (中文（中国大陆）)', look: '' },
  ]
  p.locations = [{ id: 'hall', name: '走廊', description: '壁灯' }]
  const [a, b, c, d] = (first.shots = [1, 2, 3, 4].map((i) => ({
    ...shot(i),
    frames: 40,
    location: 'hall',
  })))
  first.beats = ['听到留言', '点亮壁灯']
  a.action = '林听到留言'
  a.cast = ['lin']
  a.line = '回来吧。'
  a.speaker = 'father'
  b.action = '林抬头'
  b.cast = ['lin']
  c.action = '林点亮壁灯'
  c.cast = ['lin']
  d.action = '楼道空镜'
  d.frames = 25
  const state = (enter, leave, reason = '') => [{ item: '壁灯', enter, leave, reason }]
  a.continuity = state('未亮', '未亮')
  b.continuity = state('已亮', '已亮')
  c.continuity = state('未亮', '已亮')
  c.continuity[0].at = 7
  assert(storyChecks(p, first).some((x) => x.id === b.id))
  b.continuity = state('未亮', '未亮')
  assert.deepEqual(storyChecks(p, first), [])
  a.action = '林抬头'
  assert(storyChecks(p, first).some((x) => x.message.includes('听到留言')))
  a.action = '林听到留言'
  await call('save', p)
  const arrival = await task('import', {}, raw)
  Object.assign(
    d,
    bindMedia(
      (await read()).assets.find((x) => x.id === arrival.media),
      d,
    ),
  )
  await call('save', p)
  const lead = await task('inspectLead', { episode: first.id, shot: d.id })
  assert.equal(lead.output.trim, 3)
  assert.equal((await read()).project.episodes[0].shots[3].trim, 0)
  d.trim = 3
  await call('save', p)
  const clear = await task('inspectLead', { episode: first.id, shot: d.id })
  assert.equal(clear.output.trim, undefined)
  const sample = (kind, target, palette = 'daylight') =>
    task('sampleBoard', {
      episode: first.id,
      kind,
      target,
      palette,
      place: 'interior',
      coat: 'green',
      hair: 'short',
      light: 'morning',
    })
  const A = await sample('cast', 'lin'),
    B = await sample('cast', 'lin', 'indigo'),
    place = await sample('location', 'hall')
  assert.notEqual(A.media, B.media)
  assert.equal(place.output.actors.length, 0)
  assert.equal((await read()).project.cast[0].reference, undefined)
  await assert.rejects(call('evaluateTake', { job: B.id, choice: '退回', reason: '' }))
  await task('evaluateTake', { job: B.id, choice: '退回', reason: '色调太冷' })
  p.cast[0].reference = A.media
  p.locations[0].reference = place.media
  p.palette = 'daylight'
  for (const s of [a, b, c]) {
    const option = await sample('shot', s.id)
    assert.deepEqual(
      option.output.actors.map((x) => x.roleId),
      ['lin'],
    )
    s.reference = option.media
  }
  c.blocking = {
    place: 'interior',
    roles: [{ actor: 'lin', coat: 'red', gesture: 'look', prop: 'none' }],
  }
  await call('save', p)
  const press = await task('cueEffect', {
    episode: first.id,
    shot: c.id,
    frame: 7,
    sound: 'switch',
  })
  const pcm = ff('-i', file(press.media + '.wav'), '-ac', '1', '-ar', '48000', '-f', 's16le', '-')
  assert.equal(pcm.length, 40 * 1920 * 2)
  assert.equal(
    pcm.subarray(0, 7 * 1920 * 2).some((n) => n !== 0),
    false,
  )
  assert(pcm.subarray(7 * 1920 * 2, 8 * 1920 * 2).some((n) => n !== 0))
  await assert.rejects(
    call('cueEffect', { episode: first.id, shot: c.id, frame: 40, sound: 'switch' }),
  )
  first.sounds.push({
    id: uid(),
    asset: press.media,
    role: 'fx',
    anchor: c.id,
    frames: 40,
    trim: 0,
    offset: 0,
    gain: 80,
    fade: 0,
    loop: false,
  })
  await call('save', p)
  const produce = (items) =>
    task('produce', { episode: first.id, text: '只制作所选内容', mode: 'auto', work: items })
  const partial = await produce([{ shot: a.id, picture: true, voice: false }])
  assert.equal(partial.output.final, undefined)
  assert.equal((await read()).project.episodes[0].shots[0].media, undefined)
  await call('adopt', { job: partial.id })
  const saved = (await read()).project
  const final = await produce([
    { shot: b.id, picture: true, voice: false },
    { shot: c.id, picture: true, voice: false },
  ])
  const next = final.output.candidate
  assert.deepEqual(next.episodes[0].shots[0], saved.episodes[0].shots[0])
  assert.deepEqual(next.episodes[0].shots[3], saved.episodes[0].shots[3])
  assert.deepEqual(next.episodes[0].sounds, first.sounds)
  assert(!JSON.stringify(next).includes(B.media))
  assert.equal(next.episodes[0].shots[0].speaker, 'father')
  assert.equal(next.episodes[0].shots[0].voice, undefined)
  const children = (await read()).jobs.filter((j) => j.parent === final.id)
  assert.equal(children.filter((j) => j.method === 'animate').length, 2)
  assert.equal(children.find((j) => j.target === c.id).output.actors[0].coat, 'red')
  const render = children.find((j) => j.method === 'render')
  assert(!currentRender(await read(), first, render))
  await call('adopt', { job: final.id })
  const state1 = await read()
  assert(currentRender(state1, first, render))
  const revised = structuredClone(state1.project)
  revised.episodes[1].script = '第 2 集改稿。'
  await call('save', revised)
  assert(currentRender(await read(), revised.episodes[0], render))
  const take = await task('evaluateTake', {
    job: render.id,
    choice: '入围',
    reason: '自动化验收数据',
    session: { mode: '手工', activeMs: 30000, waitingMs: 1000 },
  })
  assert.equal(take.output.frames, 145)
  assert.equal(take.output.criteria, render.recipe.request.criteria)
  const changed = structuredClone(revised)
  changed.episodes[0].shots[1].caption = '回家'
  changed.episodes[0].shots[1].captionFrames = 12
  await call('save', changed)
  assert(!currentRender(await read(), changed.episodes[0], render))
  const preview = await task('context', { episode: first.id, shot: b.id, quality: 'final' })
  const clip = file(preview.media + '.mp4')
  const screens = probe(clip)
  assert.equal(preview.output.segments, 3)
  assert.equal(screens.find((x) => x.codec_type === 'video').height, 720)
  assert.equal(+screens.find((x) => x.codec_type === 'video').nb_read_frames, 120)
  assert(screens.some((x) => x.codec_type === 'audio'))
  await call('undo')
  const readback = await read()
  assert.deepEqual(readback.project, revised)
  assert.equal(
    checkCut(revised, revised.episodes[0], readback.assets, readback.jobs).filter(
      (x) => x.level === 'error',
    ).length,
    0,
  )
  film = join(root, 'film.mp4')
  await call('deliver', { id: final.output.final }, film)
  await assert.rejects(call('deliver', { id: final.output.final }, film))
  assert.equal(hash(film), final.output.final)
  // Measure a small patch at the wall light. Do not read the renderer's state to infer success.
  const light = ff(
    '-i',
    film,
    '-an',
    '-vf',
    'crop=20:20:937:162,scale=1:1,format=gray',
    '-f',
    'rawvideo',
    '-',
  )
  assert.equal(light.length, 145)
  assert(light[87] > light[86] + 80)
  assert(light[86] < 140 && light[119] > 195)
  const mix = ff('-i', film, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-')
  const level = (n) => {
    let peak = 0
    for (let i = n * 1920; i < (n + 1) * 1920; i++)
      peak = Math.max(peak, Math.abs(mix.readInt16LE(2 * i)))
    return peak
  }
  assert(level(87) > 2000 && level(86) < level(87) / 4)
  console.log('lamp luma', light[86], light[87], 'sound peak', level(86), level(87))
  assert.equal(original, hash(raw))
  expected = readback.project
  console.log('PASS boards partial batch foley lead continuity version mark context export')
})
await control(dir, async ({ read }) => assert.deepEqual((await read()).project, expected))
assert.equal(+probe(film).find((x) => x.codec_type === 'video').nb_read_frames, 145)
console.log('PASS restart and independent playback')
