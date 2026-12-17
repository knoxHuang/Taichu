// Exercise host-side recovery without clicking or modifying the source workspace.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { control } from './control.mjs'
const dest = mkdtempSync('/tmp/director-interrupt-')
console.log(dest)
const dir = join(dest, 'copy')
cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
let original, paused, cancelled
await control(dir, async ({ read, call }) => {
  const state = await read()
  original = state.project
  const ep = original.episodes[0]
  assert.equal(ep.shots.length, 9)
  const req = { episode: ep.id, mode: 'auto', text: '第 8 段配乐减半，保留撞击声和雨声' }
  const id = randomUUID()
  cancelled = (await call('produce', req, undefined, id)).job
  assert.equal((await call('produce', req, undefined, id)).job, cancelled)
  await call('cancel', { id: cancelled })
  await assert.rejects(call('produce', { job: cancelled, mode: 'auto' }))
  assert.equal((await read()).jobs.filter((j) => j.command === id).length, 1)
  console.log('one job, cancelled and cannot resume', cancelled)
  const second = randomUUID()
  for (let n = 0; n < 60; n++) {
    try {
      paused = (await call('produce', req, undefined, second)).job
      break
    } catch (err) {
      if (err.message !== 'BUSY') throw err
      await sleep(100)
    }
  }
  assert(paused)
  await assert.rejects(call('produce', { job: cancelled, mode: 'auto' }), /制作目标已变化/)
  let job
  for (let i = 0; i < 1200; i++) {
    const now = await read()
    job = now.jobs.find((j) => j.id === paused)
    if (job.output?.preview || !['queued', 'running', 'checking'].includes(job.phase)) break
    await sleep(80)
  }
  assert(job.output?.preview, job.detail)
  await call('pause', { id: paused })
  const saved = await read()
  assert.equal(saved.jobs.find((j) => j.id === paused).stop, 'pause')
  assert.deepEqual(saved.project, original)
  console.log('paused after verified preview', paused, job.output.preview)
})
await control(dir, async ({ read, call, task }) => {
  const previous = (await read()).jobs.find((j) => j.id === paused)
  const resumed = await task('produce', { job: paused, mode: 'draft' })
  assert.equal(resumed.output.preview, previous.output.preview)
  assert.equal((await read()).jobs.filter((j) => j.parent === resumed.id).length, 0)
  console.log('cold resume, no duplicate render', resumed.id)
  await task('dismiss', { job: resumed.id })
  await assert.rejects(call('adopt', { job: resumed.id }))
  assert.deepEqual((await read()).project, original)
  const manual = structuredClone(original)
  manual.episodes[0].shots[7].locked = true
  await call('save', manual)
  await assert.rejects(call('produce', { job: paused, mode: 'auto' }))
  assert.deepEqual((await read()).project, manual)
  console.log('dismissed adoption and stale resume blocked, manual lock retained')
})
