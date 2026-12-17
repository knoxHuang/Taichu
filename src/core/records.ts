import { inputLimit, outputLimit } from '../shared/capabilities.ts'
import { fail } from '../shared/protocol.ts'
import type { Pack } from './pack.ts'

export function parameters(pack: Pack, text: string): unknown {
  if (typeof text !== 'string') fail('ACTION_INPUT')
  if (text.length > inputLimit) fail('INPUT_LIMIT')
  let value
  try {
    value = JSON.parse(text)
    if (pack.valid(value) !== true) fail('ACTION_INPUT')
  } catch {
    fail('ACTION_INPUT')
  }
  const size = pack.bytes?.(value)
  if (size !== undefined && (!Number.isSafeInteger(size) || size < 1 || size > outputLimit))
    fail('OUTPUT_LIMIT')
  return value
}

export async function compute(pack: Pack, text: string, signal: AbortSignal) {
  const input = parameters(pack, text)
  if (signal.aborted) fail('CANCELLED')
  const output = await pack.run(input, signal)
  if (signal.aborted) fail('CANCELLED')
  if (!output || typeof output !== 'string') fail('BAD_OUTPUT')
  if (Buffer.byteLength(output) > outputLimit) fail('OUTPUT_LIMIT')
  const bytes = Buffer.from(output)
  if (bytes.toString() !== output || pack.verify(JSON.parse(text), output) !== true)
    fail('BAD_OUTPUT')
  return bytes
}
