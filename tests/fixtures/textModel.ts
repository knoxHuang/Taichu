import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import type { fixture } from '../support.ts'

export async function textModel(
  t: TestContext,
  f: ReturnType<typeof fixture>,
  reply: (prompt: string) => string | null | undefined,
) {
  const requests: { prompt: string; system: string }[] = []
  const flatten = (content: string | { text: string }[]) =>
    typeof content === 'string' ? content : content.map((part) => part.text).join('')
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const data = JSON.parse(raw)
    assert.equal(req.method, 'POST')
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(data.model, 'default_model')
    assert.equal(data.tools?.length ?? 0, 0)
    const prompt = flatten(data.messages.at(-1).content)
    const system = flatten(data.messages.find((m: { role: string }) => m.role === 'system').content)
    requests.push({ prompt, system })
    const content = reply(prompt)
    if (content === undefined) return // Keep feedback in flight until Pi cancels it.
    if (content === null) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Unexpected test prompt: ' + prompt } }))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(
      'data: ' +
        JSON.stringify({
          id: 'controlled',
          object: 'chat.completion.chunk',
          model: 'default_model',
          choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }],
        }) +
        '\n\ndata: [DONE]\n\n',
    )
  }).listen(0, '127.0.0.1')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  Object.assign(f.env, {
    TAICHU_PI_PORT: String(address.port),
    TAICHU_PI_MODEL_ID: 'default_model',
    TAICHU_PI_MODEL_NAME: '回环测试模型',
  })
  return requests
}

export function canvasModel(t: TestContext, f: ReturnType<typeof fixture>, holdFeedback = () => false) {
  const proposals = new Map<string, { value: number; type: string | string[] }>([
    ['把数值调到 2', { value: 2, type: 'slider' }],
    ['把数值调到 3', { value: 3, type: 'slider' }],
    ['把数值调到 3，组合滑杆和数字输入框', { value: 3, type: ['slider', 'number'] }],
    // The host must reject even a well-formed proposal for an unrelated request.
    ['把音量调到 3', { value: 3, type: 'slider' }],
  ])
  return textModel(t, f, (prompt) => {
    const feedback = /^Verified control value: ([23])\. Acknowledge the reading in JSON\.$/.exec(prompt)
    if (feedback) return holdFeedback() ? undefined : JSON.stringify({ observed: Number(feedback[1]) })
    const request = /\n用户请求：(".*")$/.exec(prompt)
    const proposal = request && proposals.get(JSON.parse(request[1]))
    return proposal ? JSON.stringify({ action: 'control', ...proposal }) : null
  })
}
