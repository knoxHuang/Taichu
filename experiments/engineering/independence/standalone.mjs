import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import fs from 'node:fs'
import { game, copyTo, run, put } from './build.mjs'

// Compare identical pack sources without and with a type-only kit. No host JavaScript is copied.
export async function standalone() {
  const dir = join(process.env.HOME, 'team')
  copyTo(dir, [
    game,
    join(game, '../manifest.json'),
    'src/renderer/gamepack/GameStudio.tsx',
    'src/desktop/gamePolicy.ts',
    'tsconfig.json',
    'package.json',
  ])
  fs.symlinkSync(resolve('node_modules'), join(dir, 'node_modules'))
  const tsc = 'node_modules/.bin/tsc'
  const original = run(tsc, ['-p', dir], 'standalone-unbound', /TS2307/)
  assert(original.includes('TS2339'))
  const flags = [
    '--emitDeclarationOnly',
    '--declaration',
    '--outDir',
    join(dir, 'src'),
    '--module',
    'NodeNext',
    '--jsx',
    'react-jsx',
    '--strict',
    '--skipLibCheck',
    '--allowImportingTsExtensions',
    '--target',
    'ES2023',
    '--rootDir',
    'src',
    'src/core/pack.ts',
    'src/renderer/ui/StudioSlot.tsx',
    'src/desktop/studioPolicy.ts',
    'src/desktop/bridge.ts',
  ]
  const unbound = run(tsc, flags, 'standalone-no-window', /TS2339/)
  assert(unbound.includes('taichu'))
  const shim =
    "export {}\ndeclare global { interface Window { taichu: Pick<import('./desktop/bridge.ts').Desktop, 'studio'> } }\n"
  put('src/studio-window.d.ts', shim)
  try {
    run(tsc, [...flags, 'src/studio-window.d.ts'], 'standalone-types')
  } finally {
    fs.unlinkSync('src/studio-window.d.ts')
  }
  put(join(dir, 'src/studio-window.d.ts'), shim)
  const defs = fs
    .readdirSync(join(dir, 'src'), { recursive: true })
    .filter((p) => p.endsWith('.d.ts'))
  assert.equal(defs.length, 13)
  assert(!defs.some((f) => f.includes('video')))
  run(tsc, ['-p', dir, '--skipLibCheck', 'false'], 'standalone-compiled')
  const pack = (await import(join(dir, 'dist/core/packs/gamepack/index.js'))).default
  const p = { title: '双弹板', East: 360, West: 480 }
  assert.deepEqual(pack.parse(p, []), p)
  assert.throws(() => pack.parse({ ...p, West: 541 }, []))
  assert.throws(() => pack.parse({ ...p, extra: 1 }, []))
  console.log('standalone', defs.length, 'declarations, parse bounds OK')
}
