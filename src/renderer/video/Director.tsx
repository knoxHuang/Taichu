import { useState, useEffect, useRef } from 'react'
import { Check } from 'lucide-react'
import type { StudioConversationItem } from '../ui/StudioSlot.tsx'
import { activeJob, type StudioConversationRef } from '../../shared/studio.ts'
import {
  scopes,
  editable,
  directorRange,
  seconds,
  duration,
  timeline,
  type DirectorReply,
} from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'
import { Field, Frames } from './Fields.tsx'
import { Thumb } from './Monitor.tsx'

export function useDirectorAssistant(studio: Studio, visible: boolean, active: boolean) {
  const { selected: s, busy, perform } = studio
  const p = studio.p!, e = studio.e!, state = studio.state!
  const [scope, choose] = useState<keyof typeof scopes>('shot')
  const [subject, focus] = useState('')
  const [field, permit] = useState<'read' | keyof typeof editable>('read')
  const textOnly = studio.approval?.mode === 'chat'
  const history =
    state?.jobs.filter(
      (j) => j.method === 'direct' && j.target === e?.id && j.recipe?.request?.chat !== 'desk',
    ) ?? []
  const automatic =
    visible && studio.approval?.mode === 'full' &&
    scope === 'shot' &&
    !['seconds', 'delay', 'read'].includes(field)
  const binding = JSON.stringify([
    studio.approval?.version,
    e?.id,
    s?.id,
    scope,
    field,
    visible,
    active,
  ])
  const [pending, setPending] = useState<{ binding: string; job: string }>()
  const live = useRef(binding)
  useEffect(() => {
    live.current = binding
    return () => {
      live.current = ''
    }
  }, [binding])
  useEffect(() => {
    if (!pending) return
    const job = history.find((j) => j.id === pending.job)
    if (
      !automatic ||
      pending.binding !== binding ||
      !active ||
      studio.draft ||
      studio.conflict ||
      (job && job.base !== state?.revision)
    ) {
      setPending(undefined)
      return
    }
    if (!job || activeJob(job) || busy) return
    setPending(undefined)
    const edits = (job.output as DirectorReply | undefined)?.edits
    if (job.phase === 'ready' && edits?.length === 1 && String(edits[0].after).trim())
      void perform('approve', { job: job.id, automatic: true }).then((result) => {
        if (result) studio.warn('已应用单镜文字修改，可撤销。')
      })
  }, [pending, history, binding, busy, studio.draft, studio.conflict])
  const selected = e && timeline(e).find((x) => x.shot.id === s?.id)
  const [start, begin] = useState(selected?.start ?? 0)
  const [end, finish] = useState(selected?.end ?? 0)
  const people = scope === 'cast' ? p.cast : scope === 'location' ? p.locations : undefined
  const selection = {
    episode: e.id,
    scope,
    focus: people ? subject : scope === 'dialogue' || scope === 'shot' ? s?.id : undefined,
    start: scope === 'range' ? start : undefined,
    end: scope === 'range' ? end : undefined,
  }
  const range = directorRange(p, selection)
  const working = history.find(activeJob)
  const editableRows = range.filter((r) => !r.shot.locked && !r.partial)
  const ready =
    !!state.services?.model &&
    !busy &&
    !studio.conflict &&
    !working &&
    (textOnly ||
      (range.length > 0 &&
        range.length <= 40 &&
        (field === 'read' || !!editableRows.length) &&
        (scope !== 'range' || end > start)))
  async function submit(instruction: string, conversation: StudioConversationRef) {
    if (!ready || instruction.trim().length > 1600) {
      if (instruction.trim().length > 1600) studio.warn('导演助手一次最多接收 1600 字。')
      return false
    }
    const reply = await perform('direct', { ...selection, field, instruction }, conversation)
    if (automatic && reply?.job && live.current === binding && !reply.replayed)
      setPending({ job: reply.job, binding })
    return !!reply?.job
  }
  const panel = (
    <div className="vp-form">
      <div className="vp-toolbar">
        <h2>导演助手</h2>
        <div className="grow" />
        <small>{state.services?.model || '未连接本机 Pi'}</small>
      </div>
      {textOnly ? (
        <p>只发送本条文字，不发送镜头资料或修改工程。</p>
      ) : (
        <>
          <p>设置分析范围和允许建议修改的字段，然后在太初 AI 里发送消息。重拍或合成可在导演台委托。</p>
          <div className="vp-pair">
            <Field title="查看范围">
              <select
                value={scope}
                onChange={(ev) => {
                  choose(ev.target.value as typeof scope)
                  permit('read')
                  focus('')
                  begin(selected?.start ?? 0)
                  finish(selected?.end ?? 0)
                }}
              >
                {Object.entries(scopes).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field title="允许建议修改的内容">
              <select value={field} onChange={(ev) => permit(ev.target.value as typeof field)}>
                <option value="read">仅分析</option>
                {Object.entries(editable)
                  .filter(
                    ([k]) => scope !== 'dialogue' || ['line', 'delay', 'delivery'].includes(k),
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          {people && (
            <Field title={'指定' + scopes[scope]}>
              <select value={subject} onChange={(ev) => focus(ev.target.value)}>
                <option value="">请先选择</option>
                {people.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {scope === 'range' && (
            <div className="vp-pair">
              <Frames title="起点" max={duration(e)} value={start} change={begin} />
              <Frames title="终点" min={1} max={duration(e)} value={end} change={finish} />
            </div>
          )}
          <small>
            范围内 {range.length} 镜。锁定或只选中一部分的镜头仅供分析。
            {!range.length ? '请明确目标。' : range.length > 40 ? '请缩小到 40 镜以内。' : ''}
          </small>
          {range.length > 40 ? (
            <p className="vp-error">一次最多核对 40 镜，请缩小范围。</p>
          ) : field !== 'read' && !editableRows.length ? (
            <p className="vp-error">该范围没有完整且未锁定的镜头。</p>
          ) : null}
          <div className="vp-strip">
            {range.map(({ shot: x, label, partial }) => {
              const reference = state.assets.find((f) => f.id === (x.media ?? x.reference))
              return (
                <div key={x.id}>
                  <div className="vp-reference">
                    <Thumb file={reference} studio={studio} />
                  </div>
                  <small>{label}</small>
                  <span>
                    {seconds(x.frames)} 秒 {x.locked || partial ? '· 只读' : ''}
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
  const items: StudioConversationItem[] = history.map((j) => {
        const reply = j.output as DirectorReply | undefined
        const stale = !!studio.draft || state.revision !== j.base
        return {
          id: j.id,
          created: j.created,
          conversation: j.conversation,
          text: j.recipe?.brief,
          content: <div className="studioTaskCard">
            <small>
              {j.label} · R{j.base} · {new Date(j.created).toLocaleTimeString()}
            </small>
            <p role="status" className={j.phase === 'failed' ? 'vp-error' : undefined}>
              {j.adoptedRevision ? '已应用 · R' + j.adoptedRevision : (reply?.answer ?? j.detail)}
            </p>
            {reply?.edits.map((edit) => (
              <div key={edit.shot} className="vp-take">
                <b>
                  {edit.label} · {editable[edit.field]}
                </b>
                <small>原　{edit.before === '' ? '空' : edit.before}</small>
                <div>新　{edit.after === '' ? '空' : edit.after}</div>
              </div>
            ))}
            {activeJob(j) && <button onClick={() => void perform('cancel', { id: j.id })}>停止</button>}
            {!!reply?.edits.length && !j.adoptedRevision && (
              <>
                <small>
                  涉及 {reply.edits.length} 镜。原媒体保留。
                  {reply.edits.some((x) => x.field === 'seconds')
                    ? '修改时长会移动之后的镜头和随镜声音。'
                    : '应用后请复核关联的声音、字幕和画面。'}
                </small>
                <button
                  className="outline"
                  disabled={stale || busy || textOnly || pending?.job === j.id}
                  onClick={() => void perform('approve', { job: j.id })}
                >
                  <Check />
                  {stale ? '较早的版本 · 只读' : '应用这组修改'}
                </button>
              </>
            )}
          </div>,
        }
  })
  const label = scopes[scope] + ' · ' + (scope === 'shot' ? s?.title ?? '请选择镜头' : e.name)
  return { panel, items, ready, submit, label }
}
