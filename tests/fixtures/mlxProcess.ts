// Temporary MLX process stand-in for the model manager's desktop integration test.
// This asserts the launch contract and serves a fixed response without reading model weights.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { basename, join } from 'node:path'

const args = process.argv.slice(2)
const port = args[args.indexOf('--port') + 1]
const folder = args[args.indexOf('--model') + 1]
const small = basename(folder) === 'Qwen3-0.6B-4bit'
assert.deepEqual(args, [
  '-I', '-m', 'mlx_lm.server', '--host', '127.0.0.1', '--port', port, '--model', folder,
  '--allowed-origins', 'http://127.0.0.1:' + port,
  ...(small ? ['--chat-template-args', '{"enable_thinking":false}'] : []),
  '--temp', '0',
])
assert.equal(process.env.HF_HUB_OFFLINE, '1')
assert.equal(process.env.TRANSFORMERS_OFFLINE, '1')
const requests = join(folder, 'fixture-requests')
createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const data = JSON.parse(raw)
    assert.equal(data.model, 'default_model')
    fs.appendFileSync(requests, 'completion\n')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end('data: ' + JSON.stringify({
      id: 'controlled-mlx-process',
      object: 'chat.completion.chunk',
      model: 'default_model',
      choices: [{ index: 0, delta: { role: 'assistant', content: '{"ok":true}' }, finish_reason: 'stop' }],
    }) + '\n\ndata: [DONE]\n\n')
    return
  }
  res.writeHead(404)
  res.end()
}).listen(Number(port), '127.0.0.1', () => {
  fs.appendFileSync(requests, 'ready\n')
  console.error('Starting httpd at 127.0.0.1 on port ' + port + '...')
})
