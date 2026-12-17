// Compare only after all inference. Ground truth is never included in model messages.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { assess } from '../../../src/core/packs/videopack/acceptance.ts'
import { applyCorrection } from '../../../src/core/packs/videopack/performance.ts'
import { shotCriteria } from '../../../src/shared/video.ts'

const [root, ref, archive] = process.argv.slice(2)
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const rows = (file) =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
const labels = read(join(ref, 'summary.json')).labels
const verdict = (x) => ({ 符合: '是', 缺失: '否', 存疑: '未知' })[x.verdict]
const trials = []
for (const batch of ['shots/batch0', 'shots/batch1', 'shots/batch2', 'challenge/batch0']) {
  const a = read(join(root, 'before', batch, 'real.json'))
  const b = read(join(root, 'current', batch, 'real.json'))
  const original = read(join(ref, batch, 'real.json'))
  const project = read(join(ref, batch, 'input.json'))
  assert.equal(a.sha, b.sha)
  assert.equal(a.sha, original.sha)
  for (const [i, x] of b.output.entries()) {
    const old = a.output[i],
      n = trials.length
    assert.deepEqual(old.frames, x.frames)
    const criteria = shotCriteria(project,project.episodes[0].shots[i])
    assert.deepEqual(criteria,x.criteria)
    assert.equal(assess(criteria,{observed:x.observed,heard:x.heard,verdict:'存疑',reason:''}).verdict,x.verdict)
    const actual = verdict(old)
    const truth = n < 18 ? labels[n] : '未知'
    trials.push({
      batch,
      i,
      truth,
      before: actual,
      after: verdict(x),
      sameObservation: old.observed === x.observed,
      original: verdict(original.output[i]),
      goal: x.criteria.required,
      observed: x.observed,
      checks: x.checks,
    })
  }
}
assert.equal(trials.length, 24)
// Fixed nine criteria, copied from replay.py. Use only the saved blind text, never
// the archived model's decision as fallback for cases we cannot determine.
const wind = read(join(archive, '核验/candidate.json')).output.audits[0].samples
const boat = read(join(archive, '核验/recheck3/candidate.json')).output.audits
const lost = read(join(archive, '核验/story3/candidate.json')).output.audits.at(-1)
const prior = [...wind, ...boat.map((x) => x.samples[3]), lost.samples[3]]
const focals = rows(join(ref, 'vl.jsonl'))
  .filter((x) => x.mode === 'focus' && x.i >= 18)
  .sort((a, b) => a.i - b.i)
assert.equal(focals.length, 9)
const historic = prior.map((reading, i) => {
  const prompt = focals[i].prompt
  const input = JSON.parse(prompt.slice(prompt.indexOf('{')))
  assert.equal(input.独立观察, reading.observed)
  const recompute = (required) =>
    assess(
      { required, performance: '', preference: '' },
      { ...reading, verdict: '存疑', reason: '无结构化证据，转人工' },
    ).checks
  const check = (goal) => {
    const checks = recompute(goal)
    return {
      goal,
      checks,
      verdict: checks.some((c) => c.verdict === '缺失')
        ? '否'
        : checks.every((c) => c.verdict === '符合')
          ? '是'
          : '未知',
    }
  }
  const manual = check(input.目标)
  const auto = check(
    shotCriteria({ style: '' }, { action: reading.target, framing: '', movement: '' }).required,
  )
  return {
    i,
    before: verdict(reading),
    after: manual.verdict,
    truth: labels[18 + i],
    observed: reading.observed,
    manual,
    auto,
  }
})
const oldRepairs = rows(join(ref, 'repairs/out.jsonl')).filter((x) => x.method === 'current')
const newRepairs = rows(join(root, 'current/repairs/out.jsonl')).filter(
  (x) => x.method === 'current',
)
const fixtures = read(join(ref, 'shots/truth.json'))
assert.equal(oldRepairs.length, 18)
assert.equal(newRepairs.length, 18)
const repair = oldRepairs.map((old, i) => {
  const now = newRepairs[i],
    trial = trials[i],
    scene = fixtures[i].scene
  assert.equal(i, now.i)
  assert.equal(i, old.i)
  assert.deepEqual(old.expected, now.expected)
  const replay =
    old.decision &&
    applyCorrection({ scene, shot: 1, target: trial.goal, observed: trial.observed }, old.decision)
  const first = old.formal === '缺失' && old.executed
  const final = trial.after === '否' && now.executed
  return {
    i,
    expected: old.expected,
    old: first ? old.patch.change : null,
    oldOk: first && old.correct,
    priorAccepted: first && !!replay,
    current: final ? now.patch.change : null,
    currentOk: final && now.correct,
    asked: now.log.length > 0,
  }
})
function tally(xs, key) {
  return {
    total: xs.length,
    right: xs.filter((x) => x[key] === x.truth).length,
    falseAlarms: xs.filter((x) => x.truth === '是' && x[key] === '否').length,
    missed: xs.filter((x) => x.truth === '否' && x[key] === '是').length,
    unresolvedErrors: xs.filter((x) => x.truth === '否' && x[key] === '未知').length,
    unknowns: xs.filter((x) => x.truth === '未知' && x[key] === '未知').length,
  }
}
const summary = Object.fromEntries(
  Object.entries({ controlled: trials.slice(0, 18), gradient: trials.slice(18), historic }).map(
    ([k, v]) => [k, { before: tally(v, 'before'), after: tally(v, 'after') }],
  ),
)
console.log(summary)
console.log(
  'identical text',
  trials.filter((t) => t.sameObservation).length,
  'original verdicts',
  trials.filter((t) => t.before === t.original).length,
)
console.log(repair.filter((x) => x.old || x.current || x.expected))
writeFileSync(
  join(root, 'results.json'),
  JSON.stringify({ summary, trials, historic, repair }, null, 2),
)
