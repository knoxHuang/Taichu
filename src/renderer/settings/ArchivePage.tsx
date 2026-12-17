import { useState } from 'react'
import { ChevronDown, Folder, ListFilter, Search } from 'lucide-react'
import type { ArchiveGroup, ArchiveEntry } from '../../desktop/bridge.ts'
import { nameOf, scope } from '../workspace.ts'

type Props = {
  groups: ArchiveGroup[]
  busy: boolean
  change: (group: ArchiveGroup, entry: ArchiveEntry, action: 'restore' | 'delete') => void
}
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const label = (g: ArchiveGroup) => (g.temporary ? '临时对话' : nameOf(g))

export function ArchivePage({ groups, busy, change }: Props) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [workspace, setWorkspace] = useState('')
  const q = query.trim().toLowerCase()
  const matches = groups
    .filter((g) => !workspace || scope(g) === workspace)
    .map((g) => ({
      ...g,
      entries: g.entries.filter(
        (e) =>
          e.title.toLowerCase().includes(q) && (kind === 'all' || (kind === 'plan') === e.plan),
      ),
    }))
    .filter((g) => g.entries.length)
  return (
    <section className="settingsPage archivePage">
      <h1>已归档的会话</h1>
      <p>查找最近工作区里的会话，取消归档后可在侧栏继续对话。</p>
      <div className="archiveFilters">
        <label>
          <Search />
          <input
            type="search"
            aria-label="搜索已归档的会话"
            placeholder="搜索已归档的会话"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          <ListFilter />
          <select aria-label="会话类型" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="all">全部会话</option>
            <option value="plan">含计划模式</option>
            <option value="normal">普通会话</option>
          </select>
          <ChevronDown />
        </label>
        <label>
          <Folder />
          <select
            aria-label="筛选工作区"
            value={workspace}
            onChange={(e) => setWorkspace(e.target.value)}
          >
            <option value="">所有工作区</option>
            {groups.map((g) => (
              <option key={scope(g)} value={scope(g)}>
                {label(g)}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      {!matches.length && (
        <p className="archiveEmpty">
          {q || workspace || kind !== 'all' ? '没有匹配的会话' : '暂无已归档的会话'}
        </p>
      )}
      {matches.map((g) => (
        <section key={scope(g)} className="archiveGroup" aria-label={label(g)}>
          <h2 className="line">
            <Folder />
            <span className="cut grow" title={g.temporary ? '退出后清除' : g.directory}>
              {label(g)}
            </span>
            <small>{g.entries.length} 个会话</small>
          </h2>
          {g.entries.map((e) => (
            <div key={e.id} className="archiveRow">
              <div className="grow">
                <div className="cut" title={e.title}>
                  {e.title}
                </div>
                {e.at ? (
                  <time dateTime={e.at}>{dateFormat.format(new Date(e.at))}</time>
                ) : (
                  <small>时间未记录</small>
                )}
              </div>
              <button disabled={busy} onClick={() => change(g, e, 'restore')}>
                取消归档
              </button>
              <button className="danger" disabled={busy} onClick={() => change(g, e, 'delete')}>
                删除
              </button>
            </div>
          ))}
        </section>
      ))}
    </section>
  )
}
