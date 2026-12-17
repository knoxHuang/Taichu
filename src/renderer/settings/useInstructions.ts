import { useState } from 'react'
import { scope } from '../workspace.ts'
import type { Snapshot } from '../../shared/protocol.ts'

// Instruction edits are independent of chat drafts and keep their original revision.
type Edit = { id: string; base: number; text: string; enabled: boolean }

export function useInstructions(s: Snapshot | undefined) {
  const [drafts, setDrafts] = useState<Record<string, Edit>>({})
  const key = scope(s)
  const draft = drafts[key]
  const text = draft?.text ?? s?.goal.text ?? ''
  const enabled = draft?.enabled ?? !!s?.useGoalInChat
  const conflict = !!draft && draft.base !== s?.revision
  const dirty = Object.keys(drafts).length > 0

  function reset() {
    setDrafts((all) => {
      const next = { ...all }
      delete next[key]
      return next
    })
  }
  function edit(next: string, useInChat = enabled, base = draft?.base ?? s?.revision ?? 0) {
    if (next === s?.goal.text && useInChat === !!s?.useGoalInChat) return reset()
    const item = { id: crypto.randomUUID(), base, text: next, enabled: useInChat }
    setDrafts((all) => ({ ...all, [key]: item }))
  }
  return { key, dirty, draft, text, enabled, conflict, edit, reset }
}
