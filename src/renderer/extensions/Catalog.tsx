import {
  entrances,
  components,
  templates,
  type Entrance,
  type Entry,
  type LibraryAction,
} from '../../shared/composition.ts'
import { libraryCall, packIcons } from './libraryClient.ts'
import { nameOf } from '../workspace.ts'
import {
  Box,
  Monitor,
  Puzzle,
  Search,
  MessagesSquare,
  Layers,
  Settings,
  Plus,
  RotateCcw,
  Trash2,
  FolderOpen,
} from 'lucide-react'
import type { StudioView } from '../ui/StudioSlot.tsx'
import { useState } from 'react'
import { compatible } from '../../shared/controls.ts'
import type { Snapshot } from '../../shared/protocol.ts'
import { capabilityInfo, type Capability } from '../ui/labels.ts'

export function display(p: Capability) {
  if (p.unavailable === 'load') return '加载失败'
  if (p.unavailable === 'dependency') return '等待依赖'
  if (!p.enabled) return '已停用'
  return p.ready ? (p.kind === 'studio' ? '编辑器可打开' : '已就绪') : '等待视图'
}

export function Toggle({
  s,
  p,
  report,
  guard,
}: {
  guard?: (ids: string[]) => boolean
  s: Snapshot
  p: Capability
  report: (text: string) => void
}) {
  const [pending, setPending] = useState(false)
  async function toggle() {
    if (p.enabled) {
      const all = [...(s.extensions ?? []), ...(s.studios ?? [])]
      const affected = new Set([p.id])
      for (const id of affected)
        for (const x of all) if (x.enabled && x.requires.includes(id)) affected.add(x.id)
      if (guard && !guard([...affected])) return
      const deps = all
        .filter((x) => x.id !== p.id && affected.has(x.id))
        .map((x) => capabilityInfo(x).title)
      const running = s.running?.filter((x) =>
        all.some((d) => affected.has(d.id) && d.generation === x.generation),
      ).length
      if (
        (running || deps.length) &&
        !window.confirm(
          '停用' +
            capabilityInfo(p).title +
            '？' +
            (deps.length ? '同时停用 ' + deps.join('、') + '。' : '') +
            (running ? '将撤销 ' + running + ' 个进行中任务。' : '') +
            '已保存的内容保留。',
        )
      )
        return
    }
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
  create,
  viewPage,
  viewPack,
  dirty,
  locked,
}: {
  create: () => void
  viewPage: (id: Entrance) => void
  viewPack: (id: string) => void
  dirty: string[]
  locked: boolean
  s?: Snapshot
  temporary?: boolean
  capabilities: Capability[]
  views: ReadonlyMap<string, StudioView>
  canOpen: (p: Capability) => boolean
  open: (p: Capability) => void
}) {
  const [filter, setFilter] = useState('')
  const [group, select] = useState('全部')
  const [pending, wait] = useState(false)
  const [message, report] = useState('')
  const query = filter.trim().toLowerCase()
  const matches = (...labels: string[]) =>
    labels.some((label) => label.toLowerCase().includes(query))
  const lib = s?.library
  const global = (Object.keys(entrances) as Entrance[]).filter((k) => matches(entrances[k], k))
  const professional = capabilities.filter((p) => matches(capabilityInfo(p).title, p.id, p.action))
  const local = lib?.entries.filter((p) => !p.removed && matches(p.name, p.id)) ?? []
  const bin = lib?.entries.filter((p) => p.removed) ?? []
  const scope = temporary ? '临时会话' : s ? nameOf(s) : '当前工作区'
  const all = group === '全部'
  const parts = [
    {
      name: '内置入口',
      scope: '所有工作区',
      count: global.length,
      enabled: global.filter((k) => !lib?.hidden.includes(k)).length,
    },
    {
      name: '专业能力',
      scope,
      count: professional.length,
      enabled: professional.filter((p) => p.enabled).length,
    },
    {
      name: '我的能力包',
      scope,
      count: local.length,
      enabled: local.filter((p) => p.enabled).length,
    },
  ]
  const selected = parts.filter((p) => all || p.name === group)
  const total = selected.reduce((n, p) => n + p.count, 0)
  const enabled = selected.reduce((n, p) => n + p.enabled, 0)
  function clean(ids: string[]) {
    if (dirty.some((id) => ids.includes(id))) {
      report('请先保存工程修改。')
      return false
    }
    return true
  }
  async function change(a: LibraryAction) {
    if (!s || pending) return
    if ((a.type === 'disableAll' || a.type === 'defaults') && dirty.length) {
      report('请先保存工程修改。')
      return
    }
    wait(true)
    const result = await libraryCall(s, a)
    if (result.cancelled) {
      wait(false)
      return
    }
    report(
      result.error ??
        (a.type === 'remove'
          ? '已移至回收站，未删除项目文件。'
          : a.type === 'restore'
            ? '已恢复，可重新启用。'
            : ''),
    )
    wait(false)
  }
  function row(
    id: string,
    name: string,
    desc: string,
    Icon: typeof Puzzle,
    active: boolean,
    enter: () => void,
    pack?: Entry,
  ) {
    return (
      <div className="capability managed" key={id}>
        <div className="capIcon">
          <Icon />
        </div>
        <div className="capSummary">
          <div className="line">
            <h2>{name}</h2>
            <small className={active ? 'ready' : ''}>{active ? '已启用' : '已停用'}</small>
          </div>
          <p>{desc}</p>
        </div>
        <div className="line capActions">
          {active && (
            <button className="enter" aria-label={'打开' + name} onClick={enter}>
              {pack?.kind === 'tool' ? '调用' : '打开'}
            </button>
          )}
          <button
            role="switch"
            aria-label={name}
            aria-checked={active}
            disabled={!lib || pending || locked}
            onClick={() => change({ type: 'switch', id, enable: !active })}
          >
            <i />
          </button>
        </div>
        {pack && (
          <details>
            <summary aria-label={name + '详情'}>更多</summary>
            <div className="line">
              <small>
                {pack.id} · {templates[pack.kind][0]}
              </small>
              {pack.parts.map((k) => components[k]).join('、')}
            </div>
            <div className="line">
              <button onClick={() => change({ type: 'reveal', id })}>
                <FolderOpen />
                在访达中显示
              </button>
              <button
                className="danger"
                disabled={pending}
                onClick={() => change({ type: 'remove', id })}
              >
                <Trash2 />
                移除能力包
              </button>
            </div>
          </details>
        )}
      </div>
    )
  }
  return (
    <section className="catalog" aria-label="能力管理器">
      <div className="catalogHeading">
        <div className="line">
          <h1>能力管理器</h1>
          <div className="grow" />
          <button className="primary" disabled={!lib} onClick={create}>
            <Plus />
            创建能力包
          </button>
        </div>
        <small>
          {group === '回收站' ? (
            '回收站 · 保留项目文件'
          ) : (
            <>
              已启用 {enabled} / {total} · {all ? scope : selected[0]?.scope}
            </>
          )}
        </small>
        <div className="line catalogFilter">
          <label className="search">
            <Search />
            <input
              aria-label="搜索能力"
              placeholder="搜索名称或包标识"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <div className="grow" />
          {!!bin.length && (
            <button
              aria-pressed={group === '回收站'}
              onClick={() => {
                select('回收站')
                setFilter('')
              }}
            >
              <Trash2 />
              回收站 {bin.length}
            </button>
          )}
          <button disabled={!lib || locked || pending} onClick={() => change({ type: 'defaults' })}>
            <RotateCcw />
            恢复默认
          </button>
        </div>
        <div className="line packTabs">
          {['全部', ...parts.map((p) => p.name)].map((g, i) => (
            <button
              key={g}
              aria-pressed={group === g}
              onClick={() => {
                select(g)
                report('')
              }}
            >
              {g}
              <small>{i ? parts[i - 1].count : parts.reduce((n, x) => n + x.count, 0)}</small>
            </button>
          ))}
        </div>
      </div>
      {message && <div role="status">{message}</div>}
      <div className="libraryScroll" key={group + query}>
        {s?.diagnostics?.map((v, i) => (
          <p key={i} role="alert">
            {v}
          </p>
        ))}
        {!lib && <p role="alert">本机能力目录尚未就绪，请检查 Core 连接。</p>}
        {group === '回收站' &&
          (!bin.length ? (
            <p>回收站为空</p>
          ) : (
            bin
              .filter((p) => matches(p.name, p.id))
              .map((p) => (
                <div className="line binEntry" key={p.id}>
                  <b>{p.name}</b>
                  <small>{p.id}</small>
                  <div className="grow" />
                  <button disabled={pending} onClick={() => change({ type: 'restore', id: p.id })}>
                    恢复
                  </button>
                </div>
              ))
          ))}
        {group !== '回收站' && query && !total && <p className="empty">未找到匹配能力</p>}
        {selected.map(({ name, scope, count }) =>
          count || !query ? (
            <section key={name}>
              {all && (
                <h3 className="line">
                  {name}
                  <div className="grow" />
                  <small>{scope}</small>
                </h3>
              )}
              {name === '内置入口' ? (
                global.map((id) =>
                  row(
                    id,
                    entrances[id],
                    {
                      home: '新对话、会话列表和历史记录',
                      assets: '浏览已发布的工作区产物',
                      settings: '通用偏好、模型、Agent 与归档',
                    }[id],
                    { home: MessagesSquare, assets: Layers, settings: Settings }[id],
                    !lib?.hidden.includes(id),
                    () => viewPage(id),
                  ),
                )
              ) : name === '我的能力包' ? (
                local.length ? (
                  local.map((p) =>
                    row(
                      p.id,
                      p.name,
                      templates[p.kind][1],
                      packIcons[p.kind],
                      p.enabled,
                      () => viewPack(p.id),
                      p,
                    ),
                  )
                ) : (
                  <p className="hint">可按需求或模板创建自己的能力包。</p>
                )
              ) : (
                <>
                  {!professional.length ? (
                    <p className="hint">尚未接入能力包</p>
                  ) : all ? (
                    <small>已接入 {professional.length} 项</small>
                  ) : null}
                  {s &&
                    professional.map((p) => {
                      const { title, description } = capabilityInfo(p)
                      const view = p.kind === 'studio' ? views.get(p.id) : undefined
                      const Icon =
                        p.kind === 'canvas'
                          ? Monitor
                          : p.kind === 'record'
                            ? Box
                            : (view?.Icon ?? Puzzle)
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
                                  p.ready
                                    ? 'ready'
                                    : p.enabled || p.unavailable === 'load'
                                      ? 'waiting'
                                      : ''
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
                            <Toggle s={s} p={p} report={report} guard={clean} />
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
                                {p.kind === 'record'
                                  ? 'JSON'
                                  : p.control.label + ' · ' + p.min + '–' + p.max}
                              </div>
                            )}
                          </details>
                        </article>
                      )
                    })}
                </>
              )}
            </section>
          ) : null,
        )}
        {s?.tool && (
          <section className="savedTools">
            <h2>已保存工具</h2>
            <SavedTool s={s} report={report} />
          </section>
        )}
      </div>
      <div className="line libraryFoot">
        <small className="grow">停用保留内容，管理器始终可用。</small>
        <button disabled={!lib || pending || locked} onClick={() => change({ type: 'disableAll' })}>
          只保留管理器
        </button>
      </div>
    </section>
  )
}
