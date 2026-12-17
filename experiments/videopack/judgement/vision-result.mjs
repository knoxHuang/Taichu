// Score two fresh observers. No answer keys enter the visual model or the app.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { assess } from '../../../src/core/packs/videopack/acceptance.ts'
import { shotCriteria } from '../../../src/shared/video.ts'
const [root, ref, archive, desktop4, desktop8] = process.argv.slice(2)
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const rows = (f) =>
  readFileSync(f, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
const names = ['Qwen3-VL-4B-Instruct-4bit', 'Qwen3-VL-8B-Instruct-4bit']
const grades = { 符合: '是', 缺失: '否', 存疑: '未知' }
const focus = rows(join(ref, 'vl.jsonl'))
  .filter((x) => x.mode === 'focus' && x.i >= 18)
  .sort((a, b) => a.i - b.i)
const labels = read(join(ref, 'summary.json')).labels
const goals = focus.map((x) => JSON.parse(x.prompt.slice(x.prompt.indexOf('{'))).目标)
const wind = read(join(archive, '核验/candidate.json')).output.audits[0].samples
const boat = read(join(archive, '核验/recheck3/candidate.json')).output.audits
const lost = read(join(archive, '核验/story3/candidate.json')).output.audits.at(-1)
const prior = [...wind, ...boat.map((a) => a.samples[3]), lost.samples[3]]
assert.equal(prior.length, 9)
const grade = (criteria, observed) =>
  grades[assess(criteria, { observed, heard: '', reason: '', verdict: '存疑' }).verdict]
const result = {}
const fixtures = read(join(ref, 'shots/truth.json'))
async function pixels(path) {
  const image = await loadImage(readFileSync(path))
  const ctx = createCanvas(image.width, image.height).getContext('2d')
  ctx.drawImage(image, 0, 0)
  return Buffer.from(ctx.getImageData(0, 0, image.width, image.height).data)
}
for (const [index, folder] of ['base', 'larger'].entries()) {
  const name = names[index],
    control = [],
    challenge = [],
    archiveRows = []
  let elapsed = 0
  for (const key of ['shots/batch0', 'shots/batch1', 'shots/batch2', 'challenge/batch0']) {
    const source = read(join(ref, key, 'real.json'))
    const current = read(join(root, folder, key, 'real.json'))
    assert.equal(source.sha, current.sha)
    assert.equal(current.output.length, 6)
    elapsed += current.ms
    const truth = read(join(ref, key.split('/')[0], 'truth.json'))
    const items = key.startsWith('shots') ? control : challenge
    for (const [j, x] of current.output.entries()) {
      assert.deepEqual(x.frames, source.output[j].frames)
      const expected = truth[items.length].expected
      const fixed = grade(x.criteria, x.observed)
      items.push({
        id: items.length,
        goal: truth[items.length].core,
        expected,
        observed: x.observed,
        verdict: grades[x.verdict],
        fixed,
        reason: x.reason,
      })
    }
  }
  const historic = rows(join(root, name + '.jsonl'))
  assert.equal(historic.length, 9)
  for (const [i, x] of historic.entries()) {
    assert.deepEqual(prior[i].frames, x.frames)
    const manual = { required: goals[i], performance: '', preference: '' }
    const auto = shotCriteria({ style: '' }, { action: prior[i].target, framing: '', movement: '' })
    archiveRows.push({
      ...x,
      id: i,
      expected: labels[18 + i],
      goal: goals[i],
      verdict: grade(manual, x.observed),
      auto: grade(auto, x.observed),
    })
  }
  const repairs = rows(join(root, folder, 'repairs/out.jsonl')).filter(
    (x) => x.method === 'current',
  )
  assert.equal(repairs.length, 18)
  const changes = []
  for (const [i, x] of repairs.entries()) {
    assert.equal(x.i, i)
    assert.equal(grades[x.formal], control[i].verdict)
    const dispatched = control[x.i].verdict === '否' && x.executed
    const changedFrames = []
    if (dispatched) {
      for (const n of [0, 25, 49]) {
        const frame = (stage) =>
          pixels(join(root, folder, 'repairs', [i, 'current', stage, n].join('-') + '.png'))
        if (!(await frame('before')).equals(await frame('after'))) changedFrames.push(n)
      }
      if (x.correct) {
        const scene = structuredClone(fixtures[i].scene)
        const [field, value] = x.expected
        const target = field === 'boat' ? scene : scene.actors[0]
        target[field] = value
        assert.deepEqual(x.patch.scene, scene)
      }
    }
    changes.push({
      i: x.i,
      expected: x.expected,
      dispatched,
      changedFrames,
      correct: dispatched && x.correct && changedFrames.length > 0,
      change: dispatched ? x.patch.change : undefined,
      decision: x.decision,
      error: x.error,
    })
  }
  const desk = index ? desktop8 : desktop4
  const j = read(join(desk, '审片.json')),
    audit = j.output.audits[0]
  const state = read(join(desk, 'state.json'))
  const child = state.jobs.find((x) => x.id === audit.job)
  assert.equal(child.phase, 'ready')
  assert.equal(child.recipe.request.vision, name)
  assert.equal(j.output.vision, name)
  assert.equal(audit.samples.length, 6)
  result[name] = {
    control,
    challenge,
    archiveRows,
    changes,
    elapsed,
    story: {
      media: audit.media,
      observations: audit.samples,
      ms: child.ended - child.started,
      decisions: j.output.decisions,
      repairs: j.output.repairs || [],
    },
  }
}
const [a, b] = Object.values(result)
for (const key of ['control', 'challenge']) {
  assert.equal(a[key].length, key === 'control' ? 18 : 6)
  assert.equal(b[key].length, a[key].length)
  for (const [i, x] of b[key].entries()) assert.equal(x.goal, a[key][i].goal)
}
for (const [i, x] of b.archiveRows.entries()) {
  assert.deepEqual(a.archiveRows[i].hashes, x.hashes)
  assert.equal(a.archiveRows[i].media, x.media)
  assert.equal(a.archiveRows[i].prompt, x.prompt)
}
assert.equal(a.story.media, b.story.media)
for (const [i, sample] of a.story.observations.entries()) {
  const other = b.story.observations[i]
  assert.deepEqual(sample.frames, other.frames)
  assert.deepEqual(sample.criteria, other.criteria)
}
const count = (list, pred = 'verdict') => ({
  total: list.length,
  right: list.filter((x) => x[pred] === x.expected).length,
  falseAlarm: list.filter((x) => x[pred] === '否' && x.expected === '是').length,
  missed: list.filter((x) => x[pred] === '是' && x.expected === '否').length,
  unresolved: list.filter((x) => x[pred] === '未知' && x.expected !== '未知').length,
  hiddenAnswered: list.filter((x) => x[pred] !== '未知' && x.expected === '未知').length,
})
for (const [name, model] of Object.entries(result)) {
  model.summary = {
    control: count(model.control),
    fixed: count(model.control, 'fixed'),
    challenge: count(model.challenge),
    historical: count(model.archiveRows),
    auto: count(model.archiveRows, 'auto'),
    timeMs: model.elapsed,
    blindMs: Math.round(model.archiveRows.reduce((s, x) => s + x.seconds * 1000, 0)),
    repaired: model.changes.filter((x) => x.correct).map((x) => x.i),
    wrong: model.changes.filter((x) => x.dispatched && !x.correct).map((x) => x.i),
  }
  console.log(name, JSON.stringify(model.summary))
}
writeFileSync(join(root, 'vision.json'), JSON.stringify(result, null, 2))
