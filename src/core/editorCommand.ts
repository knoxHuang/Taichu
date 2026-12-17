import {
  fail,
  validId,
  type Adjustment,
  type ChatRequest,
  type Snapshot,
} from '../shared/protocol.ts'
type Command = { reply: string; adjustment?: Adjustment; expected?: Adjustment }
const absolute =
  /^(?:调整到|调整为|调整成|调到|调至|调成|调为|设为|设成|设置为|设置成|改为|改成|改到|变成|到|为|=|:)?(-?\d+(?:\.\d+)?)(%?)$/
// Parse the entire current message, never substrings from prose, history or model output.
export function editorCommand(x: ChatRequest, s: Snapshot): Command | undefined {
  const editor = x.editor
  if (!editor || x.text.length > 500) return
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
