import { useEffect, useId, useState, useRef, type ReactNode } from 'react'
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
  temporaryLabel,
  temporary,
  busy,
}: {
  records: () => void
  instructions?: () => void
  temporaryLabel: string
  temporary: () => void
  busy: boolean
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
          <hr />
          <button
            disabled={busy}
            onClick={() => {
              menu.show(null)
              temporary()
            }}
          >
            <MessageSquare />
            {temporaryLabel}
          </button>
        </div>
      )}
    </div>
  )
}

type PickerProps = {
  state: DesktopState
  busy: boolean
  choose: (dest: Destination) => void
}

function CreateWorkspace({ state, busy, choose, cancel }: PickerProps & { cancel: () => void }) {
  const [name, setName] = useState('')
  const issue = !name.trim()
    ? ''
    : /[\\/:\x00-\x1f]/.test(name) || name.trim().startsWith('.')
      ? '请使用有效的目录名'
      : state.recent.some((x) => nameOf(x) === name.trim())
        ? '已有同名工作区'
        : ''
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !issue && name.trim()) choose({ newName: name.trim() })
      }}
    >
      <div className="line">
        <input
          autoFocus
          aria-label="工作区名称"
          maxLength={60}
          placeholder="工作区名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              cancel()
            }
          }}
        />
        <button className="icon" aria-label="创建并切换" disabled={busy || !!issue || !name.trim()}>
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
  )
}

export function WorkspacePicker({
  state,
  archive,
  busy,
  choose,
  children,
}: PickerProps & { archive?: ReactNode; children?: ReactNode }) {
  const section = useSection('taichu.spaces')
  const [creating, setCreating] = useState(false)
  const newSpace = useRef<HTMLButtonElement>(null)
  const key = scope(state.snapshot)
  const other = state.recent.filter((x) => scope(x) !== key)
  useEffect(() => setCreating(false), [key])
  function cancel() {
    setCreating(false)
    newSpace.current?.focus()
  }
  return (
    <>
      <SectionTitle label="工作区" count={state.recent.length} id="workspaceList" section={section}>
        {archive}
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
          ref={newSpace}
          title="新建工作区"
          aria-label="新建或打开工作区"
          onClick={() => {
            section.change(false)
            setCreating(true)
          }}
        >
          <Plus />
        </button>
      </SectionTitle>
      <div className="workspaceList" id="workspaceList" hidden={section.closed}>
        {creating && <CreateWorkspace state={state} busy={busy} choose={choose} cancel={cancel} />}
        {children}
        <div className="workspaceChoices">
          {other.map((x) => (
            <button key={scope(x)} title={x.directory} disabled={busy} onClick={() => choose(x)}>
              <Folder />
              <span className="cut">{nameOf(x)}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

export function WorkspaceSwitcher({
  state,
  busy,
  choose,
  compact,
}: PickerProps & { compact: boolean }) {
  const id = useId()
  const popup = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const current = state.temporary ? undefined : state.snapshot
  function select(dest: Destination) {
    popup.current?.hidePopover()
    if (dest === 'temporary' && !current) return
    if (typeof dest === 'object' && 'directory' in dest && scope(dest) === scope(current)) return
    choose(dest)
  }
  return (
    <div className="where">
      <button
        className={compact ? 'icon' : 'workspace'}
        title={current?.directory ?? '选择工作区'}
        disabled={busy}
        aria-label={compact ? '切换工作区' : '选择工作区'}
        aria-description={current?.directory ?? '不使用工作区'}
        aria-expanded={open}
        popoverTarget={id}
      >
        <Folder />
        {!compact && (
          <>
            <span className="cut">{current ? nameOf(current) : '选择工作区'}</span>
            <ChevronDown />
          </>
        )}
      </button>
      <div
        id={id}
        ref={popup}
        popover="auto"
        role="group"
        aria-label="工作区选择"
        className={open ? 'popup picker spacePicker' : undefined}
        onToggle={(e) => setOpen(e.newState === 'open')}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.parentElement?.contains(e.relatedTarget))
            e.currentTarget.hidePopover()
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
          const rows = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>('input,button:enabled'),
          )
          const index = rows.indexOf(e.target as HTMLElement)
          e.preventDefault()
          rows[(index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus()
        }}
      >
        {open && <WorkspaceOptions state={state} busy={busy} choose={select} />}
      </div>
    </div>
  )
}

function WorkspaceOptions({ state, busy, choose }: PickerProps) {
  const [search, find] = useState('')
  const [creating, setCreating] = useState(false)
  const query = search.trim().toLowerCase()
  const matches = state.recent.filter((w) => w.directory.toLowerCase().includes(query))
  const names = new Set<string>()
  const duplicates = new Set<string>()
  for (const w of state.recent) {
    const name = nameOf(w)
    if (names.has(name)) duplicates.add(name)
    names.add(name)
  }
  if (creating)
    return (
      <CreateWorkspace
        state={state}
        busy={busy}
        choose={choose}
        cancel={() => setCreating(false)}
      />
    )
  const temporary = !state.snapshot || !!state.temporary
  return (
    <>
      <label className="line">
        <Search />
        <input
          autoFocus
          placeholder="搜索工作区"
          aria-label="搜索工作区"
          value={search}
          onChange={(e) => find(e.target.value)}
          onKeyDown={(e) => {
            if (busy || e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && matches.length) choose(matches[0])
          }}
        />
      </label>
      <hr />
      <div className="spaceResults">
        {matches.map((w) => {
          const name = nameOf(w)
          const selected = scope(w) === scope(state.snapshot)
          return (
            <button
              key={scope(w)}
              title={w.directory}
              aria-current={selected}
              disabled={busy}
              onClick={() => choose(w)}
            >
              <Folder />
              <span className="cut">{name}</span>
              {duplicates.has(name) && (
                <small className="cut">{w.directory.split('/').at(-2) || '/'}</small>
              )}
              {selected && <Check />}
            </button>
          )
        })}
        {!matches.length && <small>{query ? '无匹配工作区' : '暂无最近工作区'}</small>}
      </div>
      <hr />
      <button disabled={busy} onClick={() => setCreating(true)}>
        <Plus />
        新建工作区
      </button>
      <button disabled={busy} onClick={() => choose('open')}>
        <FolderOpen />
        打开工作区…
      </button>
      <hr />
      <button aria-current={temporary} disabled={busy} onClick={() => choose('temporary')}>
        <X />
        不使用工作区
        {temporary && <Check />}
      </button>
    </>
  )
}
