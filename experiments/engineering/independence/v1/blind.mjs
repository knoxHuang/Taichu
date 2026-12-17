// Run inside the assembled two-pack test app. Imports only the SDK and the public pack model.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { StudioError, testHost } from 'taichu/testing'
import { episode, project, shot } from './dist/shared/video.js'
const oracle = JSON.parse(fs.readFileSync('oracle.json'))
const v = 'videopack',
  g = 'gamepack'
const h = await testHost()
const call = async (name, args) => (await h.cli('call', name, JSON.stringify(args))).result
const state = async () => [await h.read(v), await h.read(g)]
const input = (e) => e instanceof StudioError && e.code === 'ACTION_INPUT'
const bytes = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
try {
  const film = project('独立复验')
  film.episodes = oracle.episodes.map((lengths, i) => ({
    ...episode(i + 1),
    shots: lengths.map((frames, k) => ({ ...shot(k + 1), frames, locked: k === 1 })),
  }))
  await h.call(v, 'save', film)
  await h.call(g, 'save', oracle.scene)
  const [videos, games] = await Promise.all([h.checkTools(v), h.checkTools(g)])
  assert(
    videos.some((t) => t.name === 'video_short_runs') &&
      games.some((t) => t.name === 'gamepack_trials'),
  )
  const initial = await state()
  const runs = await call('video_short_runs', { episode: 2, thresholdFrames: oracle.threshold })
  assert.equal(runs.episode, film.episodes[1].id)
  assert.equal(runs.count, 3)
  assert.deepEqual(
    runs.result.map((x) => [x.startNumber, x.endNumber, x.totalFrames]),
    oracle.expected,
  )
  for (const x of runs.result) {
    assert.equal(x.startId, film.episodes[1].shots[x.startNumber - 1].id)
    assert.equal(x.endId, film.episodes[1].shots[x.endNumber - 1].id)
  }
  assert.equal((await call('video_short_runs', { episode: 3, thresholdFrames: 63 })).count, 0)
  assert.equal((await call('video_long_shots', { episode: 2, thresholdFrames: 63 })).count, 1)
  await assert.rejects(call('video_short_runs', { episode: 2, thresholdFrames: 0 }), input)
  assert.deepEqual(await state(), initial)
  console.log('independent video', runs.result)
  for (const side of ['West', 'East']) {
    const speeds = oracle.speeds
    const args = { side, speeds }
    const before = await state()
    const report = await call('gamepack_trials', args)
    assert.equal(report.side, side)
    for (const k of ['West', 'East']) {
      const speed = oracle.scene[k]
      assert.deepEqual(report.original[k], { speed, peak: oracle.peaks[speed] })
    }
    assert.deepEqual(
      report.candidates,
      speeds.map((speed) => ({
        speed,
        peak: oracle.peaks[speed],
        delta: +(oracle.peaks[speed] - oracle.peaks[oracle.scene[side]]).toFixed(2),
      })),
    )
    const duplicate = { side, speeds: [333, 420, 333] }
    await assert.rejects(call('gamepack_trials', duplicate), input)
    await assert.rejects(h.call(g, 'trialPads', duplicate), input)
    assert.deepEqual(await state(), before)
    const flags = ['--id', 'sweep-' + side, '--revision', '1']
    const task = await h.call(g, 'trialPads', args, ...flags)
    const job = await h.job(g, task.job)
    assert.equal(job.phase, 'ready', job.detail)
    const ref = { id: job.media }
    const file = join(h.home, side + '.json')
    const delivery = ['--id', 'export-' + side, '--revision', '1', '--file', file]
    await h.call(g, 'deliver', ref, ...delivery)
    assert.equal(bytes(file), ref.id)
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), report)
    assert.equal((await h.call(g, 'trialPads', args, ...flags)).job, task.job)
    assert((await h.call(g, 'checkDelivery', ref, ...delivery)).replayed)
    console.log('independent game', side, ref.id, report.candidates)
  }
  const [video, game] = await state()
  assert.deepEqual(video, initial[0])
  for (const key of ['versions', 'revision', 'project', 'canUndo', 'canRedo'])
    assert.deepEqual(game[key], initial[1][key])
  assert.equal(game.jobs.length, 2)
  assert.equal(game.assets.length, 2)
  console.log('COMPLETE independently verified both extensions')
} finally {
  await h.close()
}
