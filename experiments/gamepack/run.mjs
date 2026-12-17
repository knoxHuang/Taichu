import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { toolCatalog } from '../../src/core/toolCatalog.ts'
import { operation } from '../../src/core/defineOperation.ts'
import { z } from 'zod'

const dir = fs.mkdtempSync('/tmp/taichu-spring-')
console.log(dir)
const godot = process.env.GODOT || '/Applications/Godot.app/Contents/MacOS/Godot'
const src = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8')
const put = (name, data) => fs.writeFileSync(dir + '/' + name, data)
const get = (name) => fs.readFileSync(dir + '/' + name, 'utf8')
const hash = (name) => createHash('sha256').update(get(name)).digest('hex')
for (const file of ['project.godot', 'arena.gd', 'pad.gd', 'pad.tscn', 'arena.tscn']) put(file, src(file))
const baseline = ['pad.tscn', 'arena.tscn'].map(hash)
const run = (...args) => {
  const result = spawnSync(godot, ['--headless', '--fixed-fps', '60', '--path', dir, ...args], {
    encoding: 'utf8',
    cwd: dir,
    timeout: 12000,
    env: { ...process.env, HOME: dir },
  })
  assert.equal(result.status, 0, String(result.error || result.stderr))
  assert.doesNotMatch(result.stderr, /ERROR|SCRIPT ERROR/)
  return result.stdout
}
console.log(run('--version').trim())
const samples = {}
const west = 'West/Pad',
  east = 'East/Pad'
function sample(id, ...args) {
  const line = run(...args)
    .split('\n')
    .find((s) => s.startsWith('RESULT '))
  const result = JSON.parse(line.slice(7))
  assert.equal(result.frames.length, 80)
  put(id + '.json', JSON.stringify(result))
  samples[id] = result
  console.log(id, JSON.stringify(result.summary))
  return result
}
const base = sample('base')
for (const [id, side, n] of [
  ['weak', 'West', 420],
  ['local', 'West', 480],
  ['high', 'West', 540],
  ['right', 'East', 480],
  ['rightHigh', 'East', 540],
  ['both', 'shared', 480],
]) {
  put('pad.tscn', side === 'shared' ? src('pad.tscn').replace('360', String(n)) : src('pad.tscn'))
  const marker = 'parent="' + side + '" instance=ExtResource("2")]'
  put('arena.tscn', src('arena.tscn').replace(marker, marker + '\nlaunch = ' + n))
  const digest = hash('arena.tscn')
  const result = sample(id)
  if (id === 'local') {
    const raw = sample('raw', '--', '--raw')
    assert.deepEqual(
      raw.summary[west].events.map((e) => e[0]),
      ['star', 'star'],
    )
    assert.deepEqual(raw.summary[west].contacts, result.summary[west].contacts)
    assert.deepEqual(sample('reopen'), result)
    assert.equal(hash('arena.tscn'), digest)
    put('arena.tscn', get('arena.tscn') + '\n; another edit\n')
    const undo = () => {
      if (hash('arena.tscn') !== digest) return false
      put('arena.tscn', src('arena.tscn'))
      return true
    }
    const newer = hash('arena.tscn')
    assert.equal(undo(), false)
    assert.equal(hash('arena.tscn'), newer)
    console.log('stale undo refused')
  }
}
const events = (id, k) => samples[id].summary[k].events.map((e) => e[0])
for (const [id, a, b] of [
  ['base', [], []],
  ['weak', [], []],
  ['local', ['star'], []],
  ['high', ['star', 'bell'], []],
  ['both', ['star'], ['star']],
  ['right', [], ['star']],
  ['rightHigh', [], ['star', 'bell']],
]) {
  assert.deepEqual(events(id, west), a)
  assert.deepEqual(events(id, east), b)
  assert.deepEqual(samples[id].frames.at(-1), base.frames.at(-1))
}
assert.deepEqual(
  samples.local.frames.map((f) => f[east]),
  base.frames.map((f) => f[east]),
)
assert.deepEqual(
  samples.both.frames.map((f) => f[west]),
  samples.local.frames.map((f) => f[west]),
)
for (const file of ['pad.tscn', 'arena.tscn']) put(file, src(file))
assert.deepEqual(['pad.tscn', 'arena.tscn'].map(hash), baseline)
assert.deepEqual(sample('restored'), base)
run('--', '--owner')
const saved = get('snapshot.tscn')
assert.match(saved, /name="Owned"/)
assert.doesNotMatch(saved, /name="Transient"/)
console.log('packed: Owned only')
// Isolate only the real catalog's receipt checks with a local, read-only provider double.
const state = { epoch: 1, workspaceId: 'lab', revision: 1, catalogRevision: 1 }
const host = {
  snapshot: () => state,
  studioTools: async () => [{
    owner: 'lab',
    review: {id:'lab', action:'lab',tools:[{name:'lab_read',version:1,effect:'read'}]},
    check: () => {},
    ops: [operation(
      'lab_read',
      'Spring probe',
      'read',
      z.strictObject({ format: z.enum(['frames', 'summary']) }),
      ({ format }) => samples.local[format],
    )],
  }],
}
const catalog = await toolCatalog(host, { ...state }, new AbortController().signal)
for (const format of ['summary', 'frames']) {
  const bytes = Buffer.byteLength(JSON.stringify(samples.local[format]))
  console.log(format, bytes)
  if (format === 'frames')
    await assert.rejects(catalog.invoke('long', 'lab_read', { format }), /TOOL_OUTPUT_LIMIT/)
  else
    assert.deepEqual(
      JSON.parse(await catalog.invoke('short', 'lab_read', { format })).result,
      samples.local.summary,
    )
}
state.revision++
await assert.rejects(catalog.invoke('old', 'lab_read', { format: 'summary' }), /CHANGED/)
console.log('catalog: summary accepted, full refused, stale refused')
if (process.argv.includes('--model')) {
  const root = process.env.LOCAL_AI || process.env.HOME + '/.taichu/local-ai'
  execFileSync(root + '/python/bin/python', [fileURLToPath(new URL('judge.py', import.meta.url)), root], {
    cwd: dir,
    timeout: 240000,
    env: { ...process.env, HOME: dir, HF_HUB_OFFLINE: '1' },
    stdio: 'inherit',
  })
}
