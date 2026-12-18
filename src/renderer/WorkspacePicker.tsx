import { useEffect, useState, useRef, type ReactNode } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Plus,
  Check,
  X,
  Search,
  MessageSquare,
  Ellipsis,
  History,
  Settings,
} from 'lucide-react'
import type { DesktopState, Destination } from '../desktop/bridge.ts'
import { nameOf, scope } from './workspace.ts'
import { useOverlay } from './ui/motion.ts'

export function useSection(key: string) {
  const [closed, set] = useState(() => localStorage.getItem(key) === 'closed')
  function change(v: boolean) {
    localStorage.setItem(key, v ? 'closed' : 'open')
    set(v)
  }
  return { closed, change }
}
export function SectionTitle({
  label,
  count,
  id,
  section,
  children,
}: {
  label: string
  count: number
  id: string
  section: ReturnType<typeof useSection>
  children?: ReactNode
}) {
  return (
    <div className="line workspaceBar">
      <button
        className="foldTitle grow"
        aria-label={label + '列表'}
        aria-expanded={!section.closed}
        aria-controls={id}
        onClick={() => section.change(!section.closed)}
      >
        {label}
        <small>{count}</small>
        <span className="grow" />
        {section.closed ? <ChevronRight /> : <ChevronDown />}
      </button>
      {children}
    </div>
  )
}
export function WorkspaceMenu({
  records,
  instructions,
}: {
  records: () => void
  instructions?: () => void
}) {
  const menu = useOverlay<true>(),
    root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu.active) return
    function close(e: Event) {
      if (!root.current?.contains(e.target as Node)) menu.show(null)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
    }
  }, [menu.active, menu.show])
  return (
    <div
      className="where"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape') menu.show(null)
      }}
    >
      <button
        className="icon"
        aria-label="当前工作区操作"
        onClick={() => menu.show(menu.active ? null : true)}
      >
        <Ellipsis />
      </button>
      {menu.value && (
        <div {...menu.props} className="popup picker" role="group" aria-label="当前工作区操作">
          <button
            onClick={() => {
              menu.show(null)
              records()
            }}
          >
            <History />
            当前工作区记录
          </button>
          {instructions && (
            <button
              onClick={() => {
                menu.show(null)
                instructions()
              }}
            >
              <Settings />
              工作区指令
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function WorkspacePicker({
  state,
  busy,
  choose,
  children,
  request,
}: {
  state: DesktopState
  busy: boolean
  choose: (dest: Destination) => void
  children?: ReactNode
  request: number
}) {
  const section = useSection('taichu.spaces')
  const [q, set] = useState(''),
    [name, add] = useState<string>()
  const search = useRef<HTMLInputElement>(null),
    create = useRef<HTMLInputElement>(null)
  const key = scope(state.snapshot)
  const other = state.recent.filter((x) => scope(x) !== key)
  const matches = other.filter((x) => x.directory.toLowerCase().includes(q.trim().toLowerCase()))
  const issue =
    name === undefined || !name.trim()
      ? ''
      : /[\\/:\x00-\x1f]/.test(name) || name.trim().startsWith('.')
        ? '请使用有效的目录名'
        : state.recent.some((x) => nameOf(x) === name.trim())
          ? '已有同名工作区'
          : ''
  useEffect(() => {
    set('')
    add(undefined)
  }, [key])
  useEffect(() => {
    if (request) {
      section.change(false)
      add(undefined)
      requestAnimationFrame(() => search.current?.focus())
    }
  }, [request])
  useEffect(() => {
    if (name !== undefined) create.current?.focus()
  }, [name !== undefined, section.closed])
  function cancel() {
    add(undefined)
    requestAnimationFrame(() => search.current?.focus())
  }
  return (
    <>
      <SectionTitle label="工作区" count={state.recent.length} id="workspaceList" section={section}>
        <button
          className="icon"
          disabled={busy}
          title="打开本地工作区"
          aria-label="打开工作区"
          onClick={() => choose('open')}
        >
          <FolderOpen />
        </button>
        <button
          className="icon"
          disabled={busy}
          title="新建工作区"
          aria-label="新建或打开工作区"
          onClick={() => {
            section.change(false)
            add(q.trim())
          }}
        >
          <Plus />
        </button>
      </SectionTitle>
      <div className="workspaceList" id="workspaceList" hidden={section.closed}>
        {name === undefined ? (
          <label className="search">
            <Search />
            <input
              aria-label="搜索工作区"
              placeholder="搜索工作区"
              ref={search}
              value={q}
              onChange={(e) => set(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Escape') set('')
                if (e.key === 'Enter' && matches[0]) choose(matches[0])
              }}
            />
          </label>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!issue && name.trim()) choose({ newName: name.trim() })
            }}
          >
            <div className="line">
              <input
                ref={create}
                aria-label="工作区名称"
                maxLength={60}
                placeholder="工作区名称"
                value={name}
                onChange={(e) => add(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing) cancel()
                }}
              />
              <button
                className="icon"
                aria-label="创建并切换"
                disabled={busy || !!issue || !name.trim()}
              >
                <Check />
              </button>
              <button type="button" className="icon" aria-label="取消创建" onClick={cancel}>
                <X />
              </button>
            </div>
            <small>{issue || '保存到 ~/Taichu/Workspaces'}</small>
            <button
              type="button"
              className="folderChoice"
              disabled={busy}
              aria-label="新建工作区…"
              onClick={() => choose('create')}
            >
              <FolderPlus />
              另选目录新建…
            </button>
          </form>
        )}
        <div className="workspaceChoices">
          {!q && children}
          {matches.map((x) => (
            <button key={scope(x)} title={x.directory} disabled={busy} onClick={() => choose(x)}>
              <Folder />
              <span className="cut">{nameOf(x)}</span>
            </button>
          ))}
          {!matches.length && q && <small>没有匹配的工作区</small>}
          {state.snapshot && !state.temporary && !q && (
            <button disabled={busy} onClick={() => choose('temporary')}>
              <MessageSquare />
              临时对话
            </button>
          )}
        </div>
      </div>
    </>
  )
}
