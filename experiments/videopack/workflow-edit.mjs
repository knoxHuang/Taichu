// Run the two-target brief on a fresh copy. No production service or media write.
import { cpSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/video-batch-')
console.log(root)
const dir = join(root, 'cut')
cpSync(process.argv[2], dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
await control(dir, async ({ read, call, waitJob }) => {
  const original = (await read()).project
  const e = original.episodes[0]
  assert.equal(original.name, '逆着人流')
  const result = await call('produce', {
    text: '只改两个镜头的镜名。第 1 镜改为「迟疑」，第 3 镜改为「回应」。其他内容保持原样。',
    mode: 'plan',
    page: '导演台',
    episode: e.id,
  })
  const j = await waitJob(result.job)
  console.log(j.output.plan)
  const expected = structuredClone(original)
  expected.episodes[0].shots[0].title = '迟疑'
  expected.episodes[0].shots[2].title = '回应'
  assert.deepEqual((await read()).project, original)
  assert.equal(j.output.plan.op, 'batch')
  assert.deepEqual(j.output.candidate, expected)
  await call('adopt', { job: j.id })
  assert.deepEqual((await read()).project, expected)
  await call('undo')
  assert.deepEqual((await read()).project, original)
  console.log('batch-ok')
})
