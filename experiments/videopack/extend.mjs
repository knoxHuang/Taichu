// Use the last frame of a previously verified take. Keep the original project unchanged.
import { control } from './control.mjs'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const dir = mkdtempSync('/tmp/taichu-continuation-')
console.log(dir)
const copy = join(dir, 'cut')
cpSync(resolve(process.argv[2]), copy, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
await control(copy, async ({ read, task, call }) => {
  const original = await read()
  const p = structuredClone(original.project)
  const e = p.episodes[0],
    s = e.shots[1]
  assert.equal(e.shots.length, 2)
  assert.equal(s.frames, 50)
  assert(!s.locked)
  await call('deliver', { id: s.media }, join(dir, 'input.mp4'))
  const file = join(dir, 'last.png')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    join(dir, 'input.mp4'),
    '-vf',
    'select=eq(n\\,48)',
    '-frames:v',
    '1',
    file,
  ])
  const frame = await task('import', {}, file)
  s.reference = frame.media
  s.note.referenceVersion = frame.media
  s.start = '鲸尾紧贴海面'
  s.movement = '固定机位'
  s.action = '鲸尾迅速完全没入海面，随后只剩空旷平静的海面。'
  s.prompt =
    'Continuous static wildlife shot. The last dark edge of the tail slips straight down, fully disappearing beneath the surface immediately. Only empty blue ocean remains with small ripples, soft foam dissipating and distant mountains. Locked camera.'
  s.end = '只有海浪，鲸鱼完全在水下'
  s.note.props = ''
  s.note.costume = ''
  await call('save', p)
  const j = await task('generate', {
    episode: e.id,
    shot: s.id,
    reference: 'shot',
    seed: 741402,
    steps: 16,
    width: 448,
    length: 25,
  })
  assert.equal((await read()).project.episodes[0].shots[1].media, s.media)
  await call('deliver', { id: j.media }, join(dir, 'extra.mp4'))
  writeFileSync(join(dir, 'take.json'), JSON.stringify(j, null, 2))
})
