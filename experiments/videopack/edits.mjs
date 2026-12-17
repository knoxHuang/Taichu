// E8. Apply one edit to a closed copy of the sample, verify its exact diff and undo it.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { control } from './control.mjs'
import { request } from '../../dist/shared/client.js'
const root = fs.mkdtempSync('/tmp/taichu-edits-')
const dir = join(root, 'edit')
console.log(root)
fs.cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
const digest = (v) => createHash('sha256').update(v).digest('hex')
const fingerprint = (v) => digest(JSON.stringify(v))
const originals = () => {
  const folder = join(dir, '.taichu-studios/videopack/media')
  return Object.fromEntries(
    fs.readdirSync(folder).map((n) => [n, digest(fs.readFileSync(join(folder, n)))]),
  )
}
function differences(a, b, prefix = '') {
  if (Object.is(a, b)) return []
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return [prefix]
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort()
    .flatMap((k) => differences(a[k], b[k], prefix ? prefix + '.' + k : k))
}
const before = originals()
await control(dir, async ({ read, call, s: session }) => {
  const inspect = async () => {
    const response = await request(dir, {
      op: 'callTool',
      id: crypto.randomUUID(),
      name: 'video_check',
      args: {},
      workspaceId: session.workspaceId,
      epoch: session.epoch,
      revision: session.revision,
    })
    return JSON.parse(response.toolResult).result.result
  }
  const initial = await inspect()
  const original = await read()
  const p = original.project
  const ep = p.episodes[0]
  assert.equal(ep.shots.length, 6)
  assert(ep.shots[3].voice)
  const music = ep.sounds.findIndex((x) => x.role === 'music')
  const other = ep.sounds.find((x) => x.role === 'fx')
  const cases = [
    [
      '对白',
      (doc) => (doc.episodes[0].shots[3].line += ' 我先走了。'),
      ['episodes.0.shots.3.line'],
      [3],
    ],
    [
      '配乐',
      (doc) => (doc.episodes[0].sounds[music].asset = other.asset),
      ['episodes.0.sounds.' + music + '.asset'],
      [],
    ],
    [
      '字幕',
      (doc) => (doc.captions.color = doc.captions.color === 'white' ? 'yellow' : 'white'),
      ['captions.color'],
      [],
    ],
    ['服装', (doc) => (doc.cast[0].look += '，系米色围巾'), ['cast.0.look'], []],
    [
      '排序',
      (doc) => {
        const a = doc.episodes[0].shots
        ;[a[2], a[3]] = [a[3], a[2]]
      },
      undefined,
      [],
    ],
  ]
  const records = []
  for (const [label, change, expected, changed] of cases) {
    const next = structuredClone(p)
    change(next)
    const start = performance.now()
    await call('save', next)
    const after = await read()
    const delta = differences(p, after.project)
    if (expected) assert.deepEqual(delta, expected)
    else
      assert.deepEqual(
        after.project.episodes[0].shots.map((x) => x.id),
        [0, 1, 3, 2, 4, 5].map((i) => ep.shots[i].id),
      )
    assert.deepEqual(after.project, next)
    assert.deepEqual(after.jobs, original.jobs)
    assert.deepEqual(after.assets, original.assets)
    const stable = []
    for (const [i, s] of ep.shots.entries())
      if (!changed.includes(i)) {
        const current = after.project.episodes[0].shots.find((t) => t.id === s.id)
        assert.deepEqual(current, s)
        stable.push([s.id, fingerprint(current)])
      }
    const elapsed = performance.now() - start
    const findings = await inspect()
    const staleVisual = findings
      .filter((row) => row.message.includes('生成依据已变化'))
      .map((row) => row.id)
    const staleVoice = findings
      .filter((row) => row.message.includes('台词或声音已变化'))
      .map((row) => row.id)
    assert.deepEqual(
      staleVisual,
      label === '服装'
        ? ep.shots.filter((s) => s.take && s.cast.includes(p.cast[0].id)).map((s) => s.id)
        : [],
    )
    assert.deepEqual(staleVoice, label === '对白' ? [ep.shots[3].id] : [])
    await call('undo')
    const restored = await read()
    assert.deepEqual(restored.project, p)
    assert.deepEqual(await inspect(), initial)
    records.push({
      label,
      elapsedMs: +elapsed.toFixed(2),
      revision: after.revision,
      delta,
      unchangedShots: stable,
      staleVisual,
      staleVoice,
      extraJobs: 0,
      cost: 0,
      restored: fingerprint(restored.project),
    })
    console.log(
      label,
      delta.length,
      'unchanged',
      stable.length,
      'R',
      after.revision,
      'undo',
      restored.revision,
    )
  }
  fs.writeFileSync(
    join(root, 'results.json'),
    JSON.stringify({ before, baseline: fingerprint(p), records }, null, 2),
  )
})
assert.deepEqual(originals(), before)
console.log('unchanged media', Object.keys(before).length)
