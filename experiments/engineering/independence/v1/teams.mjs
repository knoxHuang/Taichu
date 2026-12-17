// Rebuild both blind submissions with this checkout's SDK. Keep the original archives untouched.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'

if (process.argv.length !== 3) throw Error('Supply the extracted Taichu-Contract-v1 directory')
const repo = resolve(import.meta.dirname, '../../../..')
const root = fs.realpathSync(fs.mkdtempSync('/tmp/taichu-joint-'))
console.log(root)
const run = (cwd, cmd, ...args) =>
  execFileSync(cmd, args, {
    cwd,
    env: { HOME: root, PATH: process.env.PATH, TAICHU_PI_DIR: 'disabled', npm_config_offline: 'true' },
    stdio: 'inherit',
    timeout: 120000,
  })

const sdk = join(root, 'sdk')
const packs = join(root, 'packs')
const app = join(root, 'app')
const review = join(root, 'review.json')
const entries = []
for (const [name, expected] of [
  ['VideoPack', '4445b2085e3112b48456ac9662516bc7bd7e465cef183d8a3c4097d7dd904676'],
  ['GamePack', '0d0e4d4bd1daa705e3e1aaed691c67105e97bcfbfd98f55a1738a28f1b21b9dd'],
]) {
  const file = resolve(process.argv[2], name + '.zip')
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), expected)
  run(root, 'unzip', '-q', file, name + '/packs/*', name + '/review.json')
  entries.push(...JSON.parse(fs.readFileSync(join(root, name, 'review.json'), 'utf8')))
  fs.cpSync(join(root, name, 'packs'), packs, { recursive: true, force: false, errorOnExist: true })
}
fs.writeFileSync(review, JSON.stringify(entries))
run(repo, process.execPath, 'scripts/studio-sdk.ts', sdk)
const kit = join(sdk, 'kit')
fs.symlinkSync(join(repo, 'node_modules'), join(kit, 'node_modules'))
run(root, process.execPath, join(kit, 'scripts/team.js'), review, packs, app)
run(app, 'npm', 'run', 'test:saved')
for (const file of ['blind.mjs', 'oracle.json'])
  fs.copyFileSync(join(import.meta.dirname, file), join(app, file))
run(app, process.execPath, 'blind.mjs')
