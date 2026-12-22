// The only production allowlist. Names never come from a workspace or the renderer.
import { validReview, type StudioReview } from '../src/core/publicTools.ts'
import fs from 'node:fs'
import { join } from 'node:path'

// Tests use a private source copy. Builds always regenerate the compiled list in dist.
export const studioHostVersion = 11
export function bundleActions(root: string, names: (string | StudioReview)[], compiled = false) {
  const out = join(root, compiled ? 'dist/core' : 'src/core')
  const extension = compiled ? 'js' : 'ts'
  const imports = compiled ? [] : ["import type { Bundle } from './pack.ts'"]
  const lines = [...imports, 'export const bundled' + (compiled ? '' : ': Bundle[]') + ' = [']
  for (const item of names) {
    const name = typeof item === 'string' ? item : item.id
    if (typeof name !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(name))
      throw Error('Invalid package name')
    const folder = join(root, 'src/core/packs', name)
    if (!fs.lstatSync(folder).isDirectory()) throw Error(name)
    const path = join(folder, 'manifest.json')
    if (!fs.lstatSync(path).isFile()) throw Error(name)
    const raw = fs.readFileSync(path, 'utf8')
    const manifest = JSON.parse(raw)
    if (manifest.kind === 'canvas') {
      if (typeof item !== 'string') throw Error(name)
      lines.push("  { id: '" + name + "', manifest: " + JSON.stringify(raw) + ' },')
      continue
    }
    if (!fs.lstatSync(join(folder, 'index.ts')).isFile()) throw Error(name)
    if (compiled && !fs.lstatSync(join(out, 'packs', name, 'index.js')).isFile()) throw Error(name)
    const loader = manifest.kind === 'studio' ? 'studio' : 'load'
    const review = typeof item === 'string' ? undefined : item
    if (review && Number.isSafeInteger(manifest.minHost) && manifest.minHost > studioHostVersion)
      throw Error(
        'Invalid reviewed studio: ' +
          name +
          ' requires Host ' +
          manifest.minHost +
          ', current ' +
          studioHostVersion,
      )
    if (
      review &&
      (loader !== 'studio' ||
        !validReview(review) ||
        manifest.api !== 1 ||
        manifest.version !== 1 ||
        !Number.isSafeInteger(manifest.release) ||
        manifest.release < 1 ||
        !Number.isSafeInteger(manifest.minHost) ||
        manifest.minHost < (review.create?.next ? 8 : review.create ? 7 : review.draft ? 5 : 1) ||
        (manifest.minHost < 6 && review.draft?.some((d) => d.aliases || d.deltaUnit)) ||
        manifest.minHost > studioHostVersion ||
        manifest.output !== (review.data ? 'data' : 'media') ||
        manifest.action !== review.action ||
        manifest.id !== name)
    )
      throw Error('Invalid reviewed studio: ' + name)
    if (compiled && loader === 'studio' && !review) throw Error('Missing tool review: ' + name)
    lines.push(
      '  {',
      ...(review ? ['    review: ' + JSON.stringify(review) + ','] : []),
      "    id: '" + name + "',",
      '    manifest: ' + JSON.stringify(raw) + ',',
      '    ' +
        loader +
        ": async () => (await import('./packs/" +
        name +
        '/index.' +
        extension +
        "')).default,",
      '  },',
    )
  }
  lines.push(']', '')
  fs.writeFileSync(join(out, 'bundled.' + extension), lines.join('\n'))
}

if (import.meta.main) {
  if (process.argv.length !== 2) throw Error('Edit the reviewed list and run npm run build')
  const reviewed: unknown = JSON.parse(
    fs.readFileSync(new URL('./reviewed-actions.json', import.meta.url), 'utf8'),
  )
  if (
    !Array.isArray(reviewed) ||
    new Set(reviewed.map((item) => (typeof item === 'string' ? item : item.id))).size !==
      reviewed.length
  )
    throw Error('Invalid reviewed action list')
  bundleActions(process.cwd(), reviewed, true)
}
