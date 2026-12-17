// Test client. The pack itself never imports this driver or the video fixture.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { once } from 'node:events'
import { spawn, execFile } from 'node:child_process'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:http'
import { _electron } from 'playwright-core'
import { read } from './build.mjs'

const { request } = await import(resolve('dist/shared/client.js'))
const { studioRead, studioCall, selection } = await import(resolve('dist/shared/studioClient.js'))
export const G = 'gamepack',
  V = 'videopack'
export const home = process.env.HOME
const dir = join(home, 'workspace')
const id = () => crypto.randomUUID()
export const trace = join(home, 'events.jsonl')
export const observed = []
export const events = () =>
  fs.existsSync(trace) ? read(trace).trim().split('\n').map(JSON.parse) : []
export const snapshot = async () => (await request(dir, { op: 'open' })).snapshot
export const state = async (pack) => studioRead(dir, selection(await snapshot(), pack))
export const cli = async (op, ...args) =>
  JSON.parse(
    (
      await promisify(execFile)(process.execPath, ['dist/cli.js', op, dir, ...args], {
        timeout: 10000,
      })
    ).stdout,
  )
export const names = async () => (await cli('tools')).map((t) => t.name)
export const query = async (name, args = {}) =>
  (await cli('call', name, JSON.stringify(args))).result
export async function change(pack, method, args, opts = {}) {
  const s = await snapshot()
  const scope = selection(s, pack, opts.base ?? (await state(pack)).revision)
  const r = await studioCall(s, scope, { command: opts.command ?? id(), method, args }, opts.file)
  if (r.error) throw Error(r.error)
  return r
}
export async function toggle(pack, enable) {
  const s = await snapshot()
  return request(dir, {
    op: 'toggle',
    workspaceId: s.workspaceId,
    generation: s.studios.find((p) => p.id === pack).generation,
    enable,
  })
}
export async function spin(fn, n = 300) {
  for (let i = 0; i < n; i++) {
    const value = await fn()
    if (value) return value
    await delay(40)
  }
  throw Error('timeout: ' + String(fn))
}
export const job = (pack, key) =>
  spin(async () =>
    (await state(pack)).jobs.find(
      (j) => j.id === key && !['running', 'queued', 'checking'].includes(j.phase),
    ),
  )
export async function chat(text, picks = ['/tools']) {
  const { workspaceId, epoch, modelGeneration } = await snapshot()
  const r = await request(dir, {
    op: 'chat',
    workspaceId,
    epoch,
    modelGeneration,
    thread: id(),
    id: id(),
    parent: null,
    picks,
    files: [],
    text,
  })
  const reply = r.snapshot.turns.at(-1).reply
  console.log('chat', text, reply.slice(0, 240))
  return reply
}
export async function rebind() {
  const { workspaceId, epoch, modelGeneration } = await snapshot()
  const endpoint = { port: peer.address().port, modelId: 'second', name: 'test2', remote: false }
  const r = await request(dir, { op: 'model', workspaceId, epoch, apply: true, endpoint })
  assert.notEqual(r.snapshot.modelGeneration, modelGeneration)
}
let gate
export const mode = { real: false, tool: 'gamepack_pad', speed: 480 }
export function hold() {
  const { promise, resolve: release } = Promise.withResolvers()
  gate = { promise, release, arrived: false }
  return gate
}
let peer, core, exit, app
export async function start() {
  peer = createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/v1/chat/completions')
      let body = ''
      for await (const c of req) body += c
      const { messages, tools = [] } = JSON.parse(body)
      const names = tools.map((t) => t.function.name)
      const seen = messages
        .filter((m) => m.role === 'tool')
        .map((m) => ({ id: m.tool_call_id, value: JSON.parse(m.content) }))
      const row = {
        names,
        seen,
        selected: body.includes('West') && body.includes('selected'),
        real: mode.real,
      }
      observed.push(row)
      fs.appendFileSync(join(home, 'model.jsonl'), JSON.stringify(row) + '\n')
      if (mode.real) {
        const port = Number(process.env.LOCAL_MLX_PORT)
        assert(Number.isInteger(port) && port > 1023 && port <= 65535)
        const r = await fetch('http://127.0.0.1:' + port + req.url, {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/json' },
          redirect: 'error',
        })
        res.writeHead(r.status, { 'Content-Type': 'text/event-stream' })
        for await (const chunk of r.body) res.write(chunk)
        return res.end()
      }
      if (gate && !seen.length && (names.includes('gamepack_try') || body.includes('hold-in-test'))) {
        gate.arrived = true
        await gate.promise
        gate = undefined
      }
      const send = (delta, finish_reason = null) =>
        res.write(
          'data: ' +
            JSON.stringify({
              object: 'chat.completion.chunk',
              id: 'lab',
              model: 'default_model',
              choices: [{ index: 0, delta, finish_reason }],
            }) +
            '\n\n',
        )
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      send({ role: 'assistant' })
      if (names.length && !seen.length) {
        const name = names.includes('gamepack_try') ? 'gamepack_try' : mode.tool
        assert(names.includes(name), name)
        const args =
          name === 'gamepack_try'
            ? { speed: mode.speed }
            : name === 'gamepack_pad'
              ? { side: 'West' }
              : {}
        send({
          tool_calls: [
            {
              index: 0,
              id: 'lab_' + observed.length,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        })
        send({}, 'tool_calls')
      } else send({ content: seen.length ? '已读取。' : '{"ok":true}' }, 'stop')
      res.end('data: [DONE]\n\n')
    } catch (e) {
      console.error(e.message)
      res.destroy()
    }
  }).listen(0, '127.0.0.1')
  await once(peer, 'listening')
  process.env.TAICHU_PI_PORT = String(peer.address().port)
  process.env.TAICHU_NODE = process.execPath
  process.env.TAICHU_VIDEO_TRACE = trace
  core = spawn(
    process.execPath,
    [
      '--import',
      resolve(import.meta.dirname,'../../videopack/trace.mjs'),
      'dist/core/main.js',
      dir,
      ...(fs.existsSync(join(dir, 'workspace.taichu.json')) ? [] : ['--init']),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  exit = once(core, 'exit')
  await once(core.stdout, 'data', { signal: AbortSignal.timeout(8000) })
  const s = await snapshot()
  assert(s.nativeTools)
  console.log(
    'open',
    s.revision,
    s.agent.name,
    s.studios?.map((x) => x.id),
    await names(),
  )
  return s
}
export async function stop() {
  gate?.release()
  await app?.close()
  app = undefined
  if (core) {
    core.kill()
    await exit
    core = undefined
  }
  peer?.closeAllConnections()
  peer?.close()
}
export function receipt(name, from = 0) {
  const row = observed.slice(from).find((o) => o.seen.some((v) => v.value.tool === name))
  assert(row, 'missing next request ' + name)
  const { id, value } = row.seen.find((v) => v.value.tool === name)
  const phases = events()
    .filter((e) => e.name === name && e.callId === id)
    .map((e) => e.phase)
  assert.deepEqual(phases.slice(-2), ['check', 'verified'])
  console.log('Pi', id, name, phases.slice(-2), JSON.stringify(value.result).slice(0, 180))
  return value.result
}
export async function desktop() {
  app = await _electron.launch({
    args: [resolve('dist/desktop/main.js'), dir, '--user-data-dir=' + join(home, 'profile')],
    env: process.env,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  await page.locator('.online').waitFor()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    globalThis.prompts = []
    dialog.showMessageBoxSync = () => 1
    dialog.showMessageBox = async (_, opts) => {
      globalThis.prompts.push(opts.detail)
      return { response: globalThis.accept ? 1 : 0, checkboxChecked: false }
    }
  })
  return {
    page,
    app,
    hit: (name) => page.getByRole('button', { name, exact: true }).click(),
    link: (name) => page.locator('.workspaceItem').getByText(name, { exact: true }).click(),
    accept: (value) =>
      app.evaluate((_, v) => {
        globalThis.accept = v
      }, value),
  }
}
export async function seedVideo() {
  const { project, shot } = await import(resolve('dist/shared/video.js'))
  const p = project('静默车站')
  p.episodes[0].shots.push({ ...shot(1), locked: true }, shot(2))
  await change(V, 'save', p)
}
export async function oldScope() {
  const s = await snapshot()
  const target = selection(s, G, (await state(G)).revision)
  return () => studioCall(s, target, { command: id(), method: 'undo' })
}
