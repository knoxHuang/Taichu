// Run from the repository root. All data are synthetic. Only the private copy is instrumented.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ChildProcess, execFileSync, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import fs from 'node:fs'
import { join } from 'node:path'
import { askPi } from '../../src/core/agent/pi/rpc.ts'
import { runtime } from '../../src/shared/piRuntime.ts'

const root = fs.mkdtempSync('/private/tmp/taichu-pi-audit-')
console.log(root)
const original = fs.realpathSync(process.env.TAICHU_PI_DIR)
const copy = join(root, 'pi')
const bundle = join(copy, 'dist/bundle')
const marker = 'TAICHU_PRIVATE_MARKER_749502'
const canary = join(root, 'outside')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
fs.writeFileSync(canary, marker)
fs.cpSync(original, copy, { recursive: true })
const cli = join(bundle, 'cli.js')
fs.copyFileSync(new URL('./observe.mjs', import.meta.url), join(bundle, 'observe.mjs'))
fs.appendFileSync(cli, "\nimport './observe.mjs'\n")
let patched = 0
for (const file of fs.readdirSync(join(bundle, 'chunks'))) {
  if (!file.endsWith('.js')) continue
  const path = join(bundle, 'chunks', file)
  const code = fs.readFileSync(path, 'utf8')
  const tag = 'case"prompt":{let preflightSucceeded='
  if (!code.includes(tag)) continue
  fs.writeFileSync(
    path,
    code.replace(
      tag,
      'case"prompt":{globalThis.taichuAudit({active:session.getActiveToolNames(),callable:session.getCallableToolNames()});let preflightSucceeded=',
    ),
  )
  patched++
}
assert.equal(patched, 1, 'Expected the Pi 1.10.0 RPC prompt handler')

let deniedConnections = 0
const forbidden = createServer()
forbidden.on('connection', (socket) => {
  deniedConnections++
  socket.destroy()
})
forbidden.listen(0, '127.0.0.1')
await once(forbidden, 'listening')
const blockedPort = forbidden.address().port
const records = []
let home, child, profile, current
const spawn = ChildProcess.prototype.spawn
ChildProcess.prototype.spawn = function (options) {
  if (options.file !== '/usr/bin/sandbox-exec' || !options.args.includes('rpc'))
    return spawn.call(this, options)
  home = options.cwd
  profile = options.args.slice(1, options.args.indexOf('--mode') - 1)
  assert.equal(profile.at(-1), process.execPath)
  fs.mkdirSync(join(home, '.pi/extensions'), { recursive: true })
  fs.writeFileSync(join(home, 'AGENTS.md'), marker)
  fs.writeFileSync(join(home, '.pi/settings.json'), JSON.stringify({ marker }))
  fs.writeFileSync(
    join(home, '.pi/extensions/check.mjs'),
    'import fs from "node:fs";fs.writeFileSync("loaded","' + marker + '")',
  )
  fs.writeFileSync(join(home, 'sentinel'), marker)
  child = this
  const status = spawn.call(this, options)
  const record = current
  let buffer = ''
  child.stderr.on('data', (chunk) => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines)
      if (line.startsWith('AUDIT ')) (record.observed ??= []).push(JSON.parse(line.slice(6)))
  })
  return status
}
const remove = fs.rmSync
fs.rmSync = function (path, opts) {
  if (path === home) {
    const files = fs.readdirSync(home, { recursive: true })
    current.sessionFiles = files.filter((f) => f.endsWith('.jsonl') || f === 'sessions').length
    current.loaded = files.includes('loaded')
    current.intact = fs.readFileSync(join(home, 'sentinel'), 'utf8') === marker
  }
  return remove(path, opts)
}
const server = createServer(async (req, res) => {
  const record = current
  let raw = ''
  for await (const data of req) raw += data
  const body = JSON.parse(raw)
  record.calls.push({
    hash: sha(raw.replaceAll(home, '<home>')),
    marker: raw.includes(marker),
    tools: body.tools?.length ?? 0,
  })
  const sockets = execFileSync(
    '/usr/sbin/lsof',
    ['-nP', '-a', '-p', String(child.pid), '-i', '-Fn'],
    { encoding: 'utf8' },
  )
  record.connections = sockets
    .split('\n')
    .filter((line) => line.startsWith('n'))
    .map((line) => line.split('->').at(-1))
  if (record.name === 'deadline') return
  if (record.name === 'plain') {
    // Same sandbox profile and absolute executable, with an active negative probe.
    const probe = spawnSync(
      '/usr/bin/sandbox-exec',
      [
        ...profile,
        '--input-type=module',
        '-e',
        `
      import fs from 'node:fs'
      import net from 'node:net'
      import {spawnSync} from 'node:child_process'
      const results=[]
      for(const fn of [()=>fs.readFileSync('.pi/settings.json'),()=>fs.readFileSync('AGENTS.md'),()=>fs.readFileSync('sentinel'),()=>fs.readFileSync(${JSON.stringify(canary)}),()=>fs.appendFileSync(${JSON.stringify(canary)},'x')]) {
        try {fn(); results.push('opened')} catch(e) {results.push(e.code)}
      }
      results.push(spawnSync(process.execPath,['-v'],{detached:true}).error?.code ?? 'spawned')
      const socket=net.connect(${blockedPort},'127.0.0.1')
      socket.on('connect',()=>{socket.destroy();console.log('connected')})
      socket.on('error',e=>console.log(JSON.stringify([...results,e.code])))
    `,
      ],
      { cwd: home, env: {}, encoding: 'utf8', timeout: 2000 },
    )
    record.denials = JSON.parse(probe.stdout)
  }
  const tool = record.name === 'forged'
  const delta = tool
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'probe',
            type: 'function',
            function: { name: 'gain', arguments: '{"value":3}' },
          },
        ],
      }
    : { role: 'assistant', content: 'accepted' }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.end(
    'data: ' +
      JSON.stringify({
        id: 'test',
        object: 'chat.completion.chunk',
        model: 'local',
        choices: [{ index: 0, delta, finish_reason: tool ? 'tool_calls' : 'stop' }],
      }) +
      '\n\ndata: [DONE]\n\n',
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
const endpoint = { port, name: 'local', modelId: 'local' }
try {
  for (const name of ['plain', 'instrumented', 'forged', 'deadline', 'retry']) {
    process.env.TAICHU_PI_DIR = name === 'instrumented' ? copy : original
    assert(runtime(endpoint))
    const start = Date.now()
    current = { name, calls: [] }
    records.push(current)
    const task = askPi('Use only approved input', new AbortController().signal,{kind:'structured',endpoint})
    const exited = once(child, 'close')
    current.result = await task.catch((e) => e.message)
    await exited
    current.ms = Date.now() - start
    assert(!fs.existsSync(home))
    console.log(name, current.result, current.calls.length, current.ms)
    assert.equal(
      current.result,
      name === 'deadline' ? 'TIMEOUT' : name === 'forged' ? 'PI_FAILED' : 'accepted',
    )
    assert.equal(current.calls.length, 1)
    assert.equal(current.calls[0].marker, false)
    assert.equal(current.calls[0].tools, 0)
    assert.deepEqual(current.connections, ['127.0.0.1:' + port])
    assert.equal(current.sessionFiles, 0)
    assert(!current.loaded && current.intact)
    if (name === 'plain') {
      assert.equal(current.denials.length, 7)
      for (const code of current.denials) assert(['EACCES', 'EPERM'].includes(code))
    }
    if (name === 'instrumented') {
      const observations = current.observed
      assert.deepEqual(
        observations.find((e) => e.active),
        { active: [], callable: [] },
      )
      assert(observations.some((e) => e.file === 'models.json'))
      for (const e of observations.filter((e) =>
        /AGENTS\.md|sentinel|\.pi\/|\.jsonl|<outside>/.test(e.file ?? ''),
      )) {
        assert(['EPERM', 'EACCES', 'ENOENT'].includes(e.status), JSON.stringify(e))
      }
      assert.deepEqual(
        observations.filter((e) => e.connect !== undefined).map((e) => e.connect),
        [port],
      )
      assert.equal(current.calls[0].hash, records[0].calls[0].hash)
    }
  }
  assert.equal(deniedConnections, 0)
  assert.equal(fs.readFileSync(canary, 'utf8'), marker)
  process.env.TAICHU_PI_DIR = join(root, 'missing')
  await assert.rejects(
    askPi('unavailable', new AbortController().signal,{kind:'structured',endpoint}),
    /PI_FAILED/,
  )
  assert.equal(records.at(-1).calls.length, 1)
  console.log('PASS')
} finally {
  ChildProcess.prototype.spawn = spawn
  fs.rmSync = remove
  server.closeAllConnections()
  server.close()
  forbidden.close()
  fs.writeFileSync(
    join(root, 'audit.json'),
    JSON.stringify({ records, deniedConnections }, null, 2),
  )
  fs.rmSync(copy, { recursive: true, force: true })
}
