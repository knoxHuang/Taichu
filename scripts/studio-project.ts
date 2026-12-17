// Export one editable Studio and a local npm dependency. Keep the original kit format intact.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { reviews } from './assemble.ts'
import { studioWindow } from './team.ts'

const [id, target, ...extra] = process.argv.slice(2)
if (!id || !target || extra.length || !/^[a-z][a-z0-9-]{0,47}$/.test(id))
  throw Error('npm run studio:project -- STUDIO_ID NEW_DIRECTORY')
const root = resolve(target)
const template = join('studios', id)
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
const project = read(join(template, 'package.json'))
if (project.name !== id) throw Error('Unexpected project: ' + id)
fs.mkdirSync(root, { mode: 0o700 })
const temp = fs.mkdtempSync(join(tmpdir(), 'taichu-sdk-'))
try {
  const release = join(temp, 'release')
  execFileSync(process.execPath, ['scripts/studio-sdk.ts', release], { stdio: 'inherit' })
  const studio = reviews(join(release, 'review.json')).find(
    (r) => typeof r !== 'string' && r.id === id,
  )
  if (!studio) throw Error('Missing Studio review: ' + id)
  write(join(root, 'review.json'), [studio])
  fs.cpSync(join(release, 'packs', id), join(root, 'packs', id), { recursive: true })
  for (const name of ['README.md', 'test.mjs', 'desktop.mjs'])
    fs.copyFileSync(join(template, name), join(root, name))
  fs.copyFileSync('scripts/check-sdk.mjs', join(root, 'check-sdk.mjs'))
  fs.writeFileSync(join(root, '.gitignore'), 'node_modules/\n.studio/\n')
  // Resolve v1 relative imports in the editable tree before the first build.
  fs.writeFileSync(join(root, 'window.d.ts'), studioWindow)
  const config = read('tsconfig.json')
  delete config.compilerOptions.rootDir
  delete config.compilerOptions.outDir
  config.compilerOptions.noEmit = true
  config.compilerOptions.rootDirs = ['packs/' + id, 'node_modules/taichu/src']
  config.include = ['packs/' + id, 'window.d.ts']
  write(join(root, 'tsconfig.json'), config)

  const kit = join(release, 'kit')
  const sdk = read(join(kit, 'package.json'))
  sdk.exports['./studio'].default = './src/studio.js'
  sdk.exports['./testing'] = './scripts/studio-test.js'
  sdk.studioContractVersion = 1
  // The assembled host and the Studio run in the same project. Pin their shared runtime.
  const versions = { ...sdk.dependencies, ...sdk.devDependencies }
  sdk.peerDependencies = {}
  for (const name of [
    '@modelcontextprotocol/client',
    '@modelcontextprotocol/server',
    'jiti',
    'lucide-react',
    'react-markdown',
    'yaml',
    'zod',
    '@types/node',
    '@types/react',
    '@types/react-dom',
    'electron',
    'react',
    'react-dom',
    'typescript',
    'vite',
  ]) {
    if (!versions[name]) throw Error('Missing host dependency: ' + name)
    sdk.peerDependencies[name] = versions[name]
  }
  delete sdk.dependencies
  delete sdk.devDependencies
  delete sdk.scripts
  delete sdk.version
  fs.unlinkSync(join(kit, 'package-lock.json'))
  write(join(kit, 'package.json'), sdk)
  const hash = createHash('sha256')
  for (const path of fs.readdirSync(kit, { recursive: true, encoding: 'utf8' }).sort()) {
    const file = join(kit, path)
    if (fs.statSync(file).isFile())
      hash.update(path + '\0').update(createHash('sha256').update(fs.readFileSync(file)).digest())
  }
  sdk.version = '0.0.0-dev.h' + hash.digest('hex').slice(0, 16)
  write(join(kit, 'package.json'), sdk)
  const vendor = join(root, 'vendor')
  fs.mkdirSync(vendor)
  const npm = (cwd: string, ...args: string[]) =>
    execFileSync('npm', [...args, '--ignore-scripts', '--offline', '--no-audit', '--no-fund'], {
      cwd,
      encoding: 'utf8',
    })
  const [archive] = JSON.parse(npm(kit, 'pack', '--json', '--pack-destination', vendor))
  project.devDependencies = {
    ...project.devDependencies,
    taichu: 'file:vendor/' + archive.filename,
  }
  write(join(root, 'package.json'), project)
  // Seed the local package too. Otherwise npm re-fetches peer manifests even with a full host lock.
  const seed = read('package-lock.json')
  delete seed.version
  seed.name = project.name
  seed.packages[''] = {
    name: project.name,
    dependencies: project.dependencies,
    devDependencies: project.devDependencies,
  }
  seed.packages['node_modules/taichu'] = {
    version: sdk.version,
    resolved: project.devDependencies.taichu,
    integrity: archive.integrity,
    dev: true,
    peerDependencies: sdk.peerDependencies,
    engines: sdk.engines,
  }
  write(join(root, 'package-lock.json'), seed)
  npm(root, 'install', '--package-lock-only')
  const locked = read(join(root, 'package-lock.json')).packages['node_modules/taichu']
  if (locked?.integrity !== archive.integrity || locked?.version !== sdk.version)
    throw Error('SDK integrity mismatch')
  console.log(id, root, sdk.version, archive.integrity)
} finally {
  fs.rmSync(temp, { recursive: true })
}
