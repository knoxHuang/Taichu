// Replay on the frozen tree. No dependency on the current layout.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EventEmitter } from 'node:events'
import { stripTypeScriptTypes } from 'node:module'
const root = fs.mkdtempSync('/tmp/taichu-design-')
const path = (name) => join(root, name)
const read = (name) => fs.readFileSync(path(name), 'utf8')
const write = (name, data) => fs.writeFileSync(path(name), data)
const load = (name) => import(pathToFileURL(path(name)))
const section = (f, a, b) => {
  const s = read(f),
    i = s.indexOf(a),
    j = s.indexOf(b, i)
  assert(i >= 0 && j > i)
  return s.slice(i, j)
}
execFileSync('tar', ['-xf', '-', '-C', root], {
  input: execFileSync('git', [
    'archive',
    'baseline-m04',
    'src',
    'package.json',
    'tests/extensions',
  ]),
})
const desktop = 'src/desktop/main.ts',
  chat = 'src/renderer/Chat.tsx'
const index = section(desktop, '  const ids = new Set(s.archived', '  archives.set')
const titles = section(chat, '  const titles =', '  const threads:')
const data = {
  archivedThreads: ['a', 'b'],
  threadMeta: { a: { title: 'rename' } },
  turns: [
    { id: '1', thread: 'a', text: 'first', plan: true },
    { id: '2', thread: 'b', text: 'second' },
    { id: '3', thread: 'a', text: 'third' },
  ],
}
const shared = `function summary(s){
 const rows=new Map()
 for(const t of s.turns){
 const id=t.thread, prev=rows.get(id)
 rows.delete(id)
 rows.set(id,{id,title:s.threadMeta?.[id]?.title??prev?.title??t.text,last:t.id,plan:!!(prev?.plan||t.plan)})
 }
 return rows
}`
const module = (body) => stripTypeScriptTypes('export default function(s){' + body + '}')
for (const split of [false, true]) {
  for (const [name, body] of [
    ['archive', index + 'return entries'],
    ['sidebar', titles + 'return titles'],
  ]) {
    write(name + '.mjs', module(split ? shared + ';return summary(s)' : body))
    const fn = (await import(pathToFileURL(path(name + '.mjs')) + '?' + split)).default
    const rows = fn(data)
    assert.deepEqual(
      [rows.get('a').title, rows.get('a').last, rows.get('b').title],
      ['rename', '3', 'second'],
    )
    if (name === 'archive') assert.equal(rows.get('a').plan, true)
    if (name === 'sidebar') assert.deepEqual([...rows.keys()], ['b', 'a'])
  }
  console.log('projection', { split, titleRules: split ? 1 : 2, passed: true })
}
// Directory move alone versus isolating a leaf export. Same TSX, same lookup.
const composer = 'src/renderer/Composer.tsx'
const mark = section(composer, 'export function Mark', 'type Props')
for (const [layout, body] of [
  ['layer', read(composer)],
  ['feature', read(composer)],
  ['leaf', mark],
]) {
  const ts = (await import('typescript')).default
  const js = ts.transpileModule(body, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
  }).outputText
  const source = ts.createSourceFile('out.js', js, ts.ScriptTarget.Latest)
  const imports = source.statements
    .filter(ts.isImportDeclaration)
    .map((x) => x.moduleSpecifier.text)
  const line = body.split('\n').findIndex((l) => l.includes('export function Mark')) + 1
  assert(line > 0)
  console.log(layout, { line, lines: body.trimEnd().split('\n').length, imports })
}
const storeFile = 'src/core/store.ts'
const { workspace } = await load(storeFile)
fs.mkdirSync(path('ws'))
const store = workspace(path('ws'), true)
store.appendTurn({ ...data.turns[0], files: [], reply: 'ok' })
const manifest = path('ws/workspace.taichu.json')
const initial = fs.readFileSync(manifest)
write(
  'src/core/readonly.ts',
  section(storeFile, 'import { validWidgets', '  function save(') + 'return {snapshot}}',
)
for (const mode of ['store', 'readonly']) {
  const api = await load('src/core/' + mode + '.ts')
  const view = api.workspace(path('ws'), false)
  assert.deepEqual(view.snapshot().turns, store.snapshot().turns)
  assert.deepEqual(fs.readFileSync(manifest), initial)
  console.log(mode, Object.keys(view))
}
// Add one dependency, keep the processor, permission and pinned code unchanged.
process.env.TAICHU_VALIDATION = '1'
const { extensions } = await load('src/core/extensions.ts')
const file = 'tests/extensions/archive/manifest.json'
const spec = JSON.parse(read(file))
for (const requires of [[], ['preview']]) {
  write(file, JSON.stringify({ ...spec, requires }))
  const host = extensions(store, () => {})
  const current = () => host.snapshot().extensions
  const ready = () => current().find((p) => p.id === 'archive').ready
  const predicted = () =>
    ready() && requires.every((id) => current().some((p) => p.id === id && p.ready))
  const states = () => [ready(), predicted()]
  const log = [states()]
  const socket = Object.assign(new EventEmitter(), { setTimeout() {}, write() {} })
  host.mount(
    {
      op: 'mount',
      workspaceId: host.snapshot().workspaceId,
      generation: current().find((p) => p.id === 'preview').generation,
      instance: 'one',
    },
    socket,
  )
  log.push(states())
  socket.emit('close')
  log.push(states())
  assert.deepEqual(
    log.map((x) => x[1]),
    requires.length ? [false, true, false] : [true, true, true],
  )
  console.log('requires', requires, '[actual,guarded]', log)
  host.stop()
}
