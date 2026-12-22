import { readOnlyTools } from '../../shared/editorCommand.ts'
import type { ChatRequest } from '../../shared/protocol.ts'
import type { DraftSpec } from '../../shared/studio.ts'

type Edit = { property: string; mode: 'add' | 'subtract' | 'set'; amount: number }
export type DraftParts = Partial<Edit>
export type DraftIntent =
  | { kind: 'read' }
  | { kind: 'local'; reply: string; parts?: DraftParts }
  | { kind: 'edit'; edit: Edit; message: string }

// One unanswered question per conversation. Keep only parsed user input, never model text,
// a tool call or consent. The renderer identity changes even when a value is changed back.
export function draftQuestions() {
  const pending = new Map<string, { id: string; scope: string; parts: DraftParts }>()
  function scope(x: ChatRequest) {
    const e = x.editor
    if (e?.kind !== 'studio' || !e.bindingId) return
    return JSON.stringify([
      x.workspaceId,
      x.epoch,
      x.modelGeneration,
      x.approvalVersion,
      x.approval,
      e.generation,
      e.projectId,
      e.target,
      e.base,
      e.bindingId,
      e.values,
      e.recent,
    ])
  }
  return {
    take(x: ChatRequest) {
      const last = pending.get(x.thread)
      pending.delete(x.thread)
      if (last && last.id === x.parent && last.scope === scope(x)) return last.parts
    },
    remember(x: ChatRequest, parts: DraftParts) {
      const key = scope(x)
      if (key) pending.set(x.thread, { id: x.id, scope: key, parts })
    },
    forget(thread: string) {
      pending.delete(thread)
    },
  }
}

const read = { kind: 'read' } as const
const verbs = {
  set: /^(?:设置为|设置成|设为|设成|改成|改为|改到|调整到|调整为|调到|调成|调至|变成|换成|(?:降|升|增加|提高|降低|减少|缩短|延长|调低|调高)(?:到|至)|=)/,
  subtract: /^(?:减少|降低|调低|下调|缩短|减小|调小|减去|减|少|小|低|短)/,
  add: /^(?:增加|提高|调高|上调|延长|增大|调大|加上|加|多|大|长)/,
}
const digits = '零一二三四五六七八九'
function numeric(token: string) {
  if (/^-?\d/.test(token)) return Number(token)
  const [tens, units] = token.replace('两', '二').split('十')
  if (units === undefined) return digits.indexOf(tens)
  return (tens ? digits.indexOf(tens) : 1) * 10 + (units ? digits.indexOf(units) : 0)
}

// Consume the whole phrase. A number embedded in unrelated prose is not an edit.
// Property names, aliases and units come exclusively from the reviewed selection.
function parse(text: string, fields: DraftSpec[]) {
  const terms = fields
    .flatMap((field) =>
      [
        field.label,
        ...(field.aliases ?? []),
        field.unit,
        field.deltaUnit,
        field.deltaUnit?.replace(/^个/, ''),
      ].flatMap((word) => (word ? [{ word: word.normalize('NFKC'), id: field.id }] : [])),
    )
    .sort((a, b) => b.word.length - a.word.length)
  let choices: string[] | undefined
  let mode: Edit['mode'] | undefined
  let amount: number | undefined
  let adjust = false
  while (text) {
    const term = terms.find((t) => text.startsWith(t.word))
    if (term) {
      const ids = terms.filter((t) => t.word === term.word).map((t) => t.id)
      choices = choices ? choices.filter((id) => ids.includes(id)) : [...new Set(ids)]
      text = text.slice(term.word.length)
      continue
    }
    const filler =
      /^(?:[,、]|请|麻烦|帮我|我要|把|将|的|再|当前|这个|它|刚才调的那个|刚才那个|刚刚调的|一点点|一点|一些|一下|我|都|在看|其中一个|吧)/.exec(
        text,
      )
    if (filler) {
      text = text.slice(filler[0].length)
      continue
    }
    const action = (Object.keys(verbs) as Edit['mode'][]).find((key) => verbs[key].test(text))
    if (action) {
      if (mode) return
      mode = action
      text = text.replace(verbs[action], '')
      continue
    }
    if (text.startsWith('调整')) {
      adjust = true
      text = text.slice(2)
      continue
    }
    const number =
      /^-?\d+(?:\.\d+)?|^[一二三四五六七八九两]?十[一二三四五六七八九]?|^[零一二三四五六七八九两]/.exec(
        text,
      )
    if (number) {
      if (amount !== undefined) return
      amount = numeric(number[0])
      if (!Number.isFinite(amount)) return
      text = text.slice(number[0].length)
      continue
    }
    if (choices && /^(和|还是|或)/.test(text)) {
      text = text.replace(/^(和|还是|或)/, '')
      continue
    }
    return
  }
  return {
    property: choices?.length === 1 ? choices[0] : undefined,
    ambiguous: !!choices && choices.length !== 1,
    mode,
    amount,
    adjust,
  }
}

export function draftIntent(
  input: string,
  fields: DraftSpec[],
  recent?: string,
  prior?: DraftParts,
): DraftIntent {
  if (input.length > 500 || /\d\s+\d/.test(input)) return read
  const text = input
    .normalize('NFKC')
    .replace(/[ \t]/g, '')
    .replace(/[。!]+$/, '')
  if (/^(?:取消|算了|不用了|停止|先别改|不改了|别改了)$/.test(text))
    return { kind: 'local', reply: '已取消，草稿未修改。' }
  const correction = /^(?:不对|不是|不|等等|算了|我?改主意了|重新来|别减了|换个要求),/
  const current = text.replace(correction, '').replace(/^(?:我说的是|我指的是|就选|选的是|选)/, '')
  if (readOnlyTools(current)) return read
  const now = parse(current, fields)
  if (!now) return read
  const { property, mode, amount, adjust, ambiguous } = now
  // A reply may fill gaps only. A new operation, a conflicting value or a complete
  // command starts afresh, with no inherited target, direction or magnitude.
  let previous = prior
  if (previous) {
    const fresh =
      adjust ||
      ambiguous ||
      correction.test(text) ||
      (mode && (previous.mode || property)) ||
      (property && previous.property && property !== previous.property) ||
      (amount !== undefined && previous.amount !== undefined)
    const fillsGap =
      (property && !previous.property) ||
      (mode && !previous.mode) ||
      (amount !== undefined && previous.amount === undefined)
    if (fresh || !fillsGap) previous = undefined
  }
  if (!previous && !mode && !adjust && !(prior && property && amount !== undefined)) return read
  const implicit =
    fields.length === 1 ? fields[0].id : /再|刚才|刚刚/.test(current) ? recent : undefined
  const parts: DraftParts = {
    property: ambiguous ? undefined : (property ?? previous?.property ?? implicit),
    mode: mode ?? previous?.mode,
    amount: amount ?? previous?.amount,
  }
  const field = fields.find((d) => d.id === parts.property)
  const ask = (reply: string): DraftIntent => ({ kind: 'local', reply, parts })
  if (!field)
    return ask(
      '想调整' +
        fields.map((d) => d.label).join('还是') +
        '？' +
        (!parts.mode
          ? '请说明调整方式和数值。'
          : parts.amount === undefined
            ? '请补充具体数值。'
            : ''),
    )
  if (!parts.mode)
    return ask(
      '想如何调整' +
        field.label +
        '？请说明增加、减少或设为目标值' +
        (parts.amount === undefined ? '，以及具体数值。' : '。'),
    )
  const verb = { add: '增加', subtract: '减少', set: '设为' }[parts.mode]
  const unit = parts.mode === 'set' ? field.unit : (field.deltaUnit ?? field.unit)
  if (parts.amount === undefined) return ask('想将' + field.label + verb + '多少' + unit + '？')
  const edit = { property: field.id, mode: parts.mode, amount: parts.amount }
  return { kind: 'edit', edit, message: '将' + field.label + verb + ' ' + edit.amount + ' ' + unit }
}
