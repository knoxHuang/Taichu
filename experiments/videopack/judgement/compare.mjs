// Fresh decoding from the exact archived files. No labels are sent to the observer.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { observeCut, diagnose } from '../../../src/core/packs/videopack/review.ts'
const [archive, output] = process.argv.slice(2).map((x) => resolve(x))
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
mkdirSync(output)
const batches = ['shots/batch0', 'shots/batch1', 'shots/batch2', 'challenge/batch0']
const only = process.argv.slice(4)
assert(only.every((key) => batches.includes(key)))
for (const key of only.length ? only : batches) {
  const folder = join(archive, key),
    dir = join(output, key)
  mkdirSync(dir, { recursive: true })
  const p = read(join(folder, 'input.json')),
    ep = p.episodes[0]
  const file = join(folder, 'film.mp4')
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
  const prior = read(join(folder, 'real.json'))
  assert.equal(hash, prior.sha)
  const start = Date.now()
  const report = await observeCut(p, ep, hash).run({
    dir,
    signal: new AbortController().signal,
    source: async () => file,
    read: () => ({ assets: [], jobs: [] }),
    recheck() {},
    progress: console.log,
  })
  const findings = diagnose(ep, report.output)
  for (const [i, s] of report.output.entries()) {
    assert.deepEqual(s.frames, prior.output[i].frames)
    for (let k = 0; k < s.frames.length; k++) {
      const name = i + '-' + k + '.jpg'
      assert(readFileSync(join(dir, name)).equals(readFileSync(join(folder, name))), name)
    }
  }
  writeFileSync(
    join(dir, 'real.json'),
    JSON.stringify({ sha: hash, ms: Date.now() - start, findings, ...report }, null, 2),
  )
  console.log(
    key,
    report.output.map((x) => x.verdict),
  )
}
