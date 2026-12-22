import { PaneDivider } from '../ui/PaneDivider.tsx'
import { Ballot } from './Preparation.tsx'
import { createContext, useContext, useState, useRef, useEffect } from 'react'
import { Check, Download, Film, ChevronLeft, ChevronRight } from 'lucide-react'
import { activeJob } from '../../shared/studio.ts'
import {
  checkCut,
  currentRender,
  frameThreads,
  type FrameNote,
  deliveryRender,
  renderReview,
  dimensions,
  fps,
  aspectOptions,
  type Aspect,
  type Project,
  clock,
  duration,
  type Shot,
} from '../../shared/video.ts'
import { Dial, Field } from './Fields.tsx'
import { type Studio } from './useStudio.ts'

export const ReviewPrompt = createContext<(id: string, text: string, note: string) => void>(
  () => {},
)
function Playback({
  src,
  seek,
  position,
  ready,
}: {
  src: string
  seek?: { frame: number }
  position: (frame: number) => void
  ready: (active: boolean) => void
}) {
  useEffect(() => {
    if (seek && ref.current?.readyState) stepTo(seek.frame)
  }, [seek])
  function stepTo(n: number) {
    const video = ref.current
    if (!video) return
    video.pause()
    video.currentTime = Math.min((n + 0.25) / fps, Math.max(0, video.duration - 0.02))
  }
  const ref = useRef<HTMLVideoElement>(null)
  const [frame, show] = useState(0)
  const [error, failed] = useState(false)
  // A fresh URL bypasses Chromium's in-memory media buffer on entry and refocus.
  // This random value confers no permission. The protocol still validates the real scope.
  const [review, renew] = useState(() => crypto.randomUUID())
  const resumeAt = useRef(0)
  const onReady = useRef(ready)
  onReady.current = ready
  useEffect(() => {
    const video = ref.current!
    const blur = () => {
      resumeAt.current = video.currentTime
      video.pause()
      onReady.current(false)
    }
    const reload = () => {
      failed(false)
      renew(crypto.randomUUID())
    }
    window.addEventListener('blur', blur)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', reload)
      onReady.current(false)
    }
  }, [src])
  const onPosition = useRef(position)
  onPosition.current = position
  useEffect(() => {
    const v = ref.current!
    let id = 0
    const presented: VideoFrameRequestCallback = (_, info) => {
      const n = Math.round(info.mediaTime * fps)
      show(n)
      onPosition.current(n)
      id = v.requestVideoFrameCallback(presented)
    }
    id = v.requestVideoFrameCallback(presented)
    return () => v.cancelVideoFrameCallback(id)
  }, [])
  function step(delta: number) {
    const v = ref.current
    if (!v || !Number.isFinite(v.duration)) return
    v.pause()
    const next = Math.min(
      Math.round(v.duration * fps) - 1,
      Math.max(0, Math.floor(v.currentTime * fps + 0.0001) + delta),
    )
    v.currentTime = (next + 0.25) / fps
  }
  return (
    <>
      <video
        controls
        controlsList="nodownload"
        onLoadedMetadata={() => {
          if (resumeAt.current && ref.current) ref.current.currentTime = resumeAt.current
          else if (seek) stepTo(seek.frame)
        }}
        playsInline
        ref={ref}
        src={src + (src.includes('?') ? '&' : '?') + 'review=' + review}
        onLoadedData={() => ready(true)}
        onError={() => {
          failed(true)
          ready(false)
        }}
      />
      {error ? (
        <div role="alert">无法读取此版视频，请在素材中核对文件。</div>
      ) : (
        <div className="vp-toolbar vp-steps">
          <button title="审片上一帧" onClick={() => step(-1)}>
            <ChevronLeft />
          </button>
          <output className="vp-mono" aria-live="off">
            {clock(frame)}
          </output>
          <button title="审片下一帧" onClick={() => step(1)}>
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}

function Notes({
  studio: st,
  render,
  frame,
  seek,
  enabled,
}: {
  studio: Studio
  render: string
  frame: React.RefObject<number>
  seek: (n: number) => void
  enabled: boolean
}) {
  const [text, write] = useState('')
  const send = useContext(ReviewPrompt)
  const state = st.state!
  const e = st.e!
  const movie = state.jobs.find((j) => j.id === render)!
  const current = enabled && renderReview(state, e, movie).eligible
  const threads = frameThreads(state, e, movie)
  const entries = state.jobs.filter((j) => {
    if (j.method !== 'markFrame' || j.phase !== 'ready') return false
    const note = j.output as FrameNote
    return j.target === render || (current && note.episode === e.id && note.status === '待改')
  })
  const mark = async (status: '通过' | '待改') => {
    if (!enabled || frame.current < 0) return st.warn('请等待画面加载。')
    const r = await st.perform('markFrame', {
      episode: st.e!.id,
      render,
      frame: frame.current,
      status,
      text,
    })
    if (r?.job) write('')
  }
  return (
    <details className="vp-criteria">
      <summary>
        逐帧意见 · {entries.length} 条
        {current && ' · 待处理 ' + threads.filter((x) => !x.closed).length}
      </summary>
      {enabled ? (
        <>
          <textarea
            aria-label="本帧审片意见"
            rows={2}
            maxLength={500}
            placeholder="暂停到问题帧，写下修改意见"
            value={text}
            onChange={(ev) => write(ev.target.value)}
          />
          <div className="vp-wrap">
            <button disabled={st.busy} onClick={() => void mark('通过')}>
              本帧通过
            </button>
            <button disabled={st.busy || !text.trim()} onClick={() => void mark('待改')}>
              标为待改
            </button>
          </div>
        </>
      ) : (
        <small>旧版、未采用候选或未保存草稿仅供回看。</small>
      )}
      {entries.map((j) => {
        const n = j.output as FrameNote
        const item = threads.find((x) => x.id === j.id)
        const pos = j.target === render && !current ? n.frame : item ? item.frame : n.frame
        const shot = e.shots.find((s) => s.id === item?.shot)
        const history = state.jobs.filter(
          (x) =>
            (x.method === 'produce' && x.recipe?.request?.note === j.id) ||
            (x.target === j.id && ['reviewFrame', 'decideFrame'].includes(x.method)),
        )
        return (
          <div className="vp-frame-note" key={j.id}>
            {pos !== undefined ? (
              <button onClick={() => seek(pos)}>
                {clock(pos)} · {item?.verdict ?? n.status}
              </button>
            ) : (
              <b>待重新定位 · 原第 {n.frame} 帧</b>
            )}
            <p>{n.text}</p>
            {enabled && item && !item.closed && pos !== undefined && shot && !shot.locked && (
              <button onClick={() => send(shot.id, n.text, item.id)}>带到太初 AI</button>
            )}
            {item && (
              <details>
                <summary>
                  意见记录 · 原第 {n.frame} 帧 · {history.length} 次跟进
                </summary>
                <small>
                  原回放 {n.render.slice(0, 8)} · 媒体 {n.media.slice(0, 10)}
                </small>
                {history.map((x) => {
                  const rejected = state.jobs.find(
                    (a) => a.method === 'dismiss' && a.target === x.id,
                  )
                  return (
                    <p key={x.id}>
                      R{x.base} · {x.label} · {x.id.slice(0, 8)}
                      <br />
                      {x.method === 'produce'
                        ? rejected
                          ? '已拒绝'
                          : x.adoptedRevision
                            ? '已采用 R' + x.adoptedRevision
                            : x.detail
                        : (x.output as { reason?: string } | undefined)?.reason}
                    </p>
                  )
                })}
              </details>
            )}
            {current && item && (
              <FrameDecisionForm
                key={[j.id, item.proof?.id, item.decision?.id, state.revision].join('/')}
                studio={st}
                item={item}
                frame={frame}
                render={render}
              />
            )}
          </div>
        )
      })}
    </details>
  )
}
function FrameDecisionForm({
  studio,
  item,
  frame,
  render,
}: {
  studio: Studio
  item: ReturnType<typeof frameThreads>[number]
  frame: React.RefObject<number>
  render: string
}) {
  const [reason, write] = useState('')
  const blocked = studio.busy || studio.conflict || !reason.trim()
  const target = { episode: studio.e!.id, note: item.id, render, reason }
  const previous = item.decision?.id ?? null
  const canDecide = item.current && item.evidence?.decision === previous
  const inspect = () => {
    const n = frame.current
    if (n < 0) return studio.warn('请等待画面加载。')
    const relocate = item.frame !== n
    if (relocate && !confirm('将这条意见重新定位到当前第 ' + n + ' 帧？原意见和依据会保留。'))
      return
    void studio.perform('reviewFrame', {
      ...target,
      previous: item.proof?.id ?? null,
      decision: previous,
      frame: n,
      relocate,
    })
  }
  return (
    <details open={!item.closed}>
      <summary>{item.closed ? '已处理 · ' + item.verdict : '人工复审与决定'}</summary>
      {item.current && <p>复审 · {item.evidence?.reason}</p>}
      {item.verdict && (
        <p>
          {item.verdict} · {item.choice?.reason}
        </p>
      )}
      <small>
        {canDecide
          ? '写明决定理由。关闭意见不会自动采用或导出。'
          : '暂停到要核对的画面，写下实际观察。'}
      </small>
      <textarea
        aria-label="逐帧复审或决定理由"
        maxLength={500}
        rows={2}
        value={reason}
        onChange={(ev) => write(ev.target.value)}
      />
      <div className="vp-wrap">
        <button disabled={blocked} onClick={inspect}>
          记录本帧复审
        </button>
        {canDecide &&
          ['关闭', '退回', '例外'].map((verdict) => (
            <button
              key={verdict}
              disabled={blocked}
              onClick={() =>
                void studio.perform('decideFrame', {
                  ...target,
                  previous,
                  evidence: item.proof?.id,
                  verdict,
                })
              }
            >
              {verdict === '例外' ? '保留例外' : verdict + '意见'}
            </button>
          ))}
      </div>
    </details>
  )
}

export function Review({ studio, open }: { studio: Studio; open: (s: Shot) => void }) {
  const { p, e, state, edit, perform } = studio
  const fit = p?.fit ?? 'cover'
  const [resume] = useState(() => {
    const saved = studio.lastReview.current
    return saved && saved.episode === e?.id && saved.revision === state?.revision
      ? saved
      : undefined
  })
  const [verified, verify] = useState('')
  const [version, choose] = useState(resume?.id ?? '')
  const frame = useRef(-1)
  const [seek, jump] = useState<{ id: string; frame: number } | undefined>(resume)
  const selectedId = useRef('')
  const [accepted, approved] = useState('')
  if (!e || !p || !state) return null
  const rough = dimensions(p.aspect, 540),
    final = dimensions(p.aspect, p.resolution)
  const renders = state.jobs.filter((j) => j.method === 'render' && j.target === e.id && j.media)
  const current =
    renders.find((j) => j.id === version) ??
    deliveryRender(state, e) ??
    renders.find((j) => currentRender(state, e, j)) ??
    renders[0]
  if (selectedId.current !== current?.id) {
    frame.current = -1
    selectedId.current = current?.id ?? ''
  }
  const playable = current && verified === current.id
  const bound = !!playable && !studio.draft && currentRender(state, e, current)
  const audit = current && renderReview(state, e, current)
  const pending = frameThreads(state, e, current).filter((x) => !x.closed).length
  const last =
    current && state.jobs.find((j) => j.method === 'reviewCut' && j.target === current.id)
  const production = current?.parent
    ? state.jobs.find((j) => j.id === current.parent && j.method === 'produce')
    : undefined
  const adopted = !!production && bound
  const earlier = !bound && (!!studio.draft || current?.base !== state.revision)
  const sourceName = !current
    ? ''
    : (bound ? '当前工程' : production && !earlier ? '未采用候选' : '历史回放') +
      ' · ' +
      (current.recipe?.request?.draft ? '草片' : '成片') +
      ' · R' +
      current.base
  const findings = checkCut(p, e, state.assets, state.jobs)
  const scope = JSON.stringify([state.revision, findings])
  const review = accepted === scope
  const bad = findings.some((i) => i.level === 'error')
  const active = state.jobs.find((j) => j.method === 'render' && j.target === e.id && activeJob(j))
  const render = async (draft: boolean) => {
    const reply = await perform('render', {
      draft,
      burn: p.captions.enabled && p.captions.burn !== false,
      episode: e.id,
      review,
      fit,
    })
    if (reply?.job) choose(reply.job)
  }
  return (
    <div className="vp-review">
      <div className="vp-player">
        {current?.media ? (
          <Playback
            key={current.id}
            src={studio.url(current.media)}
            ready={(ok) => verify(ok ? current.id : '')}
            position={(n) => {
              frame.current = n
              studio.lastReview.current = {
                episode: e.id,
                revision: state.revision,
                id: current.id,
                frame: n,
              }
            }}
            seek={seek?.id === current.id ? seek : undefined}
          />
        ) : (
          <div className="vp-center">
            <Film />
            <h3>连续看完整集</h3>
            <p>先生成一版带字幕和混音的草片。</p>
          </div>
        )}
        {current && (
          <div className="vp-toolbar">
            <select
              aria-label="回放版本"
              value={current.id}
              onChange={(ev) => {
                const selected = { id: ev.target.value, frame: Math.max(0, frame.current) }
                studio.lastReview.current = { episode: e.id, revision: state.revision, ...selected }
                jump(selected)
                choose(ev.target.value)
              }}
            >
              {renders.map((j) => (
                <option key={j.id} value={j.id}>
                  R{j.base} · {j.label} ·{' '}
                  {j.sidecar ? (j.recipe?.request?.burn ? '含字幕' : '外挂字幕') : '无字幕'} ·{' '}
                  {new Date(j.ended!).toLocaleTimeString()}
                </option>
              ))}
            </select>
            {earlier ? (
              <small className="vp-error">较早版本</small>
            ) : (
              production && <small>{adopted ? '已采用工程' : '候选'}</small>
            )}
          </div>
        )}
      </div>
      <PaneDivider side="right" variable="--review-width" label="调整审片面板宽度" />
      <div className="vp-pad">
        <div className="vp-export">
          <h3>整集审看</h3>
          {current && (
            <>
              <b className={bound ? 'vp-ok' : 'vp-review-note'}>{sourceName}</b>
              <small>
                回放 {current.id.slice(0, 8)} · {current.media?.slice(0, 10)}
                {current.sidecar && ' · SRT ' + current.sidecar.slice(0, 10)}
                {pending > 0 && ' · 未处理意见 ' + pending + ' 条'}
              </small>
              {!playable && <small>尚未核对回放文件，暂不能记入复审。</small>}
              {playable && audit && !studio.draft && (
                <small className={audit.reviewed ? 'vp-ok' : 'vp-review-note'}>
                  {audit.label}
                  {audit.changed.length ? ' · 第 ' + audit.changed.join('、') + ' 镜' : ''}
                </small>
              )}
              {playable && audit?.eligible && !studio.draft && (
                <details key={current.id + state.revision}>
                  <summary>人工复审 · 记录整集意见</summary>
                  <small>仅记录本次看片，不会采用候选或关闭逐帧意见。</small>
                  {last?.output != null && (
                    <p>上次意见 · {(last.output as { reason: string }).reason}</p>
                  )}
                  <form
                    onSubmit={async (event) => {
                      event.preventDefault()
                      const form = event.currentTarget
                      const reason = new FormData(form).get('reason')
                      if (
                        (
                          await perform('reviewCut', {
                            episode: e.id,
                            render: current.id,
                            previous: last?.id ?? null,
                            reason,
                          })
                        )?.job
                      )
                        form.reset()
                    }}
                  >
                    <textarea name="reason" required maxLength={500} aria-label="整集复审意见" />
                    <button type="submit" disabled={studio.busy || studio.conflict}>
                      记录已复审
                    </button>
                  </form>
                </details>
              )}
              <div className="vp-wrap">
                <button
                  className="outline"
                  title={'另存' + sourceName}
                  disabled={studio.busy || !!studio.draft}
                  onClick={() => void perform('deliver', { id: current.media })}
                >
                  <Download />
                  另存 MP4
                </button>
                {current.sidecar && (
                  <button
                    disabled={studio.busy || !!studio.draft}
                    onClick={() => void perform('deliver', { id: current.sidecar })}
                  >
                    另存 SRT
                  </button>
                )}
              </div>
              <small>
                {studio.draft
                  ? '当前有未保存修改，请保存后重新合成。'
                  : bound
                    ? '另存当前回放，不会发布。'
                    : '另存的是所选回放，当前工程不会被替换。'}
              </small>
            </>
          )}
        </div>
        {playable && <Ballot key={'ballot' + current.id} st={studio} job={current} />}
        {current && (
          <Notes
            key={current.id}
            studio={studio}
            render={current.id}
            frame={frame}
            enabled={bound}
            seek={(n) => jump({ id: current.id, frame: n })}
          />
        )}
        <small>
          {e.shots.length} 镜　 {clock(duration(e))}　 {p.aspect ?? '9:16'}
        </small>
        <div className="vp-pair">
          <Field title="画幅">
            <select
              value={p.aspect ?? '9:16'}
              onChange={(ev) =>
                edit((d) => {
                  d.aspect = ev.target.value as Aspect
                })
              }
            >
              {aspectOptions.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </Field>
          <Field title="成片短边">
            <select
              value={p.resolution ?? 1080}
              onChange={(ev) =>
                edit((d) => {
                  d.resolution = +ev.target.value as 720 | 1080
                })
              }
            >
              <option value={720}>720 px</option>
              <option value={1080}>1080 px</option>
            </select>
          </Field>
        </div>
        <Field title="全剧调色">
          <select
            value={p.grade ?? 'original'}
            onChange={(ev) =>
              edit((d) => {
                d.grade = ev.target.value as Project['grade']
              })
            }
          >
            <option value="original">原色</option>
            <option value="cool">冷蓝</option>
            <option value="warm">暖调</option>
          </select>
        </Field>
        <Field title="画面适配">
          <select
            value={fit}
            onChange={(ev) =>
              edit((d) => {
                d.fit = ev.target.value as typeof fit
              })
            }
          >
            <option value="cover">居中铺满</option>
            <option value="contain">保留全画面</option>
          </select>
        </Field>
        <label>
          <input
            type="checkbox"
            checked={p.captions.enabled}
            onChange={(ev) =>
              edit((d) => {
                d.captions.enabled = ev.target.checked
              })
            }
          />{' '}
          生成 SRT 字幕
        </label>
        {p.captions.enabled && (
          <>
            <label>
              <input
                type="checkbox"
                checked={p.captions.burn !== false}
                onChange={(ev) =>
                  edit((d) => {
                    d.captions.burn = ev.target.checked
                  })
                }
              />{' '}
              将字幕烧录到画面
            </label>
            <Dial
              title="字幕字号"
              min={28}
              max={72}
              unit=" px"
              value={p.captions.size}
              set={(size) =>
                edit((d) => {
                  d.captions.size = size
                })
              }
            />
            <Dial
              title="底部留白"
              min={5}
              max={38}
              value={p.captions.bottom}
              set={(bottom) =>
                edit((d) => {
                  d.captions.bottom = bottom
                })
              }
            />
            <div className="vp-wrap">
              {(['white', 'yellow'] as const).map((c, i) => (
                <button
                  key={c}
                  aria-pressed={p.captions.color === c}
                  onClick={() =>
                    edit((d) => {
                      d.captions.color = c
                    })
                  }
                >
                  {i ? '暖黄' : '白色'}
                </button>
              ))}
            </div>
          </>
        )}
        <h4>成片检查 · {findings.length}</h4>
        {findings.length === 0 ? (
          <span className="vp-ok">
            <Check />
            引用与时长检查通过
          </span>
        ) : (
          findings.map((f, i) => {
            const target = e.shots.find((s) => s.id === f.id)
            return (
              <button
                className={f.level === 'error' ? 'vp-error' : 'vp-review-note'}
                disabled={!target}
                key={i}
                onClick={() => target && open(target)}
              >
                {target?.title}　{f.message}
              </button>
            )
          })
        )}
        {!bad && !!findings.length && (
          <label>
            <input
              type="checkbox"
              checked={review}
              onChange={(ev) => approved(ev.target.checked ? scope : '')}
            />{' '}
            我已复核以上提示
          </label>
        )}
        {bad ? (
          <p className="vp-error">先处理阻断项，再合成成片。</p>
        ) : findings.length > 0 && !review ? (
          <small>请先复核提示并勾选确认。</small>
        ) : null}
        {active ? (
          <div>
            <progress value={active.progress} max={100} />
            <p>{active.detail}</p>
            <button onClick={() => void perform('cancel', { id: active.id })}>停止渲染</button>
          </div>
        ) : (
          <div className="vp-pair">
            <button
              className="outline"
              disabled={studio.busy || !e.shots.length}
              onClick={() => void render(true)}
            >
              渲染草片
            </button>
            <button
              className="primary"
              disabled={studio.busy || bad || (!!findings.length && !review)}
              onClick={() => void render(false)}
            >
              合成成片
            </button>
          </div>
        )}
        <small>
          草片 {rough.width} × {rough.height}，成片 {final.width} × {final.height}
          。先在本机核验，再另存文件。
        </small>
      </div>
    </div>
  )
}
