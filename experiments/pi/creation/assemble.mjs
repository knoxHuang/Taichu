// Build the test-only two-pack app with the current, unmodified Host SDK.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(process.argv[2])
assert(!fs.existsSync(root))
const node = (args, cwd = process.cwd()) =>
  execFileSync(process.execPath, args, { cwd, stdio: 'inherit' })
node(['scripts/studio-sdk.ts', root])
fs.symlinkSync(fs.realpathSync('node_modules'), join(root, 'kit/node_modules'))
const source = 'experiments/engineering/independence/podcast'
const pack = join(root, 'packs/podcast')
fs.cpSync(join(source, 'packs/podcast'), pack, { recursive: true })
const core = join(pack, 'core/packs/podcast')
fs.copyFileSync(new URL('./podcast.ts', import.meta.url), join(core, 'create.ts'))
const main = join(core, 'index.ts')
fs.writeFileSync(
  main,
  "import { create } from './create.ts'\n" +
    fs.readFileSync(main, 'utf8').replace('export default {', 'export default { create,'),
)
const manifest = join(core, 'manifest.json')
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
fs.writeFileSync(manifest, JSON.stringify({ ...read(manifest), minHost: 7, release: 3 }))
const [podcast] = read(join(source, 'review.json'))
podcast.create = {
  description:
    '创建播客节目，设置播客节目音量。用户只要求创建播客节目也调用它，由它追问缺少的音量。不处理视频、剧本或录音。',
}
fs.writeFileSync(
  join(root, 'both.json'),
  JSON.stringify([...read(join(root, 'review.json')), podcast]),
)
node(['kit/scripts/team.js', 'both.json', 'packs', 'app'], root)
