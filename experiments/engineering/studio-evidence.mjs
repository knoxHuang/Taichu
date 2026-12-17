// Direct SQLite probe. The experimental record is NOT a command accepted by production.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import { database, sha } from '../../src/core/studio/database.ts'
import { sourcePath, verify } from '../../src/core/studio/files.ts'
import pack from '../../src/core/packs/videopack/index.ts'
import { episode, project, shot } from '../../src/shared/video.ts'

const schema = z.strictObject({
  render: z.string(), sha: z.string().length(64), decision: z.enum(['open', 'resolved']),
})
const prototype = {
  ...pack,
  validResult: (j) => j.method === 'reviewEvidence'
    ? schema.safeParse(j.output).success
    : pack.validResult(j),
}
function latest(db) {
  const row = db.state().jobs.find((x) => x.method === 'reviewEvidence')
  return row && schema.parse(row.output)
}
if (process.argv[2] === '--cold') {
  // Never open an argument as a writable database. Read a private experiment DB in read-only mode.
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(process.argv[3], { readOnly: true, allowExtension: false })
  const j = JSON.parse(db.prepare("select body from jobs where id='decision'").get().body)
  assert.equal(schema.parse(j.output).decision, 'open')
  assert.equal(db.prepare('select count(*) n from commands').get().n, 1)
  db.close()
  process.exit(0)
}
const root = fs.mkdtempSync('/tmp/tc-evidence-')
console.log(root)
const db = database(root, 'sample', 'videopack', prototype)
const job = {
  method: 'reviewEvidence', id: 'decision', command: 'c', created: Date.now(), phase: 'ready',
  label: 'review', target: 'example', provider: 'local', base: 0, cost: 0, progress: 100,
  signature: sha('sample'), output: { render: 'example', sha: sha('bytes'), decision: 'open' },
}
function append(fail) {
  db.transaction(() => {
    db.storeJob(job)
    if (fail) throw Error('between job and receipt')
    db.remember('c', job.signature, { job: job.id })
  })
}
assert.throws(() => append(true), /between/)
assert.equal(latest(db), undefined)
assert.equal(db.replay('c', job.signature), undefined)
append(false)
assert(db.replay('c', job.signature).replayed)
assert.throws(() => db.replay('c', 'other'), /ID_MISMATCH/)
assert.equal(db.head().revision, 0)
assert.equal(db.head().sequence, 1)
assert.throws(() => db.transaction(() => db.storeJob({ ...job, output: {} })), /BAD_OUTPUT/)
assert.equal(latest(db).decision, 'open')
db.close()
execFileSync(process.execPath, [import.meta.filename, '--cold', join(db.root, 'project.sqlite')])
console.log('atomic pair, mismatched retry, invalid evidence and cold read OK')

// Two decisions can have the same document revision. Compare-and-append inside the transaction.
for (const order of [['confirm', 'reject'], ['reject', 'confirm']]) {
  for (const guard of [false, true]) {
    const name = order[0] + (guard ? 'guard' : 'plain')
    const store = database(root, 'sample', name, prototype)
    const decide = (id) => store.transaction(() => {
      if (store.head().revision !== 0) throw Error('wrong revision')
      if (guard && latest(store)) throw Error('newer decision')
      store.storeJob({ ...job, id, command: id, signature: sha(id),
        output: { ...job.output, decision: id === 'confirm' ? 'resolved' : 'open' } })
      store.remember(id, sha(id), { job: id })
    })
    decide(order[0])
    if (guard) assert.throws(() => decide(order[1]), /newer decision/)
    else decide(order[1])
    assert.equal(store.jobs().length, guard ? 1 : 2)
    assert.equal(store.jobs()[0].id, guard ? order[0] : order[1])
    assert.equal(!!store.replay(order[1], sha(order[1])), !guard)
    console.log(name, 'committed', store.jobs().map((j) => j.id))
    store.close()
  }
}

// Compare metadata-only playback with a hash of the descriptor being read.
const bytes = Buffer.from('made for the isolated experiment')
const asset = { bytes: bytes.length, sha: sha(bytes), ext: 'mp4' }
const path = join(db.media, asset.sha + '.mp4')
fs.writeFileSync(path, bytes)
assert.equal(await verify(db, asset), path)
const fd = fs.openSync(path, 'r')
try {
  fs.renameSync(path, path + '.saved')
  fs.writeFileSync(path, Buffer.alloc(bytes.length))
  assert.equal(sourcePath(db, asset), path)
  await assert.rejects(verify(db, asset), /BAD_OUTPUT/)
  assert.equal(createHash('sha256').update(fs.readFileSync(fd)).digest('hex'), asset.sha)
  assert.notEqual(sha(fs.readFileSync(path)), asset.sha)
} finally {
  fs.closeSync(fd)
}
console.log('equal-length substitution passed metadata, failed verification; open fd retained original')

// Save and read the actual production document. Projection only estimates serialization savings.
for (const count of [1, 10, 40]) {
  const box = database(root, 'sample', 'sample' + count, pack)
  const p = project('多集')
  p.episodes = Array.from({ length: count }, (_, i) => ({
    ...episode(i + 1),
    shots: Array.from({ length: 30 }, (_, n) => ({ ...shot(n + 1), action: '望向远处' })),
  }))
  const save = [], read = []
  let state
  for (let i = 0; i < 11; i++) {
    p.episodes.at(-1).shots.at(-1).title = '尾镜' + i
    const a = performance.now()
    box.transaction(() => box.change(i, { data: pack.parse(p, []) }))
    const b = performance.now()
    state = box.state()
    const c = performance.now()
    if (i) { save.push(b - a); read.push(c - b) }
    assert.deepEqual(state.project, p)
  }
  const { episodes, ...rest } = state.project
  const page = { ...rest, index: episodes.map((e) => [e.id, e.name]), selected: episodes.at(-1) }
  assert.deepEqual(page.selected, p.episodes.at(-1))
  const size = (x) => Buffer.byteLength(JSON.stringify(x))
  const median = (xs) => {
    xs.sort((a, b) => a - b)
    return +((xs[4] + xs[5]) / 2).toFixed(2)
  }
  console.log({ episodes: count, bytes: size(state.project), projected: size(page),
    saveMs: median(save), readMs: median(read) })
  box.close()
}
