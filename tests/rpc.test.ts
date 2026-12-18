import test from 'node:test'
import assert from 'node:assert/strict'
import { contextUsage } from '../src/shared/protocol.ts'
import { piResponse } from '../src/core/agent/pi/response.ts'

const start = {
  type: 'response',
  id: 'r',
  command: 'prompt',
  success: true,
  data: { disposition: 'started' },
}
const delta = { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'ok' } }
const reply = { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'ok' }] }
const end = { type: 'message_end', message: reply }
const settled = { type: 'agent_settled', aborted: false }
function session() {
  const events: string[] = []
  const receive = piResponse('r', (d) => events.push(d))
  return { events, send: (event: unknown) => receive(JSON.stringify(event)) }
}
test('G6 RPC: no completion without acceptance, matching text and settlement', () => {
  assert.deepEqual(contextUsage(3700, 10000), { used: 3700, limit: 10000 })
  assert.deepEqual(contextUsage(10001, 10000), { used: 10001 })
  for (const invalid of [undefined, null, '10', 0, -1, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(contextUsage(invalid, 10000), undefined)
    assert.deepEqual(contextUsage(50, invalid), { used: 50 })
  }
  const { events, send } = session()
  for (const e of [start, delta, end, { type: 'agent_end' }]) assert.equal(send(e), undefined)
  assert.deepEqual(events, ['ok'])
  assert.equal(send(settled), 'ok')
  const other = session()
  assert.equal(other.send(end), undefined)
  assert.equal(other.send(settled), undefined)
  assert.deepEqual(other.events, [])
  assert.equal(other.send(start), 'ok')
})
test('G6 RPC: reject foreign, queued, failed, duplicate and tool events', () => {
  for (const event of [
    { ...start, id: 'old' },
    { ...start, success: false },
    ...['queued', 'handled'].map((disposition) => ({ ...start, data: { disposition } })),
  ])
    assert.throws(() => session().send(event), /PI_FAILED/)
  for (const bad of [
    start,
    settled,
    { type: 'tool_execution_start' },
    { type: 'extension_ui_request' },
    ...[
      { errorMessage: '400' },
      { stopReason: 'error' },
      { content: [{ type: 'toolCall' }] },
      { content: [{ type: 'text', text: 'other' }] },
    ].map((change) => ({ ...end, message: { ...reply, ...change } })),
  ]) {
    const { send } = session()
    send(start)
    send(delta)
    assert.throws(() => send(bad), /PI_FAILED/)
  }
  for (const bad of [delta, end, { ...settled, aborted: true }]) {
    const { send } = session()
    send(start)
    send(end)
    assert.throws(() => send(bad), /PI_FAILED/)
  }
  assert.throws(() => piResponse('r')('{'))
})
