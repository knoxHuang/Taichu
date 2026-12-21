import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Sparkles } from 'lucide-react'
import type { DraftField, StudioProvider } from '../../shared/studio.ts'
import type { ActiveEditor } from '../ui/activeEditor.ts'
import type { Chat } from './useChat.ts'

// The pack supplies a synchronous editor binding. Only a scalar crosses the bridge.
export function DraftEditor({
  provider,
  field,
  editor,
  chat,
}: {
  provider: StudioProvider
  field: DraftField
  editor: { current?: ActiveEditor }
  chat: Chat
}) {
  const { target, base, revision, value } = field
  const { generation } = provider
  const [text, set] = useState('')
  const [request, sent] = useState<string>()
  const own = useRef<ActiveEditor>(undefined)
  const apply = useRef(field.apply)
  useLayoutEffect(() => {
    apply.current = field.apply
  })
  useLayoutEffect(() => {
    const binding: ActiveEditor = {
      state: { kind: 'studio', generation, target, base, value },
      read: () => ({ kind: 'studio', value }),
      async apply(change, live) {
        if (!live() || change.kind !== 'studio' || editor.current !== binding) return false
        flushSync(() => apply.current(change.value))
        return true
      },
    }
    own.current = editor.current = binding
    return () => {
      own.current = undefined
      if (editor.current === binding) editor.current = undefined
    }
  }, [editor, generation, target, base, revision, value])
  const reply = chat.turns.find((turn) => turn.id === request)
  useLayoutEffect(() => {
    if (!chat.inFlight) sent(undefined)
  }, [revision, base])
  return (
    <div className="draftEdit">
      <form
        className="line"
        onSubmit={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (!own.current || own.current !== editor.current) return
          const id = chat.send(undefined, false, text.trim())
          if (id) {
            sent(id)
            set('')
          }
        }}
      >
        <input
          aria-label={'AI 调整' + provider.draft!.label}
          placeholder={'用 AI 调整' + provider.draft!.label}
          maxLength={500}
          value={text}
          onChange={(event) => set(event.target.value)}
        />
        <button
          type="submit"
          className="outline"
          disabled={!text.trim() || chat.inFlight || chat.isArchived}
          title="只发送本条指令和当前参数。更改草稿前需确认。"
        >
          <Sparkles />
          试调
        </button>
      </form>
      {request && (
        <small role="status">
          {reply?.reply ?? (chat.inFlight ? '正在核对草稿…' : '未收到完整回执，请检查当前草稿。')}
        </small>
      )}
    </div>
  )
}
