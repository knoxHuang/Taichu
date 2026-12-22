import { nodeProfile } from '../../sandbox.ts'
import { piResponse } from './response.ts'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bridgeSource, nativeResponse, type PiTools } from './tools.ts'
import { dirname, join } from 'node:path'
import { fail, type ModelEndpoint, type UsageListener } from '../../../shared/protocol.ts'
import { runtime } from '../../../shared/piRuntime.ts'

// Each process gets only the context explicitly assembled for this turn.
export type SteeringPort = {
  submit?: (
    message: string,
    begin: (first: string) => void,
    stream: (delta: string) => void,
  ) => boolean
}
export async function askPi(
  message: string,
  signal: AbortSignal,
  mode:
    | { kind: 'structured'; endpoint?: ModelEndpoint }
    | {
        kind: 'chat'
        system: string
        onText: (delta: string) => void
        onUsage?: UsageListener
        steer?: SteeringPort
        endpoint?: ModelEndpoint
      }
    | {
        kind: 'tools'
        system: string
        tools: PiTools
        onUsage?: UsageListener
        excludeToolTime?: (name: string) => boolean
      } = {
    kind: 'structured',
  },
): Promise<string> {
  if (signal.aborted) fail('CANCELLED')
  const config = runtime(mode.kind === 'tools' ? undefined : mode.endpoint)
  const tools = mode.kind === 'tools' ? mode.tools : undefined
  const onText = mode.kind === 'chat' ? mode.onText : undefined
  const portForChat = mode.kind === 'chat' ? mode.steer : undefined
  if (!config?.pkg) fail('PI_FAILED')
  const { pkg, port, agent } = config
  if (tools && (!config.nativeTools || !tools.specs.length)) fail('DENIED')
  const jiti = tools ? dirname(fileURLToPath(import.meta.resolve('jiti/package.json'))) : undefined
  const home = fs.mkdtempSync('/private/tmp/taichu-agent-')
  let exited: Promise<void> | undefined
  try {
    fs.writeFileSync(
      join(home, 'models.json'),
      JSON.stringify({
        providers: {
          taichu: {
            api: 'openai-completions',
            apiKey: config.relayToken ?? 'local',
            baseUrl: 'http://127.0.0.1:' + port + '/v1',
            models: [
              {
                id: agent.modelId,
                name: agent.model,
                contextWindow: 32768,
                maxTokens: mode.kind !== 'structured' ? 1024 : 128,
              },
            ],
          },
        },
      }),
    )
    fs.writeFileSync(
      join(home, 'settings.json'),
      '{"retry":{"enabled":false},"compaction":{"enabled":false}}',
    )
    const bridge = join(home, 'bridge.mjs')
    if (tools) fs.writeFileSync(bridge, bridgeSource, { flag: 'wx', mode: 0o600 })
    const profile = `${nodeProfile}
      ${tools ? '(allow file-read* (subpath (param "JITI")) (literal (string-append (param "HOME") "/bridge.mjs")))' : ''}
      (allow file-read* file-map-executable (subpath (param "PKG")))
      (allow file-read* (literal (param "HOME")
        (string-append (param "HOME") "/settings.json")
        (string-append (param "HOME") "/models.json")))
      (allow file-read* file-write* (literal
        (string-append (param "HOME") "/auth.json")
        (string-append (param "HOME") "/models-store.json")
        (string-append (param "HOME") "/auth.json.lock")
        (string-append (param "HOME") "/settings.json.lock")
        (string-append (param "HOME") "/models-store.json.lock")))
      (allow network-outbound (remote tcp "localhost:${port}"))`
    const child = spawn(
      '/usr/bin/sandbox-exec',
      [
        '-D',
        'NODE=' + process.execPath,
        '-D',
        'PKG=' + pkg,
        '-D',
        'HOME=' + home,
        ...(jiti ? ['-D', 'JITI=' + jiti] : []),
        '-p',
        profile,
        process.execPath,
        join(pkg, 'dist/bundle/cli.js'),
        '--mode',
        'rpc',
        '--no-session',
        '--provider',
        'taichu',
        '--model',
        agent.modelId,
        '--thinking',
        'off',
        '--offline',
        '--no-approve',
        ...(tools
          ? ['-e', bridge, '--tools', tools.specs.map((t) => t.name).join(',')]
          : ['--no-tools']),
        '--no-extensions',
        '--no-mcp',
        '--no-skills',
        '--no-prompt-templates',
        '--no-themes',
        '--no-context-files',
        '--system-prompt',
        mode.kind === 'structured' ? 'Return a single JSON object.' : mode.system,
      ],
      {
        cwd: home,
        env: {
          ...(tools && jiti
            ? {
                NODE_PATH: dirname(jiti),
                JITI_FS_CACHE: 'false',
                TAICHU_TOOL_SPECS: JSON.stringify(tools.specs),
              }
            : {}),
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
    // Pi may still drain its queue after cancellation. Clean up only after exit.
    exited = new Promise<void>((resolve) => child.once('close', () => resolve()))
    child.stderr.resume()
    return await new Promise<string>((resolve, reject) => {
      const id = randomUUID()
      const onUsage = mode.kind === 'structured' ? undefined : mode.onUsage
      const plain = piResponse(id, onText, onUsage)
      const excludeToolTime = mode.kind === 'tools' ? mode.excludeToolTime : undefined
      const receive = tools
        ? nativeResponse(
            id,
            excludeToolTime ? {
              ...tools,
              async invoke(id, name, args) {
                if (!excludeToolTime(name)) return tools.invoke(id, name, args)
                clearTimeout(timer)
                const remaining = Math.max(0, deadline - Date.now())
                try {
                  return await tools.invoke(id, name, args)
                } finally {
                  if (!done) {
                    deadline = Date.now() + remaining
                    timer = setTimeout(expire, remaining)
                  }
                }
              },
            } : tools,
            (requestId, value) => {
              if (!done)
                child.stdin.write(
                  JSON.stringify({ type: 'extension_ui_response', id: requestId, value }) + '\n',
                )
            },
            () => finish('PI_FAILED'),
            onUsage,
          )
        : plain
      let done = false
      let buffer = '',
        size = 0
      const send = (type: string) => JSON.stringify({ type, id: randomUUID() }) + '\n'
      function finish(code: string | undefined, result?: string) {
        if (done) return
        done = true
        if (portForChat) delete portForChat.submit
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (code) {
          child.stdin.end(send('clear_queue') + send('abort'))
          setTimeout(() => child.kill('SIGKILL'), 150).unref()
          reject(Error(code))
        } else {
          child.kill('SIGKILL')
          resolve(result!)
        }
      }
      const abort = () => finish('CANCELLED')
      const bad = () => finish('PI_FAILED')
      const limit = mode.kind !== 'structured' ? 90000 : 20000
      const expire = () => finish('TIMEOUT')
      let deadline = Date.now() + limit
      let timer = setTimeout(expire, limit)
      signal.addEventListener('abort', abort, { once: true })
      child.once('error', bad).once('close', bad)
      child.stdin.on('error', bad)
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        size += chunk.length
        if (size > (mode.kind !== 'structured' ? 16777216 : 1048576)) return bad()
        buffer += chunk
        while (!done && buffer.includes('\n')) {
          const pos = buffer.indexOf('\n')
          try {
            const result = receive(buffer.slice(0, pos))
            buffer = buffer.slice(pos + 1)
            if (result !== undefined) finish(undefined, result)
          } catch {
            bad()
          }
        }
      })
      if (portForChat && onText) {
        portForChat.submit = (message, begin, stream) => {
          const id = randomUUID()
          if (done || signal.aborted || !plain.steer({ id, message, begin, stream })) return false
          child.stdin.write(JSON.stringify({ type: 'steer', id, message }) + '\n')
          return true
        }
      }
      child.stdin.write(JSON.stringify({ id, type: 'prompt', message }) + '\n')
    })
  } finally {
    await exited
    fs.rmSync(home, { recursive: true, force: true })
  }
}
