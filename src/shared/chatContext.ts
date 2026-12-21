import type { Artifact, CanvasState, ChatPick, ChatTurn, Snapshot } from './protocol.ts'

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
export function plainMessage(x: {
  files: { length: number }
  plan?: boolean
  picks?: ChatPick[]
  retryOf?: string
}) {
  return !x.files.length && !x.plan && !x.picks?.length && !x.retryOf
}

// A repeated question can teach the model to keep echoing on later turns.
// Compare the whole question so a quote followed by a real answer still passes.
export function questionKey(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, '')
    .replace(/^[你我]/u, '你')
}

export function echoedQuestion(text: string, reply: string) {
  return /[?？]\s*$/u.test(text) && questionKey(text) === questionKey(reply)
}

export function recentHistory(history: ChatTurn[]) {
  let truncated = false
  // Bound the context by whole pairs. Never silently replay file contents.
  const recent: { user: string; assistant?: string; stopped?: true }[] = []
  let remaining = 8000 - 2 // Reserve the JSON array brackets.
  for (const turn of history.slice(-6).reverse()) {
    const pair = {
      user: turn.text,
      assistant: echoedQuestion(turn.text, turn.reply) ? undefined : turn.reply,
      stopped: turn.stopped,
    }
    remaining -= JSON.stringify(pair).length + (recent.length ? 1 : 0) // Comma between pairs.
    if (remaining < 0) {
      truncated = true
      break
    }
    recent.unshift(pair)
    if (turn.tags?.includes('/compact')) break
  }
  return { recent, truncated }
}

export function allowsProposal(picks: ChatPick[], canvases: CanvasState[]) {
  return !picks.length || (canvases.length === 1 && !canvases[0]?.background && picks.length === 1)
}
