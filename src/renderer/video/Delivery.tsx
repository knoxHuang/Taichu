import { useEffect, useState } from 'react'
import type { DeliveryGroup, DeliveryProgress } from '../../shared/studio.ts'
import { deliveryRender, deliveryVersion, renderReview } from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'

type Pick = { episode: string; render: string; subtitles: boolean }

function Manifest({ groups, progress }: { groups: DeliveryGroup[]; progress?: DeliveryProgress }) {
  let number = 0
  return (
    <>
      {groups.map((group) => (
        <div key={group.files[0].name} className="vf-item">
          <b>{group.label}</b>
          <p>{group.detail}</p>
          {group.files.map((file) => {
            const status = progress?.states[number++]
            return (
              <div className="vf-line" key={file.name}>
                {progress && (
                  <span className={status === 'ready' ? 'vp-ok' : 'vp-review-note'}>
                    {status === 'ready' ? '已核验' : status === 'pending' ? '待核对' : '未开始'}
                  </span>
                )}
                <small>{file.name}</small>
              </div>
            )
          })}
          <details>
            <summary>文件摘要与字幕时段</summary>
            {group.files.map((file) => (
              <p key={file.name}>
                {file.name} · SHA-256 {file.id}
              </p>
            ))}
            <p>渲染任务 · {(group.selection as Pick).render}</p>
            <p>
              字幕时段（起始帧至结束帧，不含结束帧） ·{' '}
              {(group.evidence as { cues: number[][] }).cues
                .map(([start, end]) => start + '–' + end)
                .join('、') || '无'}
            </p>
          </details>
        </div>
      ))}
    </>
  )
}

export function Delivery({ studio: st, blocked }: { studio: Studio; blocked: boolean }) {
  const { scope, state, p } = st
  const [picked, choose] = useState<Pick[]>([])
  const [plan, preview] = useState<DeliveryGroup[]>()
  const [last, setLast] = useState<DeliveryProgress>()
  const [notice, show] = useState('')
  const [open, expand] = useState(false)
  const base = state!.revision
  useEffect(() => {
    if (!open) return
    let active = true
    void window.taichu
      .studio(scope(base), { method: 'deliveryStatus', command: crypto.randomUUID() })
      .then((reply) => {
        if (active) {
          setLast(reply.progress)
          show(reply.error ?? '')
        }
      })
    return () => {
      active = false
    }
  }, [open, scope, base])
  const files = last?.states.length ?? 0
  const done = last?.states.filter((x) => x === 'ready').length ?? 0
  function change(episode: string, next?: Pick) {
    const rest = picked.filter((x) => x.episode !== episode)
    choose(next ? [...rest, next] : rest)
    preview(undefined)
  }
  async function submit(resume = false) {
    const result = await st.perform(
      resume ? 'deliveryResume' : 'deliveryRun',
      resume ? last?.groups : plan,
    )
    if (result?.progress) {
      setLast(result.progress)
      preview(undefined)
      show('')
    }
  }
  const unavailable = blocked || !!st.draft
  return (
    <details className="vf-delivery" onToggle={(ev) => expand(ev.currentTarget.open)}>
      <summary>批量另存 · 选择剧集、版本和字幕</summary>
      {open && (
        <>
          {notice && <p role="status">{notice}</p>}
          {last && (
            <div className="vf-item">
              <div className="vf-line">
                <b>
                  上次交付 · 已核验 {done} / {files}
                </b>
                <button disabled={unavailable} onClick={() => void submit(true)}>
                  {done === files ? '核对原文件' : '核对并补做'}
                </button>
              </div>
              {last.message && (
                <p role="alert" className="vp-review-note">
                  {last.message}
                </p>
              )}
              <Manifest groups={last.groups} progress={last} />
            </div>
          )}
          <p>
            {st.draft
              ? '请先保存草稿。'
              : '每集可选一版。内嵌字幕取决于成片，附带的 SRT 与所选版本配对。'}
          </p>
          {p!.episodes.map((ep, i) => {
            const movies = state!.jobs.filter((job) => deliveryVersion(state!, ep.id, job))
            const pick = picked.find((x) => x.episode === ep.id)
            const current = deliveryRender(state!, ep)
            const selected = movies.find((j) => j.id === (pick?.render ?? current?.id))
            const label = i + 1 + ' · ' + ep.name
            function select(id: string) {
              const job = movies.find((j) => j.id === id)
              change(
                ep.id,
                job ? { episode: ep.id, render: id, subtitles: !!job.sidecar } : undefined,
              )
            }
            return (
              <div className="vf-line" key={ep.id}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!selected || unavailable}
                    checked={!!pick}
                    onChange={() => select(pick ? '' : (selected?.id ?? ''))}
                  />
                  {label}
                </label>
                <select
                  aria-label={label + ' 交付版本'}
                  disabled={!movies.length || unavailable}
                  value={pick?.render ?? ''}
                  onChange={(ev) => select(ev.target.value)}
                >
                  <option value="">{movies.length ? '不交付' : '无可用成片'}</option>
                  {movies.map((job) => (
                    <option key={job.id} value={job.id}>
                      V{deliveryVersion(state!, ep.id, job)} ·{' '}
                      {renderReview(state!, ep, job).eligible ? '当前规格' : '历史或其他规格'} ·{' '}
                      {(job.output as { burned?: boolean })?.burned ? '有字' : '无字'} ·{' '}
                      {job.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
                {pick && (
                  <label>
                    <input
                      type="checkbox"
                      aria-label={label + ' 附带字幕'}
                      disabled={unavailable || !selected?.sidecar}
                      checked={pick.subtitles}
                      onChange={() => change(ep.id, { ...pick, subtitles: !pick.subtitles })}
                    />
                    附 SRT
                  </label>
                )}
              </div>
            )
          })}
          {!plan ? (
            <button
              className="outline"
              disabled={unavailable || !picked.length}
              onClick={async () => {
                const rows = p!.episodes.flatMap((e) => picked.filter((x) => x.episode === e.id))
                preview((await st.perform('deliveryPlan', rows))?.delivery)
              }}
            >
              核对交付清单（{picked.length} 集）
            </button>
          ) : (
            <>
              <h3>本次清单 · 尚未另存</h3>
              <Manifest groups={plan} />
              <button className="primary" disabled={unavailable} onClick={() => void submit()}>
                选择目录并另存
              </button>
            </>
          )}
        </>
      )}
    </details>
  )
}
