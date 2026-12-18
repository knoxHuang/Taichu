import { useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react'
import { Check, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import {
  components,
  initialSheet,
  textAction,
  type Composition,
  type Sheet,
} from '../../shared/composition.ts'
import type { Snapshot, ContextUsage } from '../../shared/protocol.ts'
import type { ModelControls } from '../ui/ComposerModels.tsx'
import { PaneDivider } from '../ui/PaneDivider.tsx'
import { PackComposer } from './PackComposer.tsx'
import { libraryCall } from './libraryClient.ts'

type PanelProps = { pack: Composition; sheet: Sheet; edit: (patch: Partial<Sheet>) => void }
const states = ['待开始', '进行中', '已完成']
function Tasks({ sheet, edit, pack, context }: PanelProps & { context: (text: string) => void }) {
  const [q, search] = useState(''),
    [status, filter] = useState('')
  const form = pack.parts.includes('form')
  function patch(i: number, r: Partial<Sheet['rows'][number]>) {
    edit({ rows: sheet.rows.map((old, j) => (i === j ? { ...old, ...r } : old)) })
  }
  const rows = sheet.rows
    .map((r, i) => ({ ...r, i }))
    .filter(
      (r) =>
        (!pack.parts.includes('search') ||
          (r.title + ' ' + r.owner).toLowerCase().includes(q.toLowerCase())) &&
        (!status || r.status === +status),
    )
  useEffect(
    () =>
      context(
        rows
          .map((r) => [r.title, r.owner, states[r.status]].join(' '))
          .join('\n')
          .slice(0, 4000),
      ),
    [sheet.rows, q, status, context],
  )
  return (
    <div className="packTasks">
      <div className="line packFilters">
        {pack.parts.includes('search') && (
          <label className="search">
            <Search />
            <input
              aria-label="搜索记录"
              placeholder="任务或负责人"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        )}
        {pack.parts.includes('filter') && (
          <select aria-label="筛选状态" value={status} onChange={(e) => filter(e.target.value)}>
            <option value="">全部状态</option>
            {states.map((s, i) => (
              <option key={s} value={i}>
                {s}
              </option>
            ))}
          </select>
        )}
        <div className="grow" />
        {form && (
          <button
            className="outline"
            onClick={() => {
              search('')
              filter('')
              edit({ rows: [{ title: '', owner: '', status: 0 }, ...sheet.rows] })
            }}
          >
            <Plus />
            新增记录
          </button>
        )}
      </div>
      <div className="packRows">
        <div className="packRow">
          <small>任务</small>
          <small>负责人</small>
          <small>状态</small>
        </div>
        {rows.map((r) => (
          <div className="packRow" key={r.i}>
            <input
              readOnly={!form}
              aria-label={'任务名称 ' + (r.i + 1)}
              maxLength={120}
              value={r.title}
              onChange={(e) => patch(r.i, { title: e.target.value })}
            />
            <input
              readOnly={!form}
              aria-label={'负责人 ' + (r.i + 1)}
              maxLength={60}
              value={r.owner}
              onChange={(e) => patch(r.i, { owner: e.target.value })}
            />
            <select
              disabled={!form}
              aria-label={'任务状态 ' + (r.i + 1)}
              value={r.status}
              onChange={(e) => patch(r.i, { status: +e.target.value })}
            >
              {states.map((s, i) => (
                <option key={s} value={i}>
                  {s}
                </option>
              ))}
            </select>
            {form && (
              <button
                className="icon"
                aria-label={'删除记录 ' + (r.i + 1)}
                onClick={() => edit({ rows: sheet.rows.filter((_, i) => i !== r.i) })}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
        {!rows.length && (
          <p className="hint">
            {sheet.rows.length
              ? '没有匹配的记录'
              : form
                ? '还没有任务，点击「新增记录」开始。'
                : '未启用新增与编辑。'}
          </p>
        )}
      </div>
    </div>
  )
}
function Notes({ sheet, edit, pack, context }: PanelProps & { context: (text: string) => void }) {
  const [current, select] = useState(0)
  const board = pack.kind === 'canvas'
  const drag = useRef<{ i: number; x: number; y: number } | undefined>(undefined)
  const notes = sheet.notes
  useEffect(
    () =>
      context(
        (board ? notes.map((n) => n.text).join('\n') : (notes[current]?.text ?? '')).slice(0, 4000),
      ),
    [notes, board, current, context],
  )
  function update(index: number, change: Partial<Sheet['notes'][number]>) {
    const next = notes.length ? notes : [{ text: '', x: 0, y: 0 }]
    edit({ notes: next.map((n, i) => (i === index ? { ...n, ...change } : n)) })
  }
  function add() {
    select(notes.length)
    edit({
      notes: [
        ...notes,
        { text: '', x: 12 + (notes.length % 4) * 28, y: 12 + (notes.length % 6) * 30 },
      ],
    })
  }
  if (board)
    return (
      <div className="packBoard">
        <button onClick={add}>
          <Plus />
          添加便签
        </button>
        <div
          className={'packBoardArea ' + (pack.parts.includes('grid') ? 'dotted' : '')}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            const box = e.currentTarget.getBoundingClientRect()
            update(d.i, {
              x: Math.round(Math.max(0, Math.min(box.width - 180, e.clientX - box.left - d.x))),
              y: Math.round(Math.max(0, Math.min(box.height - 132, e.clientY - box.top - d.y))),
            })
          }}
        >
          {notes.map((n, i) => (
            <div
              key={i}
              className="packSticky"
              style={{
                left: 'clamp(0px,' + n.x + 'px,100% - 180px)',
                top: 'clamp(0px,' + n.y + 'px,100% - 132px)',
              }}
            >
              <div
                className="line"
                onPointerDown={(e) => {
                  const box = e.currentTarget.getBoundingClientRect()
                  drag.current = { i, x: e.clientX - box.left, y: e.clientY - box.top }
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onLostPointerCapture={() => {
                  drag.current = undefined
                }}
              >
                便签 {i + 1}
                <div className="grow" />
                <button
                  className="icon"
                  aria-label={'删除便签 ' + (i + 1)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => edit({ notes: notes.filter((_, j) => i !== j) })}
                >
                  <Trash2 />
                </button>
              </div>
              <textarea
                aria-label={'便签 ' + (i + 1)}
                maxLength={3000}
                value={n.text}
                onChange={(e) => update(i, { text: e.target.value })}
              />
            </div>
          ))}
        </div>
      </div>
    )
  return (
    <>
      {pack.parts.includes('outline') && (
        <div className="packSide">
          <button onClick={add}>
            <Plus />
            新建文档
          </button>
          {notes.map((n, i) => (
            <button key={i} aria-pressed={i === current} onClick={() => select(i)}>
              <span className="cut">{n.text.split('\n')[0] || '未命名文档'}</span>
            </button>
          ))}
        </div>
      )}
      {pack.parts.includes('outline') && (
        <PaneDivider side="left" variable="--pack-list-width" label="调整文档目录宽度" />
      )}
      <textarea
        className="packPaper"
        aria-label="编辑文档"
        maxLength={32000}
        placeholder="开始输入…"
        value={notes[current]?.text || ''}
        onChange={(e) => update(current, { text: e.target.value })}
      />
    </>
  )
}

function TextTool({ pack, s, preview }: { pack: Composition; s?: Snapshot; preview: boolean }) {
  const [input, set] = useState(''),
    [output, result] = useState(''),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const action = pack.parts[0]
  async function run() {
    wait(true)
    warn('')
    result('')
    try {
      const r =
        preview || !s
          ? { output: textAction(action, input) }
          : await libraryCall(s, { type: 'compute', id: pack.id, text: input })
      if (r.error) warn(r.error)
      else result(r.output ?? '')
    } catch {
      warn('请检查输入格式。')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="toolBench">
      <h2>工具调用台</h2>
      <p>
        仅处理输入文本，不修改文件。
        {!preview && '在「设置 → Agent」允许后，可通过 /tools 调用 text_' + pack.id + '。'}
      </p>
      <div>
        <textarea
          aria-label="输入文本"
          disabled={busy}
          maxLength={4000}
          placeholder="输入文本…"
          value={input}
          onChange={(e) => {
            set(e.target.value)
            result('')
            warn('')
          }}
        />
        <pre aria-label="返回结果">{output || '等待运行'}</pre>
      </div>
      <button className="primary" disabled={busy || !input.trim()} onClick={run}>
        运行{components[action]}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

function Assistant({
  connection,
  pack,
  edit,
  sheet,
  s,
  base,
  side,
  preview,
  context,
}: PanelProps & {
  connection?: ModelControls
  context: string
  s?: Snapshot
  base: number
  side: boolean
  preview: boolean
}) {
  const [index, select] = useState(0),
    [value, set] = useState(''),
    [queue, updateQueue] = useState<string[]>([]),
    [held, hold] = useState<string[]>([]),
    [error, warn] = useState('')
  const thread = sheet.chats[index] || []
  const active = useRef<AbortController | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const readings = useMemo(
    () => new WeakMap<typeof thread, ContextUsage>(),
    [s?.epoch, s?.modelGeneration],
  )
  const drafts = useRef(new Map<number, { value: string; held: string[] }>())
  function switchThread(next: number) {
    drafts.current.set(index, { value, held })
    const draft = drafts.current.get(next)
    set(draft?.value ?? '')
    hold(draft?.held ?? [])
    warn('')
    select(next)
  }
  const busy = !!queue.length
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [thread.length, index, busy])

  function stop() {
    active.current?.abort()
    active.current = null
    if (!busy) return
    updateQueue([])
    if (!value) set(queue[0])
    hold((old) => [...old, ...queue.slice(value ? 0 : 1)])
  }
  // Never carry queued messages across a change to their source material or model.
  useLayoutEffect(() => {
    stop()
    return () => active.current?.abort()
  }, [
    sheet.rows,
    sheet.notes,
    index,
    context,
    base,
    s?.epoch,
    s?.library?.version,
    s?.modelGeneration,
  ])

  function send(text: string) {
    const ask = text.trim()
    if (!s?.nativeTools || !connection?.state.online || !ask) return
    warn('')
    updateQueue((old) => [...old, ask])
    if (text === value) set('')
  }
  // Only the head runs. A successful reply becomes history for the next request.
  useEffect(() => {
    const ask = queue[0]
    if (!s || !ask || active.current) return
    const controller = (active.current = new AbortController())
    void libraryCall(
      s,
      {
        type: 'ask',
        id: pack.id,
        base,
        text: ask,
        context,
        history: thread.slice(-3),
        ...(preview ? { preview: pack } : {}),
      },
      controller.signal,
    ).then((r) => {
      if (controller.signal.aborted) return
      active.current = null
      if (!r.output) {
        warn(r.error ?? '没有收到回复。')
        return
      }
      const chats = sheet.chats.slice()
      chats[index] = [...thread, { ask, answer: r.output }]
      if (r.usage) readings.set(chats[index], r.usage)
      edit({ chats })
      updateQueue((old) => old.slice(1))
    })
  }, [queue, thread])
  useLayoutEffect(() => {
    if (error) stop()
  }, [error])
  return (
    <>
      {pack.parts.includes('history') && (
        <div className="packSide">
          <button
            disabled={busy || !thread.length}
            onClick={() => {
              switchThread(sheet.chats.length)
              edit({ chats: [...sheet.chats, []] })
            }}
          >
            <Plus />
            新对话
          </button>
          {sheet.chats.map((t, i) => (
            <button
              key={i}
              disabled={busy}
              aria-pressed={i === index}
              onClick={() => switchThread(i)}
            >
              <span className="cut">{t[0]?.ask || '未命名对话'}</span>
            </button>
          ))}
        </div>
      )}
      {pack.parts.includes('history') && (
        <PaneDivider side="left" variable="--pack-list-width" label="调整会话列表宽度" />
      )}
      {side && <PaneDivider side="right" variable="--pack-chat-width" label="调整对话面板宽度" />}
      <div className={'packAssistant' + (side ? ' secondary' : '')}>
        <div className="packMessages" ref={scroll}>
          {!thread.length && !busy && (
            <div className="empty">
              <Sparkles />
              <h2>{side ? '讨论当前内容' : '有什么可以帮你？'}</h2>
              {pack.parts.includes('quick') && (
                <div className="line">
                  {['帮我制定学习计划', '用例子解释复利'].map((t) => (
                    <button
                      className="outline"
                      disabled={busy || !s?.nativeTools}
                      key={t}
                      onClick={() => send(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {thread.map(({ ask, answer }, i) => (
            <div className="packTurn" key={i}>
              <p>{ask}</p>
              <div>{answer}</div>
            </div>
          ))}
          {busy && (
            <div className="packTurn">
              <p>{queue[0]}</p>
              <div role="status">正在生成…</div>
            </div>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {(queue.length > 1 || held.length > 0) && (
          <div className="followUps">
            {queue.slice(1).map((text, i) => (
              <div className="line" key={i}>
                <small>等待发送</small>
                <span className="cut grow">{text}</span>
              </div>
            ))}
            {held.map((text, i) => (
              <div className="line" key={i}>
                <small>未发送</small>
                <span className="cut grow">{text}</span>
                <button
                  onClick={() => {
                    hold(held.flatMap((t, j) => (i !== j ? [t] : value ? [value] : [])))
                    set(text)
                  }}
                >
                  恢复草稿
                </button>
              </div>
            ))}
          </div>
        )}
        <PackComposer
          key={index}
          connection={connection}
          value={value}
          set={set}
          send={() => send(value)}
          stop={busy ? stop : undefined}
          history={thread.map((t) => t.ask).reverse()}
          usage={readings.get(thread)}
          details={
            '只向本机模型发送当前问题、助手说明和最近三轮对话' +
            (side ? '，以及当前内容的前 4000 字。' : '。')
          }
        />
      </div>
    </>
  )
}

export function PackEditor({
  connection,
  s,
  pack,
  preview = false,
  back,
  dirty,
  allowPublish,
}: {
  allowPublish?: boolean
  connection?: ModelControls
  s?: Snapshot
  pack: Composition
  preview?: boolean
  back: () => void
  dirty?: (v: boolean) => void
}) {
  const [sheet, set] = useState<Sheet | undefined>(() =>
    preview || pack.kind === 'tool' ? initialSheet() : undefined,
  )
  const [changed, mark] = useState(false),
    [base, revision] = useState(0),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  useEffect(() => {
    if (!s || preview || pack.kind === 'tool') return
    let active = true
    void libraryCall(s, { type: 'read', id: pack.id }).then((r) => {
      if (active) {
        if (changed) return
        set(r.sheet)
        revision(r.base ?? 0)
        warn(r.error ?? '')
      }
    })
    return () => {
      active = false
    }
  }, [s?.epoch, pack.id])
  useEffect(() => {
    dirty?.(changed)
    return () => dirty?.(false)
  }, [changed, dirty])
  const [context, setContext] = useState('')
  const [receipt, published] = useState('')
  async function exportContent() {
    if (!s) return
    wait(true)
    const r = await libraryCall(s, {
      type: 'publish',
      source: 'sheet',
      id: pack.id,
      base,
      revision: s.revision,
      command: crypto.randomUUID(),
    })
    wait(false)
    warn(r.error ?? '')
    if (r.output) published(r.output)
  }
  async function save() {
    if (!sheet || !s) return
    wait(true)
    const r = await libraryCall(s, { type: 'save', id: pack.id, base, sheet })
    wait(false)
    warn(r.error ?? '')
    if (r.base !== undefined) {
      revision(r.base)
      mark(false)
    }
  }
  const panel =
    pack.kind === 'doc' ||
    pack.kind === 'canvas' ||
    pack.kind === 'data' ||
    pack.parts.includes('note')
  const assistant = pack.kind === 'chat' || pack.parts.includes('assistant')
  const edit = (patch: Partial<Sheet>) => {
    published('')
    set((old) => old && { ...old, ...patch })
    mark(true)
  }
  return (
    <div className="packEditor">
      <div className="bar">
        <button className="outline" onClick={back}>
          {!s ? '重新预览' : preview ? '返回配置' : '能力管理器'}
        </button>
        <b className="cut">
          {preview ? '试用 · ' : ''}
          {pack.name}
        </b>
        <div className="grow" />
        {preview ? (
          <small>试用内容不会带入新项目</small>
        ) : (
          pack.kind !== 'tool' && (
            <>
              <small>{changed ? '未保存' : '已保存 · ' + base}</small>
              {allowPublish && (
                <button
                  className="outline"
                  title={receipt}
                  disabled={!base || changed || busy || !!receipt}
                  onClick={exportContent}
                >
                  {receipt ? '已存到素材' : '保存到素材'}
                </button>
              )}
              <button className="primary" disabled={!changed || busy} onClick={save}>
                <Check />
                保存内容
              </button>
            </>
          )
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {sheet && (
        <div className="packArea" inert={busy}>
          {pack.kind === 'tool' ? (
            <TextTool {...{ pack, s, preview }} />
          ) : (
            <>
              {panel &&
                (pack.kind === 'data' ? (
                  <Tasks context={setContext} {...{ sheet, pack, edit }} />
                ) : (
                  <Notes context={setContext} {...{ sheet, pack, edit }} />
                ))}
              {assistant && (
                <Assistant
                  {...{ connection, pack, s, sheet, edit, preview, base, context }}
                  side={panel}
                />
              )}
              {!panel && !assistant && (
                <p className="empty">空白项目已就绪。可在独立项目中继续开发。</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
