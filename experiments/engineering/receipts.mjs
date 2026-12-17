// Compare two dispatch policies with the existing director and real Core tool validator.
// No model, MCP connection, writes or command tickets.
import assert from 'node:assert/strict'
import { z } from 'zod'
import { validReview } from '../../src/core/publicTools.ts'
import { operation } from '../../src/core/defineOperation.ts'
import { operationTrace, scopedTools, toolCatalog } from '../../src/core/toolCatalog.ts'
import { brief, decide } from '../../src/core/packs/videopack/decisions.ts'
import { project, shot } from '../../src/shared/video.ts'

delete process.env.TAICHU_MCP_CONFIG
const signal = new AbortController().signal
const p = project('离线工具回放')
const e = p.episodes[0]
e.shots.push(shot(1), shot(2))
const original = structuredClone(p)
const state = { project: p, assets: [], jobs: [], services: {}, revision: 1 }
const request = brief.parse({
  episode: e.id,
  mode: 'plan',
  page: '导演台',
  text: '只把第一镜的镜名改成相逢',
  focus: e.shots[0].id,
})
const edit = { shot: 1, field: 'title', value: '相逢' }
const events = []
operationTrace.subscribe((row) => events.push(row))
const log = { trace: [] }
const decision = await decide(
  {
    async consult(_system, _prompt, declare) {
      const tools = scopedTools(declare(operation), signal, () => {})
      // The decoder belongs to this pack. Do not infer failure from arbitrary payload keys in Core.
      const result = z.union([
        z.strictObject({ error: z.string() }).transform(() => 'refused'),
        z.strictObject({ state: z.string() }).transform(() => 'proposed'),
      ])
      const replay = []
      for (const [id, name, args] of [
        ['early', 'edit_shot', edit],
        ['read', 'inspect_cut', {}],
        ['scope', 'edit_shot', { ...edit, shot: 2 }],
        ['allowed', 'edit_shot', edit],
      ]) {
        const payload = JSON.parse(await tools.invoke(id, name, args)).result
        const disposition = name === 'edit_shot' ? result.parse(payload) : 'read'
        assert(events.some((x) => x.callId === id && x.name === name && x.phase === 'verified'))
        replay.push([id, disposition, log.trace.length])
      }
      assert.deepEqual(replay, [
        ['early', 'refused', 0],
        ['read', 'read', 1],
        ['scope', 'refused', 1],
        ['allowed', 'proposed', 2],
      ])
      assert(!result.safeParse({ success: true }).success)
      assert(!result.safeParse({ state: 'ok', error: 'conflict' }).success)
      console.log('verified calls / pack outcomes', replay)
      return '回放结束'
    },
  },
  p,
  e,
  state,
  request,
  log,
)
assert.deepEqual(decision, { op: 'edit', ...edit })
assert.deepEqual(p, original)

// Public Studio tools only. Keep existing record computation and editor routes separate.
const snapshot = { revision: 1 }
const make = (name, effect = 'read', description = name) =>
  operation(name, description, effect, z.strictObject({}), () => 'ok')
const group = (owner, ops, names = [owner + '_summary']) => ({
  owner,
  ops,
  check() {},
  review: {
    id: owner,
    action: owner,
    tools: names.map((name) => ({ name, version: 1, effect: 'read' })),
  },
})
const names = (tools) => tools.specs.map((s) => s.name)
const catalog = (groups, blocked = []) =>
  toolCatalog(
    {
      snapshot: () => snapshot,
      studioTools: async () => groups,
      diagnose: (owner, reason) => blocked.push([owner, reason]),
    },
    snapshot,
    signal,
  )

const book = group('book', [make('book_summary')])
const print = group('print', [make('print_summary')])
const baseline = await (await catalog([book])).invoke('base', 'book_summary', {})
const wrong = group(
  'wrong',
  [make('wrong_summary'), make('wrong_edit', 'preview')],
  ['wrong_summary', 'wrong_edit'],
)
const duplicate = group(
  'dup',
  [make('dup_summary'), make('dup_summary')],
  ['dup_summary', 'dup_other'],
)
const mismatch = group('changed', [make('changed_summary')])
mismatch.ops[0].spec.version = 2
const bad = [
  group('reserved', [make('workspace_status')]),
  group('collision', [make('book_summary')]),
  group('huge', [make('huge_summary', 'read', '文'.repeat(16000))]),
  duplicate,
  wrong,
  mismatch,
]
// Compare unpartitioned dispatch to the production, reviewed catalog.
for (const extra of [bad[1], bad[2], duplicate])
  assert.throws(() => scopedTools([...book.ops, ...extra.ops], signal, () => {}), /CATALOG_LIMIT/)
assert(names(scopedTools(wrong.ops, signal, () => {})).includes('wrong_edit'))
for (const groups of [
  [book, ...bad, print],
  [...bad, book, print],
]) {
  const blocked = []
  const tools = await catalog(groups, blocked)
  assert.deepEqual(names(tools), ['workspace_status', 'book_summary', 'print_summary'])
  assert.equal(blocked.length, bad.length)
  assert.equal(await tools.invoke('next', 'book_summary', {}), baseline)
  await assert.rejects(tools.invoke('blocked', 'wrong_edit', {}), /MISSING/)
  console.log('survivors', names(tools), 'rejected groups', blocked)
}
const removed = await catalog([...bad, print])
assert.deepEqual(names(removed), ['workspace_status', 'print_summary'])
await assert.rejects(removed.invoke('after', 'book_summary', {}), /MISSING/)
console.log('owner pin after reversal and removal', names(removed))

// Reviewed tool names and effects must remain bound even without a competing live provider.
for (const [id, action, name, effect] of [
  ['copy', 'book', 'book_summary', 'read'],
  ['video', 'video', 'video_summary', 'read'],
  ['book', 'book', 'workspace_status', 'read'],
  ['book', 'book', 'book_edit', 'preview'],
])
  assert(!validReview({ id, action, tools: [{ name, version: 1, effect }] }))

let live = true
let calls = 0
const guarded = group('sample', [
  operation('sample_summary', 'test', 'read', z.strictObject({}), () => {
    calls++
    live = false
    return 'late'
  }),
])
guarded.check = () => {
  if (!live) throw Error('DISABLED')
}
const stale = await catalog([guarded])
await assert.rejects(stale.invoke('late', 'sample_summary', {}), /DISABLED/)
await assert.rejects(stale.invoke('again', 'sample_summary', {}), /DISABLED/)
assert.equal(calls, 1)
console.log('old grant cannot return or dispatch again')
