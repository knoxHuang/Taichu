import type { Artifact, CanvasState, ChatPick, Snapshot } from './protocol.ts'

export const maxPicks = 8
export const canvasId = (c: CanvasState) =>
  ['canvas', c.generation, c.target, c.revision, c.edit ?? 0, c.value].join(':')

export function artifactName(s: Snapshot, file: Artifact) {
  const p = s.extensions?.find((p) => p.id === file.provider && p.version === file.version)
  const label =
    file.kind === 'txt'
      ? p?.kind === 'record'
        ? p.title
        : file.action
      : file.provider + ' 历史产物'
  return label.slice(0, 140) + ' · ' + file.id.slice(0, 8)
}

export function supportsTools(picks: ChatPick[], files: number, plan?: boolean) {
  return (
    !plan &&
    !files &&
    picks.every((item) => typeof item === 'string' && (item === '/tools' || item.startsWith('$')))
  )
}
export function supportsCompact(count: number, files: number, plan?: boolean) {
  return count === 0 && !files && !plan
}
export function plainMessage(
  x: Pick<import('./protocol.ts').ChatRequest, 'files' | 'plan' | 'picks' | 'retryOf'>,
) {
  return !x.files.length && !x.plan && !x.picks?.length && !x.retryOf
}
