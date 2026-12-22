import type { Operation } from './defineOperation.ts'
import { channel } from 'node:diagnostics_channel'
import { validReview } from './publicTools.ts'
import { exportPolicy } from './mcpPolicy.ts'
import { imported } from './mcpClient.ts'
import {
  fail,
  validId,
  type ChatRequest,
  type EditorBridge,
  type Snapshot,
  type ToolRequest,
  type Result,
} from '../shared/protocol.ts'
import type { DraftParts } from './studio/draftIntent.ts'
import { editorOperations } from './editorOperations.ts'
import { headless, type OperationHost } from './operations.ts'

// Observers receive only identifiers and lifecycle, never parameters, pixels or credentials.
export const operationTrace = channel('taichu.operation')

function ensureCurrent(host: OperationHost, s: Snapshot, signal: AbortSignal) {
  if (signal.aborted) fail('CANCELLED')
  const live = host.snapshot()
  if (
    live.epoch !== s.epoch ||
    live.workspaceId !== s.workspaceId ||
    live.revision !== s.revision ||
    live.library?.version !== s.library?.version ||
    live.catalogRevision !== s.catalogRevision
  )
    fail('CHANGED')
}

// No long-lived grants. Rebuild from the current provider set for each invocation.
export async function toolCatalog(
  host: OperationHost,
  s: Snapshot,
  signal: AbortSignal,
  editor?: { request: ChatRequest; bridge: EditorBridge; prior?: DraftParts },
  accessKey?: string,
) {
  const allowed = accessKey === undefined ? undefined : exportPolicy(s, accessKey)
  const ops: Operation[] = []
  const bindings = new Map<string, { owner: string; spec: Operation['spec']; check?: () => void }>()
  function admit(owner: string, group: Operation[], check?: () => void) {
    const names = group.map((o) => o.spec.name)
    if (
      new Set(names).size !== names.length ||
      names.some((n) => bindings.has(n)) ||
      Buffer.byteLength(JSON.stringify([...ops, ...group].map((o) => o.spec))) > 48000
    ) {
      host.diagnose?.(owner, 'tool conflict or catalog limit')
      return
    }
    for (const op of group) {
      bindings.set(op.spec.name, { owner, spec: op.spec, check })
      ops.push(op)
    }
  }
  const focus =
    editor && !allowed
      ? editorOperations(
          host,
          s,
          editor.request,
          (query) => {
            ensureCurrent(host, s, signal)
            return editor.bridge(query)
          },
          editor.prior,
        )
      : undefined
  if (editor?.request.editor?.kind === 'studio') {
    // A live draft has its own target. Never mix in saved queries or other editors.
    if (!focus) fail('CHANGED')
    admit('editor', focus.ops)
  } else {
    const [workspace, ...records] = headless(host, s)
    admit(workspace.owner, [workspace.op])
    if (focus) admit('editor', focus.ops)
    for (const { owner, review, ops: group, check } of
      (await host.studioTools?.(editor?.request.studioTarget)) ?? []) {
      try {
        if (
          review.id !== owner ||
          !validReview(review) ||
          review.tools.length !== group.length ||
          !group.every(({ spec }) =>
            review.tools.some(
              (t) => t.name === spec.name && t.version === spec.version && t.effect === spec.effect,
            ),
          )
        )
          fail('DENIED')
        admit(owner, group, check)
      } catch {
        host.diagnose?.(owner, 'invalid public tools')
      }
    }
    for (const { owner, op } of records) {
      if (allowed && owner.startsWith('composition.')) continue
      admit(owner, [op])
    }
    if (!allowed)
      admit('mcp', await imported(s, signal, () => ensureCurrent(host, s, signal)).catch(() => []))
  }
  ensureCurrent(host, s, signal)
  const visible = allowed
    ? ops.filter((op) => allowed(bindings.get(op.spec.name)!.owner, op.spec))
    : ops
  function check(name: string) {
    ensureCurrent(host, s, signal)
    const binding = bindings.get(name) ?? fail('MISSING')
    if (accessKey !== undefined && !exportPolicy(s, accessKey)(binding.owner, binding.spec))
      fail('DENIED')
    binding.check?.()
  }
  const tools = scopedTools(visible, signal, check)
  const used = new Set<string>()
  let observed = false
  return {
    intent: focus?.intent,
    specs: tools.specs,
    async invoke(callId: string, name: string, args: unknown) {
      const result = await tools.invoke(callId, name, args)
      used.add(name)
      return result
    },
    async baseline(selected: Operation['spec'][]) {
      // Only disclose a reading when both view operations survived this turn's filters.
      if (!focus || !focus.ops.every((op) => selected.includes(op.spec))) return
      const reading = await focus.current()
      ensureCurrent(host, s, signal)
      observed = true
      return reading
    },
    async recheck() {
      // The user can still edit while the model is composing its final answer.
      if (focus && (observed || focus.ops.some((op) => used.has(op.spec.name)))) {
        await focus.current()
        ensureCurrent(host, s, signal)
      }
      for (const name of used) check(name)
    },
  }
}

// Reuse validation, receipt limits and trace for per-run tools. Callers own the grant.
export function scopedTools(ops: Operation[], signal: AbortSignal, check: (name: string) => void) {
  const byName = new Map(ops.map((o) => [o.spec.name, o]))
  const specs = ops.map((o) => o.spec)
  if (byName.size !== ops.length || Buffer.byteLength(JSON.stringify(specs)) > 48000)
    fail('CATALOG_LIMIT')
  async function invoke(callId: string, name: string, args: unknown) {
    const op = byName.get(name)
    if (!op) fail('MISSING')
    check(name)
    const event = { callId, name, version: op.spec.version, effect: op.spec.effect }
    operationTrace.publish({ ...event, phase: 'check' })
    const value = await op.run(args, signal)
    check(name)
    // Only the reviewed operation knows its business result. Keep legacy payloads unchanged.
    const outcome = op.classify?.(value)
    const text = JSON.stringify({
      outcome,
      tool: name,
      version: op.spec.version,
      effect: op.spec.effect,
      result: value,
    })
    if (Buffer.byteLength(text) > 8192) fail('TOOL_OUTPUT_LIMIT')
    operationTrace.publish({ ...event, phase: 'verified', outcome: outcome ?? 'returned' })
    if (outcome) op.onReceipt?.(callId, outcome)
    return text
  }
  return { specs, invoke }
}

// Headless capabilities are read-only. Guard duplicate request IDs in the
// current Core session without retaining arguments, secrets or stale outputs.
export function headlessHandler(host: OperationHost) {
  const used = new Map<string, number>()
  return async function headlessRequest(x: ToolRequest, signal: AbortSignal): Promise<Result> {
    const s = host.snapshot()
    if (x.workspaceId !== s.workspaceId || x.epoch !== s.epoch) fail('DENIED')
    const tools = await toolCatalog(host, s, signal, undefined, x.accessKey)
    if (x.op === 'listTools') return { snapshot: s, operations: tools.specs }
    if (!validId(x.id) || x.revision !== s.revision) fail('CHANGED')
    const time = Date.now()
    for (const [id, expires] of used) if (expires <= time) used.delete(id)
    if (used.has(x.id)) fail('ID_MISMATCH')
    if (used.size >= 2048) fail('TASK_BUSY')
    used.set(x.id, time + 90000)
    const toolResult = await tools.invoke(x.id, x.name, x.args)
    return { snapshot: host.snapshot(), toolResult }
  }
}
