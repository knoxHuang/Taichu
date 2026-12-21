import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { valueLabel } from '../shared/controls.ts'
import {
  fail,
  validId,
  type Adjustment,
  type ChatRequest,
  type EditorBridge,
  type Snapshot,
} from '../shared/protocol.ts'
import type { OperationHost } from './operations.ts'
import { operation } from './defineOperation.ts'
const empty = z.strictObject({})
export function editorOperations(
  host: OperationHost,
  state: Snapshot,
  x: ChatRequest,
  view: EditorBridge,
) {
  const editor = x.editor
  if (!editor) return
  if (!validId(editor.target)) fail('CHAT_INVALID')
  const target = editor.target
  let expected: Adjustment
  async function read(change?: Adjustment, summary?: string): Promise<Adjustment> {
    if (change && summary) {
      // Validate the target twice. A dialog may outlive the selected view or its grant.
      await read()
      const response = await view({ target, phase: 'review', change, summary })
      if (!('approved' in response) || response.approved !== true) fail('DENIED')
    }
    const reply = await view(
      change && summary ? { target, phase: 'apply', change, summary } : { target, phase: 'read' },
    )
    if ('error' in reply)
      fail(reply.error === 'CHANGED' || reply.error === 'DENIED' ? reply.error : 'UNKNOWN')
    if (!('reading' in reply)) fail('BAD_OUTPUT')
    if (!isDeepStrictEqual(reply.reading, change ?? expected)) fail('BAD_OUTPUT')
    expected = reply.reading
    return expected
  }
  if (editor.kind !== 'canvas') fail('CHAT_INVALID')
  const visible = x.canvases?.filter((c) => c?.target === target && !c.background) ?? []
  if (visible.length !== 1) return
  const c = visible[0] ?? fail('CHAT_INVALID')
  const p = state.extensions?.find((provider) => provider.generation === c.generation)
  if (!p?.ready || !p.enabled || p.kind !== 'canvas' || c.revision !== state.revision) return
  expected = { kind: 'canvas', value: c.value }
  const { label, unit, description, options } = p.control
  const action = p.action
  const format = (n: number) => {
    const display = valueLabel(p, n)
    return display === String(n) ? display : display + '（' + n + '）'
  }
  const canvas = async (next?: number) => {
    if (expected.kind !== 'canvas') fail('BAD_OUTPUT')
    const value = next ?? expected.value
    const intent = {
      workspaceId: state.workspaceId,
      generation: c.generation,
      target,
      action,
      revision: c.revision,
      value,
      command: x.id,
    }
    host.check(intent)
    const apply = next !== undefined && value !== expected.value
    const result = await read(
      apply ? { kind: 'canvas', value } : undefined,
      apply ? label + ' ' + format(expected.value) + ' → ' + format(value) : undefined,
    )
    host.check(intent)
    if (result.kind !== 'canvas') fail('BAD_OUTPUT')
    const display = valueLabel(p, result.value)
    return {
      label,
      value: result.value,
      unit,
      ...(display !== String(result.value) ? { display } : {}),
      ...(next !== undefined && !apply ? { unchanged: true } : {}),
    }
  }
  const choices = options?.map((name, i) => [p.min + i, name])
  const parameter =
    `${label}的目标整数值（非增量），范围 ${p.min} 到 ${p.max}` +
    (choices ? '。数值和选项 ' + JSON.stringify(choices) : '')
  const ops = [
    operation('read_canvas', '读取当前画布的实际' + label + '。无参数。', 'read', empty, () =>
      canvas(),
    ),
    operation(
      'adjust_canvas',
      description + '。调整当前画布的' + label + '，单位 ' + unit + '。仅更新预览，不保存。',
      'preview',
      z.strictObject({ value: z.int().min(p.min).max(p.max).describe(parameter) }),
      ({ value }) => canvas(value),
    ),
  ]
  return { ops, current: () => canvas() }
}
