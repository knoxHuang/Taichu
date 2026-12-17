// Only use freshly produced, trusted video-return fixtures. This is not a package installer.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { repo, read, put, list } from './build.mjs'
import { gzipSync, gunzipSync } from 'node:zlib'

if (![3, 4].includes(process.argv.length)) throw Error('Supply video-return output [locked r1.tgz]')
const input = resolve(process.argv[2])
const root = fs.realpathSync(fs.mkdtempSync('/tmp/taichu-video-integrate-'))
console.log(root)
const empty = join(root, 'empty')
const get = (file) => JSON.parse(read(file))
const write = (file, data) => put(file, JSON.stringify(data, null, 2))
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
function run(name, cwd, ...args) {
  const reject = args.at(-1) instanceof RegExp ? args.pop() : undefined
  const r = spawnSync(args[0], args.slice(1), {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    env: {
      HOME: input,
      PATH: process.env.PATH,
      TAICHU_PI_DIR: 'disabled',
      npm_config_cache: process.env.npm_config_cache ?? join(process.env.HOME, '.npm'),
      npm_config_offline: process.env.npm_config_offline ?? 'false',
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
    },
  })
  if (r.error) throw r.error
  put(join(root, name + '.log'), r.stdout + r.stderr)
  const log = r.stdout + r.stderr
  if (reject) assert(r.status !== 0 && r.status !== null && reject.test(log), log.slice(-1500))
  else assert.equal(r.status, 0, log.slice(-1500))
  console.log(reject ? 'REJECT' : 'OK', name)
  return r.stdout
}
const excluded = [
  'src/core/packs/videopack',
  'src/renderer/video',
  'src/shared/video.ts',
  'src/desktop/videoPolicy.ts',
]
for (const path of [
  'src',
  'scripts',
  'integration',
  'tests',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.check.json',
  'tsconfig.host.json',
])
  fs.cpSync(join(repo, path), join(empty, path), {
    recursive: true,
    filter: (p) => !excluded.some((f) => p === join(repo, f)),
  })
const base = get(join(empty, list))
assert.deepEqual(
  base.map((p) => p.id),
  ['videopack'],
)
write(join(empty, list), [])
for (const path of excluded) assert(!fs.existsSync(join(empty, path)))
run('empty-ci', empty, 'npm', 'ci')
run('empty-types', empty, 'npm', 'run', 'typecheck:host')
run('empty-build', empty, 'npm', 'run', 'build')
const blank = JSON.parse(
  run('empty-open', empty, process.execPath, 'dist/cli.js', 'init', join(root, 'blank')),
)
assert.deepEqual(blank.studios ?? [], [])
assert.deepEqual(blank.diagnostics, [])

// The host checkout contains no video implementation. Use only its maintained commands.
write(join(empty, list), base)
const lock = join(empty, 'integration/packs.lock.json')
const initial = read(lock)
// A rebuilt SDK changes package metadata even when the VideoPack sources are identical.
const repacked = join(input, 'candidate/videopack-r1.tgz')
const r1 = process.argv[3] ? resolve(process.argv[3]) : repacked
const r2 = join(input, 'candidate/videopack-r2.tgz')
const sha = (file) => digest(fs.readFileSync(file))
const npm = (name, ...args) =>
  run(name, empty, 'npm', 'run', 'video:' + args.shift(), '--', ...args)
const build = (name, action, file, ...args) => {
  const dir = join(root, name)
  npm(name, action, file, '--out', dir, ...args)
  assert.equal(get(join(dir, 'integration.json')).videopack.sha256, sha(file))
  assert(!fs.existsSync(join(dir, 'node_modules/taichu')))
  return dir
}
function reject(name, action, file, reason, checksum = sha(file)) {
  const before = read(lock)
  const out = join(root, name)
  npm(name, action, file, '--sha256', checksum, '--out', out, reason)
  assert.equal(read(lock), before)
  assert(!fs.existsSync(join(out, 'integration.json')))
}
function mutate(name, file, before, after) {
  const bytes = gunzipSync(fs.readFileSync(file))
  const at = bytes.indexOf(before)
  assert(at >= 0 && before.length === after.length)
  bytes.write(after, at)
  const path = join(root, name + '.tgz')
  fs.writeFileSync(path, gzipSync(bytes))
  return path
}
assert.equal(get(lock).videopack.active, 1)
assert.equal(
  sha(r1),
  get(lock).videopack.releases.find((r) => r.release === 1)?.sha256,
  'Supply the original locked videopack-r1.tgz after an SDK change',
)
if (sha(repacked) !== sha(r1))
  reject('repacked-r1', 'lock', repacked, /同一发布号内容冲突/)
npm('review-1', 'review', r1)
const one = build('r1', 'integrate', r1)
reject('not-active', 'integrate', r2, /当前锁定摘要/)
reject('hash', 'lock', r2, /已审核的 --sha256/, sha(r1))
const changed = mutate('changed', r1, 'frames: s.frames', 'frames: s.framEs')
reject('reused-release', 'lock', changed, /同一发布号内容冲突/)
reject('future', 'review', mutate('future', r1, '"minHost": 2', '"minHost": 4'), /最低宿主版本/)
reject('sdk-conflict', 'review', mutate('sdk', r1, '"integrity": "sha512-', '"integrity": "sha511-'), /SDK、契约/)
reject('unapproved', 'review', r2, /审核申请与宿主授权不符/)
assert.equal(read(lock), initial)
const oldFiles = ['package.json', 'package-lock.json', list]
const snapshot = () => oldFiles.map((name) => [join(empty, name), read(join(empty, name))])
const restore = (rows) => rows.forEach(([path, body]) => put(path, body))
const previous = snapshot()
// Apply a host-side decision without using the package's review or dependency versions.
const next = structuredClone(base)
next[0].imports.push('fraction.js')
write(join(empty, list), next)
reject('dependency-missing', 'review', r2, /宿主未锁定依赖/)
run(
  'host-dependency',
  empty,
  'npm',
  'install',
  '--package-lock-only',
  '--ignore-scripts',
  '--save-exact',
  '--prefer-offline',
  'fraction.js@5.3.4',
)
const approved = snapshot()
npm('review-2', 'review', r2)
reject(
  'dependency-changed',
  'review',
  mutate('dependency', r2, '"5.3.4"', '"5.3.3"'),
  /依赖与宿主锁文件不符/,
)
reject(
  'bad-tool',
  'lock',
  mutate('broken', r2, "'video_episodes',", "'video_episodex',"),
  /tool contract mismatch/,
)
const two = build('r2', 'lock', r2, '--sha256', sha(r2))
const pins = get(lock).videopack
assert.equal(pins.active, 2)
assert.deepEqual(
  pins.releases.map((r) => r.sha256),
  [sha(r1), sha(r2)],
)
reject('stale', 'integrate', r1, /当前锁定摘要/)
restore(previous)
reject('implicit-rollback', 'lock', r1, /退版请使用/)
const prior = build('rolled-back', 'rollback', r1, '--sha256', sha(r1))
assert.deepEqual(get(lock).videopack, { ...pins, active: 1 })
restore(approved)
const again = build('restored', 'lock', r2, '--sha256', sha(r2))
assert.deepEqual(get(lock).videopack, pins)
for (const [step, dir, release] of [
  ['integrated', one, 1],
  ['update', two, 2],
  ['revert', prior, 1],
  ['restore', again, 2],
])
  run(
    step,
    dir,
    process.execPath,
    join(import.meta.dirname, 'video-history.mjs'),
    step,
    String(release),
    input,
  )
console.log('COMPLETE integrated 1 -> 2 -> 1 -> 2')
