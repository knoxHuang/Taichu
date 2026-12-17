import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import {
  AtSign,
  Check,
  ChevronRight,
  CircleHelp,
  Cpu,
  FileText,
  Folder,
  Layers,
  Lightbulb,
  ListCollapse,
  Monitor,
  Puzzle,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
} from 'lucide-react'
import type { Snapshot } from '../../shared/protocol.ts'
import type { useOverlay } from '../ui/motion.ts'
import type { Chat } from './useChat.ts'
import {
  choicesFor,
  filterChoices,
  sections,
  shortcutAt,
  type Choice,
  type Section,
  type Trigger,
} from './shortcuts.ts'

export type Menu = 'choices' | 'models' | 'files' | 'context' | 'help'
const icons = {
  model: Cpu,
  plan: Lightbulb,
  compact: ListCollapse,
  new: SquarePen,
  context: Layers,
  settings: Settings,
  help: CircleHelp,
  files: FileText,
  discard: Trash2,
  manage: Puzzle,
  skill: Sparkles,
  workspace: Folder,
  canvas: Monitor,
  file: FileText,
  provider: Puzzle,
}
const signs = Object.keys(sections) as Section[]
const menuId = 'composer-shortcuts'

export function useShortcuts(
  chat: Chat,
  s: Snapshot | undefined,
  canChat: boolean,
  field: RefObject<HTMLTextAreaElement | null>,
  popup: ReturnType<typeof useOverlay<Menu>>,
  action: (choice: Choice) => void,
) {
  const [section, choose] = useState<Section>('+')
  const [query, filter] = useState('')
  const [index, highlight] = useState(0)
  const trigger = useRef<Trigger | undefined>(undefined)
  const search = useRef<HTMLInputElement>(null)
  const active = popup.active === 'choices'
  const rows =
    popup.value === 'choices' ? filterChoices(choicesFor(section, chat, s, canChat), query) : []
  const current =
    rows[index] && !rows[index].disabled ? index : rows.findIndex((row) => !row.disabled)
  const selected = current < 0 ? undefined : menuId + '-' + current

  function open(sign: Section, token?: Trigger) {
    trigger.current = token
    choose(sign)
    filter(token?.query ?? '')
    highlight(0)
    popup.show('choices')
  }
  function update(el: HTMLTextAreaElement) {
    const t =
      el.selectionStart === el.selectionEnd ? shortcutAt(el.value, el.selectionStart) : undefined
    if (t) open(t.section, t)
    else if (active) popup.show(null)
  }
  function restore(at: number) {
    requestAnimationFrame(() => {
      const el = field.current
      if (!el || document.querySelector('dialog[open]')) return
      el.focus({ preventScroll: true })
      el.setSelectionRange(at, at)
    })
  }
  function select(row: Choice) {
    if (row.disabled) return
    const token = trigger.current
    const { text, picks } = chat.input
    const at = token?.start ?? field.current?.selectionStart ?? text.length
    const next = token ? text.slice(0, at) + text.slice(token.end) : text
    popup.show(null)
    if (row.pick || row.action === 'compact') {
      const pick = row.pick ?? {
        item: '/compact',
        label: '/compact',
        description: '发送后总结最近上下文，原消息保留',
      }
      chat.setPicks(next, [...picks, pick])
      restore(at)
    } else if (row.action === 'plan') {
      chat.togglePlan(next)
      restore(at)
    } else {
      if (token) chat.edit(next)
      action(row)
    }
  }
  function key(e: KeyboardEvent) {
    if (!active || e.nativeEvent.isComposing || e.keyCode === 229) return false
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      popup.show(null)
      field.current?.focus({ preventScroll: true })
      return true
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      for (let k = 1; k <= rows.length; k++) {
        const i = (current + step * k + rows.length) % rows.length
        if (rows[i] && !rows[i].disabled) {
          highlight(i)
          break
        }
      }
      return true
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      if (current < 0 && e.key === 'Tab') return false
      e.preventDefault()
      if (current >= 0 && !e.repeat && rows[current]) select(rows[current])
      else if (current < 0) popup.show(null)
      return true
    }
    return false
  }
  useLayoutEffect(() => {
    if (active && !trigger.current) search.current?.focus({ preventScroll: true })
  }, [active, section])
  useLayoutEffect(() => {
    if (active && selected) document.getElementById(selected)?.scrollIntoView({ block: 'nearest' })
  }, [active, selected, query, section])
  useLayoutEffect(() => {
    if (active && section === '$' && s?.shortcuts)
      void window.taichu.extension({ op: 'refreshSkills', workspaceId: s.workspaceId })
  }, [section, active, s?.workspaceId])
  const typed = !!trigger.current
  const menu = popup.value === 'choices' && (
    <div
      {...popup.props}
      className="popup shortcutMenu"
      role="group"
      aria-label={sections[section] + '菜单'}
    >
      <div className="shortcutTabs">
        {signs.map((sign) => (
          <button
            key={sign}
            type="button"
            tabIndex={-1}
            aria-label={sections[sign] + '列表'}
            aria-pressed={section === sign}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (trigger.current && field.current) {
                const { start, end } = trigger.current
                chat.edit(chat.input.text.slice(0, start) + sign + chat.input.text.slice(end))
                open(sign, { start, end: start + 1, query: '', section: sign })
                restore(start + 1)
              } else open(sign)
            }}
          >
            <b>{sign}</b>
            {sections[sign]}
          </button>
        ))}
      </div>
      {!typed && (
        <label className="shortcutSearch">
          <Search />
          <input
            ref={search}
            aria-label="搜索快捷项"
            aria-controls={menuId}
            aria-activedescendant={selected}
            value={query}
            placeholder={'搜索' + sections[section] + '…'}
            onKeyDown={key}
            onChange={(e) => {
              filter(e.currentTarget.value)
              highlight(0)
            }}
          />
        </label>
      )}
      <div
        className="shortcutRows"
        data-section={section}
        key={section}
        id={menuId}
        role={section === '+' ? 'group' : 'listbox'}
        aria-label={sections[section]}
      >
        {rows.map((row, i) => {
          const Icon = icons[row.icon]
          return (
            <button
              type="button"
              key={row.title + i}
              id={menuId + '-' + i}
              tabIndex={-1}
              role={section === '+' ? undefined : 'option'}
              aria-selected={section === '+' ? undefined : i === current}
              aria-pressed={row.action === 'plan' ? !!row.selected : undefined}
              data-current={i === current}
              disabled={!!row.disabled}
              title={row.disabled ?? row.keywords ?? row.description}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => {
                if (!row.disabled) highlight(i)
              }}
              onClick={() => select(row)}
            >
              <Icon />
              <span className="shortcutCopy">
                <span className="cut">{row.title}</span>
                {section !== '+' && (
                  <small className="cut">{row.disabled ?? row.description}</small>
                )}
              </span>
              {section === '+' && row.description && (
                <small>{row.disabled ?? row.description}</small>
              )}
              {row.selected ? <Check /> : row.action === 'files' ? <ChevronRight /> : null}
            </button>
          )
        })}
        {!rows.length && (
          <div className="noShortcut" role="status">
            {section === '@' ? <AtSign /> : <CircleHelp />}
            {!s && section === '@'
              ? '打开工作区后可引用项目内容'
              : !s && section === '$'
                ? '打开工作区后可选择技能'
                : '没有匹配的' + sections[section]}
          </div>
        )}
      </div>
      <div className="shortcutHint">
        <span className="cut">
          {section === '/'
            ? (s?.agent?.name ?? '工作台')
            : section === '$'
              ? 'Agent Skills · 本轮'
              : section === '@'
                ? '当前工作区'
                : '快捷输入'}
        </span>
        <div className="grow" />
        <kbd>↑↓</kbd>选择<kbd>↵</kbd>确认<kbd>Esc</kbd>关闭
      </div>
    </div>
  )
  return { open, update, key, menu, active, selected, menuId, typed, trigger }
}
