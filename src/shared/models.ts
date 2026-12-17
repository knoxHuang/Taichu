export const services = {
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
}
export type ModelDraft = Profile & { key?: string; clearKey?: boolean }
export type ModelAction =
  | { op: 'folder' }
  | { op: 'save' | 'list' | 'probe'; draft: ModelDraft }
  | { op: 'remove' | 'check' | 'use'; id: string }
export type ModelResult = { cancelled?: boolean; error?: string; ids?: string[]; saved?: string }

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
