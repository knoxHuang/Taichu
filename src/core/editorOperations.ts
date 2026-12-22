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
import { draftIntent, type DraftParts } from './studio/draftIntent.ts'
import { draftTools } from './publicTools.ts'
const empty = z.strictObject({})
export function editorOperations(
  host: OperationHost,
  state: Snapshot,
  x: ChatRequest,
  view: EditorBridge,
  prior?: DraftParts,
) {
  const editor = x.editor
  if (!editor) return
  if (!validId(editor.target)) fail('CHAT_INVALID')
  const target = editor.target
  let expected: Adjustment
  const checkDraft = () => {
    if (editor.kind === 'studio') host.checkDraft(editor.generation, editor.base, editor.projectId)
  }
  async function read(change?: Adjustment, summary?: string): Promise<Adjustment> {
    if (change && summary) {
      // Validate the target twice. A dialog may outlive the selected view or its grant.
      await read()
      const response = await view({ target, phase: 'review', change, summary })
      if ('error' in response && response.error === 'CHANGED') fail('CHANGED')
      if (!('approved' in response) || response.approved !== true) fail('DENIED')
    }
    checkDraft()
    const reply = await view(
      change && summary ? { target, phase: 'apply', change, summary } : { target, phase: 'read' },
    )
    if ('error' in reply)
      fail(reply.error === 'CHANGED' || reply.error === 'DENIED' ? reply.error : 'UNKNOWN')
    if (!('reading' in reply)) fail('BAD_OUTPUT')
    if (!isDeepStrictEqual(reply.reading, change ?? expected)) fail('BAD_OUTPUT')
    checkDraft()
    expected = reply.reading
    return expected
  }
  if (editor.kind === 'studio') {
    const provider = state.studios?.find((p) => p.generation === editor.generation)
    if (!provider?.enabled || !provider.ready || !provider.draft) fail('DENIED')
    const { values, recent } = editor
    if (!values || typeof values !== 'object' || Array.isArray(values)) fail('INVALID_INPUT')
    const fields = provider.draft.filter((d) => Object.hasOwn(values, d.id))
    if (
      !fields.length ||
      fields.length !== Object.keys(values).length ||
      (recent !== undefined && !fields.some((d) => d.id === recent)) ||
      fields.some(
        ({ id, min, max }) =>
          !Number.isSafeInteger(values[id]) || values[id] < min || values[id] > max,
      )
    )
      fail('INVALID_INPUT')
    const intent = draftIntent(x.text, fields, recent, prior)
    expected = { kind: 'studio', values }
    const current = async (change?: Adjustment, summary?: string) => {
      const actual = await read(change, summary)
      if (actual.kind !== 'studio') fail('BAD_OUTPUT')
      return {
        properties: fields.map(({ id, label, scale, unit }) => ({
          property: id,
          label,
          value: actual.values[id] / scale,
          unit,
        })),
        recent,
      }
    }
    const options = fields.map(
      (d) => `${d.id}：${d.description} 范围 ${d.min / d.scale} 到 ${d.max / d.scale}${d.unit}`,
    )
    const adjust = operation(
      draftTools.preview,
      '仅预览当前选区的一个属性，不保存。' + options.join('。'),
      'preview',
      z.strictObject({
        property: z
          .enum(fields.map((d) => d.id))
          .describe('属性标识。recent 是最近手调的属性，含糊时先澄清。'),
        mode: z
          .enum(['subtract', 'add', 'set'])
          .describe('减少用 subtract，增加用 add，改到目标值用 set'),
        amount: z.number().describe('使用属性的显示单位。增减时填写正数幅度，设置时填写目标值。'),
      }),
      async ({ property, mode, amount }) => {
        // Changing a value by N and setting it to N can coincide. Check intent before arithmetic.
        if (intent.kind !== 'edit' || !isDeepStrictEqual(intent.edit, { property, mode, amount }))
          fail('ACTION_INPUT')
        const { scale, min, max, label, unit } = fields.find((d) => d.id === property)!
        const ticks = Math.round(amount * scale)
        if (
          !Number.isSafeInteger(ticks) ||
          Math.abs(amount * scale - ticks) > 1e-7 ||
          (mode !== 'set' && ticks <= 0)
        )
          fail('ACTION_INPUT')
        if (expected.kind !== 'studio') fail('BAD_OUTPUT')
        const from = expected.values[property]
        const value = mode === 'set' ? ticks : from + (mode === 'add' ? ticks : -ticks)
        if (!Number.isSafeInteger(value) || value < min || value > max) fail('ACTION_INPUT')
        if (value === from) return { ...(await current()), unchanged: true }
        const summary = `${label} ${from / scale} → ${value / scale} ${unit}`
        return current(
          { kind: 'studio', values: { ...expected.values, [property]: value } },
          summary,
        )
      },
      draftTools.version,
    )
    return {
      intent,
      current: () => current(),
      ops: [
        operation(
          draftTools.read,
          intent.kind === 'read'
            ? '查询当前草稿时调用，无需提供文件。一次读取' +
              fields.map((field) => field.label + '（' + field.unit + '）').join('、') +
              '的实际数值，不修改草稿。'
            : '读取当前选区的草稿属性和单位。',
          'read',
          empty,
          () => current(),
          draftTools.version,
        ),
        adjust,
      ],
    }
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
  return { ops, current: () => canvas(), intent: undefined }
}
