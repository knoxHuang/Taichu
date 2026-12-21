// Replay the synthetic trace. A complete tool chain is not a judgement of user intent.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
const read = (name) => fs.readFileSync(join(root, name), 'utf8')
const rpc = read('operations.jsonl.rpc').trim().split('\n').map(JSON.parse)
const change = process.argv.includes('--change')
const current = change || process.argv.includes('--current')
const dialogue = change || process.argv.includes('--dialogue')
const guard = process.argv.includes('--guard')
const baseline = process.argv.find((v) => v.startsWith('--against='))?.slice(10)
const pattern = change ? /^change-.*\.json$/ : dialogue ? /^dialog-.*\.json$/ : /^[12]-.*\.json$/
const files = fs.readdirSync(root).filter((name) => pattern.test(name))
const flows = new Map()
const first = new Map()
const ids = new Set()
const results = []
for (const file of files) {
  const { id, trial, start, diff, accept, after, reply, calls, trace } = JSON.parse(read(file))
  if (current && baseline) {
    const before = JSON.parse(fs.readFileSync(join(baseline, file), 'utf8'))
    assert.deepEqual(before.trial, trial)
    assert.deepEqual(before.start, start)
  }
  if (
    current &&
    (trial.expect === 'ask' || trial.expect === 'direction' || trial.text === '取消')
  ) {
    assert.deepEqual(calls, [], id)
    assert.deepEqual(trace, [], id)
    assert(!diff && !accept && !trial.end)
    assert.deepEqual(start, after)
    if (trial.text === '取消') assert.match(reply, /已取消/)
    else if (trial.expect === 'direction' || id === 'dialog-partial-1' || id === 'change-drop-1')
      assert.match(
        reply,
        trial.recent === 'duration' ? /时长减少多少秒/ : /原声音量减少多少个百分点/,
      )
    else assert.match(reply, /时长还是原声音量/)
    if (dialogue) {
      const flow = id.slice(0, -2)
      const previous = flows.get(flow) ?? []
      assert.equal(previous.length, Number(id.at(-1)))
      flows.set(flow, [...previous, trial.text])
    } else if (id.startsWith('1-')) first.set(trial.id, reply)
    else assert.equal(first.get(trial.id), reply)
    results.push({ id, trial, start, diff, accept, after, reply, chain: [], local: true })
    continue
  }
  const { request } = calls[0]
  const [system, user] = request.messages
  assert.equal(request.messages.length, 2, id)
  assert.equal(system.role, 'system')
  assert.equal(user.role, 'user')
  const text = user.content[0].text
  assert(!text.includes('TEST_ONLY_PRIVATE'))
  const message = text.split('当前用户消息\n\n').at(-1)
  const resolved = message !== trial.text
  if (current) {
    assert(!text.includes('待补充的用户原话') && !text.includes('用户补充原文'))
    if (!trial.end) assert.equal(message, trial.text)
  } else if (resolved) {
    assert(dialogue && guard && process.argv.includes('--resolve'))
    assert(text.includes('用户补充原文' + JSON.stringify(trial.text)))
    assert(trial.end, 'never complete a partial or stale request')
  }
  const prefix = '待补充的用户原话（按顺序）'
  const prior = text.startsWith(prefix) ? JSON.parse(text.split('\n')[0].slice(prefix.length)) : []
  if (resolved && !current) assert(prior.length)
  if (dialogue) {
    const flow = id.slice(0, -2)
    const previous = flows.get(flow) ?? []
    assert.equal(previous.length, Number(id.at(-1)))
    if (prior.length) {
      assert.deepEqual(prior, previous.slice(-prior.length))
      assert(!/^dialog-(cancel|manual|switch)/.test(flow), 'stale continuation')
    }
    flows.set(flow, [...previous, trial.text])
  } else assert(!prior.length)
  const tools = request.tools.map((t) => t.function)
  const names = ['read_draft']
  if (current ? trial.end : trial.expect !== 'read') {
    names.push('adjust_draft')
    assert.deepEqual(tools[1].parameters.properties.property.enum, ['duration', 'gain'])
    const line = text.split('\n').find((l) => l.startsWith('本轮起始读数'))
    const initial = JSON.parse(line.slice(line.indexOf('{')))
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
  if (!dialogue) {
    if (baseline && !current) {
      const before = JSON.parse(fs.readFileSync(join(baseline, file), 'utf8'))
      assert.deepEqual(before.trial, trial)
      assert.deepEqual(before.start, start)
      const original = before.calls[0].request
      const normalize = (input) => {
        const value = structuredClone(input)
        value.messages[0].content = value.messages[0].content.replace(/<cwd>.*?<\/cwd>/s, '<cwd/>')
        if (!guard)
          value.messages[0].content = value.messages[0].content.slice(
            value.messages[0].content.indexOf('<model>'),
          )
        return value
      }
      assert.deepEqual(normalize(request), normalize(original), id)
    }
    if (id.startsWith('1-')) first.set(trial.id, prompt)
    else assert.equal(prompt, first.get(trial.id), id)
  }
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
      const blocked = guard && events[0]?.phase === 'clarify'
      assert.equal(events[0].phase, blocked ? 'clarify' : 'check')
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
      if (blocked) {
        assert.equal(events.length, 1)
        assert.equal(receipt.error, 'CLARIFY')
        assert(!diff && !accept)
      } else if (receipt.error) {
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
  assert.equal(
    trace.filter((e) => e.phase === 'check' || (guard && e.phase === 'clarify')).length,
    chain.length,
  )
  assert.equal(trace.filter((e) => e.phase === 'apply').length, Number(accept))
  if (current && trial.end) {
    // Check the requested operation, even if applying a different mode gives the same value.
    const axis = start[0] !== trial.end[0] ? 0 : 1
    const absolute =
      /^(?:dialog-(?:set-|complete-|replace-)|change-(?:absolute|correct|restart)-|[12]-override-)/.test(
        id,
      )
    const mode = absolute ? 'set' : trial.end[axis] > start[axis] ? 'add' : 'subtract'
    const amount = absolute ? trial.end[axis] : Math.abs(trial.end[axis] - start[axis])
    const property = axis === 0 ? 'duration' : 'gain'
    const edits = chain.filter((c) => c.tool === 'adjust_draft')
    assert.deepEqual(
      edits.map((c) => c.args),
      [{ property, mode, amount }],
      id,
    )
    assert(accept, id)
    const unit = axis === 0 ? '秒' : absolute ? '%' : '个百分点'
    const label = axis === 0 ? '当前镜头时长' : '原声音量'
    const verb = { add: '增加', subtract: '减少', set: '设为' }[mode]
    assert.equal(message, '将' + label + verb + ' ' + amount + ' ' + unit)
    assert.equal(text, text.split('\n')[0] + '\n\n当前用户消息\n\n' + message)
  }
  assert.deepEqual(after, accept ? trial.end : start)
  results.push({
    id,
    trial,
    start,
    diff,
    accept,
    after,
    reply,
    chain,
    ...(dialogue || current ? { prior, message } : {}),
  })
}
if (dialogue) {
  assert.equal(flows.size, change ? 7 : 12)
  assert.equal(results.length, change ? 17 : 26)
} else {
  assert.equal(first.size, 18)
  assert.equal(results.length, 36)
}
assert.equal(ids.size, rpc.filter((r) => r.type === 'tool_execution_start').length)
console.log(JSON.stringify(results, null, 2))
