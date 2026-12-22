import { workspaceHost } from './workspaceHost.ts'
import { join, dirname } from 'node:path'
import fs from 'node:fs'
import net from 'node:net'
import { randomBytes, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { endpoint } from '../shared/endpoint.ts'
import {
  requestTimeout,
  editorReplyTimeout,
  protocolVersion,
  catalogKey,
  codeOf,
  errors,
  fail,
  type Result,
  type EditorRequest,
  type EditorResult,
} from '../shared/protocol.ts'
import { manifestPath } from '../shared/manifest.ts'
import { workspace } from './store.ts'

function fatal(e: unknown) {
  const error = codeOf(e)
  const message = { error, message: errors[error] }
  if (process.send) process.send(message, () => process.exit(1))
  else {
    console.error(JSON.stringify(message))
    process.exit(1)
  }
}

// Never infer conversation identity from the goal revision. Only omit a section
// the peer already holds. All other fields, including revocations, remain live.
type Cache = { catalog?: string; turnsKey?: string; summary?: boolean }
function encode(result: Result, cache: Cache = {}) {
  const snapshot = { ...result.snapshot }
  const reuseCatalog = cache.catalog !== undefined && cache.catalog === catalogKey(snapshot)
  const reuseTurns = !!cache.turnsKey && cache.turnsKey === snapshot.turnsKey
  if (reuseCatalog) {
    delete snapshot.extensions
    delete snapshot.diagnostics
  }
  if (reuseTurns || cache.summary === true) delete snapshot.turns
  if (cache.summary === true) delete snapshot.turnsKey
  return (
    JSON.stringify({
      ...result,
      snapshot,
      reuseCatalog: reuseCatalog || undefined,
      reuseTurns: reuseTurns || undefined,
    }) + '\n'
  )
}

// A single, bounded round trip on the originating chat socket. This connection
// has already been authenticated and cannot dispatch arbitrary Core requests.
function editorCall(socket: net.Socket, editor: EditorRequest, signal: AbortSignal) {
  const id = randomUUID()
  return new Promise<EditorResult>((resolve, reject) => {
    let data = ''
    function finish(reply?: EditorResult) {
      clearTimeout(timer)
      signal.removeEventListener('abort', closed)
      socket.off('data', read)
      socket.off('close', closed)
      if (reply) resolve(reply)
      else reject(Error(signal.aborted ? 'CANCELLED' : 'UNKNOWN'))
    }
    const closed = () => finish()
    function read(chunk: string) {
      data += chunk
      if (data.length > 4096) return closed()
      if (!data.includes('\n')) return
      try {
        const frame = JSON.parse(data)
        if (frame.id !== id || !frame.reply) return closed()
        finish(frame.reply)
      } catch {
        closed()
      }
    }
    const timeout = editor.phase === 'review' || editor.phase === 'create' || editor.phase === 'creationBrief'
      ? 90000 : editorReplyTimeout + 500
    const timer = setTimeout(closed, timeout)
    if (socket.destroyed || signal.aborted) return closed()
    signal.addEventListener('abort', closed, { once: true })
    socket.on('data', read)
    socket.once('close', closed)
    socket.write(JSON.stringify({ editor, id }) + '\n')
  })
}

function serve(path: string, create: boolean, managed: boolean, scratch: boolean) {
  if (!path || path.startsWith('--')) fail('INVALID_INPUT')
  if (scratch) {
    if (!managed || !create || !process.connected) fail('DENIED')
    path = fs.mkdtempSync(join(path, 'taichu-chat-'))
  }
  if (create) fs.mkdirSync(path, { recursive: true })
  const ep = endpoint(path)
  // Never create lock files in unrelated folders opened by mistake.
  if (!create && !fs.lstatSync(manifestPath(ep.directory), { throwIfNoEntry: false }))
    fail('NOT_FOUND')
  // Only the OS-backed write lock is used. This lock contains no application data.
  for (const path of [ep.lock, ep.secret]) {
    const info = fs.lstatSync(path, { throwIfNoEntry: false })
    if (info && (!info.isFile() || info.nlink !== 1)) fail('DENIED')
  }
  if (fs.lstatSync(ep.lock, { throwIfNoEntry: false })?.size) fail('DENIED')
  const lock = new DatabaseSync(ep.lock)
  try {
    lock.exec('BEGIN IMMEDIATE')
  } catch (e) {
    if ((e as { errcode: number }).errcode === 5) fail('BUSY')
    throw e
  }
  const store = workspace(ep.directory, create)
  const ownedLock = scratch ? fs.statSync(ep.lock, { bigint: true }) : undefined
  const old = fs.lstatSync(ep.socket, { throwIfNoEntry: false })
  if (old) {
    if (!old.isSocket()) fail('IO')
    fs.unlinkSync(ep.socket)
  }
  const token = randomBytes(32).toString('hex')
  fs.writeFileSync(ep.secret, token, { mode: 0o600 })
  // Subscribers opt into each section independently.
  const watchers = new Map<net.Socket, Cache>()
  const sockets = new Set<net.Socket>()
  const host = workspaceHost(
    store,
    (snapshot) => {
      const frames = new Map<number, string>()
      const key = catalogKey(snapshot)
      for (const [peer, cache] of watchers) {
        if (peer.writableLength > 4 * 1024 * 1024) {
          peer.destroy()
          continue
        }
        const flags =
          Number(!!cache.catalog && cache.catalog === key) +
          (cache.turnsKey && cache.turnsKey === snapshot.turnsKey ? 2 : 0)
        if (!frames.has(flags)) frames.set(flags, encode({ snapshot }, cache))
        peer.write(frames.get(flags)!)
        if (cache.catalog !== undefined) cache.catalog = key
        if (cache.turnsKey !== undefined) cache.turnsKey = snapshot.turnsKey
      }
    },
    scratch,
    dirname(ep.secret),
  )
  let idle: NodeJS.Timeout
  const schedule = () => {
    clearTimeout(idle)
    if (managed && !sockets.size && !(scratch && process.connected))
      idle = setTimeout(() => (host.working() ? schedule() : stop()), scratch ? 0 : 3000)
  }
  if (scratch) process.once('disconnect', schedule)
  const server = net.createServer((socket) => {
    sockets.add(socket)
    schedule()
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      sockets.delete(socket)
      watchers.delete(socket)
      schedule()
    })
    socket.setTimeout(5000, () => socket.destroy())
    let buf = ''
    socket.setEncoding('utf8')
    socket.on('data', async (chunk) => {
      buf += chunk
      if (buf.length > 2 * 1024 * 1024) {
        socket.destroy()
        return
      }
      const end = buf.indexOf('\n')
      if (end < 0) return
      socket.removeAllListeners('data')
      try {
        let frame
        try {
          frame = JSON.parse(buf.slice(0, end))
        } catch {
          fail('INVALID_INPUT')
        }
        if (frame?.token !== token) fail('DENIED')
        if (frame.protocolVersion !== undefined && frame.protocolVersion !== protocolVersion)
          fail('PROTOCOL')
        const x = frame.request
        if (
          end > 65536 &&
          !(x?.op === 'library' && x.action?.type === 'save' && end < 300000) &&
          !(
            x?.op === 'authorize' &&
            typeof x.intent?.input === 'string' &&
            host.snapshot().studios?.some((p) => p.generation === x.intent.generation)
          )
        )
          fail('INPUT_LIMIT')
        const send = (result: Result) => socket.end(encode(result, frame))
        if (typeof x?.op !== 'string') fail('INVALID_INPUT')
        socket.setTimeout(requestTimeout(x.op, 'server'))
        if (x.op === 'library') {
          const controller = new AbortController()
          socket.once('close', () => controller.abort())
          return send(await host.handle(x, controller.signal))
        }
        if (x.op === 'chat' || x.op === 'stopChat' || x.op === 'listTools' || x.op === 'callTool') {
          const controller = new AbortController()
          socket.once('close', () => controller.abort())
          if (x.op === 'listTools' || x.op === 'callTool')
            return send(await host.tools(x, controller.signal))
          const reply = await host.chat(
            x,
            controller.signal,
            (delta) => {
              if (!socket.destroyed) socket.write(JSON.stringify({ delta }) + '\n')
            },
            (edit, signal) => editorCall(socket, edit, signal ?? controller.signal),
            (creationProgress) => {
              if (!socket.destroyed) socket.write(JSON.stringify({ creationProgress }) + '\n')
            },
          )
          return send({ ...reply, snapshot: host.snapshot() })
        }
        if (x.op === 'thread') {
          host.changeThread(x)
          return send({ snapshot: host.snapshot() })
        }
        if (x.op === 'mount') return host.mount(x, socket)
        if (x.op === 'capture') fail('NO_RENDERER')
        if (x.op === 'subscribe') {
          // No await between snapshot and registration. A full snapshot also repairs gaps.
          const snapshot = host.snapshot()
          socket.setTimeout(0)
          watchers.set(socket, {
            catalog: x.catalog === true ? catalogKey(snapshot) : undefined,
            turnsKey: x.reuseTurns === true ? snapshot.turnsKey : undefined,
          })
          socket.write(JSON.stringify({ snapshot }) + '\n')
          return
        }
        if (x.op === 'open') send({ snapshot: host.snapshot() })
        else if (x.op === 'save') {
          const result = host.save(x)
          if (!result.replayed) host.changed()
          send({ ...result, snapshot: host.snapshot() })
        } else send(await host.handle(x))
      } catch (e) {
        socket.end(JSON.stringify({ error: codeOf(e) }) + '\n')
      }
    })
  })
  function stop() {
    clearTimeout(idle)
    host.stop()
    for (const socket of sockets) socket.destroy()
    server.close(() => {
      fs.rmSync(ep.secret, { force: true })
      // Only this process can mark a directory it created from scratch for disposal.
      // Retire the owned manifest under the lock so another open cannot race cleanup.
      let removeLock = false
      if (ownedLock && !process.connected) {
        try {
          store.snapshot(true)
          const current = fs.lstatSync(ep.lock, { bigint: true })
          if (current.dev === ownedLock.dev && current.ino === ownedLock.ino) {
            fs.unlinkSync(manifestPath(ep.directory))
            removeLock = true
          }
        } catch {
          /* Leave replaced or externally modified data untouched. */
        }
      }
      lock.close()
      if (removeLock) {
        try {
          fs.unlinkSync(ep.lock)
          fs.rmdirSync(ep.directory)
        } catch {
          /* Never recursively delete unknown files. */
        }
      }
      process.exit(0)
    })
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  server.once('error', fatal)
  server.listen(ep.socket, () => {
    const ready = { ready: true, pid: process.pid, directory: ep.directory }
    if (process.send) process.send(ready)
    else console.log(JSON.stringify(ready))
    schedule()
  })
}
try {
  serve(
    process.argv[2] ?? '',
    process.argv.includes('--init'),
    process.argv.includes('--managed'),
    process.argv.includes('--scratch'),
  )
} catch (e) {
  fatal(e)
}
