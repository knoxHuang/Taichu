// A composition selects reviewed host code. No paths, imports or grants in this format.
export const entrances = { home: '通用对话', assets: '素材', settings: '设置' }
export type Entrance = keyof typeof entrances
export const components = {
  history: '会话列表',
  quick: '常用提问',
  search: '关键词搜索',
  filter: '状态筛选',
  form: '新增与编辑',
  assistant: '对话面板',
  outline: '文档目录',
  grid: '背景网格',
  note: '文本编辑器',
  dedupe: '按行去重',
  json: '格式化 JSON',
  count: '统计字数',
}
export type Part = keyof typeof components
export const templates = {
  blank: ['空白项目', '自由组合文本与对话组件', ['note', 'assistant']],
  chat: ['对话助手', '独立会话与多轮问答', ['history', 'quick']],
  doc: ['文档工作台', '管理文档和写作建议', ['outline', 'assistant']],
  data: ['数据管理', '按负责人和状态管理任务', ['search', 'filter', 'form', 'assistant']],
  canvas: ['画布工作台', '在画布上排列和编辑便签', ['grid', 'assistant']],
  tool: ['后台工具', '提供纯文本计算动作，无独立业务页面', ['dedupe', 'json', 'count']],
} as const
export type Template = keyof typeof templates
export type Plan = { name: string; kind: Template; parts: Part[]; todo?: string }
export type Composition = {
  name: string
  kind: Template
  parts: Part[]
  id: string
  purpose: string
}
export type Entry = Composition & { enabled: boolean; removed: boolean }
export type Library = {
  version: string
  hidden: Entrance[]
  entries: Entry[]
  directory: string
  tools: boolean
}
export type Sheet = {
  rows: { title: string; owner: string; status: number }[]
  notes: { text: string; x: number; y: number }[]
  chats: { ask: string; answer: string }[][]
}
export function initialSheet(): Sheet {
  return { rows: [], notes: [], chats: [[]] }
}
export function validSlug(s: unknown): s is string {
  return typeof s === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(s)
}
export function isTemplate(s: unknown): s is Template {
  return typeof s === 'string' && Object.hasOwn(templates, s)
}
export function validPlan(v: unknown): v is Plan {
  if (!v || typeof v !== 'object') return false
  const { name, kind, parts, todo } = v as Plan
  return (
    typeof name === 'string' &&
    !!name.trim() &&
    name.length <= 40 &&
    !/[\x00-\x1f]/.test(name) &&
    isTemplate(kind) &&
    Array.isArray(parts) &&
    parts.length <= 4 &&
    new Set(parts).size === parts.length &&
    parts.every((k) => (templates[kind][2] as readonly string[]).includes(k)) &&
    (kind !== 'tool' || parts.length === 1) &&
    (todo === undefined || (typeof todo === 'string' && todo.length <= 200))
  )
}
export function validComposition(v: unknown): v is Composition {
  return (
    validPlan(v) &&
    Object.keys(v).length === 5 &&
    'id' in v &&
    validSlug(v.id) &&
    'purpose' in v &&
    typeof v.purpose === 'string' &&
    v.purpose.length <= 1000
  )
}
export function validSheet(s: unknown): s is Sheet {
  if (!s || typeof s !== 'object' || Object.keys(s).length !== 3) return false
  const { rows, notes, chats } = s as Sheet
  const str = (x: unknown, n: number) => typeof x === 'string' && x.length <= n
  return (
    Array.isArray(rows) &&
    rows.length <= 1000 &&
    rows.every(
      (r) =>
        r &&
        Object.keys(r).length === 3 &&
        str(r.title, 120) &&
        str(r.owner, 60) &&
        [0, 1, 2].includes(r.status),
    ) &&
    Array.isArray(notes) &&
    notes.length <= 256 &&
    notes.every(
      (n) =>
        n &&
        Object.keys(n).length === 3 &&
        str(n.text, 32000) &&
        [n.x, n.y].every((v) => Number.isInteger(v) && v >= 0 && v <= 10000),
    ) &&
    Array.isArray(chats) &&
    !!chats.length &&
    chats.length <= 100 &&
    chats.every(
      (c) =>
        Array.isArray(c) &&
        c.length <= 200 &&
        c.every(
          (t) => t && Object.keys(t).length === 2 && str(t.ask, 2000) && str(t.answer, 12000),
        ),
    )
  )
}

export const textInputs: Partial<Record<Part, string>> = {
  json: '待格式化的 JSON 字符串。',
  dedupe: '保留原文换行，完全相同的行只保留首次出现的一行。',
  count: '待统计的原文。按 Unicode 码点计数，忽略空白字符。',
}

export function textAction(part: Part, input: string) {
  if (typeof input !== 'string' || !input.trim() || input.length > 4000) throw Error('ACTION_INPUT')
  if (part === 'dedupe') return Array.from(new Set(input.split(/\r?\n/))).join('\n')
  if (part === 'count') return String(Array.from(input.replace(/\s/g, '')).length)
  if (part === 'json') {
    try {
      return JSON.stringify(JSON.parse(input), null, 2)
    } catch {
      throw Error('ACTION_INPUT')
    }
  }
  throw Error('DENIED')
}

export type LibraryAction =
  | { type: 'create'; pack: Composition; enable: boolean }
  | { type: 'switch'; id: string; enable: boolean }
  | { type: 'remove' | 'restore' | 'reveal' | 'read'; id: string }
  | { type: 'defaults' | 'disableAll' }
  | { type: 'tools'; enable: boolean }
  | { type: 'save'; id: string; base: number; sheet: Sheet }
  | { type: 'plan'; text: string }
  | {
      type: 'ask'
      preview?: Composition
      id: string
      text: string
      context: string
      history: Sheet['chats'][number]
      base: number
    }
  | { type: 'compute'; id: string; text: string }
  | {
      type: 'publish'
      source: 'sheet' | 'reply'
      id: string
      base: number
      command: string
      revision: number
    }
export type LibraryRequest = {
  op: 'library'
  workspaceId: string
  epoch: string
  version: string
  modelGeneration?: string
  action: LibraryAction
}
export type LibraryResult = {
  cancelled?: boolean
  usage?: { used: number; limit?: number }
  error?: string
  plan?: Plan
  output?: string
  sheet?: Sheet
  base?: number
}
