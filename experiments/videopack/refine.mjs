// Natural-language, user-scoped director proposals against a closed copy of the sample.
// An off-target suggestion is recorded, never auto-approved.
import { control } from './control.mjs'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
const root = fs.mkdtempSync('/tmp/tcv-assist-')
console.log(root)
const dir = join(root, 'work')
fs.cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
const report = []
await control(dir, async ({ read, call, task }) => {
  const initial = await read()
  const p = initial.project,
    e = p.episodes[0],
    s = e.shots[3]
  assert(initial.services?.model)
  assert.equal(p.name, '留灯')
  assert.deepEqual(
    e.shots.map((x) => x.frames),
    [100, 125, 100, 150, 125, 150],
  )
  const cases = [
    {
      q: {
        scope: 'range',
        start: 325,
        end: 475,
        field: 'movement',
        instruction: '把这段的运镜改为“缓慢推进”，其他内容不动。',
      },
      set: 'movement',
      value: '缓慢推进',
    },
    {
      q: {
        scope: 'dialogue',
        focus: s.id,
        field: 'line',
        instruction: '只改这句台词，改成“爸，我走了。”保留画面和配音素材。',
      },
      set: 'line',
      value: '爸，我走了。',
    },
    {
      q: {
        scope: 'cast',
        focus: p.cast[0].id,
        field: 'read',
        instruction: '检查林在不同镜头的服装设定是否一致，说明需要我看画面核对的细节。',
      },
    },
    { q: { scope: 'episode', field: 'seconds', instruction: '让那个镜头多停一下。' } },
  ]
  for (const { q, set, value } of cases) {
    const before = await read()
    const job = await task('direct', { episode: e.id, ...q })
    const raw = await read()
    assert.deepEqual(raw.project, p)
    assert.equal(raw.jobs.length, before.jobs.length + 1)
    assert.equal(raw.revision, before.revision)
    const edits = job.output.edits
    const expected = set
      ? edits.length === 1 &&
        edits[0].shot === s.id &&
        edits[0].field === set &&
        edits[0].after === value
      : edits.length === 0
    const result = {
      q,
      model: before.services.model,
      elapsed: job.ended - job.started,
      output: job.output,
      structuralMatch: expected,
      applied: false,
    }
    if (set && expected) {
      const target = structuredClone(p)
      target.episodes[0].shots[3][set] = value
      await call('approve', { job: job.id })
      const next = await read()
      assert.deepEqual(next.project, target)
      assert.deepEqual(next.assets, before.assets)
      await call('undo')
      await assert.rejects(call('approve', { job: job.id }), /过期/)
      assert.deepEqual((await read()).project, p)
      result.applied = true
    }
    report.push(result)
    fs.writeFileSync(join(root, 'checks.json'), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(result))
  }
})
