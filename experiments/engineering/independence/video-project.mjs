// The exporter runs in the checkout. Consumer processes cannot read or write that checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'

const repo = fs.realpathSync(resolve(import.meta.dirname, '../../..'))
const root = fs.realpathSync(fs.mkdtempSync('/tmp/taichu-video-project-'))
const cwd = join(root, 'VideoPack')
console.log(root)
const read = (path) => fs.readFileSync(join(cwd, path), 'utf8')
const write = (path, data) => fs.writeFileSync(join(cwd, path), data)
const get = (path) => JSON.parse(read(path))
const profile =
  '(version 1)(allow default)(deny file-read* file-write* (subpath ' + JSON.stringify(repo) + '))'
const env = {
  HOME: root,
  PATH: process.env.PATH.split(':')
    .filter((p) => !p.startsWith(repo))
    .join(':'),
  TAICHU_PI_DIR: 'disabled',
  npm_config_cache: process.env.npm_config_cache ?? join(process.env.HOME, '.npm'),
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_update_notifier: 'false',
  npm_config_offline: process.env.npm_config_offline ?? 'false',
}
function run(name, args, reject) {
  const exporting = name === 'export'
  const [cmd, ...params] = exporting ? args : ['/usr/bin/sandbox-exec', '-p', profile, ...args]
  const result = spawnSync(cmd, params, {
    cwd: exporting ? repo : cwd,
    env: exporting ? { ...env, npm_config_cache: join(root, 'empty-cache') } : env,
    encoding: 'utf8',
    timeout: 120000,
  })
  if (result.error) throw result.error
  const log = result.stdout + result.stderr
  fs.writeFileSync(join(root, name + '.log'), log)
  if (reject)
    assert(result.status !== null && result.status !== 0 && reject.test(log), log.slice(-2000))
  else assert.equal(result.status, 0, log.slice(-2000))
  console.log(reject ? 'REJECT' : 'OK', name)
}
run('export', [process.execPath, 'scripts/studio-project.ts', 'videopack', cwd])
run(
  'checkout-denied',
  [
    process.execPath,
    '-e',
    'require("fs").readFileSync(process.argv[1])',
    join(repo, 'package.json'),
  ],
  /EPERM/,
)
const sdk = () => get('package-lock.json').packages['node_modules/taichu']
const baseline = sdk()
const file = join(cwd, baseline.resolved.slice(5))
const archive = fs.readFileSync(file)
assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), baseline.integrity)
assert.deepEqual(fs.readdirSync(join(cwd, 'packs')), ['videopack'])
assert(!fs.existsSync(join(cwd, 'node_modules')))
run('clean', ['npm', 'ci'])
const files = fs.readdirSync(join(cwd, 'node_modules/taichu'), { recursive: true })
assert(
  !files.some((f) =>
    /videopack|videoPolicy|shared\/video|renderer\/video|(?<!\.d)\.(?:c?ts|tsx)$/.test(f),
  ),
  'Unexpected SDK input',
)
for (const path of ['node_modules', 'node_modules/taichu'])
  assert(!fs.lstatSync(join(cwd, path)).isSymbolicLink())
assert.equal(get('node_modules/taichu/package.json').studioHostVersion, 3)
run('types', ['npm', 'run', 'typecheck'])
run('original', ['npm', 'test'])
fs.appendFileSync(file, 'tampered')
run('corrupt', ['npm', 'ci'], /SDK integrity mismatch|EINTEGRITY/)
fs.writeFileSync(file, archive)

// Only change the delivered copy. The SDK, workspace data and production review remain untouched.
assert(!get('package-lock.json').packages['node_modules/fraction.js'])
run('dependency', [
  'npm',
  'install',
  '--ignore-scripts',
  '--prefer-offline',
  '--save-exact',
  'fraction.js@5.3.4',
])
run('reinstall', ['npm', 'ci'])
const entry = 'packs/videopack/core/packs/videopack/index.ts'
const newer = read(entry).replace(
  'frames: s.frames,',
  'frames: s.frames, exactSeconds: new Fraction(s.frames, 25).toFraction(),',
)
assert.notEqual(newer, read(entry))
write(entry, "import Fraction from 'fraction.js'\n" + newer)
run('unreviewed', ['npm', 'run', 'build'], /index.ts:\d+ -> .*fraction\.js/)
const review = get('review.json')
review[0].imports.push('fraction.js')
write('review.json', JSON.stringify(review, null, 2))
const check = read('test.mjs').replace(
  'assert.equal(summary.result.count, 2)',
  "$&\n  assert.equal(summary.result.shots[0].exactSeconds, '7/5')",
)
assert.notEqual(check, read('test.mjs'))
write('test.mjs', check)
run('extended', ['npm', 'test'])
assert.deepEqual(sdk(), baseline)
assert.deepEqual(fs.readFileSync(file), archive)
console.log('COMPLETE', baseline.version, '35 frames = 7/5 s')
