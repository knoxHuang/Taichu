import fs from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { game, list, graph, build, run, read, put, replace, cost, copyTo, check } from './build.mjs'
import {
  start,
  stop,
  change,
  state,
  job,
  G,
  V,
  home,
  query,
  desktop,
  snapshot,
  names,
} from './runtime.mjs'
import { switchModel, goal } from './scenes.mjs'

export async function probes() {
  const spec = read(list)
  for (const [label, from, to] of [
    ['name', 'gamepack_pad', 'video_summary'],
    [
      'effect',
      '"gamepack_pad", "version": 1, "effect": "read"',
      '"gamepack_pad", "version": 1, "effect": "preview"',
    ],
  ]) {
    replace(list, from, to)
    run(
      process.execPath,
      ['scripts/bundle-actions.ts'],
      'reject-' + label,
      /Invalid reviewed studio: gamepack/,
    )
    put(list, spec)
  }
  const probe = 'src/contract-probe.ts'
  put(
    probe,
    `import type { EditorState } from './shared/protocol.ts'
import type { FileKind } from './shared/studio.ts'
export const editor: EditorState = { kind:'studio', target:'West' }
export const file: FileKind = 'data'
`,
  )
  const t = run('node_modules/.bin/tsc', ['--noEmit'], 'reject-types', /TS2322/)
  assert(t.includes('"studio"') && t.includes('"data"'))
  fs.unlinkSync(probe)
  const entry = 'dist/core/packs/gamepack/index.js'
  fs.renameSync(entry, entry + '.absent')
  try {
    await start()
    assert(!(await names()).includes('gamepack_pad'))
    assert.equal((await query('video_summary')).result.count, 2)
    assert((await snapshot()).diagnostics.some((s) => s.includes('gamepack: tools unavailable')))
    await stop()
  } finally {
    fs.renameSync(entry + '.absent', entry)
  }
  const manifest = join(game, '../manifest.json')
  const raw = read(manifest)
  replace(manifest, '"version": 1', '"version": 2')
  run(process.execPath, ['scripts/bundle-actions.ts'], 'manifest-v2')
  await start()
  assert((await snapshot()).diagnostics.some((d) => d === 'gamepack: incompatible'))
  assert.equal((await query('video_summary')).result.count, 2)
  await stop()
  put(manifest, raw)
  run(process.execPath, ['scripts/bundle-actions.ts'], 'restore-manifest')
}
export async function guards() {
  const host = 'src/core/studio/host.ts'
  const orig = read(host),
    pack = read(game)
  copyTo(join(home, 'pre-model'), [host, game])
  replace(game, "provider: 'local'", "provider: 'Pi'")
  cost('provider', [game], join(home, 'pre-model'))
  build('provider-Pi')
  await switchModel('failed')
  put(game, pack)
  replace(
    host,
    '    const signal = controller.signal',
    `    let usesModel = plan.provider === 'Pi'
    const signal = controller.signal`,
  )
  replace(host, "if (plan.provider === 'Pi' &&", 'if (usesModel &&')
  replace(
    host,
    /          recheck\(\)\n          if \(!runtime\(\)\?\.nativeTools\)/g,
    '          usesModel = true\n          recheck()\n          if (!runtime()?.nativeTools)',
  )
  cost('guard', [host], join(home, 'pre-model'))
  build('model-bound')
  await switchModel('failed')
  await start()
  const ok = await job(G, (await change(G, 'playtest', { side: 'East', text: goal })).job)
  assert.equal(ok.phase, 'ready')
  assert.deepEqual(ok.output, { side: 'East', speed: 480 })
  await stop()
  put(host, orig)
}

export async function files() {
  const shared = 'src/shared/studio.ts',
    db = 'src/core/studio/database.ts',
    store = 'src/core/studio/files.ts'
  const policy = 'src/desktop/studioPolicy.ts',
    desktopBridge = 'src/desktop/studios.ts'
  const reviewed = 'src/desktop/gamePolicy.ts'
  const changed = [shared, db, store, policy, desktopBridge, reviewed, game, graph]
  const dir = join(home, 'pre-data')
  copyTo(dir, changed)
  // A narrow output-only format. It can't be imported, streamed or used to configure media.
  replace(game, 'import { z }', "import fs from 'node:fs'\nimport { z }")
  replace(graph, "['gamepack', ['zod']]", "['gamepack', ['zod', 'node:fs']]")
  replace(
    game,
    "    if (method === 'adoptPad')",
    `    if (method === 'snapshotPads') return { task: {
      target: 'Arena', label: '导出参数候选', provider: 'local', signature: JSON.stringify(p),
      async run(io) {
        const file = io.dir + '/pads.json'
        fs.writeFileSync(file, JSON.stringify(p), { flag: 'wx' })
        const actual = scene.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
        if (actual.West !== p.West || actual.East !== p.East) throw Error('BAD_OUTPUT')
        io.recheck()
        return { media: await io.put(file, {
          name: 'pads.json', kind: 'data', ext: 'json', origin: 'Arena',
        }) }
      },
    } }
    if (method === 'adoptPad')`,
  )
  build('data-reject', /Type '"data"' is not assignable to type 'FileKind'/)
  replace(shared, " | 'subtitle'", " | 'subtitle' | 'data'")
  replace(db, "'subtitle'])", "'subtitle', 'data'])")
  replace(
    db,
    '    !types.has(a.kind) ||',
    "    !types.has(a.kind) ||\n    (a.kind === 'data') !== (a.ext === 'json') ||",
  )
  build('data-type-only')
  await start()
  const failed = await job(G, (await change(G, 'snapshotPads')).job)
  assert.equal(failed.phase, 'failed')
  assert.equal((await state(G)).assets.length, 0)
  console.log('type only', failed.detail)
  await stop()
  replace(
    store,
    "if (!extensions.test('.' + meta.ext) || file",
    `const valid = meta.kind === 'data' ? meta.ext === 'json' : extensions.test('.' + meta.ext)
      if (!valid || file`,
  )
  replace(policy, '  media?: boolean', '  dataExport?: boolean\n  media?: boolean')
  replace(
    desktopBridge,
    "if (!policy.media && ['import', 'deliver', 'configureMedia'].includes(call.method))",
    "if (!policy.media && ['import', 'configureMedia'].includes(call.method))",
  )
  replace(
    desktopBridge,
    '          const choice = await dialog.showSaveDialog',
    `          if (item.kind === 'data' ? !policy.dataExport : !policy.media) fail('DENIED')
          const choice = await dialog.showSaveDialog`,
  )
  replace(reviewed, '  confirm: {', '  dataExport: true,\n  confirm: {')
  cost('C2-data', changed, dir)
  build('data')
  check('data')
  await start()
  const initial = await state(G)
  const out = await job(G, (await change(G, 'snapshotPads')).job)
  assert.equal(out.phase, 'ready')
  const data = (await state(G)).assets.find((a) => a.id === out.media)
  assert.equal(data.kind, 'data')
  const file = join(home, 'comparison.json')
  const { app, page } = await desktop()
  const s = await snapshot()
  const scope = {
    id: G,
    generation: s.studios.find((p) => p.id === G).generation,
    workspaceId: s.workspaceId,
    epoch: s.epoch,
    base: initial.revision,
  }
  const invoke = (method, args) =>
    page.evaluate(
      ([scope, method, args]) =>
        window.taichu.studio(scope, { method, args, command: crypto.randomUUID() }),
      [scope, method, args],
    )
  assert((await invoke('configureMedia')).error)
  assert.equal(
    (await page.evaluate((scope) => window.taichu.studio(scope), scope)).state.profiles,
    undefined,
  )
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: true, filePath: file })
  }, file)
  assert((await invoke('deliver', { id: out.media })).cancelled)
  assert(!fs.existsSync(file))
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, file)
  assert.equal((await invoke('deliver', { id: out.media })).media, out.media)
  const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  assert.equal(digest(), data.sha)
  assert.deepEqual(JSON.parse(read(file)), { title: '双弹板', West: 480, East: 360 })
  assert((await invoke('deliver', { id: out.media })).error)
  assert.equal(digest(), data.sha)
  await stop()
  await start()
  assert.equal((await state(G)).assets[0].sha, data.sha)
  console.log('data reopened', data.sha)
  await stop()
  for (const path of changed) put(path, read(join(dir, path)))
  build('data-downgrade')
  await start()
  await assert.rejects(state(G), /INVALID/)
  assert.equal((await query('video_summary')).result.count, 2)
  console.log('downgrade rejects data, video intact')
  await stop()
}

export function sharedType() {
  const model = 'src/shared/gamepack.ts',
    ui = 'src/renderer/gamepack/GameStudio.tsx'
  const baseline = join(home, 'pre-shared')
  copyTo(baseline, [graph, ui, game])
  put(model, "export type Side = 'West' | 'East'\n")
  replace(ui, "type Side = 'West' | 'East'", "import type { Side } from '../../shared/gamepack.ts'")
  replace(
    game,
    "const side = z.enum(['West', 'East'])",
    `import type { Side } from '../../../shared/gamepack.ts'
const side = z.enum(['West', 'East'] satisfies Side[])`,
  )
  const args = [
    '--test',
    '--test-name-pattern=production dependency graph',
    'tests/architecture.test.ts',
  ]
  const failure = run(process.execPath, args, 'shared-denied', /shared\/gamepack.ts/)
  assert(failure.includes('GameStudio.tsx') && failure.includes('packs/gamepack/index.ts'))
  replace(
    graph,
    'const browserShared = new Set([',
    `const models = new Map([['gamepack','gamepack.ts']])
const browserShared = new Set([
  ...models.values(),`,
  )
  replace(
    graph,
    "      (typeOnly && target === 'core/pack.ts') ||",
    `      (typeOnly && models.has(file.split('/')[2]) && target === 'shared/' + models.get(file.split('/')[2])) ||
      (typeOnly && target === 'core/pack.ts') ||`,
  )
  replace(
    graph,
    "    if (to === 'shared') return browserShared.has(area)",
    `    if (to === 'shared' && [...models.values()].includes(area)) return typeOnly && models.get(group) === area
    if (to === 'shared') return browserShared.has(area)`,
  )
  check('shared-owned')
  run('npm', ['run', 'typecheck'], 'shared-type')
  cost('shared', [model, graph, ui, game], baseline)
  const unrelated = 'src/renderer/video/Fields.tsx'
  const original = read(unrelated)
  put(unrelated, "import type { Side } from '../../shared/gamepack.ts'\n" + original)
  run(process.execPath, args, 'shared-other', /Fields.tsx.*shared\/gamepack.ts/)
  put(unrelated, original)
  for (const path of [graph, ui, game]) put(path, read(join(baseline, path)))
  fs.unlinkSync(model)
}
