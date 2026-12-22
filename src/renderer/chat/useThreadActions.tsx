import { Pencil, Pin } from 'lucide-react'
import { useState } from 'react'
import type { ArchiveEntry, ArchiveGroup, Workspace } from '../../desktop/bridge.ts'
import type { Snapshot, ThreadChange } from '../../shared/protocol.ts'
import { scope } from '../workspace.ts'
import type { Chat } from './useChat.ts'

export type ThreadModal = '会话选项' | '重命名会话' | '删除会话' | '放弃草稿'
type Thread = Chat['threads'][number]
type Owner = Pick<Snapshot, 'directory' | 'workspaceId' | 'epoch'>
type Props = {
  chat: Chat
  owner?: Owner
  busy: boolean
  modal: string | null
  show: (name: ThreadModal | null) => void
  run: (task: () => Promise<void>) => Promise<void>
  warn: (message: string) => void
  openChat: (id: string) => void
}

export function useThreadActions({ chat, owner, busy, modal, show, run, warn, openChat }: Props) {
  const [editing, setEditing] = useState<Required<Thread>>()
  const [deletion, setDeletion] = useState<{
    title: string
    target: Workspace
    request: ThreadChange
  }>()

  function apply(target: Workspace, request: ThreadChange) {
    void run(async () => {
      const result = await window.taichu.changeThread(target, request)
      if (result.error) return warn(result.error)
      const { action, thread } = request
      if (action === 'delete') {
        chat.forget(thread, scope(target))
        show(null)
      } else if (action === 'restore') {
        chat.select(thread, scope(target))
      } else if (action === 'archive') {
        if (chat.thread === thread) chat.resetThread()
      } else show(null)
    })
  }

  function change(
    { id, title, last }: Pick<Thread, 'id' | 'title' | 'last'>,
    action: ThreadChange['action'],
    source = owner,
    expectedArchivedAt?: string | null,
  ) {
    if (busy) return
    if (!last) {
      openChat(id)
      show('放弃草稿')
      return
    }
    if (!source) return
    const request: ThreadChange = {
      op: 'thread',
      thread: id,
      workspaceId: source.workspaceId,
      epoch: source.epoch,
      last,
      expectedArchivedAt,
      action,
      archived: action === 'delete' || action === 'restore',
      ...(action === 'rename' ? { title } : {}),
    }
    const target = { directory: source.directory, workspaceId: source.workspaceId }
    // An archive entry can belong to a different workspace. Keep its original binding.
    if (action === 'delete') {
      setDeletion({ title, request, target })
      show('删除会话')
    } else apply(target, request)
  }

  function dialog() {
    if (modal === '会话选项' && editing)
      return (
        <>
          <p className="cut">{editing.title}</p>
          <button className="result" onClick={() => show('重命名会话')}>
            <Pencil />
            重命名
          </button>
          <button
            className="result"
            onClick={() => change(editing, editing.pinned ? 'unpin' : 'pin')}
          >
            <Pin />
            {editing.pinned ? '取消置顶' : '置顶'}
          </button>
        </>
      )
    if (modal === '重命名会话' && editing)
      return (
        <form
          className="line"
          onSubmit={(e) => {
            e.preventDefault()
            change(editing, 'rename')
          }}
        >
          <input
            className="grow"
            aria-label="会话名称"
            value={editing.title}
            maxLength={120}
            onChange={(e) => setEditing({ ...editing, title: e.target.value })}
          />
          <button
            className="primary"
            disabled={busy || !editing.title.trim() || editing.title.length > 120}
          >
            保存名称
          </button>
        </form>
      )
    if (modal === '删除会话' && deletion)
      return (
        <>
          <pre>{deletion.title}</pre>
          <p>将永久删除本会话的全部消息和未发送的草稿。项目偏好、原始文件和其他会话不受影响。</p>
          <div className="line dialogActions">
            <button onClick={() => show(null)}>取消</button>
            <button
              className="danger outline"
              disabled={busy}
              onClick={() => apply(deletion.target, deletion.request)}
            >
              确认删除
            </button>
          </div>
        </>
      )
    if (modal === '放弃草稿')
      return (
        <>
          <p>放弃本次输入和文件引用？已保存的对话保持不变。</p>
          <div className="line dialogActions">
            <button onClick={() => show(null)}>继续编辑</button>
            <button
              className="danger outline"
              onClick={() => {
                chat.forget(chat.thread)
                show(null)
                warn('')
              }}
            >
              放弃草稿
            </button>
          </div>
        </>
      )
    return null
  }

  return {
    dialog: dialog(),
    options(thread: Required<Thread>) {
      setEditing(thread)
      show('会话选项')
    },
    archive: (thread: Thread) => change(thread, 'archive'),
    changeArchived: (group: ArchiveGroup, entry: ArchiveEntry, action: 'restore' | 'delete') =>
      change(entry, action, group, entry.at ?? null),
  }
}
