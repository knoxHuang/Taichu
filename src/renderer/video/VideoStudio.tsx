import { PaneDivider } from '../ui/PaneDivider.tsx'
import { Plot } from './Preparation.tsx'
import { overlayOpen } from '../ui/motion.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Clapperboard,
  FolderOpen,
  History,
  Lock,
  Plus,
  Redo2,
  Save,
  Undo2,
  X,
} from 'lucide-react'
import { activeJob } from '../../shared/studio.ts'
import { aspectOptions, type Aspect, duration, seconds, type Shot } from '../../shared/video.ts'
import { Text } from './Fields.tsx'
import { Monitor, Thumb, Timeline } from './Monitor.tsx'
import { Writer } from './Writer.tsx'
import { Versions } from './Versions.tsx'
import { Generate } from './Generate.tsx'
import { Inspector } from './Inspector.tsx'
import { useStudio, type Studio, type StudioProps } from './useStudio.ts'

import { Setup } from './Setup.tsx'
import { Library, Jobs } from './Library.tsx'
import { Review } from './Review.tsx'
import './video.css'
import { FutureWorkbench } from './FutureWorkbench.tsx'
import { DirectorDesk, useDelegation } from './DirectorDesk.tsx'
function Start({ studio, open }: { studio: Studio; open: (view: string) => void }) {
  const compose = useDelegation(studio)
  const [title, name] = useState('')
  const { text: idea, write } = compose
  const [aspect, setAspect] = useState<Aspect>('9:16')
  return (
    <div className="vp-start">
      <form
        onSubmit={(ev) => {
          ev.preventDefault()
          open(compose.args.source ? '导演台' : '分镜')
          void studio.create(title, idea, aspect, undefined, compose.draft)
        }}
      >
        <div className="vp-mark">
          <Clapperboard />
        </div>
        <small>短剧制作</small>
        <h1>开始一部短剧</h1>
        <p>写下故事或导入小说，交给导演拟稿。已有素材可先创建工程，再直接入剪。</p>
        <Text title="剧名" value={title} onChange={name} placeholder="未命名短剧" max={100} />
        <Text
          title="故事梗概"
          value={idea}
          onChange={write}
          placeholder="谁在什么地方，面临怎样的选择？也可以稍后填写。"
          rows={4}
          max={8000}
        />
        <div className="vp-wrap vp-create-tools">{compose.controls}</div>
        {compose.args.source && (
          <small>
            已附{compose.draft.filename}
            。创建工程后原文暂存于本次导演输入，委托改编并采用后才写入工程。
          </small>
        )}
        <details>
          <summary>制作选项</summary>
          {compose.options}
        </details>
        <div className="vp-toolbar">
          <select
            aria-label="画幅"
            style={{ width: 'auto' }}
            value={aspect}
            onChange={(ev) => setAspect(ev.target.value as Aspect)}
          >
            {aspectOptions.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <small>25 fps</small>
          <div className="grow" />
          <button className="outline" disabled={studio.busy}>
            创建工程
          </button>
          <button
            type="button"
            className="primary"
            disabled={
              studio.busy || studio.approval?.mode === 'chat' || !idea.trim() || !studio.state?.services?.model
            }
            title={studio.approval?.mode === 'chat' ? '仅对话模式下请先创建工程，再切换批准策略。' : undefined}
            onClick={() => {
              open('导演台')
              void studio.create(
                title,
                idea,
                aspect,
                idea.length <= 4000
                  ? compose.args
                  : {
                      ...compose.args,
                      text: '根据原文改编一集短剧。',
                      source: compose.args.source ?? idea,
                    },
              )
            }}
          >
            交给导演 <ArrowRight />
          </button>
        </div>
        {!studio.state?.services?.model && (
          <small>连接本机直连模型后可委托导演。手工剪辑无需模型。</small>
        )}
      </form>
    </div>
  )
}
export function VideoStudio(props: StudioProps) {
  const studio = useStudio(props)
  const [mediaTools, setMediaTools] = useState<boolean>()
  // Existing production projects keep their media surface. New projects open the canvas.
  const oldProject = useRef(false)
  if (studio.state) oldProject.current = !!studio.state.project && !studio.p?.workbench
  if (mediaTools ?? oldProject.current)
    return <MediaStudio props={props} st={studio} />
  return <FutureWorkbench
    studio={studio}
    dirty={props.dirty}
    active={props.active ?? props.visible}
    openMediaTools={() => setMediaTools(true)}
  />
}

function MediaStudio({ props, st }: { props: StudioProps; st: Studio }) {
  const { p, e, state, selected, shotSelect, edit, perform, notice, warn, busy } = st
  const [chosenView, changeView] = useState('')
  const origin = useRef('分镜')
  function page(name: string) {
    if (name === '历史' && view !== '历史') origin.current = view
    changeView(name)
  }
  const view =
    chosenView ||
    (p?.idea || state?.jobs.some((j) => j.method === 'produce') || (e && e.shots.length > 1)
      ? '导演台'
      : '分镜')
  const [rail, side] = useState('镜头')
  const [compare, show] = useState<string>()
  const audio = state?.assets.find((a) => a.id === selected?.media)
  const hasGain = audio?.kind === 'video' && audio.hasAudio && selected?.fit !== 'stretch'
  const register = props.registerSelection
  useLayoutEffect(() => {
    if (
      !register ||
      view !== '分镜' ||
      compare ||
      !p ||
      !e ||
      !selected ||
      !state ||
      selected.locked ||
      busy ||
      st.conflict
    )
      return
    const values: Record<string, number> = { duration: selected.frames }
    if (hasGain) values.gain = selected.originalGain
    const last = st.draft?.recent
    return register({
      label:
        '第 ' +
        (p.episodes.indexOf(e) + 1) +
        ' 集 · 镜头 ' +
        String(e.shots.indexOf(selected) + 1).padStart(2, '0'),
      target: selected.id,
      base: state.revision,
      values,
      recent:
        last?.target === selected.id && Object.hasOwn(values, last.property)
          ? last.property
          : undefined,
      apply(property, value) {
        if (property === 'duration') st.resize(value, false)
        if (property === 'gain' && hasGain) st.gain(value, false)
      },
      undo: () => void perform('undo'),
    })
  }, [
    register,
    view,
    compare,
    p,
    e,
    selected,
    state?.revision,
    st.draft,
    busy,
    st.conflict,
    hasGain,
  ])
  // Keep the current workspace's controls and scroll positions, but never play offscreen.
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!props.visible)
      root.current
        ?.querySelectorAll<HTMLMediaElement>('video,audio')
        .forEach((media) => media.pause())
  }, [props.visible])
  const lastRevealedShot = useRef<{ view: string; rail: string; shot?: string }>(undefined)
  useEffect(() => {
    const last = lastRevealedShot.current
    const shot = selected?.id
    if (!props.visible || (last?.view === view && last.rail === rail && last.shot === shot)) return
    lastRevealedShot.current = { view, rail, shot }
    root.current
      ?.querySelector('.vp-list .vp-row[aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [props.visible, view, rail, selected?.id])
  useEffect(() => {
    show(undefined)
  }, [selected?.id, e?.id, props.provider.generation])
  useEffect(() => {
    if (st.waiting) {
      side('任务')
      st.wait(false)
    }
  }, [st.waiting])
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (!props.visible || (!event.metaKey && !event.ctrlKey) || overlayOpen()) return
      if (event.key.toLowerCase() === 's') {
        event.preventDefault()
        void perform()
      }
      if (
        event.key.toLowerCase() === 'z' &&
        !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault()
        void perform(event.shiftKey ? 'redo' : 'undo')
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  function select(s: Shot, tab?: string) {
    if (tab) st.inspect(tab)
    show(undefined)
    shotSelect(s.id)
    if (view !== '助手' && view !== '历史') page('分镜')
  }
  function move(id: string, index: number) {
    edit((p) => {
      const ep = p.episodes.find((t) => t.id === e?.id)!
      const i = ep.shots.findIndex((s) => s.id === id)
      if (i < 0 || ep.shots[i]?.locked || index < 0 || index >= ep.shots.length) return
      const [value] = ep.shots.splice(i, 1)
      ep.shots.splice(index, 0, value!)
    })
  }
  const active = state?.jobs.filter(activeJob).length ?? 0
  return (
    <div className="vp" ref={root} hidden={!props.visible} aria-label="短剧制作">
      <div className="vp-top">
        {p && e && state && (
          <>
            <strong className="cut" title={p.name}>
              {p.name}
            </strong>
            <select
              aria-label="剧集"
              value={e.id}
              onChange={(ev) =>
                ev.target.value === '+' ? st.addEpisode() : st.changeEpisode(ev.target.value)
              }
            >
              {p.episodes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value="+">＋ 新增一集</option>
            </select>
            <div className="grow" />
            <div className="vp-tabs" role="group" aria-label="制作页面">
              {['导演台', '剧本', '设定', '分镜', '助手', '审片', '清单'].map((v) => (
                <button key={v} aria-pressed={view === v} onClick={() => page(v)}>
                  {v}
                </button>
              ))}
            </div>
            <div className="grow" />
            <small
              className="vp-revision"
              title={st.draft ? '有未保存修改' : '当前修订 ' + state.revision}
            >
              {st.draft ? '未保存' : 'R' + state.revision}
            </small>
            <button
              title="版本记录"
              aria-pressed={view === '历史'}
              onClick={() => page(view === '历史' ? origin.current : '历史')}
            >
              <History />
            </button>
            <button
              title="撤销"
              disabled={busy || (!st.draft && !state.canUndo)}
              onClick={() => void perform('undo')}
            >
              <Undo2 />
            </button>
            <button
              title="重做"
              disabled={busy || !!st.draft || !state.canRedo}
              onClick={() => void perform('redo')}
            >
              <Redo2 />
            </button>
            <button
              title="保存工程"
              disabled={!st.draft || busy || st.conflict}
              className="primary"
              onClick={() => void perform()}
            >
              <Save />
              <span>保存</span>
            </button>
          </>
        )}
      </div>
      {st.conflict ? (
        <div className="vp-message">
          其他入口已保存，保留本地草稿。
          <button
            onClick={() => {
              if (confirm('放弃本地修改并读取新版本？')) void perform('discard')
            }}
          >
            读取新版本
          </button>
        </div>
      ) : (
        notice && (
          <div className="vp-message" role="status">
            {notice}
            <button onClick={() => warn('')} title="关闭提示">
              <X />
            </button>
          </div>
        )
      )}
      {!props.online || !props.provider.ready ? (
        <div className="vp-center">工作区离线或能力已停用。请恢复连接。</div>
      ) : !state ? (
        <div className="vp-center">
          <button onClick={() => void st.refresh()}>重新读取工程</button>
        </div>
      ) : !p || !e ? (
        <Start studio={st} open={page} />
      ) : (
        <DirectorDesk key={e.id} studio={st} view={view} open={page} conversation={props.conversation}>
          {(assistant) => <>
          {view !== '导演台' && (
            <div className="vp-work" data-page={view} data-rail={rail}>
              <div className="vp-left">
                <div className="vp-tabs">
                  {['镜头', '素材', '任务'].map((k) => (
                    <button
                      key={k}
                      title={k === '素材' ? '工程素材' : undefined}
                      aria-label={k === '素材' ? '工程素材' : undefined}
                      aria-pressed={rail === k}
                      onClick={() => side(k)}
                    >
                      {k}
                      {k === '任务' && active > 0 ? ' ' + active : ''}
                    </button>
                  ))}
                </div>
                {rail === '任务' ? (
                  <Jobs studio={st} />
                ) : rail === '素材' ? (
                  <Library studio={st} />
                ) : (
                  <>
                    <div className="vp-toolbar">
                      <small>
                        {e.shots.length} 镜 · {seconds(duration(e))} 秒
                      </small>
                      <div className="grow" />
                      <button
                        title="导入素材"
                        onClick={() => void perform('import')}
                        disabled={busy}
                      >
                        <FolderOpen />
                      </button>
                      <button
                        onClick={() => {
                          st.addShot()
                          page('分镜')
                        }}
                        disabled={busy}
                        title="添加镜头"
                      >
                        <Plus />
                      </button>
                    </div>
                    <div className="vp-list">
                      {e.shots.map((s, i) => (
                        <button
                          key={s.id}
                          className="vp-row"
                          aria-pressed={
                            (view === '分镜' || view === '助手' || view === '历史') &&
                            s.id === selected?.id
                          }
                          onClick={() => select(s)}
                          draggable={!busy && !s.locked}
                          onDragStart={(ev) => ev.dataTransfer.setData('text/x-taichu', s.id)}
                          onDragOver={(ev) => ev.preventDefault()}
                          onDrop={(ev) => {
                            ev.preventDefault()
                            move(ev.dataTransfer.getData('text/x-taichu'), i)
                          }}
                        >
                          <span className="vp-thumbnail">
                            <Thumb
                              file={state.assets.find((a) => a.id === (s.media ?? s.reference))}
                              studio={st}
                            />
                          </span>
                          <span className="cut">
                            <small>
                              {String(i + 1).padStart(2, '0')}　{seconds(s.frames)} s　
                              {s.locked && <Lock />}
                            </small>
                            <b>{s.title}</b>
                            <small>
                              {s.framing} · {s.media ? '已采用' : '待制作'}
                            </small>
                          </span>
                        </button>
                      ))}
                    </div>
                    {!e.shots.length && (
                      <div className="vp-pad">
                        <button
                          className="outline"
                          onClick={() => {
                            st.addShot()
                            page('分镜')
                          }}
                        >
                          <Plus />
                          新镜头
                        </button>
                        <p>从「剧本」规划分镜，或在「素材」导入文件。</p>
                      </div>
                    )}
                  </>
                )}
              </div>
              <PaneDivider side="left" variable="--shot-list-width" label="调整镜头列表宽度" />
              {view === '分镜' ? (
                <>
                  <Monitor studio={st} compare={compare} clear={() => show(undefined)} />
                  <PaneDivider side="right" variable="--shot-panel-width" label="调整分镜面板宽度" />
                  <Inspector
                    studio={st}
                    generate={
                      <Generate studio={st} key={selected?.id} compare={compare} show={show} />
                    }
                  />
                </>
              ) : view === '历史' ? (
                <Versions studio={st} key={state.revision} />
              ) : view === '助手' ? (
                assistant
              ) : view === '设定' ? (
                <Setup studio={st} />
              ) : view === '审片' ? (
                <Review studio={st} key={e.id} open={select} />
              ) : (
                <div className="vp-form">
                  <h2>剧本</h2>
                  <p className="vp-help">
                    在这里编辑本集正文。导演台的剧本速览用于读稿和核对场记。
                  </p>
                  <Plot st={st} />
                  <Writer studio={st} key={e.id} />
                  <div className="vp-pair">
                    <Text
                      title="剧名"
                      value={p.name}
                      max={100}
                      onChange={(name) =>
                        edit((d) => {
                          d.name = name
                        })
                      }
                    />
                    <Text
                      title="剧集名称"
                      value={e.name}
                      max={100}
                      onChange={(name) =>
                        edit((d) => {
                          d.episodes.find((t) => t.id === e.id)!.name = name
                        })
                      }
                    />
                  </div>
                  <Text
                    title="故事梗概"
                    value={p.idea}
                    max={8000}
                    rows={3}
                    onChange={(v) =>
                      edit((d) => {
                        d.idea = v
                      })
                    }
                  />
                  <Text
                    title="剧本正文"
                    placeholder="在这里写下故事或粘贴现有剧本…"
                    value={e.script}
                    rows={12}
                    max={30000}
                    onChange={(v) =>
                      edit((d) => {
                        d.episodes.find((t) => t.id === e.id)!.script = v
                      })
                    }
                  />
                </div>
              )}
            </div>
          )}
          {view === '分镜' && <Timeline studio={st} select={select} move={move} />}
          </>}
        </DirectorDesk>
      )}
    </div>
  )
}
