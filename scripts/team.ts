// Offline test host. Only run on reviewed development inputs. No production list is changed.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { assemble, reviews, type ReviewedStudio } from './assemble.ts'
import { boundaries } from './studio-boundary.ts'
import { validReview } from '../src/core/publicTools.ts'

export function paths({ id, feature }: ReviewedStudio) {
  return [
    'core/packs/' + id,
    'renderer/' + feature,
    'desktop/' + feature + 'Policy.ts',
    'shared/' + feature + '.ts',
  ]
}
export function copyPack(root: string, dest: string, studio: ReviewedStudio) {
  for (const path of paths(studio)) {
    const from = join(root, path)
    if (path.startsWith('shared/') && !fs.existsSync(from)) continue
    fs.cpSync(from, join(dest, path), {
      recursive: true,
      force: false,
      errorOnExist: true,
      filter(file) {
        const s = fs.lstatSync(file)
        if (
          !s.isDirectory() &&
          (!s.isFile() || !/\.(ts|tsx|css|json)$/.test(file) || file.endsWith('.d.ts'))
        )
          throw Error('Unexpected studio input: ' + file)
        return true
      },
    })
  }
}

async function main() {
  const [approval, packs, output, ...extra] = process.argv.slice(2)
  if (!approval || !packs || !output || extra.length)
    throw Error('team.js REVIEW.json PACKS NEW_DIRECTORY')
  const kit = resolve(import.meta.dirname, '..')
  const root = resolve(output)
  const entries = reviews(approval)
  const studios = entries.map((e) => {
    if (typeof e === 'string') throw Error('Expected a reviewed Studio')
    if (!validReview(e)) {
      const bad = Array.isArray(e.tools) && e.tools.find((t) => t?.effect !== 'read')
      const issue = bad
        ? bad.name + ' expects read, got ' + bad.effect
        : 'check id, action and tools'
      throw Error('Invalid reviewed studio: ' + e.id + ' — ' + issue)
    }
    return e
  })
  boundaries(studios)
  fs.mkdirSync(root, { mode: 0o700 })
  fs.writeFileSync(join(root, 'studios.json'), JSON.stringify(studios, null, 2))
  for (const name of ['studio-test.js', 'studio-test.d.ts'])
    fs.cpSync(join(kit, 'scripts', name), join(root, 'tools', name))
  const src = join(root, 'src')
  fs.mkdirSync(join(src, 'renderer'), { recursive: true })
  for (const file of ['package.json', 'tsconfig.json'])
    fs.copyFileSync(join(kit, file), join(root, file))
  fs.symlinkSync(join(kit, 'node_modules'), join(root, 'node_modules'))
  fs.cpSync(join(kit, 'src'), join(root, 'dist'), {
    recursive: true,
    filter: (file) => !file.endsWith('.d.ts'),
  })
  for (const path of [
    'studio',
    'core/pack',
    'core/publicTools',
    'core/defineOperation',
    'desktop/studioPolicy',
    'renderer/ui/StudioSlot',
    'renderer/ui/motion',
    ...['studio', 'protocol', 'models', 'controls', 'capabilities'].map((p) => 'shared/' + p),
  ]) {
    fs.cpSync(join(kit, 'src', path + '.d.ts'), join(src, path + '.d.ts'))
  }
  fs.writeFileSync(
    join(src, 'window.d.ts'),
    `import type {StudioScope,StudioCall,StudioResponse} from './shared/studio.ts'
declare global {
  interface Window {
    taichu: {studio(scope:StudioScope,call?:StudioCall,read?:'overview'):Promise<StudioResponse>}
  }
}`,
  )
  const types: string[] = []
  for (const studio of studios) {
    const { id, feature } = studio
    for (const entry of paths(studio)) {
      if (fs.existsSync(join(kit, 'src', entry.replace(/\.ts$/, '.js'))))
        throw Error('Studio overlaps a host module: ' + entry)
    }
    copyPack(join(packs, id), src, studio)
    for (const [path, contract] of [
      ['core/packs/' + id + '/index', 'StudioPack'],
      ['renderer/' + feature + '/view', 'StudioView'],
      ['desktop/' + feature + 'Policy', 'StudioPolicy'],
    ])
      types.push(
        'type Check' +
          types.length +
          " = Conforms<import('./studio.ts')." +
          contract +
          ", typeof import('./" +
          path +
          ".ts').default>",
      )
  }
  fs.writeFileSync(
    join(src, 'contracts.ts'),
    'type Conforms<T, U extends T> = U\n' + types.join('\n'),
  )
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/typescript/bin/tsc'), '--skipLibCheck', 'false'],
    { cwd: root, stdio: 'inherit' },
  )
  fs.unlinkSync(join(src, 'contracts.ts'))
  await assemble(fs.realpathSync(root), studios, true)
  console.log('Ready', root)
}
if (import.meta.main) await main()
