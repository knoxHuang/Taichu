// Measure the shipping full-document save path separately from the storage-only comparison.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
import { project, episode, shot } from '../../dist/shared/video.js'
const root = fs.mkdtempSync('/tmp/tcv-scale-')
console.log(root)
const digest = (v) => createHash('sha256').update(v).digest('hex')
const ms = (t) => +(performance.now() - t).toFixed(2)
const median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]
const store = (directory) => join(directory, '.taichu-studios/videopack/project.sqlite')
for (const n of [6, 60, 600]) {
  const dir = join(root, String(n))
  const p = project('远山')
  p.episodes = Array.from({ length: Math.ceil(n / 100) }, (_, k) => {
    const e = episode(k + 1)
    e.shots = Array.from({ length: Math.min(100, n - 100 * k) }, (_, i) => ({
      ...shot(i + 1),
      action: '远山前，晨雾在树枝之间升起。',
      line: '再等一会。',
    }))
    return e
  })
  let reference
  const sizes = { n, serialized: Buffer.byteLength(JSON.stringify(p)) }
  await control(dir, async ({ read, call, s }) => {
    const rss = () =>
      +execFileSync('ps', ['-o', 'rss=', '-p', String(s.pid)])
        .toString()
        .trim()
    const t = performance.now()
    await call('save', p)
    sizes.create = ms(t)
    const open = [],
      commit = []
    for (let i = 0; i < 10; i++) {
      const a = performance.now()
      const state = await read()
      open.push(ms(a))
      assert.deepEqual(state.project, p)
      p.episodes.at(-1).shots.at(-1).action = '第' + i + '次，只改尾镜。'
      const b = performance.now()
      await call('save', p, undefined, undefined, state.revision)
      commit.push(ms(b))
    }
    sizes.readMedian = median(open)
    sizes.saveMedian = median(commit)
    sizes.rssKiB = rss()
    await call('undo')
    assert.equal((await read()).project.episodes.at(-1).shots.at(-1).action, '第8次，只改尾镜。')
    await call('redo')
    reference = (await read()).project
    assert.deepEqual(reference, p)
  })
  sizes.sqliteBytes = fs.statSync(store(dir)).size
  const start = performance.now()
  await control(dir, async ({ read, call }) => {
    const state = await read()
    sizes.restart = ms(start)
    assert.deepEqual(state.project, reference)
    assert.equal(state.revision, 13)
    await assert.rejects(call('save', p, undefined, undefined, 11), /CONFLICT/)
    assert.deepEqual((await read()).project, reference)
  })
  console.log(JSON.stringify(sizes))
}
if (process.argv[2]) {
  const backup = join(root, 'backup'),
    copy = join(root, 'new-path')
  fs.cpSync(resolve(process.argv[2]), backup, {
    recursive: true,
    filter: (p) => !p.endsWith('.taichu.lock'),
  })
  fs.cpSync(backup, copy, { recursive: true })
  const copyDigest = (folder) => digest(fs.readFileSync(store(folder)))
  const before = copyDigest(backup)
  assert.equal(before, copyDigest(copy))
  const db = new DatabaseSync(store(copy))
  db.exec('PRAGMA user_version=99')
  db.close()
  const incompatible = copyDigest(copy)
  await control(copy, async ({ read }) => {
    await assert.rejects(read(), /VERSION/)
  })
  assert.equal(incompatible, copyDigest(copy))
  fs.copyFileSync(store(backup), store(copy))
  await control(copy, async ({ read, call }) => {
    const state = await read()
    const a = state.assets.find((a) => !a.internal && a.kind === 'video')
    assert(a)
    const dest = join(root, 'backup-test.' + a.ext)
    await call('deliver', { id: a.id }, dest)
    assert.equal(digest(fs.readFileSync(dest)), a.id)
    console.log('restored', state.revision, state.assets.length, a.id, 'unknown schema refused')
  })
  assert.equal(before, copyDigest(backup))
  const damaged = new DatabaseSync(store(copy))
  const job = damaged
    .prepare(
      "SELECT id,body FROM jobs WHERE json_extract(body,'$.method')='write' AND json_extract(body,'$.phase')='ready' LIMIT 1",
    )
    .get()
  if (job) {
    const body = JSON.parse(job.body)
    body.output = { name: 'incomplete' }
    damaged.prepare('UPDATE jobs SET body=? WHERE id=?').run(JSON.stringify(body), job.id)
  }
  damaged.close()
  if (job)
    await control(copy, async ({ read }) => {
      const { jobs, project } = await read()
      const broken = jobs.find((j) => j.id === job.id)
      assert(project && broken.phase === 'failed' && !broken.output)
      assert(jobs.some((j) => j.phase === 'ready'))
      console.log('invalid candidate isolated', broken.detail)
    })
  assert.equal(before, copyDigest(backup))
}
