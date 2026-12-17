// Apply a reviewed selection to the sample. Verify that undo restores its exact edit decisions.
import { control } from './control.mjs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const [dir, number, key, mode = 'cut', text, style, voice] = process.argv.slice(2)
const slot = Number(number) - 1
const sha = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex')
await control(dir, async ({ read, call, task }) => {
  const state = await read()
  const p = structuredClone(state.project),
    e = p.episodes[0],
    s = e.shots[slot]
  assert(s && !s.locked)
  let job,
    versions = 1
  if (key === 'speech') {
    assert(text)
    s.line = text
    if (style) s.delivery = style
    if (voice) {
      assert(
        !p.episodes.flatMap((t) => t.shots).some((x) => x.id !== s.id && x.speaker === s.speaker),
        'Only change a voice used by one line',
      )
      p.cast.find((c) => c.id === s.speaker).voice = voice
    }
    await call('save', p)
    versions++
    job = await task('speech', { episode: e.id, shot: s.id })
    const candidate = await read()
    assert.deepEqual(candidate.project, p)
    assert.equal(candidate.jobs.length, state.jobs.length + 1)
    assert.deepEqual(candidate.jobs.slice(1), state.jobs)
    s.recording = job.id
    s.voice = job.media
  } else {
    job = state.jobs.find((x) => x.id === key)
    assert(job && job.target === s.id && job.phase === 'ready' && job.media)
    const a = state.assets.find((x) => x.id === job.media)
    assert.equal(a.kind, 'video')
    assert(['hold', 'stretch', 'cut', 'loop'].includes(mode))
    assert(mode !== 'cut' || s.frames <= a.frames)
    Object.assign(s, { take: job.id, media: a.id, fit: mode, trim: 0 })
  }
  await call('save', p)
  const taken = await read()
  assert.deepEqual(taken.project, p)
  assert.equal(
    taken.jobs.filter((j) => j.method === 'generate').length,
    state.jobs.filter((j) => j.method === 'generate').length,
  )
  const unchanged = []
  for (const [i, old] of state.project.episodes[0].shots.entries()) {
    if (i === slot) continue
    const updated = taken.project.episodes[0].shots[i]
    assert.deepEqual(updated, old)
    unchanged.push([i + 1, sha(updated)])
  }
  assert.deepEqual(taken.project.episodes[0].sounds, state.project.episodes[0].sounds)
  for (let i = 0; i < versions; i++) await call('undo')
  const undo = await read()
  assert.deepEqual(undo.project, state.project)
  for (let i = 0; i < versions; i++) await call('redo')
  const final = await read()
  assert.deepEqual(final.project, p)
  console.log(
    JSON.stringify({
      slot: slot + 1,
      job: job.id,
      cost: job.cost,
      elapsed: job.ended - job.started,
      method: job.method,
      media: job.media,
      before: sha(state.project),
      undo: sha(undo.project),
      after: sha(final.project),
      unchanged,
      revision: final.revision,
    }),
  )
})
