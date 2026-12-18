import { isDeepStrictEqual } from 'node:util'
import {
  fail,
  contextUsage,
  type UsageListener,
  type OperationSpec,
} from '../../../shared/protocol.ts'

// This constant is the only extension loaded into the restricted Pi child. The tool
// definitions are data, not generated source. Pi owns the multi-turn tool loop.
export const bridgeSource = `
export default function (pi) {
  for (const tool of JSON.parse(process.env.TAICHU_TOOL_SPECS)) {
    pi.registerTool({
      name:tool.name, label:tool.name, description:tool.description,
      parameters:tool.inputSchema, executionMode:"sequential",
      async execute(id, _args, signal, _update, ctx) {
        // Pi's request/response channel waits for the host. Never prompt for arbitrary UI.
        const text=await ctx.ui.input("taichu.invoke",id,{signal})
        if(!text) throw Error("Cancelled")
        return {content:[{type:"text", text}],details:{}}
      }
    })
  }
}
`

export type PiTools = {
  specs: OperationSpec[]
  invoke: (id: string, name: string, args: unknown) => Promise<string>
}
type Call = { id: string; name: string; arguments: unknown }

// Strictly separate from the text-only parser. Only an announced, registered
// toolCall followed by Pi's matching execution and bridge events can dispatch.
export function nativeResponse(
  id: string,
  tools: PiTools,
  respond: (id: string, text: string) => void,
  abort: () => void,
  onUsage?: UsageListener,
) {
  const allowed = new Set(tools.specs.map((t) => t.name))
  const seen = new Set<string>()
  const dialogs = new Set<string>()
  const queue: Call[] = []
  const results = new Map<string, { name: string; text: string }>()
  let started = false
  let current: Call | undefined
  let waiting = false
  let text: string | undefined
  let final: string | undefined
  return (line: string) => {
    const e = JSON.parse(line)
    if (e.type === 'response') {
      if (
        started ||
        e.id !== id ||
        e.command !== 'prompt' ||
        e.success !== true ||
        e.data?.disposition !== 'started'
      )
        fail('PI_FAILED')
      started = true
    } else if (e.type === 'message_end' && e.message.role === 'assistant') {
      const m = e.message
      if (
        !started ||
        final !== undefined ||
        current ||
        queue.length ||
        results.size ||
        m.errorMessage ||
        !Array.isArray(m.content)
      )
        fail('PI_FAILED')
      let reply = ''
      for (const part of m.content) {
        if (part.type === 'text' && typeof part.text === 'string') reply += part.text
        else if (part.type === 'toolCall' && m.stopReason === 'toolUse') {
          if (
            typeof part.id !== 'string' ||
            !part.id ||
            part.id.length > 256 ||
            seen.has(part.id) ||
            !allowed.has(part.name) ||
            seen.size >= 8
          )
            fail('PI_FAILED')
          seen.add(part.id)
          queue.push(part)
        } else fail('PI_FAILED')
      }
      if (!queue.length) {
        if (m.stopReason !== 'stop' || !reply.trim() || reply.length > 12000) fail('PI_FAILED')
        final = reply
        onUsage?.(contextUsage(m.usage?.totalTokens))
      }
    } else if (e.type === 'tool_execution_start') {
      if (current) fail('PI_FAILED')
      current = queue.shift()
      if (
        waiting ||
        text !== undefined ||
        !current ||
        current.name !== e.toolName ||
        current.id !== e.toolCallId ||
        !isDeepStrictEqual(current.arguments, e.args)
      )
        fail('PI_FAILED')
      waiting = true
    } else if (e.type === 'extension_ui_request') {
      if (
        !waiting ||
        !current ||
        typeof e.id !== 'string' ||
        !e.id ||
        dialogs.has(e.id) ||
        e.method !== 'input' ||
        e.title !== 'taichu.invoke' ||
        e.placeholder !== current.id
      )
        fail('PI_FAILED')
      waiting = false
      dialogs.add(e.id)
      void tools
        .invoke(current.id, current.name, current.arguments)
        .then((value) => {
          text = value
          respond(e.id, value)
        })
        .catch(abort)
    } else if (e.type === 'tool_execution_end') {
      if (
        !current ||
        current.name !== e.toolName ||
        current.id !== e.toolCallId ||
        e.isError !== false ||
        !text ||
        !matches(e.result, text)
      )
        fail('PI_FAILED')
      results.set(current.id, { name: current.name, text })
      current = undefined
      text = undefined
    } else if (e.type === 'message_end' && e.message.role === 'toolResult') {
      const m = e.message
      const expected = results.get(m.toolCallId)
      if (
        !expected ||
        m.toolName !== expected.name ||
        m.isError !== false ||
        !matches(m, expected.text)
      )
        fail('PI_FAILED')
      results.delete(m.toolCallId)
    } else if (e.type === 'agent_settled') {
      if (e.aborted !== false || !final || current || queue.length || results.size)
        fail('PI_FAILED')
      return final
    } else if (e.type.startsWith('tool_')) fail('PI_FAILED')
  }
}
function matches(result: { content?: { type: string; text: string }[] }, value: string) {
  return (
    result?.content?.length === 1 &&
    result.content[0]?.type === 'text' &&
    result.content[0].text === value
  )
}
