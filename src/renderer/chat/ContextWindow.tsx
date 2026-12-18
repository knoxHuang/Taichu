import { useId } from 'react'
import { tokenCount, type Snapshot } from '../../shared/protocol.ts'
import type { Chat } from './useChat.ts'
import type { turnInfo } from './TurnInfo.tsx'

type Info = ReturnType<typeof turnInfo>
const tokens = (n: number) => (n >= 1000 ? +(n / 1000).toFixed(1) + 'K' : String(n))

type Meter = {
  ratio?: number
  level: 'normal' | 'warning' | 'high' | 'unknown'
  label: string
  amount: string
  remaining?: string
  exact?: string
  source?: string
}

export function contextWindow(chat: Chat, info: Info, s?: Snapshot, modelLimit?: number): Meter {
  const unavailable = (label: string, amount: string): Meter => ({
    level: 'unknown',
    label,
    amount,
  })
  if (info.local) return unavailable('不发模型', '本轮在本机处理，不请求模型。')
  if (info.mode === 'blocked') return unavailable(info.rule, info.details)

  const last = chat.turns.at(-1)
  const reading = s?.contextUsage?.[chat.thread]
  const matched = s?.agent && last && reading?.turn === last.id
  const runtime = matched ? tokenCount(reading.limit) : undefined
  const limit = runtime ?? tokenCount(modelLimit)
  const capacity = limit ? '窗口容量 ' + tokens(limit) + ' Token' : '窗口容量未提供'
  // Zero describes an empty conversation only. A missing receipt is never a zero reading.
  const used = !last && !chat.pending ? 0 : matched ? tokenCount(reading.used) : undefined
  if (used === undefined)
    return unavailable(chat.pending ? '等待模型返回用量' : '暂无用量记录', capacity)
  if (!limit || used > limit)
    return used === 0
      ? unavailable('已用 0 Token', capacity)
      : unavailable('容量未知', '上次请求使用 ' + tokens(used) + ' Token，窗口容量未知。')
  const ratio = used / limit
  const percent = Math.floor((100 * used) / limit)
  const tiny = ratio > 0 && ratio < 0.01
  const nearFull = ratio > 0.99 && ratio < 1
  const taken = tiny ? '<1%' : nearFull ? '>99%' : percent + '%'
  const left = tiny ? '>99%' : nearFull ? '<1%' : 100 - percent + '%'
  return {
    ratio,
    level: ratio >= 0.9 ? 'high' : ratio >= 0.7 ? 'warning' : 'normal',
    label: taken + ' 已用',
    remaining: '剩余 ' + left,
    amount: '已用 ' + tokens(used) + '，共 ' + tokens(limit) + ' Token',
    exact: used.toLocaleString('en-US') + ' / ' + limit.toLocaleString('en-US') + ' Token',
    source: runtime
      ? '上次请求 · ' + s?.agent?.name + ' 报告的窗口'
      : (last ? '上次请求' : '新对话') + ' · 模型标注容量',
  }
}

export function ContextButton({
  meter,
  info,
  active,
  show,
}: {
  meter: Meter
  info: Info
  active: boolean
  show: () => void
}) {
  const id = useId()
  return (
    <>
      <button
        type="button"
        className="icon contextButton"
        data-level={meter.level}
        aria-label="查看上下文"
        aria-description={info.label}
        aria-expanded={active}
        aria-describedby={id}
        onClick={show}
      >
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle
            cx="10"
            cy="10"
            r="7.8"
            stroke="currentColor"
            opacity={meter.ratio ? 0.25 : 0.8}
          />
          {meter.ratio !== undefined && meter.ratio > 0 && (
            <circle
              cx="10"
              cy="10"
              r="7.8"
              stroke="currentColor"
              pathLength="100"
              strokeDasharray={meter.ratio * 100 + ' 100'}
              transform="rotate(-90 10 10)"
            />
          )}
        </svg>
        {info.warn && info.history && <i />}
      </button>
      <div id={id} className="contextTip" role="tooltip">
        <small>{meter.ratio ? '上下文窗口 · 上次请求' : '上下文窗口'}</small>
        <b>
          {meter.label}
          {meter.remaining && '（' + meter.remaining + '）'}
        </b>
        <span>{meter.amount}</span>
      </div>
    </>
  )
}

export function ContextSummary({ meter }: { meter: Meter }) {
  return (
    <div className="contextSummary" data-level={meter.level}>
      <div className="line">
        <b>上下文窗口</b>
        <div className="grow" />
        <strong>{meter.label}</strong>
      </div>
      {meter.ratio !== undefined && (
        <div className="contextTrack">
          <div style={{ width: meter.ratio * 100 + '%' }} />
        </div>
      )}
      <div className="line">
        <p title={meter.exact}>{meter.amount}</p>
        {meter.remaining && <small>{meter.remaining}</small>}
      </div>
      {meter.source && <small>{meter.source}</small>}
    </div>
  )
}
