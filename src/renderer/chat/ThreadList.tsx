import { Archive, Ellipsis, MessageSquare, Pin, X } from 'lucide-react'
import { memo, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Chat } from './useChat.ts'
import type { useThreadActions } from './useThreadActions.tsx'

type Props = {
  chat: Chat
  busy: boolean
  online: boolean
  home: boolean
  collapsed: boolean
  open: (id: string) => void
  actions: Pick<ReturnType<typeof useThreadActions>, 'options' | 'archive'>
}

export function ThreadList({ chat, busy, online, home, collapsed, open, actions }: Props) {
  const active = useRef<HTMLButtonElement>(null)
  const current = chat.threads.find((t) => t.id === chat.thread)
  useLayoutEffect(() => {
    if (home && !collapsed) active.current?.scrollIntoView({ block: 'nearest' })
  }, [home, collapsed, chat.thread, current?.last, current?.pinned])

  // Rows depend on their own visible state. Event handlers must still use the latest workspace.
  const handlers = useRef({ open, actions })
  useLayoutEffect(() => {
    handlers.current = { open, actions }
  })
  return chat.threads.map((t) => (
    <ThreadRow
      key={t.id}
      {...t}
      handlers={handlers}
      active={t.id === chat.thread ? active : undefined}
      busy={busy}
      online={online}
      selected={t.id === chat.thread && home}
      responding={chat.responding(t.id)}
      unsent={chat.unsent(t.id)}
    />
  ))
}
const ThreadRow = memo(function ThreadRow({
  id,
  title,
  last,
  pinned,
  handlers,
  active,
  busy,
  online,
  selected,
  responding,
  unsent,
}: Chat['threads'][number] & {
  handlers: RefObject<Pick<Props, 'open' | 'actions'>>
  active?: RefObject<HTMLButtonElement | null>
  busy: boolean
  online: boolean
  selected: boolean
  responding: boolean
  unsent: boolean
}) {
  const archive = last ? '归档会话' : '放弃草稿'
  return (
    <div className="threadRow">
      <button
        disabled={busy}
        className="child"
        ref={active}
        aria-pressed={selected}
        onClick={() => handlers.current.open(id)}
        title={title}
      >
        {pinned && <Pin size={13} />}
        <span className="cut">{title}</span>
        {unsent && <small>{responding ? '回复中' : '草稿'}</small>}
      </button>
      {last && (
        <button
          className="icon"
          title="会话选项"
          aria-label={'会话选项 ' + title}
          disabled={busy || responding}
          onClick={() => handlers.current.actions.options({ id, title, last, pinned })}
        >
          <Ellipsis />
        </button>
      )}
      <button
        className="icon"
        title={archive}
        aria-label={archive + ' ' + title}
        disabled={busy || responding || (!!last && !online)}
        onClick={() => handlers.current.actions.archive({ id, title, last, pinned })}
      >
        {last ? <Archive /> : <X />}
      </button>
    </div>
  )
})

export function ThreadPicker({ chat, busy, open }: Pick<Props, 'busy' | 'open' | 'chat'>) {
  return (
    <div className="threadPicker">
      <button className="icon" title="查看对话" aria-label="查看对话" popoverTarget="quickThreads">
        <MessageSquare />
      </button>
      <div className="popup" id="quickThreads" popover="auto" aria-label="对话与草稿">
        <small>{chat.threads.length ? '对话与草稿' : '当前工作区暂无对话'}</small>
        {chat.threads.map((t) => (
          <button key={t.id} title={t.title} disabled={busy} onClick={() => open(t.id)}>
            <span className="cut">{t.title}</span>
            {chat.unsent(t.id) && <small>{chat.responding(t.id) ? '回复中' : '草稿'}</small>}
          </button>
        ))}
      </div>
    </div>
  )
}
