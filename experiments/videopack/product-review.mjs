// Score the immutable 8B descriptions again, without supplying the expected labels to assess().
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assess } from '../../src/core/packs/videopack/acceptance.ts'
const base = process.argv[2]
const j = (path) => JSON.parse(readFileSync(join(base, path)))
const model = j('vision.json')['Qwen3-VL-8B-Instruct-4bit']
const verdict = { 符合: '是', 存疑: '未知', 缺失: '否' }
for (const [k, folders] of [
  ['control', ['shots/batch0', 'shots/batch1', 'shots/batch2']],
  ['challenge', ['challenge/batch0']],
]) {
  const rows = folders.flatMap((x) => j('larger/' + x + '/real.json').output)
  assert.equal(rows.length, k === 'control' ? 18 : 6)
  const score = { correct: 0, unresolved: 0, falseAlarm: 0, miss: 0, hiddenGuessed: 0 }
  for (const [i, row] of rows.entries()) {
    assert.equal(row.observed, model[k][i].observed)
    const expected = model[k][i].expected
    const current =
      verdict[
        assess(row.criteria, { observed: row.observed, heard: '', verdict: '存疑', reason: '' })
          .verdict
      ]
    if (current === expected) score.correct++
    else {
      console.log(k, i + 1, 'expected', expected, 'got', current)
      if (expected === '未知') score.hiddenGuessed++
      else if (current === '未知') score.unresolved++
      else if (expected === '是') score.falseAlarm++
      else score.miss++
    }
  }
  console.log(k, score)
  assert.equal(score.hiddenGuessed + score.miss + score.falseAlarm, 0)
}
