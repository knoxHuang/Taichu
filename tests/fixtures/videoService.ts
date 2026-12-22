import { createServer } from 'node:http'
import { once } from 'node:events'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

// Isolated loopback protocol double. Its test pattern is never counted as model output.
export async function videoService(t: TestContext) {
  const posts: string[] = []
  const cancelled: string[] = []
  const pending = new Map<string, { prompt: unknown; seed: number; width: number; height: number; length: number }>()
  const complete = new Set<string>()
  const clips = new Map<string, Buffer>()
  const behavior = { completeNext: false, loseNext: false }
  function clip(width: number, height: number, length: number) {
    const key = width + 'x' + height + ':' + length
    let file = clips.get(key)
    if (!file) {
      file = execFileSync('ffmpeg', [
        '-v', 'error',
        '-f', 'lavfi',
        '-i', `testsrc2=size=${width}x${height}:rate=24`,
        '-frames:v', String(length),
        '-c:v', 'libx264',
        '-movflags', 'empty_moov+frag_keyframe',
        '-f', 'mp4', '-',
      ])
      clips.set(key, file)
    }
    return file
  }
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
      const { width, height, length } = prompt['7'].inputs
      posts.push(id)
      pending.set(id, { prompt, seed, width, height, length })
      if (behavior.completeNext) complete.add(id)
      if (seed === 1 || behavior.loseNext) {
        behavior.loseNext = false
        return res.destroy()
      }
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
    if (path === '/view') {
      const id = url.searchParams.get('filename')?.match(/^taichu-([\da-f-]+)_\d+_\.mp4$/)?.[1]
      const row = id && pending.get(id)
      if (row && complete.has(id)) return res.end(clip(row.width, row.height, row.length))
    }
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
  return { port: String(address.port), posts, cancelled, complete, behavior }
}
