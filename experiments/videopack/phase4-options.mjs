// Compare identity vs names, bounded discovery vs truncation, range reads vs verified windows.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { parseProject } from '../../src/core/packs/videopack/model.ts'
import { project, shot, episode } from '../../src/shared/video.ts'
const tmp = fs.mkdtempSync('/tmp/vp-options-')
console.log(tmp)
const p = project('两封信')
const ep = [1, 2, 3].map(episode)
p.episodes = ep
const rows = [
  ['A', 2, '封好', '已拆'],
  ['B', 3, '封好', '封好'],
  ['A', 1, '封好', '封好'],
  ['A', 4, '已拆', '已读'],
]
function conflicts(events, identity, order) {
  const last = new Map()
  const found = []
  for (const [id, time, enter, leave] of order ? events.toSorted((a, b) => a[1] - b[1]) : events) {
    const k = identity ? id : '信'
    if (last.has(k) && last.get(k) !== enter) found.push(time)
    last.set(k, leave)
  }
  return found
}
assert.deepEqual(conflicts(rows, false, false), [3, 4])
assert.deepEqual(conflicts(rows, true, false), [1, 4])
assert.deepEqual(conflicts(rows, true, true), [])
assert.deepEqual(conflicts([...rows.slice(0, 3), ['A', 4, '封好', '已读']], true, true), [4])
console.log('name / identity / story order', [3, 4], [1, 4], [])
ep[2].shots = Array.from({ length: 120 }, (_, i) => ({
  ...shot(i + 1),
  title: '灯'.repeat(120),
  locked: i === 119,
}))
const saved = JSON.stringify(parseProject(p, []))
const enriched = JSON.parse(saved)
enriched.episodes[2].shots[0].storyOrder = 1
console.log(
  'before migration, extra field accepted?',
  (() => {
    try {
      parseProject(enriched, [])
      return true
    } catch {
      return false
    }
  })(),
)
assert.deepEqual(parseProject(JSON.parse(saved), []), p)

const targets = ep[2].shots.map((s, i) => [s.id, i + 1, s.locked, s.title])
const bytes = (x) => Buffer.byteLength(JSON.stringify(x))
assert(bytes(targets) > 8192)
const pages = []
for (const t of targets) {
  if (!pages.length || bytes([...pages.at(-1), t]) > 6500) pages.push([])
  pages.at(-1).push(t)
}
assert.deepEqual(pages.flat(), targets)
assert.equal(pages.at(-1).at(-1)[1], 120)
assert(pages.every((p) => bytes(p) <= 6500))
console.log(
  '120 references',
  bytes(targets),
  'bytes in',
  pages.length,
  'pages. Need direct selection.',
)
const file = join(tmp, 'stream')
fs.writeFileSync(file, Buffer.alloc(8 * 1024 ** 2, 23))
const hash = (data) => createHash('sha256').update(data).digest('hex')
const good = hash(fs.readFileSync(file))
const fd = fs.openSync(file, 'r')
const chunk = Buffer.alloc(65536)
const start = performance.now()
for (let i = 0; i < 16; i++) assert.equal(hash(fs.readFileSync(file)), good)
const middle = performance.now()
assert.equal(hash(fs.readFileSync(fd)), good)
const stat = fs.fstatSync(fd, { bigint: true })
for (let i = 0; i < 16; i++) {
  assert.equal(fs.readSync(fd, chunk, 0, chunk.length, i * chunk.length), chunk.length)
  assert(chunk.every((b) => b === 23))
}
console.log(
  '16 digests vs 1 digest + 16 checked ranges, ms',
  middle - start,
  performance.now() - middle,
)
fs.writeFileSync(file, Buffer.alloc(Number(stat.size), 9))
assert.equal(fs.statSync(file).size, Number(stat.size))
assert.notEqual(fs.fstatSync(fd, { bigint: true }).ctimeNs, stat.ctimeNs)
assert.notEqual(hash(fs.readFileSync(file)), good)
fs.closeSync(fd)
console.log('open handle alone does not protect in-place writes')
