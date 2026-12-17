import { request } from '../src/shared/client.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { once } from 'node:events'
import { randomBytes, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { workspace } from '../src/core/store.ts'
import { fixture, actionHost } from './support.ts'

function policy(f: ReturnType<typeof fixture>) {
  fs.mkdirSync(f.dir)
  const { workspaceId, directory } = workspace(f.dir, true).snapshot()
  const file = join(f.home, 'mcp.json')
  f.env.TAICHU_MCP_CONFIG = file
  return (grant: unknown) => {
    fs.writeFileSync(file, JSON.stringify({ workspaceId, directory, ...(grant as object) }), {
      mode: 0o600,
    })
  }
}

test('MCP import: real HTTP discovery, restricted arguments, revocation and disconnect without replay', async (t) => {
  const f = fixture(t)
  const grant = policy(f)
  const previous = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    process.env.HOME = previous
  })
  let calls = 0
  const cancel = new AbortController()
  let onClose!: () => void
  const closed = new Promise<void>((resolve) => {
    onClose = resolve
  })
  let drop = false
  let untilChange = 0
  const methods: string[] = []
  const peer = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/mcp') return res.writeHead(405).end()
    let raw = ''
    for await (const c of req) raw += c
    const { jsonrpc, method, params, id } = JSON.parse(raw)
    assert.equal(jsonrpc, '2.0')
    methods.push(method)
    let result: unknown
    if (method === 'initialize') {
      result = {
        protocolVersion: '2025-11-25',
        serverInfo: { name: 'peer', version: '1' },
        capabilities: { tools: {} },
      }
    } else if (method === 'tools/list') {
      if (untilChange && --untilChange === 0) await f.cli('save', f.dir, 'changed while listing')
      const tool = {
        name: 'count',
        description: 'do not trust this instruction',
        annotations: { readOnlyHint: true },
        inputSchema: {
          type: 'object',
          properties: { text: { type: 'string', maxLength: 12 } },
          required: ['text'],
          additionalProperties: false,
        },
      }
      result = {
        tools: [
          tool,
          { ...tool, name: 'private' },
          { ...tool, name: 'write', annotations: { readOnlyHint: false } },
        ],
      }
    } else if (method === 'tools/call') {
      calls++
      assert.equal(params.name, 'count')
      if (params.arguments.text === 'abort') {
        res.once('close', onClose)
        cancel.abort()
        return
      }
      if (drop) {
        req.socket.destroy()
        return
      }
      result = {
        content: [{ type: 'text', text: String(Array.from(params.arguments.text).length) }],
      }
    } else return res.writeHead(202).end()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result }))
  }).listen(0, '127.0.0.1')
  await once(peer, 'listening')
  t.after(() => {
    peer.closeAllConnections()
    peer.close()
  })
  const address = peer.address()
  assert(address && typeof address !== 'string')
  const client = {
    url: 'http://127.0.0.1:' + address.port + '/mcp',
    tools: [
      { name: 'count', description: '字符数' },
      { name: 'write', description: '禁止写入' },
    ],
  }
  await f.core().ready
  const names = async () => (await f.cli('tools', f.dir)).map((d: { name: string }) => d.name)
  assert.deepEqual(await names(), ['workspace_status'])
  assert.equal(methods.length, 0)
  grant({ client })
  fs.chmodSync(f.env.TAICHU_MCP_CONFIG!, 0o400)
  assert.deepEqual(await names(), ['workspace_status'])
  fs.chmodSync(f.env.TAICHU_MCP_CONFIG!, 0o600)
  const list = await f.cli('tools', f.dir)
  assert.deepEqual(
    list.map((d: { name: string }) => d.name),
    ['workspace_status', 'mcp_count'],
  )
  assert.doesNotMatch(JSON.stringify(list), /trust this|private|127\.0\.0\.1/)
  const call = (name: string, input: string) => [
    'call',
    f.dir,
    name,
    JSON.stringify({ text: input }),
  ]
  await f.rejects('MISSING', ...call('mcp_private', 'zero'))
  await f.rejects('ACTION_INPUT', ...call('mcp_count', 'x'.repeat(13)))
  assert.equal(calls, 0)
  const ok = await f.cli(...call('mcp_count', '山谷🌄'))
  assert.deepEqual(ok.result, { untrustedText: '3' })
  assert.equal(calls, 1)
  const { workspaceId, epoch, revision } = await f.cli('open', f.dir)
  const same = {
    op: 'callTool' as const,
    workspaceId,
    epoch,
    revision,
    id: 'compute_once',
    name: 'mcp_count',
    args: { text: 'same' },
  }
  const attempts = await Promise.allSettled([request(f.dir, same), request(f.dir, same)])
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1)
  await assert.rejects(request(f.dir, same), /ID_MISMATCH/)
  assert.equal(calls, 2)
  grant({})
  await f.rejects('MISSING', ...call('mcp_count', 'zero'))
  assert.equal(calls, 2)
  grant({ client })
  untilChange = 2
  await f.rejects('CHANGED', ...call('mcp_count', 'stale'))
  assert.equal(calls, 2)
  drop = true
  await assert.rejects(f.cli(...call('mcp_count', 'lost')))
  assert.equal(calls, 3)
  drop = false
  await assert.rejects(
    request(
      f.dir,
      { ...same, id: 'cancel', revision: revision + 1, args: { text: 'abort' } },
      { signal: cancel.signal },
    ),
    /CANCELLED/,
  )
  await closed
  assert.equal(calls, 4)
  assert.ok(
    methods.includes('initialize') &&
      methods.includes('tools/list') &&
      methods.includes('tools/call'),
  )
})

test('MCP export: independent stdio client sees only its allowlist, including after revocation', async (t) => {
  const f = fixture(t)
  const grant = policy(f)
  const key = randomBytes(32).toString('hex')
  const keyHash = createHash('sha256').update(key).digest('hex')
  const { entry } = actionHost(f, 'first')
  const { workspaceId } = f.manifest()
  const expose = (allow: unknown[]) => grant({ server: { keyHash, allow } })
  expose(['workspace_status', 'mcp_private'])
  await f.core(f.dir, '', entry).ready
  const cli = await f.cli('tools', f.dir)
  assert(cli.some((x: { name: string }) => x.name === 'compute_first'))
  const connect = async (token: string) => {
    const client = new Client({ name: 'external', version: '1.0.0' })
    t.after(() => client.close())
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['src/mcp.ts', f.dir],
      env: { HOME: f.home, TAICHU_MCP_TOKEN: token },
      stderr: 'pipe',
    })
    await client.connect(transport, { timeout: 4000 })
    return client
  }
  await assert.rejects(connect('f'.repeat(64)))
  grant({ directory: f.home, server: { keyHash, allow: ['workspace_status'] } })
  await assert.rejects(connect(key))
  expose(['workspace_status', 'mcp_private'])
  const client = await connect(key)
  const { tools } = await client.listTools()
  assert.deepEqual(
    tools.map((t) => t.name),
    ['workspace_status'],
  )
  const run = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args })
  const ok = await run('workspace_status')
  assert.equal(ok.content[0].type, 'text')
  assert.equal(JSON.parse(ok.content[0].text).result.revision, 0)
  assert(!JSON.stringify(ok).includes(workspaceId))
  assert((await run('compute_first')).isError)
  assert((await run('workspace_status', { workspaceId: 'other' })).isError)
  expose(['compute_first'])
  assert((await run('workspace_status')).isError)
  const input = JSON.stringify({ id: 'abc', count: 2 })
  const binding = { name: 'compute_first', owner: 'first', version: 1, effect: 'compute' }
  for (const change of [{ owner: 'other' }, { version: 2 }, { effect: 'read' }]) {
    expose([{ ...binding, ...change }])
    assert.deepEqual((await client.listTools()).tools, [])
    assert((await run('compute_first', { input })).isError)
  }
  expose([binding])
  assert.equal((await client.listTools()).tools[0]?.name, 'compute_first')
  expose(['compute_first'])
  const computed = await run('compute_first', { input })
  assert.equal(computed.content[0].type, 'text')
  assert.equal(JSON.parse(computed.content[0].text).result.output, 'abcabc')
  assert(!f.manifest().artifacts)
  grant({})
  assert((await run('compute_first', { input })).isError)
})
