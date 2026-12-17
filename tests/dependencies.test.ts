import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { mountView, request } from '../src/shared/client.ts'
import { fixture, controlHost, controlSpec, actionHost } from './support.ts'
import { workspace } from '../src/core/store.ts'
import { bundleActions } from '../scripts/bundle-actions.ts'

test('G5: a required view gates dispatch and disconnect revokes dependent tickets', async (t) => {
  const f = fixture(t)
  const old = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    if (old === undefined) delete process.env.HOME
    else process.env.HOME = old
  })
  const { root, entry } = actionHost(f, 'first')
  controlHost(f)
  const file = join(root, 'first/manifest.json')
  fs.writeFileSync(
    file,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), requires: ['control'] }),
  )
  bundleActions(f.home, ['control', 'first'])
  await f.core(f.dir, '', entry).ready
  const state = async () => (await request(f.dir, { op: 'open' })).snapshot
  const { workspaceId } = await state()
  const provider = async (id: string) => (await state()).extensions!.find((p) => p.id === id)!
  const dependent = () => provider('first')
  const mount = async () =>
    mountView(f.dir, workspaceId, (await provider('control')).generation, 'view', () => {})
  const permit = async (command: string) =>
    request(f.dir, {
      op: 'authorize',
      intent: {
        workspaceId,
        command,
        action: 'first',
        input: JSON.stringify({ id: 'a', count: 1 }),
        revision: 0,
        target: workspaceId,
        generation: (await dependent()).generation,
      },
    })
  assert.equal((await dependent()).ready, false, 'dependency not mounted')
  await assert.rejects(permit('early'), /DISABLED/)
  const link = await mount()
  assert.equal((await dependent()).ready, true)
  const { ticket } = await permit('prior')
  const generation = (await dependent()).generation
  link.close()
  for (let i = 0; i < 100 && (await dependent()).ready; i++) await sleep(10)
  assert.equal((await dependent()).ready, false)
  assert.notEqual((await dependent()).generation, generation)
  const next = await mount()
  try {
    await assert.rejects(request(f.dir, { op: 'execute', ticket: ticket! }), /DENIED|DISABLED/)
    assert.equal(f.manifest().artifacts, undefined)
    if (!(await dependent()).enabled)
      await request(f.dir, {
        op: 'toggle',
        workspaceId,
        generation: (await dependent()).generation,
        enable: true,
      })
    const valid = await permit('fresh')
    await request(f.dir, { op: 'execute', ticket: valid.ticket! })
    assert.equal(f.manifest().artifacts.length, 1)
  } finally {
    next.close()
  }
})

test('preview sequence past 8192 keeps dependencies ready and still rejects old grants', async (t) => {
  const { Socket } = await import('node:net')
  const f = fixture(t)
  controlHost(f, [controlSpec(), controlSpec('other', ['control'])])
  const { workspaceHost }: typeof import('../src/core/workspaceHost.ts') = await import(
    join(f.home, 'src/core/workspaceHost.ts')
  )
  fs.mkdirSync(f.dir)
  const host = workspaceHost(workspace(f.dir, true), () => {})
  const s = host.snapshot()
  const generation = s.extensions!.find((p) => p.id === 'control')!.generation
  const view = new Socket()
  view.write = () => true
  t.after(() => {
    view.destroy()
    host.stop()
  })
  host.mount({ op: 'mount', workspaceId: s.workspaceId, generation, instance: 'view' }, view)
  const peer = new Socket()
  peer.write = () => true
  host.mount(
    {
      op: 'mount',
      workspaceId: s.workspaceId,
      generation: s.extensions!.find((p) => p.id === 'other')!.generation,
      instance: 'peer',
    },
    peer,
  )
  t.after(() => {
    peer.destroy()
  })
  const draw = async (n: number) => {
    const intent = {
      workspaceId: s.workspaceId,
      generation,
      command: crypto.randomUUID(),
      previewSeq: n,
      revision: 0,
      target: 'view',
      action: 'control',
      value: (n % 4) + 1,
    }
    const { ticket } = await host.handle({ op: 'authorize', intent })
    const r = await host.handle({ op: 'execute', ticket: ticket! })
    assert.equal(r.draw?.value, intent.value)
  }
  for (let n = 1; n <= 8193; n++) await draw(n)
  await assert.rejects(draw(1), /ID_MISMATCH/)
  await draw(8195)
  await assert.rejects(draw(8194), /ID_MISMATCH/)
  assert.ok(host.snapshot().extensions!.every((p) => p.enabled && p.ready))
  assert.equal(host.snapshot().extensions!.find((p) => p.id === 'control')!.generation, generation)
})
