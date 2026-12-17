// Produce a review candidate from the tested build. No SDK, scripts, workspace or approval.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { reviews } from './assemble.ts'
import { copyPack } from './team.ts'

if (process.argv.length !== 4 || process.argv[2] !== '--out')
  throw Error('npm run package -- --out DIRECTORY')
const output = resolve(process.argv[3])
const read = (path: string) => JSON.parse(fs.readFileSync(path, 'utf8'))
const kit = read(join(import.meta.dirname, '../package.json'))
const pkg = read('package.json')
const lock = read('package-lock.json').packages
const sdk = lock['node_modules/taichu']
if (sdk?.version !== kit.version || kit.name !== 'taichu') throw Error('Use the installed SDK')
execFileSync('npm', ['test'], { stdio: 'inherit' })
const [studio, ...extra] = reviews('.studio/studios.json')
if (extra.length || !studio || typeof studio === 'string' || studio.id !== pkg.name)
  throw Error('Expected one tested Studio')
const temp = fs.mkdtempSync(join(tmpdir(), 'taichu-package-'))
try {
  const stage = join(temp, 'stage')
  copyPack('.studio/src', join(stage, 'src'), studio)
  fs.copyFileSync('.studio/studios.json', join(stage, 'review.json'))
  const { release } = read(join(stage, 'src/core/packs', studio.id, 'manifest.json'))
  const dependencies = Object.fromEntries(
    Object.keys(pkg.dependencies)
      .sort()
      .map((name) => {
        const entry = lock['node_modules/' + name]
        if (!entry?.integrity || entry.version !== pkg.dependencies[name])
          throw Error('Expected a locked exact dependency: ' + name)
        return [name, { version: entry.version, integrity: entry.integrity }]
      }),
  )
  const metadata = {
    name: studio.id,
    private: true,
    // npm pack needs a semver. The manifest release is the only Studio release number.
    version: '0.0.0-r.' + release,
    studio: {
      release,
      contract: kit.studioContractVersion,
      host: kit.studioHostVersion,
      sdk: { version: kit.version, integrity: sdk.integrity },
      dependencies,
    },
  }
  fs.writeFileSync(join(stage, 'package.json'), JSON.stringify(metadata, null, 2))
  const [packed] = JSON.parse(
    execFileSync(
      'npm',
      ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', temp],
      {
        cwd: stage,
        encoding: 'utf8',
      },
    ),
  )
  fs.mkdirSync(output, { recursive: true })
  const file = join(output, studio.id + '-r' + release + '.tgz')
  fs.copyFileSync(join(temp, packed.filename), file, fs.constants.COPYFILE_EXCL)
  console.log(
    'Studio candidate',
    file,
    createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  )
} finally {
  fs.rmSync(temp, { recursive: true })
}
