import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fixture } from '../support.ts'

type Frame = { tool: string; result?: { output?: string; value?: number }; error?: string }
type Choice = string | { name: string; args: object }
export async function model(
  t: TestContext,
  choose: (previous: Frame[], tools: string[], prompt: string) => Choice | Promise<Choice>,
) {
  const f = fixture(t)
  const requests: Frame[][] = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const { messages, tools } = JSON.parse(text)
    const previous = messages
      .filter((m: { role: string }) => m.role === 'tool')
      .map((m: { content: string }) => JSON.parse(m.content))
    requests.push(previous)
    const choice = await choose(
      previous,
      tools.map((v: { function: { name: string } }) => v.function.name),
      messages.find((m: { role: string }) => m.role === 'user').content[0].text,
    )
    const event = (delta: unknown, finish_reason: string | null) =>
      'data: ' +
      JSON.stringify({
        object: 'chat.completion.chunk',
        id: 'model',
        model: 'default_model',
        usage: finish_reason
          ? {
              prompt_tokens: finish_reason === 'stop' ? 500 : 70,
              completion_tokens: 10,
              total_tokens: finish_reason === 'stop' ? 510 : 80,
            }
          : undefined,
        choices: [{ index: 0, delta, finish_reason }],
      }) +
      '\n\n'
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write(event({ role: 'assistant' }, null))
    if (typeof choice === 'string') res.write(event({ content: choice }, 'stop'))
    else {
      res.write(
        event(
          {
            tool_calls: [
              {
                type: 'function',
                index: 0,
                id: 'call_' + requests.length,
                function: { name: choice.name, arguments: JSON.stringify(choice.args) },
              },
            ],
          },
          null,
        ),
      )
      res.write(event({}, 'tool_calls'))
    }
    res.end('data: [DONE]\n\n')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  f.env.TAICHU_PI_PORT = String(address.port)
  return { f, requests }
}
