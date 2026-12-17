// Probe Pi 1.10.0 with a single explicit, read-only extension. No workspace or user files.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { nodeProfile } from '../../src/core/sandbox.ts'

const pkg = fs.realpathSync(process.env.TAICHU_PI_DIR)
const jiti = dirname(fileURLToPath(import.meta.resolve('jiti/package.json')))
const real = process.argv.includes('--model')
const port = Number(process.env.TAICHU_PI_PORT)
const root = fs.mkdtempSync('/private/tmp/taichu-native-probe-')
console.log(root)
const extension = `export default function (pi) {
  pi.registerTool({
    name:'read_level', label:'Read', executionMode:'sequential',
    description:'读取当前画布实际亮度档位。无参数。', parameters:{type:'object',properties:{},additionalProperties:false},
    async execute(id,args,signal,update,ctx) {
      const value=await ctx.ui.input('taichu.invoke',id,{signal})
      if(!value)throw Error('declined')
      return {content:[{type:'text',text:value}],details:{}}
    }
  })
}`
async function trial(level, enabled) {
  const home = fs.mkdtempSync(join(root, 'run-'))
  const events = [],
    inputs = []
  let dispatch = 0,
    result,
    error = '',
    id
  // Observe the *next model request* outside the adapter; never prefill the answer.
  const server = createServer(async (req, res) => {
    try {
      let body = ''
      for await (const chunk of req) body += chunk
      const input = JSON.parse(body)
      inputs.push(input)
      if (inputs.length > 4) throw Error('too many turns')
      if (real) {
        const reply = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          redirect: 'error',
        })
        res.writeHead(reply.status, { 'Content-Type': 'text/event-stream' })
        for await (const chunk of reply.body) res.write(chunk)
        res.end()
        return
      }
      const event = (delta, finish_reason = null) =>
        'data: ' +
        JSON.stringify({
          object: 'chat.completion.chunk',
          id: 'test',
          model: 'default_model',
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n'
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(event({ role: 'assistant' }))
      if (enabled && inputs.length === 1) {
        res.write(
          event({
            tool_calls: [
              {
                type: 'function',
                index: 0,
                id: 'call_01',
                function: { name: 'read_level', arguments: '{}' },
              },
            ],
          }),
        )
        res.write(event({}, 'tool_calls'))
      } else
        res.write(
          event(
            {
              content: enabled ? String(JSON.parse(input.messages.at(-1).content).level) : '无工具',
            },
            'stop',
          ),
        )
      res.end('data: [DONE]\n\n')
    } catch (e) {
      error += String(e)
      res.writeHead(500)
      res.end()
    }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = server.address().port
  const write = (file, body) => fs.writeFileSync(join(home, file), body)
  write(
    'models.json',
    JSON.stringify({
      providers: {
        taichu: {
          api: 'openai-completions',
          apiKey: 'local',
          baseUrl: 'http://127.0.0.1:' + endpoint + '/v1',
          models: [{ id: 'default_model', contextWindow: 32768, maxTokens: 256 }],
        },
      },
    }),
  )
  write('settings.json', '{"retry":{"enabled":false},"compaction":{"enabled":false}}')
  write('bridge.mjs', extension)
  const sandbox =
    nodeProfile +
    `
    (allow file-read* file-map-executable (subpath (param "PKG")) (subpath (param "JITI")))
    (allow file-read* (literal (param "HOME") (string-append (param "HOME") "/bridge.mjs")
       (string-append (param "HOME") "/settings.json") (string-append (param "HOME") "/models.json")))
    (allow file-read* file-write* (literal
       (string-append (param "HOME") "/auth.json") (string-append (param "HOME") "/models-store.json")
       (string-append (param "HOME") "/auth.json.lock") (string-append (param "HOME") "/settings.json.lock")
       (string-append (param "HOME") "/models-store.json.lock")))
    (allow network-outbound (remote tcp "localhost:${endpoint}"))`
  const start = performance.now()
  const child = spawn(
    '/usr/bin/sandbox-exec',
    [
      '-D',
      'NODE=' + process.execPath,
      '-D',
      'PKG=' + pkg,
      '-D',
      'JITI=' + jiti,
      '-D',
      'HOME=' + home,
      '-p',
      sandbox,
      process.execPath,
      join(pkg, 'dist/bundle/cli.js'),
      '--mode',
      'rpc',
      '--no-session',
      '--provider',
      'taichu',
      '--model',
      'default_model',
      '--thinking',
      'off',
      '--offline',
      '--no-approve',
      '--no-extensions',
      '--no-mcp',
      '--no-skills',
      '--no-prompt-templates',
      '--no-themes',
      '--no-context-files',
      ...(enabled ? ['-e', join(home, 'bridge.mjs'), '--tools', 'read_level'] : ['--no-tools']),
      '--system-prompt',
      '你是创作助手。遇到实时读数必须先调用提供的工具。拿到结果后仅用数字回答。没有工具时回答无工具。',
    ],
    {
      cwd: home,
      env: {
        NODE_PATH: dirname(jiti),
        JITI_FS_CACHE: 'false',
        HOME: home,
        TMPDIR: home,
        PI_CODING_AGENT_DIR: home,
        PI_OFFLINE: '1',
        NODE_DISABLE_COMPILE_CACHE: '1',
        NO_PROXY: '127.0.0.1',
        PATH: '/usr/bin:/bin',
      },
    },
  )
  const exited = once(child, 'close')
  const timeout = setTimeout(() => child.kill('SIGKILL'), 25000)
  child.stderr.on('data', (s) => (error += s))
  const send = (o) => child.stdin.write(JSON.stringify(o) + '\n')
  send({ id: 'read', type: 'prompt', message: '当前画布的实际亮度档位是多少？' })
  for await (const line of createInterface({ input: child.stdout })) {
    const e = JSON.parse(line)
    events.push(e)
    if (e.type === 'tool_execution_start' && e.toolName === 'read_level') id = e.toolCallId
    if (
      e.type === 'extension_ui_request' &&
      e.method === 'input' &&
      e.title === 'taichu.invoke' &&
      id &&
      e.placeholder === id &&
      enabled
    ) {
      dispatch++
      send({ type: 'extension_ui_response', id: e.id, value: JSON.stringify({ level }) })
    }
    if (e.type === 'message_end' && e.message.role === 'assistant')
      result = e.message.content.find((x) => x.type === 'text')?.text
    if (e.type === 'agent_settled' || (e.type === 'response' && !e.success)) {
      child.kill('SIGKILL')
      break
    }
  }
  await exited
  clearTimeout(timeout)
  server.close()
  server.closeAllConnections()
  const trace = {
    real,
    enabled,
    level,
    dispatch,
    result,
    id,
    ms: Math.round(performance.now() - start),
    tools: inputs[0]?.tools?.map((t) => t.function.name) ?? [],
  }
  write('trace.json', JSON.stringify({ trace, inputs, events, error }, null, 2))
  console.log(JSON.stringify(trace))
  assert.deepEqual(trace.tools, enabled ? ['read_level'] : [])
  assert.equal(dispatch, enabled ? 1 : 0)
  if (enabled) {
    assert.equal(inputs.length, 2)
    const read = inputs[1].messages.at(-1)
    assert.equal(read.role, 'tool')
    assert.equal(read.tool_call_id, id)
    assert.equal(JSON.parse(read.content).level, level)
    assert.equal(result?.trim(), String(level))
  }
}
for (const [level, on] of [
  [2, false],
  [2, true],
  [3, true],
])
  await trial(level, on)
