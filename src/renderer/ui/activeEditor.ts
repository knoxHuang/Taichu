import { createContext } from 'react'
import type { Adjustment, EditorState } from '../../shared/protocol.ts'
export type ActiveEditor = {
  state: EditorState
  read: () => Adjustment | undefined
  apply: (adjustment: Adjustment, live: () => boolean) => Promise<boolean>
}

export const EditorBinding = createContext<{ current: ActiveEditor | undefined } | undefined>(
  undefined,
)
