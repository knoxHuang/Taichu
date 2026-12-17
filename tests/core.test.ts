import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fixture } from './support.ts'

test('G1/G2: headless client, opaque IDs and identical concurrent retries across restart', async (t) => {
  const f = fixture(t)
  const core = f.core()
  const ready = await core.ready
  const s = await f.cli('open', f.dir)
  assert.equal(s.pid, ready.pid)
  assert.equal(s.revision, 0)
  await f.rejects('EXISTS', 'init', f.dir)
  await f.rejects('NO_RENDERER', 'capture', f.dir)
  const runtime = f.home + '/.taichu/'
  const socket = net.connect(runtime + fs.readdirSync(runtime).find((n) => n.endsWith('.sock')))
  socket.write(JSON.stringify({ token: 'bad', request: { op: 'open' } }) + '\n')
  assert.deepEqual(JSON.parse(String((await once(socket, 'data'))[0])), { error: 'DENIED' })
  socket.destroy()
  const text = '  手动编辑\n原样保留 🎨  '
  // Legacy draw-shaped IDs are opaque to save, including concurrent replays.
  const id = 'draw.12345678-1234-1234-1234-123456789012.1'
  const args = ['save', f.dir, text, '--revision', '0', '--id', id]
  const replies = await Promise.all([f.cli(...args), f.cli(...args)])
  assert.deepEqual(replies.map((r) => r.replayed).sort(), [false, true])
  assert.deepEqual(replies[0].receipt, replies[1].receipt)
  assert.equal(f.manifest().history.length, 1)
  await f.rejects('INVALID_INPUT', 'save', f.dir, 'x'.repeat(4001))
  core.child.kill()
  await core.exit
  await f.core().ready
  const next = await f.cli('open', f.dir)
  assert.equal(next.workspaceId, s.workspaceId)
  assert.equal(next.revision, 1)
  assert.equal(next.goal.text, text)
  assert.notEqual(next.epoch, s.epoch)
  const replay = await f.cli(...args)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.receipt, replies[0].receipt)
  assert.equal(f.manifest().revision, 1)
})

test('G1: broken, incompatible and linked manifests stay untouched', async (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  for (const [raw, code] of [
    ['{', 'INVALID'],
    ['{"version":2}', 'VERSION'],
    ['{"version":1,"history":[]}', 'INVALID'],
  ]) {
    fs.writeFileSync(f.file, raw)
    await f.rejects(code, 'open', f.dir)
    assert.equal(fs.readFileSync(f.file, 'utf8'), raw)
  }
  fs.renameSync(f.file, f.home + '/source')
  fs.symlinkSync(f.home + '/source', f.file)
  await f.rejects('INVALID', 'open', f.dir)
  await f.rejects('EXISTS', 'init', f.dir)
  assert.equal(fs.readFileSync(f.home + '/source', 'utf8'), '{"version":1,"history":[]}')
})

test('G2: one writer across aliases and runtime directories, conflict, replay and mismatch', async (t) => {
  const f = fixture(t)
  await f.core().ready
  const alias = f.home + '/alias'
  fs.symlinkSync(f.dir, alias)
  // A second runtime has no shared socket or token to help detect this writer.
  const otherHome = f.home + '/second'
  fs.mkdirSync(otherHome)
  const rival = spawn(process.execPath, ['src/core/main.ts', alias], {
    env: { ...f.env, HOME: otherHome },
  })
  let err = ''
  rival.stderr.on('data', (data) => (err += data))
  try {
    const [exit] = await once(rival, 'exit', { signal: AbortSignal.timeout(3000) })
    assert.equal(exit, 1)
    assert.match(err, /BUSY/)
  } finally {
    if (rival.exitCode === null) rival.kill()
  }
  const save = (dir: string, text: string, id: string) =>
    f.cli('save', dir, text, '--revision', '0', '--id', id)
  const results = await Promise.allSettled([save(alias, 'one', 'A'), save(f.dir, 'two', 'B')])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.match(
    (results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.stderr,
    /CONFLICT/,
  )
  const m = f.manifest(),
    id = m.history[0].id
  assert.equal(m.revision, 1)
  await f.cli('save', alias, 'later')
  const replay = await save(f.dir, m.goal.text, id)
  assert.equal(replay.replayed, true)
  assert.equal(replay.receipt.revision, 1)
  assert.equal(replay.snapshot.goal.text, 'later')
  await f.rejects('ID_MISMATCH', 'save', alias, 'changed', '--revision', '0', '--id', id)
  assert.equal(f.manifest().revision, 2)
})

for (const point of ['before', 'after', 'io'])
  test('G2: commit interruption ' + point, async (t) => {
    const f = fixture(t)
    const first = f.core()
    await first.ready
    await f.cli('save', f.dir, 'original')
    first.child.kill()
    await first.exit
    const core = f.core(f.dir, point)
    await core.ready
    const args = ['save', f.dir, 'changed', '--revision', '1', '--id', 'edit-2']
    await f.rejects(point === 'io' ? 'IO' : 'OFFLINE', ...args)
    if (point === 'io') core.child.kill()
    const end = await core.exit
    if (point !== 'io') assert.equal(end.signal, 'SIGKILL')
    assert.equal(f.manifest().goal.text, point === 'after' ? 'changed' : 'original')
    const a = f.core(),
      b = f.core()
    const firstReady = await Promise.race([a.ready, b.ready])
    const loser = firstReady.pid === a.child.pid ? b : a
    assert.equal((await loser.exit).code, 1)
    const result = await f.cli(...args)
    assert.equal(result.replayed, point === 'after')
    assert.equal(result.snapshot.revision, 2)
    assert.equal(f.manifest().history.filter((x: any) => x.id === 'edit-2').length, 1)
  })

test('G2: watch actual deliveries across task boundaries and reconnect', async (t) => {
  const f = fixture(t)
  const server = f.core()
  await server.ready
  const save = (id: string, base: number) =>
    f.cli('save', f.dir, id, '--revision', String(base), '--id', id)
  for (let n = 1; n <= 4; n++) await save('A/1/' + n, n - 1)
  const watcher = spawn(process.execPath, ['src/cli.ts', 'watch', f.dir], { env: f.env })
  const lines = createInterface({ input: watcher.stdout })[Symbol.asyncIterator]()
  const read = async () => JSON.parse((await lines.next()).value!)
  try {
    assert.equal((await read()).snapshot.revision, 4)
    watcher.kill('SIGSTOP')
    server.child.kill('SIGKILL')
    await server.exit
    const next = f.core()
    await next.ready
    await save('B/1/1', 4)
    await save('A/2/1', 5)
    watcher.kill('SIGCONT')
    const batch = (await read()).added
    assert.deepEqual(
      batch.map((r: any) => r.id),
      ['B/1/1', 'A/2/1'],
    )
    next.child.kill('SIGKILL')
    await next.exit
    await f.core().ready
    assert.deepEqual((await read()).added, [])
    await save('A/2/2', 6)
    assert.equal((await read()).added[0].id, 'A/2/2')
  } finally {
    watcher.kill('SIGKILL')
  }
})

test('G1: no side effects when opening an unrelated folder; external changes block writes', async (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  await f.rejects('NOT_FOUND', 'open', f.dir)
  assert.deepEqual(fs.readdirSync(f.dir), [])
  await f.cli('init', f.dir)
  const initial = fs.readFileSync(f.file, 'utf8')
  const stat = fs.statSync(f.file)
  fs.writeFileSync(f.file, initial.replace('"version":1', '"version":2'))
  fs.utimesSync(f.file, stat.atime, stat.mtime)
  await f.rejects('VERSION', 'open', f.dir)
  const content = initial + '\n'
  fs.writeFileSync(f.file, content)
  await f.rejects('CHANGED', 'save', f.dir, 'overwrite')
  assert.equal(fs.readFileSync(f.file, 'utf8'), content)
})
