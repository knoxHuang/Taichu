import { useOverlay } from './ui/motion.ts'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Folder,
  FolderOpen,
  FolderPlus,
  History,
  Search,
  Ellipsis,
  Plus,
  Settings,
  MessageSquare,
} from 'lucide-react'
import type { DesktopState, Destination } from '../desktop/bridge.ts'
import { nameOf, scope } from './workspace.ts'

export type PickerPosition = 'home' | 'header' | 'switch' | 'add' | 'manage'
type Props = {
  state: DesktopState
  busy: boolean
  choose: (target: Destination) => void
  records: () => void
  instructions: () => void
  compact?: boolean
  position: PickerPosition
}

export function WorkspacePicker({
  compact,
  state,
  busy,
  choose,
  records,
  instructions,
  position,
}: Props) {
  const s = state.snapshot
  const [filter, setFilter] = useState('')
  const popup = useOverlay<true>()
  const open = !!popup.active
  const toggle = popup.show
  const root = useRef<HTMLDivElement>(null)
  const combined = position === 'home' || position === 'header'
  const label =
    position === 'switch'
      ? '切换工作区'
      : position === 'add'
        ? '新建或打开工作区'
        : position === 'manage'
          ? '当前工作区操作'
          : '工作区选择'
  useEffect(() => {
    if (!open) return
    function close(event: Event) {
      if (!root.current?.contains(event.target as Node)) toggle(null)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        toggle(null)
        root.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open, toggle])
  function run(action: () => void) {
    toggle(null)
    action()
  }
  const recent = popup.value ? state.recent.filter((w) => scope(w) !== scope(s)) : []
  const matches = recent.filter((w) =>
    w.directory.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <div className="where" ref={root}>
      <button
        className={combined ? 'workspace' : position === 'switch' ? 'switchWorkspace' : 'icon'}
        title={combined ? s?.directory : label}
        aria-label={combined ? undefined : label}
        disabled={busy && position !== 'manage'}
        aria-expanded={open}
        onClick={() => {
          setFilter('')
          toggle(open ? null : true)
        }}
      >
        {combined ? (
          <>
            {position !== 'header' && <Folder />}
            <span className="cut">
              {state.temporary ? '临时对话' : s ? nameOf(s) : '选择工作区'}
            </span>
            <ChevronDown />
          </>
        ) : position === 'switch' ? (
          compact ? (
            <Folder />
          ) : (
            '切换'
          )
        ) : position === 'add' ? (
          <Plus />
        ) : (
          <Ellipsis />
        )}
      </button>
      {popup.value && (
        <div {...popup.props} className="popup picker" role="group" aria-label={label}>
          {(combined || position === 'switch') && (
            <>
              {recent.length > 0 && (
                <label className="line">
                  <Search />
                  <input
                    autoFocus
                    placeholder="搜索工作区"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </label>
              )}
              {recent.length > 0 ? (
                <>
                  <small>其他工作区</small>
                  {!matches.length && <small>没有匹配的工作区</small>}
                  {matches.map((w) => (
                    <button key={scope(w)} title={w.directory} onClick={() => run(() => choose(w))}>
                      <Folder />
                      <span className="cut">{nameOf(w)}</span>
                    </button>
                  ))}
                </>
              ) : (
                position === 'switch' && <small>暂无其他工作区</small>
              )}
              {s && !state.temporary && (
                <button onClick={() => run(() => choose('temporary'))}>
                  <MessageSquare />
                  临时对话
                </button>
              )}
            </>
          )}
          {(position === 'manage' || combined) && s && (
            <>
              <button onClick={() => run(records)}>
                <History />
                当前工作区记录
              </button>
              {!state.temporary && (
                <button onClick={() => run(instructions)}>
                  <Settings />
                  工作区指令
                </button>
              )}
            </>
          )}
          {(position === 'add' || combined) && (
            <>
              {combined && (!!s || recent.length > 0) && <hr />}
              <button onClick={() => run(() => choose('create'))}>
                <FolderPlus />
                新建工作区…
              </button>
              <button aria-label="打开工作区" onClick={() => run(() => choose('open'))}>
                <FolderOpen />
                打开本地工作区…
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
