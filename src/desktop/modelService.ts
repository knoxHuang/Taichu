import { tokenCount } from '../shared/protocol.ts'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { serviceURL, validModelId, type Profile, type Runner } from '../shared/models.ts'

const headers = (key: string): Record<string, string> =>
  key ? { Authorization: 'Bearer ' + key } : {}
export function serviceFailure(status: number) {
  if (status === 401 || status === 403) return '服务拒绝访问，请检查 API Key 和权限。'
  if (status === 404) return '未找到接口或模型，请核对服务地址并刷新模型列表。'
  if (status === 429) return '请求过于频繁或额度不足，请稍后重试或检查用量。'
  return '服务请求失败（HTTP ' + status + '）。'
}
export async function listModels(base: string, key: string) {
  const response = await fetch(base + '/models', {
    headers: headers(key),
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (response.status === 404) return { error: '未找到模型列表接口，请核对 Base URL。' }
  if (!response.ok) return { error: serviceFailure(response.status) }
  const body = (await response.json()) as { data?: unknown }
  const data = body?.data
  const windows = new Map<string, number | undefined>()
  if (Array.isArray(data))
    for (const entry of data) {
      if (!validModelId(entry?.id)) continue
      const limit = tokenCount(entry.context_window) ?? tokenCount(entry.context_length)
      windows.set(
        entry.id,
        windows.has(entry.id) && windows.get(entry.id) !== limit ? undefined : limit,
      )
    }
  return windows.size
    ? { ids: [...windows.keys()].sort(), windows }
    : { error: '未取得可选模型，请检查地址和权限后重试。' }
}

export async function magpieAvailable(base: string) {
  const url = serviceURL(base)
  if (!url || url.remote || new URL(base).pathname !== '/v1') return false
  try {
    const r = await fetch(new URL('/api/hello', base), {
      redirect: 'error',
      signal: AbortSignal.timeout(1800),
    })
    return r.ok && (await r.json())?.name === 'magpie'
  } catch {
    return false
  }
}

// Codex includes built-in tools, local context and metadata by default. Send
// only the original instructions and the user's current text to the gateway.
function responsesBody(data: { model: string; input?: unknown; stream?: boolean }) {
  if (data.stream !== true || !Array.isArray(data.input)) return
  // Some models prepend tool declarations. Skip only this metadata, never
  // search past a message for replacement instructions.
  const first = data.input.find((item) => item?.type !== 'additional_tools'),
    last = data.input.at(-1)
  if (
    first?.type !== 'message' ||
    first.role !== 'developer' ||
    last?.type !== 'message' ||
    last.role !== 'user' ||
    first.content?.length !== 1 ||
    last.content?.length !== 1 ||
    first.content[0]?.type !== 'input_text' ||
    last.content[0]?.type !== 'input_text'
  )
    return
  const instructions = first.content[0].text,
    text = last.content[0].text
  if (typeof instructions !== 'string' || typeof text !== 'string') return
  return {
    model: data.model,
    stream: true,
    store: false,
    instructions,
    input: [{ role: 'user', content: [{ type: 'input_text', text }] }],
  }
}

// Each agent can reach only this loopback port. Its short-lived token is not the provider key.
export async function relay(profile: Profile, key: string, runner: Runner = 'pi') {
  const codex = runner === 'codex'
  const path = codex ? '/responses' : '/chat/completions'
  const magpie = profile.provider === 'Magpie'
  const token = randomBytes(32).toString('hex')
  let failure = ''
  let sequence = 0
  const server = createServer(async (req, res) => {
    if (
      req.method !== 'POST' ||
      req.url !== '/v1' + path ||
      req.headers.authorization !== 'Bearer ' + token
    ) {
      res.writeHead(403).end()
      return
    }
    const request = ++sequence
    failure = ''
    function report(reason: string) {
      if (request === sequence) failure = reason
    }
    const controller = new AbortController()
    res.on('close', () => controller.abort())
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 512 * 1024) {
          res.writeHead(413).end()
          return
        }
      }
      const data = JSON.parse(body)
      const payload = codex
        ? responsesBody(data)
        : Array.isArray(data.messages) && !data.tools?.length
          ? data
          : undefined
      if (data.model !== profile.modelId || !payload) {
        res.writeHead(400).end()
        return
      }
      // Pi adds its working directory to the system prompt. It has no relevance upstream.
      if (!codex)
        for (const m of data.messages)
          if (m.role === 'system' && typeof m.content === 'string')
            m.content = m.content.replace(/<cwd>[\s\S]*?<\/cwd>/gu, '')
      if (magpie && !(await magpieAvailable(profile.baseUrl))) {
        report('未连接到 Magpie，请启动网关并核对端口。')
        res.writeHead(503).end()
        return
      }
      const response = await fetch(profile.baseUrl + path, {
        method: 'POST',
        headers: { ...headers(key), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: controller.signal,
      })
      if (!response.ok || !response.body) {
        report(
          magpie && (response.status === 401 || response.status === 403)
            ? 'Magpie 或上游服务拒绝访问，请检查账号授权和模型权限。'
            : serviceFailure(response.status),
        )
        res.writeHead(response.status).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for await (const chunk of response.body) {
        if (!res.write(chunk)) await once(res, 'drain', { signal: controller.signal })
      }
      res.end()
    } catch {
      if (!controller.signal.aborted) report('无法访问模型服务，请检查地址和服务状态。')
      if (!res.headersSent) res.writeHead(502).end()
      else res.destroy()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('MODEL_FAILED')
  return {
    endpoint: {
      port: addr.port,
      modelId: profile.modelId,
      name: profile.name,
      remote: magpie || serviceURL(profile.baseUrl)!.remote,
      agent: codex ? ('codex' as const) : undefined,
      relayToken: token,
    },
    stop: () => {
      server.close()
      server.closeAllConnections()
    },
    failure: () => failure,
    // Never reuse a previous failure or attribute overlapping requests to this turn.
    watchFailure() {
      const before = sequence
      return () => (sequence === before + 1 ? failure : '')
    },
  }
}
