import { overlayOpen } from '../ui/motion.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Scissors,
  ArrowLeft,
  ArrowRight,
  Image as Picture,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  clock,
  dimensions,
  fps,
  duration,
  timeline,
  splitShot,
  cueText,
  type Shot,
} from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'
import type { StudioAsset } from '../../shared/studio.ts'

export function Thumb({ file, studio }: { file?: StudioAsset; studio: Studio }) {
  const key = file?.poster ?? (file?.kind === 'image' ? file.id : undefined)
  return key ? <img src={studio.url(key)} alt="" loading="lazy" /> : <Picture size={17} />
}
export function Monitor({
  studio,
  compare,
  clear,
}: {
  studio: Studio
  compare?: string
  clear: () => void
}) {
  const { selected: s, e, state, p, shotSelect, edit, url } = studio
  const last = studio.playhead
  const [frame, move] = useState(() => (s?.id === last.current.shot ? last.current.frame : 0))
  const [playing, play] = useState(false)
  const [muted, mute] = useState(false)
  const [error, fail] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const voice = useRef<HTMLAudioElement>(null)
  const reference = compare ?? s?.media ?? s?.reference
  const asset = state?.assets.find((a) => a.id === reference)
  const recording = state?.assets.find((a) => a.id === s?.voice)
  const selectedShot = useRef(s?.id)
  const trim = compare ? 0 : (s?.trim ?? 0)
  const length = compare ? (asset?.frames ?? s?.frames ?? 1) : (s?.frames ?? 1)
  const rate =
    s?.fit === 'stretch' && !compare
      ? Math.max(0.1, ((asset?.frames ?? length) - trim) / length)
      : 1
  function jump(to: number) {
    const next = Math.max(0, Math.min(length - 1, to))
    move(next)
    if (video.current && video.current.readyState > 0) {
      const index = trim + Math.floor(next * rate)
      const count = asset?.frames ?? 1
      const at = !compare && s?.fit === 'loop' ? index % count : Math.min(count - 1, index)
      video.current.currentTime = (at + 0.25) / fps
    }
    if (voice.current && voice.current.readyState > 0)
      voice.current.currentTime = Math.max(0, (next - (s?.delay ?? 0)) / fps)
  }
  useEffect(() => {
    play(false)
    jump(
      selectedShot.current === s?.id ? frame : s?.id === last.current.shot ? last.current.frame : 0,
    )
    selectedShot.current = s?.id
    fail(false)
  }, [s?.id, reference, trim, length])
  useEffect(() => {
    const media = video.current
    if (!playing || !studio.visible) {
      if (!studio.visible) play(false)
      media?.pause()
      voice.current?.pause()
      return
    }
    const from = frame >= length - 1 ? 0 : frame
    jump(from)
    if (media) {
      media.volume = Math.min(1, (s?.originalGain ?? 100) / 100)
      media.playbackRate = Math.max(0.25, Math.min(4, rate))
      media.loop = !compare && s?.fit === 'loop'
      void media.play().catch(() => {})
    }
    let tick = 0
    const start = performance.now()
    function step(now: number) {
      const next = from + Math.floor(((now - start) * fps) / 1000)
      if (next >= length) {
        move(length - 1)
        play(false)
        return
      }
      move(next)
      if (
        voice.current &&
        !compare &&
        s &&
        next >= s.delay &&
        voice.current.paused &&
        !voice.current.ended
      ) {
        voice.current.volume = Math.min(1, s.voiceGain / 100)
        void voice.current.play().catch(() => {})
      }
      tick = requestAnimationFrame(step)
    }
    tick = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(tick)
      media?.pause()
      voice.current?.pause()
    }
  }, [playing, studio.visible, reference, s?.id])
  useEffect(() => {
    function key(ev: KeyboardEvent) {
      if (
        !studio.visible ||
        overlayOpen() ||
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLSelectElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLButtonElement ||
        ev.altKey ||
        ev.ctrlKey ||
        ev.metaKey ||
        ev.defaultPrevented
      )
        return
      if (ev.code === 'Space') {
        ev.preventDefault()
        play((v) => !v)
      }
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault()
        play(false)
        jump(frame + (ev.key === 'ArrowLeft' ? -1 : 1))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  useLayoutEffect(() => {
    if (!e || !s || s.id !== selectedShot.current || compare) return
    const row = timeline(e).find((x) => x.shot.id === s.id)
    if (!row) return
    const n = Math.max(0, Math.min(s.frames - 1, frame))
    last.current = { shot: s.id, frame: n }
    studio.timeBar.current?.style.setProperty(
      '--cursor',
      (100 * (row.start + n)) / duration(e) + '%',
    )
  }, [e, s, frame, compare, last, studio.timeBar])
  if (!e || !s || !p)
    return (
      <div className="vp-center">
        <Picture />
        <h3>从第一镜开始</h3>
        <p>导入素材，或先写下画面和对白。</p>
        <button className="primary" onClick={() => studio.addShot()}>
          添加镜头
        </button>
      </div>
    )
  const { width, height } = dimensions(p.aspect, p.resolution)
  const intervals = timeline(e)
  const item = intervals.find((x) => x.shot.id === s.id)!
  const total = duration(e)
  const subtitle =
    !compare &&
    p.captions.enabled &&
    frame >= s.delay &&
    frame < s.delay + (s.captionFrames ?? recording?.frames ?? s.frames) &&
    cueText(s)
  function step(n: number) {
    play(false)
    jump(frame + n)
  }
  function split() {
    let next = ''
    edit((p) => {
      const timeline = p.episodes.find((c) => c.id === e!.id)!
      next = splitShot(timeline, s!.id, frame)
    })
    if (next) shotSelect(next)
  }
  return (
    <div className="vp-monitor">
      <div className="vp-toolbar">
        <span className="vp-mono">{String(item.index + 1).padStart(2, '0')}</span>
        <strong className="cut">{s.title}</strong>
        <div className="grow" />
        {compare ? (
          <button onClick={clear} className="vp-on">
            查看当前版
          </button>
        ) : (
          <small>{s.media ? '当前版' : s.reference ? '参考帧' : '文字分镜'}</small>
        )}
      </div>
      <div className="vp-stage">
        <div
          className="vp-picture"
          style={{
            width: 'min(100%, ' + (100 * width) / height + 'cqh)',
            height: 'auto',
            aspectRatio: width + '/' + height,
          }}
        >
          {error ? (
            <div className="vp-slate">素材读取失败，请检查文件是否仍存在。</div>
          ) : asset?.kind === 'video' ? (
            <video
              key={reference}
              ref={video}
              muted={muted}
              src={url(asset.proxy ?? asset.id)}
              style={{ objectFit: p.fit ?? 'cover' }}
              playsInline
              onLoadedMetadata={() => jump(frame)}
              onError={() => fail(true)}
            />
          ) : asset?.kind === 'image' ? (
            <img
              style={{ objectFit: p.fit ?? 'cover' }}
              key={asset.id}
              src={url(asset.id)}
              alt={s.title}
              onError={() => fail(true)}
            />
          ) : (
            <div className="vp-slate">
              <small>
                {s.framing}　·　{s.movement}
              </small>
              <h3>{s.title}</h3>
              {s.action || '在右侧描述这一镜的画面'}
            </div>
          )}
          {recording && (
            <audio
              ref={voice}
              key={recording.id}
              muted={muted}
              src={url(recording.proxy ?? recording.id)}
            />
          )}
          {subtitle && (
            <span
              className="vp-caption"
              style={{
                bottom: p.captions.bottom + '%',
                fontSize: (p.captions.size / 10.8) * Math.min(1, height / width) + 'cqw',
                color: p.captions.color === 'yellow' ? '#ffdb71' : 'white',
              }}
            >
              {subtitle}
            </span>
          )}
        </div>
      </div>
      <div className="vp-transport">
        <input
          aria-label="定位帧"
          type="range"
          min={0}
          max={length - 1}
          value={Math.min(frame, length - 1)}
          onChange={(ev) => {
            play(false)
            jump(+ev.target.value)
          }}
        />
        <div className="vp-toolbar">
          <span className="vp-mono">
            {clock(item.start + frame)} <small>/ {clock(total)}</small>
          </span>
          <div className="grow" />
          <button title="上一帧" onClick={() => step(-1)} disabled={!frame}>
            <ChevronLeft />
          </button>
          <button
            title={playing ? '暂停' : '播放本镜'}
            className="vp-round"
            onClick={() => play(!playing)}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <button title="下一帧" onClick={() => step(1)} disabled={frame + 1 >= length}>
            <ChevronRight />
          </button>
          <div className="grow" />
          <button title={muted ? '取消静音' : '静音'} onClick={() => mute(!muted)}>
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
          <button
            title="按当前帧拆分"
            disabled={s.locked || !frame || s.fit !== 'cut' || !!compare || studio.busy}
            onClick={split}
          >
            <Scissors />
            拆分
          </button>
        </div>
      </div>
    </div>
  )
}

export function Timeline({
  studio,
  select,
  move,
}: {
  studio: Studio
  select: (s: Shot, tab?: string) => void
  move: (id: string, n: number) => void
}) {
  const { e, selected, state } = studio
  const lane = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    lane.current
      ?.querySelector('button[aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected?.id])
  if (!e?.shots.length || !state) return null
  const parts = timeline(e)
  const width = duration(e)
  const active = parts.find((p) => p.shot.id === selected?.id)!
  return (
    <div className="vp-timeline">
      <div className="vp-toolbar">
        <strong>时间线</strong>
        <small>
          {e.shots.length} 镜 · {clock(width)} · 25 fps
        </small>
        <div className="grow" />
        <button
          title="镜头前移"
          disabled={active.index === 0 || active.shot.locked}
          onClick={() => move(active.shot.id, active.index - 1)}
        >
          <ArrowLeft />
        </button>
        <button
          title="镜头后移"
          disabled={active.index === parts.length - 1 || active.shot.locked}
          onClick={() => move(active.shot.id, active.index + 1)}
        >
          <ArrowRight />
        </button>
      </div>
      <div className="vp-scroll">
        <div
          ref={lane}
          className="vp-time-layers"
          style={{ minWidth: Math.max(560, parts.length * 64) + 'px' }}
        >
          <div className="vp-time-needle" ref={studio.timeBar} aria-hidden="true" />
          <div className="vp-lane">
            <small>画面</small>
            {parts.map(({ shot: s, index }) => (
              <button
                key={s.id}
                aria-label={'定位镜头 ' + (index + 1)}
                aria-pressed={s.id === selected?.id}
                style={{ flex: s.frames + ' 1 0' }}
                onClick={() => select(s)}
              >
                <Thumb
                  studio={studio}
                  file={state.assets.find((a) => a.id === (s.media ?? s.reference))}
                />
                <b>{String(index + 1).padStart(2, '0')}</b>
              </button>
            ))}
          </div>
          <div className="vp-lane">
            <small>对白</small>
            <div className="vp-bars">
              {parts
                .filter((x) => x.shot.voice || x.shot.line)
                .map(({ shot: s, start }) => {
                  const length = state.assets.find((a) => a.id === s.voice)?.frames ?? s.frames
                  return (
                    <button
                      key={s.id}
                      onClick={() => select(s, '对白')}
                      title={s.line}
                      style={{
                        left: ((start + s.delay) / width) * 100 + '%',
                        width: (length / width) * 100 + '%',
                      }}
                    >
                      {s.line || '录音'}
                    </button>
                  )
                })}
            </div>
          </div>
          <div className="vp-lane">
            <small>字幕</small>
            <div className="vp-bars vp-cues">
              {parts
                .filter((x) => cueText(x.shot))
                .map(({ shot: s, start }) => (
                  <button
                    key={s.id}
                    onClick={() => select(s, '对白')}
                    style={{
                      left: ((start + s.delay) / width) * 100 + '%',
                      width:
                        ((s.captionFrames ??
                          state.assets.find((a) => a.id === s.voice)?.frames ??
                          s.frames - s.delay) /
                          width) *
                          100 +
                        '%',
                    }}
                  >
                    {cueText(s)}
                  </button>
                ))}
            </div>
          </div>
          {e.sounds.map((a) => (
            <div className="vp-lane" key={a.id}>
              <small>{a.role === 'music' ? '配乐' : a.role === 'fx' ? '音效' : '对白'}</small>
              <div className="vp-bars vp-mix">
                <button
                  title={
                    '编辑音轨 · ' + (state.assets.find((f) => f.id === a.asset)?.name ?? '音频')
                  }
                  onClick={() =>
                    select(parts.find((x) => x.shot.id === a.anchor)?.shot ?? active.shot, '混音')
                  }
                  style={{
                    left:
                      (((parts.find((c) => c.shot.id === a.anchor)?.start ?? 0) + a.offset) /
                        width) *
                        100 +
                      '%',
                    width: (a.frames / width) * 100 + '%',
                  }}
                >
                  {state.assets.find((f) => f.id === a.asset)?.name}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
