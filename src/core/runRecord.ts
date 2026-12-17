import { Worker } from 'node:worker_threads'
import { fail, type Code } from '../shared/protocol.ts'
import { outputLimit } from '../shared/capabilities.ts'

// Short, pure actions have a shorter deadline than the 5 s socket timeout.
// Terminate even on success: a pack may have left listeners or timers behind.
export async function runRecord(id: string, input: string, signal: AbortSignal, checkOnly = false) {
  if (signal.aborted) fail('CANCELLED')
  const file = import.meta.url.endsWith('.ts') ? './recordWorker.ts' : './recordWorker.js'
  const worker = new Worker(new URL(file, import.meta.url), {
    workerData: { id, input, checkOnly },
    env: {},
    execArgv: [],
  })
  let timer: NodeJS.Timeout | undefined
  let cancel: () => void
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      const stop = (code: Code) => reject(Error(code))
      cancel = () => {
        worker.postMessage('abort')
        stop('CANCELLED')
      }
      signal.addEventListener('abort', cancel, { once: true })
      timer = setTimeout(() => stop('TIMEOUT'), 4000)
      worker.once('error', () => stop('BAD_OUTPUT'))
      worker.once('exit', () => stop('BAD_OUTPUT'))
      worker.once('message', (result) => {
        if (result?.error) return stop(result.error)
        const bytes = result?.bytes
        if (
          !(bytes instanceof Uint8Array) ||
          bytes.length > outputLimit ||
          (!checkOnly && !bytes.length)
        )
          return stop('BAD_OUTPUT')
        resolve(Buffer.from(bytes))
      })
    })
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel!)
    await worker.terminate()
  }
}
