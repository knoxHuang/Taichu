// An isolated counterexample, not part of the original story generation.
// Use the actual exported speech and visual take from the film's last shot.
import { mkdtempSync, cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { control } from './control.mjs'
import assert from 'node:assert/strict'
const root = mkdtempSync('/tmp/vp-fix-')
console.log(root)
const dir = join(root, 'cut')
cpSync(process.argv[2], dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
await control(dir, async ({ read, call, task }) => {
  const p = (await read()).project
  assert.equal(p.name, process.argv.includes('--ux') ? '海风带来的照片' : '空房子的回信')
  const e = p.episodes[0],
    last = e.shots.at(-1)
  assert(last.voice && last.media)
  e.shots = [last]
  e.sounds = []
  const rollback = process.argv.includes('--too-quiet')
  last.voiceGain = rollback ? 1 : 8
  await call('save', p)
  const input = {
    episode: e.id,
    page: '审片',
    text: '请合成并审片，若对白确实偏低，只修正本镜对白音量并复审。',
    mode: 'auto',
    picture: 'local',
    focus: last.id,
    review: 'local',
    rework: true,
    extended: true,
  }
  const j = await task('produce', input)
  writeFileSync(join(root, 'result.json'), JSON.stringify(j, null, 2))
  const result = j.output
  const audit = result.audits
  console.log(
    result.plan,
    result.decisions,
    audit?.map((x) => x.samples[0].mix),
  )
  assert.equal(result.plan.op, 'screen')
  assert.equal(audit.length, 2)
  assert.equal(result.passed, !rollback)
  if (rollback) {
    assert.equal(audit[0].samples[0].mix.result, '偏低')
    assert.notEqual(audit[1].samples[0].mix.result, '可辨')
    assert.equal(result.repairs.length, 1)
    assert.deepEqual(result.candidate, p)
    assert.equal(result.final, audit[0].media)
    assert.equal(result.rejected, audit[1].media)
    assert.notEqual(result.final, result.rejected)
    assert.deepEqual((await read()).project, p)
    console.log('PASS unresolved first cut retained, 1 attempt')
    return
  }
  assert.equal(audit[0].samples[0].mix.result, '偏低')
  assert.equal(audit[1].samples[0].mix.result, '可辨')
  assert.equal(result.repairs.length, 1)
  const gain = result.candidate.episodes[0].shots[0].voiceGain
  assert(gain > last.voiceGain)
  assert.deepEqual((await read()).project, p)
  const changed = structuredClone(p)
  changed.episodes[0].shots[0].voiceGain = gain
  assert.deepEqual(result.candidate, changed)
  for (const [i, c] of audit.entries())
    await call('deliver', { id: c.media }, join(root, i + '.mp4'))
  console.log('PASS only gain changed', gain)
})
