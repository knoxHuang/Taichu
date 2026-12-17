// Real Pi process, production registry and stdio MCP. The optional model is loopback-only.
import { createServer } from 'node:http'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { join, resolve } from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { request } from '../../dist/shared/client.js'
import { control } from './control.mjs'

const real = process.argv.includes('--model')
const upstream = Number(process.env.TAICHU_PI_PORT)
if (real) assert(Number.isInteger(upstream) && upstream > 1023 && upstream <= 65535)
const root = fs.mkdtempSync('/tmp/tcv-agent-'),
  dir = join(root, 'work')
console.log(root, real ? 'live' : 'controlled model')
fs.cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (p) => !p.endsWith('.taichu.lock'),
})
const trace = join(root, 'events.jsonl')
const observations = []
const peer = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/chat/completions')
    let body = ''
    for await (const chunk of req) body += chunk
    const { messages, tools } = JSON.parse(body)
    const seen = messages
      .filter((m) => m.role === 'tool')
      .map((m) => ({ id: m.tool_call_id, value: JSON.parse(m.content) }))
    observations.push({ tools: tools.map((t) => t.function.name), seen })
    fs.writeFileSync(join(root, 'requests.json'), JSON.stringify(observations), { mode: 0o600 })
    if (real) {
      const result = await fetch('http://127.0.0.1:' + upstream + req.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        body,
      })
      res.writeHead(result.status, { 'Content-Type': 'text/event-stream' })
      for await (const chunk of result.body) res.write(chunk)
      res.end()
      return
    }
    const sse = (delta, finish_reason = null) =>
      res.write(
        'data: ' +
          JSON.stringify({
            object: 'chat.completion.chunk',
            id: 'local',
            model: 'default_model',
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      )
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    sse({ role: 'assistant' })
    if (seen.length < 2) {
      sse({
        tool_calls: [
          {
            index: 0,
            id: 'video_' + seen.length,
            type: 'function',
            function: { name: seen.length ? 'video_check' : 'video_summary', arguments: '{}' },
          },
        ],
      })
      sse({}, 'tool_calls')
    } else
      sse(
        {
          content:
            '镜头数 ' +
            seen[0].value.result.result.count +
            '，检查项 ' +
            seen[1].value.result.count,
        },
        'stop',
      )
    res.end('data: [DONE]\n\n')
  } catch (err) {
    console.error(err.message)
    res.destroy()
  }
}).listen(0, '127.0.0.1')
await once(peer, 'listening')
const policy = join(root, 'access.json')
process.env.TAICHU_MCP_CONFIG = policy
process.env.TAICHU_VIDEO_TRACE = trace
process.env.TAICHU_PI_PORT = String(peer.address().port)
delete process.env.TAICHU_REMOTE
delete process.env.TAICHU_RELAY_TOKEN
const token = randomBytes(32).toString('hex')
try {
  await control(dir, async ({ read, s, scope }) => {
    const before = await read()
    const names = ['video_summary', 'video_check', 'video_episodes']
    const cli = async (...args) =>
      JSON.parse(
        (
          await promisify(execFile)(process.execPath, [
            'dist/cli.js',
            args[0],
            dir,
            ...args.slice(1),
          ])
        ).stdout,
      )
    const list = (await cli('tools')).map((t) => t.name)
    assert.deepEqual(list, ['workspace_status', ...names])
    const summary = await cli('call', 'video_summary', '{}')
    const check = await cli('call', 'video_check', '{}')
    const episodes = await cli('call', 'video_episodes', '{}')
    assert.deepEqual(await cli('call', 'video_summary', '{"episode":1}'), summary)
    await assert.rejects(cli('call', 'video_summary', '{"episode":0}'))
    const episode = before.project.episodes[0]
    assert.equal(summary.result.result.count, episode.shots.length)
    assert.equal(
      summary.result.result.seconds,
      episode.shots.reduce((sum, c) => sum + c.frames, 0) / 25,
    )
    assert.equal(summary.result.episode, episode.id)
    assert(!JSON.stringify(summary).includes(episode.shots[1].line || '___'))
    const result = await request(dir, {
      op: 'chat',
      id: randomUUID(),
      thread: randomUUID(),
      parent: null,
      files: [],
      picks: ['/tools'],
      epoch: s.epoch,
      workspaceId: s.workspaceId,
      modelGeneration: s.modelGeneration,
      text: '读取本工作区第一集的镜头数、总时长，再检查这一集有几条成片检查提示。只读。',
    })
    const response = result.snapshot.turns.at(-1).reply
    const recorded = fs
      .readFileSync(trace, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const returns = observations.at(-1)?.seen ?? []
    console.log('Pi', response)
    console.log('tools', JSON.stringify(observations.map((o) => o.tools)))
    for (const x of returns) {
      assert(
        recorded.some(
          (r) => r.phase === 'verified' && r.name === x.value.tool && r.callId === x.id,
        ),
      )
      if (x.value.tool === 'video_summary') assert.deepEqual(x.value, summary)
      if (x.value.tool === 'video_check') assert.deepEqual(x.value, check)
      if (x.value.tool === 'video_episodes') assert.deepEqual(x.value, episodes)
      console.log('verified -> next model request', x.value.tool, x.id)
    }
    const report = { real, list, observations, recorded, response, summary, check }
    fs.writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 })
    if (!real)
      assert.deepEqual(
        returns.map((x) => x.value.tool),
        ['video_summary', 'video_check'],
      )
    const grant = (allow) =>
      fs.writeFileSync(
        policy,
        JSON.stringify({
          directory: s.directory,
          workspaceId: s.workspaceId,
          server: { allow, keyHash: createHash('sha256').update(token).digest('hex') },
        }),
        { mode: 0o600 },
      )
    const client = new Client({ name: 'review', version: '1.0' })
    try {
      grant(['video_summary'])
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ['dist/mcp.js', dir],
          env: { HOME: process.env.HOME, TAICHU_MCP_TOKEN: token },
          stderr: 'pipe',
        }),
        { timeout: 5000 },
      )
      assert.deepEqual(
        (await client.listTools()).tools.map((t) => t.name),
        ['video_summary'],
      )
      const call = (name) => client.callTool({ name, arguments: {} })
      const receipt = async (name) => JSON.parse((await call(name)).content[0].text)
      assert.deepEqual(await receipt('video_summary'), summary)
      assert((await call('video_check')).isError)
      grant(['video_check'])
      assert((await call('video_summary')).isError)
      assert.deepEqual(await receipt('video_check'), check)
      await request(dir, {
        op: 'toggle',
        workspaceId: s.workspaceId,
        generation: scope.generation,
        enable: false,
      })
      assert((await call('video_check')).isError)
      assert.deepEqual(
        (await cli('tools')).map((t) => t.name),
        ['workspace_status'],
      )
      console.log('MCP exact receipts, missing grant, revoked grant, disabled pack OK')
    } finally {
      await client.close()
    }
    assert.equal(before.revision, summary.result.revision)
  })
} finally {
  peer.closeAllConnections()
  peer.close()
  fs.rmSync(policy, { force: true })
}
