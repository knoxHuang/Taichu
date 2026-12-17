// Explicit stdio entry point. Never start Core, publish files or forward imported tools.
import { Server } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { randomUUID, createHash } from 'node:crypto'
import { request } from './shared/client.ts'
import { fail } from './shared/protocol.ts'

const directory = process.argv[2] ?? ''
const key = process.env.TAICHU_MCP_TOKEN
if (!directory || !key || process.argv.length !== 3) fail('DENIED')
const { workspaceId, epoch } = (await request(directory, { op: 'open' }, { summary: true }))
  .snapshot
const target = { workspaceId, epoch, accessKey: key }
async function list(signal?: AbortSignal) {
  const { operations, snapshot } = await request(
    directory,
    { op: 'listTools', ...target },
    { signal, summary: true },
  )
  if (!operations) fail('DENIED')
  return { operations, revision: snapshot.revision }
}
await list()
const connection = randomUUID()
const server = new Server({ name: 'taichu', version: '1.0.0' }, { capabilities: { tools: {} } })
server.setRequestHandler('tools/list', async (_, ctx) => {
  const { operations } = await list(ctx.mcpReq.signal)
  return {
    tools: operations.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
      annotations: { readOnlyHint: true },
    })),
  }
})
server.setRequestHandler('tools/call', async ({ params }, ctx) => {
  try {
    const { revision, operations } = await list(ctx.mcpReq.signal)
    if (ctx.mcpReq.signal.aborted || !operations.some((t) => t.name === params.name)) fail('DENIED')
    const { toolResult } = await request(
      directory,
      {
        op: 'callTool',
        ...target,
        name: params.name,
        args: params.arguments ?? {},
        id:
          connection +
          '-' +
          createHash('sha256').update(JSON.stringify(ctx.mcpReq.id)).digest('hex'),
        revision,
      },
      { signal: ctx.mcpReq.signal, summary: true },
    )
    if (!toolResult) fail('UNKNOWN')
    return { content: [{ type: 'text', text: toolResult }] }
  } catch {
    return { isError: true, content: [{ type: 'text', text: '调用未获准或结果不可用。' }] }
  }
})
await server.connect(new StdioServerTransport())
