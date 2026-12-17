// Re-run against the exact pre-packaging development project. Never install in the checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { repo, read, put, replace } from './build.mjs'

const input = process.argv[2]
if (!input) throw Error('Supply the original VideoPack.zip')
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
assert.equal(sha(input), '7250b2a0fc1b8736f9cfdf5a7ccf0a4296c688fedc0c0dc39ee65549d6b3bf23')
const root = fs.realpathSync(fs.mkdtempSync('/tmp/taichu-video-return-'))
console.log(root)
const team = join(root, 'VideoPack'),
  next = join(root, 'next'),
  out = join(root, 'candidate')
const app = join(team, '.studio')
const get = (file) => JSON.parse(read(file))
const json = (file, data) => put(file, JSON.stringify(data, null, 2) + '\n')
const env = {
  PATH: process.env.PATH.split(':')
    .filter((p) => !p.startsWith(repo))
    .join(':'),
  HOME: root,
  TAICHU_PI_DIR: 'disabled',
  npm_config_cache: process.env.npm_config_cache ?? join(process.env.HOME, '.npm'),
  npm_config_offline: process.env.npm_config_offline ?? 'false',
  npm_config_update_notifier: 'false',
  npm_config_fund: 'false',
  npm_config_audit: 'false',
}
const profile =
  '(version 1)(allow default)(deny file-read* file-write* (subpath ' + JSON.stringify(repo) + '))'
function run(name, cwd, cmd, reject) {
  const args = cwd === repo ? cmd : ['sandbox-exec', '-p', profile, ...cmd]
  const r = spawnSync(args[0], args.slice(1), { cwd, env, encoding: 'utf8', timeout: 150000 })
  const log = r.stdout + r.stderr
  put(join(root, name + '.log'), log)
  if (r.error) throw r.error
  if (reject) assert(r.status !== null && r.status !== 0 && reject.test(log), log.slice(-1600))
  else assert.equal(r.status, 0, log.slice(-1600))
  console.log(reject ? 'REJECT' : 'OK', name)
}
const history = join(root, 'video-history.mjs')
fs.copyFileSync(join(import.meta.dirname, 'video-history.mjs'), history)
fs.copyFileSync(resolve(input), join(root, 'baseline.zip'))
run('unzip', root, ['unzip', '-q', 'baseline.zip'])
run('export', repo, [process.execPath, 'scripts/studio-project.ts', 'videopack', next])
const lock = (dir) => get(join(dir, 'package-lock.json')).packages['node_modules/taichu']
const old = lock(team),
  fresh = lock(next)
assert.notEqual(old.version, fresh.version)
assert.notEqual(old.integrity, fresh.integrity)
console.log('SDK', old.version, '->', fresh.version)
function sources() {
  const dir = join(team, 'packs')
  return Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true })
      .filter((p) => fs.statSync(join(dir, p)).isFile())
      .sort()
      .map((p) => [p, sha(join(dir, p))]),
  )
}
const original = sources()
const saveSpec = () => ['package.json', 'package-lock.json'].map((p) => [p, read(join(team, p))])
const restore = (spec) => spec.forEach(([p, data]) => put(join(team, p), data))
const previous = saveSpec()
function exercise(label, sdk, build = ['npm', 'test'], release = 1) {
  run(label + '-ci', team, ['npm', 'ci'])
  assert.deepEqual(lock(team), sdk)
  assert.equal(get(join(team, 'node_modules/taichu/package.json')).version, sdk.version)
  run(label + '-types', team, ['npm', 'run', 'typecheck'])
  run(label + '-build', team, build)
  assert.equal(get(join(app, 'package.json')).version, sdk.version)
  if (release === 1) assert.deepEqual(sources(), original)
  run(label, app, [process.execPath, history, label, String(release)])
}
exercise('original', old)
const vendor = fresh.resolved.slice(5)
fs.copyFileSync(join(next, vendor), join(team, vendor))
run('install', team, ['npm', 'install', '--save-dev', './' + vendor])
const upgraded = saveSpec()
const pack = ['node', 'node_modules/taichu/scripts/studio-package.js', '--out', out]
exercise('upgrade', fresh, pack)
restore(previous)
run('stale-sdk', team, ['node', 'check-sdk.mjs', '--installed'], /Installed SDK version mismatch/)
exercise('rollback', old)
restore(upgraded)
exercise('reupgrade', fresh, [...pack.slice(0, -1), join(root, 'repeat')])
const r1 = join(out, 'videopack-r1.tgz')
assert.equal(sha(r1), sha(join(root, 'repeat/videopack-r1.tgz')))
console.log('Reproduced release 1', sha(r1))

// Only this copy requests the extra dependency. Never copy its review to the host.
run('dependency', team, [
  'npm',
  'install',
  '--ignore-scripts',
  '--save-exact',
  '--prefer-offline',
  'fraction.js@5.3.4',
])
const entry = join(team, 'packs/videopack/core/packs/videopack')
const manifest = join(entry, 'manifest.json')
json(manifest, { ...get(manifest), release: 2 })
replace(join(entry, 'index.ts'), /^/, "import Fraction from 'fraction.js'\n")
replace(
  join(entry, 'index.ts'),
  'frames: s.frames,',
  'frames: s.frames, exactSeconds: new Fraction(s.frames, 25).toFraction(),',
)
const review = get(join(team, 'review.json'))
review[0].imports.push('fraction.js')
json(join(team, 'review.json'), review)
replace(
  join(team, 'test.mjs'),
  'assert.equal(summary.result.count, 2)',
  "$&\n  assert.equal(summary.result.shots[0].exactSeconds, '7/5')",
)
run('package-command', team, [
  'npm',
  'pkg',
  'set',
  'scripts.package=' + get(join(next, 'package.json')).scripts.package,
])
exercise('extended', fresh, ['npm', 'run', 'package', '--', '--out', out], 2)
console.log('Candidate release 2', sha(join(out, 'videopack-r2.tgz')))
console.log('COMPLETE SDK upgrade, rollback and packaging')
