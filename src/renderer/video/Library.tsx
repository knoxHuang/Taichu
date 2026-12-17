import { useState } from 'react'
import { Download, FileText, Music, RefreshCw, Upload } from 'lucide-react'
import { activeJob, type StudioAsset } from '../../shared/studio.ts'
import { shot, duration, seconds, bindMedia, importedMedia } from '../../shared/video.ts'
import { Thumb } from './Monitor.tsx'
import { type Studio } from './useStudio.ts'

export function Library({ studio }: { studio: Studio }) {
  const [picked, pick] = useState<string[]>([])
  const [filter, search] = useState('')
  const { state, selected } = studio
  const ordered = importedMedia(state?.assets ?? [], state?.jobs ?? [])
  const files =
    state?.assets.filter(
      (a) => !a.internal && a.name.toLowerCase().includes(filter.toLowerCase()),
    ) ?? []
  function use(a: StudioAsset) {
    if (!selected) {
      studio.addShot(a.id)
      return
    }
    studio.shotEdit(bindMedia(a, selected))
  }
  return (
    <div className="vp-pad">
      <input
        type="search"
        value={filter}
        onChange={(ev) => search(ev.target.value)}
        aria-label="搜索素材"
        placeholder="搜索素材"
      />
      <button
        onClick={() => void studio.perform('import')}
        disabled={studio.busy}
        className="outline"
      >
        <Upload />
        导入本机素材
      </button>
      {picked.length > 0 && (
        <div className="dd-result">
          <b>按选择顺序追加 {picked.length} 镜</b>
          {picked.map((id, i) => (
            <button
              key={id}
              title="从本批移除"
              onClick={() => pick(picked.filter((x) => x !== id))}
            >
              {i + 1} · {state?.assets.find((x) => x.id === id)?.name} ×
            </button>
          ))}
          <small>
            本批{' '}
            {seconds(
              picked.reduce(
                (n, id) => n + (state?.assets.find((a) => a.id === id)?.frames ?? 100),
                0,
              ),
            )}{' '}
            秒
          </small>
          <button
            className="outline"
            disabled={studio.busy}
            onClick={() => {
              const next = picked.map((id, i) => {
                const a = state!.assets.find((a) => a.id === id)!
                const s = shot(studio.e!.shots.length + i + 1)
                return {
                  ...s,
                  title:
                    a.name
                      .replace(/[\u0000-\u001f]/g, ' ')
                      .trim()
                      .slice(0, 120) || s.title,
                  media: id,
                  frames: a.frames ?? 100,
                  reference: a.kind === 'image' ? id : undefined,
                }
              })
              if (
                studio.e!.shots.length + next.length > 120 ||
                duration(studio.e!) + next.reduce((n, s) => n + s.frames, 0) > 15000
              ) {
                studio.warn('追加后超过 120 镜或 10 分钟，请缩小批次。')
                return
              }
              studio.edit((p) => p.episodes.find((e) => e.id === studio.e!.id)!.shots.push(...next))
              studio.shotSelect(next[0].id)
              pick([])
            }}
          >
            追加到本集末尾
          </button>
          <button onClick={() => pick([])}>清空选择</button>
        </div>
      )}
      {!files.length && (
        <p>
          {filter ? '没有匹配的素材，请修改搜索词。' : '可导入视频、静帧或声音。原件保持不变。'}
        </p>
      )}
      {selected && (
        <small className="vp-target">
          当前目标 · {selected.title}
          {selected.locked ? '（已锁定）' : ''}
        </small>
      )}
      {files.map((a) => (
        <div key={a.id} className="vp-asset">
          <div className="vp-toolbar">
            <span className="vp-thumbnail">
              {a.kind === 'audio' ? (
                <Music />
              ) : a.kind === 'subtitle' ? (
                <FileText />
              ) : (
                <Thumb file={a} studio={studio} />
              )}
            </span>
            <div className="cut">
              <b title={a.name}>
                {ordered.includes(a) ? ordered.indexOf(a) + 1 + ' · ' : ''}
                {a.name}
              </b>
              <small>
                {a.ext.toUpperCase()} ·{' '}
                {a.frames ? seconds(a.frames) + ' s' : (a.bytes / 1024).toFixed(0) + ' KB'}
              </small>
            </div>
          </div>
          {(a.kind === 'video' || a.kind === 'image') && (
            <button
              aria-pressed={picked.includes(a.id)}
              onClick={() =>
                pick(picked.includes(a.id) ? picked.filter((x) => x !== a.id) : [...picked, a.id])
              }
            >
              {picked.includes(a.id) ? '已选 · ' + (picked.indexOf(a.id) + 1) : '加入批次'}
            </button>
          )}
          <details>
            <summary>引用与来源</summary>
            <small>
              {a.origin} · {a.sha.slice(0, 12)}
            </small>
            {studio.p?.episodes.map((ep) => {
              const refs = ep.shots
                .filter((x) => [x.media, x.voice, x.reference].includes(a.id))
                .map((s) => s.title)
              const tracks = ep.sounds.filter((t) => t.asset === a.id).length
              return refs.length || tracks ? (
                <p key={ep.id}>
                  {ep.name} · {refs.join('、')} {tracks ? tracks + ' 条音轨' : ''}
                </p>
              ) : null
            })}
            {state?.jobs
              .filter((j) => j.media === a.id)
              .map((j) => (
                <p key={j.id}>
                  {j.label} · {j.provider} · {j.id.slice(0, 8)}
                </p>
              ))}
          </details>
          <div className="vp-toolbar">
            {a.kind !== 'subtitle' && (selected || a.kind !== 'audio') && (
              <button disabled={selected?.locked || studio.busy} onClick={() => use(a)}>
                {a.kind === 'audio' ? '用作对白' : selected ? '替换画面' : '添加为镜头'}
              </button>
            )}
            {(a.kind === 'image' || a.kind === 'video') && selected && (
              <button disabled={studio.busy} onClick={() => studio.addShot(a.id)}>
                加一镜
              </button>
            )}
            <div className="grow" />
            {a.kind !== 'subtitle' && (
              <button
                title="用原件修复工作区副本"
                disabled={studio.busy}
                onClick={() => void studio.perform('import', { restore: a.id })}
              >
                <RefreshCw />
              </button>
            )}
            <button title="另存素材" onClick={() => void studio.perform('deliver', { id: a.id })}>
              <Download />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

const phases = {
  queued: '排队',
  running: '处理中',
  checking: '核验中',
  ready: '已完成',
  failed: '失败',
  cancelled: '已取消',
  unknown: '结果未知',
}
export function Jobs({ studio }: { studio: Studio }) {
  return (
    <div className="vp-pad">
      <small>制作记录 · 服务费上限 ¥0</small>
      {!studio.state?.jobs.length && <p>暂无任务</p>}
      {studio.state?.jobs.map((j) => (
        <div className="vp-take" key={j.id}>
          <strong>{j.label}</strong>
          <div className="vp-toolbar">
            <small>
              {phases[j.phase]} · {j.provider}
            </small>
            <div className="grow" />
            {activeJob(j) && !j.parent && (
              <button onClick={() => void studio.perform('cancel', { id: j.id })}>取消</button>
            )}
          </div>
          {activeJob(j) && <progress value={j.progress} max={100} />}
          {j.phase === 'unknown' && (
            <small className="vp-warning">回执未确认。请先核对原任务，避免重复提交。</small>
          )}
          <span className={j.phase === 'failed' ? 'vp-error' : ''}>{j.detail}</span>
          <small>
            {new Date(j.created).toLocaleString()} ·{' '}
            {j.ended ? Math.round((j.ended - j.created) / 100) / 10 + ' 秒' : j.progress + '%'}
          </small>
          {typeof j.recipe?.request?.model === 'string' && (
            <small>
              {j.recipe.request.model} ·{' '}
              {j.provider === 'Wan'
                ? '按原号查询'
                : j.recipe.request.recovery === 'manual'
                  ? '外部结果需人工核对'
                  : '本机制作'}
            </small>
          )}
          <details>
            <summary>技术详情</summary>
            <pre>
              {JSON.stringify(
                {
                  command: j.command,
                  id: j.id,
                  base: j.base,
                  service: j.external,
                  signature: j.signature,
                  media: j.media,
                  sidecar: j.sidecar,
                  parent: j.parent,
                  retryOf: j.retryOf,
                  recovery: j.provider === 'Wan' ? '按原号查询' : j.recipe?.request?.recovery,

                  recipe: j.recipe,
                  output: j.output,
                  cost: j.cost,
                },
                null,
                2,
              )}
            </pre>
          </details>
          {['unknown', 'cancelled'].includes(j.phase) &&
            j.external === j.id &&
            j.recipe?.request?.recovery === 'manual' &&
            (studio.state?.jobs.some((x) => x.retryOf === j.id && x.phase === 'ready') ? (
              <small>已关联手工导入件。原服务状态仍未知。</small>
            ) : (
              <form
                onSubmit={(ev) => {
                  ev.preventDefault()
                  const form = new FormData(ev.currentTarget)
                  void studio.perform('linkResult', {
                    job: j.id,
                    media: form.get('media'),
                    reason: form.get('reason'),
                  })
                }}
              >
                <small>请先按原号向服务方核对，再导入相同规格原件。不会重新提交或自动采用。</small>
                <select aria-label="关联已导入的原件" required name="media" defaultValue="">
                  <option value="">选择导入件</option>
                  {importedMedia(studio.state!.assets, studio.state!.jobs)
                    .filter((a) => a.kind === j.recipe?.request?.kind)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {a.id.slice(0, 8)}
                      </option>
                    ))}
                </select>
                <input
                  aria-label="人工核对依据"
                  placeholder="核对依据"
                  required
                  maxLength={300}
                  name="reason"
                />
                <button disabled={studio.busy}>记录人工核对</button>
              </form>
            ))}
          {j.method === 'generate' &&
            j.phase === 'unknown' &&
            (studio.state?.jobs.some((x) => x.retryOf === j.id && x.phase === 'ready') ? (
              <small>原结果已取回</small>
            ) : (
              <button
                className="outline"
                disabled={
                  studio.busy || studio.state?.jobs.some((x) => x.retryOf === j.id && activeJob(x))
                }
                onClick={() => void studio.perform('recover', { job: j.id })}
              >
                核对原任务
              </button>
            ))}
          {j.media && j.method !== 'context' && (
            <button
              className="outline"
              onClick={() => void studio.perform('deliver', { id: j.media })}
            >
              <Download />
              另存结果
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
