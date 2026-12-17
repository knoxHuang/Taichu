// Build a second studio only in a private copy. No edits to the real reviewed list.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { fixture } from '../../tests/support.ts'
import { project, shot } from '../../src/shared/video.ts'
import { selection, studioRead, studioCall } from '../../src/shared/studioClient.ts'
import { request } from '../../src/shared/client.ts'

const root = fs.mkdtempSync('/tmp/taichu-mount-')
console.log(root)
const out = (file) => join(root, file)
const copy = (from, to = from) => fs.cpSync(from, out(to), { recursive: true })
for (const file of [
  'src',
  'scripts',
  'package.json',
  'tsconfig.json',
  'tests/support.ts',
  'tests/architecture.test.ts',
])
  copy(file)
fs.symlinkSync(resolve('node_modules'), out('node_modules'))
function replace(file, search, value) {
  const source = fs.readFileSync(out(file), 'utf8')
  assert(source.includes(search), file)
  fs.writeFileSync(out(file), source.replace(search, value))
}
function add(file, dest, path) {
  copy('tests/fixtures/notes/' + file, dest)
  replace(dest, '../../../src/' + path[0], path[1])
}
add('index.ts', 'src/core/packs/notes/index.ts', ['core/', '../../'])
add('NoteStudio.tsx', 'src/renderer/notes/NoteStudio.tsx', ['renderer/', '../'])
add('policy.ts', 'src/desktop/notesPolicy.ts', ['desktop/', './'])
fs.writeFileSync(
  out('src/core/packs/notes/manifest.json'),
  JSON.stringify({
    id: 'notes',
    action: 'notes',
    title: '笔记制作',
    description: '编辑笔记标题',
    requires: [],
    kind: 'studio',
    permission: 'project',
    input: 'document',
    output: 'media',
    api: 1,
    release: 1,
    minHost: 2,
    version: 1,
  }),
)
const list = 'scripts/reviewed-actions.json'
const reviewed = JSON.parse(fs.readFileSync(out(list)))
reviewed.push({
  id: 'notes',
  action: 'notes',
  feature: 'notes',
  imports: ['zod'],
  tools: ['notes_title', 'notes_length'].map((name) => ({ name, version: 1, effect: 'read' })),
})
fs.writeFileSync(out(list), JSON.stringify(reviewed))
fs.appendFileSync(out('src/desktop/notesPolicy.ts'), '\nexport default notePolicy\n')
fs.writeFileSync(
  out('src/renderer/notes/view.ts'),
  `
import {FileText} from 'lucide-react'
import {lazy} from 'react'
import type {StudioView} from '../ui/StudioSlot.tsx'
const view: StudioView = {name:'Notes',label:'笔记',Icon:FileText,
   Editor:lazy(async()=>({default:(await import('./NoteStudio.tsx')).NoteStudio})),
   title:p=>(p as {title?:string}|undefined)?.title}
export default view
`,
)
function run(cmd, args) {
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit' })
}
run('npm', ['run', 'build'])
run(process.execPath, [
  '--test',
  '--test-name-pattern=production dependency graph',
  'tests/architecture.test.ts',
])
const end = []
const f = fixture({ after: (fn) => end.unshift(fn) })
f.env.TAICHU_PI_DIR = 'disabled'
process.env.HOME = f.home
const { dir } = f
const second = join(f.home, '换区')
const snapshot = async (directory = dir) => (await request(directory, { op: 'open' })).snapshot
const entry = out('dist/core/main.js')
let core = f.core(dir, '', entry)
let app, page
const profile = join(f.home, 'profile')
const hit = (name) => page.getByRole('button', { name, exact: true }).click()
const title = () => page.getByLabel('笔记标题', { exact: true })
const link = (name) => page.locator('.workspaceItem').getByText(name, { exact: true })
const waitTitle = async (name) =>
  page.waitForFunction(
    (name) => document.querySelector('[aria-label="笔记标题"]')?.value === name,
    name,
  )
async function launch(main = out('dist/desktop/main.js')) {
  app = await _electron.launch({ args: [main, dir, '--user-data-dir=' + profile], env: f.env })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  await page.locator('.online').waitFor()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    globalThis.prompts = []
    dialog.showMessageBoxSync = () => 1
    dialog.showMessageBox = async (_, options) => {
      globalThis.prompts.push(options)
      if (globalThis.hold)
        await new Promise((resolve) => {
          globalThis.resume = resolve
        })
      return { response: globalThis.accept ? 1 : 0, checkboxChecked: false }
    }
  })
}
async function close() {
  await app.close()
  app = undefined
  core.child.kill()
  await core.exit
}
try {
  await core.ready
  await f.core(second, '', entry).ready
  fs.mkdirSync(profile)
  fs.writeFileSync(
    join(profile, 'taichu-recent.json'),
    JSON.stringify([
      { directory: fs.realpathSync(second), workspaceId: (await snapshot(second)).workspaceId },
    ]),
  )
  const s = await snapshot()
  const note = selection(s, 'notes'),
    video = selection(s, 'videopack')
  const save = (scope, method, args) =>
    studioCall(s, scope, { command: crypto.randomUUID(), method, args })
  const p = project('车站')
  p.episodes[0].shots.push(shot(1))
  await save(video, 'save', p)
  await save(note, 'produce', { title: '旧标题' })
  const read = async () => studioRead(dir, selection(await snapshot(), 'notes'))
  const names = async () => (await f.cli('tools', dir)).map((t) => t.name)
  assert.deepEqual(await names(), [
    'workspace_status',
    'video_summary',
    'video_check',
    'video_episodes',
    'notes_title',
    'notes_length',
  ])
  await launch()
  await link('旧标题').click()
  await waitTitle('旧标题')
  const config = await page.evaluate(
    async (scope) => {
      const initial = await window.taichu.studio(scope)
      const reply = await window.taichu.studio(scope, {
        method: 'configureMedia',
        command: crypto.randomUUID(),
      })
      return { profiles: initial.state?.profiles, error: reply.error }
    },
    { ...note, base: 1 },
  )
  assert.equal(config.profiles, undefined)
  assert(config.error)
  await title().fill('新标题🌱')
  await link('车站').click()
  await page.locator('.vp-top').waitFor()
  const decline = await page.evaluate(
    (scope) =>
      window.taichu.studio(scope, {
        method: 'produce',
        command: crypto.randomUUID(),
        args: { mode: 'plan', text: '只提议修改第一镜' },
      }),
    { ...video, base: 1 },
  )
  assert(decline.cancelled)
  await link('旧标题').click()
  assert.equal(await title().inputValue(), '新标题🌱')
  await hit('保存标题')
  await page.getByText('已取消', { exact: true }).waitFor()
  assert.equal((await read()).revision, 1)
  const prompts = await app.evaluate(() => {
    globalThis.accept = true
    return globalThis.prompts
  })
  assert.match(prompts[0].detail, /短剧制作.*\n车站 · 只提议修改第一镜/)
  assert.match(prompts[1].detail, /笔记制作.*\n旧标题 → 新标题🌱/)
  assert(!prompts[1].detail.includes('导演'))
  await hit('保存标题')
  await link('新标题🌱').waitFor()
  assert.equal((await f.cli('call', dir, 'notes_title', '{}')).result, '新标题🌱')
  assert.equal((await f.cli('call', dir, 'notes_length', '{}')).result, 4)
  await hit('撤销标题')
  await link('旧标题').waitFor()
  await waitTitle('旧标题')
  assert.equal((await read()).revision, 3)
  console.log('Two editors, distinct produce prompts, decline, save, two reads and undo OK')
  await title().fill('迟到的修改')
  await app.evaluate(() => {
    globalThis.hold = true
  })
  await hit('保存标题')
  for (let i = 0; i < 100 && !(await app.evaluate(() => !!globalThis.resume)); i++)
    await page.waitForTimeout(30)
  const toggle = async (enable) =>
    request(dir, {
      op: 'toggle',
      workspaceId: s.workspaceId,
      generation: (await snapshot()).studios.find((p) => p.id === 'notes').generation,
      enable,
    })
  await toggle(false)
  assert.deepEqual(await names(), [
    'workspace_status',
    'video_summary',
    'video_check',
    'video_episodes',
  ])
  await app.evaluate(() => globalThis.resume())
  await toggle(true)
  await assert.rejects(save({ ...note, base: 3 }, 'produce', { title: '不应写入' }))
  assert.equal((await read()).project.title, '旧标题')
  assert.equal((await read()).revision, 3)
  await link('旧标题').click()
  await title().fill('换区前草稿')
  page.once('dialog', (d) => d.dismiss())
  await hit('切换工作区')
  await page.locator('.picker').getByText('换区', { exact: true }).click()
  await page.locator('.picker').waitFor({ state: 'hidden' })
  assert.equal(await title().inputValue(), '换区前草稿')
  page.once('dialog', (d) => d.accept())
  await hit('切换工作区')
  await page.locator('.picker').getByText('换区', { exact: true }).click()
  await link('旧标题').waitFor({ state: 'hidden' })
  await hit('笔记制作')
  await waitTitle('')
  assert.equal((await read()).revision, 3)
  console.log('Revocation while confirming, stale grant, dirty workspace switch OK')
  await close()
  // A missing optional module must not take the other studio offline.
  const module = out('dist/core/packs/notes/index.js')
  fs.renameSync(module, module + '.offline')
  core = f.core(dir, '', entry)
  await core.ready
  assert.deepEqual(await names(), [
    'workspace_status',
    'video_summary',
    'video_check',
    'video_episodes',
  ])
  assert((await snapshot()).diagnostics.some((line) => line.includes('notes: tools unavailable')))
  assert.equal((await f.cli('call', dir, 'video_summary', '{}')).result.result.count, 1)
  core.child.kill()
  await core.exit
  fs.renameSync(module + '.offline', module)
  console.log('Missing module isolated, sibling read OK')
  core = f.core(dir, '', resolve('dist/core/main.js'))
  await core.ready
  await launch(resolve('dist/desktop/main.js'))
  await link('车站').waitFor()
  assert.equal(await page.getByText('笔记制作', { exact: true }).count(), 0)
  assert(!(await names()).includes('notes_title'))
  await close()
  core = f.core(dir, '', entry)
  await core.ready
  await launch()
  await link('旧标题').click()
  await waitTitle('旧标题')
  assert.equal((await read()).revision, 3)
  console.log('Cold open without notes and restoration OK')
} catch (e) {
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(-530))
  throw e
} finally {
  await app?.close()
  for (const done of end) await done()
}
