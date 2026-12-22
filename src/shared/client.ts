import { plainMessage } from './chatContext.ts'
import net from 'node:net'
import fs from 'node:fs'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { endpoint } from './endpoint.ts'
import { requestTimeout, protocolVersion, catalogKey, codeOf, fail } from './protocol.ts'
import type { Request, Save, SaveResult, Result, Snapshot, EditorBridge, StudioCreationProgress } from './protocol.ts'

function launch(path: string, create: boolean, temporary = false) {
  const script = fileURLToPath(
    new URL('../core/main.' + (import.meta.url.endsWith('.ts') ? 'ts' : 'js'), import.meta.url),
  )
  return new Promise<{ directory: string; release: () => void }>((resolve, reject) => {
    const child = fork(
      script,
      [path, '--managed', ...(create ? ['--init'] : []), ...(temporary ? ['--scratch'] : [])],
      {
        execPath: process.env.TAICHU_NODE || process.execPath,
        execArgv: [],
        detached: true,
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      },
    )
    const timer = setTimeout(() => {
      child.kill()
      reject(Error('OFFLINE'))
    }, 8000)
    child.on('error', reject)
    child.on('exit', () => {
      clearTimeout(timer)
      reject(Error('OFFLINE'))
    })
    child.once('message', (m: any) => {
      clearTimeout(timer)
      const release = () => {
        if (child.connected) child.disconnect()
      }
      if (!temporary || !m.ready) release()
      child.unref()
      if (m.ready) resolve({ directory: m.directory, release })
      else reject(Error(m.error))
    })
  })
}

// Keep the owner IPC channel open while the window uses other workspaces.
export function createScratch(parent: string) {
  return launch(parent, true, true)
}

type RequestOptions = {
  summary?: boolean
  stream?: (delta: string) => void
  creationProgress?: (progress: StudioCreationProgress) => void
  cached?: Snapshot
  view?: EditorBridge
  signal?: AbortSignal
}
type Updates = { change: (s: Snapshot) => void; closed: () => void }
function exchange(
  path: string,
  request: Request,
  events?: Updates,
  { stream, creationProgress, cached, view, signal, summary }: RequestOptions = {},
) {
  if (signal?.aborted) fail('CANCELLED')
  const ep = endpoint(path)
  const key = fs.lstatSync(ep.secret, { throwIfNoEntry: false })
  if (!key) fail('OFFLINE')
  if (!key.isFile() || key.nlink !== 1 || key.mode & 0o077) fail('DENIED')
  const token = fs.readFileSync(ep.secret, 'utf8')
  return new Promise<Result & { close: () => void }>((resolve, reject) => {
    const socket = net.connect(ep.socket)
    let last = cached
    let pending = true,
      closed = false,
      buffer = ''
    const close = () => {
      closed = true
      socket.destroy()
    }
    socket.setEncoding('utf8')
    socket.setTimeout(requestTimeout(request.op, 'client'), () => socket.destroy())
    signal?.addEventListener('abort', close, { once: true })
    const catalog = cached?.extensions && catalogKey(cached)
    socket.on('connect', () =>
      socket.write(
        JSON.stringify({
          token,
          request,
          catalog,
          turnsKey: summary ? undefined : cached?.turnsKey,
          summary,
          protocolVersion,
        }) + '\n',
      ),
    )
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      signal?.removeEventListener('abort', close)
      if (pending) reject(Error(signal?.aborted ? 'CANCELLED' : 'OFFLINE'))
      else if (!closed) events?.closed()
    })
    socket.on('data', (chunk) => {
      // Scan each chunk once. Flatten and parse only after a complete frame arrives.
      while (!closed) {
        const end = chunk.indexOf('\n')
        if (end < 0) {
          buffer += chunk
          return
        }
        let data
        try {
          data = JSON.parse(buffer + chunk.slice(0, end))
        } catch {
          socket.destroy()
          return
        }
        buffer = ''
        chunk = chunk.slice(end + 1)
        if (data.error) {
          reject(Error(data.error))
          close()
          return
        }
        if (data.editor && request.op === 'chat') {
          const phase = data.editor.phase
          const creation = phase === 'create' || phase === 'creationBrief'
          if (
            !view ||
            request.approval === 'chat' ||
            (!plainMessage(request) && !request.picks?.includes('/tools')) ||
            !['read', 'review', 'apply', 'create', 'creationBrief'].includes(phase) ||
            (creation && (request.discover !== true || !plainMessage(request)))
          ) {
            socket.destroy()
            return
          }
          void view(data.editor)
            .then((reply) => {
              if (!closed && !socket.destroyed)
                socket.write(JSON.stringify({ id: data.id, reply }) + '\n')
            })
            .catch(() => socket.destroy())
          continue
        }
        if (
          request.op === 'chat' && request.discover === true &&
          (data.creationProgress === 'preparing' || data.creationProgress === 'saving')
        ) {
          creationProgress?.(data.creationProgress)
          continue
        }
        if (typeof data.delta === 'string' && request.op === 'chat') {
          stream?.(data.delta)
          continue
        }
        if (data.adjustment) {
          reject(Error('PROTOCOL'))
          close()
          return
        }
        if (!data.snapshot) {
          socket.destroy()
          return
        }
        const next: Snapshot = data.snapshot
        // Unversioned hosts exposed record labels under control. Adapt once, at the wire.
        if (
          (next.protocolVersion !== undefined && next.protocolVersion !== protocolVersion) ||
          (next.extensions !== undefined && !Array.isArray(next.extensions))
        ) {
          if (pending) {
            reject(Error('PROTOCOL'))
            close()
          } else socket.destroy()
          return
        }
        for (const p of next.extensions ?? []) {
          if (p?.kind !== 'record') continue
          const old = (p as { control?: { title: string; description: string } }).control
          if (old && !p.title) {
            p.title = old.title
            p.description = old.description
          }
        }
        if (
          request.op === 'subscribe' &&
          last &&
          next.epoch === last.epoch &&
          (next.sequence ?? 0) <= (last.sequence ?? 0)
        )
          continue
        if (data.reuseCatalog || data.reuseTurns) {
          if (
            !last ||
            next.workspaceId !== last.workspaceId ||
            next.epoch !== last.epoch ||
            (request.op === 'subscribe' && next.sequence !== (last.sequence ?? 0) + 1) ||
            (data.reuseCatalog &&
              (!last.extensions ||
                last.catalogRevision === undefined ||
                catalogKey(last) !== catalogKey(next))) ||
            (data.reuseTurns && (!last.turnsKey || last.turnsKey !== next.turnsKey))
          ) {
            socket.destroy()
            return
          }
          if (data.reuseCatalog) {
            next.extensions = last.extensions
            next.diagnostics = last.diagnostics
            delete data.reuseCatalog
          }
          if (data.reuseTurns) {
            if (last.turns) next.turns = last.turns
            delete data.reuseTurns
          }
        }
        last = next
        socket.setTimeout(0)
        if (pending) {
          pending = false
          resolve({ ...data, close })
          if (!events) close()
        }
        if (events) events.change(data.snapshot)
      }
    })
  })
}

export async function open(
  path: string,
  create = false,
  options: Pick<RequestOptions, 'summary'> = {},
) {
  if (create) {
    try {
      await launch(path, true)
    } catch (e) {
      if (codeOf(e) === 'BUSY') fail('EXISTS')
      throw e
    }
  }
  if (!fs.existsSync(path)) fail('NOT_FOUND')
  for (let i = 0; i < 30; i++) {
    try {
      return (await exchange(path, { op: 'open' }, undefined, options)).snapshot
    } catch (e) {
      if (codeOf(e) !== 'OFFLINE') throw e
      if (i === 0 && !create) {
        try {
          await launch(path, false)
        } catch (e) {
          if (codeOf(e) !== 'BUSY') throw e
        }
      }
      await sleep(40)
    }
  }
  fail('OFFLINE')
}

// Never retry writes implicitly. The caller retains the command ID until resolved.
export function request(path: string, x: Save, options?: RequestOptions): Promise<SaveResult>
export function request(path: string, x: Request, options?: RequestOptions): Promise<Result>
export async function request(
  path: string,
  x: Request,
  options: RequestOptions = {},
): Promise<Result> {
  const { close, ...reply } = await exchange(path, x, undefined, options)
  if (
    x.op === 'save' &&
    (!reply.receipt ||
      reply.receipt.id !== x.id ||
      reply.receipt.revision !== x.base + 1 ||
      typeof reply.replayed !== 'boolean')
  )
    fail('PROTOCOL')
  return reply
}
export function subscribe(path: string, events: Updates) {
  return exchange(path, { op: 'subscribe', catalog: true, reuseTurns: true }, events)
}

export function mountView(
  path: string,
  workspaceId: string,
  generation: string,
  instance: string,
  closed: () => void,
) {
  return exchange(
    path,
    { op: 'mount', workspaceId, generation, instance },
    { change: () => {}, closed },
  )
}
