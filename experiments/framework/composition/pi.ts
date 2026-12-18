import test from 'node:test'
import assert from 'node:assert/strict'
import { model } from '../../../tests/fixtures/toolModel.ts'
import { request } from '../../../src/shared/client.ts'
import type { LibraryAction } from '../../../src/shared/composition.ts'

test('controlled local model receives the composition action and its actual result', async (t) => {
  const seen: string[][] = []
  const { f, requests } = await model(t, (frames, tools) => {
    seen.push(tools)
    if (!frames.length && tools.includes('text_clean-input'))
      return { name: 'text_clean-input', args: { input: 'a\nb\na' } }
    return frames.length ? '去重结果 ' + frames[0].result!.output : '没有可用工具'
  })
  const home = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    process.env.HOME = home
  })
  await f.core().ready
  const snapshot = async () => (await request(f.dir, { op: 'open' })).snapshot
  const { workspaceId, epoch, modelGeneration } = await snapshot()
  assert(modelGeneration)
  const act = async (action: LibraryAction) =>
    request(f.dir, {
      op: 'library',
      workspaceId,
      epoch,
      version: (await snapshot()).library!.version,
      action,
    })
  await act({
    type: 'create',
    pack: { kind: 'tool', name: '去重', id: 'clean-input', purpose: '', parts: ['dedupe'] },
    enable: true,
  })
  await act({ type: 'tools', enable: true })
  const turn = async (id: string) =>
    request(f.dir, {
      op: 'chat',
      workspaceId,
      epoch,
      modelGeneration,
      thread: id,
      id,
      parent: null,
      picks: ['/tools'],
      files: [],
      text: '请去除文本中的重复行',
    })
  const result = await turn('one')
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1][0].result, { output: 'a\nb' })
  assert.match(result.snapshot.turns![0].reply, /去重结果/)
  await act({ type: 'tools', enable: false })
  await turn('two')
  assert(!seen.at(-1)!.includes('text_clean-input'))
  assert.equal(requests.length, 3)
  console.log(JSON.stringify({ seen, receipts: requests }))
})
