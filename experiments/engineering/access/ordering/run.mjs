// Run at repo root with Node 24: node experiments/engineering/access/ordering/run.mjs [short /tmp output dir]
import assert from 'node:assert/strict'
import { execFile, fork } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { gzipSync, gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { mountView, request } from '../../../../src/shared/client.ts'
import { authorized } from '../../../../src/shared/actions.ts'

const out = resolve(process.argv[2] || '/tmp')
const gate = fileURLToPath(new URL('./gate.mjs', import.meta.url))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const pixels = Buffer.alloc(1024, Buffer.from([150, 0, 0, 255]))
const result = promise => promise.catch(e => ({ error: e.message }))
const archive = s => s.extensions.find(p => p.kind === 'process')

async function run(t, first, level) {
  const home = fs.mkdtempSync(out + '/r-')
  console.log(t.name, home)
  process.env.HOME = home
  const dir = home + '/workspace'
  const env = { HOME: home, TAICHU_VALIDATION: '1' }
  const core = fork('src/core/main.ts', [dir, '--init'], { env, execArgv: ['--import', gate] })
  const exit = once(core, 'exit')
  t.after(async () => {
    core.kill()
    await exit
  })
  const log = (event, data) => fs.appendFileSync(home + '/trace.jsonl',
    JSON.stringify({ time: Date.now(), event, data }) + '\n')
  const [ready] = await Promise.race([once(core, 'message'), exit])
  log('core', ready)
  assert.equal(ready.ready, true)
  const send = x => request(dir, x)
  const open = async () => (await send({ op: 'open' })).snapshot
  const s = await open()
  const { workspaceId, revision } = s
  const generation = s.extensions.find(p => p.kind === 'canvas').generation
  const view = await mountView(dir, workspaceId, generation, 'view-A', () => {})
  t.after(() => view.close())
  const { artifact: source } = await authorized(dir, {
    workspaceId, revision, generation, target: 'view-A', value: 3, command: 'shot', action: 'freeze',
  }, pixels.toString('base64'))
  const pack = { action: 'pack', workspaceId, revision, value: 1, target: source.id,
    generation: archive(s).generation, command: 'old' }
  const files = dir + '/.taichu-artifacts/'
  const workers = home + '/workers.log'
  function inspect(n, output) {
    const rows = fs.existsSync(workers) ? fs.readFileSync(workers, 'utf8').trim().split('\n') : []
    const refs = JSON.parse(fs.readFileSync(dir + '/workspace.taichu.json')).artifacts
    const names = fs.readdirSync(files).sort()
    log('disk', { rows, refs, names })
    assert.equal(rows.length, n)
    for (const line of rows) {
      const [pid, ppid] = line.split(/\s+/).map(Number)
      assert.equal(ppid, core.pid)
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    }
    const expected = output ? [source, output] : [source]
    assert.deepEqual(refs, expected)
    assert.deepEqual(names, expected.map(a => a.id + '.' + a.kind).sort())
    for (const a of expected) {
      const bytes = fs.readFileSync(files + a.id + '.' + a.kind)
      assert.equal(sha(bytes), a.sha)
      assert.deepEqual(bytes, a === source ? pixels : fs.readFileSync(home + '/candidate-2'))
    }
  }
  // Re-enable the provider before using an outstanding ticket. No dispatch is allowed.
  const stale = { ...pack, command: 'stale' }
  const { ticket } = await send({ op: 'authorize', intent: stale })
  for (const enable of [false, true]) {
    const toggle = await send({ op: 'toggle', enable, workspaceId, generation: pack.generation })
    pack.generation = archive(toggle.snapshot).generation
  }
  assert.notEqual(pack.generation, stale.generation)
  const denied = await result(send({ op: 'execute', ticket }))
  log('stale', { stale, pack, error: denied.error })
  assert.equal(denied.error, 'DENIED')
  inspect(0)

  async function candidate(id, value) {
    const path = home + '/candidate-' + id
    for (let i = 0; !fs.existsSync(path) && i < 300; i++) await sleep(10)
    const bytes = fs.readFileSync(path)
    log('held', { id, sha: sha(bytes), value })
    assert.deepEqual(gunzipSync(bytes), pixels)
    assert.deepEqual(bytes, gzipSync(pixels, { level: value }))
    inspect(id)
    return sha(bytes)
  }
  const cancel = () => send({ op: 'cancel', workspaceId, generation: pack.generation, command: pack.command })
  const old = result(authorized(dir, pack))
  const before = await candidate(1, pack.value)
  await cancel()
  log('cancel', pack)
  const retry = { ...pack, command: 'retry', value: level }
  const socket = result(authorized(dir, retry))
  const cli = promisify(execFile)(process.execPath,
    ['src/cli.ts', 'pack', dir, String(level), '--id', retry.command, '--revision', String(revision)],
    { env, timeout: 6000 }).then(x => JSON.parse(x.stdout), e => JSON.parse(e.stderr))
  const after = await candidate(2, level)
  assert.equal(before === after, level === pack.value)
  const busy = await Promise.race([socket, cli])
  log('duplicate', { retry, error: busy.error })
  assert.equal(busy.error, 'BUSY')
  await cancel()
  log('late cancel', pack)
  let output
  for (const id of [first, 3 - first]) {
    log('release', id)
    fs.writeFileSync(home + '/release-' + id, '')
    if (id === 1) {
      const { error } = await old
      log('old', error)
      assert.equal(error, 'CANCELLED')
    } else {
      const responses = await Promise.all([socket, cli])
      log('retry', responses.map(r => r.error || r.artifact))
      const winner = responses.find(r => !r.error)
      assert.equal(winner.replayed, false)
      output = winner.artifact
      assert.equal(output.command, retry.command)
      assert.equal(output.source, source.id)
      assert.equal(output.sha, after)
      assert.equal(output.kind, 'gzip')
    }
    inspect(2, output)
  }
  const again = await authorized(dir, retry)
  assert.equal(again.replayed, true)
  assert.deepEqual(again.artifact, output)
  await assert.rejects(authorized(dir, pack), /^Error: CANCELLED$/)
  assert.deepEqual((await open()).running, [])
  inspect(2, output)
  log('pass', { old: 'CANCELLED', retry: output.id, replay: again.artifact.id })
}

for (const level of [1, 9]) for (const first of [1, 2])
  test('first=' + first + ' retry level=' + level, { timeout: 15000 }, t => run(t, first, level))
