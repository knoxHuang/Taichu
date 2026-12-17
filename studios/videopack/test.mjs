// Run from the assembled app. Only the public test host and the package's own model are used.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { StudioError, testHost } from 'taichu/testing'
import { project, shot } from './.studio/dist/shared/video.js'

const host = await testHost()
const id = 'videopack'
const call = (method, args, ...flags) => host.call(id, method, args, ...flags)
const query = async (tool, args = {}) => (await host.cli('call', tool, JSON.stringify(args))).result
const error = (code) => (e) => e instanceof StudioError && e.code === code
try {
  const film = project('独立剪辑')
  const [episode] = film.episodes
  episode.shots = [
    { ...shot(1), frames: 15, locked: true },
    { ...shot(2), frames: 35, delay: 5, captionFrames: 25, caption: '末班车' },
  ]
  const save = () => call('save', film, '--revision', '0', '--id', 'first')
  await save()
  assert.equal((await save()).replayed, true)
  await assert.rejects(call('save', film, '--revision', '0'), error('CONFLICT'))
  const before = await host.read(id)
  await host.checkTools(id)
  const summary = await query('video_summary', { offset: 1 })
  assert.equal(summary.result.count, 2)
  assert.equal(summary.result.seconds, 2)
  assert.deepEqual(
    summary.result.shots.map((s) => [s.number, s.frames]),
    [[2, 35]],
  )
  assert.deepEqual((await query('video_episodes')).episodes, [
    { number: 1, id: episode.id, shots: 2, seconds: 2 },
  ])
  const issues = (await query('video_check')).result
  assert.deepEqual(
    issues.filter((i) => i.level === 'error').map((i) => i.id),
    episode.shots.map((s) => s.id),
  )
  await assert.rejects(query('video_summary', { episode: 0 }), error('ACTION_INPUT'))
  await assert.rejects(query('video_summary', { episode: 2 }), error('MISSING'))
  assert.deepEqual(await host.read(id), before)
  await call('save', { ...film, name: '第二稿' })
  await call('undo')
  assert.equal((await host.read(id)).project.name, film.name)
  await call('redo')
  assert.equal((await host.read(id)).project.name, '第二稿')

  const { job } = await call('render', {
    episode: episode.id,
    draft: true,
    burn: true,
    fit: 'cover',
  })
  const draft = await host.job(id, job)
  assert.equal(draft.phase, 'ready', draft.detail)
  async function deliver(media, name) {
    const file = join(host.home, name)
    await call('deliver', { id: media }, '--file', file)
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), media)
    return file
  }
  const movie = await deliver(draft.media, 'draft.mp4')
  const subtitle = await deliver(draft.sidecar, 'draft.srt')
  const probe = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=nb_read_frames,avg_frame_rate',
    '-of',
    'json',
    movie,
  ])
  const [stream] = JSON.parse(probe).streams
  assert.equal(stream.avg_frame_rate, '25/1')
  assert.equal(stream.nb_read_frames, '50')
  assert.equal(fs.readFileSync(subtitle, 'utf8'), '1\n00:00:00,800 --> 00:00:01,800\n末班车\n\n')
  console.log('VideoPack OK: history, queries, 50 frames at 25 fps, SRT 800–1800 ms, both SHA-256')
} finally {
  await host.close()
}
