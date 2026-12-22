// Offline test host. Only run on reviewed development inputs. No production list is changed.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { ReviewedStudio } from './assemble.ts'
import { draftTools, validReview } from '../src/core/publicTools.ts'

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

export const studioWindow = `import type {StudioScope,StudioCall,StudioResponse} from 'taichu/studio'
declare global {
  interface Window {
    taichu: {studio(scope:StudioScope,call?:StudioCall,read?:'overview'):Promise<StudioResponse>}
  }
}`

export const appScripts = {
  test: 'node tools/studio-test.js',
  'test:saved': 'node tools/studio-test.js --saved',
  cli: 'node dist/cli.js',
  start: 'node dist/desktop/start.js',
}

async function main() {
  const kit = resolve(import.meta.dirname, '..')
  if (process.argv.length === 3 && process.argv[2] === '--inspect') {
    const pkg = JSON.parse(fs.readFileSync(join(kit, 'package.json'), 'utf8'))
    console.log(
      JSON.stringify(
        {
          contract: pkg.studioContractVersion,
          host: pkg.studioHostVersion,
          entries: Object.keys(pkg.exports),
          declarations: pkg.exports['./studio'].types,
          guide: 'START.md',
          skill: 'skills/taichu-create-capability/SKILL.md',
          checks: [appScripts.test, appScripts['test:saved']],
          draft: { ...draftTools, entry: 'StudioProps.registerSelection', properties: 'draft[]' },
        },
        null,
        2,
      ),
    )
    return
  }
  const { assemble, reviews } = await import('./assemble.ts')
  const { boundaries } = await import('./studio-boundary.ts')
  const project = process.argv.length === 3 && process.argv[2] === '--project'
  const [approval, packs, output, ...extra] = project
    ? ['review.json', 'packs', '.studio']
    : process.argv.slice(2)
  if (!approval || !packs || !output || extra.length)
    throw Error('team.js REVIEW.json PACKS NEW_DIRECTORY')
  const root = resolve(output)
  const entries = reviews(approval)
  const studios = entries.map((e) => {
    if (typeof e === 'string') throw Error('Expected a reviewed Studio')
    if (!validReview(e)) {
      const bad = Array.isArray(e.tools) && e.tools.find((t) => t?.effect !== 'read')
      const issue = bad
        ? bad.name + ' expects read, got ' + bad.effect
        : 'check id, action, tools and draft declaration (write access required)'
      throw Error('Invalid reviewed studio: ' + e.id + ' — ' + issue)
    }
    return e
  })
  boundaries(studios)
  if (project) {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
    if (studios.length !== 1 || studios[0].id !== pkg.name)
      throw Error('Expected review for ' + pkg.name)
    // Rebuild only a directory created by this command. Never merge stale JS into a new build.
    if (fs.existsSync(root)) {
      if (
        !fs.lstatSync(root).isDirectory() ||
        fs.readFileSync(join(root, '.generated'), 'utf8') !== pkg.name
      )
        throw Error('Unexpected build directory: ' + root)
      fs.rmSync(root, { recursive: true })
    }
  }
  fs.mkdirSync(root, { mode: 0o700 })
  if (project) fs.writeFileSync(join(root, '.generated'), studios[0].id)
  fs.writeFileSync(join(root, 'studios.json'), JSON.stringify(studios, null, 2))
  for (const name of ['studio-test.js', 'studio-test.d.ts'])
    fs.cpSync(join(kit, 'scripts', name), join(root, 'tools', name))
  const src = join(root, 'src')
  fs.mkdirSync(join(src, 'renderer'), { recursive: true })
  fs.copyFileSync(join(kit, 'tsconfig.json'), join(root, 'tsconfig.json'))
  const app = JSON.parse(fs.readFileSync(join(kit, 'package.json'), 'utf8'))
  app.scripts = appScripts
  app.exports['./studio'].default = './dist/studio.js'
  app.exports['./testing'] = './tools/studio-test.js'
  fs.writeFileSync(join(root, 'package.json'), JSON.stringify(app, null, 2))
  if (!project) fs.symlinkSync(join(kit, 'node_modules'), join(root, 'node_modules'))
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
    'renderer/ui/useInputHistory',
    'renderer/ui/ApprovalMenu',
    'renderer/ui/MediaProfiles',
    'renderer/ui/PaneDivider',
    ...['studio', 'protocol', 'models', 'controls', 'capabilities', 'composition', 'videoModels'].map(
      (p) => 'shared/' + p,
    ),
  ]) {
    fs.cpSync(join(kit, 'src', path + '.d.ts'), join(src, path + '.d.ts'))
  }
  fs.writeFileSync(join(src, 'window.d.ts'), studioWindow)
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
    [
      join(project ? process.cwd() : root, 'node_modules/typescript/bin/tsc'),
      '--skipLibCheck',
      'false',
    ],
    { cwd: root, stdio: 'inherit' },
  )
  fs.unlinkSync(join(src, 'contracts.ts'))
  await assemble(fs.realpathSync(root), studios, true)
  console.log('Ready', root)
}
if (import.meta.main) await main()
