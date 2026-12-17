import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture, controlSpec } from './support.ts'
import { workspace } from '../src/core/store.ts'
import { archiveGroup } from '../src/desktop/archives.ts'
import { threadSummaries } from '../src/shared/threads.ts'
import { manifestReader, parse } from '../src/shared/manifest.ts'
import { registry } from '../src/core/registry.ts'
import { validControl, compatible } from '../src/shared/controls.ts'
import { parseTool } from '../src/core/canvasProposal.ts'

test('G5: cancelled file commands cannot alias saves or carry executable inputs', (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const { workspaceId } = store.snapshot()
  store.save({ op: 'save', id: 'saved', workspaceId, base: 0, goal: { text: 'work' } })
  const item = { command: 'cancelled', generation: 'archive' }
  const check = (cancelled: unknown) => parse(JSON.stringify({ ...f.manifest(), cancelled }))
  assert.deepEqual(check([item]).cancelled, [item])
  for (const invalid of [
    null,
    {},
    [null],
    [item, item],
    [{ ...item, command: 'saved' }],
    [{ ...item, generation: '' }],
    [{ ...item, input: 'private' }],
  ])
    assert.throws(() => check(invalid), /INVALID/)
})

test('Archive and sidebar share titles and last IDs without disclosing replies', (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const w = workspace(f.dir, true)
  for (const [id, thread] of [
    ['1', 'a'],
    ['2', 'b'],
    ['3', 'a'],
  ])
    w.appendTurn({
      id,
      thread,
      text: id,
      reply: 'private',
      files: ['secret.txt'],
      ...(id === '1' ? { plan: true as const } : {}),
    })
  const s = w.snapshot()
  const data = { ...s, archivedThreads: ['a'], threadMeta: { a: { title: 'renamed' } } }
  assert.deepEqual([...threadSummaries(data, 'last').keys()], ['b', 'a'])
  const summary = archiveGroup(data, false)
  assert.deepEqual(
    summary.entries.map(({ id, last, title, plan, at }) => ({ id, last, title, plan, at })),
    [{ id: 'a', last: '3', title: 'renamed', plan: true, at: undefined }],
  )
  assert.doesNotMatch(JSON.stringify(summary), /private|secret.txt/)
  const read = manifestReader(f.dir)
  assert.deepEqual(parse(read()).turns, s.turns)
  fs.renameSync(f.dir, f.dir + '-moved')
  fs.mkdirSync(f.dir)
  assert.throws(read, /CHANGED/)
})

test('Control declarations, AI proposals and saved tool bindings agree', () => {
  const p = registry([{ id: 'control', manifest: JSON.stringify(controlSpec()) }]).entries.get(
    'control',
  )!.provider
  assert(p.kind === 'canvas')
  const tool = parseTool('{"action":"control","type":"slider","value":3}', p, '数值3', 1)
  assert(compatible(tool, p))
  for (const patch of [{ id: 'other' }, { action: 'other' }, { version: 2 }, { max: 2 }])
    assert(!compatible(tool, { ...p, ...patch }))
  for (const patch of [
    { increase: false },
    { decrease: null },
    { widgets: ['toggle'] },
    { widgets: ['select'], options: ['1'] },
  ])
    assert(!validControl({ ...p.control, ...patch } as typeof p.control, 1, 4))
})
