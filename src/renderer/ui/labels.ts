import { presentation } from '../../shared/capabilities.ts'
import type { StudioProvider } from '../../shared/studio.ts'
import type { Artifact, Snapshot, Provider } from '../../shared/protocol.ts'

export { valueLabel } from '../../shared/controls.ts'

export function fileLabel(s: Snapshot, a: Artifact) {
  if (a.kind === 'txt' && a.action === 'export') {
    if (a.provider === 'home') return '对话回复'
    const pack = s.library?.entries.find((p) => 'pack.' + p.id === a.provider)
    if (pack) return pack.name + ' · 已保存内容'
  }
  const p = s.extensions?.find((p) => p.id === a.provider && p.version === a.version)
  if (a.kind === 'txt') return (p ? presentation(p).title : a.provider) + ' · 已发布结果'
  return a.provider + ' · 历史产物'
}

export type Capability = Provider | StudioProvider

export function capabilityInfo(p: Capability) {
  return p.kind === 'studio' ? p : presentation(p)
}

export function capabilityTitle(p: Capability, entries: Capability[]) {
  const { title } = capabilityInfo(p)
  return entries.some((entry) => entry.id !== p.id && capabilityInfo(entry).title === title)
    ? title + ' · ' + p.id
    : title
}
