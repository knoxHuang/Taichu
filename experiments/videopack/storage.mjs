// E1. Compare a whole document, immutable fragments and row transactions.
// Each run owns an empty directory. A fresh process checks both interruption and reopen.
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
const [, , kind, size, action] = process.argv
const doc = (n, v) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'shot-' + i,
    text: '一个工匠在木桌前整理拆散的表盘。'.repeat(8),
    frames: 100 + (i % 3),
    reference: 'a'.repeat(64),
    v: i === 3 ? v : 0,
  }))
const encode = JSON.stringify
const get = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const put = (f, data) => fs.writeFileSync(f, encode(data), { flush: true })
function store() {
  if (kind === 'sqlite') {
    const db = new DatabaseSync('work.db')
    db.exec(
      'PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS shots(id INTEGER PRIMARY KEY, data TEXT);CREATE TABLE IF NOT EXISTS root(rev INTEGER);',
    )
    const rev = () => db.prepare('SELECT rev FROM root').get()?.rev ?? -1
    return {
      open: () =>
        db
          .prepare('SELECT data FROM shots ORDER BY id')
          .all()
          .map((r) => JSON.parse(r.data)),
      commit: (v, rows, crash) => {
        db.exec('BEGIN IMMEDIATE')
        if (rev() !== v - 1) {
          db.exec('ROLLBACK')
          return false
        }
        const insert = db.prepare('INSERT OR REPLACE INTO shots VALUES(?,?)')
        for (const [i, row] of rows.entries()) if (v === 0 || i === 3) insert.run(i, encode(row))
        db.exec('DELETE FROM root; INSERT INTO root VALUES(' + v + ')')
        if (crash) process.exit(42)
        db.exec('COMMIT')
        return true
      },
    }
  }
  const ref = () => (fs.existsSync('current') ? get('current') : { rev: -1 })
  const chunks = kind === 'chunks'
  return {
    open: () => (chunks ? ref().rows.map(get) : ref().rows),
    commit: (v, rows, crash) => {
      if (ref().rev !== v - 1) return false
      if (chunks)
        rows = rows.map((row, i) => {
          const path = i + '-' + (i === 3 ? v : 0)
          if (v === 0 || i === 3) put(path, row)
          return path
        })
      put('tmp', { rev: v, rows })
      if (crash) process.exit(42)
      fs.renameSync('tmp', 'current')
      return true
    },
  }
}
if (!kind) {
  const root = fs.mkdtempSync('/tmp/taichu-storage-')
  console.log(root)
  for (const n of [6, 60, 600])
    for (const mode of ['json', 'chunks', 'sqlite']) {
      const cwd = join(root, mode + '-' + n)
      fs.mkdirSync(cwd)
      for (const step of ['write', 'crash', 'reopen']) {
        const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), mode, n, step], {
          cwd,
          encoding: 'utf8',
        })
        assert.equal(r.status, step === 'crash' ? 42 : 0, r.stderr)
        if (r.stdout) console.log(r.stdout.trim())
      }
    }
} else {
  const n = Number(size),
    s = store(),
    loops = 15
  if (action === 'crash') s.commit(loops + 1, doc(n, loops + 1), true)
  if (action === 'reopen') {
    assert.deepEqual(s.open(), doc(n, loops))
    assert(!s.commit(loops, doc(n, loops)))
    assert.deepEqual(s.open(), doc(n, loops))
    console.log(
      JSON.stringify({
        kind,
        n,
        crashRecovery: true,
        rejectStale: true,
        digest: createHash('sha256').update(encode(s.open())).digest('hex'),
      }),
    )
  } else {
    const read = [],
      write = [],
      start = performance.now()
    assert(s.commit(0, doc(n, 0)))
    const init = performance.now() - start
    for (let i = 1; i <= loops; i++) {
      const t = performance.now(),
        rows = s.open()
      read.push(performance.now() - t)
      assert.deepEqual(rows, doc(n, i - 1))
      rows[3].v = i
      const w = performance.now()
      assert(s.commit(i, rows))
      write.push(performance.now() - w)
    }
    const median = (a) => +a.sort((a, b) => a - b)[Math.floor(a.length / 2)].toFixed(3)
    const files = fs.readdirSync('.')
    console.log(
      JSON.stringify({
        kind,
        n,
        init: +init.toFixed(3),
        open: median(read),
        write: median(write),
        files: files.length,
        bytes: files.reduce((t, f) => t + fs.statSync(f).size, 0),
        maxRSS: process.resourceUsage().maxRSS,
      }),
    )
  }
}
