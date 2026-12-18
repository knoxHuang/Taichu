// Static, build-time bindings. Both the SDK and production use this assembly.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import type { StudioReview } from '../src/core/publicTools.ts'
import { bundleActions } from './bundle-actions.ts'
import { boundaries, type Binding } from './studio-boundary.ts'

export type ReviewedStudio = StudioReview & Binding
export function reviews(path: string): (string | ReviewedStudio)[] {
  const entries = JSON.parse(fs.readFileSync(path, 'utf8'))
  if (
    !Array.isArray(entries) ||
    new Set(entries.map((b) => (typeof b === 'string' ? b : b.id))).size !== entries.length
  )
    throw Error('Invalid reviewed action list')
  return entries
}

export function resources(source: string, dest: string, ignores = new Set<string>()) {
  for (const file of fs.readdirSync(source, { recursive: true, encoding: 'utf8' })) {
    if (!/\.css$/.test(file) && file !== 'index.html' && !file.startsWith('public/')) continue
    if (ignores.has(join(source, file.split('/')[0]))) continue
    const input = join(source, file)
    if (fs.statSync(input).isFile()) fs.cpSync(input, join(dest, file))
  }
}

export async function assemble(root: string, entries: (string | ReviewedStudio)[], kit = false) {
  const studios = entries.filter((b): b is ReviewedStudio => typeof b !== 'string')
  const source = join(root, 'src'),
    dist = join(root, 'dist')
  const ui = join(dist, 'renderer')
  const guard = boundaries(studios)
  console.log(guard.checkSources(source, kit ? source : undefined))
  bundleActions(root, entries, true)
  for (const [layer, name, path] of [
    ['renderer', 'studioViews', (f: string) => f + '/view'],
    ['desktop', 'studioPolicies', (f: string) => f + 'Policy'],
  ] as const) {
    const imports: string[] = []
    const pairs = studios.map(({ id, feature }, i) => {
      const entry = path(feature)
      if (
        !fs.existsSync(join(source, layer, entry + '.ts')) ||
        !fs.existsSync(join(dist, layer, entry + '.js'))
      )
        throw Error('Missing ' + name + ' for ' + id)
      imports.push('import binding' + i + " from './" + entry + ".js'")
      return "['" + id + "',binding" + i + ']'
    })
    fs.writeFileSync(
      join(dist, layer, name + '.js'),
      imports.join('\n') + '\nexport const ' + name + ' = new Map([' + pairs.join(',') + '])\n',
    )
  }
  resources(join(source, 'renderer'), ui)
  // Self-contained project preview. Only ship the reviewed view, never Electron or the workbench.
  await build({
    root: ui,
    configFile: false,
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      outDir: join(dist, 'core/project-view'),
      emptyOutDir: true,
      lib: {
        entry: join(ui, 'extensions/Standalone.js'),
        formats: ['iife'],
        name: 'TaichuView',
        fileName: () => 'view.js',
        cssFileName: 'view',
      },
    },
  })
  await build({
    root: ui,
    configFile: false,
    base: './',
    build: { outDir: join(dist, 'ui'), emptyOutDir: true },
  })
}

if (import.meta.main) await assemble(resolve('.'), reviews('scripts/reviewed-actions.json'))
