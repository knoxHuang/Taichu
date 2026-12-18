import { contextUsage, fail, type UsageListener } from '../../../shared/protocol.ts'

// A queued receipt alone never completes a turn. Only a matching user
// message after a complete assistant response switches the stream.
type Steering = {
  id: string
  message: string
  begin: (reply: string) => void
  stream: (delta: string) => void
}
export function piResponse(id: string, onText?: (delta: string) => void, onUsage?: UsageListener) {
  let started = false,
    settled = false,
    result: string | undefined
  let streamed = ''
  let next: Steering | undefined
  let queued = false
  function steer(value: Steering) {
    if (!started || settled || result !== undefined || next || queued) return false
    next = value
    return true
  }
  function receive(line: string) {
    const e = JSON.parse(line)
    if (e.type === 'response' && next && e.id === next.id) {
      if (queued || e.command !== 'steer' || e.success !== true || e.data?.disposition !== 'queued')
        fail('PI_FAILED')
      queued = true
    } else if (e.type === 'message_end' && e.message.role === 'user' && result !== undefined) {
      const parts = e.message.content
      if (
        !queued ||
        !next ||
        !Array.isArray(parts) ||
        parts.length !== 1 ||
        parts[0].type !== 'text' ||
        parts[0].text !== next.message
      )
        fail('PI_FAILED')
      next.begin(result)
      onText = next.stream
      next = undefined
      result = undefined
      streamed = ''
    } else if (e.type === 'response') {
      if (
        started ||
        e.id !== id ||
        e.command !== 'prompt' ||
        e.success !== true ||
        e.data?.disposition !== 'started'
      )
        fail('PI_FAILED')
      started = true
    } else if (
      onText &&
      e.type === 'message_update' &&
      e.assistantMessageEvent?.type === 'text_delta'
    ) {
      const delta = e.assistantMessageEvent.delta
      if (typeof delta !== 'string' || result !== undefined || settled) fail('PI_FAILED')
      streamed += delta
      if (streamed.length > 12000) fail('PI_FAILED')
      if (delta) onText(delta)
    } else if (e.type === 'message_end' && e.message.role === 'assistant') {
      const m = e.message
      if (
        result !== undefined ||
        m.stopReason !== 'stop' ||
        m.errorMessage ||
        !Array.isArray(m.content) ||
        m.content.length !== 1 ||
        m.content[0].type !== 'text' ||
        typeof m.content[0].text !== 'string' ||
        (streamed && streamed !== m.content[0].text)
      )
        fail('PI_FAILED')
      result = m.content[0].text
      onUsage?.(contextUsage(m.usage?.totalTokens))
    } else if (e.type === 'agent_settled') {
      if (e.aborted !== false || typeof result !== 'string' || !result.trim()) fail('PI_FAILED')
      settled = true
    } else if (e.type.startsWith('tool_') || e.type === 'extension_ui_request') fail('PI_FAILED')

    return started && settled ? result : undefined
  }
  return Object.assign(receive, { steer })
}
