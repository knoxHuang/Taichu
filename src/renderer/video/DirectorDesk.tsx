import { PaneDivider } from '../ui/PaneDivider.tsx'
import { SourceText, PlotEvidence } from './Preparation.tsx'
import { ApprovalMenu } from '../ui/ApprovalMenu.tsx'
import { useInputHistory } from '../ui/useInputHistory.ts'
import { ReviewPrompt } from './Review.tsx'
import { Workflow, Impact } from './Workflow.tsx'
import { ServiceProfiles } from './ServiceProfiles.tsx'
import {
  useState,
  useEffect,
  useRef,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  Sparkles,
  PanelRightClose,
  PanelRightOpen,
  ArrowUp,
  Paperclip,
  Check,
  ChevronRight,
  Play,
  Pause,
  Clapperboard,
  SlidersHorizontal,
  ShieldCheck,
  Download,
  X,
  Lock,
  Film,
  Volume2,
  Maximize,
  FolderOpen,
  ScanLine,
} from 'lucide-react'
import { activeJob, type StudioJob } from '../../shared/studio.ts'
import {
  productionRecord,
  handoff,
  currentRender,
  deliveryRender,
  frameThreads,
  directorMemory,
  shotCriteria,
  importedMedia,
  clock,
  duration,
  fps,
  timeline,
  checkCut,
  type ProductionMode,
} from '../../shared/video.ts'
import { Thumb } from './Monitor.tsx'
import { Library } from './Library.tsx'
import type { Studio } from './useStudio.ts'
import './directorDesk.css'

export function useDelegation(st: Studio) {
  const episodeKey = st.e?.id
  const saved = episodeKey ? st.prompts.current.get(episodeKey) : undefined
  const [text, write] = useState(saved?.text ?? '')
  const [filename, nameFile] = useState(saved?.filename ?? '')
  const readNumber = useRef(0)
  const [mode, setMode] = useState<ProductionMode>('auto')
  const [source, book] = useState(saved?.source ?? '')
  useEffect(() => {
    if (episodeKey) {
      if (text || source) st.prompts.current.set(episodeKey, { text, source, filename })
      else st.prompts.current.delete(episodeKey)
    }
  }, [text, source, filename, episodeKey, st.prompts])
  const [picture, style] = useState('local')
  const [voice, speaker] = useState('system')
  const [limit, budget] = useState(4)
  const [rework, permit] = useState(false)
  const [extended, allowExtra] = useState(false)
  const [storyReview, reviewStory] = useState(false)
  const [foley, soundDesign] = useState(false)
  const [art, setArt] = useState('')
  const [review, setReview] = useState('')
  const [referenceEpisode, reference] = useState('')
  const [titleOnly, restrict] = useState(false)
  const previous = st.e && st.p ? st.p.episodes.slice(0, st.p.episodes.indexOf(st.e)) : []
  const profiles = st.state?.profiles ?? []
  const file = useRef<HTMLInputElement>(null)
  const boards = importedMedia(st.state?.assets ?? [], st.state?.jobs ?? []).filter(
    (a) => a.kind === 'image',
  )
  const custom = !['local', 'assets', 'wan', 'boards'].includes(picture)
  const entries = (kind: string) =>
    profiles
      .filter((x) => x.kind === kind)
      .map((x) => (
        <option key={x.id} value={x.id}>
          {x.name} · {x.model}
        </option>
      ))
  const controls = (
    <>
      <select
        aria-label="制作方式"
        value={mode}
        onChange={(ev) => setMode(ev.target.value as ProductionMode)}
      >
        <option value="auto">自动制作</option>
        <option value="draft">有声草片</option>
        <option value="plan">只拟方案</option>
      </select>
      <select aria-label="画面来源" value={picture} onChange={(ev) => style(ev.target.value)}>
        <option value="local">动态绘本</option>
        <option value="wan" disabled={!st.state?.services?.generation}>
          本机 Wan
        </option>
        <option
          value="boards"
          disabled={!st.state?.services?.generation || !boards.length || boards.length > 8}
        >
          Wan · 导入首帧
        </option>
        <option value="assets">已有素材</option>
        {entries('video')}
      </select>
      <input
        hidden
        type="file"
        accept=".txt,.md"
        ref={file}
        onChange={async (ev) => {
          const f = ev.target.files?.[0]
          ev.target.value = ''
          if (!f) return
          const serial = ++readNumber.current
          if (f.size > 800000) {
            st.warn('原文过长，请按卷导入。')
            return
          }
          try {
            const value = await f.text()
            if (!value.trim() || value.includes('\0') || value.length > 200000) throw Error()
            if (serial !== readNumber.current) return
            nameFile(f.name)
            book(value)
            write((prev) => prev || '将原文按章节改编成短剧。保留人物关系与结局。')
          } catch {
            st.warn('请选择不超过 20 万码元的 UTF-8 文本。')
          }
        }}
      />
      <button type="button" title="导入小说原文" onClick={() => file.current?.click()}>
        <Paperclip />
        {source ? source.length + ' 字' : '原文'}
      </button>
      {source && (
        <button
          type="button"
          onClick={() => {
            readNumber.current++
            book('')
            nameFile('')
          }}
          title="移除原文"
        >
          <X />
        </button>
      )}
    </>
  )
  const options = (
    <div className="dd-options">
      <b>声音与分镜</b>
      {!!previous.length && (
        <label>
          授权补读前集
          <select
            aria-label="授权补读前集"
            value={referenceEpisode}
            onChange={(ev) => reference(ev.target.value)}
          >
            <option value="">不补读</option>
            {previous.map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.name} · 关联人物与道具
              </option>
            ))}
          </select>
        </label>
      )}
      {st.e && (
        <label>
          <input
            type="checkbox"
            checked={titleOnly}
            onChange={(ev) => restrict(ev.target.checked)}
          />
          仅允许修改镜名
        </label>
      )}
      <label>
        配音
        <select aria-label="配音模型" value={voice} onChange={(ev) => speaker(ev.target.value)}>
          <option value="system">系统声音</option>
          <option value="qwen">本机 Qwen3-TTS</option>
        </select>
      </label>
      <label>
        新镜上限
        <select aria-label="新镜上限" value={limit} onChange={(ev) => budget(+ev.target.value)}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={foley} onChange={(ev) => soundDesign(ev.target.checked)} />
        新故事自动拟音
      </label>
      {(custom || picture === 'wan') && (
        <label>
          关键帧
          <select aria-label="图像模型" value={art} onChange={(ev) => setArt(ev.target.value)}>
            <option value="">不另生图</option>
            {entries('image')}
          </select>
        </label>
      )}
      <label>
        审片
        <select aria-label="审片模型" value={review} onChange={(ev) => setReview(ev.target.value)}>
          <option value="">规则 + 人审</option>
          <option value="local" disabled={!st.state?.services?.review}>
            本机视听审片 · {st.state?.services?.review || '未安装或不完整'}
          </option>
          {entries('review')}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={storyReview}
          onChange={(ev) => reviewStory(ev.target.checked)}
        />
        核对原文因果与分镜
      </label>
      {!!review && (
        <label>
          <input type="checkbox" checked={rework} onChange={(ev) => permit(ev.target.checked)} />
          允许审片后额外返工一镜并复审
        </label>
      )}
      {review === 'local' && rework && (
        <label>
          <input
            type="checkbox"
            checked={extended}
            onChange={(ev) => allowExtra(ev.target.checked)}
          />
          同一镜额度内允许修正黑帧入点、对白混音或双人挥手归属
        </label>
      )}
      <b>模型与服务</b>
      <ServiceProfiles
        studio={st}
        changed={(old, next, kind) => {
          if (picture === old) style('local')
          if (review === old) setReview('')
          if (art === old) setArt('')
          if (!next) return
          if (kind === 'video') style(next)
          if (kind === 'image') setArt(next)
          if (kind === 'review') setReview(next)
        }}
      />
      <small>
        {custom
          ? '自定义服务按模型能力校验。每次远程发送前单独确认。'
          : picture === 'local'
            ? '绘本使用本机模型选择场景与主体，支持限量图形词表。'
            : picture === 'wan'
              ? '离线 ComfyUI · 448 短边 · 20 步，可能需要较长时间。'
              : picture === 'boards'
                ? '按顺序逐镜使用全部导入图片 · ' + boards.map((b) => b.name).join('、')
                : '按素材库中的导入顺序编号。'}
      </small>
    </div>
  )
  return {
    text,
    write,
    controls,
    draft: { text, source, filename },
    options,
    clear: () => {
      write('')
      readNumber.current++
      reference('')
      restrict(false)
      nameFile('')
      book('')
    },
    args: {
      text: text.trim(),
      referenceEpisode: referenceEpisode || undefined,
      titleOnly: titleOnly || undefined,
      mode,
      picture: custom ? 'custom' : picture === 'boards' ? 'wan' : picture,
      boards: picture === 'boards' ? boards.map((a) => a.id) : undefined,
      custom: custom ? picture : undefined,
      art: custom || picture === 'wan' ? art || undefined : undefined,
      review: review || undefined,
      rework: !!review && rework,
      storyReview: storyReview || undefined,
      extended: (review === 'local' && rework && extended) || undefined,
      foley: foley || undefined,
      voice,
      limit,
      source: source || undefined,
    },
  }
}

const hints: Record<string, string> = {
  剧本: '可以修改剧名、梗概和本集正文，或根据原文拟分镜。',
  设定: '可以调整全剧风格、角色造型和场景。修改前会列出受影响的镜头。',
  分镜: '可以改时长、运镜、台词和混音，也可以重拍选中的镜头。',
  助手: '可以核对前后镜，分析角色或对白，并对选区提出修改。',
  审片: '可以检查声画、调整字幕、合成候选。选择本机视听审片后可核对实际画面。',
}
type DeskProps = { studio: Studio; open: (name: string) => void; view: string; children: ReactNode }
type ReviewChoice = { job: string; cut: 'preview' | 'final' | 'original' | 'previous' | 'rejected' }
function Movie({
  st,
  src,
  frame,
  setFrame,
  visible,
}: {
  st: Studio
  src: string
  frame: number
  setFrame: (n: number) => void
  visible: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false),
    [muted, mute] = useState(false),
    [length, frames] = useState(0)
  useEffect(() => {
    setPlaying(false)
  }, [src])
  const toggle = () => {
    const v = video.current
    if (!v) return
    if (v.paused) void v.play().catch(() => st.warn('无法回放这一版。'))
    else v.pause()
  }
  useEffect(() => {
    if (!visible) video.current?.pause()
  }, [visible])
  useEffect(() => {
    const v = video.current!
    if (v.readyState && Math.abs(v.currentTime - frame / fps) > (v.paused ? 0.025 : 0.34))
      v.currentTime = Math.max(0, Math.min(frame / fps, v.duration - 0.02))
  }, [frame, src])
  return (
    <>
      <div className="dd-stage">
        <video
          key={src}
          src={src}
          ref={video}
          playsInline
          muted={muted}
          onLoadedMetadata={(ev) => {
            const v = ev.currentTarget
            frames(Math.round(v.duration * fps))
            v.currentTime = Math.min(frame / fps, v.duration - 0.02)
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(ev) => {
            if (!ev.currentTarget.paused) setFrame(Math.floor(ev.currentTarget.currentTime * fps))
          }}
          onClick={toggle}
          onError={() => st.warn('此版媒体读取失败，请核对素材。')}
        />
      </div>
      <input
        aria-label="成片播放头"
        className="dd-seek"
        style={{ '--fill': (100 * frame) / Math.max(length - 1, 1) + '%' } as CSSProperties}
        type="range"
        min={0}
        max={Math.max(1, length - 1)}
        value={Math.min(frame, Math.max(length - 1, 0))}
        onChange={(ev) => {
          video.current?.pause()
          setFrame(+ev.target.value)
        }}
      />
      <div className="dd-controls">
        <small className="vp-mono">
          {clock(frame)} / {clock(length)}
        </small>
        <button title={playing ? '暂停整集' : '播放整集'} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        <div>
          <button title="静音" aria-pressed={muted} onClick={() => mute(!muted)}>
            <Volume2 />
          </button>
          <button title="全屏" onClick={() => void video.current?.requestFullscreen()}>
            <Maximize />
          </button>
        </div>
      </div>
    </>
  )
}
function Request({
  job,
  st,
  onWatch,
  locked,
}: {
  job: StudioJob
  st: Studio
  onWatch: (s: ReviewChoice) => void
  locked: boolean
}) {
  const r = productionRecord(job),
    state = st.state!
  const declined = state.jobs.find((j) => j.method === 'dismiss' && j.target === job.id)
  const [reason, setReason] = useState('')
  const stale = job.base !== state.revision || !!st.draft
  const continued = state.jobs.some(
    (j) => j.method === 'produce' && j.retryOf === job.id && j.phase !== 'failed',
  )
  const available = !declined && !stale && !job.adoptedRevision && !locked && !continued
  const run = (mode: 'auto' | 'draft') => void st.perform('produce', { job: job.id, mode })
  const live = activeJob(job)
  const latest = state.jobs.find((j) => j.parent === job.id && activeJob(j))
  const stranded = state.jobs.find(
    (j) =>
      j.parent &&
      r?.runs?.includes(j.parent) &&
      !!j.external &&
      (j.phase === 'unknown' || j.phase === 'cancelled') &&
      !state.jobs.some((other) => other.retryOf === j.id && other.phase === 'ready'),
  )
  return (
    <div className="dd-exchange">
      <div className="dd-you">{job.recipe?.brief}</div>
      <div className="dd-by">
        <Sparkles />
        太初导演{' '}
        <small>
          {String(job.recipe?.request?.page || '导演台')} · R{job.base} ·{' '}
          {job.recipe?.request?.mode === 'plan'
            ? '方案'
            : job.recipe?.request?.mode === 'draft'
              ? '草片'
              : '自动'}
        </small>
      </div>
      <p role="status" className={job.phase === 'failed' ? 'vp-error' : ''}>
        {job.adoptedRevision
          ? '已提交到工程。'
          : declined
            ? '已放弃这份候选。'
            : job.detail || '等待执行…'}
      </p>
      {live && (
        <>
          <progress value={latest?.progress ?? job.progress} max="100" />
          <button className="outline" onClick={() => void st.perform('pause', { id: job.id })}>
            <Pause />
            暂停制作
          </button>
        </>
      )}
      {stranded && (stranded.method !== 'generate' || stranded.phase === 'cancelled') && (
        <p className="vp-error">
          服务未确认结果。请凭原任务号 {stranded.external} 核对，暂不重发。
        </p>
      )}
      {stranded && stranded.method === 'generate' && stranded.phase === 'unknown' && (
        <button disabled={locked} onClick={() => void st.perform('recover', { job: stranded.id })}>
          核对原任务
        </button>
      )}
      {!!r && (
        <div className="dd-result">
          {r.candidate && st.p && !stale && !live && (
            <Impact before={st.p} next={r.candidate} studio={st} />
          )}
          {r.phase === 'review' &&
            r.candidate &&
            !r.final &&
            !r.preview &&
            Array.isArray(job.recipe?.request?.work) && (
              <details open>
                <summary>逐镜核对补制结果</summary>
                {r.candidate.episodes
                  .find((e) => e.id === job.target)
                  ?.shots.filter(
                    (s) =>
                      job.recipe!.request!.work instanceof Array &&
                      job.recipe!.request!.work.some((item) => item.shot === s.id),
                  )
                  .map((s) => (
                    <div key={s.id}>
                      <b>{s.title}</b>
                      {s.media &&
                        state.assets.some((x) => x.id === s.media && x.kind === 'video') && (
                          <video
                            controls
                            preload="metadata"
                            style={{ width: '100%' }}
                            src={st.url(s.media)}
                          />
                        )}
                      {s.voice && (
                        <audio
                          controls
                          preload="none"
                          style={{ width: '100%' }}
                          src={st.url(s.voice)}
                        />
                      )}
                    </div>
                  ))}
              </details>
            )}
          {r.phase === 'review' && r.candidate && !job.adoptedRevision && !declined && !stale && (
            <strong className="dd-pending">
              {r.final ? '成片候选' : r.preview ? '草片候选' : '修改候选'} · 尚未采用
            </strong>
          )}
          {r.plots?.map((report) => (
            <PlotEvidence key={report.episode} report={report} />
          ))}
          {!!r.queue?.length && (
            <details className="vp-criteria">
              <summary>
                制作计划 · {r.queue.filter((x) => ['已完成', '复用'].includes(x.status)).length} /{' '}
                {r.queue.length}
              </summary>
              {r.queue.map((x, index) => (
                <p key={x.key}>
                  <b>
                    {index + 1}. {x.status}
                  </b>
                  　{x.label}
                  {x.reason && <small> · {x.reason}</small>}
                  {!!x.needs.length && (
                    <small>
                      　依赖第{' '}
                      {x.needs
                        .map((k) => r.queue!.findIndex((row) => row.key === k) + 1)
                        .join('、')}{' '}
                      项
                    </small>
                  )}
                </p>
              ))}
            </details>
          )}
          {r.decisions.slice(0, 2).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
          {r.decisions.length > 2 && (
            <details>
              <summary>其余 {r.decisions.length - 2} 项制作决定</summary>
              {r.decisions.slice(2).map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </details>
          )}
          {r.candidate &&
            (r.phase === 'proposal' ||
              r.phase === 'working' ||
              (r.phase === 'review' && !r.final)) &&
            r.candidate.episodes
              .filter((e) => e.id === job.target || !st.p?.episodes.some((s) => s.id === e.id))
              .map((e) => (
                <details key={e.id}>
                  <summary>
                    {e.name} · {e.shots.length} 镜
                  </summary>
                  {e.shots.map((s, i) => (
                    <p key={s.id}>
                      {i + 1}　{s.action} {s.line}
                    </p>
                  ))}
                </details>
              ))}
          <div className="vp-wrap">
            {r.preview && (
              <button onClick={() => onWatch({ job: job.id, cut: 'preview' })}>
                <Play />
                看草片
              </button>
            )}
            {r.rejected &&
              r.audits?.some((a) => a.episode === job.target && a.media === r.rejected) && (
                <button onClick={() => onWatch({ job: job.id, cut: 'rejected' })}>
                  查看未通过版
                </button>
              )}
            {r.previous && (
              <button onClick={() => onWatch({ job: job.id, cut: 'previous' })}>
                <Film />
                返工前
              </button>
            )}
            {r.final && (
              <button onClick={() => onWatch({ job: job.id, cut: 'final' })}>
                <Film />
                看成片
              </button>
            )}
          </div>
          {!!r.report?.length && (
            <details>
              <summary>检查明细 · {r.report.length} 条</summary>
              {r.report.map((s, i) => (
                <p key={i}>{s}</p>
              ))}
            </details>
          )}
          {job.started && job.ended && (
            <small>
              制作耗时 {((job.ended - job.started) / 1000).toFixed(1)} 秒 · 服务费 ¥{job.cost}
            </small>
          )}
          {!!r.calls?.length && (
            <details>
              <summary>工具回执 · {r.calls.length} 次</summary>
              {r.calls.map((x, i) => (
                <p key={i}>
                  {x.name} ·{' '}
                  {(
                    {
                      read: '已读取',
                      refused: '已拒绝',
                      proposed: '仅提案',
                      accepted: '已受理',
                    } as Record<string, string>
                  )[x.outcome] ?? '未确认'}
                  <small> {x.callId}</small>
                </p>
              ))}
            </details>
          )}
          {!!r.trace.length && (
            <details>
              <summary>制作记录 · {r.trace.length} 步</summary>
              {r.trace.map((x, i) => (
                <p key={i}>
                  <b>{x.action}</b>　{x.facts}
                </p>
              ))}
            </details>
          )}
        </div>
      )}
      {live && (
        <button
          title="取消并丢弃剩余步骤"
          onClick={() => void st.perform('cancel', { id: job.id })}
        >
          取消制作
        </button>
      )}
      {job.adoptedRevision ? (
        <small className="vp-ok">已采用 · R{job.adoptedRevision}</small>
      ) : declined ? (
        <small>已保留原版{declined.recipe?.brief ? ' · ' + declined.recipe.brief : ''}</small>
      ) : stale ? (
        <>
          <small>工程有新修改，旧结果仅供查看</small>
          {job.phase === 'ready' &&
            !job.stop &&
            !st.draft &&
            r?.plan?.op === 'edit' &&
            r.plan.field === 'title' &&
            !job.recipe?.request?.note && (
              <button
                disabled={locked || continued}
                onClick={() => void st.perform('produce', { repropose: job.id })}
              >
                在最新稿重提镜名
              </button>
            )}
        </>
      ) : (
        !live &&
        available &&
        job.stop !== 'cancel' && (
          <div className="vp-wrap dd-actions">
            {job.phase === 'ready' && r?.phase === 'review' && (
              <button
                title={'采用这条回复中的候选，基于 R' + job.base}
                className="primary"
                onClick={() => void st.perform('adopt', { job: job.id })}
              >
                <Check />
                采用此版
              </button>
            )}
            {r?.candidate &&
              (r.phase === 'proposal' || job.stop === 'pause' || job.phase === 'failed') &&
              !stranded && (
                <button
                  className="outline"
                  onClick={() => {
                    if (!confirm('把当前检查点载入手工草稿？保存后需从新版本重新安排制作。')) return
                    st.edit((doc) => {
                      const next = handoff(doc, job, state.jobs)
                      for (const key of Object.keys(doc)) Reflect.deleteProperty(doc, key)
                      Object.assign(doc, next)
                    })
                  }}
                >
                  接管为手工草稿
                </button>
              )}
            {r?.phase === 'proposal' && <button onClick={() => run('draft')}>先做草片</button>}
            {!stranded &&
              !(job.phase === 'ready' && job.recipe?.request?.existingDraft) &&
              (!r?.final || job.phase === 'failed') &&
              r?.phase !== 'question' &&
              (r?.phase !== 'review' || r.preview) && (
                <button className="outline" onClick={() => run(job.recipe?.request?.existingDraft ? 'draft' : 'auto')}>
                  {job.phase === 'ready' ? '继续到成片' : '恢复制作'}
                </button>
              )}
            {r?.candidate && (
              <>
                <button
                  onClick={() =>
                    void st.perform('dismiss', { job: job.id, reason: reason.trim() || undefined })
                  }
                >
                  拒绝
                </button>
                <details>
                  <summary>拒绝原因（可选）</summary>
                  <input
                    aria-label="拒绝原因"
                    maxLength={300}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="仅在本地记录"
                  />
                </details>
              </>
            )}
          </div>
        )
      )}
    </div>
  )
}

export function DirectorDesk({ studio: st, open, view, children }: DeskProps) {
  const visible = view === '导演台' || view === '清单'
  const [deskHidden, setDeskHidden] = useState(false)
  const [manualHidden, setManualHidden] = useState(true)
  const collapsed = visible ? deskHidden : manualHidden
  const toggle = visible ? setDeskHidden : setManualHidden
  const p = st.p!,
    e = st.e!,
    state = st.state!
  const compose = useDelegation(st)
  const [focus, setFocus] = useState(''),
    [from, setFrom] = useState(0),
    [to, setTo] = useState(0)
  const [frame, setFrame] = useState(0),
    [watch, setWatch] = useState<ReviewChoice>(),
    [section, setPanel] = useState('预览')
  const panel = view === '清单' ? '清单' : section
  const [settings, setSettings] = useState(false)
  const history = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const previousView = useRef(view)
  const optionsButton = useRef<HTMLButtonElement>(null)
  const [issuesOnly, filterIssues] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const textOnly = st.approval?.mode === 'chat'
  const jobs = state.jobs.filter(
    (j) =>
      j.target === e.id &&
      (j.method === 'produce' || (j.method === 'direct' && j.recipe?.request?.chat === 'desk')),
  )
  const browse = useInputHistory(compose.text, compose.write, () =>
    jobs
      .filter((j) => !j.retryOf && !j.parent && !j.recipe?.request?.work)
      .map((j) => j.recipe?.brief ?? ''),
  )
  const live = state.jobs.find((j) => j.method === 'produce' && activeJob(j))
  const latest = jobs.find(
    (j) =>
      j.stop !== 'cancel' &&
      j.phase === 'ready' &&
      !state.jobs.some((t) => t.method === 'dismiss' && t.target === j.id) &&
      (productionRecord(j)?.preview ||
        productionRecord(j)?.final ||
        productionRecord(j)?.phase === 'proposal'),
  )
  const chosen =
    jobs.find(
      (j) =>
        j.id === watch?.job && !state.jobs.some((t) => t.method === 'dismiss' && t.target === j.id),
    ) ?? latest
  const result = chosen && productionRecord(chosen)
  const actual = deliveryRender(state, e) ?? state.jobs.find((j) => currentRender(state, e, j))
  const [note, linkNote] = useState<string>()
  const choice =
    (watch?.job === chosen?.id ? watch?.cut : undefined) ??
    (latest?.base === state.revision && !st.draft
      ? result?.final
        ? 'final'
        : 'preview'
      : 'original')
  const media = choice === 'original' ? actual?.media : result?.[choice]
  const displayed = (choice !== 'original' && result?.candidate) || p
  const episode = displayed.episodes.find((t) => t.id === e.id) ?? e
  const rows = timeline(episode)
  const current = rows.find((r) => frame >= r.start && frame < r.end) ?? rows.at(-1)
  const boundShot = current && e.shots.find((x) => x.id === current.shot.id)
  const historical =
    choice !== 'original' &&
    chosen?.base !== state.revision &&
    chosen?.adoptedRevision !== state.revision
  const versionLabel =
    choice === 'rejected'
      ? '复审未通过'
      : choice === 'previous'
        ? '返工前'
        : choice === 'original'
          ? actual?.recipe?.request?.draft
            ? '已保存的草片'
            : '当前工程'
          : historical
            ? '历史回放'
            : choice === 'preview'
              ? result?.preview
                ? '候选草片'
                : '待审方案'
              : '候选成片'
  const canEdit = !!boundShot && !historical && choice !== 'rejected' && choice !== 'previous'
  function refine(tab?: string) {
    if (!canEdit || !boundShot || !current) return
    st.shotSelect(boundShot.id, Math.min(boundShot.frames - 1, Math.max(0, frame - current.start)))
    st.inspect(tab ?? '镜头')
    open('分镜')
  }
  useEffect(() => {
    if (visible && previousView.current === '分镜') {
      const row = rows.find((x) => x.shot.id === st.selected?.id)
      if (row)
        setFrame(
          row.start +
            (st.playhead.current.shot === row.shot.id
              ? Math.min(row.shot.frames - 1, st.playhead.current.frame)
              : 0),
        )
    }
    previousView.current = view
  }, [view, visible, st.selected?.id, rows, st.playhead])
  useEffect(() => {
    setFrame((n) => Math.min(n, Math.max(0, duration(episode) - 1)))
  }, [episode])
  useEffect(() => {
    const track = strip.current
    if (!visible || !st.visible || !track) return
    const reveal = () =>
      track.querySelector('button[aria-pressed=true]')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      })
    reveal()
    const resize = new ResizeObserver(reveal)
    resize.observe(track)
    return () => resize.disconnect()
  }, [current?.shot.id, visible, st.visible, panel])
  const shotView = view === '分镜' || view === '助手'
  const manual = shotView ? st.selected?.id : undefined
  useEffect(() => {
    if (manual) setFocus(manual)
    else if (!visible && !compose.text.trim()) setFocus('')
  }, [manual, view])
  useEffect(() => {
    if (focus && focus !== 'range' && !e.shots.some((s) => s.id === focus)) setFocus('')
  }, [e.shots, focus])
  const send = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!compose.args.text || locked || !state.services?.model) return
    const request = {
      ...compose.args,
      note,
      page: visible && panel === '清单' ? '导演台' : visible && panel !== '预览' ? panel : view,
      episode: e.id,
      ...(focus === 'range' ? { from, to } : focus ? { focus } : {}),
    }
    const reply = textOnly
      ? await st.perform('direct', { episode: e.id, chat: 'desk', instruction: compose.args.text })
      : await st.perform('produce', request)
    if (reply?.job) {
      following.current = true
      if (textOnly) {
        compose.write('')
        return
      }
      compose.clear()
      linkNote(undefined)
      setSettings(false)
      setPanel('预览')
      if (view === '清单') open('导演台')
      setWatch(undefined)
    }
  }
  useEffect(() => {
    if (history.current && !collapsed && following.current)
      history.current.scrollTop = history.current.scrollHeight
  }, [state.sequence, collapsed])
  useEffect(() => {
    setWatch(undefined)
  }, [state.revision])
  const page = (key: string) => {
    if (view !== '导演台') open('导演台')
    setPanel(key)
  }
  const pick = (w: ReviewChoice) => {
    setWatch(w)
    page('预览')
  }
  const select = (i: number) => {
    const row = rows[i]
    setFrame(row.start)
    if (!historical && e.shots.some((s) => s.id === row.shot.id)) {
      setFocus(row.shot.id)
      st.shotSelect(row.shot.id, 0)
    } else setFocus('')
  }
  const locked = st.busy || !!live || st.conflict || jobs.some(activeJob)
  const findings = checkCut(displayed, episode, state.assets, state.jobs)
  return (
    <div className="dd" data-mode={visible ? 'desk' : 'edit'} data-collapsed={collapsed}>
      {!visible && (
        <div className="dd-workspace">
          <ReviewPrompt.Provider
            value={(shot, text, id) => {
              if (compose.text.trim() && !confirm('用这条审片意见替换未发送的导演消息？')) return
              setFocus(shot)
              st.shotSelect(shot)
              linkNote(id)
              compose.write(text)
              setManualHidden(false)
              setDeskHidden(false)
              setPanel('预览')
              open('导演台')
            }}
          >
            {children}
          </ReviewPrompt.Provider>
        </div>
      )}
      {visible && (
        <section className="dd-canvas">
          <div className="dd-bar">
            <div className="vp-tabs">
              {['预览', '剧本', '资产', '审片', '清单'].map((k) => (
                <button key={k} aria-pressed={panel === k} onClick={() => page(k)}>
                  {k}
                </button>
              ))}
            </div>
            <div className="vp-toolbar">
              {actual?.media && (
                <button
                  aria-pressed={choice === 'original'}
                  onClick={() => pick({ job: chosen?.id ?? '', cut: 'original' })}
                >
                  原版
                </button>
              )}
              {result?.preview && (
                <button
                  aria-pressed={choice === 'preview'}
                  onClick={() => pick({ job: chosen!.id, cut: 'preview' })}
                >
                  草片
                </button>
              )}
              {result?.previous && (
                <button
                  aria-pressed={choice === 'previous'}
                  onClick={() => pick({ job: chosen!.id, cut: 'previous' })}
                >
                  返工前
                </button>
              )}
              {result?.final && (
                <button
                  aria-pressed={choice === 'final'}
                  onClick={() => pick({ job: chosen!.id, cut: 'final' })}
                >
                  {result.previous ? '返工后' : '候选'}
                </button>
              )}
              <button
                aria-label={'另存' + versionLabel}
                title={'另存' + versionLabel}
                disabled={locked || choice === 'rejected'}
                onClick={() => (media ? void st.perform('deliver', { id: media }) : open('审片'))}
              >
                <Download />
              </button>
            </div>
          </div>
          {choice === 'original' &&
            actual &&
            frameThreads(state, e, actual).some((x) => !x.closed) && (
              <small className="vp-review-note">有未关闭的逐帧意见，请在审片页核对。</small>
            )}
          {choice === 'rejected' && (
            <small className="vp-error">复审未通过，仅供对照。采用按钮保留初版。</small>
          )}
          {panel === '清单' ? (
            <Workflow
              studio={st}
              open={open}
              done={() => {
                setWatch(undefined)
                setPanel('预览')
              }}
            />
          ) : panel === '预览' ? (
            <>
              {media && visible ? (
                <Movie
                  st={st}
                  src={st.url(media)}
                  visible={visible && st.visible}
                  frame={frame}
                  setFrame={setFrame}
                />
              ) : current?.shot.media ? (
                <div className="dd-stage">
                  <Thumb studio={st} file={state.assets.find((a) => a.id === current.shot.media)} />
                  <button
                    className="outline"
                    disabled={locked}
                    onClick={() =>
                      void st.perform('render', {
                        episode: e.id,
                        draft: true,
                        burn: p.captions.burn !== false,
                        fit: p.fit ?? 'cover',
                      })
                    }
                  >
                    渲染当前草片
                  </button>
                </div>
              ) : (
                <div className="dd-empty">
                  <Film />
                  <h2>{e.shots.length ? '还没有可播放版本' : '从故事或素材开始'}</h2>
                  <p>
                    {current?.shot.action || p.idea || '在导演对话里描述故事，或导入已有画面。'}
                  </p>
                  <div className="vp-toolbar">
                    <button onClick={() => void st.perform('import')}>
                      <Paperclip />
                      导入素材
                    </button>
                    <button onClick={() => open('分镜')}>手工编辑</button>
                  </div>
                </div>
              )}
              {!!rows.length && (
                <div className="dd-strip">
                  {!canEdit && (
                    <small className="dd-context-note">
                      回放与当前剪辑不同。切回当前工程，或采用候选后再精调。
                    </small>
                  )}
                  <div className="vp-toolbar">
                    <strong>分镜</strong>
                    <small>
                      {rows.length} 镜 · {duration(episode) / fps} 秒
                    </small>
                    <div className="grow" />
                    <small>
                      {st.draft
                        ? '回放未含修改'
                        : versionLabel +
                          ' · R' +
                          (choice === 'original' ? state.revision : chosen?.base)}
                    </small>
                    <button
                      title={canEdit ? '精调本镜对白' : '请先采用此版或切回当前工程'}
                      disabled={!canEdit}
                      onClick={() => refine('对白')}
                    >
                      精调对白
                    </button>
                    <button
                      disabled={!canEdit}
                      title={canEdit ? '编辑当前工程中的对应镜头' : '请先采用此版或切回当前工程'}
                      onClick={() => refine()}
                    >
                      <SlidersHorizontal />
                      精调
                    </button>
                  </div>
                  <div className="dd-shots" ref={strip}>
                    {rows.map(({ shot: s, index: i }) => (
                      <button
                        key={s.id}
                        aria-label={'选中第 ' + (i + 1) + ' 镜'}
                        aria-pressed={current?.shot.id === s.id}
                        onClick={() => select(i)}
                      >
                        <span>
                          <Thumb
                            studio={st}
                            file={state.assets.find((a) => a.id === (s.media ?? s.reference))}
                          />
                          <b>
                            {String(i + 1).padStart(2, '0')} {s.locked && <Lock />}
                          </b>
                          <small>{s.frames / fps}s</small>
                        </span>
                        <em className="cut">{s.title}</em>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : panel === '资产' ? (
            <div className="dd-doc">
              <button onClick={() => open('设定')}>
                管理设定 <ChevronRight />
              </button>
              {displayed.cast.map((c) => (
                <p key={c.id}>
                  <b>{c.name}</b>　{c.look}
                </p>
              ))}
              {displayed.locations.map((l) => (
                <p key={l.id}>
                  <b>{l.name}</b>　{l.description}
                </p>
              ))}
              <Library studio={st} />
            </div>
          ) : panel === '剧本' ? (
            <div className="dd-doc">
              <h2>{displayed.name}</h2>
              <p>{displayed.idea}</p>
              <details>
                <summary>导演记忆 · 本集场记</summary>
                <small>按时间线读取当前画面的制作记录。实际画面请对照审片。</small>
                {episode.shots.map((s, i) => (
                  <div className="dd-result" key={s.id}>
                    <b>
                      第 {i + 1} 镜 · {s.title}
                      {s.locked ? ' · 已锁定' : ''}
                    </b>
                    <p>必须看见 · {shotCriteria(displayed, s).required || '待指定'}</p>
                    <small>
                      表现要求 · {shotCriteria(displayed, s).performance || '未指定'}　审美偏好 ·{' '}
                      {shotCriteria(displayed, s).preference || '未指定'}
                    </small>
                    <p>{directorMemory(s, state.jobs) ?? '当前素材没有绘本场记'}</p>
                    {s.end && <p>落点 · {s.end}</p>}
                    {s.line && (
                      <p>
                        声音 · {displayed.cast.find((c) => c.id === s.speaker)?.name ?? '旁白'}「
                        {s.line}」
                      </p>
                    )}
                  </div>
                ))}
              </details>
              {displayed.memory && (
                <details>
                  <summary>原文章节、人物与跨集状态</summary>
                  {displayed.memory.identities.map((c) => (
                    <p key={c.name}>
                      {c.name} · {c.aliases} · {c.description}
                    </p>
                  ))}
                  {displayed.memory.continuity.map((row) => (
                    <p key={row.episode}>
                      原文 {row.chapters.join('、')} · {row.time} · {row.revealed} · {row.state}
                    </p>
                  ))}
                  {displayed.memory.chapters.map((c, i) => (
                    <details key={i}>
                      <summary>
                        {i + 1} · {c.name}
                      </summary>
                      {c.text}
                    </details>
                  ))}
                </details>
              )}
              {displayed.episodes.map((ep) => (
                <div key={ep.id}>
                  <h3>{ep.name}</h3>
                  {ep.shots.map((s, i) => (
                    <div className="dd-result" key={s.id}>
                      <b>
                        {i + 1}　{s.title}
                      </b>{' '}
                      · {s.frames / fps} 秒<p>{s.action}</p>
                      <small>
                        {s.framing} · {s.movement}　{s.note?.scene} {s.note?.costume}{' '}
                        {s.note?.props}
                      </small>
                      <details>
                        <summary>镜头用料与首尾状态</summary>
                        <p>
                          出镜 ·{' '}
                          {s.cast
                            .map((id) => displayed.cast.find((c) => c.id === id)?.name)
                            .join('、') || '无登记'}
                        </p>
                        <p>
                          开场 · {s.start || '未指定'}　落点 · {s.end || '未指定'}
                        </p>
                        <p>
                          画面 · {state.assets.find((a) => a.id === s.media)?.name || '待制作'}
                          　录音 ·{' '}
                          {state.assets.find((a) => a.id === s.voice)?.name ||
                            (s.line ? '待配音' : '无对白')}
                        </p>
                        {s.note?.referenceVersion && (
                          <p>制作参考 · {s.note.referenceVersion.slice(0, 12)}</p>
                        )}
                      </details>
                      {!!s.note?.source && (
                        <SourceText
                          s={s}
                          text={displayed.memory?.chapters[s.note.source - 1]?.text ?? ''}
                        />
                      )}
                      {s.line && (
                        <p>
                          {displayed.cast.find((c) => c.id === s.speaker)?.name ?? '旁白'}「{s.line}
                          」
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="dd-doc">
              <h2>
                <ScanLine /> 审片记录
              </h2>
              {result?.vision && <small>本机视觉模型 · {result.vision}</small>}
              <p>结论只覆盖列出的核心事实。存疑项请看片确认，表现和审美由你判断。</p>
              {result?.decisions
                .filter((d) => /导演判断|返工|重拍|单项修正|逐帧核对| → /.test(d))
                .map((d, i) => (
                  <p key={i}>{d}</p>
                ))}
              {findings.map((f, i) => (
                <p key={i}>
                  {f.level === 'error' ? '阻断' : '复核'} · {f.message}
                </p>
              ))}
              {!!result?.audits?.length && (
                <div className="vf-line">
                  <button aria-pressed={!issuesOnly} onClick={() => filterIssues(false)}>
                    全部记录
                  </button>
                  <button aria-pressed={issuesOnly} onClick={() => filterIssues(true)}>
                    只看待核对
                  </button>
                  <button onClick={() => open('审片')}>去审片与导出</button>
                </div>
              )}
              {result?.audits?.map((a) => (
                <details key={a.job} open>
                  <summary>
                    {displayed.episodes.find((ep) => ep.id === a.episode)?.name} ·{' '}
                    {a.pass === 2 ? '复审' : '初审'} · {a.problems.length} 项待核对
                  </summary>
                  {a.problems.length === 0 && issuesOnly && <p>本次没有待核对项。</p>}
                  {a.problems.map((issue, i) => (
                    <button
                      className="vp-review-note"
                      key={i}
                      disabled={a.episode !== e.id}
                      onClick={() => {
                        setFrame(issue.frame)
                        pick({
                          job: chosen!.id,
                          cut:
                            result.rejected === a.media
                              ? 'rejected'
                              : result.previous === a.media
                                ? 'previous'
                                : 'final',
                        })
                      }}
                    >
                      第 {issue.shot} 镜 · {issue.detail.split(' · ')[0]}　{clock(issue.frame)}
                    </button>
                  ))}
                  {a.samples
                    ?.filter(
                      (x) => !issuesOnly || a.problems.some((issue) => issue.shot === x.shot),
                    )
                    .map((x) => (
                      <div className="dd-result" key={x.shot}>
                        <b>
                          第 {x.shot} 镜 · {x.verdict}
                        </b>
                        <small>　取样帧 {x.frames.join(' / ')}</small>
                        <p>盲读 · {x.blind ?? x.observed}</p>
                        {x.detail && (
                          <p>
                            复看 ·{' '}
                            {x.detail.visible === 'clear'
                              ? '前景 ' +
                                x.detail.count +
                                ' 人，' +
                                x.detail.people
                                  .map((a) =>
                                    [
                                      (
                                        {
                                          red: '红衣',
                                          blue: '蓝衣',
                                          black: '黑衣',
                                          green: '绿衣',
                                          white: '白衣',
                                          gold: '金衣',
                                        } as Record<string, string>
                                      )[a.coat] ?? '衣着不明',
                                      (
                                        {
                                          empty: '空手',
                                          book: '书本',
                                          letter: '信件',
                                          photo: '照片',
                                          other: '其他物品',
                                        } as Record<string, string>
                                      )[a.hands] ?? '持物不明',
                                      a.raised === 'yes'
                                        ? '举手'
                                        : a.raised === 'no'
                                          ? '未举手'
                                          : '动作不明',
                                    ].join(' · '),
                                  )
                                  .join('；')
                              : '遮挡或不明确'}
                          </p>
                        )}
                        {x.lead !== undefined && <p>片头黑帧 · 建议从第 {x.lead} 帧开始</p>}
                        {x.mix && (
                          <p>
                            实测混音 · {x.mix.rms} dBFS · {x.mix.result}
                            {x.mix.margin !== undefined
                              ? ' · 对白相对余声 ' + x.mix.margin + ' dB'
                              : ''}
                          </p>
                        )}
                        {(x.target || x.criteria) && (
                          <p>
                            目标 · {x.criteria ? x.criteria.required || '未指定核心事实' : x.target}
                          </p>
                        )}
                        <p>核对 · {x.reason}</p>
                        {x.criteria && (
                          <details>
                            <summary>逐项证据与人工评审</summary>
                            {x.modelJudgment && (
                              <p>
                                模型原判 · {x.modelJudgment.verdict} · {x.modelJudgment.reason}
                              </p>
                            )}
                            {x.checks?.map((check, i) => (
                              <p key={i}>
                                <b>
                                  {check.goal} · {check.verdict}
                                </b>
                                <br />
                                {check.evidence}
                              </p>
                            ))}
                            <small>原分镜</small>
                            <p>{x.target}</p>
                            <p>表现要求 · {x.criteria.performance || '未指定'}</p>
                            <p>审美偏好 · {x.criteria.preference || '未指定'}</p>
                          </details>
                        )}
                        {x.dialogue && <p>预期对白 · {x.dialogue}</p>}
                        <p>混音转写 · {x.heard || '未辨清'}</p>
                        {x.subtitle && <p>预期字幕 · {x.subtitle}</p>}
                        {a.episode === e.id && (
                          <button
                            onClick={() => {
                              setFrame(x.frames[0])
                              pick({
                                job: chosen!.id,
                                cut:
                                  result.rejected === a.media
                                    ? 'rejected'
                                    : result.previous === a.media
                                      ? 'previous'
                                      : 'final',
                              })
                            }}
                          >
                            定位这一镜
                          </button>
                        )}
                      </div>
                    ))}
                </details>
              ))}
              {result?.report?.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
              <p>结构检查不能代替表演和听感判断。</p>
              <button onClick={() => open('审片')}>
                <ShieldCheck />
                成片参数与另存
              </button>
              {choice !== 'previous' &&
                choice !== 'rejected' &&
                (choice === 'original' ? actual?.sidecar : result?.sidecar) && (
                  <button
                    onClick={() =>
                      void st.perform('deliver', {
                        id: choice === 'original' ? actual?.sidecar : result?.sidecar,
                      })
                    }
                  >
                    另存字幕
                  </button>
                )}
            </div>
          )}
        </section>
      )}
      {collapsed && (
        <button
          aria-label="展开导演对话"
          title="展开导演对话"
          className="dd-expand"
          onClick={() => toggle(false)}
        >
          <PanelRightOpen />
          <span>导演对话</span>
        </button>
      )}
      <PaneDivider side="right" variable="--director-width" label="调整导演对话宽度" shown={!collapsed} />
      <section className="dd-chat" aria-label="导演对话" hidden={collapsed}>
        <div className="dd-bar">
          <strong>
            <Sparkles />
            导演对话
          </strong>
          <small className="dd-bound" title={state.services?.model || '未连接本机模型'}>
            {view} · {e.name}
          </small>
          <button title="收起导演对话" onClick={() => toggle(true)}>
            <PanelRightClose />
          </button>
        </div>
        <div
          className="dd-history"
          ref={history}
          onScroll={(ev) => {
            const node = ev.currentTarget
            following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 55
          }}
        >
          {!jobs.length ? (
            <div className="dd-intro">
              <div className="dd-by">
                <Sparkles />
                太初导演
              </div>
              <p>
                {hints[view] ??
                  (e.shots.length
                    ? '我可以读取当前剪辑。选中时间线上的镜头，或直接告诉我想改什么。'
                    : '写下一个故事或导入小说，告诉我你想拍成什么样。也可以用已有片段起剪。')}
              </p>
              <div className="dd-result">
                <button onClick={() => page('剧本')}>
                  <Clapperboard />
                  <span>
                    {e.name}
                    <small>
                      {e.shots.length} 镜 · {duration(e) / fps} 秒 · {p.aspect ?? '9:16'}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
                <button onClick={() => page('资产')}>
                  <FolderOpen />
                  <span>
                    角色与素材
                    <small>
                      {p.cast.length} 个角色 · {p.locations.length} 处场景
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              </div>
            </div>
          ) : (
            jobs
              .slice()
              .reverse()
              .map((job) =>
                job.method === 'direct' ? (
                  <div className="dd-exchange" key={job.id}>
                    <div className="dd-you">{job.recipe?.brief}</div>
                    <div className="dd-by">
                      <Sparkles />
                      太初导演 · 仅对话
                    </div>
                    <p role="status">{job.detail || '正在回复…'}</p>
                    {activeJob(job) && (
                      <button onClick={() => void st.perform('cancel', { id: job.id })}>
                        停止回复
                      </button>
                    )}
                  </div>
                ) : (
                  <Request
                    key={job.id}
                    job={job}
                    st={st}
                    onWatch={pick}
                    locked={locked || textOnly}
                  />
                ),
              )
          )}
        </div>
        <form onSubmit={send} className="dd-write">
          {live && live.target !== e.id && <small>另一集正在制作。可在任务中查看进度。</small>}
          {textOnly ? (
            <small>只发送本条文字，不发送工程资料或制作素材。</small>
          ) : (
            <>
              <small className="cut">
                R{state.revision} ·{' '}
                {focus === 'range'
                  ? from + '–' + to + ' 帧'
                  : (e.shots.find((s) => s.id === focus)?.title ?? '整集')}{' '}
                · {e.shots.filter((s) => s.locked).length} 镜锁定
                {compose.args.titleOnly ? ' · 只改镜名' : ' · 锁定镜不可改'}
                {compose.args.referenceEpisode &&
                  ' · 补读 ' +
                    p.episodes.find((ep) => ep.id === compose.args.referenceEpisode)?.name}
              </small>
              {note && (
                <div className="vp-wrap">
                  <small>关联逐帧意见 · 仅限原镜头</small>
                  <button type="button" onClick={() => linkNote(undefined)}>
                    取消关联
                  </button>
                </div>
              )}
              {st.draft && <small>发送前需确认保存手工修改。</small>}
              {settings && (
                <div
                  className="dd-more"
                  role="region"
                  aria-label="本次制作选项"
                  onKeyDown={(ev) => {
                    if (ev.key === 'Escape') {
                      setSettings(false)
                      optionsButton.current?.focus()
                    }
                  }}
                >
                  <div className="vp-toolbar">
                    <strong>本次制作选项</strong>
                    <div className="grow" />
                    <button
                      type="button"
                      title="关闭制作选项"
                      onClick={() => {
                        setSettings(false)
                        optionsButton.current?.focus()
                      }}
                    >
                      <X />
                    </button>
                  </div>
                  {compose.options}
                </div>
              )}
              {compose.draft.source && (
                <small className="dd-file" title={compose.draft.filename}>
                  已附原文 · {compose.draft.filename} · {compose.draft.source.length} 字
                </small>
              )}
            </>
          )}
          <div className="dd-input">
            {!textOnly && (
              <>
                <div className="vp-toolbar">
                  <select
                    title={
                      focus === 'range'
                        ? '按时间范围'
                        : (e.shots.find((x) => x.id === focus)?.title ?? e.name)
                    }
                    value={focus}
                    aria-label="导演目标"
                    onChange={(ev) => {
                      const value = ev.target.value
                      setFocus(value)
                      if (value === 'range') setTo(duration(e))
                      else if (value) st.shotSelect(value)
                    }}
                  >
                    <option value="">整集 · {e.name}</option>
                    {!!e.shots.length && <option value="range">按时间范围</option>}
                    {e.shots.map((s, i) => (
                      <option key={s.id} value={s.id}>
                        {i + 1} · {s.title}
                      </option>
                    ))}
                  </select>
                  {focus && (
                    <button type="button" title="移除选区" onClick={() => setFocus('')}>
                      <X />
                    </button>
                  )}
                </div>
                {focus === 'range' && (
                  <div className="vp-toolbar">
                    <input
                      type="number"
                      aria-label="选区起始秒"
                      min={0}
                      step=".04"
                      value={from / fps}
                      onChange={(ev) => setFrom(Math.round(+ev.target.value * fps))}
                    />
                    至
                    <input
                      type="number"
                      aria-label="选区结束秒"
                      step=".04"
                      value={to / fps}
                      onChange={(ev) => setTo(Math.round(+ev.target.value * fps))}
                    />
                    秒
                  </div>
                )}
              </>
            )}
            <textarea
              disabled={st.busy}
              rows={3}
              aria-label="导演消息"
              aria-description="空输入框按 ↑ ↓ 浏览本集导演消息"
              placeholder={
                !state.services?.model
                  ? '请先连接本机直连模型'
                  : textOnly
                    ? '和导演讨论想法…'
                    : visible
                      ? e.shots.length
                        ? '说说你想改哪一处…'
                        : '输入故事，或描述你的剪辑想法…'
                      : '告诉导演怎样处理' + view + '…'
              }
              maxLength={4000}
              value={compose.text}
              onChange={(ev) => compose.write(ev.target.value)}
              onKeyDown={(ev) => {
                browse(ev)
                if (
                  ev.key === 'Enter' &&
                  !ev.shiftKey &&
                  !ev.nativeEvent.isComposing &&
                  ev.nativeEvent.keyCode !== 229
                ) {
                  ev.preventDefault()
                  void send(ev)
                }
              }}
            />
            <div className="dd-tools">
              {!textOnly && (
                <>
                  {compose.controls}
                  <button
                    type="button"
                    ref={optionsButton}
                    aria-expanded={settings}
                    title="制作选项"
                    aria-pressed={settings}
                    onClick={() => setSettings(!settings)}
                  >
                    <SlidersHorizontal />
                  </button>
                </>
              )}
              <ApprovalMenu
                disabled={st.busy}
                onOpen={() => setSettings(false)}
                rule={textOnly ? '仅对话' : compose.args.mode === 'plan' ? '拟定方案' : '导演制作'}
                details={
                  textOnly
                    ? '只发送本条文字。'
                    : '补读前集、使用外部服务和采纳成片需单独确认。已启动的任务保留原授权，可在任务中停止。'
                }
              />
              <button
                className="primary dd-go"
                title="发送给导演"
                disabled={locked || !compose.text.trim() || !state.services?.model}
              >
                <ArrowUp />
              </button>
            </div>
          </div>
          {!state.services?.model && <small>在设置中连接本机直连模型，或用分镜手动编辑。</small>}
        </form>
      </section>
    </div>
  )
}
