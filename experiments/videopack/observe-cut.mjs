// Standalone observation baseline. No editing, network or production grant.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { observeCut, diagnose } from '../../src/core/packs/videopack/review.ts'
const [file, json, episode = '1'] = process.argv.slice(2)
const dir = mkdtempSync('/tmp/taichu-observe-')
console.log(dir)
const path = resolve(file)
const sha = createHash('sha256').update(readFileSync(path)).digest('hex')
const p = JSON.parse(readFileSync(json)).output.candidate
const ep = p.episodes[Number(episode) - 1]
const task = observeCut(p, ep, sha)
const result = await task.run({
  dir,
  signal: new AbortController().signal,
  progress: console.log,
  source: async () => path,
  read: () => ({ assets: [] }),
  recheck() {},
})
const findings = diagnose(ep, result.output)
writeFileSync(join(dir, 'review.json'), JSON.stringify({ sha, ...result, findings }, null, 2))
console.log(result, findings)
