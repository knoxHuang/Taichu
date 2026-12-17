// Split an existing six-shot test film without adding story content. The last voice
// must be heard at its original frame even though it belongs to a second review batch.
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
import { splitShot, timeline, currentRender } from '../../src/shared/video.ts'
const root = mkdtempSync('/tmp/video-review-')
console.log(root)
const dir = join(root, 'cut')
cpSync(process.argv[2], dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
await control(dir, async ({ read, call, waitJob }) => {
  const state = await read()
  const p = state.project
  assert.equal(p.name, '逆着人流')
  const e = p.episodes[0]
  assert.equal(e.shots.length, 6)
  for (const index of [3, 1, 0]) splitShot(e, e.shots[index].id, 62)
  assert.equal(e.shots.length, 9)
  const oldText = e.shots[8].line
  assert.equal(oldText, '妈，我到站就打电话。')
  delete e.shots[8].voice
  delete e.shots[8].recording
  await call('save', p)
  const before = await read()
  const request = {
    text: '仅补制最后一句配音，再核对全片。',
    mode: 'auto',
    picture: 'local',
    review: 'local',
    episode: e.id,
    work: [{ shot: e.shots[8].id, voice: true, picture: false }],
  }
  const result = await call('produce', request)
  const job = await waitJob(result.job)
  const next = await read()
  assert.deepEqual(next.project, before.project)
  const children = next.jobs.filter((x) => x.parent === job.id)
  assert.equal(children.filter((x) => x.method === 'speech').length, 1)
  assert(!children.some((x) => ['animate', 'illustrate', 'generate'].includes(x.method)))
  const batches = children.filter((x) => x.method === 'observe').reverse()
  assert.deepEqual(
    batches.map((x) => x.output.length),
    [8, 1],
  )
  const samples = job.output.audits[0].samples
  assert.equal(samples.length, 9)
  for (const { shot, index, start, end } of timeline(e)) {
    const row = samples[index]
    assert.equal(row.shot, index + 1)
    assert.equal(row.frames[0], start)
    assert.equal(row.frames.at(-1), end - 1)
    assert.equal(job.output.candidate.episodes[0].shots[index].media, shot.media)
  }
  assert.equal(samples[8].frames[0], 625)
  assert.match(samples[8].heard, /打电话/)
  assert.notEqual(samples[4].verdict, '符合')
  const render = children.find((j) => j.method === 'render')
  assert(!currentRender(next, e, render))
  await call('adopt', { job: job.id })
  assert(currentRender(await read(), e, render))
  await call('undo')
  assert(!currentRender(await read(), e, render))
  await call('redo')
  assert(currentRender(await read(), e, render))
  writeFileSync(join(root, 'audit.json'), JSON.stringify(samples, null, 2))
  console.log('9 shots, 2 batches, version isolation OK')
})
