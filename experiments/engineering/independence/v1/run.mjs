// Compare two real SDK distributions with the same unchanged release-2 packages.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const input = process.argv[2]
if (!input) throw Error('Supply the previous blind handoff directory (two trusted Host 2 r2 ZIPs)')
const repo = resolve(import.meta.dirname, '../../../..')
const root = fs.realpathSync(fs.mkdtempSync('/tmp/taichu-contract-'))
console.log(root)
const env = {
  HOME: root,
  PATH: process.env.PATH,
  TAICHU_PI_DIR: 'disabled',
  npm_config_offline: 'true',
  npm_config_update_notifier: 'false',
}
const get = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const put = (p, x) => fs.writeFileSync(p, JSON.stringify(x, null, 2))
const sha = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex')
function run(cwd, cmd, args, refusal) {
  const result = spawnSync(cmd, args, { env, cwd, encoding: 'utf8', timeout: 90000 })
  const log = result.stdout + result.stderr
  if (refusal)
    assert(result.status !== null && result.status !== 0 && refusal.test(log), log.slice(-1800))
  else assert.equal(result.status, 0, log.slice(-1800))
  return refusal ? log : result.stdout
}
const node = process.execPath,
  video = 'videopack',
  game = 'gamepack'
const packs = join(root, 'packs')
const entries = []
for (const [name, digest] of [
  ['VideoPack', '1e6ef40db3782d19282b070c2a57dc85d7f7a946754dea1dca917fa0f35ab088'],
  ['GamePack', 'a793ecbd1aad63b1229d1478db0244998d2ebd072ec0e64fce0762e77bee40a7'],
]) {
  const file = resolve(input, 'Taichu-' + name + '-r2.zip')
  assert.equal(sha(file), digest)
  run(root, 'unzip', ['-q', file])
  const dir = join(root, name)
  fs.cpSync(join(dir, 'packs'), packs, { recursive: true })
  entries.push(...get(join(dir, 'review.json')))
}
const kits = { 2: join(root, 'VideoPack/kit'), 3: join(root, 'current/kit') }
run(repo, node, ['scripts/studio-sdk.ts', join(root, 'current')])
for (const [major, kit] of Object.entries(kits)) {
  assert.equal(get(join(kit, 'package.json')).studioHostVersion, Number(major))
  fs.symlinkSync(join(repo, 'node_modules'), join(kit, 'node_modules'))
}
function build(label, version, review = entries, reject) {
  const list = join(root, label + '.json'),
    app = join(root, label)
  put(list, review)
  const log = run(root, node, [join(kits[version], 'scripts/team.js'), list, packs, app], reject)
  fs.writeFileSync(app + '.build.log', log)
  console.log(label, reject ? 'build rejected' : 'built')
  return app
}
function test(app, strict = false, reject) {
  const log = run(app, 'npm', strict ? ['run', 'test:saved'] : ['test'], reject)
  fs.writeFileSync(app + (strict ? '.saved.log' : '.test.log'), log)
  console.log(app.split('/').at(-1), strict ? 'saved' : 'smoke', reject ? 'rejected' : 'passed')
}
const work = join(root, 'workspace')
let app, epoch
const cli = (op, ...args) => JSON.parse(run(app, node, ['dist/cli.js', op, work, ...args]))
const call = (id, method, args, ...flags) =>
  cli('studio', id, JSON.stringify({ method, args }), ...flags)
const info = () => [call(video, 'state'), call(game, 'state')]
const tools = () =>
  cli('tools')
    .map((t) => t.name)
    .sort()
const query = (name, args) => cli('call', name, JSON.stringify(args)).result
const reject = (code, op, ...args) => {
  const log = run(app, node, ['dist/cli.js', op, work, ...args], /"error"/).trim()
  const lines = log.split('\n').map(JSON.parse)
  assert.equal(lines.at(-1).error, code)
  return lines
}
async function boot(path) {
  if (epoch) await wait(5000)
  app = path
  const s = cli(epoch ? 'open' : 'init')
  assert(s.epoch && s.epoch !== epoch)
  epoch = s.epoch
  console.log('cold', path.split('/').at(-1), epoch)
}
const h2 = build('host2', 2)
test(h2)
await boot(h2)
const { project, shot } = await import(join(h2, 'dist/shared/video.js'))
const film = project('跨宿主样例')
film.episodes[0].shots.push({ ...shot(1), frames: 75 }, { ...shot(2), frames: 110 })
const scene = { title: '双弹板', West: 333, East: 517 }
const save = ['--revision', '0', '--id', 'initial-scene']
call(video, 'save', film)
call(game, 'save', scene, ...save)
const wrong = JSON.stringify({ method: 'playtest', args: { side: 'Left', text: 'test' } })
const original = info()
assert.equal(reject('IO', 'studio', game, wrong).length, 2)
assert.equal(reject('ACTION_INPUT', 'call', 'gamepack_pad', '{"side":"Left"}').length, 1)
assert.deepEqual(info(), original)
const names = tools()
assert.equal(names.length, 6)
const bad = structuredClone(entries)
bad[0].tools = bad[0].tools.filter((t) => t.name !== 'video_long_shots')
const broken = build('host2-omitted', 2, bad)
test(broken)
await boot(broken)
assert.deepEqual(tools(), ['gamepack_pad', 'workspace_status'])
console.log(
  'Host 2 counterexamples: IO, two rows, omitted review passed smoke but lost video tools',
)
const h3 = build('host3-unchanged', 3)
test(h3)
test(h3, true, /saved checks require check.json/)
const mismatch = build('host3-omitted', 3, bad)
test(mismatch, false, /videopack: tool contract mismatch/)
await boot(mismatch)
assert.deepEqual(tools(), ['gamepack_pad', 'workspace_status'])
assert.equal(query('gamepack_pad', { side: 'West' }).speed, 333)
assert.deepEqual(info(), original)
const core = (id) => join(packs, id, 'core/packs', id)
put(join(core(video), 'check.json'), {
  project: film,
  queries: {
    video_summary: {},
    video_check: {},
    video_episodes: {},
    video_long_shots: { episode: 1, thresholdFrames: 75 },
  },
})
put(join(core(game), 'check.json'), { project: scene, queries: { gamepack_pad: { side: 'West' } } })
const updated = build('host3', 3)
test(updated, true)
const version = structuredClone(entries)
version[0].tools[0].version++
test(build('wrong-version', 3, version), false, /videopack: tool contract mismatch/)
const effect = structuredClone(entries)
effect[0].tools[0].effect = 'preview'
build(
  'wrong-effect',
  3,
  effect,
  /Invalid reviewed studio: videopack .*video_summary expects read, got preview/,
)
const manifest = join(core(game), 'manifest.json'),
  spec = get(manifest)
put(manifest, { ...spec, minHost: 3 })
build('too-old', 2, entries, /Invalid reviewed studio/)
put(manifest, { ...spec, minHost: 4 })
build('future', 3, entries, /requires Host 4/)
put(manifest, spec)
const reports = []
async function produce(side, speed) {
  const flags = ['--revision', '1', '--id', 'job-' + side],
    params = { side, speed }
  const r = call(game, 'comparePad', params, ...flags)
  let job
  for (let i = 0; i < 100; i++) {
    job = call(game, 'state').jobs.find((j) => j.id === r.job)
    if (job?.phase === 'ready') break
    await wait(50)
  }
  assert.equal(job.phase, 'ready')
  const file = join(root, side + '.json'),
    ref = { id: job.media }
  const out = ['--revision', '1', '--id', 'out-' + side, '--file', file]
  call(game, 'deliver', ref, ...out)
  const result = get(file)
  assert.equal(result.candidate[side].speed, speed)
  assert.equal(result.candidate[side].peak, side === 'East' ? 96.75 : 147.4)
  const other = side === 'East' ? 'West' : 'East'
  assert.deepEqual(result.candidate[other], result.original[other])
  assert.equal(sha(file), ref.id)
  reports.push({ file, ref, out, params, flags, id: r.job })
}
function check() {
  assert.deepEqual(tools(), names)
  assert.equal(call(game, 'save', scene, ...save).replayed, true)
  const hits = query('video_long_shots', { episode: 1, thresholdFrames: 75 })
  assert.deepEqual(
    hits.result.map((h) => [h.number, h.frames, h.excessFrames]),
    [[2, 110, 35]],
  )
  for (const r of reports) {
    const task = call(game, 'comparePad', r.params, ...r.flags)
    assert(task.replayed && task.job === r.id)
    assert(call(game, 'checkDelivery', r.ref, ...r.out).replayed)
    assert.equal(sha(r.file), r.ref.id)
  }
  const [v, g] = info()
  assert.deepEqual(v, original[0])
  assert.deepEqual(g.project, scene)
  assert.equal(g.revision, 1)
  assert.equal(g.jobs.length, reports.length)
  assert.equal(g.assets.length, reports.length)
  console.log(
    'reports',
    reports.map((r) => r.ref.id),
  )
}
await boot(h2)
await produce('East', 439)
check()
const previous = info()
await boot(h3)
assert.deepEqual(info(), previous)
check()
const [error, ...extra] = reject(
  'ACTION_INPUT',
  'studio',
  game,
  wrong,
  '--revision',
  '1',
  '--id',
  'bad-call',
)
assert.equal(extra.length, 0)
assert.equal(error.command, 'bad-call')
assert.equal(error.base, 1)
assert.equal(reject('ACTION_INPUT', 'call', 'gamepack_pad', '{"side":"Left"}').length, 1)
assert.deepEqual(info(), previous)
await produce('West', 540)
check()
const both = info()
await boot(h2)
assert.deepEqual(info(), both)
check()
await boot(updated)
assert.deepEqual(info(), both)
check()
fs.copyFileSync(join(import.meta.dirname, 'errors.mjs'), join(updated, 'errors.mjs'))
console.log(run(updated, node, ['errors.mjs']))
console.log('COMPLETE Host 2 -> 3 -> 2 -> 3')
