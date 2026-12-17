export const widgets = ['slider', 'number', 'select', 'toggle', 'color'] as const
export type Widget = (typeof widgets)[number]
export type Control = {
  label: string
  title: string
  description: string
  unit: string
  widgets: Widget[]
  initial: number
  options?: string[]
  terms: string[]
  increase?: string[]
  decrease?: string[]
}

type Identity = {
  requires: string[]
  permission: string
  id: string
  version: number
  action: string
  generation: string
  enabled: boolean
  ready: boolean
  unavailable?: 'disabled' | 'dependency' | 'view' | 'load'
}
export type NumericProvider = Identity & {
  control: Control
  kind: 'canvas'
  min: number
  max: number
}
export type RecordProvider = Identity & {
  kind: 'record'
  title: string
  description: string
  example: string
}
export type Provider = NumericProvider | RecordProvider
export const inputLimit = 4000
export const outputLimit = 65536

export function presentation(p: Provider) {
  return p.kind === 'record' ? p : p.control
}
