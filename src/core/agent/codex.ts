import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { codexBinary } from '../../shared/agentInstall.ts'
import {
  validEndpoint,
  fail,
  contextUsage,
  type ModelEndpoint,
  type UsageListener,
} from '../../shared/protocol.ts'
import { nodeProfile } from '../sandbox.ts'

// One ephemeral thread per request. The signed CLI sees only its temporary home
// and the authenticated desktop relay. No user login, project files or tool grants.
export async function askCodex(
  endpoint: ModelEndpoint,
  message: string,
  signal: AbortSignal,
  chat?: { system: string; onText: (delta: string) => void; onUsage?: UsageListener },
) {
  if (!validEndpoint(endpoint) || endpoint.agent !== 'codex') fail('DENIED')
  const bin = await codexBinary()
  if (!bin) fail('PI_FAILED')
  if (signal.aborted) fail('CANCELLED')
  const home = fs.mkdtempSync('/private/tmp/taichu-codex-')
  const profile =
    nodeProfile +
    `
 (allow ipc-posix-shm-read*)
 (allow user-preference-read (preference-domain "com.openai.codex"))
 (allow file-read* (subpath "/private/etc/codex"))
 (allow file-read* file-write* (subpath (param "HOME")))
 (allow network-outbound (remote tcp "localhost:${endpoint.port}"))`
  const config = [
    'model_provider="taichu"',
    'model_providers.taichu.name="Taichu"',
    'model_providers.taichu.base_url="http://127.0.0.1:' + endpoint.port + '/v1"',
    'model_providers.taichu.wire_api="responses"',
    'model_providers.taichu.env_key="TAICHU_RELAY_TOKEN"',
    'model_providers.taichu.request_max_retries=0',
    'model_providers.taichu.stream_max_retries=0',
    'analytics.enabled=false',
    'check_for_update_on_startup=false',
  ]
  const child = spawn(
    '/usr/bin/sandbox-exec',
    [
      '-D',
      'NODE=' + bin,
      '-D',
      'HOME=' + home,
      '-p',
      profile,
      bin,
      'app-server',
      '--stdio',
      ...config.flatMap((c) => ['-c', c]),
    ],
    {
      cwd: home,
      env: {
        HOME: home,
        CODEX_HOME: home,
        TMPDIR: home,
        PATH: '/usr/bin:/bin',
        NO_PROXY: 'localhost,127.0.0.1',
        TAICHU_RELAY_TOKEN: endpoint.relayToken,
      },
    },
  )
  child.stderr.resume()
  const exited = once(child, 'close').catch(() => {})
  try {
    return await new Promise<string>((resolve, reject) => {
      let thread = '',
        turn = '',
        reply = '',
        buffer = '',
        size = 0,
        done = false
      const send = (method: string, params: object, id?: number) =>
        child.stdin.write(JSON.stringify({ method, params, id }) + '\n')
      function finish(error?: string) {
        if (done) return
        done = true
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (error) reject(Error(error))
        else resolve(reply)
      }
      function abort() {
        finish('CANCELLED')
      }
      const timer = setTimeout(() => finish('TIMEOUT'), chat ? 90000 : 20000)
      signal.addEventListener('abort', abort, { once: true })
      const bad = () => finish('PI_FAILED')
      child.once('error', bad).once('close', bad)
      child.stdin.on('error', bad)
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (done) return
        if ((size += chunk.length) > 8388608) return bad()
        buffer += chunk
        try {
          let n
          while (!done && (n = buffer.indexOf('\n')) >= 0) {
            const { id, method, params: p, result, error } = JSON.parse(buffer.slice(0, n))
            buffer = buffer.slice(n + 1)
            if (error || (id !== undefined && method)) return bad()
            if (id === 1) {
              send('initialized', {})
              send(
                'thread/start',
                {
                  ephemeral: true,
                  model: endpoint.modelId,
                  modelProvider: 'taichu',
                  baseInstructions: chat?.system ?? 'Return a single JSON object.',
                  developerInstructions: 'Text only. Do not use tools.',
                  approvalPolicy: 'never',
                  sandbox: 'read-only',
                  cwd: home,
                },
                2,
              )
            } else if (id === 2) {
              if (
                result.modelProvider !== 'taichu' ||
                result.model !== endpoint.modelId ||
                !result.thread.id
              )
                return bad()
              thread = result.thread.id
              send('turn/start', { threadId: thread, input: [{ type: 'text', text: message }] }, 3)
            } else if (id === 3) turn = result.turn.id
            else if (method === 'thread/tokenUsage/updated') {
              if (turn && p?.threadId === thread && p.turnId === turn) {
                const usage = p.tokenUsage
                chat?.onUsage?.(contextUsage(usage?.last?.totalTokens, usage?.modelContextWindow))
              }
            } else if (method === 'item/agentMessage/delta') {
              if (
                !turn ||
                p.turnId !== turn ||
                p.threadId !== thread ||
                typeof p.delta !== 'string'
              )
                return bad()
              reply += p.delta
              if (reply.length > 12000) return bad()
              chat?.onText(p.delta)
            } else if (method === 'turn/completed') {
              if (
                !turn ||
                p.threadId !== thread ||
                p.turn.id !== turn ||
                p.turn.status !== 'completed' ||
                !reply.trim()
              )
                return bad()
              finish()
            } else if (
              method === 'error' ||
              (method === 'item/started' &&
                !['userMessage', 'agentMessage', 'reasoning'].includes(p.item.type))
            )
              return bad()
          }
        } catch {
          bad()
        }
      })
      send('initialize', { clientInfo: { name: 'taichu', version: '1.0' } }, 1)
    })
  } finally {
    child.kill('SIGKILL')
    await exited
    fs.rmSync(home, { recursive: true, force: true })
  }
}
