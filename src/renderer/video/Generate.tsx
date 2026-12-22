import { Ballot, votes } from './Preparation.tsx'
import { useState } from 'react'
import { Film, Shuffle, Check } from 'lucide-react'
import { activeJob, type StudioAsset, type StudioJob } from '../../shared/studio.ts'
import { ShotInputs } from './ShotInputs.tsx'
import {
  direction,
  sourceChanged,
  motionNote,
  bindMedia,
  referenceImage,
  seconds,
  wanFrames,
  dimensions,
  wanSizes,
  type Reference,
} from '../../shared/video.ts'
import { Field, FileChoice, Text, Dial } from './Fields.tsx'
import { Thumb } from './Monitor.tsx'
import type { Studio } from './useStudio.ts'

const nextSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
export function Generate({
  studio,
  compare,
  show,
  workspace,
}: {
  studio: Studio
  compare?: string
  show: (source?: string, receipt?: StudioJob) => void
  workspace?: { receipt?: StudioJob; baseline?: StudioAsset; blocked: boolean }
}) {
  const { p, e, state, selected: s, perform, shotEdit, edit, busy, conflict } = studio
  const [reference, choose] = useState<Reference>(s?.reference ? 'shot' : 'none')
  const [steps, step] = useState(20)
  const [size, resize] = useState(448)
  const [seed, change] = useState(nextSeed)
  const [others, include] = useState<string[]>([])
  const [count, frames] = useState(0)
  const [quality, setQuality] = useState('draft')
  if (!state || !s || !e || !p) return null
  const all = state.jobs.filter((j) => j.target === s.id)
  const tasks = all.filter((j) => ['generate', 'recover', 'joinTake'].includes(j.method))
  const available = tasks.filter((j) => j.media && j.phase === 'ready')
  const pending = state.jobs.filter((j) => activeJob(j) && j.method === 'generate')
  const ratings = votes(studio)
  const group = workspace ? [s] : e.shots.filter((x) => x.id === s.id || others.includes(x.id))
  const image = referenceImage(p, s, reference)
  const fail = group.find(
    (x) =>
      x.locked ||
      (!x.action.trim() && !x.prompt.trim()) ||
      (reference !== 'none' && !referenceImage(p, x, reference)),
  )
  const over = group.length + pending.length > p.budget.batch
  const service = state.services?.generation
  const serviceLabel = service || (state.services?.generationStatus === 'offline'
    ? '服务离线'
    : state.services?.generationStatus === 'incompatible'
      ? '服务模式不兼容'
      : '未配置')
  const current = state.assets.find((a) => a.id === s.media) ?? workspace?.baseline
  const blocked = !!workspace?.blocked
  const saveNeeded = !!(workspace && studio.draft)
  const unavailable = !service || over || !!fail || busy || conflict || blocked || saveNeeded
  const busyPreview = all.find((j) => j.method === 'context' && activeJob(j))
  const previews = all.filter(
    (j) => j.method === 'context' && j.media && j.base === state.revision && !studio.draft,
  )
  function enqueue() {
    if (!e || unavailable) return
    const requests = group.map((x, i) => ({
      episode: e.id,
      shot: x.id,
      reference,
      width: size,
      steps,
      seed: (seed + i) >>> 0,
      length: count || undefined,
    }))
    void perform('generate', requests).then((result) => {
      if (result?.job) {
        include([])
        change(nextSeed())
      }
    })
  }
  function context(candidate?: string) {
    const prior = previews.find(
      (j) =>
        (j.recipe?.request?.quality ?? 'draft') === quality &&
        j.recipe?.request?.candidate === candidate,
    )
    return prior ? (
      <video
        className="vp-context"
        aria-label="与前后镜头连看"
        key={prior.id}
        controls
        preload="metadata"
        src={studio.url(prior.media!)}
      />
    ) : (
      <button
        disabled={!!busyPreview}
        onClick={() => void perform('context', { episode: e!.id, shot: s!.id, candidate, quality })}
      >
        连看前后镜
      </button>
    )
  }
  const inputs = (
    <>
      {workspace && (
        <Text title="画面与动作" value={s.action} rows={3} onChange={(action) => shotEdit({ action })} />
      )}
      <FileChoice
        title="镜头首帧"
        files={state.assets}
        kind={['image']}
        value={s.reference}
        change={(reference) => {
          shotEdit({ reference })
          choose(reference ? 'shot' : 'none')
        }}
      />
      <Field title="生成方式">
        <select aria-label="生成方式" value={reference} onChange={(ev) => choose(ev.target.value as Reference)}>
          <option value="none">文生视频</option>
          <option value="shot">首帧 · 镜头参考图</option>
          <option value="cast">首帧 · 首位有参考图的出镜人</option>
          <option value="location">首帧 · 场景参考图</option>
        </select>
      </Field>
      <small>
        仅发送一张首帧 · {image ? state.assets.find((a) => a.id === image)?.name : '当前只发送文字'}
        。同镜其他参考只用文字描述。
      </small>
      {image && (
        <button className="vp-refrow" onClick={() => show(compare === image ? undefined : image)}>
          <span className="vp-thumbnail">
            <Thumb studio={studio} file={state.assets.find((a) => a.id === image)} />
          </span>
          {compare === image ? '返回当前版' : '查看参考帧'}
        </button>
      )}
      <Text
        title="补充提示词"
        placeholder="细微表情、光线、动作速度…"
        value={s.prompt}
        rows={2}
        onChange={(prompt) => shotEdit({ prompt })}
      />
      {workspace && s.prompt && (
        <button type="button" onClick={() => shotEdit({ prompt: '' })}>清空本镜补充提示词</button>
      )}
    </>
  )
  const sampling = (
    <>
      <div className="vp-pair">
        <Field title="生成尺寸">
          <select aria-label="生成尺寸" value={size} onChange={(ev) => resize(+ev.target.value)}>
            {wanSizes.map((w) => (
              <option key={w} value={w}>
                {dimensions(p.aspect, w, 32).width} × {dimensions(p.aspect, w, 32).height}
              </option>
            ))}
          </select>
        </Field>
        <Field title="帧数 · 24 fps">
          <select aria-label="帧数 · 24 fps" value={count} onChange={(ev) => frames(+ev.target.value)}>
            <option value={0}>跟随 · {wanFrames(s)}</option>
            {[25, 49, 73, 97, 121].map((n) => (
              <option key={n} value={n}>
                {n} 帧
              </option>
            ))}
          </select>
        </Field>
      </div>
      {size < 448 && (
        <small className="vp-review-note">低分辨率试算可能出现跳镜，请仔细复核。</small>
      )}
      <small>
        源片约 {((count || wanFrames(s)) / 24).toFixed(2)} 秒，目标 {seconds(s.frames)} 秒。
        {(count || wanFrames(s)) / 24 < seconds(s.frames)
          ? '不足时默认保持末帧，可在镜头中调整。'
          : '采用后按目标时长裁切。'}
      </small>
      <details>
        <summary>{workspace ? '采样参数' : '采样参数和批量范围'}</summary>
        <div className="vp-stack">
          <Dial title="步数" value={steps} set={step} min={8} max={50} unit="" />
          <div className="vp-toolbar">
            <Field title="随机种子">
              <input
                aria-label="随机种子"
                type="number"
                min="0"
                max="4294967295"
                value={seed}
                onChange={(ev) =>
                  change(Math.max(0, Math.min(4294967295, Math.floor(+ev.target.value))))
                }
              />
            </Field>
            <button title="换种子" onClick={() => change(nextSeed())}>
              <Shuffle />
            </button>
          </div>
          {!workspace && <>
          <Dial
            title="批次上限"
            value={p.budget.batch}
            min={1}
            max={8}
            unit=" 镜"
            set={(n) =>
              edit((d) => {
                d.budget.batch = n
              })
            }
          />
          <small>勾选要一同生成的镜头。沿用各自的描述和参考图。参数共用，种子按顺序递增。</small>
          {e.shots
            .filter((x) => x.id !== s.id)
            .map((x) => (
              <label key={x.id}>
                <input
                  type="checkbox"
                  checked={others.includes(x.id)}
                  disabled={x.locked}
                  onChange={(ev) =>
                    include(
                      ev.target.checked ? [...others, x.id] : others.filter((y) => y !== x.id),
                    )
                  }
                />{' '}
                {x.title}
              </label>
            ))}
          </>}
        </div>
      </details>
    </>
  )
  return (
    <>
      {workspace ? (
        <>
          <ShotInputs studio={studio} shot={s} receipt={workspace.receipt} reference={reference} />
          <details className="dd-shot-adjust">
            <summary>调整生成输入</summary>
            <fieldset className="vp-stack" disabled={blocked || s.locked || busy || conflict}>
              {inputs}
              {sampling}
            </fieldset>
          </details>
        </>
      ) : (
        <>
          <div className="vp-toolbar">
            <h4><Film /> 镜头候选</h4>
            <div className="grow" />
            <small>{serviceLabel}</small>
          </div>
          <small>仅使用本机，单镜和整集服务费均为 ¥0。候选不会自动替换当前版。</small>
          {inputs}
          <details>
            <summary>将发送的画面描述</summary>
            <p>{direction(p, s)}</p>
          </details>
          {sampling}
        </>
      )}
      {fail && (
        <small className="vp-review-note">{fail.title} · 请检查锁定状态、画面描述和首帧。</small>
      )}
      {group.length > 1 && <small>本批次 · {group.map((s) => s.title).join('、')}</small>}
      {over && <small>超出批次上限，当前队列 {pending.length} 镜。</small>}
      {!service && (
        <div className="vp-toolbar">
          <small>连接离线 Wan 后可生成，也可导入已有视频。</small>
          {studio.openVideoSettings && (
            <button type="button" onClick={studio.openVideoSettings}>配置视频模型</button>
          )}
          <button type="button" onClick={() => void studio.refresh()}>重新检测</button>
        </div>
      )}
      {saveNeeded ? (
        <button className="primary" disabled={busy || conflict || blocked} onClick={() => void perform()}>保存修改</button>
      ) : (
        <button className="primary" disabled={unavailable} onClick={enqueue}>
          {workspace ? '生成本镜候选' : `生成 ${group.length} 镜 · ¥0`}
        </button>
      )}
      {tasks.filter((job) => activeJob(job) && (!workspace || !job.parent)).map((j) => (
        <div className="vp-take" key={j.id}>
          <progress max={100} value={j.progress} />
          {j.detail || '排队中'}
          <button onClick={() => void perform('cancel', { id: j.id })}>取消任务</button>
        </div>
      ))}
      {tasks[0]?.phase === 'failed' && <p className="vp-error">{tasks[0].detail}</p>}
      {workspace && tasks.filter((job) => job.method === 'generate' && job.phase === 'unknown' &&
        !state.jobs.some((next) => next.retryOf === job.id && (next.phase === 'ready' || activeJob(next))),
      ).map((job) => (
        <div className="vp-take" key={job.id}>
          <small>结果待核对 · 原任务号 {job.external ?? job.id}</small>
          <button disabled={busy || blocked || !service} onClick={() => void perform('recover', { job: job.id })}>核对原任务</button>
        </div>
      ))}
      {!workspace && <Field title="连看质量">
        <select value={quality} onChange={(ev) => setQuality(ev.target.value)}>
          <option value="draft">草片尺寸</option>
          <option value="final">成片尺寸 · 短边 {p.resolution ?? 1080} px</option>
        </select>
      </Field>}
      {!workspace && busyPreview && <small>正在合成相邻镜头…</small>}
      {current && (
        <div className="vp-take">
          <b>{s.media ? '当前版' : '草片中的画面'} · {s.title}</b>
          <button onClick={() => show()}>查看当前版</button>
          {!workspace && context()}
        </div>
      )}
      {available.map((j, i) => {
        const a = state.assets.find((f) => f.id === j.media)
        if (!a) return null
        const stale = sourceChanged(p, s, j)
        return (
          <div key={j.id} className="vp-take">
            <div className="vp-toolbar">
              <span className="vp-thumbnail">
                <Thumb file={a} studio={studio} />
              </span>
              <div>
                <b>
                  候选 {available.length - i} · {a.duration?.toFixed(2)} s
                </b>
                <p>
                  {a.width} × {a.height}
                </p>
              </div>
            </div>
            <small>
              {new Date(j.created).toLocaleTimeString()} ·{' '}
              {j.method === 'joinTake' ? '尾帧续接' : '种子 ' + String(j.recipe?.request?.seed)}
              {stale ? ' · 生成依据已变更' : ''}
            </small>
            {motionNote(j) && <small className="vp-review-note">{motionNote(j)}</small>}
            <div className="vp-wrap">
              <button
                aria-pressed={compare === a.id}
                onClick={() => compare === a.id ? show() : show(a.id, j)}
              >
                {compare === a.id ? '返回当前' : '对比'}
              </button>
              {!workspace && j.method !== 'joinTake' &&
                current?.kind === 'video' &&
                current.id !== a.id &&
                s.reference &&
                j.recipe?.request?.image === s.reference && (
                  <button
                    disabled={busy || s.locked || stale || conflict}
                    onClick={() =>
                      void perform('joinTake', { episode: e.id, shot: s.id, candidate: j.id })
                    }
                  >
                    核对尾帧并续接
                  </button>
                )}
              {j.method === 'joinTake' && (
                <small>采用时将续接片段变速铺满当前镜长，保留独立音轨。</small>
              )}
              <button
                className="outline"
                disabled={
                  blocked || saveNeeded || busy || s.locked || stale || s.take === j.id || conflict || ratings.get(j.id)?.choice === '退回'
                }
                onClick={() => {
                  shotEdit({
                    ...bindMedia(a, s, j),
                    ...(j.method === 'joinTake' ? { fit: 'stretch' as const } : {}),
                  })
                  show()
                  void perform()
                }}
              >
                <Check />
                {s.take === j.id ? '已采用' : '采用'}
              </button>
            </div>
            {workspace ? (
              <details><summary>候选评审</summary><Ballot st={studio} job={j} /></details>
            ) : <><Ballot st={studio} job={j} />{context(j.id)}</>}
          </div>
        )
      })}
    </>
  )
}
