import fs from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import {
  list,
  view,
  policy,
  graph,
  game,
  build,
  check,
  cost,
  copyTo,
  replace,
  read,
  put,
  run,
} from './build.mjs'
import {
  G,
  V,
  home,
  start,
  stop,
  change,
  chat,
  receipt,
  query,
  observed,
  mode,
  names,
  state,
  desktop,
  cli,
  snapshot,
} from './runtime.mjs'

const video = 'src/core/packs/videopack/index.ts'
const save = (label, files) => {
  const dest = join(home, label)
  copyTo(dest, files)
  return () => cost(label, files, dest)
}
export async function remove() {
  await start()
  const before = await state(V)
  const audio = before.assets.find((x) => x.kind === 'audio')
  assert(audio)
  await stop()
  const paths = [
    'src/core/packs/videopack',
    'src/renderer/video',
    'src/shared/video.ts',
    'src/desktop/videoPolicy.ts',
  ]
  const files = paths.flatMap((p) =>
    fs.statSync(p).isDirectory()
      ? fs.readdirSync(p, { recursive: true }).map((f) => join(p, f))
      : p,
  )
  const report = save('A', [list, view, policy, graph, ...files])
  replace(list, /  \{\n    "id": "videopack"[\s\S]+?\n  \},\n/, '')
  build('A-list')
  assert(fs.readdirSync('dist/ui/assets').some((f) => f.startsWith('VideoStudio')))
  assert(fs.existsSync('dist/core/packs/videopack/index.js'))
  let s = await start()
  assert.deepEqual(
    s.studios.map((p) => p.id),
    [G],
  )
  assert(!(await names()).includes('video_summary'))
  await stop()
  for (const p of paths) fs.rmSync(p, { recursive: true })
  const missing = build('A-delete', /TS2307/)
  assert(missing.includes('videoPolicy') && missing.includes('VideoStudio'))
  replace(view, /import \{ Clapperboard \}.*\n/, '')
  replace(view, /  \[\n    'videopack',[\s\S]+?\n  \],\n/, '')
  replace(policy, /import \{ videoPolicy \}.*\n/, '')
  replace(policy, "['videopack', videoPolicy], ", '')
  replace(graph, /  \[\n    'videopack',[\s\S]+?\n  \],\n/, '')
  replace(graph, /  'video.ts',\n/, '')
  replace(graph, /      \(file.startsWith\('core\/packs\/videopack\/'[\s\S]+?\|\|\n/, '')
  build('A-absent')
  check('A-absent')
  assert(!fs.existsSync('dist/core/packs/videopack'))
  assert(!fs.readdirSync('dist/ui/assets').some((f) => f.startsWith('VideoStudio')))
  const err = run('npm', ['run', 'typecheck'], 'A-full-tests', /tests\/studio.test.ts.*TS2307/)
  console.log('test imports', err.split('\n').filter((l) => l.includes('TS2307')).length)
  report()
  await empty()
  s = await start()
  assert.deepEqual(
    s.studios.map((p) => p.id),
    [G],
  )
  const { page, link } = await desktop()
  await link('双弹板')
  await page.getByText('West 480', { exact: true }).waitFor()
  assert.equal(await page.getByText('短剧制作', { exact: true }).count(), 0)
  await cli('save', '空基座核验', '--id', 'baseline', '--revision', '0')
  assert.equal((await snapshot()).revision, 1)
  const i = observed.length
  assert.match(await chat('返回状态', []), /ok/)
  assert.deepEqual(observed[i].names, [])
  mode.tool = 'gamepack_pad'
  await chat('查看左边弹板速度。')
  assert.deepEqual(observed.at(-1).names, ['workspace_status', 'gamepack_pad'])
  assert.deepEqual(receipt('gamepack_pad', i), { side: 'West', speed: 480 })
  await change(G, 'undo')
  assert.equal((await state(G)).project.West, 360)
  await change(G, 'redo')
  await stop()
  for (const path of [list, view, policy, graph, ...files]) put(path, read(join(home, 'A', path)))
  build('A-return')
  await start()
  const after = await state(V)
  for (const key of ['project', 'versions', 'jobs', 'assets', 'revision'])
    assert.deepEqual(after[key], before[key])
  const file = join(home, 'restored.' + audio.ext)
  await change(V, 'deliver', { id: audio.id }, { file })
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), audio.sha)
  assert.equal((await query('video_summary')).result.count, 2)
  assert.equal((await state(G)).project.West, 480)
  const ui = await desktop()
  await ui.link('静默车站')
  await ui.page.locator('.vp-top').waitFor()
  console.log('A returned', files.length, after.project.name, after.jobs.length, audio.sha)
  await stop()
}

const increments = [
  ['video_locked', video, '已锁定镜头数', 'e.shots.filter(s => s.locked).length', 1],
  ['gamepack_delta', game, '西侧减东侧初速度', 'p.West - p.East', 120],
  ['video_silent', video, '没有对白的镜头数', 'e.shots.filter(s => !s.line).length', 2],
  ['gamepack_max', game, '两块弹板最高初速度', 'Math.max(p.West, p.East)', 480],
]
export async function evolve() {
  const baseline = join(home, 'E-original')
  copyTo(baseline, [game, video, list])
  for (const [name, path, desc, expr] of increments) {
    const report = save(name, [list, path])
    const v = path === video
    const anchor = v ? "    define(\n      'video_summary'," : "      define('gamepack_pad',"
    const block = v
      ? `    define('${name}', '${desc}', 'read', query, args => {
      const { state, e } = context(args)
      return { revision: state.revision, count: ${expr} }
    }),
`
      : `      define('${name}', '${desc}', 'read', z.strictObject({}), () => {
        const p = current()
        return { revision: read().revision, count: ${expr} }
      }),
`
    replace(path, anchor, block + anchor)
    const first = v ? 'video_summary' : 'gamepack_pad'
    if (name === 'video_locked') {
      build('E-unreviewed')
      await start()
      assert.deepEqual(await names(), ['workspace_status', 'gamepack_pad'])
      assert(
        (await snapshot()).diagnostics.some((d) => d.startsWith('videopack: invalid public tools')),
      )
      await stop()
    }
    replace(
      list,
      '      { "name": "' + first + '"',
      `      { "name": "${name}", "version": 1, "effect": "read" },
      { "name": "${first}"`,
    )
    report()
    build(name)
    await start()
    for (const [other, , , , expected] of increments) {
      assert.equal((await query(other)).count, expected)
      if (other === name) break
    }
    await assert.rejects(query(name, { extra: 1 }), /ACTION_INPUT/)
    mode.tool = name
    const i = observed.length
    await chat('查询' + desc + '。')
    assert.equal(receipt(name, i).count, (await query(name)).count)
    assert.equal((await state(V)).revision, 1)
    assert.equal((await state(G)).revision, 6)
    await stop()
  }
  check('E')
  for (const path of [game, video, list]) put(path, read(join(baseline, path)))
}

async function empty() {
  const keep = read(list)
  put(list, '[]\n')
  run(process.execPath, ['scripts/bundle-actions.ts'], 'A-no-registrations')
  await start()
  assert.deepEqual(await names(), ['workspace_status'])
  const { page } = await desktop()
  for (const name of ['短剧制作', '弹板实验室'])
    assert.equal(await page.getByText(name, { exact: true }).count(), 0)
  mode.tool = 'workspace_status'
  const i = observed.length
  await chat('查询当前工作区的修订和产物数量。')
  assert.deepEqual(receipt('workspace_status', i), { revision: 0, artifacts: 0 })
  await stop()
  put(list, keep)
  run(process.execPath, ['scripts/bundle-actions.ts'], 'A-back-to-game')
}
