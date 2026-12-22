import type { Chat } from './useChat.ts'
import { Answer, CopyButton } from './Markdown.tsx'
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { StudioConversationItem } from '../ui/StudioSlot.tsx'
import {
  Paperclip,
  Lightbulb,
  Save,
  ArrowUpRight,
  SquarePen,
  RotateCcw,
  Undo2,
  Check,
  SlidersHorizontal,
} from 'lucide-react'
import { Mark } from '../ui/Icons.tsx'

function MessageActions({
  text,
  propose,
  save,
  revise,
  retry,
}: {
  text: string
  propose?: (text: string) => void
  save?: () => void
  revise?: () => void
  retry?: () => void
}) {
  return (
    <div className="messageActions">
      <CopyButton read={() => text} />
      {save && (
        <button title="保存到素材" aria-label="保存到素材" onClick={save}>
          <Save />
        </button>
      )}
      {revise && (
        <button title="编辑并重新发送，原消息保留" aria-label="编辑消息" onClick={revise}>
          <SquarePen />
        </button>
      )}
      {retry && (
        <button
          className="retry"
          title="重新生成，保留原回复"
          aria-label="重新生成"
          onClick={retry}
        >
          <RotateCcw />
        </button>
      )}
      {propose && text.length <= 500 && (
        <button aria-label="带入项目" title="带入项目生成提案" onClick={() => propose(text)}>
          <ArrowUpRight />
          <span>带入项目</span>
        </button>
      )}
    </div>
  )
}
function CreationSteps({ step }: { step: 1 | 2 }) {
  return (
    <ol className="creationSteps" aria-label="短剧制作步骤">
      {['确认需求', '核对分镜', '制作与预览'].map((label, i) => (
        <li key={label} aria-current={i + 1 === step ? 'step' : undefined}>{i + 1} {label}</li>
      ))}
    </ol>
  )
}
function LiveAnswer({ stream, creationStatus }: Pick<NonNullable<Chat['pending']>, 'stream' | 'creationStatus'>) {
  const text = useSyncExternalStore(stream.subscribe, stream.read)
  if (text) return <Answer text={text} />
  if (creationStatus === 'confirming') return null
  const status = creationStatus === 'preparing' ? '正在整理剧本和分镜'
    : creationStatus === 'saving' ? '正在保存工程'
    : creationStatus === 'understanding' ? '正在理解需求'
    : '正在思考…'
  return (
    <div>
      {(creationStatus === 'preparing' || creationStatus === 'saving') && <CreationSteps step={2} />}
      <small role="status">{status}</small>
    </div>
  )
}

export function Messages({
  chat,
  propose,
  save,
  studioItems = [],
  studioHistory = [],
}: {
  chat: Chat
  studioItems?: StudioConversationItem[]
  studioHistory?: StudioConversationItem[]
  propose?: (t: string) => void
  save?: (id: string) => void
}) {
  const log = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const viewport = useRef({ width: 0, height: 0, top: 0 })
  const { turns, input, pending } = chat
  const streaming =
    pending && pending.thread === chat.thread && !turns.some((t) => t.id === pending.id)
  const { decision, applied, selection } = chat.studio
  const request = pending?.id
  useLayoutEffect(() => {
    // Sending is an explicit return to the conversation. A later upward
    // scroll pauses following, even if only one line moved.
    if (request) follow.current = true
    const panel = log.current!
    function syncScroll() {
      if (follow.current) panel.scrollTop = panel.scrollHeight
      viewport.current = {
        width: panel.clientWidth,
        height: panel.clientHeight,
        top: panel.scrollTop,
      }
    }
    syncScroll()
    const observer = new ResizeObserver(syncScroll)
    observer.observe(panel)
    if (request && panel.lastElementChild) observer.observe(panel.lastElementChild)
    return () => observer.disconnect()
  }, [request, turns.length, studioItems])
  const rows = streaming
    ? [
        ...turns,
        {
          ...pending,
          tags:
            pending.editor?.state.kind === 'studio'
              ? [pending.editor.state.label]
              : pending.input.picks.map((p) => p.label),
          plan: pending.input.plan,
          files: pending.input.files.map((f) => f.name),
        },
      ]
    : turns
  const cards = (items: StudioConversationItem[]) => items.map((item) => (
    <article className="studioConversationItem" key={'task:' + item.id}>
      {item.text && <div className="promptRow"><div className="question">{item.text}</div></div>}
      {item.content}
    </article>
  ))
  const rowIds = new Set(rows.map((row) => row.id))
  return (
    <div
      className="messages"
      role="log"
      aria-label="对话记录"
      ref={log}
      onScroll={(e) => {
        const el = e.currentTarget
        // Reflow can dispatch scroll before ResizeObserver measures the new panel.
        if (
          el.clientWidth !== viewport.current.width ||
          el.clientHeight !== viewport.current.height
        )
          return
        // More text may arrive before our own scroll event. Only upward
        // movement away from the last position should pause following.
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 2) follow.current = true
        else if (el.scrollTop < viewport.current.top) follow.current = false
        viewport.current.top = el.scrollTop
      }}
    >
      {cards(studioItems.filter((item) => !item.conversation?.after))}
      {rows.flatMap((row) => [
        <article key={row.id} className={'stream' in row ? 'streaming' : undefined}>
          <div className="promptRow">
            <div className="question">
              {!!row.tags?.length && (
                <div className="sentTags">
                  {row.tags.map((tag, i) => (
                    <span key={i}>{tag}</span>
                  ))}
                </div>
              )}
              {row.plan && (
                <small className="line">
                  <Lightbulb />
                  计划模式
                </small>
              )}
              {row.files.map((name, i) => (
                <small className="line" key={i}>
                  <Paperclip />
                  {name}
                </small>
              ))}
              {row.text}
            </div>
            {row.id !== pending?.id && (
              <MessageActions
                text={row.text}
                propose={propose}
                revise={
                  !pending &&
                  !input.text &&
                  !input.files.length &&
                  !input.picks.length &&
                  !row.tags?.length &&
                  !row.files.length
                    ? () => chat.revise(row.text)
                    : undefined
                }
              />
            )}
          </div>
          <div className="answer">
            <Mark />
            {decision?.id === row.id && decision.kind === 'brief' ? (
              <div className="studioDecision" role="group" aria-label="第 1 步：确认需求">
                <CreationSteps step={1} />
                <span>{decision.title}</span>
                {decision.previous && (
                  <div>
                    <small>前一条需求</small>
                    <p className="creationSummary">{decision.previous}</p>
                  </div>
                )}
                <strong className="creationSummary">{decision.text}</strong>
                <div className="line creationActions">
                  <button onClick={() => decision.decide('edit')}>编辑需求</button>
                  <div className="grow" />
                  <button onClick={() => decision.decide(false)}>取消</button>
                  <button className="primary" onClick={() => decision.decide(true)}>
                    <Check />
                    确认需求
                  </button>
                </div>
              </div>
            ) : decision?.id === row.id && decision.kind !== 'brief' ? (
              <div
                className="studioDecision"
                role="group"
                aria-label={decision.kind === 'create' ? '确认新建工程' : '确认草稿调整'}
              >
                {decision.kind === 'create' && decision.confirmedBrief ? <CreationSteps step={2} /> : (
                  <div className="line">
                    <SlidersHorizontal />
                    <b>等待确认</b>
                  </div>
                )}
                {decision.kind === 'preview' && (
                  <p>{'stream' in row && row.editor?.state.kind === 'studio' && row.editor.state.label}</p>
                )}
                <strong className={decision.kind === 'create' ? 'creationSummary' : undefined}>
                  {decision.summary}
                </strong>
                <small>
                  {decision.kind === 'create' ? '确认后在当前工作区保存，并打开工程。' : '仅更新草稿，可撤销，不会自动保存。'}
                </small>
                <div className="line creationActions">
                  {decision.kind === 'create' && decision.confirmedBrief && (
                    <button onClick={() => decision.decide('edit')}>编辑需求</button>
                  )}
                  <div className="grow" />
                  <button onClick={() => decision.decide(false)}>拒绝</button>
                  <button className="primary" onClick={() => decision.decide(true)}>
                    <Check />
                    {decision.kind === 'create' ? '确认创建' : '确认预览'}
                  </button>
                </div>
              </div>
            ) : 'stream' in row ? (
              <LiveAnswer stream={row.stream} creationStatus={row.creationStatus} />
            ) : (
              <Answer text={row.reply} />
            )}
          </div>
          {'reply' in row && row.stopped && <small role="status">已停止</small>}
          {applied?.id === row.id && !pending && selection && (
            <button className="studioUndo" onClick={selection.undo}>
              <Undo2 />
              撤销本次调整
            </button>
          )}
          {'reply' in row && (
            <MessageActions
              text={row.reply}
              save={save ? () => save(row.id) : undefined}
              retry={
                chat.canRetry &&
                turns.at(-1)?.id === row.id &&
                !row.tags?.length &&
                !row.files.length
                  ? () => void chat.send(row.id)
                  : undefined
              }
            />
          )}
        </article>,
        ...cards(studioItems.filter((item) => item.conversation?.after === row.id)),
      ])}
      {cards(studioItems.filter((item) => item.conversation?.after && !rowIds.has(item.conversation.after)))}
      {!!studioHistory.length && (
        <details className="studioConversationHistory">
          <summary>本集其他制作记录</summary>
          {cards(studioHistory)}
        </details>
      )}
    </div>
  )
}
