import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { join, resolve } from 'node:path'

export const base = 'e6f3b3a4f96236b6d2d97be9fd0ae2318c0bcac4'
export const lab = import.meta.dirname
export const repo = resolve(lab, '../../..')
export const list = 'scripts/reviewed-actions.json'
export const view = 'src/renderer/studioViews.ts'
export const policy = 'src/desktop/studioPolicies.ts'
export const graph = 'tests/architecture.test.ts'
export const game = 'src/core/packs/gamepack/index.ts'
const sources = [
  'src',
  'tests',
  'scripts',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.check.json',
  'experiments/gamepack',
  'experiments/videopack/trace.mjs',
  'experiments/engineering/studio-mount.mjs',
  'experiments/engineering/receipts.mjs',
]
export const read = (file) => fs.readFileSync(file, 'utf8')
export const put = (file, value) => {
  fs.mkdirSync(join(file, '..'), { recursive: true })
  fs.writeFileSync(file, value)
}
export function replace(file, find, value) {
  const text = read(file)
  const next = text.replace(find, value)
  assert.notEqual(next, text, file)
  put(file, next)
}
export function freeze(root) {
  const input = execFileSync('git', ['archive', base, ...sources], {
    cwd: repo,
    maxBuffer: 32 << 20,
  })
  execFileSync('tar', ['xf', '-'], { input, cwd: root })
  fs.symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'))
}
export function install() {
  const files = {
    'index.ts': game,
    'manifest.json': join(game, '../manifest.json'),
    'policy.ts': 'src/desktop/gamePolicy.ts',
    'GameStudio.tsx': 'src/renderer/gamepack/GameStudio.tsx',
  }
  for (const [source, dest] of Object.entries(files)) put(dest, read(join(lab, 'game', source)))
  replace(
    list,
    /\n\]\s*$/,
    `,
  {
    "id": "gamepack",
    "action": "gamepack",
    "tools": [
      { "name": "gamepack_pad", "version": 1, "effect": "read" }
    ]
  }
]
`,
  )
  replace(
    graph,
    'new Map<string, string[]>([',
    "new Map<string, string[]>([\n  ['gamepack', ['zod']],",
  )
  replace(policy, 'import type', "import { gamePolicy } from './gamePolicy.ts'\nimport type")
  replace(
    policy,
    "[['videopack', videoPolicy]]",
    "[['videopack', videoPolicy], ['gamepack', gamePolicy]]",
  )
  replace(view, 'import { lazy }', "import { Gamepad2 } from 'lucide-react'\nimport { lazy }")
  replace(
    view,
    'new Map<string, StudioView>([',
    `new Map<string, StudioView>([
  ['gamepack', {
    label: '弹板', name: 'GamePack', Icon: Gamepad2,
    Editor: lazy(async () => ({ default: (await import('./gamepack/GameStudio.tsx')).GameStudio })),
    title: p => (p as {title?: string} | undefined)?.title,
  }],`,
  )
  return [...Object.values(files), list, graph, policy, view]
}
export function cost(label, files, old) {
  const rows = {}
  for (const file of files) {
    const previous = join(old, file)
    const r = spawnSync(
      'git',
      [
        'diff',
        '--no-index',
        '--numstat',
        fs.existsSync(previous) ? previous : '/dev/null',
        fs.existsSync(file) ? file : '/dev/null',
      ],
      { encoding: 'utf8' },
    )
    assert([0, 1].includes(r.status), r.stderr)
    if (r.status === 1) rows[file] = r.stdout.split('\t').slice(0, 2).map(Number)
  }
  console.log('COST', label, JSON.stringify(rows))
}
export function run(cmd, args, name, failure) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 600000, maxBuffer: 16 << 20 })
  const log = r.stdout + r.stderr
  put(join(process.env.HOME, name + '.log'), log)
  if (failure && r.status !== 0 && failure.test(log)) {
    console.log('EXPECTED', name, log.match(failure)[0])
    return log
  }
  assert.equal(r.status, 0, name + '\n' + log.slice(-2200))
  assert(!failure, name + ': expected refusal')
  console.log('OK', name)
  return log
}
export function build(label, failure) {
  fs.rmSync('dist', { recursive: true, force: true })
  return run('npm', ['run', 'build'], label, failure)
}
export function check(label) {
  run(
    process.execPath,
    ['--test', '--test-name-pattern=production dependency graph', 'tests/architecture.test.ts'],
    label + '-graph',
  )
}
export function copyTo(folder, files) {
  for (const path of files) put(join(folder, path), read(path))
}
