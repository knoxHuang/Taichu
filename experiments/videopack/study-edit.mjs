// Drive an approved local test on a copy; never adopt into the original.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { control } from './control.mjs'
import { observe } from './observe.mjs'

const root = mkdtempSync('/tmp/story-edit-')
console.log(root)
const dir = join(root, 'cut')
cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
process.env.TAICHU_VIDEO_TRACE = join(root, 'trace.jsonl')
await observe(join(root, 'received.jsonl'))
let expected
await control(dir, async ({ read, task, call }) => {
  const before = await read()
  const ep = before.project.episodes[0]
  assert.deepEqual(
    ep.shots.map((s) => s.frames),
    Array(6).fill(125),
  )
  const episode = ep.id
  const clean = await task('render', {
    episode,
    draft: false,
    burn: false,
    fit: before.project.fit ?? 'cover',
    review: true,
  })
  await call('deliver', { id: clean.media }, join(root, 'clean.mp4'))
  const req = { episode, mode: 'auto', text: '第 2 段配乐减半，保留所有音效、对白、字幕和画面。' }
  const job = await task('produce', req)
  writeFileSync(join(root, 'candidate.json'), JSON.stringify(job, null, 2))
  assert.deepEqual((await read()).project, before.project)
  expected = structuredClone(before.project)
  const music = expected.episodes[0].sounds.find((s) => s.role === 'music')
  music.levels = [{ shot: ep.shots[1].id, percent: 50 }]
  assert.deepEqual(job.output.candidate, expected)
  await call('adopt', { job: job.id })
  const after = await read()
  assert.deepEqual(after.project, expected)
  await call('deliver', { id: job.media }, join(root, 'film.mp4'))
  if (job.sidecar) await call('deliver', { id: job.sidecar }, join(root, 'film.srt'))
  writeFileSync(join(root, 'state.json'), JSON.stringify(after, null, 2))
})
await control(dir, async ({ read }) => assert.deepEqual((await read()).project, expected))
console.log('reopened exact single-shot change')
