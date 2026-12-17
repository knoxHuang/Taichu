import { Box, Monitor, Puzzle, Search } from 'lucide-react'
import type { StudioView } from '../ui/StudioSlot.tsx'
import { useState } from 'react'
import { compatible } from '../../shared/controls.ts'
import type { Snapshot } from '../../shared/protocol.ts'
import { capabilityInfo, type Capability } from '../ui/labels.ts'

export function display(p: Capability) {
  if (p.unavailable === 'load') return '加载失败'
  if (p.unavailable === 'dependency') return '等待依赖'
  if (!p.enabled) return '已停用'
  return p.ready ? '已就绪' : '等待视图'
}

export function Toggle({
  s,
  p,
  report,
}: {
  s: Snapshot
  p: Capability
  report: (text: string) => void
}) {
  const [pending, setPending] = useState(false)
  async function toggle() {
    setPending(true)
    try {
      const result = await window.taichu.extension({
        workspaceId: s.workspaceId,
        generation: p.generation,
        op: p.enabled ? 'disable' : 'enable',
      })
      report(result.error ?? '')
    } catch {
      report('操作未完成，请检查工作区后重试。')
    } finally {
      setPending(false)
    }
  }
  return (
    <button className="outline" disabled={pending} onClick={toggle}>
      {p.enabled ? '停用' : '启用'}
    </button>
  )
}

export function SavedTool({ s, report }: { s: Snapshot; report: (text: string) => void }) {
  const saved = s.tool
  if (!saved) return null
  const binding = s.extensions?.find((p) => compatible(saved, p))
  return (
    <div className="line saved">
      <span>
        Pi · {binding && binding.kind !== 'record' ? binding.control.label : saved.action}
        {!binding?.ready ? ' · 暂不可用' : ''}
      </span>
      <button
        onClick={() =>
          window.taichu
            .extension({ op: 'forget', workspaceId: s.workspaceId, command: crypto.randomUUID() })
            .then((r) => report(r.error ?? '已删除工具。'))
        }
      >
        删除工具
      </button>
    </div>
  )
}

export function Catalog({
  s,
  temporary,
  capabilities,
  views,
  canOpen,
  open,
}: {
  s?: Snapshot
  temporary?: boolean
  capabilities: Capability[]
  views: ReadonlyMap<string, StudioView>
  canOpen: (p: Capability) => boolean
  open: (p: Capability) => void
}) {
  const [filter, setFilter] = useState('')
  const [message, report] = useState('')
  const query = filter.trim().toLowerCase()
  const matches = capabilities.filter((p) =>
    [capabilityInfo(p).title, p.id, p.action].some((value) => value.toLowerCase().includes(query)),
  )
  return (
    <section className="catalog" aria-label="能力中心">
      <div className="line catalogHeading">
        <h1>能力中心</h1>
        <small>已接入 {capabilities.length} 项</small>
        <div className="grow" />
        {!!capabilities.length && (
          <label className="search">
            <Search />
            <input
              aria-label="搜索能力"
              placeholder="搜索名称或能力包"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
        )}
      </div>
      {message && <div role="status">{message}</div>}
      {s?.diagnostics?.map((d, i) => (
        <p role="alert" key={i}>
          {d}
        </p>
      ))}
      {!capabilities.length && !s?.tool && (
        <div className="empty">
          <Puzzle />
          <h2>尚未接入能力包</h2>
          {!s || temporary ? (
            <p>打开或新建工作区，查看已接入的能力。</p>
          ) : (
            <p>当前工作区没有可管理的能力包。</p>
          )}
        </div>
      )}
      {query && !matches.length && <p className="empty">未找到匹配能力</p>}
      {s &&
        matches.map((p) => {
          const { title, description } = capabilityInfo(p)
          const view = p.kind === 'studio' ? views.get(p.id) : undefined
          const Icon =
            p.kind === 'canvas' ? Monitor : p.kind === 'record' ? Box : (view?.Icon ?? Puzzle)
          return (
            <article
              key={p.id}
              className="capability"
              aria-label={title + ' · ' + (view?.name ?? p.id)}
            >
              <div className="capIcon">
                <Icon />
              </div>
              <div className="capSummary">
                <div className="line">
                  <h2>{title}</h2>
                  <small
                    className={
                      p.ready ? 'ready' : p.enabled || p.unavailable === 'load' ? 'waiting' : ''
                    }
                  >
                    {display(p)}
                  </small>
                </div>
                <p>{description}</p>
                <small>
                  内置 · {view?.name ?? p.id}　v{p.version}
                </small>
              </div>
              <div className="line capActions">
                <button
                  className="enter"
                  aria-label={'进入' + title}
                  disabled={!canOpen(p)}
                  onClick={() => open(p)}
                >
                  进入
                </button>
                <Toggle s={s} p={p} report={report} />
              </div>
              <details>
                <summary>详情</summary>
                <div className="line">
                  <small>依赖</small>
                  {p.requires.join('、') || '无'}
                </div>
                <div className="line">
                  <small>权限</small>
                  {p.kind === 'studio'
                    ? '编辑工作区工程'
                    : p.kind === 'canvas'
                      ? '仅调整预览'
                      : '只发布独立文本结果'}
                </div>
                {p.kind !== 'studio' && (
                  <div className="line">
                    <small>输入</small>
                    {p.kind === 'record' ? 'JSON' : p.control.label + ' · ' + p.min + '–' + p.max}
                  </div>
                )}
              </details>
            </article>
          )
        })}
      {s?.tool && (
        <section className="savedTools">
          <h2>已保存工具</h2>
          <SavedTool s={s} report={report} />
        </section>
      )}
    </section>
  )
}
