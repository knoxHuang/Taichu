import { useEffect, useState, useRef } from 'react'
import { ArrowUp, Check, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import {
  components,
  initialSheet,
  textAction,
  type Composition,
  type Sheet,
} from '../../shared/composition.ts'
import type { Snapshot } from '../../shared/protocol.ts'
import { useInputHistory } from '../ui/useInputHistory.ts'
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
  pack,
  edit,
  sheet,
  s,
  base,
  side,
  preview,
  context,
}: PanelProps & { context: string; s?: Snapshot; base: number; side: boolean; preview: boolean }) {
  const [index, select] = useState(0),
    [value, set] = useState(''),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const thread = sheet.chats[index] || []
  const history = useInputHistory(value, set, () => thread.map((t) => t.ask).reverse())
  const request = useRef(0),
    scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [thread.length, index])
  useEffect(
    () => () => {
      request.current++
    },
    [sheet, index, context, base, s?.epoch, s?.library?.version, s?.modelGeneration],
  )
  useEffect(
    () => wait(false),
    [sheet, index, context, base, s?.epoch, s?.modelGeneration, s?.library?.version],
  )

  async function send(text: string) {
    const ask = text.trim()
    if (!s || !ask || busy) return
    const seq = ++request.current
    wait(true)
    warn('')
    const r = await libraryCall(s, {
      type: 'ask',
      id: pack.id,
      base,
      text: ask,
      context,
      history: thread.slice(-3),
      ...(preview ? { preview: pack } : {}),
    })
    if (seq !== request.current) return
    wait(false)
    if (!r.output) {
      warn(r.error ?? '没有收到回复。')
      return
    }
    const chats = sheet.chats.slice()
    chats[index] = [...thread, { ask, answer: r.output }]
    edit({ chats })
    set('')
  }
  return (
    <>
      {pack.parts.includes('history') && (
        <div className="packSide">
          <button
            disabled={busy || !thread.length}
            onClick={() => {
              select(sheet.chats.length)
              edit({ chats: [...sheet.chats, []] })
              set('')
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
              onClick={() => {
                select(i)
                set('')
              }}
            >
              <span className="cut">{t[0]?.ask || '未命名对话'}</span>
            </button>
          ))}
        </div>
      )}
      <div className={'packAssistant' + (side ? ' secondary' : '')}>
        <div className="packMessages" ref={scroll}>
          {!thread.length && (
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
          {busy && <p role="status">正在生成…</p>}
        </div>
        {error && <p role="alert">{error}</p>}
        <small>
          {!s
            ? '独立预览不连接模型'
            : s.nativeTools
              ? '本机对话 · 最近三轮' + (side ? '和当前内容前 4000 字' : '')
              : '请先在设置中连接直连本机模型'}
        </small>
        <div className="line">
          <textarea
            value={value}
            disabled={busy}
            aria-label="助手消息"
            placeholder="输入消息…"
            maxLength={2000}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              history(e)
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(value)
              }
            }}
          />
          <button
            className="primary"
            aria-label="发送给助手"
            disabled={!s?.nativeTools || busy || !value.trim()}
            onClick={() => send(value)}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
    </>
  )
}

export function PackEditor({
  s,
  pack,
  preview = false,
  back,
  dirty,
  allowPublish,
}: {
  allowPublish?: boolean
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
          {!s ? '重新预览' : preview ? '返回配置' : '能力包管理器'}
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
                <Assistant {...{ pack, s, sheet, edit, preview, base, context }} side={panel} />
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
