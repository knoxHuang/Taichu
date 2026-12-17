// Real scoped screen_cut on the historical failed shot, without a model adapter.
import { control } from './control.mjs'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { project } from '../../dist/shared/video.js'
const root = mkdtempSync('/tmp/recheck-shot-')
console.log(root)
const dir = join(root, 'cut')
if (process.argv[2] === '--brief') {
  const p = project('未命名短剧')
  p.idea = readFileSync(process.argv[3], 'utf8').trim()
  p.aspect = '16:9'
  await control(dir, async ({ read, call, task }) => {
    assert.equal((await read()).revision, 0)
    await call('save', p)
    const job = await task('produce', {
      episode: p.episodes[0].id,
      text: p.idea,
      mode: 'auto',
      picture: 'local',
      voice: 'system',
      limit: 6,
      review: 'local',
      foley: true,
      rework: true,
    })
    writeFileSync(join(root, 'candidate.json'), JSON.stringify(job, null, 2))
    assert.deepEqual((await read()).project, p)
    assert.equal(job.output.plan.op, 'story')
    assert(job.media && job.sidecar)
    if (job.output.previous)
      await call('deliver', { id: job.output.previous }, join(root, 'before.mp4'))
    await call('deliver', { id: job.media }, join(root, 'film.mp4'))
    await call('deliver', { id: job.sidecar }, join(root, 'film.srt'))
    await call('adopt', { job: job.id })
    assert.deepEqual((await read()).project, job.output.candidate)
  })
  await control(dir, async ({ read }) => {
    const state = await read()
    assert.equal(state.revision, 2)
    writeFileSync(join(root, 'state.json'), JSON.stringify(state, null, 2))
  })
  console.log('cold reopen OK')
  process.exit(0)
}
cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
await control(dir, async ({ read, task, call }) => {
  const saved = await read()
  const e = saved.project.episodes[0]
  const shot = e.shots[3]
  assert.equal(e.name, '最后一班渡船')
  const j = await task('produce', {
    episode: e.id,
    mode: 'auto',
    picture: 'local',
    page: '审片',
    focus: shot.id,
    review: 'local',
    rework: true,
    text: '请合成整集，检查第 4 镜白露是否在船上向阿青挥手。如果她站在岸上，只修正她的位置，保留其他内容。',
  })
  writeFileSync(join(root, 'candidate.json'), JSON.stringify(j, null, 2))
  const after = await read()
  writeFileSync(join(root, 'state.json'), JSON.stringify(after, null, 2))
  assert.deepEqual(after.project, saved.project)
  console.log(j.output.decisions)
  assert.equal(j.output.plan.op, 'screen')
  assert.deepEqual(j.output.repairs, [shot.id])
  assert.equal(j.output.audits.length, 2)
  assert.notEqual(j.output.previous, j.output.final)
  const copy = structuredClone(saved.project)
  const next = j.output.candidate.episodes[0].shots[3]
  const original = copy.episodes[0].shots[3]
  assert.notEqual(original.media, next.media)
  original.media = next.media
  original.reference = next.reference
  original.note.referenceVersion = next.note.referenceVersion
  assert.deepEqual(j.output.candidate, copy)
  const draws = after.jobs.filter((x) => x.parent === j.id && x.method === 'animate')
  assert.equal(draws.length, 1)
  assert.equal(draws[0].output.boat, true)
  await call('deliver', { id: j.output.previous }, join(root, 'before.mp4'))
  await call('deliver', { id: j.media }, join(root, 'film.mp4'))
  await call('deliver', { id: j.sidecar }, join(root, 'film.srt'))
  await call('adopt', { job: j.id })
  assert.deepEqual((await read()).project, copy)
})
