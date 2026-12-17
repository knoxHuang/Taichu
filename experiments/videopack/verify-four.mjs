// Cross-check the formal film, the quiet-voice copy and independent control labels.
// Uses no network or models. Inputs are the run directories documented in the index.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { shotCriteria } from '../../src/shared/video.ts'
import { assess } from '../../src/core/packs/videopack/acceptance.ts'
import { reconcile } from '../../src/core/packs/videopack/inspection.ts'
const [film, copy, truth, observations] = process.argv.slice(2)
const json = (...parts) => JSON.parse(readFileSync(join(...parts)))
const result = json(film, 'final.json').output
const p = result.candidate
const ep = p.episodes[0]
const samples = result.audits[0].samples
assert.equal(result.queue.length, 13)
assert(
  samples.every(
    (x, i) => x.shot === i + 1 && x.frames[0] === 100 * i && x.frames.at(-1) === 100 * i + 99,
  ),
)
const gaze = samples[3]
const reviewed = assess(shotCriteria(p, ep.shots[3]), {
  observed: gaze.observed,
  heard: gaze.heard,
  verdict: gaze.verdict,
  reason: gaze.reason,
})
assert.equal(reviewed.verdict, '存疑')
assert.equal(gaze.mix.result, '可辨')
assert.equal(gaze.heard, '再见，老朋友。')
console.log('Last shot, same readings, updated evidence guard', reviewed.verdict, gaze.mix.result)
const ff = (file, args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, ...args, '-'], {
    maxBuffer: 3000000,
  })
const before = join(copy, '0.mp4'),
  after = join(copy, '1.mp4')
const frames = (f) =>
  ff(f, ['-an', '-f', 'framemd5'])
    .toString()
    .split('\n')
    .filter((x) => x && !x.startsWith('#'))
assert.equal(frames(before).length, 100)
assert.deepEqual(frames(before), frames(after))
function loudness(f) {
  const samples = ff(f, ['-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le'])
  let total = 0
  for (let i = 0; i < samples.length; i += 4) total += samples.readFloatLE(i) ** 2
  return 10 * Math.log10(total / (samples.length / 4))
}
const change = loudness(after) - loudness(before)
console.log('100 frames identical, audio delta (dB)', change)
assert(Math.abs(change - 12.04) < 0.2)
if (observations) {
  for (const [name, batches] of [
    ['shots', 3],
    ['challenge', 1],
  ]) {
    const labels = json(truth, name, 'truth.json')
    const rows = Array.from(
      { length: batches },
      (_, i) => json(observations, name, 'batch' + i, 'real.json').output,
    ).flat()
    assert.equal(rows.length, labels.length)
    const scores = { 是: 0, 否: 0, 未知: 0 }
    for (const [i, row] of rows.entries()) {
      const { text, conflict } = reconcile(row.blind, row.detail)
      const verdict = conflict
        ? '存疑'
        : assess(row.criteria, { observed: text, verdict: '存疑', reason: '', heard: row.heard })
            .verdict
      assert.equal(verdict, row.verdict, 'Fresh result diverged on replay ' + name + ' ' + (i + 1))
      if ({ 符合: '是', 缺失: '否', 存疑: '未知' }[row.verdict] === labels[i].expected)
        scores[labels[i].expected]++
      else console.log('MISMATCH', i + 1, labels[i].expected, row.verdict, row.reason)
    }
    console.log(name, rows.length, scores)
  }
}
