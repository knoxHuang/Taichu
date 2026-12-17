import fs from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import {
  base,
  freeze,
  build,
  check,
  cost,
  run,
  view,
  graph,
  policy,
  list,
  install,
  replace,
} from './build.mjs'

const home = process.env.HOME
assert(/^\/tmp\/taichu-l2\.[a-zA-Z0-9]+$/.test(home))
const root = join(home, 'checkout')
fs.mkdirSync(root)
freeze(root)
process.chdir(root)
console.log('baseline', base, process.version)
if (process.env.CHECK_BASELINE) {
  const large = 'Qwen3-4B-Instruct-2507-4bit'
  fs.mkdirSync(join(home, '.taichu'), { mode: 0o700 })
  fs.symlinkSync(join(process.env.TAICHU_PI_DIR, '..'), join(home, '.taichu/local-ai'))
  process.env.TAICHU_PI_MODEL_NAME = large
  process.env.TAICHU_PI_PORT = process.env.LOCAL_MLX_PORT
  const log = run('npm', ['run', 'verify'], 'verify')
  console.log(log.slice(-300))
  assert.match(log, /skipped 0/)
  delete process.env.TAICHU_PI_MODEL_NAME
  delete process.env.TAICHU_PI_PORT
} else build('baseline')
run(process.execPath, ['experiments/engineering/receipts.mjs'], 'B-ownership')
const notes = run(process.execPath, ['experiments/engineering/studio-mount.mjs'], 'B-notes').split(
  '\n',
)[0]
process.chdir(notes)
cost(
  'B-notes',
  [
    list,
    graph,
    policy,
    view,
    'src/core/packs/notes/manifest.json',
    'src/core/packs/notes/index.ts',
    'src/desktop/notePolicy.ts',
    'src/renderer/notes/NoteStudio.tsx',
  ],
  root,
)
process.chdir(root)
const old = 'experiments/gamepack/run.mjs'
run(process.execPath, [old], 'B-old-godot', /Error: MISSING/)
replace(
  old,
  'studioTools: async () => [',
  `studioTools: async () => [{
    owner:'lab', check:()=>{},
    review:{id:'lab',action:'lab',tools:[{name:'lab_read',version:1,effect:'read'}]},
    ops:[`,
)
replace(old, '  ],\n}\nconst catalog', '  ] }],\n}\nconst catalog')
const oracle = run(process.execPath, [old], 'B-godot').split('\n')[0]
console.log('Godot', oracle)
const before = join(home, 'frozen')
fs.mkdirSync(before)
freeze(before)
cost('C1', install(), before)
build('C1')
check('C1')
run('npm', ['run', 'typecheck'], 'C1-type')
const { first, coexist, switchModel, live } = await import('./scenes.mjs')
const { remove, evolve } = await import('./variants.mjs')
const { stop } = await import('./runtime.mjs')
try {
  await first(oracle)
  await coexist()
  if (process.env.LOCAL_MLX_PORT) await live()
  await switchModel('ready')
  const { probes, guards, files, sharedType } = await import('./contrast.mjs')
  await probes()
  await (await import('./standalone.mjs')).standalone()
  await sharedType()
  await guards()
  await remove()
  await evolve()
  await files()
  console.log('COMPLETE', base)
} finally {
  await stop()
}
