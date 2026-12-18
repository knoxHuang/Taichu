import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture, actionHost } from '../../../tests/support.ts'
import { request } from '../../../src/shared/client.ts'
import { initialSheet, type LibraryAction } from '../../../src/shared/composition.ts'

test('composition: reviewed actions, independent projects, stale writes and cold recovery', async (t) => {
  const f = fixture(t),
    old = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    process.env.HOME = old
  })
  const { entry } = actionHost(f, 'first')
  const start = async (dir = f.dir) => {
    const c = f.core(dir, '', entry)
    await c.ready
    return c
  }
  const core = await start()
  const other = join(f.home, 'other')
  await start(other)
  const open = async (dir = f.dir) => (await request(dir, { op: 'open' })).snapshot
  async function call(action: LibraryAction, dir = f.dir) {
    const { workspaceId, epoch, library } = await open(dir)
    return (
      await request(dir, { op: 'library', workspaceId, epoch, version: library!.version, action })
    ).libraryResult!
  }
  const pack = { kind: 'tool', id: 'clean', parts: ['dedupe'], name: '去重', purpose: '' } as const
  const create: LibraryAction = {
    type: 'create',
    pack: { ...pack, parts: ['dedupe'] },
    enable: true,
  }
  const root = (await open()).library!.directory
  await assert.rejects(call({ ...create, pack: { ...create.pack, id: '../bad' } }), /PACK_INVALID/)
  await assert.rejects(
    call({ ...create, pack: { ...create.pack, parts: ['form'] } }),
    /PACK_INVALID/,
  )
  await assert.rejects(call({ ...create, pack: { ...create.pack, name: '能力管理器' } }), /PACK_EXISTS/)
  await call(create)
  await assert.rejects(call(create), /PACK_EXISTS/)
  const cwd = join(root, 'clean')
  execFileSync('npm', ['test'], { cwd, env: f.env })
  fs.writeFileSync(join(cwd, 'index.mjs'), 'throw Error("must never load")')
  assert.equal((await call({ type: 'compute', id: 'clean', text: '红\n蓝\n红' })).output, '红\n蓝')
  await assert.rejects(call({ type: 'compute', id: 'clean', text: 'x' }, other), /DISABLED/)
  const { workspaceId, epoch, revision, extensions } = await open()
  const list = async () =>
    (await request(f.dir, { op: 'listTools', workspaceId, epoch })).operations!.map((x) => x.name)
  assert(!(await list()).includes('text_clean'))
  await call({ type: 'tools', enable: true })
  assert((await list()).includes('text_clean'))
  const invoke = await request(f.dir, {
    op: 'callTool',
    workspaceId,
    epoch,
    revision,
    id: 'call-clean',
    name: 'text_clean',
    args: { input: '茶\n茶\n水' },
  })
  assert.equal(JSON.parse(invoke.toolResult!).result.output, '茶\n水')
  const doc = { ...create.pack, kind: 'doc' as const, id: 'memo', name: '笔记', parts: [] }
  await call({ ...create, pack: doc })
  execFileSync('npm', ['test'], { cwd: join(root, 'memo'), env: f.env })
  const sheet = initialSheet()
  sheet.notes.push({ text: '只在第一个工作区', x: 0, y: 0 })
  const save: LibraryAction = { type: 'save', id: 'memo', base: 0, sheet }
  await call(save)
  await assert.rejects(call(save), /PACK_CONFLICT/)
  const publish: LibraryAction = {
    type: 'publish',
    source: 'sheet',
    base: 1,
    id: 'memo',
    command: 'save-note',
    revision,
  }
  const file = await call(publish)
  assert.equal((await call(publish)).output, file.output)
  assert.equal((await f.cli('result', f.dir, file.output!)).body, '只在第一个工作区')
  assert.equal(f.manifest().artifacts.length, 1)
  await assert.rejects(call({ ...publish, base: 0 }), /PACK_CONFLICT/)
  await call({ type: 'switch', id: 'memo', enable: true }, other)
  assert.deepEqual((await call({ type: 'read', id: 'memo' }, other)).sheet, initialSheet())
  const version = (await open()).library!.version
  await call({ type: 'remove', id: 'memo' })
  await assert.rejects(call({ type: 'read', id: 'memo' }, other), /DISABLED/)
  await call({ type: 'restore', id: 'memo' })
  await assert.rejects(call({ type: 'read', id: 'memo' }), /DISABLED/)
  await call({ type: 'switch', id: 'memo', enable: true })
  await assert.rejects(
    request(f.dir, { op: 'library', workspaceId, epoch, version, action: { ...save, base: 1 } }),
    /PACK_CONFLICT/,
  )
  await call({ type: 'switch', id: 'home', enable: false })
  await request(f.dir, {
    op: 'toggle',
    workspaceId,
    generation: extensions![0].generation,
    enable: false,
  })
  core.child.kill()
  await core.exit
  await start()
  const cold = await open()
  assert.notEqual(cold.epoch, epoch)
  assert.equal(cold.extensions![0].enabled, false)
  assert.deepEqual(cold.library!.hidden, ['home'])
  assert.deepEqual((await call({ type: 'read', id: 'memo' })).sheet, sheet)
  await call({ type: 'disableAll' })
  assert((await open()).library!.entries.every((x) => !x.enabled))
  await call({ type: 'defaults' })
  assert.equal((await open()).extensions![0].enabled, true)
  assert.deepEqual((await open()).library!.hidden, [])
})
