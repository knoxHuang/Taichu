import { Folder, MessageSquare, Puzzle, Layers, ArrowUpRight } from 'lucide-react'
import type { DesktopState, Workspace } from '../desktop/bridge.ts'
import type { Artifact } from '../shared/protocol.ts'

export function SearchDialog({
  search,
  find,
  state,
  threads,
  capabilities,
  items,
  choose,
  openChat,
  inspect,
}: {
  search: string
  find: (value: string) => void
  state: DesktopState
  threads: { id: string; title: string }[]
  capabilities: { title: string; activate: () => void }[]
  items: Artifact[]
  choose: (w: Workspace) => void
  openChat: (id: string) => void
  inspect: (id: string) => void
}) {
  const s = state.snapshot
  const query = search.trim().toLowerCase()
  const matches = query
    ? new Set(
        s?.turns
          ?.filter(
            (t) => t.reply.toLowerCase().includes(query) || t.text.toLowerCase().includes(query),
          )
          .map((t) => t.thread),
      )
    : undefined
  const results = [
    ...state.recent.map((w) => ({
      icon: Folder,
      title: w.directory,
      activate: () => choose(w),
    })),
    ...threads.map(({ id, title }) => ({
      icon: MessageSquare,
      title,
      activate: () => openChat(id),
      thread: id,
    })),
    ...capabilities.map((entry) => ({ icon: Puzzle, ...entry })),
    ...items.map((a) => ({
      icon: Layers,
      title: a.id + '.' + a.kind,
      activate: () => inspect(a.id),
    })),
  ].filter(
    (row) =>
      row.title.toLowerCase().includes(query) ||
      ('thread' in row && typeof row.thread === 'string' && matches?.has(row.thread)),
  )
  return (
    <>
      <input
        autoFocus
        placeholder="搜索工作区、对话、草稿、素材或能力"
        aria-label="搜索工作区、对话、草稿、素材或能力"
        value={search}
        onChange={(e) => find(e.target.value)}
      />
      <div className="searchResults" key={query}>
        {results.map((r, i) => (
          <button key={i} className="result" title={r.title} onClick={r.activate}>
            <r.icon />
            <span className="cut">{r.title}</span>
            <ArrowUpRight />
          </button>
        ))}
        {!results.length && <p>无匹配内容</p>}
      </div>
    </>
  )
}
