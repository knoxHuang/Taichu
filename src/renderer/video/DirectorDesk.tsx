import type { StudioConversationPort } from '../ui/StudioSlot.tsx'
import type { StudioConversationRef } from '../../shared/studio.ts'
import { SourceText, PlotEvidence } from './Preparation.tsx'
import { ReviewPrompt } from './Review.tsx'
import { Workflow, Impact } from './Workflow.tsx'
import { useDirectorAssistant } from './Director.tsx'
import { MediaProfiles } from '../ui/MediaProfiles.tsx'
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
  type ReactNode,
} from 'react'
import {
  Sparkles,
  Paperclip,
  Check,
  ChevronRight,
  Play,
  Pause,
  SlidersHorizontal,
  ShieldCheck,
  Download,
  X,
  Lock,
  Film,
  Volume2,
  Maximize,
  ScanLine,
} from 'lucide-react'
import { activeJob, type StudioAsset, type StudioJob, type StudioState } from '../../shared/studio.ts'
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
  roughDraftIssue,
  checkCut,
  type Project,
  type Shot,
  type ProductionMode,
  type ProductionRecord,
} from '../../shared/video.ts'
import { Thumb } from './Monitor.tsx'
import { ShotWorkbench } from './ShotWorkbench.tsx'
import { Library } from './Library.tsx'
import type { Studio } from './useStudio.ts'
import './directorDesk.css'

export function useDelegation(st: Studio, prefill?: StudioConversationPort['prefill']) {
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
  const [pictureChoice, style] = useState('local')
  const [voice, speaker] = useState('system')
  const [limit, budget] = useState(4)
  const [rework, permit] = useState(false)
  const [extended, allowExtra] = useState(false)
  const [storyReview, reviewStory] = useState(false)
  const [foley, soundDesign] = useState(false)
  const [artChoice, setArt] = useState('')
  const [reviewChoice, setReview] = useState('')
  const [referenceEpisode, reference] = useState('')
  const [titleOnly, restrict] = useState(false)
  const previous = st.e && st.p ? st.p.episodes.slice(0, st.p.episodes.indexOf(st.e)) : []
  const profiles = st.state?.profiles ?? []
  const matchesProfile = (id: string, kind: string) =>
    profiles.some((profile) => profile.id === id && profile.kind === kind)
  const picture =
    ['local', 'assets', 'wan', 'boards'].includes(pictureChoice) || matchesProfile(pictureChoice, 'video')
      ? pictureChoice
      : 'local'
  const art = matchesProfile(artChoice, 'image') ? artChoice : ''
  const review = reviewChoice === 'local' || matchesProfile(reviewChoice, 'review') ? reviewChoice : ''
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
            const instruction = '将原文按章节改编成短剧。保留人物关系与结局。'
            if (prefill && !prefill(instruction, true)) return
            nameFile(f.name)
            book(value)
            if (!prefill) write((prev) => prev || instruction)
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
      <MediaProfiles
        profiles={profiles}
        busy={st.busy}
        notice={st.notice}
        configure={(draft) => st.perform('configureMedia', draft)}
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

type DeskProps = {
  studio: Studio
  open: (name: string) => void
  view: string
  children: (assistant: ReactNode) => ReactNode
  conversation?: StudioConversationPort
}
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
function RoughDetails({ record, episode, children }: { record: ProductionRecord; episode: string; children?: ReactNode }) {
  const queue = record.queue ?? []
  const decisions = record.decisions.toReversed()
  const raw = record.trace.toReversed()
  const prefix = episode + ' · '
  if (!queue.length && !decisions.length && !raw.length && !children) return null
  return (
    <details className="dd-task-details">
      <summary>制作详情</summary>
      {children}
      <div className="dd-task-activity">
        {!!queue.length && (
          <section aria-label="制作计划">
            <h3>制作计划</h3>
            <ol>
              {queue.map((row) => (
                <li key={row.key} data-status={row.status}>
                  <span>{row.label.startsWith(prefix) ? row.label.slice(prefix.length) : row.label}</span>
                  <small>{row.status}</small>
                  {row.reason && <small className="dd-task-reason">{row.reason}</small>}
                </li>
              ))}
            </ol>
          </section>
        )}
        {(!!decisions.length || !!raw.length) && (
          <section aria-label="制作记录" className="dd-task-trace">
            <h3>制作记录</h3>
            <ol>{decisions.map((line, index) => <li key={index}>{line}</li>)}</ol>
            {!!raw.length && (
              <details className="dd-task-receipts">
                <summary>原始回执 · {raw.length} 条</summary>
                <ol>
                  {raw.map((row, index) => (
                    <li key={index}>
                      <strong>{row.action}</strong>
                      {row.facts && <small>{row.facts}</small>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </section>
        )}
      </div>
    </details>
  )
}

type RoughShot = { shot: Shot; status: string; video?: StudioAsset; progress?: number }

function roughShots(
  job: StudioJob,
  record: ProductionRecord | undefined,
  state: StudioState,
  saved?: Project['episodes'][number],
): RoughShot[] {
  if (job.recipe?.request?.picture !== 'wan') return []
  const episode = record?.candidate?.episodes.find((item) => item.id === job.target) ?? saved
  if (!episode) return []
  const plan = new Map(record?.queue?.map((row) => [row.key, row.status]))
  const live = activeJob(job)
  const running = live ? state.jobs.find((child) =>
    child.parent === job.id && child.method === 'generate' && activeJob(child),
  ) : undefined
  return episode.shots.map((shot) => {
    const status = plan.get('video-' + shot.id)
    const done = status === '已完成' || status === '复用'
    const video = done ? state.assets.find((asset) => asset.id === shot.media && asset.kind === 'video') : undefined
    return {
      shot,
      status: video ? '已完成' : done ? '画面不可用' : status === '失败' || status === '待处理' ? status
        : live ? (status === '执行中' ? '制作中' : '待制作') : '未完成',
      video,
      progress: running?.target === shot.id ? running.progress : undefined,
    }
  })
}

function ShotStrip({ shots, st, active, onSelect, strip, production }: {
  shots: Shot[]
  st: Studio
  active?: string
  onSelect: (index: number, button: HTMLButtonElement) => void
  strip?: RefObject<HTMLDivElement | null>
  production?: RoughShot[]
}) {
  const assets = st.state!.assets
  return (
    <div className="dd-shots" role="group" aria-label="分镜卡片" ref={strip}>
      {shots.map((shot, i) => {
        const task = production?.[i]
        const file = task?.video ?? assets.find((asset) =>
          asset.id === (task ? shot.reference : shot.media ?? shot.reference),
        )
        const status = task?.progress === undefined ? task?.status : `${task.status} ${Math.round(task.progress)}%`
        const label = task ? (task.video ? `预览第 ${i + 1} 镜` : `第 ${i + 1} 镜 ${status}`) : `选中第 ${i + 1} 镜`
        return (
          <button
            key={shot.id}
            aria-label={label}
            title={task?.video ? '预览并查看镜头详情' : '查看镜头详情'}
            aria-pressed={active === shot.id}
            type="button"
            data-production={task ? true : undefined}
            data-running={task?.status === '制作中' ? true : undefined}
            onClick={(event) => onSelect(i, event.currentTarget)}
          >
            <span>
              <Thumb studio={st} file={file} />
              <b>{String(i + 1).padStart(2, '0')} {shot.locked && <Lock />}</b>
              {task?.video && <Play className="dd-shot-play" aria-hidden="true" />}
              <small>{task && !task.video ? status : `${shot.frames / fps}s`}</small>
              {task?.progress !== undefined && (
                <progress aria-hidden="true" value={task.progress} max="100" />
              )}
            </span>
            <em className="cut">{shot.title}</em>
          </button>
        )
      })}
    </div>
  )
}

function RoughShotPreview({ shot, file, index, st, close, version }: {
  shot: Shot
  file: StudioAsset
  index: number
  st: Studio
  close: () => void
  version?: string
}) {
  const player = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!st.visible) player.current?.pause()
  }, [st.visible])
  return (
    <section className="dd-shot-preview" aria-label={`第 ${index + 1} 镜预览`}>
      <div className="vp-toolbar">
        <strong>{shot.title}</strong>
        <small>{version ?? (file.kind === 'image' ? '参考首帧' : '单镜画面')}</small>
        <div className="grow" />
        <button type="button" aria-label="关闭镜头预览" title="关闭镜头预览" onClick={close}><X /></button>
      </div>
      {file.kind === 'image' ? (
        <img src={st.url(file.id)} alt={`第 ${index + 1} 镜参考首帧`} />
      ) : (
        <>
          <video
            key={file.id}
            ref={player}
            src={st.url(file.id)}
            aria-label={`第 ${index + 1} 镜画面`}
            controls
            autoPlay
            playsInline
            preload="metadata"
            onError={() => st.warn('无法播放这一镜，请核对生成文件。')}
          />
          <small>配音和字幕以整集草片为准。</small>
        </>
      )}
    </section>
  )
}

function Request({
  job,
  st,
  onWatch,
  onContinue,
  locked,
  workspace = false,
  shots = [],
  preview,
}: {
  job: StudioJob
  st: Studio
  onWatch: (s: ReviewChoice) => void
  onContinue?: (id: string) => void
  locked: boolean
  workspace?: boolean
  shots?: RoughShot[]
  preview?: ReactNode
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
  async function run(mode: 'auto' | 'draft') {
    const response = await st.perform('produce', { job: job.id, mode })
    if (response?.job) onContinue?.(response.job)
  }
  const live = activeJob(job)
  const latest = state.jobs.find((j) => j.parent === job.id && activeJob(j))
  const steps = r?.queue?.length ?? 0
  const completedSteps = r?.queue?.filter((row) => row.status === '已完成' || row.status === '复用').length ?? 0
  const progress = shots.length
    ? { done: shots.filter((shot) => shot.video).length, total: shots.length, unit: '镜' }
    : { done: completedSteps, total: steps, unit: '步' }
  const progressText = `已完成 ${progress.done} / ${progress.total} ${progress.unit}`
  const episodeName = st.p?.episodes.find((episode) => episode.id === job.target)?.name ?? job.label
  const liveActions = live && (
    <div className="vp-wrap">
      <button className="outline" onClick={() => void st.perform('pause', { id: job.id })}>
        <Pause />
        暂停制作
      </button>
      <button title="取消并丢弃剩余步骤" onClick={() => void st.perform('cancel', { id: job.id })}>
        取消制作
      </button>
    </div>
  )
  const stranded = state.jobs.find(
    (j) =>
      j.parent &&
      r?.runs?.includes(j.parent) &&
      !!j.external &&
      (j.phase === 'unknown' || j.phase === 'cancelled') &&
      !state.jobs.some((other) => other.retryOf === j.id && other.phase === 'ready'),
  )
  return (
    <div className="dd-exchange studioTaskCard">
      <div className="dd-task-heading">
        <div className="dd-by" tabIndex={workspace ? -1 : undefined}>
          <Sparkles />
          {episodeName}{' '}
          <small>
            R{job.base} ·{' '}
            {job.recipe?.request?.mode === 'plan'
              ? '制作方案'
              : job.recipe?.request?.mode === 'draft'
                ? job.recipe.request.picture === 'assets' && workspace ? '有声占位预览' : '有声草片'
                : '自动制作'}
          </small>
        </div>
        {workspace && liveActions}
      </div>
      <p role="status" className={job.phase === 'failed' ? 'vp-error' : ''}>
        {job.adoptedRevision
          ? '已提交到工程。'
          : declined
            ? '已放弃这份候选。'
            : job.detail || '等待执行…'}
      </p>
      {live && (workspace ? (
        <div className="dd-task-meter">
          {!!progress.total && <small>{progressText}</small>}
          <progress
            aria-label="制作进度"
            aria-valuetext={progress.total ? progressText : undefined}
            value={progress.total ? progress.done : undefined}
            max={progress.total || 1}
          />
        </div>
      ) : (
        <>
          <progress aria-label="制作进度" value={latest?.progress ?? job.progress} max="100" />
          {liveActions}
        </>
      ))}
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
          {!workspace && <details className="studioTaskDetails">
            <summary>制作详情</summary>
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
          {r.plots?.map((report) => (
            <PlotEvidence key={report.episode} report={report} />
          ))}
          {!!r.queue?.length && (
            <details className="vp-criteria">
              <summary>
                制作计划 · {completedSteps} / {steps}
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
          </details>}
          {r.phase === 'review' && r.candidate && !job.adoptedRevision && !declined && !stale && (
            <strong className="dd-pending">
              {r.final ? '成片候选' : r.preview ? '草片候选' : '修改候选'} · 尚未采用
            </strong>
          )}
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
          {!workspace && !!r.trace.length && (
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
            {job.phase === 'ready' && r?.phase === 'review' && !r.preview && !r.final && (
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
            {r?.phase === 'proposal' && <button onClick={() => void run('draft')}>先做草片</button>}
            {!stranded &&
              !(job.phase === 'ready' && job.recipe?.request?.existingDraft) &&
              (!r?.final || job.phase === 'failed') &&
              r?.phase !== 'question' &&
              (r?.phase !== 'review' || r.preview) && (
                <button className="outline" onClick={() => void run(isRoughTask(job) ? 'draft' : 'auto')}>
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
      {preview}
      {workspace && r && (
        <RoughDetails record={r} episode={episodeName}>
          {r.candidate && st.p && !stale && !live && <Impact before={st.p} next={r.candidate} studio={st} />}
        </RoughDetails>
      )}
    </div>
  )
}

const isRoughTask = (job: StudioJob) =>
  job.method === 'produce' && job.recipe?.request?.existingDraft === true

function roughTaskState(job: StudioJob) {
  if (activeJob(job)) return job.phase === 'queued' ? '排队中' : '制作中'
  if (job.stop === 'pause') return '已暂停'
  if (job.stop === 'cancel' || job.phase === 'cancelled') return '已取消'
  if (job.phase === 'failed') return '制作失败'
  if (job.phase === 'unknown') return '待核对'
  return job.media ? '可查看' : '查看结果'
}

export function DirectorDesk({ studio: st, open, view, children, conversation }: DeskProps) {
  const visible = view === '导演台' || view === '清单'
  const [attached, attach] = useState(true)
  const p = st.p!,
    e = st.e!,
    state = st.state!
  const compose = useDelegation(st, conversation?.prefill)
  const assistantView = view === '助手'
  const assistant = useDirectorAssistant(st, assistantView, st.visible || !!conversation)
  const [focus, setFocus] = useState(''),
    [from, setFrom] = useState(0),
    [to, setTo] = useState(0)
  const [frame, setFrame] = useState(0),
    [watch, setWatch] = useState<ReviewChoice>(),
    [section, setPanel] = useState('预览')
  const panel = view === '清单' ? '清单' : section
  const [settings, setSettings] = useState(false)
  const [roughRequest, setRoughRequest] = useState<StudioConversationRef>()
  const [taskId, setTaskId] = useState<string>()
  const [shotPreview, setShotPreview] = useState<{ job: string; shot: string }>()
  const [inspection, inspectShot] = useState<string>()
  const [comparison, compareShot] = useState<{ asset: string; receipt?: StudioJob }>()
  const [handoff, handoffShot] = useState<string>()
  const shotButton = useRef<HTMLButtonElement>(null)
  const taskStage = useRef<HTMLDivElement>(null)
  const previousView = useRef(view)
  const [issuesOnly, filterIssues] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const textOnly = st.approval?.mode === 'chat'
  const jobs = state.jobs.filter(
    (j) =>
      j.target === e.id &&
      (j.method === 'produce' || (j.method === 'direct' && j.recipe?.request?.chat === 'desk')),
  )
  const roughJobs = jobs.filter(isRoughTask)
  const selectedTask = roughJobs.find((job) => job.id === taskId)
  const live = state.jobs.find((j) => j.method === 'produce' && activeJob(j))
  const currentProduction = live?.target === e.id ? live : roughJobs.find((j) =>
    (j.base === state.revision || j.adoptedRevision === state.revision) && j.stop !== 'cancel' &&
    !state.jobs.some((action) => action.method === 'dismiss' && action.target === j.id),
  )
  const savedEpisode = (state.project as Project | undefined)?.episodes.find((ep) => ep.id === e.id)
  const hasStoryboard = e.shots.some((s) => s.action.trim() || s.prompt.trim() || s.line.trim() || s.media)
  const savedStoryboard = savedEpisode?.shots.some((s) => s.action.trim() || s.prompt.trim() || s.line.trim() || s.media)
  const draftIssue = savedEpisode && roughDraftIssue(savedEpisode)
  const wanIssue = savedEpisode && roughDraftIssue(savedEpisode, 'wan')
  const canMakeRough = !!savedStoryboard && !draftIssue
  const wanReady = !!state.services?.generation && !wanIssue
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
    else if (!visible) setFocus('')
  }, [manual, view])
  useEffect(() => {
    if (focus && focus !== 'range' && !e.shots.some((s) => s.id === focus)) setFocus('')
  }, [e.shots, focus])
  async function send(text: string, ref: StudioConversationRef) {
    if (locked || !attached || textOnly || !state.services?.model) return false
    if (assistantView) return assistant.submit(text, ref)
    if (handoff && handoff !== focus) {
      st.warn('委托的镜头已变化。请重新从镜头详情交给 AI。')
      return false
    }
    const scoped = !!handoff
    const request = scoped ? {
      episode: e.id,
      focus,
      page: '导演台',
      mode: 'plan',
      text: text.trim(),
    } : {
      ...compose.args,
      text: text.trim(),
      note,
      page: visible && panel === '清单' ? '导演台' : visible && panel !== '预览' ? panel : view,
      episode: e.id,
      ...(focus === 'range' ? { from, to } : focus ? { focus } : {}),
    }
    const reply = await st.perform('produce', request, ref)
    if (!reply?.job) return false
    if (scoped) handoffShot(undefined)
    else compose.clear()
    linkNote(undefined)
    setSettings(false)
    setPanel('预览')
    if (view === '清单') open('导演台')
    setTaskId(undefined)
    setWatch(undefined)
    return true
  }
  useEffect(() => {
    setWatch(undefined)
    setTaskId(undefined)
  }, [state.revision])
  const page = (key: string) => {
    if (view !== '导演台') open('导演台')
    setPanel(key)
  }
  const pick = (w: ReviewChoice) => {
    setTaskId(undefined)
    compareShot(undefined)
    setWatch(w)
    page('预览')
    conversation?.revealWorkspace?.()
  }
  const select = (i: number, button: HTMLButtonElement) => {
    const row = rows[i]
    openShotDetails(row.shot.id, button)
    setFrame(row.start)
    if (!historical && e.shots.some((s) => s.id === row.shot.id)) {
      if (note && focus !== row.shot.id) linkNote(undefined)
      setFocus(row.shot.id)
      st.shotSelect(row.shot.id, 0)
    } else setFocus('')
  }
  function openShotDetails(id: string, button: HTMLButtonElement) {
    shotButton.current = button
    inspectShot(id)
    compareShot(undefined)
    if (e.shots.some((s) => s.id === id)) {
      st.shotSelect(id)
      setFocus(id)
      if (id !== focus) linkNote(undefined)
    }
  }
  function closeShotDetails() {
    inspectShot(undefined)
    compareShot(undefined)
    shotButton.current?.focus()
  }
  const locked = st.busy || !!live || st.conflict || jobs.some(activeJob)
  function openTasks() {
    if (conversation) conversation.open()
    else {
      open('分镜')
      st.wait(true)
    }
  }
  function showRoughTask(id: string) {
    setTaskId(id)
    page('预览')
    conversation?.revealWorkspace?.()
    requestAnimationFrame(() => taskStage.current?.querySelector<HTMLElement>('.dd-by')?.focus({ preventScroll: true }))
  }
  const upgradingPreview = wanReady && currentProduction?.phase === 'ready' &&
    currentProduction.recipe?.request?.picture === 'assets'
  const pendingProduction = upgradingPreview ? undefined : currentProduction
  const inlineTask = !media && pendingProduction && isRoughTask(pendingProduction) ? pendingProduction : undefined
  const previewTask = selectedTask ?? inlineTask
  const showingTask = panel === '预览' && !!previewTask
  const inspectedRun = showingTask && previewTask ? productionRecord(previewTask) : undefined
  const inspectedEpisode = inspectedRun?.candidate?.episodes.find((entry) => entry.id === e.id) ?? episode
  const inspectedCurrent = e.shots.find((s) => s.id === inspection)
  const inspectedSnapshot = inspectedEpisode.shots.find((s) => s.id === inspection)
  const inspected = panel === '预览' ? inspectedCurrent ?? inspectedSnapshot : undefined
  const inspectedIndex = inspectedEpisode.shots.findIndex((s) => s.id === inspection)
  const comparisonAsset = comparison && state.assets.find((asset) => asset.id === comparison.asset)
  const pictureReceipt = inspectedRun?.steps?.['video-' + inspection] ?? inspectedSnapshot?.take
  const inspectedReceipt = inspected && (
    state.jobs.find((job) => job.id === (comparison?.receipt?.id ?? pictureReceipt) && job.target === inspected.id) ??
    (showingTask ? state.jobs.find((job) => job.parent === previewTask?.id && job.method === 'generate' && job.target === inspected.id) : undefined) ??
    state.jobs.find((job) => job.id === inspectedCurrent?.take && job.target === inspected.id)
  )
  const baseline = state.assets.find((asset) => asset.id === inspectedSnapshot?.media)
  function delegateShot(s: Shot) {
    if (!conversation || !inspectedCurrent) return
    const native = !!state.services?.model && !textOnly
    const label = `第 ${e.shots.indexOf(s) + 1} 镜「${s.title}」`
    const text = native
      ? `为${label}拟一版修改方案。先核对当前镜头，保留现有画面与其他镜头。`
      : `我在检查${label}。画面动作是：${s.action.slice(0, 500)}\n请建议怎样改写这一镜的画面描述。`
    if (!conversation.prefill(text)) return
    setFocus(s.id)
    linkNote(undefined)
    attach(true)
    handoffShot(native ? s.id : undefined)
  }
  const recentRough = live?.target === e.id && isRoughTask(live) ? live : roughJobs[0]
  const roughBlocked = !canMakeRough || locked || !!st.draft || textOnly || !!pendingProduction
  async function makeRough(picture: 'wan' | 'assets', ref = conversation?.reference?.()) {
    if (roughBlocked || (picture === 'wan' ? !wanReady : upgradingPreview)) return false
    const sent = await st.perform('produce', { episode: e.id, existingDraft: true, picture }, ref)
    if (!sent?.job) return false
    setRoughRequest(undefined)
    showRoughTask(sent.job)
    return true
  }
  function start(text: string, ref: StudioConversationRef) {
    const command = text.trim().replace(/[。！!]+$/u, '')
    if (handoff || assistantView || compose.draft.source || !(
      command === '制作本集草片' || (!focus && (command === '开始' || command === '开始制作'))
    )) return
    return (async () => {
      page('预览')
      if (pendingProduction) {
        if (isRoughTask(pendingProduction)) showRoughTask(pendingProduction.id)
        else openTasks()
        return true
      }
      if (!roughBlocked && wanReady) return makeRough('wan', ref)
      setRoughRequest(ref)
      return true
    })()
  }
  const hasPreviousCut = !!(result?.preview || result?.final) && (!!st.draft ||
    (chosen?.base !== state.revision && chosen?.adoptedRevision !== state.revision))
  const canOpenProduction = !!savedStoryboard || !!media || !!currentProduction || !!latest
  const productionStatus = textOnly ? '切换授权方式后可制作本集。'
    : st.draft ? '有未保存修改。保存后可按当前版本制作。'
    : live ? '已有制作任务，请等待或查看进度。'
    : !savedStoryboard ? '先在第 2 步编写并保存本集分镜。'
    : draftIssue || (wanReady ? '确认后用本机 Wan 制作本集视频。'
      : wanIssue || '本机 Wan 未就绪。连接后可生成视频，也可以先看占位预览。')
  function roughActions(ref?: StudioConversationRef) {
    if (textOnly || !canMakeRough || pendingProduction) return
    return (
      <>
        {wanReady ? (
          <button className="primary" disabled={roughBlocked} onClick={() => void makeRough('wan', ref)}>
            <Film /> 制作本集草片
          </button>
        ) : !state.services?.generation && st.openVideoSettings && (
          <button className="primary" onClick={st.openVideoSettings}>连接 Wan</button>
        )}
        {!upgradingPreview && (
          <button className="outline" disabled={roughBlocked} onClick={() => void makeRough('assets', ref)}>
            制作占位预览
          </button>
        )}
      </>
    )
  }
  const taskShots = showingTask && previewTask ? roughShots(
    previewTask, inspectedRun, state, previewTask.base === state.revision ? savedEpisode : undefined,
  ) : []
  function taskPanel(job: StudioJob) {
    const index = shotPreview?.job === job.id ? taskShots.findIndex((entry) => entry.shot.id === shotPreview.shot) : -1
    const shot = taskShots[index]
    const canReturn = !!selectedTask && selectedTask.id !== inlineTask?.id
    return (
        <section className="dd-task-stage" aria-label="本集草片任务">
          <div className="dd-task-panel" ref={taskStage}>
            {(roughJobs.length > 1 || canReturn) && (
              <div className="vp-toolbar dd-task-navigation">
                {roughJobs.length > 1 && (
                  <select aria-label="选择草片任务" value={job.id} onChange={(event) => {
                    setTaskId(event.target.value)
                    compareShot(undefined)
                  }}>
                    {roughJobs.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        R{entry.base} · {new Date(entry.created).toLocaleTimeString()} · {roughTaskState(entry)}
                      </option>
                    ))}
                  </select>
                )}
                {canReturn && (
                  <button className="outline" onClick={() => setTaskId(undefined)}>返回当前</button>
                )}
              </div>
            )}
            <Request
              workspace key={job.id} job={job} st={st} shots={taskShots}
              onWatch={pick} onContinue={showRoughTask} locked={locked || textOnly}
              preview={comparisonAsset && inspected && inspectedIndex >= 0 ? (
                <RoughShotPreview shot={inspected} file={comparisonAsset} index={inspectedIndex} st={st}
                  version={comparison?.receipt && '候选画面'} close={() => compareShot(undefined)} />
              ) : shot?.video && (
                <RoughShotPreview shot={shot.shot} file={shot.video} index={index} st={st} close={() => {
                  setShotPreview(undefined)
                  shotButton.current?.focus()
                }} />
              )}
            />
          </div>
        </section>
    )
  }
  function filmstrip() {
    if (showingTask && previewTask && taskShots.length) {
      return (
        <div className="dd-strip">
          <ShotStrip
            shots={taskShots.map((entry) => entry.shot)} production={taskShots} active={inspection} st={st} strip={strip}
            onSelect={(i, button) => {
              const entry = taskShots[i]
              openShotDetails(entry.shot.id, button)
              setTaskId(previewTask.id)
              setShotPreview(entry.video ? { job: previewTask.id, shot: entry.shot.id } : undefined)
            }}
          />
        </div>
      )
    }
    if (!rows.length) return null
    return (
      <div className="dd-strip">
        {!canEdit && (
          <small className="dd-context-note">
            回放与当前剪辑不同。切回当前工程，或采用候选后再精调。
          </small>
        )}
        <div className="vp-toolbar">
          <strong>分镜</strong>
          <small>{rows.length} 镜 · {duration(episode) / fps} 秒</small>
          <div className="grow" />
          <small>
            {st.draft ? '回放未含修改' : versionLabel + ' · R' + (choice === 'original' ? state.revision : chosen?.base)}
          </small>
          <button
            title={canEdit ? '精调本镜对白' : '请先采用此版或切回当前工程'}
            disabled={!canEdit}
            onClick={() => refine('对白')}
          >精调对白</button>
          <button
            disabled={!canEdit}
            title={canEdit ? '编辑当前工程中的对应镜头' : '请先采用此版或切回当前工程'}
            onClick={() => refine()}
          ><SlidersHorizontal /> 精调</button>
        </div>
        <ShotStrip shots={episode.shots} st={st} active={inspection ?? current?.shot.id} onSelect={select} strip={strip} />
      </div>
    )
  }
  const canAdopt = chosen && result?.phase === 'review' && chosen.phase === 'ready' &&
    !!result.candidate && !chosen.adoptedRevision && !chosen.stop && !st.draft &&
    chosen.base === state.revision && !locked && !textOnly &&
    (result.final ? choice === 'final' : choice === 'preview') &&
    !jobs.some((j) => j.retryOf === chosen.id && j.phase !== 'failed')
  const targetLabel = focus === 'range'
    ? `${from / fps}–${to / fps} 秒`
    : e.shots.find((s) => s.id === focus)?.title ?? e.name
  const controls = !textOnly && (
    <div className="directorControls" aria-label="导演委托范围">
      {attached && assistantView ? (
        <div className="line">
          <span>{assistant.label}</span>
          <button type="button" aria-label="移除导演目标" onClick={() => attach(false)}><X /></button>
        </div>
      ) : attached ? (
        <>
          <div className="line">
            <select aria-label="导演目标" value={focus} onChange={(ev) => {
              const value = ev.target.value
              setFocus(value)
              if (value === 'range') setTo(duration(e))
              else if (value) st.shotSelect(value)
              if (note) linkNote(undefined)
            }}>
              <option value="">整集 · {e.name}</option>
              {!!e.shots.length && <option value="range">按时间范围</option>}
              {e.shots.map((s, i) => <option key={s.id} value={s.id}>{i + 1} · {s.title}</option>)}
            </select>
            <button type="button" title="移除导演目标" aria-label="移除导演目标" onClick={() => attach(false)}>
              <X />
            </button>
            <button type="button" title="制作选项" aria-expanded={settings} onClick={() => setSettings(!settings)}>
              <SlidersHorizontal />
            </button>
          </div>
          {focus === 'range' && (
            <div className="line">
              <input type="number" aria-label="选区起始秒" min={0} step=".04" value={from / fps}
                onChange={(ev) => setFrom(Math.round(+ev.target.value * fps))} />
              至
              <input type="number" aria-label="选区结束秒" min={0} step=".04" value={to / fps}
                onChange={(ev) => setTo(Math.round(+ev.target.value * fps))} /> 秒
            </div>
          )}
          {settings && (
            <div className="dd-more" role="region" aria-label="本次制作选项">
              <div className="vp-wrap">{compose.controls}</div>
              {compose.options}
            </div>
          )}
          {handoff && (
            <small>
              {handoff === focus ? '本次只为所选镜头拟方案，等待审核。' : '所选镜头与当前委托不同。'}
              {' '}<button type="button" onClick={() => handoffShot(undefined)}>退出镜头委托</button>
            </small>
          )}
          {note && <small>已关联逐帧意见 · <button type="button" onClick={() => linkNote(undefined)}>取消关联</button></small>}
          {compose.draft.source && <small>已附原文 · {compose.draft.filename}</small>}
          {!state.services?.model && (
            <small>可输入「开始」准备本集草片，其他消息用于讨论。</small>
          )}
          {roughRequest && (
            <div className="dd-rough-options">
              <small role="status">{productionStatus}</small>
              <div className="vp-toolbar">{roughActions(roughRequest)}</div>
            </div>
          )}
          {live && live.target !== e.id && <small>另一集正在制作。</small>}
        </>
      ) : <button type="button" onClick={() => attach(true)}>关联导演目标</button>}
    </div>
  )
  useLayoutEffect(() => conversation?.register({
    label: assistantView ? assistant.label : targetLabel,
    contextLabel: `《${p.name}》 · ${e.name}`,
    origin: state.jobs.find((job) => job.conversation?.attached)?.conversation,
    attached: attached && !textOnly,
    ready: !locked && !!state.services?.model && (!assistantView || assistant.ready),
    controls,
    start,
    send,
    items: [...jobs.slice().reverse().map((job) => ({
      id: job.id,
      created: job.created,
      conversation: job.conversation,
      text: isRoughTask(job) || job.conversation?.attached || job.retryOf ? undefined : job.recipe?.brief,
      content: isRoughTask(job) ? (
        <button className="dd-task-link" onClick={() => showRoughTask(job.id)} title={'查看草片任务 · R' + job.base}>
          <Film /> 草片任务 <small>{roughTaskState(job)}</small>
        </button>
      ) : job.method === 'direct' ? (
        <div className="dd-exchange studioTaskCard">
          <p role="status">{job.detail || '正在回复…'}</p>
          {activeJob(job) && <button onClick={() => void st.perform('cancel', { id: job.id })}>停止回复</button>}
        </div>
      ) : <Request job={job} st={st} onWatch={pick} locked={locked || textOnly} />,
    })), ...assistant.items.slice().reverse()],
  }))
  const findings = checkCut(displayed, episode, state.assets, state.jobs)
  return (
    <div className="dd" data-mode={visible ? 'desk' : 'edit'}>
      <nav className="dd-steps" aria-label="短剧制作步骤">
        <button aria-current={visible && panel === '需求' ? 'step' : undefined} onClick={() => page('需求')}>
          <span>1</span> 确认需求
        </button>
        <button aria-current={view === '分镜' ? 'step' : undefined} onClick={() => open('分镜')}>
          <span>2</span> 核对分镜
        </button>
        <button aria-current={visible && panel !== '需求' ? 'step' : undefined} disabled={!canOpenProduction} onClick={() => page('预览')}>
          <span>3</span> 制作与预览
        </button>
      </nav>
      {!visible && (
        <div className="dd-workspace">
          <ReviewPrompt.Provider
            value={(shot, text, id) => {
              if (!conversation?.prefill(text)) return
              setFocus(shot)
              st.shotSelect(shot)
              linkNote(id)
              attach(true)
              setPanel('预览')
              open('导演台')
            }}
          >
            {children(assistant.panel)}
          </ReviewPrompt.Provider>
        </div>
      )}
      {visible && (
        <section className="dd-canvas">
          <div className="dd-bar">
            <div className="vp-tabs" role="group" aria-label="导演台视图">
              {[
                ['预览', '预览'],
                ['剧本', '剧本速览'],
                ['资产', '资产'],
                ['审片', '审片记录'],
                ['清单', '本集清单'],
              ].map(([key, label]) => (
                <button key={key} aria-pressed={panel === key} onClick={() => page(key)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="vp-toolbar">
              {panel === '预览' && !previewTask && recentRough && (
                <button onClick={() => showRoughTask(recentRough.id)}>任务记录</button>
              )}
              {actual?.media && (
                <button
                  aria-pressed={!showingTask && choice === 'original'}
                  onClick={() => pick({ job: chosen?.id ?? '', cut: 'original' })}
                >
                  原版
                </button>
              )}
              {result?.preview && (
                <button
                  aria-pressed={!showingTask && choice === 'preview'}
                  onClick={() => pick({ job: chosen!.id, cut: 'preview' })}
                >
                  草片
                </button>
              )}
              {result?.previous && (
                <button
                  aria-pressed={!showingTask && choice === 'previous'}
                  onClick={() => pick({ job: chosen!.id, cut: 'previous' })}
                >
                  返工前
                </button>
              )}
              {result?.final && (
                <button
                  aria-pressed={!showingTask && choice === 'final'}
                  onClick={() => pick({ job: chosen!.id, cut: 'final' })}
                >
                  {result.previous ? '返工后' : '候选'}
                </button>
              )}
              {panel === '预览' && !previewTask && canAdopt && chosen && (
                <button className="primary" onClick={() => void st.perform('adopt', { job: chosen.id })}>
                  <Check />
                  采用此版
                </button>
              )}
              <button
                aria-label={'另存' + versionLabel}
                title={'另存' + versionLabel}
                disabled={locked || showingTask || choice === 'rejected'}
                onClick={() => (media ? void st.perform('deliver', { id: media }) : open('审片'))}
              >
                <Download />
              </button>
            </div>
          </div>
          <div className="dd-view-layout" data-inspecting={!!inspected}>
            <div className="dd-view-main">
          {!showingTask && choice === 'original' &&
            actual &&
            frameThreads(state, e, actual).some((x) => !x.closed) && (
              <small className="vp-review-note">有未关闭的逐帧意见，请在审片页核对。</small>
            )}
          {!showingTask && choice === 'rejected' && (
            <small className="vp-error">复审未通过，仅供对照。采用按钮保留初版。</small>
          )}
          {panel === '需求' ? (
            <div className="dd-doc vf dd-brief">
              <h2>创作要求</h2>
              <textarea
                aria-label="创作要求"
                maxLength={8000}
                value={p.idea}
                onChange={(event) => st.edit((project) => { project.idea = event.target.value })}
              />
              <p>修改要求后，已有分镜仍可编辑。制作使用已保存的分镜。</p>
              <div className="vp-toolbar">
                {st.draft && <button className="primary" disabled={locked} onClick={() => void st.perform()}>保存修改</button>}
                <button className={st.draft ? 'outline' : 'primary'} onClick={() => open('分镜')}>核对分镜</button>
              </div>
            </div>
          ) : panel === '清单' ? (
            <Workflow
              studio={st}
              open={open}
              done={() => {
                setWatch(undefined)
                setTaskId(undefined)
                setPanel('预览')
              }}
            />
          ) : panel === '预览' && previewTask ? (
            taskPanel(previewTask)
          ) : panel === '预览' ? (
            <>
              {(upgradingPreview || hasPreviousCut) && media && !pendingProduction && (
                <div className="vp-toolbar dd-upgrade">
                  <small>{hasPreviousCut ? '正在查看旧草片。可以按当前分镜重新制作。' : '当前播放占位预览，可以继续生成本集视频。'}</small>
                  {roughActions()}
                </div>
              )}
              {media && live?.target === e.id && (
                <div className="vp-toolbar dd-upgrade">
                  <small role="status">{live.detail || '草片制作中'}</small>
                  {!isRoughTask(live) && <button className="outline" onClick={openTasks}>查看制作任务</button>}
                </div>
              )}
              {comparisonAsset && inspected && inspectedIndex >= 0 ? (
                <RoughShotPreview shot={inspected} file={comparisonAsset} index={inspectedIndex} st={st}
                  version={comparison?.receipt && '候选画面'} close={() => compareShot(undefined)} />
              ) : media && visible ? (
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
                  {pendingProduction ? (
                    <>
                      <h2>{activeJob(pendingProduction) ? '草片制作中' : '本集已有制作任务'}</h2>
                      <p>{pendingProduction.detail || '等待制作进度。'}</p>
                    </>
                  ) : hasStoryboard ? (
                    <>
                      <h2>{st.draft ? '分镜有未保存修改' : '分镜已保存'}</h2>
                      <p>{productionStatus}</p>
                      {hasPreviousCut && <small>当前分镜已更新。旧草片可从上方回看。</small>}
                    </>
                  ) : (
                    <>
                      <h2>{e.shots.length ? '还没有可播放版本' : '从故事或素材开始'}</h2>
                      {p.idea && <p>{p.idea}</p>}
                    </>
                  )}
                  <div className="vp-toolbar">
                    {pendingProduction ? (
                      <button className="primary" onClick={openTasks}>查看制作任务</button>
                    ) : hasStoryboard ? (
                      canMakeRough ? roughActions() : !textOnly && (
                        <button className="outline" onClick={() => page('清单')}>查看制作清单</button>
                      )
                    ) : conversation && (
                      <button
                        className="outline"
                        onClick={() => {
                          attach(true)
                          conversation.open()
                        }}
                      >
                        <Sparkles />
                        在太初 AI 描述故事
                      </button>
                    )}
                    <button onClick={() => void st.perform('import')}>
                      <Paperclip />
                      导入素材
                    </button>
                    <button onClick={() => open('分镜')}>手工编辑</button>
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
            </div>
            {inspected && (
              <ShotWorkbench
                studio={st} shot={inspected} index={Math.max(0, inspectedIndex)}
                current={!!inspectedCurrent && st.selected?.id === inspected.id}
                receipt={inspectedReceipt} baseline={baseline} compare={comparison?.asset}
                show={(asset, receipt) => compareShot(asset ? { asset, receipt } : undefined)}
                blocked={!!live}
                handoff={conversation && inspectedCurrent ? () => delegateShot(inspectedCurrent) : undefined}
                close={closeShotDetails}
              />
            )}
          </div>
          {panel === '预览' && filmstrip()}
        </section>
      )}
    </div>
  )
}
