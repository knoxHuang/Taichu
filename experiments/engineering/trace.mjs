// Test-only observer. Persist only the allow-listed fields, never raw frames.
import { channel } from 'node:diagnostics_channel'
import { ChildProcess } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { Socket } from 'node:net'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const out = process.env.TAICHU_TEST_TRACE
if (!out) throw Error('Missing temporary trace destination')
const log = (event) =>
  appendFileSync(out, JSON.stringify({ at: Date.now(), core: process.pid, ...event }) + '\n', {
    mode: 0o600,
  })
const isCore = (arg) => /(^|\/)src\/core\/main\.ts$/.test(arg)
const inside = isCore(process.argv[1] ?? '')
const spawn = ChildProcess.prototype.spawn
ChildProcess.prototype.spawn = function (options) {
  if (!inside && options.args.some(isCore)) {
    const index = options.args.findIndex(isCore)
    options.args.splice(index, 0, '--import', fileURLToPath(import.meta.url))
  }
  const result = spawn.call(this, options)
  if (inside && this.spawnfile === '/usr/bin/sandbox-exec') {
    const worker = this.pid
    const rpc = this.spawnargs.includes('rpc')
    log({ event: 'launch', worker, rpc })
    this.once('close', (code, signal) => log({ event: 'exit', worker, code, signal }))
    if (rpc) {
      let buf = ''
      this.stdout.on('data', (chunk) => {
        buf += chunk
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) {
          try {
            const e = JSON.parse(line)
            if (e.type === 'response')
              log({
                event: 'rpc',
                worker,
                id: e.id,
                command: e.command,
                success: e.success,
                disposition: e.data?.disposition,
              })
            else if (e.type === 'agent_settled' || e.type.startsWith('tool_'))
              log({
                event: e.type,
                worker,
                aborted: e.aborted,
                toolCallId: e.toolCallId,
                tool: e.toolName,
              })
            else if (e.type === 'message_end')
              log({
                event: 'message',
                worker,
                role: e.message.role,
                sha: createHash('sha256').update(JSON.stringify(e.message.content)).digest('hex'),
              })
          } catch {
            log({ event: 'invalid', worker })
          }
        }
      })
    }
  }
  return result
}
if (inside) {
  channel('taichu.operation').subscribe((data) => log({ event: 'operation', ...data }))
  const end = Socket.prototype.end
  Socket.prototype.end = function (chunk, ...args) {
    if (typeof chunk === 'string' && chunk.startsWith('{"snapshot":')) {
      const { snapshot: s, ticket, artifact: a, draw, tool, replayed } = JSON.parse(chunk)
      const { workspaceId, epoch, revision, sequence } = s
      const base = { workspaceId, epoch, revision, sequence }
      if (ticket) log({ ...base, event: 'grant' })
      if (draw) log({ ...base, event: 'draw', ...draw })
      if (tool) log({ ...base, event: 'proposal', action: tool.action })
      if (a)
        log({
          ...base,
          event: 'publish',
          command: a.command,
          generation: a.generation,
          sha: a.sha,
          replayed,
        })
      for (const r of s.revocations ?? []) log({ ...base, event: 'revoke', ...r })
    } else if (typeof chunk === 'string' && chunk.startsWith('{"error":'))
      log({ event: 'reject', error: JSON.parse(chunk).error })
    return end.call(this, chunk, ...args)
  }
}
