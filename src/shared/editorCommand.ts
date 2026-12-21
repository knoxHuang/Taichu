import {
  fail,
  validId,
  type Adjustment,
  type ChatRequest,
  type NumericProvider,
  type Snapshot,
} from './protocol.ts'
type CanvasChange = Extract<Adjustment, { kind: 'canvas' }>
type Command = { reply: string; adjustment?: CanvasChange; expected?: CanvasChange }
const absolute =
  /^(?:调整到|调整为|调整成|调到|调至|调成|调为|设为|设成|设置为|设置成|改为|改成|改到|变成|到|为|=|:)?(-?\d+(?:\.\d+)?)(%?)$/
// Parse the entire current message, never substrings from prose, history or model output.
export function editorCommand(
  x: Pick<ChatRequest, 'text' | 'editor' | 'canvases'>,
  s: Snapshot,
): Command | undefined {
  const editor = x.editor
  if (!editor || editor.kind === 'studio' || x.text.length > 500) return
  const text = x.text
    .normalize('NFKC')
    .trim()
    .replace(/[ \t]/g, '')
    .replace(/[。!]+$/, '')
    .replace(/(?:吧|一下)$/, '')
    .replace(/^(?:请)?(?:帮我)?(?:把|将)?(?:当前|这张|这个)?/, '')
    .replace(/^(?:画布|画面)的?/, '')
  if (editor.kind !== 'canvas' || !validId(editor.target)) fail('CHAT_INVALID')
  const c = x.canvases?.find((v) => v?.target === editor.target && !v.background)
  const p = s.extensions?.find((v) => v.generation === c?.generation)
  if (!c || !p?.ready || !p.enabled || p.kind !== 'canvas' || c.revision !== s.revision) {
    if (/^(?:调|设|改).*\d/.test(text))
      return { reply: '画布暂不可调。请先结束试调、暂停或待确认的提案。' }
    return
  }
  const label = p.control.label
  const query = text.replace(/^(?:现在|当前)的?/, '')
  if (
    query.startsWith(label) &&
    /^(?:现在|当前)?(?:是|为)?多少\??$/.test(query.slice(label.length))
  )
    return {
      expected: { kind: 'canvas', value: c.value },
      reply: '当前画布' + label + '为 ' + c.value + '。',
    }
  const named = text.startsWith(label)
  const rest = named ? text.slice(label.length) : text
  if (!named && !/^(?:调整|调|设置|设|改)(?:到|为|成|至)/.test(rest)) return
  const set = absolute.exec(rest)
  if (!set) return
  const value = Number(set[1])
  if (set[2] || !Number.isInteger(value) || value < p.min || value > p.max)
    return {
      reply: '当前画布' + label + '范围为 ' + p.min + ' 到 ' + p.max + ' 的整数，未做调整。',
    }
  if (value === c.value)
    return {
      expected: { kind: 'canvas', value: c.value },
      reply: label + '已经是 ' + value + '，未做调整。',
    }
  return {
    adjustment: { kind: 'canvas', value },
    reply: '已更新当前画布预览，' + label + ' ' + c.value + ' → ' + value + '。可撤销应用。',
  }
}

export function matchesText(text: string) {
  return (terms: string[] = []) => terms.some((term) => text.includes(term.toLowerCase()))
}

export function route(x: { text: string; plan?: boolean; files: { length: number } }, s: Snapshot) {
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

export function readOnlyTools(text: string, explicit?: Command) {
  return (
    !!(explicit && !explicit.adjustment) ||
    // Native turns have no history. A bare resume cannot identify an edit to authorize.
    /^(?:请)?(?:继续|接着做|继续操作)(?:吧)?[。!！]*$/u.test(text.trim()) ||
    /[?？]|只读|多少|多长|如何|怎么|为什么|不要|禁止|取消|别改|不用|do not|don't|^how /i.test(text)
  )
}
