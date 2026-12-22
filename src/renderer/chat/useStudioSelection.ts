import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { StudioSelection } from '../../shared/studio.ts'
import type { ActiveEditor } from '../ui/activeEditor.ts'
import type { EditorResult } from '../../shared/protocol.ts'

type Selection = StudioSelection & { studioKey: string; generation: string; projectId?: string }
type Review =
  | { kind: 'preview'; summary: string }
  | { kind: 'brief'; title: string; text: string; previous?: string }
  | { kind: 'create'; summary: string; confirmedBrief?: true }
type Decision = Review & {
  id: string
  live: () => boolean
  decide: (accept: boolean | 'edit') => void
}

// Registration lasts one local revision. A new binding, even with identical values,
// invalidates every request which captured the previous object.
export function useStudioSelection(studioKey?: string, generation?: string) {
  const [registered, set] = useState<Selection>()
  const selection = registered && registered.studioKey === studioKey && registered.generation === generation
    ? registered : undefined
  const [removed, remove] = useState<string>()
  const key = selection && JSON.stringify([selection.studioKey, selection.generation, selection.target])
  const detached = !!key && removed === key
  const detach = (value: boolean) => remove(value ? key : undefined)
  const [decision, review] = useState<Decision>()
  const [applied, track] = useState<{ id: string; editor: ActiveEditor }>()
  const liveEditor = useRef<ActiveEditor>(undefined)
  const register = useCallback(
    (studioKey: string, generation: string, projectId: string | undefined, item: StudioSelection) => {
      const next = { ...item, studioKey, generation, projectId }
      set(next)
      return () => set((old) => (old === next ? undefined : old))
    },
    [],
  )
  const binding = useMemo<ActiveEditor | undefined>(() => {
    if (!selection || detached) return
    const { generation, projectId, target, label, base, values, recent } = selection
    return {
      state: { kind: 'studio', target, label, generation, projectId, base, values, recent },
      read: () => ({ kind: 'studio', values }),
      async apply(change, live) {
        if (change.kind !== 'studio' || !live() || liveEditor.current !== this) return false
        const keys = Object.keys(values).filter((key) => values[key] !== change.values[key])
        if (keys.length !== 1) return false
        const key = keys[0]
        flushSync(() => selection.apply(key, change.values[key]))
        const next = liveEditor.current?.state
        return (
          next?.kind === 'studio' &&
          next.generation === generation &&
          next.projectId === projectId &&
          next.base === base &&
          next.target === target
        )
      },
    }
  }, [selection, detached])
  useLayoutEffect(() => {
    liveEditor.current = binding
    if (!detached) remove(undefined)
    if (applied && applied.editor !== binding) track(undefined)
  }, [binding, detached, applied])
  useLayoutEffect(() => {
    if (decision && !decision.live()) decision.decide(false)
  })
  function request(id: string, content: Review, live: () => boolean) {
    return new Promise<EditorResult>((resolve) => {
      const item: Decision = {
        ...content,
        id,
        live,
        decide(accept) {
          review((old) => (old === item ? undefined : old))
          if (!live()) resolve({ error: 'CHANGED' })
          else if (accept === 'edit') resolve({ editBrief: true })
          else resolve(accept ? { approved: true } : { error: 'DENIED' })
        },
      }
      review(item)
    })
  }
  return {
    selection,
    register,
    binding,
    liveEditor,
    detached,
    detach,
    decision,
    request,
    applied,
    track,
  }
}
