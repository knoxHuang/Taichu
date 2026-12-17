import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import { createInterface } from 'node:readline'
import { actionHost, fixture, controlHost, controlSpec } from './support.ts'
import { workspace } from '../src/core/store.ts'
import { endpoint } from '../src/shared/endpoint.ts'
import { request, subscribe } from '../src/shared/client.ts'
import type { Snapshot } from '../src/shared/protocol.ts'

function local(t: TestContext) {
  const f = fixture(t)
  const old = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    process.env.HOME = old
  })
  return f
}
function wire(t: TestContext, dir: string, catalog: boolean, protocolVersion?: number) {
  const ep = endpoint(dir)
  const client = net.connect(ep.socket)
  t.after(() => {
    client.destroy()
  })
  const lines = createInterface({ input: client })[Symbol.asyncIterator]()
  const token = fs.readFileSync(ep.secret, 'utf8')
  client.write(
    JSON.stringify({
      token,
      protocolVersion,
      request: catalog ? { op: 'subscribe', catalog: true } : { op: 'subscribe' },
    }) + '\n',
  )
  return async () => {
    const { value } = await lines.next()
    assert.ok(value)
    return { bytes: Buffer.byteLength(value) + 1, ...JSON.parse(value) }
  }
}
test('catalog: negotiated and legacy subscriptions deliver equivalent updates, including toggles', async (t) => {
  const f = local(t)
  const { entry } = controlHost(
    f,
    Array.from({ length: 100 }, (_, i) => controlSpec('p' + i)),
  )
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  store.appendTurn({
    id: 'saved',
    thread: 'thread',
    text: '记录',
    files: [],
    reply: '历史'.repeat(1000),
  })
  await f.core(f.dir, '', entry).ready
  const full = wire(t, f.dir, false),
    compact = wire(t, f.dir, true)
  const initial = await full()
  assert.deepEqual((await compact()).snapshot, initial.snapshot)
  assert.equal(initial.snapshot.extensions.length, 100)
  const delivered: Snapshot[] = []
  const watch = await subscribe(f.dir, { change: (s) => delivered.push(s), closed: () => {} })
  t.after(() => watch.close())
  await f.cli('save', f.dir, 'first')
  const a = await full(),
    b = await compact()
  assert.equal(b.reuseCatalog, true)
  assert.equal(b.snapshot.extensions, undefined)
  assert.ok(b.bytes < a.bytes)
  t.diagnostic(
    '100 unmounted declarations, same save broadcast: ' +
      a.bytes +
      ' B full, ' +
      b.bytes +
      ' B negotiated',
  )
  const { workspaceId, extensions } = a.snapshot
  const toggle = {
    op: 'toggle' as const,
    workspaceId,
    generation: extensions[0].generation,
    enable: false,
  }
  const changed = await request(f.dir, toggle, { cached: initial.snapshot })
  const next = await full()
  assert.deepEqual((await compact()).snapshot, next.snapshot)
  assert.deepEqual(changed.snapshot, next.snapshot)
  assert.equal(next.snapshot.extensions[0].enabled, false)
  await f.cli('save', f.dir, 'second')
  const last = await full()
  assert.equal((await compact()).reuseCatalog, true)
  for (let i = 0; delivered.length < 4 && i < 50; i++) await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(delivered, [initial.snapshot, a.snapshot, next.snapshot, last.snapshot])
  assert.equal(delivered[0].extensions, delivered[1].extensions)
  assert.equal(delivered[2].extensions, delivered[3].extensions)
  assert.equal(delivered[0].turns, delivered[3].turns)
  const current = delivered[3]
  const hit = await request(f.dir, { op: 'open' }, { cached: current })
  assert.equal(hit.snapshot.turns, current.turns)
  const summary = await request(f.dir, { op: 'open' }, { summary: true })
  assert.equal(summary.snapshot.turns, undefined)
  assert.equal(summary.snapshot.turnsKey, undefined)
  const change = {
    op: 'thread' as const,
    workspaceId,
    epoch: current.epoch,
    thread: 'thread',
    last: 'saved',
    archived: false,
    action: 'delete' as const,
  }
  const removed = await request(f.dir, change, { cached: current })
  assert.deepEqual(removed.snapshot.turns, [])
  assert.notEqual(removed.snapshot.turnsKey, current.turnsKey)
  assert.equal(removed.snapshot.revision, current.revision)
  assert.deepEqual(
    (await request(f.dir, { op: 'open' }, { cached: current })).snapshot,
    removed.snapshot,
  )
})
test('catalog: sequence gap forces fresh subscription instead of applying a stale catalog', async (t) => {
  const f = local(t)
  const { entry } = controlHost(f)
  await f.core(f.dir, 'delivery', entry).ready
  const states: Snapshot[] = []
  let close!: () => void
  const closed = new Promise<void>((resolve) => {
    close = resolve
  })
  const events = { change: (s: Snapshot) => states.push(s), closed: close }
  await subscribe(f.dir, events)
  await f.cli('save', f.dir, 'missed')
  await f.cli('save', f.dir, 'next')
  await closed
  assert.equal(states.length, 1)
  const fresh = await subscribe(f.dir, events)
  fresh.close()
  assert.equal(states[1].revision, 2)
  assert.deepEqual(states[1].extensions, states[0].extensions)
})

test('catalog: old clients and old hosts interoperate, unknown protocols fail closed', async (t) => {
  const f = local(t)
  const { entry } = actionHost(f, 'first')
  // The fault strips labels from open replies only. A subscription sees the
  // real host's legacy control fields; open must reconstruct the same labels.
  await f.core(f.dir, 'legacy-catalog', entry).ready
  const legacy = await wire(t, f.dir, false)()
  const { control, description } = legacy.snapshot.extensions[0]
  assert.equal(control.title, '测试任务 first')
  assert.ok(description)
  assert.equal(control.description, description)
  assert.equal((await wire(t, f.dir, false, 999)()).error, 'PROTOCOL')
  const { snapshot } = await request(f.dir, { op: 'open' })
  assert.equal(snapshot.protocolVersion, undefined)
  const p = snapshot.extensions![0]
  assert.ok(p.kind === 'record')
  assert.equal(p.title, control.title)
  assert.equal(p.description, control.description)
})
