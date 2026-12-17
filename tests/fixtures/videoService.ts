import { createServer } from 'node:http'
import { once } from 'node:events'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

// Isolated loopback protocol double. Its test pattern is never counted as model output.
export async function videoService(t: TestContext) {
  const posts: string[] = []
  const cancelled: string[] = []
  const pending = new Map<string, { prompt: unknown; seed: number }>()
  const complete = new Set<string>()
  const file = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=288x512:rate=24',
    '-frames:v',
    '17',
    '-c:v',
    'libx264',
    '-movflags',
    'empty_moov+frag_keyframe',
    '-f',
    'mp4',
    '-',
  ])
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname
    const answer = (v: unknown) => res.end(JSON.stringify(v))
    if (path === '/system_stats')
      return answer({
        system: { comfyui_version: 'fixture', argv: ['--disable-all-custom-nodes', '--offline'] },
      })
    if (path === '/prompt') {
      const parts = []
      for await (const chunk of req) parts.push(chunk)
      const { prompt_id: id, prompt } = JSON.parse(Buffer.concat(parts).toString())
      const seed = prompt['8'].inputs.seed
      posts.push(id)
      pending.set(id, { prompt, seed })
      if (seed === 1) return res.destroy()
      return answer({ prompt_id: id })
    }
    if (path.startsWith('/history/')) {
      const id = path.slice(9)
      const row = pending.get(id)
      if (!row || !complete.has(id)) return answer({})
      return answer({
        [id]: {
          prompt: [0, id, row.seed === 9 ? {} : row.prompt],
          status: { status_str: 'success', completed: true },
          outputs: {
            '11': {
              images: [{ filename: 'taichu-' + id + '_00001_.mp4', type: 'output', subfolder: '' }],
            },
          },
        },
      })
    }
    if (path === '/view') return res.end(file)
    if (path.endsWith('/cancel')) {
      cancelled.push(path.split('/')[3])
      return answer({ cancelled: true })
    }
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { port: String(address.port), posts, cancelled, complete }
}
