// Real local director, text proposal only. Freeze the six-shot brief and inspect the actual revisions.
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
import { project } from '../../dist/shared/video.js'
const root = mkdtempSync('/tmp/vp-brief-')
console.log(root)
const dir = join(root, 'cut')
const p = project('一张车票')
p.idea =
  '一集，6个镜头，每镜5秒。剪纸短剧。穿红衣的阿宁独自到达车站，找到丢失的车票，挥手告别。全片无对白，无旁白。'
let proposal
await control(dir, async ({ read, call, task }) => {
  await call('save', p)
  const j = await task('produce', {
    mode: 'plan',
    picture: 'local',
    episode: p.episodes[0].id,
    text: p.idea,
    limit: 6,
  })
  assert.equal(j.output.phase, 'proposal')
  proposal = j.output.candidate
  assert.equal(proposal.episodes.length, 1)
  assert.deepEqual(
    proposal.episodes[0].shots.map((s) => s.frames),
    [125, 125, 125, 125, 125, 125],
  )
  assert.deepEqual((await read()).project, p)
  assert(!(await read()).jobs.some((x) => x.parent === j.id))
  console.log(
    j.output.plan,
    j.output.trace.map((t) => t.action),
  )
})
await control(dir, async ({ read, call, task }) => {
  const state = await read()
  assert.equal(state.project.idea, p.idea)
  assert.deepEqual(state.jobs[0].output.candidate, proposal)
  await call('save', proposal)
  const before = structuredClone(proposal)
  const e = before.episodes[0]
  const reply = await task('produce', {
    mode: 'plan',
    page: '导演台',
    focus: e.shots[5].id,
    episode: e.id,
    text: '只把第 6 镜的镜名改为「车窗尽头」，保留其他一切。',
  })
  assert.equal(reply.output.plan.op, 'edit')
  assert.equal(reply.output.plan.field, 'title')
  assert.equal(reply.output.plan.shot, 6)
  assert.equal(reply.output.plan.value, '车窗尽头')
  assert.deepEqual(reply.output.candidate.episodes[0].shots.slice(0, 5), e.shots.slice(0, 5))
  assert.deepEqual((await read()).project, proposal)
  console.log('PASS 750 frames, cold handoff, only shot 6')
})
