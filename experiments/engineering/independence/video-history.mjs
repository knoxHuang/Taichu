// Copied outside the checkout. Each invocation owns exactly one cold Core process.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const root = process.argv[4] ?? import.meta.dirname
const [label, release] = process.argv.slice(2)
const work = join(root, 'work')
const baseline = join(root, 'history.json')
const first = label === 'original'
const evidence = first ? { epochs: [], records: [] } : JSON.parse(fs.readFileSync(baseline))
const core = spawn(process.execPath, ['dist/core/main.js', work, ...(first ? ['--init'] : [])], {
  stdio: ['ignore', 'pipe', 'inherit'],
})
const closed = once(core, 'exit')
const cli = (op, ...args) =>
  JSON.parse(execFileSync(process.execPath, ['dist/cli.js', op, work, ...args], { timeout: 15000 }))
const call = (method, args, ...flags) =>
  cli('studio', 'videopack', JSON.stringify({ method, args }), ...flags)
const flags = (id, base) => ['--revision', String(base), '--id', id]
const state = () => call('state')
const render = (n, film) =>
  call(
    'render',
    { episode: film.episodes[0].id, draft: true, burn: true, fit: 'cover' },
    ...flags('render-' + n, n),
  )
const digest = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
async function produce(film) {
  const n = evidence.records.length + 1
  call('save', film, ...flags('save-' + n, n - 1))
  const { job } = render(n, film)
  let finished
  for (let i = 0; i < 120; i++) {
    finished = state().jobs.find((row) => row.id === job)
    if (finished.phase === 'ready') break
    await wait(80)
  }
  assert.equal(finished.phase, 'ready', finished.detail)
  const outputs = []
  for (const [ext, id] of [
    ['mp4', finished.media],
    ['srt', finished.sidecar],
  ]) {
    const file = join(root, n + '.' + ext)
    const args = [...flags('deliver-' + n + '-' + ext, n), '--file', file]
    call('deliver', { id }, ...args)
    assert.equal(digest(file), id)
    outputs.push({ file, id, args })
  }
  const frames = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-count_frames',
      '-show_entries',
      'stream=nb_read_frames',
      '-of',
      'csv=p=0',
      outputs[0].file,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(Number(frames), [50, 75, 100][n - 1])
  assert.equal(
    fs.readFileSync(outputs[1].file, 'utf8'),
    '1\n00:00:00,600 --> 00:00:01,600\n第' + n + '稿\n\n',
  )
  evidence.records.push({ n, film, job, outputs })
  evidence.state = state()
}

try {
  const [data] = await once(core.stdout, 'data', { signal: AbortSignal.timeout(10000) })
  assert.equal(JSON.parse(data).pid, core.pid)
  const opened = cli('open')
  assert.equal(opened.pid, core.pid)
  assert.deepEqual(opened.diagnostics, [])
  assert.deepEqual(
    opened.studios.map((p) => [p.id, p.ready]),
    [['videopack', true]],
  )
  if (first) evidence.workspace = opened.workspaceId
  assert.equal(opened.workspaceId, evidence.workspace)
  assert(opened.epoch && !evidence.epochs.includes(opened.epoch))
  evidence.epochs.push(opened.epoch)
  if (first) {
    const { project, shot } = await import(resolve('dist/shared/video.js'))
    const film = project('第一稿')
    film.episodes[0].shots = [
      { ...shot(1), frames: 15 },
      { ...shot(2), frames: 35, caption: '第1稿', captionFrames: 25 },
    ]
    await produce(film)
  } else {
    assert.deepEqual(state(), evidence.state)
    if (label === 'upgrade' || (label === 'update' && evidence.records.length === 2)) {
      const third = label === 'update'
      const film = structuredClone(evidence.records[0].film)
      film.name = third ? '第三稿' : '第二稿'
      Object.assign(film.episodes[0].shots[1], {
        frames: third ? 85 : 60,
        caption: third ? '第3稿' : '第2稿',
      })
      await produce(film)
    }
  }
  for (const { n, film, job, outputs } of evidence.records) {
    assert.deepEqual(call('version', n).preview, film)
    assert.equal(call('save', film, ...flags('save-' + n, n - 1)).replayed, true)
    const replay = render(n, film)
    assert.equal(replay.replayed, true)
    assert.equal(replay.job, job)
    for (const { file, id, args } of outputs) {
      const receipt = call('checkDelivery', { id }, ...args)
      assert.equal(receipt.replayed, true)
      assert.equal(receipt.media, id)
      assert.equal(digest(file), id)
      assert.equal(digest(join(work, '.taichu-studios/videopack/media', id + extname(file))), id)
    }
  }
  assert.deepEqual(
    cli('tools')
      .filter((t) => t.name.startsWith('video_'))
      .map((t) => t.name)
      .sort(),
    ['video_check', 'video_episodes', 'video_summary'],
  )
  const query = (name) => cli('call', name, '{}').result
  const summary = query('video_summary').result
  const count = evidence.records.length
  assert.equal(summary.seconds, [2, 3, 4][count - 1])
  assert.deepEqual(
    summary.shots.map((s) => s.frames),
    [15, [35, 60, 85][count - 1]],
  )
  assert.equal(summary.shots[0].exactSeconds, release === '2' ? '3/5' : undefined)
  assert.equal(query('video_episodes').episodes[0].seconds, [2, 3, 4][count - 1])
  assert.equal(query('video_check').result.filter((i) => i.level === 'error').length, 2)
  assert.deepEqual(state(), evidence.state)
  assert.equal(evidence.state.jobs.length, evidence.records.length)
  assert.equal(evidence.state.versions.length, evidence.records.length)
  fs.writeFileSync(baseline, JSON.stringify(evidence, null, 2))
  console.log(
    label,
    opened.epoch,
    summary,
    evidence.records.map((r) => r.outputs.map((o) => o.id)),
  )
} finally {
  core.kill()
  await closed
}
