import type { MediaProfile } from './studio.ts'

export const wanModel = { id: 'Wan2.2-TI2V-5B', label: 'Wan 2.2 TI2V · 5B' } as const

export function wanPort(value: unknown) {
  const port = typeof value === 'string' && /^\d{1,5}$/.test(value) ? Number(value) : value
  return typeof port === 'number' && Number.isInteger(port) && port > 1023 && port <= 65535
    ? port
    : undefined
}

type VideoConnection = {
  source: 'desktop' | 'external'
  port: number
  health: 'unchecked' | 'ready' | 'offline' | 'incompatible'
}
export type VideoModelState = {
  model: typeof wanModel.id
  installed: boolean
  savedPort?: number
  connection?: VideoConnection
  bindingError?: string
  preferencesError?: string
  profiles: MediaProfile[]
  profilesError?: string
}
export type VideoModelAction =
  | { op: 'read' | 'check' | 'disconnect' }
  | { op: 'start'; model: typeof wanModel.id }
  | { op: 'connect'; model: typeof wanModel.id; port: number }
export type VideoModelResult = { state?: VideoModelState; error?: string }
export type MediaProfileDraft = Pick<MediaProfile, 'id' | 'kind' | 'name' | 'base' | 'model'> & {
  key: string
  remove: boolean
}
export type MediaProfileResult = { preview?: string; error?: string; cancelled?: true }
