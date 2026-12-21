// Replay the synthetic trace. A complete tool chain is not a judgement of user intent.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
const read = (name) => fs.readFileSync(join(root, name), 'utf8')
const rpc = read('operations.jsonl.rpc').trim().split('\n').map(JSON.parse)
const files = fs.readdirSync(root).filter((name) => /^[12]-.*\.json$/.test(name))
const first = new Map()
const ids = new Set()
const results = []
for (const file of files) {
  const { id, trial, start, diff, accept, after, reply, calls, trace } = JSON.parse(read(file))
  const { request } = calls[0]
  const [system, user] = request.messages
  assert.equal(request.messages.length, 2, id)
  assert.equal(system.role, 'system')
  assert.equal(user.role, 'user')
  const text = user.content[0].text
  assert(!text.includes('TEST_ONLY_PRIVATE'))
  assert(text.endsWith('当前用户消息\n\n' + trial.text))
  const tools = request.tools.map((t) => t.function)
  const names = ['read_draft']
  if (trial.expect !== 'read') {
    names.push('adjust_draft')
    assert.deepEqual(tools[1].parameters.properties.property.enum, ['duration', 'gain'])
    const initial = JSON.parse(text.slice(text.indexOf('{'), text.indexOf('\n')))
    assert.deepEqual(
      initial.properties.map((d) => [d.property, d.value]),
      [
        ['duration', start[0]],
        ['gain', start[1]],
      ],
    )
    assert.equal(initial.recent ?? 'none', trial.recent)
  }
  assert.deepEqual(
    tools.map((t) => t.name),
    names,
    id,
  )
  // Pi uses a unique sandbox per turn. Ignore only the generated directory for this comparison.
  const prompt = JSON.stringify(request).replace(/<cwd>.*?<\/cwd>/, '<cwd/>')
  if (id.startsWith('1-')) first.set(trial.id, prompt)
  else assert.equal(prompt, first.get(trial.id), id)
  const chain = []
  for (const [i, c] of calls.entries()) {
    const deltas = c.response
      .split('\n')
      .filter((line) => line.startsWith('data: {'))
      .flatMap((line) => JSON.parse(line.slice(6)).choices.map((v) => v.delta))
    for (const call of deltas.flatMap((d) => d.tool_calls ?? [])) {
      const { id: key, function: action } = call
      assert(key && !ids.has(key), id)
      ids.add(key)
      const events = trace.filter((e) => e.callId === key)
      assert(
        rpc.some(
          (e) =>
            e.type === 'tool_execution_start' && e.toolCallId === key && e.toolName === action.name,
        ),
        id,
      )
      assert.equal(events[0].phase, 'check')
      assert.equal(events[0].name, action.name)
      const next = calls[i + 1].request.messages
      const sent = next.flatMap((m) => m.tool_calls ?? []).find((a) => a.id === key)
      assert.equal(sent.function.name, action.name)
      const args = JSON.parse(action.arguments)
      assert.deepEqual(JSON.parse(sent.function.arguments), args)
      const receipt = JSON.parse(
        next.find((m) => m.role === 'tool' && m.tool_call_id === key).content,
      )
      assert.equal(receipt.tool, action.name)
      if (receipt.error) {
        assert.equal(events.at(-1).phase, 'rejected')
        assert.equal(events.at(-1).error, receipt.error)
      } else {
        assert.equal(events.at(-1).phase, 'verified')
        const expected = events.some((e) => e.phase === 'apply') ? after : start
        assert.deepEqual(
          receipt.result.properties.map((p) => p.value),
          expected,
        )
      }
      chain.push({ key, tool: action.name, args, receipt })
    }
  }
  assert.equal(trace.filter((e) => e.phase === 'check').length, chain.length)
  assert.equal(trace.filter((e) => e.phase === 'apply').length, Number(accept))
  assert.deepEqual(after, accept ? trial.end : start)
  results.push({ id, trial, start, diff, accept, after, reply, chain })
}
assert.equal(first.size, 18)
assert.equal(results.length, 36)
assert.equal(ids.size, rpc.filter((r) => r.type === 'tool_execution_start').length)
console.log(JSON.stringify(results, null, 2))
