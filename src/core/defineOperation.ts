import { z } from 'zod'
import { fail, type OperationSpec } from '../shared/protocol.ts'

export type Outcome = 'read' | 'refused' | 'proposed' | 'accepted' | 'unconfirmed'
export type Operation = {
  classify?: (result: unknown) => Outcome
  onReceipt?: (callId: string, outcome: Outcome) => void
  spec: OperationSpec
  run: (args: unknown, signal: AbortSignal) => Promise<unknown>
}

// Tools are per-request projections of reviewed actions. The executable closure,
// generation and target stay in Core. Both adapters use this same validator.
export function operation<S extends z.ZodObject>(
  name: string,
  description: string,
  effect: OperationSpec['effect'],
  schema: S,
  execute: (input: z.output<S>, signal: AbortSignal) => unknown,
  version = 1,
): Operation {
  const json = z.toJSONSchema(schema, { target: 'draft-7' })
  delete json.$schema
  if (json.type !== 'object' || !/^[a-z][a-z0-9_-]{0,63}$/.test(name)) fail('INVALID_INPUT')
  return {
    spec: { name, description, effect, version, inputSchema: { ...json, type: 'object' } },
    async run(raw, signal) {
      if (signal.aborted) fail('CANCELLED')
      const parsed = schema.safeParse(raw)
      if (!parsed.success) fail('ACTION_INPUT')
      const result = await execute(parsed.data, signal)
      if (signal.aborted) fail('CANCELLED')
      return result
    },
  }
}
