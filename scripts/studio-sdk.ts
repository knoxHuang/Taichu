// Emit a clean host from its entry points. No professional source or compiled package in the kit.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { studioHostVersion } from './bundle-actions.ts'
import { reviews, resources } from './assemble.ts'
import { copyPack, paths } from './team.ts'
import { boundaries } from './studio-boundary.ts'
import { validReview } from '../src/core/publicTools.ts'

if (process.argv.length !== 3) throw Error('npm run studio:sdk -- NEW_DIRECTORY')
const root = resolve(process.argv[2])
fs.mkdirSync(root, { mode: 0o700 })
const kit = join(root, 'kit')
const studios = reviews('scripts/reviewed-actions.json').filter((e) => typeof e !== 'string')
boundaries(studios)
const ignores = new Set<string>()
for (const studio of studios) {
  if (!validReview(studio)) throw Error('Invalid studio')
  copyPack('src', join(root, 'packs', studio.id), studio)
  for (const file of paths(studio)) ignores.add(resolve('src', file))
}
fs.writeFileSync(join(root, 'review.json'), JSON.stringify(studios, null, 2))
const config = join(root, 'host.json')
fs.writeFileSync(
  config,
  JSON.stringify({
    extends: resolve('tsconfig.json'),
    include: [],
    compilerOptions: {
      rootDir: process.cwd(),
      outDir: kit,
      declaration: true,
      typeRoots: [resolve('node_modules/@types')],
    },
    files: [
      'scripts/studio-test.ts',
      'scripts/studio-package.ts',
      'scripts/team.ts',
      'src/studio.ts',
      'src/core/main.ts',
      'src/core/recordWorker.ts',
      'src/cli.ts',
      'src/mcp.ts',
      'src/desktop/main.ts',
      'src/desktop/preload.cts',
      'src/desktop/start.ts',
      'src/renderer/main.tsx',
      'src/renderer/extensions/Standalone.tsx',
    ].map((f) => resolve(f)),
  }),
)
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', config], {
  stdio: 'inherit',
})
fs.unlinkSync(config)
for (const path of ignores) {
  const output = join(kit, 'src', path.slice(resolve('src').length).replace(/\.ts$/, '.js'))
  if (fs.existsSync(output)) throw Error('Host depends on studio: ' + output)
}
resources(resolve('src/renderer'), join(kit, 'src/renderer'), ignores)
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
pkg.studioHostVersion = studioHostVersion
pkg.studioContractVersion = 1
pkg.exports['./studio'].types = './src/studio.d.ts'
pkg.exports['./studio'].default = './src/studio.js'
pkg.exports['./testing'] = './scripts/studio-test.js'
pkg.scripts = { inspect: 'node scripts/team.js --inspect' }
fs.copyFileSync('docs/Studio-START.md', join(kit, 'START.md'))
fs.cpSync('.agents/skills/taichu-create-capability', join(kit, 'skills/taichu-create-capability'), {
  recursive: true,
})
fs.writeFileSync(join(kit, 'package.json'), JSON.stringify(pkg, null, 2))
for (const file of ['package-lock.json', 'tsconfig.json']) fs.copyFileSync(file, join(kit, file))
console.log('Studio SDK', root)
