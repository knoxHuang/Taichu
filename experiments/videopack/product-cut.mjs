// Rebuild the four-source, seven-frame dialogue boundary case without model services.
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
import { assemble } from '../../src/core/packs/videopack/adapt.ts'
import { brief } from '../../src/core/packs/videopack/decisions.ts'
import { project, checkCut } from '../../dist/shared/video.js'
const root = mkdtempSync('/tmp/vp-sources-')
console.log(root)
const raw = join(root, 'raw')
mkdirSync(raw)
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-n', ...args])
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const clips = ['#274959', '#58274f', '#335827', '#6c5024'].map((color, i) => {
  const f = join(raw, i + '.mp4')
  const time = i < 2 ? '4.8' : '4.84'
  ff(
    '-f',
    'lavfi',
    '-i',
    'color=c=' + color + ':s=640x360:r=25:d=' + time,
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=' + (300 + 100 * i) + ':sample_rate=48000:duration=' + time,
    '-af',
    'volume=0.25',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    f,
  )
  return f
})
const voice = join(raw, 'voice.aiff')
ff('-f', 'lavfi', '-i', 'sine=frequency=903:sample_rate=48000:duration=1.08', voice)
const all = [...clips, voice],
  before = all.map(hash)
process.env.TAICHU_PI_DIR = 'disabled'
delete process.env.TAICHU_PI_PORT
const dir = join(root, 'cut')
await control(dir, async ({ read, call, task }) => {
  const p = project('四段素材'),
    e = p.episodes[0]
  p.aspect = '16:9'
  p.resolution = 720
  await call('save', p)
  for (const f of all) await task('import', {}, f)
  const state = await read()
  const order = {
    op: 'assemble',
    order: [1, 2, 3, 4],
    trim: 8,
    dialogue: [{ shot: 1, audio: 5, line: '到岸啦。', offset: 92 }],
  }
  assemble(state, e, order, p, brief.parse({ episode: e.id, mode: 'draft', text: '按顺序组片。' }))
  assert.deepEqual(
    e.shots.map((s) => s.frames),
    [112, 112, 113, 113],
  )
  assert.deepEqual(
    e.shots.map((s) => s.media),
    before.slice(0, 4),
  )
  assert.equal(e.shots[0].voice, before[4])
  assert(checkCut(p, e, state.assets, state.jobs).some((x) => x.message.includes('跨镜')))
  await call('save', p)
  const settings = { episode: e.id, burn: true, fit: 'cover', review: true }
  const draft = await task('render', { ...settings, draft: true })
  const final = await task('render', { ...settings, draft: false })
  assert.notEqual(draft.media, final.media)
  await call('deliver', { id: final.media }, join(root, 'film.mp4'))
  await call('deliver', { id: final.sidecar }, join(root, 'film.srt'))
  writeFileSync(
    join(root, 'candidate.json'),
    JSON.stringify({ output: { candidate: (await read()).project } }),
  )
  assert.deepEqual(all.map(hash), before)
  console.log('PASS external files unchanged, 4 cuts, draft + final')
})
