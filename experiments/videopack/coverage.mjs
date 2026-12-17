// Replay the existing classifier. Candidate policy is deliberately limited to two known facts.
// It has no authority to generate or adopt anything.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assess } from '../../src/core/packs/videopack/acceptance.ts'
import { observations } from '../../src/core/packs/videopack/review.ts'

// Simulate explicitly confirmed requirements, not a model inferring its own coverage.
function combine(parts, checks, conflict) {
  if (conflict || new Set(parts).size !== parts.length) return '存疑'
  if (new Set(checks.map((x) => x.goal)).size !== checks.length) return '存疑'
  const votes = parts.map((part) => checks.find((x) => x.goal === part)?.verdict)
  if (votes.includes('缺失')) return '缺失'
  return votes.length && votes.every((x) => x === '符合') ? '符合' : '存疑'
}
const coat = '绿色衣着', wave = '举手示意', key = '把钥匙放在桌上'
assert.equal(combine([coat, coat], [{ goal: coat, verdict: '符合' }]), '存疑')
const cases = [
  ['绿衣女孩', '绿衣人物站在门旁', [coat], '符合'],
  ['绿衣女孩举手', '绿衣人物举手', [coat, wave], '符合'],
  ['绿衣女孩举手', '红衣人物举手', [coat, wave], '缺失'],
  ['绿衣女孩举手', '绿衣人物双手叉腰', [coat, wave], '缺失'],
  ['绿衣女孩举手', '人物被挡住，无法判断', [coat, wave], '存疑'],
  ['绿衣女孩举手', '绿衣人物举手', [coat, wave], '存疑', true],
  ['绿衣女孩把钥匙放在桌上', '绿衣人物双手空着', [coat, key], '存疑'],
  ['绿衣女孩把钥匙放在桌上', '绿衣人物把钥匙放在桌上', [coat, key], '存疑'],
]
for (const [required, observed, parts, expected, conflict] of cases) {
  const base = assess(
    { required, performance: '', preference: '' },
    { observed, verdict: '存疑', reason: '', heard: '' },
  )
  const actual = combine(parts, base.checks, conflict)
  console.log(required, observed, conflict ? '复看冲突' : '', 'assess', base.verdict, 'candidate', actual)
  assert.equal(actual, expected)
}
if (process.argv[2]) {
  const row = observations.parse(JSON.parse(readFileSync(process.argv[2])).output)[1]
  assert.equal(row.criteria.required, cases[6][0])
  const verdict = combine([coat, key], row.checks, false)
  console.log('local observation', row.frames, row.blind, row.checks, row.verdict, '=>', verdict)
  assert.notEqual(verdict, '符合')
}
