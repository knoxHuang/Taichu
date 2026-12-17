// Re-read a delivered film and the current story through the public client.
// The test uses only an isolated copy and never adopts its counterfactual edit.
import { cpSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/vp-audit-')
console.log(root)
const source = process.argv[2],
  dir = join(root, 'copy')
cpSync(join(source, 'film'), dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
const f = join(source, 'film.mp4')
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, ...args, '-'])
const light = ff(
  '-an',
  '-vf',
  'scale=320:180,crop=6:6:234:40,scale=1:1,format=gray',
  '-f',
  'rawvideo',
)
assert.equal(light.length, 400)
const transitions = []
for (let i = 1; i < 400; i++) if (Math.abs(light[i] - light[i - 1]) > 55) transitions.push(i)
console.log('light transitions', transitions, 'level', light[249], light[250])
assert.deepEqual(transitions, [250])
assert(light[250] > light[249] + 60)
assert.match(readFileSync(join(source, 'film.srt'), 'utf8'), /再见，老朋友。/)
const original = JSON.parse(readFileSync(join(source, 'final.json'))).output
const samples = original.audits.at(-1).samples
assert.equal(samples[1].detail.people[0].raised, 'yes')
assert(samples.every((x) => x.detail.people[0].hands === 'empty'))
assert.match(samples[3].heard, /再见.*老朋友/)
console.log(
  'media',
  samples.map((x) => [x.shot, x.verdict, x.heard, x.mix.result]),
)
await control(dir, async ({ read, call, task }) => {
  const p = (await read()).project
  const e = p.episodes[0]
  const job = await task('storyAudit', { episode: e.id })
  console.log('re-audit', JSON.stringify(job.output))
  assert(
    job.output.relations.some(
      (r) =>
        r.state === '顺序成立' &&
        job.output.events[r.from].shot === 2 &&
        job.output.events[r.to].shot === 3,
    ),
  )
  assert.deepEqual((await read()).project, p)
  const edited = structuredClone(p)
  edited.episodes[0].beats = ['小满挥手', '壁灯亮起']
  edited.episodes[0].shots[1].action = '小满静静站着。'
  edited.episodes[0].shots[2].action = '壁灯亮起。'
  await call('save', edited)
  const missing = await task('storyAudit', { episode: e.id })
  console.log('counterexample', JSON.stringify(missing.output))
  assert.notEqual(missing.output.events[0].state, '有依据')
  assert.equal(missing.output.relations[0].state, '证据不足')
  await call('undo')
  assert.deepEqual((await read()).project, p)
  console.log('PASS independent frames, evidence, omission and undo')
})
