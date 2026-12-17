export const services = {
  Magpie: 'http://127.0.0.1:3425/v1',
  OpenAI: 'https://api.openai.com/v1',
  DeepSeek: 'https://api.deepseek.com',
  'OpenAI 兼容': '',
  本机服务: 'http://127.0.0.1:11434/v1',
}
export type Service = keyof typeof services
export type Profile = {
  id: string
  provider: Service
  name: string
  modelId: string
  baseUrl: string
}
export type ModelEntry = {
  id: string
  name: string
  modelId: string
  provider: string
  baseUrl?: string
  hasKey?: boolean
  remote: boolean
  custom?: boolean
  imported?: boolean
  serviceId?: string
}
export type ModelDraft = Profile & {
  key?: string
  clearKey?: boolean
  selected?: string[]
  aliases?: Record<string, string>
}
export type ModelAction =
  | { op: 'folder' | 'scan' | 'discover' }
  | { op: 'download'; agent: AgentId }
  | { op: 'save'; draft: ModelDraft }
  | { op: 'list'; draft: ModelDraft }
  | { op: 'probe'; draft: ModelDraft; agent?: Runner }
  | { op: 'remove' | 'check'; id: string }
  | { op: 'use'; id: string; agent?: Runner; temporary?: boolean }
export type ModelResult = {
  magpie?: string
  cancelled?: boolean
  error?: string
  ids?: string[]
  saved?: string
}

export function serviceURL(value: string) {
  try {
    const url = new URL(value.trim())
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    )
      return
    return { base: url.href.replace(/\/+$/, ''), remote: !local }
  } catch {
    return
  }
}
export const validName = (s: unknown): s is string =>
  typeof s === 'string' && !!s.trim() && s.length <= 96 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s)
export const validModelId = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,95}$/.test(s) && !s.includes('..')

export const agentNames = {
  pi: 'Pi',
  codex: 'Codex',
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
}
export type AgentId = keyof typeof agentNames
export type Runner = 'pi' | 'codex'
export type AgentInstall = {
  id: AgentId
  installed: boolean
  version?: string
  issue?: string
  count?: number
}
export function compatible(agent: Runner, entry: Pick<ModelEntry, 'provider' | 'modelId'>) {
  return agent === 'pi' || (entry.provider === 'Magpie' && entry.modelId.startsWith('codex/'))
}
export function modelLabel(id: string) {
  return id.startsWith('codex/gpt-')
    ? id
        .slice(6)
        .replace(/^gpt/, 'GPT')
        .replace(
          /-([a-z]+)$/,
          (_, suffix: string) => ' ' + suffix[0].toUpperCase() + suffix.slice(1),
        )
    : id
}

export function runnersFor(
  agents: AgentInstall[],
  model: Pick<ModelEntry, 'provider' | 'modelId'>,
  preferred: Runner,
) {
  const order: Runner[] = preferred === 'codex' ? ['codex', 'pi'] : ['pi', 'codex']
  return order.filter(
    (id) => compatible(id, model) && agents.some((a) => a.id === id && a.installed && !a.issue),
  )
}

// The connection address identifies only the first hop. Only a managed
// weight directory provides evidence that inference runs on this device.
export function inferenceLabel(entry?: ModelEntry, remote = false) {
  if (entry?.provider === 'MLX') return '本机推理'
  if (entry?.provider === 'Magpie') return '网关转发'
  return entry?.remote || remote ? '远程服务' : '上游未知'
}
export function modelSource(entry: ModelEntry) {
  if (entry.provider === 'Magpie') return 'Magpie · ' + entry.modelId.split('/')[0]
  if (entry.baseUrl) return new URL(entry.baseUrl).host
  return entry.provider
}
export function matchesModelQuery(query: string, ...fields: string[]) {
  const key = fields.join(' ').toLowerCase()
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => key.includes(word))
}
