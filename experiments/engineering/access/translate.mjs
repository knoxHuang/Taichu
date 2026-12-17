// Loopback lab adapter. Accept only the caller's random test secret.
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { createInterface } from 'node:readline'
export function translate(origin, key) {
  return createServer(async (req, res) => {
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })
    try {
      if (req.headers.authorization !== 'Bearer ' + key) return res.writeHead(403).end()
      const list = req.method === 'GET' && req.url === '/v1/models'
      if (!list && (req.method !== 'POST' || req.url !== '/v1/chat/completions'))
        return res.writeHead(404).end()
      const source = list ? null : JSON.parse(await new Response(Readable.toWeb(req)).text())
      const r = await fetch(origin + (list ? '/engines' : '/answer'), {
        headers: { 'X-Lab': key, 'Content-Type': 'application/json' },
        method: req.method, signal: controller.signal, redirect: 'error',
        body: list ? undefined : JSON.stringify({
          engine: source.model, history: source.messages.map(({role,content}) => {
            if (typeof content === 'string') return [role, content]
            if (!Array.isArray(content) || !content.every(b=>b.type==='text' && typeof b.text==='string'))
              throw Error('text only')
            return [role, content.map(b=>b.text).join('')]
          }),
          limit: source.max_tokens ?? source.max_completion_tokens,
        }),
      })
      if (!r.ok) {
        const { fault } = await r.json()
        return res.writeHead(fault === 'refused' ? 400 : 502).end('{"error":{"message":"failed"}}')
      }
      if (list) return res.end(JSON.stringify({ data: (await r.json()).ids.map(id => ({ id })) }))
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for await (const line of createInterface({input: Readable.fromWeb(r.body)}).on("error", () => res.destroy())) {
        const { part, end } = JSON.parse(line)
        if (!end && typeof part !== 'string') throw Error('invalid stream')
        res.write('data: ' + JSON.stringify({id:'lab',object:'chat.completion.chunk',model:source.model,
          choices:[{index:0,delta:{content:part},finish_reason:end ? 'stop' : null}]}) + '\n\n')
        if (end) return res.end('data: [DONE]\n\n')
      }
      res.destroy()
    } catch { if (!res.headersSent) res.writeHead(502).end(); else res.destroy() }
  })
}
