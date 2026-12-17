// Controlled loopback replies through real Pi. Inspect actual request bodies and Core dispatch IDs.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { control } from './control.mjs'
import { project, episode, shot } from '../../dist/shared/video.js'

const root = mkdtempSync('/tmp/tc-context-')
console.log(root)
const trace = join(root, 'operations')
process.env.TAICHU_VIDEO_TRACE = trace
const p = project('渡口')
p.cast = [{ name: '林夏', aliases: '小夏、海鸥', id: 'xia', voice: 'Tingting', look: '蓝衣' }]
const [a, b, c] = (p.episodes = [1, 2, 3].map(episode))
a.shots = [
  { ...shot(1), cast: ['xia'], end: '约定在原码头再见' },
  { ...shot(2), end: '无关人物不能泄露' },
]
b.shots = [{ ...shot(1), end: '未授权第二集原文' }]
c.shots = Array.from({ length: 120 }, (_, i) => ({
  ...shot(i + 1),
  cast: ['xia'],
  title: '尾'.repeat(120),
  locked: i === 119,
}))
let mode, changed, seen
const server = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const payload = JSON.parse(body)
  assert(payload.tools.some((x) => x.function.name === 'inspect_cut'))
  const history = payload.messages.filter((x) => x.role === 'tool')
  const previous = history.at(-1)
  const last = previous && JSON.parse(previous.content)
  if (previous) {
    assert(Buffer.byteLength(previous.content) <= 8192)
    const events = readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse)
    assert(
      events.some(
        (x) =>
          x.phase === 'verified' &&
          x.callId === previous.tool_call_id &&
          x.outcome === last.outcome,
      ),
    )
    assert(!body.includes('无关人物不能泄露') && !body.includes('未授权第二集原文'))
    seen.push(last)
  }
  const n = history.length
  let name = 'inspect_cut',
    args = {}
  if (mode === 'pages') {
    if (n === 1) {
      name = 'edit_shot'
      args = { shot: 80, field: 'title', value: '未经读取' }
    }
    if (n === 2) args = { offset: seen[0].result.工程.下一页 }
    if (n >= 3) name = ''
  } else if (mode === 'budget') {
    args = { offset: n }
  } else if (n === 1) {
    if (mode === 'stale') await changed()
    args = { earlier: true }
  } else if (n === 2) {
    name = 'edit_shot'
    args = { shot: 120, field: 'title', value: '锁定项' }
  } else if (n > 2) name = ''
  const chunk = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          object: 'chat.completion.chunk',
          id: 'msg',
          model: 'default_model',
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  chunk({ role: 'assistant' })
  if (name) {
    chunk({
      tool_calls: [
        {
          index: 0,
          id: mode + '-' + n,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    })
    chunk({}, 'tool_calls')
  } else chunk({ content: '只核对材料' }, 'stop')
  res.end('data: [DONE]\n\n')
}).listen(0, '127.0.0.1')
await once(server, 'listening')
process.env.TAICHU_PI_PORT = String(server.address().port)
try {
  await control(join(root, 'work'), async ({ call, task, read }) => {
    await call('save', p)
    for (mode of ['pages', 'deny', 'grant', 'budget', 'stale']) {
      seen = []
      const draft = structuredClone(p)
      draft.name = '更新后的工程'
      changed = () => call('save', draft)
      const query = {
        episode: c.id,
        mode: 'plan',
        page: '导演台',
        titleOnly: true,
        text: '核对剪辑',
        ...(['pages', 'budget'].includes(mode) ? {} : { focus: c.shots[119].id }),
        ...(['grant', 'stale'].includes(mode) ? { referenceEpisode: a.id } : {}),
      }
      const result = task('produce', query)
      if (mode === 'stale' || mode === 'budget') await assert.rejects(result)
      else await result
      const state = await read()
      assert.deepEqual(state.project, mode === 'stale' ? draft : p)
      const first = seen[0].result.工程
      assert.equal(first.修订, 1)
      if (mode === 'pages') {
        assert(first.下一页 > 0 && first.未覆盖.length)
        assert.equal(seen[1].outcome, 'refused')
        assert.equal(seen[2].result.工程.镜头[0][0], first.下一页 + 1)
      } else if (mode === 'budget') {
        assert(state.jobs[0].output.trace.length >= 7)
        assert.match(state.jobs[0].detail, /缩小选区/)
      } else {
        assert.equal(first.镜头[0][9], c.shots[119].id)
        assert.equal(first.镜头[0][2], true)
        assert.equal(first.镜头[0][0], 120)
        if (mode === 'stale') assert.equal(seen.length, 1)
        else {
          assert.equal(seen[2].outcome, 'refused')
          assert.equal(seen[1].outcome, mode === 'grant' ? 'read' : 'refused')
          assert.equal(JSON.stringify(seen).includes('约定在原码头再见'), mode === 'grant')
        }
      }
      console.log(
        'PASS',
        mode,
        'receipts',
        seen.map((x) => x.outcome),
        state.jobs[0].detail,
      )
    }
  })
} finally {
  server.closeAllConnections()
  server.close()
}
