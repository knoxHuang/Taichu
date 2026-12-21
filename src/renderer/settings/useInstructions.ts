import { useState } from 'react'
import { scope } from '../workspace.ts'
import type { DesktopState } from '../../desktop/bridge.ts'
import type { Snapshot } from '../../shared/protocol.ts'

// Instruction edits are independent of chat drafts and keep their original revision.
type Edit = { id: string; base: number; text: string; enabled: boolean }

export function useInstructions(
  s: Snapshot | undefined,
  settings: DesktopState['personalization'],
) {
  const key = scope(s)
  const project = usePreference(key, s?.goal.text, s?.useGoalInChat, s?.revision)
  const personal = usePreference('personal', settings?.text, settings?.enabled)
  return { key, project, personal, dirty: project.dirty || personal.dirty }
}

function usePreference(key: string, saved = '', active = false, revision = 0) {
  const [drafts, setDrafts] = useState<Record<string, Edit>>({})
  const draft = drafts[key]
  const text = draft?.text ?? saved
  const enabled = draft?.enabled ?? active
  const conflict = !!draft && draft.base !== revision
  const dirty = Object.keys(drafts).length > 0

  function reset() {
    setDrafts((all) => {
      const next = { ...all }
      delete next[key]
      return next
    })
  }
  function edit(next: string, useInChat = enabled, base = draft?.base ?? revision) {
    if (next === saved && useInChat === active) return reset()
    const item = { id: crypto.randomUUID(), base, text: next, enabled: useInChat }
    setDrafts((all) => ({ ...all, [key]: item }))
  }
  return { saved, revision, dirty, draft, text, enabled, conflict, edit, reset }
}
