import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Folder, MessageSquare, Puzzle, Layers, Search, X } from 'lucide-react'
import type { DesktopState, Workspace } from '../desktop/bridge.ts'
import type { Artifact } from '../shared/protocol.ts'
import { nameOf } from './workspace.ts'

type Result = { title: string; path?: string; activate: () => void }

export function SidebarSearch({
  input,
  close,
  state,
  threads,
  capabilities,
  items,
  choose,
  openChat,
  inspect,
}: {
  input: Ref<HTMLInputElement>
  close: () => void
  state: DesktopState
  threads: { id: string; title: string }[]
  capabilities: Result[]
  items: Artifact[]
  choose: (w: Workspace) => void
  openChat: (id: string) => void
  inspect: (id: string) => void
}) {
  const [search, find] = useState('')
  const [index, select] = useState(0)
  const active = useRef<HTMLButtonElement>(null)
  const query = search.trim().toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(query)
  const messages = query
    ? new Set(
        state.snapshot?.turns
          ?.filter((t) => matches(t.reply) || matches(t.text))
          .map((t) => t.thread),
      )
    : undefined
  const groups: { label: string; icon: typeof Folder; rows: Result[] }[] = [
    {
      label: '能力',
      icon: Puzzle,
      rows: capabilities.filter((p) => matches(p.title)),
    },
    {
      label: '工作区',
      icon: Folder,
      rows: state.recent
        .filter((w) => matches(w.directory))
        .map((w) => ({
          title: nameOf(w),
          path: w.directory,
          activate: () => choose(w),
        })),
    },
    {
      label: '对话',
      icon: MessageSquare,
      rows: threads
        .filter((t) => matches(t.title) || messages?.has(t.id))
        .map((t) => ({
          title: t.title,
          activate: () => openChat(t.id),
        })),
    },
    {
      label: '素材',
      icon: Layers,
      rows: items
        .map((a) => ({
          title: a.id + '.' + a.kind,
          activate: () => inspect(a.id),
        }))
        .filter((a) => matches(a.title)),
    },
  ].filter((g) => g.rows.length)
  const results = groups.flatMap((g) => g.rows)
  const selected = Math.min(index, results.length - 1)
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, query])
  let position = 0
  return (
    <>
      <div className="search sidebarField">
        <Search />
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-label="侧栏搜索"
          aria-expanded="true"
          aria-controls="searchResults"
          aria-activedescendant={selected >= 0 ? 'result-' + selected : undefined}
          placeholder="搜索全部"
          value={search}
          onChange={(e) => {
            find(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || selected < 0) return
            if (e.key === 'Enter') results[selected].activate()
            else if (e.key === 'ArrowDown') select((selected + 1) % results.length)
            else if (e.key === 'ArrowUp') select((selected + results.length - 1) % results.length)
            else return
            e.preventDefault()
          }}
        />
        <button className="icon" aria-label="退出搜索" title="退出搜索 Esc" onClick={close}>
          <X />
        </button>
      </div>
      <div
        className="searchResults"
        id="searchResults"
        role="listbox"
        aria-label="搜索结果"
        key={query}
      >
        {groups.map(({ label, icon: Icon, rows }) => (
          <div role="group" aria-label={label} key={label}>
            <div className="line workspaceBar">
              {label}
              <small>{rows.length}</small>
            </div>
            {rows.map((row) => {
              const i = position++
              return (
                <button
                  role="option"
                  id={'result-' + i}
                  key={i}
                  ref={selected === i ? active : undefined}
                  aria-selected={selected === i}
                  tabIndex={-1}
                  className="result"
                  title={row.path ?? row.title}
                  onClick={row.activate}
                >
                  <Icon />
                  <span className="cut">{row.title}</span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
      {!results.length && <small role="status">{query ? '无匹配内容' : '暂无可搜索的内容'}</small>}
    </>
  )
}
