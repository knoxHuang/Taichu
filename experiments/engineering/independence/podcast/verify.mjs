import assert from 'node:assert/strict'
import { chdir } from 'node:process'
import { fileURLToPath } from 'node:url'
import { StudioError, testHost } from 'taichu/testing'
import { edit, undo, volumeOf } from './src/renderer/podcast/draft.ts'

chdir(fileURLToPath(new URL('.', import.meta.url)))
const id = 'podcast'
const tool = 'podcast_volume'
const errorCode = code => error => error instanceof StudioError && error.code === code
const host = await testHost()
try {
  const save = (volume, ...flags) => host.call(id, 'save', { volume }, ...flags)
  async function checkSaved(revision, volume) {
    const state = await host.read(id)
    assert.equal(state.revision, revision)
    assert.deepEqual(state.project, { volume })
    const read = await host.cli('call', tool, '{}')
    assert.equal(read.effect, 'read')
    assert.deepEqual(read.result, { revision, volume })
  }

  const initial = await host.read(id)
  assert.equal(initial.revision, 0)
  assert.equal(initial.project, undefined)
  const firstFlags = ['--revision', '0', '--id', 'first']
  const first = await save(75, ...firstFlags)
  assert.equal(first.base, 0)
  const entries = await host.checkTools(id)
  assert.deepEqual(entries.map(({name, version, effect}) => [name, version, effect]), [[tool, 1, 'read']])
  await checkSaved(1, 75)
  await assert.rejects(host.cli('call', tool, '{"volume":50}'), errorCode('ACTION_INPUT'))

  for (const invalid of [{}, { volume: -1 }, { volume: 101 }, { volume: 0.1 },
    { volume: '60' }, { volume: 30, extra: 1 }, { volume: null }]) {
    await assert.rejects(host.call(id, 'save', invalid), errorCode('INVALID_INPUT'))
  }
  await checkSaved(1, 75)

  const baseline = { base: 1, values: ['75'] }
  const manual = edit(baseline, '60')
  const trial = edit(manual, '50')
  assert.equal(volumeOf(trial.values.at(-1)), 50)
  const reverted = undo(trial)
  assert.equal(volumeOf(reverted.values.at(-1)), 60)
  assert.deepEqual(reverted, manual)
  assert.notEqual(reverted, manual)
  assert.deepEqual(undo(reverted), baseline)
  assert.equal(undo(baseline), baseline)
  for (const text of ['', '1.5', '-1', '101', '1e1']) assert.equal(volumeOf(text), undefined)
  await checkSaved(1, 75)

  await save(0)
  await checkSaved(2, 0)
  await assert.rejects(save(42, '--revision', '1', '--id', 'late'), errorCode('CONFLICT'))
  const replay = await save(75, ...firstFlags)
  assert.equal(replay.command, first.command)
  assert.equal(replay.replayed, true)
  await checkSaved(2, 0)
  await save(100)
  await checkSaved(3, 100)
  await save(volumeOf(reverted.values.at(-1)))
  await checkSaved(4, 60)
  console.log('播客保存、查询、边界值、非法参数、冲突写入、原号重放、草稿撤销通过。')
} finally {
  await host.close()
}
