import {
  fail,
  type Provider,
  type Tool,
  type NumericProvider,
  type ChatRequest,
  type Snapshot,
} from '../shared/protocol.ts'
import { compatible } from '../shared/controls.ts'

function matchesText(text: string) {
  return (terms: string[] = []) => terms.some((term) => text.includes(term.toLowerCase()))
}

// The model chooses the control and value. Never accept an unrelated or contradictory action.
export function parseTool(raw: string, p: Provider, goal: string, current: number): Tool {
  if (p.kind !== 'canvas') fail('BAD_OUTPUT')
  const data = decode(raw)
  if (data?.error === 'missing') fail('MISSING')
  if (!data || Object.keys(data).length !== 3) fail('BAD_OUTPUT')
  const tool: Tool = {
    action: data.action,
    type: data.type,
    value: data.value,
    unit: p.control.unit,
    provider: p.id,
    version: 1,
  }
  if (!compatible(tool, p)) fail('BAD_OUTPUT')
  const text = goal.normalize('NFKC').toLowerCase()
  const has = matchesText(text)
  const c = p.control
  const numbers = text.match(/[+-]?\d+(?:\.\d+)?/g) ?? []
  if (
    !has(c.terms) ||
    /不[要许]|别|禁止|取消|不用|不要|do not|don't|[，,、和及].*(?:调到|设为|调至)/i.test(text) ||
    numbers.length > 1 ||
    (numbers.length === 1 && Number(numbers[0]) !== tool.value) ||
    (has(c.increase) && tool.value <= current) ||
    (has(c.decrease) && tool.value >= current)
  )
    fail('MISSING')
  return tool
}

export function prompt(text: string, p: Provider, current: number) {
  if (p.kind !== 'canvas') fail('MISSING')
  const composite = p.control.widgets.length > 1 && /同时|组合|一起|和|以及/.test(text)
  return [
    '根据用户请求生成控件。仅输出 JSON 对象，不解释。action 固定为 "' +
      p.action +
      '" (' +
      p.control.label +
      ')。',
    'type 从 ' +
      p.control.widgets.join(', ') +
      ' 选择，第一个为默认。number 表示数字输入框，slider 表示滑杆。',
    composite
      ? '组合多个控件时 type 可使用数组，例如 ' + JSON.stringify(p.control.widgets) + '。'
      : '',
    'value 为 ' + p.min + ' 到 ' + p.max + ' 之间的整数。当前值为 ' + current + '。',
    /[0-9]/u.test(text)
      ? '明确指定数值时必须使用该值。'
      : '调高、' +
        (p.control.increase ?? []).join('、') +
        '后的值为 ' +
        Math.min(current + 1, p.max) +
        '。调低、' +
        (p.control.decrease ?? []).join('、') +
        '后的值为 ' +
        Math.max(current - 1, p.min) +
        '。',
    p.control.options ? '选项从最小值开始排列：' + JSON.stringify(p.control.options) : '',
    '无法满足则返回 {"error":"missing"}。格式 {"action":"' +
      p.action +
      '","type":' +
      (composite ? JSON.stringify(p.control.widgets) : '"控件类型"') +
      ',"value":整数}',
    '用户请求：' + JSON.stringify(text),
  ]
    .filter(Boolean)
    .join('\n')
}

function decode(raw: string) {
  try {
    return JSON.parse(raw.trim().replace(/^```json\s+([\s\S]+?)\s+```$/, '$1'))
  } catch {
    fail('BAD_OUTPUT')
  }
}
export function route(x: ChatRequest, s: Snapshot) {
  // Only the current explicit instruction can initiate a proposal. Never interpret history,
  // attachments or an assistant reply as an action.
  const text = x.text.normalize('NFKC').trim().toLowerCase()
  if (
    x.plan ||
    x.files.length ||
    text.length > 500 ||
    /[?？]|如何|怎么|为什么|解释|介绍|写一|翻译|分析|举例|不要|禁止|取消|别|不用|do not|don't|^how /i.test(
      text,
    )
  )
    return

  const canvases = s.extensions?.filter((p): p is NumericProvider => p.kind === 'canvas') ?? []
  const has = matchesText(text)
  const matches = canvases.filter((p) => has(p.control.terms))
  if (!matches.length) return
  const directional = matches.some((p) => has(p.control.increase) || has(p.control.decrease))
  if (
    !directional &&
    !/调到|调至|设为|设置为|调高|调低|降低|提高|调整|增大|减小|\bset\b/i.test(text) &&
    !matches.some(
      (p) =>
        text.startsWith(p.control.label) && /^\s*\d+$/.test(text.slice(p.control.label.length)),
    )
  )
    return
  return { s, canvases, matches }
}

export function choicePrompt(text: string, available: NumericProvider[]) {
  return [
    '根据用户的编辑指令选择一个匹配的画布动作。只返回 {"action":"动作编号"}。缺少对应能力、指令不明确或要求多个动作时返回 {"action":null}。不要猜测。',
    '可用动作：' +
      JSON.stringify(
        available.map((p) => ({
          action: p.action,
          name: p.control.title,
          description: p.control.description,
        })),
      ),
    '用户指令：' + JSON.stringify(text),
  ].join('\n')
}
export function parseChoice(raw: string) {
  const selected = decode(raw)
  if (!selected || Object.keys(selected).length !== 1 || !Object.hasOwn(selected, 'action'))
    fail('BAD_OUTPUT')

  if (selected.action !== null && typeof selected.action !== 'string') fail('BAD_OUTPUT')
  return selected.action as string | null
}
