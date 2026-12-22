import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { channel } from 'node:diagnostics_channel'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { askPi } from '../src/core/agent/pi/rpc.ts'
import { modelEndpoint } from '../src/shared/piRuntime.ts'
import { piTestConfigured as configured } from './support.ts'

// Faults enter via the real child's pipes. No extra command path in the adapter.
test(
  'G6: real Pi queue, cancellation, isolated retry, late data and worker failures',
  { skip: !configured(), timeout: 26000 },
  async (t) => {
    const requests: string[] = []
    const children: ChildProcessWithoutNullStreams[] = []
    const events = channel('child_process')
    const observe = (message: unknown) => {
      const child = (message as { process: ChildProcessWithoutNullStreams }).process
      children.push(child)
    }
    events.subscribe(observe)
    let received!: () => void
    const slow = new Promise<void>((ok) => {
      received = ok
    })
    const server = createServer(async (req, res) => {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const data = JSON.parse(raw)
      assert.equal(data.tools?.length ?? 0, 0)
      const { content } = data.messages.at(-1)
      const text = typeof content === 'string' ? content : content[0].text
      requests.push(text)
      if (text === 'slow') {
        received()
        return
      }
      const delta = { role: 'assistant', content: 'accepted-' + text }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.end(
        'data: ' +
          JSON.stringify({
            id: 'local',
            object: 'chat.completion.chunk',
            model: 'default_model',
            choices: [{ index: 0, delta, finish_reason: 'stop' }],
          }) +
          '\n\ndata: [DONE]\n\n',
      )
    }).listen(0, '127.0.0.1')
    t.after(() => {
      events.unsubscribe(observe)
      server.closeAllConnections()
      server.close()
      for (const child of children)
        if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    })
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const endpoint = {
      ...modelEndpoint(),
      port: address.port,
      remote: false,
      relayToken: undefined,
    }
    const output: string[] = []
    const run = (message: string, signal = new AbortController().signal) =>
      askPi(message, signal, {
        kind: 'chat',
        system: 'Reply in plain text.',
        onText: (delta) => output.push(delta),
        endpoint,
      })
    const controller = new AbortController()
    const cancelled = assert.rejects(run('slow', controller.signal), /CANCELLED/)
    await slow
    const old = children[0]
    const closed = once(old, 'close')
    const responses: {
      id: string
      command: string
      success: boolean
      data?: { disposition?: string; followUp?: string[] }
    }[] = []
    let buffer = ''
    // Cancel as soon as Pi acknowledges that a second input really is queued.
    old.stdout.prependListener('data', (chunk) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        const e = JSON.parse(line)
        if (e.type !== 'response') continue
        responses.push(e)
        if (e.id === 'follow') controller.abort()
      }
    })
    old.stdin.write(JSON.stringify({ type: 'follow_up', message: 'queued', id: 'follow' }) + '\n')
    await cancelled
    const retry = run('retry')
    const late = () =>
      old.stdout.emit(
        'data',
        '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"OLD"}}\n',
      )
    late()
    assert.equal(await retry, 'accepted-retry')
    await closed
    late()
    assert.equal(responses.find((r) => r.id === 'follow')?.data?.disposition, 'queued')
    assert.deepEqual(
      responses.filter((r) => r.command !== 'prompt').map((r) => r.command),
      ['follow_up', 'clear_queue', 'abort'],
    )
    assert.deepEqual(responses.find((r) => r.command === 'clear_queue')?.data?.followUp, ['queued'])
    assert(responses.every((r) => r.success))
    assert.deepEqual(requests, ['slow', 'retry'])
    assert.equal(output.join(''), 'accepted-retry')
    assert.notEqual(children[0].pid, children[1].pid)
    for (const fault of ['kill', 'malformed', 'old-id']) {
      const attempt = assert.rejects(run(fault), /PI_FAILED/)
      const child = children.at(-1)!
      if (fault === 'kill') child.kill('SIGKILL')
      else
        child.stdout.emit(
          'data',
          fault === 'malformed'
            ? '{\n'
            : '{"type":"response","command":"prompt","id":"old","success":true,"data":{"disposition":"started"}}\n',
        )
      await attempt
    }
    assert.equal(await run('fresh'), 'accepted-fresh')
    assert.deepEqual(requests, ['slow', 'retry', 'fresh'])
    t.diagnostic(
      JSON.stringify({
        requests,
        responses: responses.map((r) => r.command),
        sessions: children.length,
      }),
    )
  },
)
