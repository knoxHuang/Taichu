import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { fixture, actionHost, controlSpec } from './support.ts'
import { registry } from '../src/core/registry.ts'
import { Preview } from '../src/renderer/extensions/preview.ts'
import { workspace } from '../src/core/store.ts'

test('registry rejects incompatible, duplicate, cyclic and missing declarations', () => {
  const one = controlSpec('one'),
    other = controlSpec('other')
  const list = (...specs: ReturnType<typeof controlSpec>[]) =>
    registry(specs.map((s) => ({ id: s.id, manifest: JSON.stringify(s) })))
  assert.equal(list(one, other).entries.size, 2)
  for (const change of [
    { api: 5 },
    { entry: '../x' },
    { requires: ['missing'] },
    { requires: ['one'] },
    { output: 'unexpected' },
  ]) {
    const r = list({ ...one, ...change }, other)
    assert.deepEqual([...r.entries.keys()], ['other'])
    assert(r.diagnostics.length)
  }
  const review = {
    id: 'notes',
    action: 'notes',
    tools: [{ name: 'notes_title', version: 1, effect: 'read' as const }],
  }
  const notes = {
    id: review.id,
    review,
    studio: async () => {
      throw Error('not loaded at registration')
    },
    manifest: JSON.stringify({
      ...one,
      id: review.id,
      action: review.action,
      kind: 'studio',
      title: '笔记',
      description: '改标题',
      permission: 'project',
      input: 'document',
      output: 'media',
    }),
  }
  const data = {
    ...notes,
    manifest: JSON.stringify({ ...JSON.parse(notes.manifest), output: 'data' }),
  }
  assert.equal(registry([data]).entries.size, 0)
  for (const access of ['read', 'write', 'export'] as const) {
    const grant = { ...review, data: access }
    assert.equal(registry([{ ...notes, review: grant }]).entries.size, 0)
    const p = registry([{ ...data, review: grant }]).entries.get('notes')?.provider
    assert(p?.kind === 'studio' && p.data === access)
    const draft = {
      id: 'light',
      label: '亮度',
      unit: '档',
      min: 1,
      max: 4,
      scale: 1,
      description: '调整亮度',
    }
    const register = (...fields: (typeof draft)[]) =>
      registry([{ ...data, review: { ...grant, draft: fields } }]).entries
    assert.equal(register().size, 0)
    assert.equal(register(draft, draft).size, 0)
    assert.equal(register(draft, { ...draft, id: 'gain' }).size, access === 'read' ? 0 : 1)
    for (const invalid of [
      { id: 'a.b' },
      { example: 'a\nb' },
      { aliases: ['light', 'light'] },
      { aliases: [''] },
      { deltaUnit: 'a\nb' },
      { scale: 0 },
      { min: 4 },
      { label: '' },
      { script: 'x' },
    ])
      assert.equal(register({ ...draft, ...invalid }).size, 0)
  }
  const collision = { id: one.id, manifest: JSON.stringify({ ...one, action: 'notes' }) }
  for (const order of [
    [collision, notes],
    [notes, collision],
  ]) {
    const result = registry(order)
    assert.deepEqual([...result.entries.keys()], ['notes'])
    assert.match(result.diagnostics.join(','), /incompatible owner/)
  }
  for (const name of ['workspace_status', 'video_summary', 'compute_one']) {
    const impostor = { ...notes, review: { ...review, tools: [{ ...review.tools[0], name }] } }
    assert.equal(registry([impostor]).entries.size, 0)
  }
  assert(!list(one, one).entries.size)
  assert(!list({ ...one, requires: ['other'] }, { ...other, requires: ['one'] }).entries.size)
})

test('compiled Core works without fixtures and preserves legacy workspace metadata', async (t) => {
  const f = fixture(t)
  for (const dir of ['core', 'shared'])
    fs.cpSync(join('dist', dir), join(f.home, 'dist', dir), { recursive: true })
  fs.symlinkSync(join(process.cwd(), 'node_modules'), join(f.home, 'node_modules'))
  fs.mkdirSync(f.dir)
  workspace(f.dir, true)
  const legacy = ['rgba', 'gzip'].map((kind, i) => ({
    kind,
    id: crypto.randomUUID(),
    version: 1,
    revision: 0,
    provider: 'removed',
    generation: 'old',
    command: 'old' + i,
    source: 'prior',
    value: i,
    sha: '0'.repeat(64),
    at: new Date().toISOString(),
    bytes: 1024,
  }))
  fs.writeFileSync(f.file, JSON.stringify({ ...f.manifest(), artifacts: legacy }))
  await f.core(f.dir, '', join(f.home, 'dist/core/main.js')).ready
  const s = await f.cli('open', f.dir)
  assert.deepEqual(s.extensions, [])
  assert.deepEqual(s.artifacts, legacy)
  assert.deepEqual(
    (await f.cli('tools', f.dir)).map((v: { name: string }) => v.name),
    ['workspace_status'],
  )
  await f.cli('save', f.dir, 'new')
  assert.deepEqual(f.manifest().artifacts, legacy)
  assert(!fs.existsSync(join(f.home, 'tests')))
})

test('G5: revision and ownership protect late writes, same-value edits, conditional restoration', () => {
  const model = new Preview()
  const manual = (n: number) => model.apply(model.begin(), n, false)
  manual(3)
  const old = model.begin()
  model.cancel(old.id)
  assert.equal(model.apply(old, 2, true), false)
  const first = model.begin(),
    last = model.begin()
  assert(model.apply(last, 4, false))
  assert(!model.apply(first, 1, false))
  assert.equal(model.value, 4)
  const trial = model.begin()
  assert(model.apply(trial, 2, true))
  assert(model.cancel(trial.id))
  assert.equal(model.value, 4)
  const later = model.begin()
  model.apply(later, 2, true)
  manual(4)
  assert(!model.cancel(later.id))
  assert.equal(model.value, 4)
  manual(2)
  const edited = model.revision
  assert(!model.cancel(later.id))
  assert.equal(model.value, 2)
  assert.equal(model.revision, edited)
  const dead = model.begin()
  model.dispose()
  assert(!model.apply(dead, 4, false))
})

for (const phase of ['before', 'after', 'partial'])
  test('G5: artifact commit interruption ' + phase, async (t) => {
    const f = fixture(t)
    const { entry } = actionHost(f, 'first')
    fs.mkdirSync(f.dir)
    workspace(f.dir, true)
    const core = f.core(f.dir, phase, entry)
    await core.ready
    const args = [
      'run',
      f.dir,
      'first',
      JSON.stringify({ id: 'input', count: 4 }),
      '--id',
      'one',
      '--revision',
      '0',
    ]
    if (phase === 'partial') {
      await f.rejects('IO', ...args)
      assert.equal(f.manifest().artifacts, undefined)
      core.child.kill()
      await core.exit
    } else {
      await f.rejects('OFFLINE', ...args)
      assert.equal((await core.exit).signal, 'SIGKILL')
    }
    const files = join(f.dir, '.taichu-artifacts')
    assert.equal(fs.readdirSync(files).length, 1)
    await f.core(f.dir, '', entry).ready
    const restored = await f.cli('open', f.dir)
    assert.equal(restored.artifacts?.length ?? 0, phase === 'after' ? 1 : 0)
    if (phase === 'partial') {
      const file = fs.readdirSync(files).find((f) => f.endsWith('.txt'))!
      assert.equal(fs.statSync(join(files, file)).size, 4)
    }
    assert.equal(restored.diagnostics.length, phase === 'after' ? 0 : 1)
    if (phase !== 'after') assert.match(restored.diagnostics[0], /1 个未提交/)
    if (phase === 'after') {
      const replay = await f.cli(...args)
      assert.equal(replay.replayed, true)
      assert.equal(replay.artifact.id, restored.artifacts[0].id)
      assert.equal((await f.cli('result', f.dir, replay.artifact.id)).body, 'input'.repeat(4))
      assert.equal(fs.readdirSync(files).length, 1)
    } else {
      const fresh = await f.cli('run', f.dir, 'first', args[3])
      assert.deepEqual(f.manifest().artifacts, [fresh.artifact])
      assert.equal(fs.readdirSync(files).length, 2)
    }
  })
