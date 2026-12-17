import { name, importPolicy } from './mcpPolicy.ts'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { fail, type Snapshot } from '../shared/protocol.ts'
import { operation, type Operation } from './defineOperation.ts'

// Limit imported contracts to closed records of bounded scalars. Never compile
// arbitrary remote schema keywords, refs, descriptions or regular expressions.
const scalar = z.strictObject({
  type: z.enum(['integer', 'number', 'string', 'boolean']),
  description: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  minLength: z.int().nonnegative().optional(),
  maxLength: z.int().nonnegative().optional(),
})
const input = z.strictObject({
  type: z.literal('object'),
  properties: z.record(name, scalar).default({}),
  required: z.array(name).optional(),
  additionalProperties: z.literal(false).optional(),
  $schema: z.string().optional(),
})
function importSchema(raw: unknown) {
  const parsed = input.safeParse(raw)
  if (!parsed.success) return
  const { properties, required = [] } = parsed.data
  if (Object.keys(properties).length > 16 || required.some((k) => !Object.hasOwn(properties, k)))
    return
  const shape: Record<string, z.ZodType> = {}
  for (const [key, f] of Object.entries(properties)) {
    if (Object.hasOwn(Object.prototype, key)) return
    let field: z.ZodType
    if (f.type === 'string')
      field = z
        .string()
        .min(f.minLength ?? 0)
        .max(Math.min(f.maxLength ?? 1024, 1024))
    else if (f.type === 'boolean') field = z.boolean()
    else {
      let n = f.type === 'integer' ? z.int() : z.number()
      if (f.minimum !== undefined) n = n.min(f.minimum)
      if (f.maximum !== undefined) n = n.max(f.maximum)
      field = n
    }
    shape[key] = required.includes(key) ? field : field.optional()
  }
  return z.strictObject(shape)
}

export async function imported(
  s: Snapshot,
  signal: AbortSignal,
  current: () => void,
): Promise<Operation[]> {
  const config = importPolicy(s)
  if (!config) return []
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
  const url = new URL(config.url)
  if (Number(url.port) < 1024) return []
  const guard = () => {
    current()
    if (!isDeepStrictEqual(importPolicy(s), config)) fail('DENIED')
  }
  // Short sessions avoid reusing a stale tool list or reconnecting an unknown call.
  async function connect<T>(
    use: (c: InstanceType<typeof Client>, limit: AbortSignal) => Promise<T>,
  ) {
    guard()
    const limit = AbortSignal.any([signal, AbortSignal.timeout(4500)])
    const client = new Client({ name: 'taichu', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(url, {
      fetch: async (address, init) => {
        guard()
        if (String(address) !== url.href) fail('DENIED')
        if (init?.method === 'GET') return new Response(null, { status: 405 })
        if (init?.method !== 'POST') fail('DENIED')
        const response = await fetch(url, { ...init, redirect: 'error', signal: limit })
        if (!response.body) return response
        let bytes = 0
        return new Response(
          response.body.pipeThrough(
            new TransformStream({
              transform(data, controller) {
                bytes += data.byteLength
                if (bytes > 131072) fail('OUTPUT_LIMIT')
                controller.enqueue(data)
              },
            }),
          ),
          { status: response.status, headers: response.headers },
        )
      },
    })
    try {
      await client.connect(transport, { timeout: 4000, signal: limit })
      const value = await use(client, limit)
      guard()
      return value
    } finally {
      await client.close().catch(() => {})
    }
  }
  const list = async (client: InstanceType<typeof Client>, limit: AbortSignal) => {
    const r = await client.listTools({ cursor: '' }, { signal: limit, timeout: 4000 })
    if (r.nextCursor || r.tools.length > 128) fail('CATALOG_LIMIT')
    return r.tools
  }
  const available = await connect(list)
  const entries: Operation[] = []
  for (const allowed of config.tools) {
    const matches = available.filter((t) => t.name === allowed.name)
    if (matches.length !== 1 || matches[0]?.annotations?.readOnlyHint !== true) continue
    const peer = matches[0]
    const schema = importSchema(peer.inputSchema)
    if (!schema) continue
    entries.push(
      operation('mcp_' + allowed.name, allowed.description, 'external', schema, (args) =>
        connect(async (client, limit) => {
          const now = (await list(client, limit)).filter((t) => t.name === allowed.name)
          if (now.length !== 1 || !isDeepStrictEqual(now[0], peer)) fail('CHANGED')
          guard()
          const output = await client.callTool(
            { name: allowed.name, arguments: args },
            { signal: limit, timeout: 4000 },
          )
          if (output.isError || output.content.length !== 1 || output.content[0]?.type !== 'text')
            fail('BAD_OUTPUT')
          return { untrustedText: output.content[0].text }
        }),
      ),
    )
  }
  return entries
}
