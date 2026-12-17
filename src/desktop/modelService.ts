import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { serviceURL, validModelId, type Profile } from '../shared/models.ts'

const headers = (key: string): Record<string, string> =>
  key ? { Authorization: 'Bearer ' + key } : {}
export function serviceFailure(status: number) {
  if (status === 401 || status === 403) return '服务拒绝访问，请检查 API Key 和权限。'
  if (status === 404) return '未找到接口或模型，请核对 Base URL 和模型 ID。'
  if (status === 429) return '请求过于频繁或额度不足。'
  return '服务请求失败（HTTP ' + status + '）。'
}
export async function listModels(base: string, key: string) {
  const response = await fetch(base + '/models', {
    headers: headers(key),
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) return { error: serviceFailure(response.status) }
  const data = (await response.json()) as { data?: { id?: unknown }[] }
  const ids = Array.isArray(data?.data)
    ? [...new Set(data.data.map((x) => x?.id).filter(validModelId))].sort()
    : []
  return ids.length ? { ids } : { error: '没有取得可选模型，请手动填写模型 ID。' }
}

// Pi can reach only this loopback port. Its short-lived token is not the provider key.
export async function relay(profile: Profile, key: string) {
  const token = randomBytes(32).toString('hex')
  let failure = ''
  const server = createServer(async (req, res) => {
    if (
      req.method !== 'POST' ||
      req.url !== '/v1/chat/completions' ||
      req.headers.authorization !== 'Bearer ' + token
    ) {
      res.writeHead(403).end()
      return
    }
    failure = ''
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
      if (data.model !== profile.modelId || !Array.isArray(data.messages) || data.tools?.length) {
        res.writeHead(400).end()
        return
      }
      // Pi adds its working directory to the system prompt. It has no relevance upstream.
      for (const m of data.messages)
        if (m.role === 'system' && typeof m.content === 'string')
          m.content = m.content.replace(/<cwd>[\s\S]*?<\/cwd>/gu, '')
      const response = await fetch(profile.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { ...headers(key), 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        redirect: 'error',
        signal: controller.signal,
      })
      if (!response.ok || !response.body) {
        failure = serviceFailure(response.status)
        res.writeHead(response.status).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for await (const chunk of response.body) {
        if (!res.write(chunk)) await once(res, 'drain', { signal: controller.signal })
      }
      res.end()
    } catch {
      if (!controller.signal.aborted) failure = '无法访问模型服务，请检查地址和服务状态。'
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
      remote: serviceURL(profile.baseUrl)!.remote,
      relayToken: token,
    },
    stop: () => {
      server.close()
      server.closeAllConnections()
    },
    failure: () => failure,
  }
}
