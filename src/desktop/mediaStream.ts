import { createHash } from 'node:crypto'
import { constants, promises, type BigIntStats } from 'node:fs'

// The bytes released to Chromium come from the same open file we hashed.
// A cache hit is scoped to a single reviewed file identity and connection.
function identity(info: BigIntStats) {
  if (!info.isFile() || info.nlink !== 1n) throw Error('BAD_OUTPUT')
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('/')
}

export function mediaReader() {
  const verified = new Map<string, string>()
  const active = new Map<AbortController, string>()
  function revoke(keep: (generation: string) => boolean) {
    for (const [controller, generation] of active) if (!keep(generation)) controller.abort()
    for (const key of verified.keys()) if (!keep(key.split('/')[0])) verified.delete(key)
  }
  let epoch = 0
  function invalidate() {
    verified.clear()
    epoch++
  }
  async function open(
    path: string,
    generation: string,
    sha: string,
    size: number,
    start: number,
    end: number,
    live: () => boolean,
    request: AbortSignal,
  ) {
    const file = await promises.open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const controller = new AbortController()
    const cancel = () => controller.abort()
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      active.delete(controller)
      request.removeEventListener('abort', cancel)
      void file.close().catch(() => {})
    }
    controller.signal.addEventListener('abort', close, { once: true })
    request.addEventListener('abort', cancel, { once: true })
    active.set(controller, generation)
    const key = generation + '/' + sha
    const current = epoch
    try {
      const info = await file.stat({ bigint: true })
      if (info.size !== BigInt(size)) throw Error('BAD_OUTPUT')
      const stamp = identity(info)
      const check = async () => {
        if (closed || request.aborted || !live()) throw Error('CHANGED')
        const [held, named] = await Promise.all([
          file.stat({ bigint: true }),
          promises.lstat(path, { bigint: true }),
        ])
        if (identity(held) !== stamp || identity(named) !== stamp || closed || !live())
          throw Error('CHANGED')
      }
      if (request.aborted || !live()) throw Error('CHANGED')
      if (verified.get(key) !== stamp) {
        const digest = createHash('sha256')
        const block = Buffer.allocUnsafe(Math.min(size, 1024 * 1024))
        for (let pos = 0; pos < size; ) {
          const { bytesRead } = await file.read(block, 0, block.length, pos)
          if (closed || !bytesRead) throw Error('BAD_OUTPUT')
          digest.update(block.subarray(0, bytesRead))
          pos += bytesRead
        }
        if (digest.digest('hex') !== sha) throw Error('BAD_OUTPUT')
      }
      await check()
      if (current === epoch) {
        if (verified.size >= 128) verified.clear()
        verified.set(key, stamp)
      }
      let pos = start
      return new ReadableStream<Uint8Array>(
        {
          async pull(stream) {
            try {
              const data = new Uint8Array(Math.min(end - pos + 1, 256 * 1024))
              const { bytesRead } = await file.read(data, 0, data.length, pos)
              if (!bytesRead) throw Error('BAD_OUTPUT')
              await check()
              stream.enqueue(data.subarray(0, bytesRead))
              pos += bytesRead
              if (pos > end) {
                stream.close()
                close()
              }
            } catch (err) {
              close()
              stream.error(err)
            }
          },
          cancel: close,
        },
        { highWaterMark: 0 },
      )
    } catch (err) {
      close()
      throw err
    }
  }
  return { open, revoke, invalidate }
}
