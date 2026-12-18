import { ContextButton, contextWindow, ContextSummary } from './ContextWindow.tsx'
import { ContextInfo, turnInfo } from './TurnInfo.tsx'
import { compactPick, compactReason } from './shortcuts.ts'
import { useShortcuts, type Menu } from './ShortcutMenu.tsx'
import { useOverlay } from '../ui/motion.ts'
import { ApprovalMenu } from '../ui/ApprovalMenu.tsx'
import { useInputHistory } from '../ui/useInputHistory.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DesktopState } from '../../desktop/bridge.ts'
import type { Provider } from '../../shared/protocol.ts'
import {
  ArrowUp,
  Bot,
  Search,
  Square,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Cpu,
  Lightbulb,
  Paperclip,
  Plus,
  Sparkles,
  AtSign,
  ListCollapse,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react'
import {
  compatible,
  agentNames,
  inferenceLabel,
  matchesModelQuery,
  modelSource,
  type ModelAction,
} from '../../shared/models.ts'
import { ModelIcon } from '../ui/Icons.tsx'
import type { Chat } from './useChat.ts'

type Props = {
  chat: Chat
  editor: boolean
  state: DesktopState
  busy: boolean
  manage: () => void
  onProvider: (p: Provider) => void
  models: (locate?: string) => void
  agents: () => void
  selectModel: (action: Extract<ModelAction, { op: 'use' }> | { op: 'check'; id: string }) => void
  newChat: () => void
  settings: () => void
  discard: () => void
}
export function Composer({
  chat,
  state,
  busy,
  editor,
  manage,
  onProvider,
  models,
  agents,
  selectModel,
  discard,
  newChat,
  settings,
}: Props) {
  const s = state.snapshot
  const current = state.models?.entries.find((m) => m.id === state.models?.active)
  const location = inferenceLabel(current, s?.agent?.remote)
  const { text, files: attachments, picks } = chat.input
  const browse = useInputHistory(text, chat.edit, chat.previousInputs)
  const canChat = !!s?.chatEnabled && state.online && !chat.isArchived
  const info = turnInfo(chat, s, canChat)
  const meter = contextWindow(chat, info, s, current && state.models?.contextWindow)
  const compactDisabled = compactReason(chat)
  const native = picks.some((p) => p.item === '/tools')
  const compact = picks.some((p) => p.item === '/compact')
  const popup = useOverlay<Menu>()
  const { active: menu, show: setMenu } = popup
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const shortcuts = useShortcuts(chat, s, canChat, field, popup, (row) => {
    if (row.provider) return onProvider(row.provider)
    switch (row.action) {
      case 'new':
        return newChat()
      case 'manage':
        return manage()
      case 'model':
        return s ? setMenu('models') : models()
      case 'settings':
        return settings()
      case 'discard':
        return discard()
      case 'context':
      case 'help':
      case 'files':
        return setMenu(row.action)
    }
  })
  const canSend =
    canChat &&
    info.mode !== 'blocked' &&
    !busy &&
    !chat.pending?.stopping &&
    !shortcuts.active &&
    (!!text.trim() || compact)
  const wasPending = useRef(false)
  useLayoutEffect(() => {
    // Don't steal focus from a dialog, a selection or another control.
    if (
      (wasPending.current || chat.input.retry || chat.pending) &&
      (document.activeElement === document.body ||
        root.current?.contains(document.activeElement)) &&
      !document.querySelector('dialog[open]') &&
      window.getSelection()?.isCollapsed
    )
      field.current?.focus({ preventScroll: true })
    wasPending.current = !!chat.pending
  }, [chat.pending, chat.input.retry])
  function run(action: () => void) {
    setMenu(null)
    action()
  }
  useEffect(() => {
    function outside(e: Event) {
      if (!menu) return
      const target = e.target as HTMLElement
      if (!root.current?.contains(target) || !target.closest('.popup,[aria-expanded]'))
        setMenu(null)
    }
    function keys(e: KeyboardEvent) {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if (
        menu &&
        menu !== 'choices' &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        root.current?.querySelector('.popup')?.contains(e.target as Node)
      ) {
        e.preventDefault()
        const options = Array.from(
          root.current.querySelectorAll<HTMLButtonElement>('.popup button:enabled'),
        )
        const i = options.indexOf(e.target as HTMLButtonElement)
        const next = e.key === 'ArrowDown' ? i + 1 : i < 0 ? options.length - 1 : i - 1
        options[(next + options.length) % options.length]?.focus()
      }
      if (e.key === 'Escape' && menu) {
        e.preventDefault()
        setMenu(null)
        field.current?.focus()
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'u' && !busy) {
        e.preventDefault()
        setMenu(null)
        files.current?.click()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    window.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', keys)
    }
  }, [menu, busy, setMenu])
  function add(input: HTMLInputElement) {
    if (!input.files?.length) return
    chat.add(Array.from(input.files))
    input.value = ''
    field.current?.focus()
  }
  const more = menu === 'choices' || menu === 'files'
  function remove(i: number) {
    chat.setPicks(
      text,
      picks.filter((_, index) => i !== index),
    )
    field.current?.focus()
  }
  return (
    <div className="entry" ref={root}>
      {(chat.queued.length > 0 || chat.held.length > 0) && (
        <div className="followUps" aria-label="后续消息">
          {chat.queued.map((job) => (
            <div className="line" key={job.id}>
              <small>{chat.steering === job.id ? '引导中' : '等待发送'}</small>
              <span className="cut grow" title={job.text}>
                {job.text}
              </span>
              {chat.steering !== job.id && (
                <button onClick={() => chat.withdraw(job.id)}>取回</button>
              )}
            </div>
          ))}
          {chat.held.map((item, i) => (
            <div className="line" key={i}>
              <small title={item.error}>未发送</small>
              <span className="cut grow" title={item.text}>
                {item.text}
              </span>
              <button title="与当前草稿交换" onClick={() => chat.restore(i)}>
                恢复草稿
              </button>
            </div>
          ))}
        </div>
      )}
      {chat.turns.length > 0 &&
        info.history &&
        !chat.pending &&
        s?.agent &&
        location !== '本机推理' && (
          <small className="historyNotice">
            {current ? modelSource(current) : s.agent.model} ·{' '}
            {location === '上游未知' ? '本机接口可能转发至云端' : location} ·{' '}
            {chat.history.recent.length ? '发送时可能带入本对话的近期内容' : '上轮过长，请补充要点'}
          </small>
        )}
      {canChat && info.mode === 'blocked' && (
        <small className="historyNotice">{info.details}</small>
      )}
      <ChatError chat={chat} online={canChat} models={models} agents={agents} />
      <div className="composeBlock">
        <div className="composer">
          {!!picks.length && (
            <div className="pickChips">
              {picks.map(({ item, label, description }, i) => {
                const sign = label[0]
                const Icon =
                  item === '/tools'
                    ? Cpu
                    : sign === '$'
                      ? Sparkles
                      : sign === '/'
                        ? ListCollapse
                        : AtSign
                return (
                  <button
                    key={item}
                    className="pickChip"
                    data-sign={sign}
                    title={
                      label + ' · ' + description + (sign === '$' ? ' · 发送时提供技能正文' : '')
                    }
                    aria-label={'移除 ' + label}
                    disabled={busy}
                    onClick={() => remove(i)}
                  >
                    <Icon />
                    <span className="cut">{label}</span>
                    <X />
                  </button>
                )
              })}
            </div>
          )}
          {attachments.length > 0 && (
            <div className="references">
              <div className="refs">
                {attachments.map((file, index) => (
                  <button
                    key={index}
                    title={'移除 ' + file.name}
                    disabled={busy}
                    onClick={() =>
                      chat.edit(
                        text,
                        attachments.filter((_, i) => i !== index),
                      )
                    }
                  >
                    <Paperclip />
                    <span className="cut">{file.name}</span>
                    <X />
                  </button>
                ))}
              </div>
              <small>文件内容会发送给当前模型服务。记录保留文件名和回复。</small>
            </div>
          )}
          <textarea
            rows={1}
            aria-label="对话消息"
            aria-autocomplete="list"
            aria-controls={shortcuts.active ? shortcuts.menuId : undefined}
            aria-activedescendant={
              shortcuts.active && shortcuts.typed ? shortcuts.selected : undefined
            }
            aria-description="空输入框按 ↑ ↓ 浏览输入历史。/ 命令，$ 技能，@ 引用，+ 添加"
            value={text}
            ref={field}
            maxLength={4000}
            placeholder={
              native
                ? '描述本轮任务，按当前批准策略处理…'
                : compact
                  ? '可补充摘要重点，发送后压缩对话…'
                  : chat.pending
                    ? chat.pending.stopping
                      ? '正在停止…'
                      : '继续输入，回车引导 · ⌥ 回车排队'
                    : canChat
                      ? editor
                        ? '继续讨论这幅作品…'
                        : '给太初发送消息…'
                      : '先写下想法，连接模型后发送…'
            }
            readOnly={busy}
            onChange={(e) => {
              chat.edit(e.target.value)
              if (!(e.nativeEvent as InputEvent).isComposing) shortcuts.update(e.currentTarget)
            }}
            onCompositionEnd={(e) => shortcuts.update(e.currentTarget)}
            onSelect={(e) => {
              if (
                shortcuts.active &&
                shortcuts.trigger.current &&
                e.currentTarget.selectionStart !== shortcuts.trigger.current.end
              )
                setMenu(null)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229 || shortcuts.key(e)) return
              if (menu && menu !== 'choices' && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
                e.preventDefault()
                root.current?.querySelector<HTMLButtonElement>('.popup button:enabled')?.focus()
                return
              }
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') return browse(e)
              if (
                !busy &&
                !e.repeat &&
                e.key === 'Backspace' &&
                picks.length &&
                !e.currentTarget.selectionStart &&
                !e.currentTarget.selectionEnd
              ) {
                e.preventDefault()
                remove(picks.length - 1)
                return
              }
              if (e.key === 'Escape' && chat.pending && !menu && !e.repeat) {
                e.preventDefault()
                void chat.stop()
                return
              }
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault()
              if (e.key === 'Enter' && !e.shiftKey && canChat) {
                e.preventDefault()
                if (canSend && !e.repeat) chat.send(undefined, e.altKey)
              }
            }}
          />
          <div className="line controls">
            <button
              className="icon"
              title="添加 · / 命令 · $ 技能 · @ 引用"
              aria-label="添加"
              disabled={busy}
              aria-expanded={more}
              onClick={() => (more ? setMenu(null) : shortcuts.open('+'))}
            >
              <Plus />
            </button>
            <ApprovalMenu rule={info.rule} details={info.details} onOpen={() => setMenu(null)} />
            {chat.input.plan && (
              <button
                aria-label="关闭计划模式"
                title="关闭计划模式"
                className="icon planning"
                disabled={busy}
                onClick={() => chat.togglePlan()}
              >
                <Lightbulb />
              </button>
            )}
            <div className="grow" />
            <ContextButton
              meter={meter}
              info={info}
              active={menu === 'context'}
              show={() => setMenu(menu === 'context' ? null : 'context')}
            />
            {s && (!state.temporary||s.agent) ? (
              <div className="model">
                <button
                  className="engine"
                  title={
                    [
                      s.agent?.name,
                      current && modelSource(current),
                      s.agent?.model,
                      s.agent && location,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '切换模型'
                  }
                  aria-expanded={menu === 'models'}
                  disabled={busy || chat.inFlight}
                  onClick={() => setMenu(menu === 'models' ? null : 'models')}
                >
                  <span
                    className="light"
                    data-state={
                      !state.online || state.models?.health === 'offline'
                        ? 'offline'
                        : s.agent && !info.local && location !== '本机推理'
                          ? 'remote'
                          : s.agent
                            ? 'local'
                            : 'unset'
                    }
                  />
                  {s.agent && (
                    <small className={info.local || location === '本机推理' ? '' : 'remoteLabel'}>
                      {info.local ? '本机处理' : location}
                    </small>
                  )}
                  <span className="cut">
                    {!state.online
                      ? '重新连接中'
                      : s.agent
                        ? (s.agent.name === 'Codex' ? 'Codex' : 'Pi') +
                          ' · ' +
                          (current?.provider === 'Magpie' ? 'Magpie · ' : '') +
                          s.agent.model
                        : '选择模型'}
                  </span>
                  <ChevronDown />
                </button>
              </div>
            ) : (
              <button onClick={() => models()} disabled={busy}>
                <Cpu />
                选择模型
              </button>
            )}
            {chat.pending && (
              <button
                className="icon send"
                aria-label="停止回复"
                title="停止回复（Esc）"
                disabled={chat.pending.stopping}
                onClick={chat.stop}
              >
                <Square size={15} fill="currentColor" />
              </button>
            )}
            {(!chat.pending || canSend) && (
              <button
                className="icon send"
                aria-label="发送消息"
                title={
                  chat.pending
                    ? s?.steering
                      ? '发送引导（Enter） · 排队（⌥ Enter）'
                      : '排队（Enter）'
                    : '发送消息（Enter）'
                }
                disabled={!canSend}
                onClick={() => void chat.send()}
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </div>
        <input
          type="file"
          accept=".txt,.md,.csv,.srt,.json"
          multiple
          hidden
          ref={files}
          onChange={(e) => add(e.currentTarget)}
        />
        {shortcuts.menu}
        {(popup.value === 'help' || popup.value === 'context') && (
          <div
            {...popup.props}
            className={
              popup.value === 'context' ? 'popup shortcutInfo contextPanel' : 'popup shortcutInfo'
            }
            role="group"
            aria-label={popup.value === 'help' ? '快捷输入帮助' : '本轮上下文'}
          >
            {popup.value === 'help' ? (
              <>
                <b>快捷输入</b>
                <p>输入框为空时，按 ↑ 找回上一条输入，按 ↓ 返回。只带回文字，编辑后退出浏览。</p>
                {s?.nativeTools && (
                  <p>/tools 仅本轮使用本机 Agent 工具。可搭配技能，按当前批准策略处理预览。</p>
                )}
                <p>/ 选择命令，$ 使用技能，@ 引用工作区内容，+ 添加附件或打开能力。</p>
                <small>
                  输入关键词筛选，↑ ↓ 选择，Enter 或 Tab 确认。Esc
                  保留原文。光标在开头时，退格可移除标签。
                </small>
              </>
            ) : (
              <>
                <ContextSummary meter={meter} />
                {meter.level === 'high' && info.history && !compactDisabled && !chat.pending && (
                  <small className="contextWarning">上次请求已接近窗口上限，建议压缩对话。</small>
                )}
                {info.history && chat.history.truncated && (
                  <small className="contextWarning">
                    {chat.history.recent.length
                      ? '部分历史过长，未带入本轮。'
                      : '上轮过长，请补充要点。'}
                  </small>
                )}
                <ContextInfo chat={chat} s={s} info={info} location={location} />
              </>
            )}
            <div className="line turnActions">
              {popup.value === 'help' && (
                <button onClick={() => run(() => field.current?.focus())}>返回输入</button>
              )}
              {popup.value === 'context' && (
                <>
                  <button
                    title={compactDisabled ?? compactPick.description}
                    disabled={
                      !info.history ||
                      !s?.shortcuts?.commands.includes('compact') ||
                      busy ||
                      !!chat.pending ||
                      !!compactDisabled
                    }
                    onClick={() =>
                      run(() => {
                        chat.setPicks(text, [compactPick])
                        field.current?.focus()
                      })
                    }
                  >
                    压缩对话
                  </button>
                  <button disabled={busy} onClick={() => run(newChat)}>
                    新建对话
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {popup.value === 'models' && (
          <div {...popup.props} className="popup modelPicker" role="group" aria-label="选择模型">
            <ModelChoices
              state={state}
              disabled={busy || chat.inFlight || !state.online}
              choose={(action) =>
                run(() => {
                  if (action) selectModel(action)
                })
              }
            />
            <hr />
            {state.models?.health === 'offline' && state.models.active && (
              <button
                onClick={() => run(() => selectModel({ op: 'check', id: state.models!.active! }))}
              >
                <RotateCcw />
                重新连接
              </button>
            )}
            <button onClick={() => run(models)}>
              <Settings />
              管理模型
              <ChevronRight />
            </button>
            <button onClick={() => run(agents)}>
              <Bot />
              管理 Agent
              <ChevronRight />
            </button>
          </div>
        )}
        {popup.value === 'files' && (
          <div {...popup.props} className="popup">
            <button onClick={() => shortcuts.open('+')}>
              <ChevronLeft />
              引用文本文件
            </button>
            <hr />
            <button onClick={() => run(() => files.current?.click())}>
              <FileText />
              选择文件<small>可多选</small>
            </button>
            <small>
              仅在本轮发送 UTF-8 文本至当前模型服务。支持 TXT、MD、CSV、SRT、JSON，最多 5 个，合计 8
              KB。
            </small>
          </div>
        )}
      </div>
    </div>
  )
}

function ChatError({
  chat,
  online,
  models,
  agents,
}: Pick<Props, 'chat' | 'models' | 'agents'> & { online: boolean }) {
  if (!chat.input.error || chat.pending) return null
  const stopped = chat.input.error === '已停止回复'
  const target = chat.input.settings
  return (
    <div className="line chatError" role={stopped ? 'status' : 'alert'}>
      <span className="grow">{chat.input.error}</span>
      {target && (
        <button onClick={target.page === 'agents' ? agents : () => models(target.id)}>
          <Settings />
          {target.page === 'agents' ? 'Agent 设置' : '模型设置'}
        </button>
      )}
      {chat.input.retry && online && (
        <button onClick={() => void chat.send()}>
          <RotateCcw />
          重试
        </button>
      )}
    </div>
  )
}

function ModelChoices({
  state,
  disabled,
  choose,
}: {
  state: DesktopState
  disabled: boolean
  choose: (action?: Parameters<Props['selectModel']>[0]) => void
}) {
  const [query, search] = useState('')
  const settings = state.models
  const active = settings?.active
  const runner = state.snapshot?.agent?.name === 'Codex' ? 'codex' : 'pi'
  const choices = (['pi', 'codex'] as const).flatMap((agent) => {
    const installed = settings?.agents.find((a) => a.id === agent)
    if (!installed?.installed || installed.issue) return []
    return (settings?.entries ?? [])
      .filter((m) => compatible(agent, m))
      .map((item) => ({ agent, item }))
  })
  const priority = (row: (typeof choices)[number]) =>
    row.item.id !== active ? 0 : row.agent === runner ? 1 : 2
  // An exact runner token selects the runner, not the 'pi' inside Magpie
  // or the codex/ prefix of a model available through both runners.
  const tokens = query.trim().toLowerCase().split(/\s+/)
  const byRunner = tokens.find((word) => word === 'pi' || word === 'codex')
  const terms = tokens.filter((word) => word !== byRunner).join(' ')
  const rows = choices
    .filter(
      ({ item, agent }) =>
        (!byRunner || agent === byRunner) &&
        matchesModelQuery(
          terms,
          agentNames[agent],
          item.name,
          item.modelId,
          modelSource(item),
          item.provider,
          inferenceLabel(item),
        ),
    )
    .sort((a, b) => priority(b) - priority(a))
  return (
    <>
      {choices.length > 0 && (
        <label className="shortcutSearch">
          <Search />
          <input
            autoFocus
            type="search"
            value={query}
            aria-label="搜索模型或 Agent"
            placeholder="搜索模型、来源或 Agent"
            onChange={(e) => search(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) {
                e.preventDefault()
                e.currentTarget
                  .closest('.modelPicker')
                  ?.querySelector<HTMLButtonElement>('.modelOptions button:enabled')
                  ?.click()
              }
            }}
          />
        </label>
      )}
      <div className="modelOptions" key={query}>
        {!rows.length && (
          <small>{choices.length ? '未找到匹配的组合。' : '请先添加模型并检查 Agent。'}</small>
        )}
        {rows.map(({ item, agent }) => {
          const selected = item.id === active && agent === runner
          const same = item.id === active && !selected
          const scope = !state.snapshot?.agent
            ? '开始对话'
            : agent !== runner
              ? '新对话 · 保留草稿'
              : '沿用本对话'
          const source = modelSource(item)
          return (
            <button
              key={agent + item.id}
              disabled={disabled}
              aria-pressed={selected}
              aria-label={[
                agentNames[agent],
                item.name,
                source,
                inferenceLabel(item),
                selected ? '使用中' : scope,
              ].join(' · ')}
              title={item.modelId + ' · ' + source + ' · ' + scope}
              onClick={() => choose(selected ? undefined : { op: 'use', id: item.id, agent })}
            >
              <ModelIcon item={item} />
              <span className="grow comboText">
                <span className="comboName">{item.name}</span>
                <small>
                  {source} · {inferenceLabel(item)}
                </small>
              </span>
              <span className="comboAgent">
                {agentNames[agent]}
                {same ? ' · 同模型' : ''}
                <small>{selected ? '使用中' : scope}</small>
              </span>
              {selected && <Check />}
            </button>
          )
        })}
      </div>
    </>
  )
}
