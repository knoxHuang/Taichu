// The worker selects only a statically imported, reviewed package. It cannot publish.
import { parentPort, workerData } from 'node:worker_threads'
import { bundled } from './bundled.ts'
import { compute, parameters } from './records.ts'
import { codeOf } from '../shared/protocol.ts'

const { id, input, checkOnly } = workerData
const controller = new AbortController()
parentPort!.once('message', () => controller.abort())
const pack = await bundled
  .find((b) => b.id === id)
  ?.load?.()
  .catch(() => undefined)
if (
  !pack ||
  typeof pack.valid !== 'function' ||
  typeof pack.verify !== 'function' ||
  typeof pack.run !== 'function'
) {
  parentPort!.postMessage({ error: 'DISABLED' })
} else {
  try {
    if (checkOnly) parameters(pack, input)
    const bytes = checkOnly ? Buffer.alloc(0) : await compute(pack, input, controller.signal)
    parentPort!.postMessage({ bytes })
  } catch (e) {
    const code = codeOf(e)
    parentPort!.postMessage({
      error: ['ACTION_INPUT', 'INPUT_LIMIT', 'OUTPUT_LIMIT'].includes(code) ? code : 'BAD_OUTPUT',
    })
  }
}
