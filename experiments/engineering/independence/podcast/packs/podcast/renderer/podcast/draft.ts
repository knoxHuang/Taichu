export type Draft = { base: number, values: string[] }

export function volumeOf(text: string) {
  return /^(?:0|[1-9][0-9]?|100)$/.test(text) ? Number(text) : undefined
}

export function edit(draft: Draft, text: string) {
  if (text === draft.values.at(-1)) return draft
  return { base: draft.base, values: [...draft.values.slice(-99), text] }
}

export function undo(draft: Draft) {
  return draft.values.length > 1 ? { base: draft.base, values: draft.values.slice(0, -1) } : draft
}
