// Deliberately hide Qwen speech from one isolated Core. A successful system
// recording must survive the failed sibling and be reused after a cold restart.
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { project, shot } from '../../dist/shared/video.js'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/vp-replan-')
console.log(root)
const dir = join(root, 'cut'),
  tts = process.env.TAICHU_TTS_DIR
if (!tts) throw Error('specify the local speech root')
const p = project('双句断点')
p.cast = [
  { name: '岑', id: 'q', voice: 'qwen:serena', look: '' },
  { name: '顾', id: 's', voice: 'Tingting', look: '' },
]
const e = p.episodes[0]
e.shots = p.cast.map((c, i) => ({
  ...shot(i + 1),
  frames: 125,
  line: i ? '明天见。' : '晚安。',
  speaker: c.id,
}))
let failed, kept
process.env.TAICHU_TTS_DIR = join(root, 'unavailable')
await control(dir, async ({ read, task, call }) => {
  await call('save', p)
  await assert.rejects(
    task('produce', {
      episode: e.id,
      text: '补制两句配音',
      mode: 'auto',
      work: e.shots.map((s) => ({ shot: s.id, voice: true, picture: false })),
    }),
    /Qwen3-TTS/,
  )
  const state = await read()
  failed = state.jobs.find((j) => j.method === 'produce')
  assert.equal(failed.phase, 'failed')
  assert.deepEqual(
    failed.output.queue.map((x) => x.status),
    ['失败', '已完成', '等待前置'],
  )
  kept = failed.output.candidate.episodes[0].shots[1].voice
  assert(kept)
  assert.deepEqual(state.project, p)
  console.log('held aggregate, independent step retained')
})
process.env.TAICHU_TTS_DIR = tts
await control(dir, async ({ read, task, call }) => {
  const next = await task('produce', { job: failed.id, mode: 'auto' })
  assert.equal(next.output.candidate.episodes[0].shots[1].voice, kept)
  assert(next.output.candidate.episodes[0].shots[0].voice)
  assert.equal(next.output.queue[1].status, '复用')
  const jobs = (await read()).jobs.filter((x) => x.method === 'speech')
  assert.equal(jobs.filter((x) => x.target === e.shots[1].id).length, 1)
  assert.equal(jobs.filter((x) => x.target === e.shots[0].id).length, 2)
  assert(!next.output.final)
  await call('adopt', { job: next.id })
  await assert.rejects(call('produce', { job: failed.id, mode: 'auto' }))
  console.log('PASS cold retry only missing voice, no export with missing picture')
})
