import { contextWindow, ContextSummary } from '../ui/ContextWindow.tsx'
import { ComposerBar } from '../ui/ComposerBar.tsx'
import type { ModelControls } from '../ui/ComposerModels.tsx'
import { useComposerMenu } from '../ui/useComposerMenu.ts'
import { ContextInfo, turnInfo } from './TurnInfo.tsx'
import { compactPick, compactReason } from './shortcuts.ts'
import { useShortcuts } from './ShortcutMenu.tsx'
import { useInputHistory } from '../ui/useInputHistory.ts'
import { useLayoutEffect, useRef } from 'react'
import type { Provider } from '../../shared/protocol.ts'
import {
  ChevronLeft,
  FileText,
  Cpu,
  Lightbulb,
  Paperclip,
  Sparkles,
  AtSign,
  Link2,
  MousePointer2,
  ListCollapse,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react'
import { inferenceLabel, modelSource } from '../../shared/models.ts'
import type { Chat } from './useChat.ts'

type Props = {
  chat: Chat
  editor: boolean
  connection: ModelControls
  busy: boolean
  manage: () => void
  onProvider: (p: Provider) => void
  newChat: () => void
  settings: () => void
  discard: () => void
  studioControls?: import('react').ReactNode
  studioContext?: string
}
export function Composer({
  chat,
  connection,
  busy,
  editor,
  manage,
  onProvider,
  discard,
  newChat,
  settings,
  studioControls,
  studioContext,
}: Props) {
  const { state, models, agents } = connection
  const s = state.snapshot
  const current = state.models?.entries.find((m) => m.id === state.models?.active)
  const location = inferenceLabel(current, s?.agent?.remote)
  const { text, files: attachments, picks } = chat.input
  const browse = useInputHistory(text, chat.edit, chat.previousInputs)
  const canChat = !!s?.chatEnabled && state.online && !chat.isArchived
  const info = turnInfo(chat, s, canChat)
  const { selection, detach, detached } = chat.studio
  const studio = selection && s?.studios?.find((p) => p.generation === selection.generation)
  const fields = selection && studio?.draft?.filter((d) => Object.hasOwn(selection.values, d.id))
  const primary = fields?.find((d) => d.id === selection?.recent) ?? fields?.[0]
  const readings =
    selection && fields?.map((d) => d.label + ' ' + selection.values[d.id] / d.scale + ' ' + d.unit)
  const reading = s?.contextUsage?.[chat.thread]
  const meter = contextWindow({
    reading: s?.agent && reading?.turn === chat.turns.at(-1)?.id ? reading : undefined,
    modelLimit: current && state.models?.contextWindow,
    agent: s?.agent?.name,
    pending: !!chat.pending,
    hasHistory: !!chat.turns.length,
    blocked: info.local
      ? { rule: '不发模型', details: '本轮在本机处理，不请求模型。' }
      : info.mode === 'blocked'
        ? info
        : undefined,
  })
  const compactDisabled = compactReason(chat)
  const native = picks.some((p) => p.item === '/tools')
  const compact = picks.some((p) => p.item === '/compact')
  const controls = useComposerMenu(busy)
  const { root, field, files, popup, run } = controls
  const { active: menu, show: setMenu } = popup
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
    !(chat.selected && chat.pending) &&
    !chat.directorPending && (!chat.directing || chat.directing.ready) &&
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
  function add(input: HTMLInputElement) {
    if (!input.files?.length) return
    chat.add(Array.from(input.files))
    input.value = ''
    field.current?.focus()
  }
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
      {chat.selected && !text && !chat.pending && primary && (
        <div className="selectionExamples">
          {[
            primary.label + '是多少？',
            ...(fields ?? []).flatMap((d) => (d.example ? [d.example] : [])),
          ]
            .slice(0, 3)
            .map((example, i) => (
              <button
                key={i}
                className="cut"
                title={example}
                onClick={() => {
                  chat.edit(example)
                  field.current?.focus()
                }}
              >
                {example}
              </button>
            ))}
        </div>
      )}
      {studioContext && <small className="studioChatScope cut" title={studioContext}>{studioContext}</small>}
      {studioControls}
      <div className="composeBlock">
        <ComposerBar
          controls={controls}
          connection={connection}
          info={info}
          meter={meter}
          busy={busy}
          locked={busy || chat.inFlight}
          add={() => shortcuts.open('+')}
          sendLabel="发送消息"
          send={() => chat.send()}
          canSend={canSend}
          stop={chat.pending ? chat.stop : undefined}
          stopping={chat.pending?.stopping}
          extra={
            chat.input.plan && (
              <button
                aria-label="关闭计划模式"
                title="关闭计划模式"
                className="icon planning"
                disabled={busy}
                onClick={() => chat.togglePlan()}
              >
                <Lightbulb />
              </button>
            )
          }
        >
          {selection &&
            studio &&
            (detached ? (
              <button className="studioLink" onClick={() => detach(false)}>
                <Link2 />
                关联当前选区
              </button>
            ) : chat.selected ? (
              <div className="selectionChip">
                <button
                  aria-label="查看编辑选区"
                  title={readings?.join(' · ')}
                  aria-expanded={menu === 'context'}
                  onClick={() => setMenu(menu === 'context' ? null : 'context')}
                >
                  <MousePointer2 />
                  <span className="cut">
                    {studio.title} · {selection.label}
                  </span>
                  {primary && (
                    <b>
                      {selection.values[primary.id] / primary.scale} {primary.unit}
                    </b>
                  )}
                </button>
                <button
                  aria-label="移除当前选区"
                  title="移除当前选区，切换为普通对话"
                  onClick={() => run(() => detach(true))}
                >
                  <X />
                </button>
              </div>
            ) : (
              <small className="historyNotice">本轮不关联编辑选区。</small>
            ))}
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
              chat.directorPending
                ? '等待制作确认…'
                : chat.directing
                  ? '描述你想改哪一处…'
                  : chat.selected
                ? chat.pending
                  ? '等待本次操作结束…'
                  : '描述你想做的调整…'
                : native
                  ? '描述本轮任务，按当前批准策略处理…'
                  : compact
                    ? '可补充摘要重点，发送后压缩对话…'
                    : chat.pending
                      ? chat.pending.stopping
                        ? '正在停止…'
                        : s?.steering
                          ? '继续输入，回车引导 · ⌥ 回车排队'
                          : '继续输入，回车排队…'
                      : canChat
                        ? editor
                          ? '继续讨论这幅作品…'
                          : state.temporary
                            ? '给太初发送消息…（临时对话，退出后清除）'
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
        </ComposerBar>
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
                {chat.selected && selection && readings && (
                  <>
                    <b>{selection.label}</b>
                    <p>{readings.join(' · ')}</p>
                    <small>只读取当前草稿。修改前确认，不自动保存。</small>
                    <hr />
                  </>
                )}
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
}: Pick<Props, 'chat'> & Pick<ModelControls, 'models' | 'agents'> & { online: boolean }) {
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
