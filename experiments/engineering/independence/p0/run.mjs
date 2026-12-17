// Use the delivered kit exactly as a team would. All mutation is in a new temporary tree.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { repo, read, put, replace } from '../build.mjs'

const dir = fs.mkdtempSync('/tmp/taichu-teams-')
const kit = join(dir, 'sdk/kit'),
  packs = join(dir, 'sdk/packs')
console.log(dir)
const pi = process.env.TAICHU_PI_DIR ?? join(process.env.HOME, '.taichu/local-ai/pi')
for (const key of Object.keys(process.env)) if (key.startsWith('TAICHU_')) delete process.env[key]
Object.assign(process.env, {
  HOME: dir,
  TAICHU_PI_DIR: pi,
  npm_config_offline: 'true',
  npm_config_update_notifier: 'false',
})
const source = import.meta.dirname
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const run = (name, cmd, args, cwd = repo, refusal) => {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 90000 })
  const log = res.stdout + res.stderr
  put(join(dir, name + '.log'), log)
  if (refusal) {
    assert(res.status !== 0 && refusal.test(log), log.slice(-1000))
  } else assert.equal(res.status, 0, name + '\n' + log.slice(-1400))
  console.log(refusal ? 'REJECT' : 'OK', name)
  return log
}
const node = process.execPath
run('sdk', node, ['scripts/studio-sdk.ts', join(dir, 'sdk')])
assert(
  !fs
    .readdirSync(kit, { recursive: true })
    .some((f) => /videopack|videoPolicy|shared\/video|renderer\/video/.test(f)),
)
fs.symlinkSync(join(repo, 'node_modules'), join(kit, 'node_modules'))
const video = JSON.parse(read(join(dir, 'sdk/review.json')))[0]
const game = JSON.parse(read(join(source, 'game.json')))[0]
const mount = (name, entries, folder = packs, refusal) => {
  const list = join(dir, name + '.json'),
    app = join(dir, name)
  put(list, JSON.stringify(entries))
  run(name, node, [join(kit, 'scripts/team.js'), list, folder, app], dir, refusal)
  if (refusal) return
  run(name + '-smoke', 'npm', ['test'], app)
  if (entries.length === 1 && !['read', 'write'].includes(entries[0].data)) {
    fs.copyFileSync(join(source, 'contract.mjs'), join(app, 'contract.mjs'))
    run(name + '-contract', node, ['contract.mjs'], app)
  }
}
mount('empty', [])
mount('video', [video])
mount('game', [game], source)
run('recovery', node, [join(source, 'recovery.mjs')], join(dir, 'game'))
fs.cpSync(join(source, 'gamepack'), join(packs, 'gamepack'), { recursive: true })
const core = (id) => join(packs, id, 'core/packs', id, 'index.ts')
const g = core('gamepack'),
  v = core('videopack')
const manifest = join(g, '../manifest.json')
const original = read(manifest)
put(manifest, JSON.stringify({ ...JSON.parse(original), minHost: 999 }))
mount('future', [game], packs, /Invalid reviewed studio/)
put(manifest, original)
const cross = join(packs, 'videopack/renderer/video/leak.ts')
put(cross, "export type {Side} from '../../shared/gamepack.ts'\n")
mount('leak', [video, game], packs, /leak.ts.*shared\/gamepack/)
fs.unlinkSync(cross)
mount('read', [{ ...game, data: 'read' }])
mount('write', [{ ...game, data: 'write' }])
mount('both', [video, game])
// Fault injection is confined to this throwaway pack. Never change the host or test an alternate dispatcher.
const good = read(g)
replace(
  g,
  "    if (method === 'adoptPad')",
  read(join(source, 'faults.txt')) + "    if (method === 'adoptPad')",
)
mount('faults', [video, game])
put(g, good)
const oracle = run('godot', node, ['experiments/gamepack/run.mjs']).split('\n')[0]
const path = (name) => process.chdir(join(dir, name))
path('both')
const r = await import('../runtime.mjs')
const { first, coexist, switchModel, scene } = await import('../scenes.mjs')
const { G, V, change, state, job, spin, query, stop, start } = r
const db = join(dir, 'workspace/.taichu-studios/gamepack/project.sqlite')
const create = async (method) => job(G, (await change(G, method)).job)
try {
  await first(oracle)
  await coexist()
  await switchModel('failed')
  await start()
  const baseline = await state(V)
  const shot = baseline.assets.find((a) => a.kind === 'audio')
  await stop()
  path('game')
  await start()
  assert.deepEqual(await r.names(), ['workspace_status', 'gamepack_pad'])
  const a = await create('snapshotPads'),
    b = await create('reportPads')
  assert(a.media && b.media && a.media !== b.media)
  const file = join(dir, 'saved.json')
  const { app, page, hit, link } = await r.desktop()
  await link('双弹板')
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true })
  })
  await hit('另存 snapshotPads.json')
  await page.getByText('已取消', { exact: true }).waitFor()
  assert(!fs.existsSync(file))
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, file)
  await hit('另存 snapshotPads.json')
  await spin(() => fs.existsSync(file))
  assert.deepEqual(JSON.parse(read(file)), { format: 1, scene: { ...scene, West: 480 } })
  assert.equal(hash(file), a.media)
  const s = await r.snapshot()
  const scope = {
    id: G,
    epoch: s.epoch,
    workspaceId: s.workspaceId,
    generation: s.studios[0].generation,
    base: 4,
  }
  for (const method of ['configureMedia', 'deliveryStatus', 'import']) {
    const res = await page.evaluate(
      ([scope, method]) => window.taichu.studio(scope, { method, command: crypto.randomUUID() }),
      [scope, method],
    )
    assert(res.error)
  }
  await stop()
  const digest = hash(db)
  for (const name of ['read', 'write']) {
    path(name)
    await start()
    assert.equal((await state(G)).assets.length, 2)
    if (name === 'read') await assert.rejects(change(G, 'undo'), /DENIED/)
    await assert.rejects(
      change(G, 'deliver', { id: b.media }, { file: join(dir, 'denied.json') }),
      /DENIED/,
    )
    assert(!fs.existsSync(join(dir, 'denied.json')))
    await stop()
    if (name === 'read') assert.equal(hash(db), digest)
  }
  path('both')
  await start()
  assert.deepEqual((await state(V)).project, baseline.project)
  await assert.rejects(change(V, 'deliver', { id: a.media }, { file: join(dir, 'wrong.json') }))
  const audio = join(dir, 'restored.' + shot.ext)
  await change(V, 'deliver', { id: shot.id }, { file: audio })
  assert.equal(hash(audio), shot.sha)
  const report = join(dir, 'report.json'),
    opts = { command: 'export-report', file: report }
  await change(G, 'deliver', { id: b.media }, opts)
  await stop()
  await start()
  assert((await change(G, 'checkDelivery', { id: b.media }, opts)).replayed)
  assert.equal(hash(report), b.media)
  const ref = JSON.parse(read(join(oracle, 'local.json'))).summary
  assert.deepEqual(JSON.parse(read(report)).peak, {
    West: ref['West/Pad'].peak,
    East: ref['East/Pad'].peak,
  })
  console.log('reopened', hash(audio), hash(file), hash(report))
  await stop()
  path('faults')
  await start()
  for (const method of ['badJson', 'badUtf', 'wrongKind', 'tooLarge', 'wrongRef']) {
    assert.equal((await create(method)).phase, 'failed', method)
    assert.equal((await state(G)).assets.length, 2)
  }
  for (const method of ['askTest', 'childTest']) {
    const gate = r.hold()
    const target = await change(G, method)
    await spin(() => gate.arrived)
    await r.rebind()
    const fresh = await create('snapshotPads')
    assert.equal(fresh.phase, 'ready')
    gate.release()
    const old = await job(G, target.job)
    assert.equal(old.phase, 'failed')
    assert.equal(old.output, undefined)
    if (method === 'childTest')
      assert.equal((await state(G)).jobs.find((j) => j.parent === old.id).phase, 'failed')
  }
  const release = join(dir, 'release')
  for (const method of ['afterAsk', 'unrelated']) {
    const target = await change(G, method)
    await spin(async () =>
      (await state(G)).jobs.find((j) => j.id === target.job && j.progress === 42),
    )
    const queued = await change(G, 'queuedAsk')
    assert.equal((await state(G)).jobs.find((j) => j.id === queued.job).phase, 'queued')
    await r.rebind()
    put(release, 'go')
    assert.equal((await job(G, target.job)).phase, method === 'afterAsk' ? 'failed' : 'ready')
    assert.equal((await job(G, queued.job)).phase, 'failed')
    fs.unlinkSync(release)
  }
  assert.equal((await state(G)).revision, 4)
  await stop()
  console.log('bad files, stale model, child, queue and pure task OK')
  // Same four business changes as the original evaluation. Each rebuild has one new action.
  const steps = [
    [video, 'video_locked', 'context(args).e.shots.filter(s=>s.locked).length', 1],
    [game, 'gamepack_delta', 'current().West-current().East', 120],
    [video, 'video_silent', 'context(args).e.shots.filter(s=>!s.line).length', 2],
    [game, 'gamepack_max', 'Math.max(current().West,current().East)', 480],
  ]
  const installed = []
  for (const [pack, name, expression, expected] of steps) {
    const src = core(pack.id)
    const marker =
      pack === video
        ? "    define(\n      'video_summary'"
        : "      define(\n        'gamepack_pad'"
    const param = pack === video ? 'query' : 'z.strictObject({})'
    replace(
      src,
      marker,
      `    define('${name}', '${name}', 'read', ${param}, args=>({revision:read().revision,count:${expression}})),\n` +
        marker,
    )
    pack.tools.push({ name, version: 1, effect: 'read' })
    const sample = join(src, '../check.json')
    const example = JSON.parse(read(sample))
    example.queries[name] = {}
    put(sample, JSON.stringify(example))
    const f = join(src, '../manifest.json'),
      spec = JSON.parse(read(f))
    put(f, JSON.stringify({ ...spec, release: spec.release + 1 }))
    mount(name, [video, game])
    path(name)
    await start()
    installed.push([name, expected])
    for (const [tool, value] of installed) assert.equal((await query(tool)).count, value)
    r.mode.tool = name
    const i = r.observed.length
    await r.chat('核对' + name)
    assert.equal(r.receipt(name, i).count, expected)
    assert((await change(G, 'checkDelivery', { id: b.media }, opts)).replayed)
    assert.deepEqual((await state(V)).project, baseline.project)
    await stop()
  }
  console.log('COMPLETE', dir)
} finally {
  await stop()
}
