import { presentation } from '../../shared/capabilities.ts'
import { useOverlay } from '../ui/motion.ts'
import { useCallback, useMemo, useRef, useLayoutEffect, useEffect, useState } from 'react'
import type { Provider, Snapshot } from '../../shared/protocol.ts'
import { display, Toggle, SavedTool } from './Catalog.tsx'
import { EditorTab } from '../ui/EditorTab.tsx'
import { CanvasView, editorKey, type CanvasProps } from './CanvasView.tsx'
import { RecordTask } from './RecordTask.tsx'
import type { Publications } from './usePublications.ts'
import { ArtifactTile, ResultText } from './Artifacts.tsx'
import { capabilityTitle, fileLabel } from '../ui/labels.ts'
import {
  Monitor,
  Box,
  Layers,
  Check,
  ArrowLeft,
  SquareStack,
  SlidersHorizontal,
  Plus,
  Image,
  File,
  Puzzle as PuzzleIcon,
} from 'lucide-react'

type WorkspaceProps = {
  s: Snapshot
  visible: boolean
  manage: () => void
  target: string
  focus: string
  inspect: (id: string) => void
  choose: (id: string) => void
  home: () => void
  instruction?: CanvasProps['incoming']
  views: CanvasProps['views']
  memory: CanvasProps['memory']
  publications: Publications
  providers: Provider[]
  closedTabs: string[]
  closeTab: (id: string, next?: string) => void
}
export function Extensions({
  s,
  manage,
  visible,
  target,
  focus,
  inspect,
  choose,
  home,
  instruction,
  views,
  memory,
  providers,
  publications,
  closedTabs,
  closeTab,
}: WorkspaceProps) {
  const [drawer, openDrawer] = useState<'assets' | 'versions' | null>('assets')
  const {
    active: message,
    value: notice,
    show,
    props: noticeProps,
  } = useOverlay<string, HTMLButtonElement>()
  const report = useCallback((text: string) => show(text || null), [show])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => show(null), 4500)
    return () => clearTimeout(timer)
  }, [message, show])
  const [toolsOpen, setToolsOpen] = useState(true)
  useLayoutEffect(() => {
    setToolsOpen(true)
  }, [instruction, target, focus])
  const [expanded, expand] = useState(false)
  const tabs = useMemo(
    () => providers.filter((p) => !closedTabs.includes(p.id)),
    [providers, closedTabs],
  )
  const selected = tabs.find((p) => p.id === target) ?? tabs[0]
  const opened = useRef(new Set<string>())
  useLayoutEffect(() => {
    const live = new Set(tabs.map((p) => p.generation))
    for (const generation of opened.current)
      if (!live.has(generation)) opened.current.delete(generation)
    if (selected && visible) opened.current.add(selected.generation)
  }, [tabs, selected, visible])
  const mounted = providers.filter(
    (p) =>
      (p === selected && (visible || p.kind === 'canvas')) ||
      (!closedTabs.includes(p.id) &&
        (p.kind === 'canvas' ? p.ready : opened.current.has(p.generation))),
  )
  const files = useMemo(() => s.artifacts?.slice().reverse() ?? [], [s.artifacts])
  const file = files.find((a) => a.id === focus)
  useLayoutEffect(() => {
    for (const p of providers)
      if (!p.enabled && p.kind === 'canvas') {
        memory.delete(editorKey(s, p))
      }
  }, [providers, s, memory])
  useEffect(() => {
    if (files.length) openDrawer('assets')
  }, [files.length])
  const icon = (p: Provider) => (p.kind === 'canvas' ? <Monitor /> : <Box />)
  return (
    <section className="extensions studio">
      {visible && (
        <nav className="tabs" aria-label="项目标签">
          <button onClick={home} title="返回对话" aria-label="返回对话">
            <ArrowLeft />
            <span className="backText">返回对话</span>
          </button>
          {tabs.map((p, i) => (
            <EditorTab
              key={p.id}
              title={capabilityTitle(p, providers)}
              icon={icon(p)}
              current={!file && p === selected}
              select={() => choose(p.id)}
              close={() =>
                closeTab(
                  p.id,
                  p === selected ? ((tabs[i + 1] ?? tabs[i - 1])?.id ?? '') : undefined,
                )
              }
            />
          ))}
          {file && (
            <EditorTab
              title={file.kind}
              icon={<File />}
              closeLabel="关闭文件"
              close={() => (selected ? choose(selected.id) : home())}
            />
          )}
          <div className="grow" />
          <button className="icon" title="能力中心" aria-label="打开能力中心" onClick={manage}>
            <Plus />
          </button>
        </nav>
      )}
      <div
        className="desk"
        data-tools={toolsOpen}
        data-drawer={drawer && files.length ? drawer : 'closed'}
      >
        <div className="drawerBar">
          {(selected || file) && (
            <button aria-expanded={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
              <SlidersHorizontal />
              工具
            </button>
          )}
          <button
            aria-expanded={drawer === 'assets' && !!files.length}
            disabled={!files.length}
            onClick={() => openDrawer(drawer === 'assets' ? null : 'assets')}
          >
            <Image />
            素材 {files.length}
          </button>
          <button
            aria-expanded={drawer === 'versions' && !!files.length}
            disabled={!files.length}
            onClick={() => openDrawer(drawer === 'versions' ? null : 'versions')}
          >
            <SquareStack />
            版本
          </button>
        </div>
        {visible && (
          <div className="assets panel">
            <h2>
              项目素材
              <button aria-pressed={expanded} title="切换详情" onClick={() => expand(!expanded)}>
                <Layers />
              </button>
            </h2>
            <small>{files.length} 个已发布文件</small>
            {files.map((a) => (
              <button
                className="artifact"
                aria-pressed={a === file}
                key={a.id}
                title={a.id + '.' + a.kind}
                onClick={() => inspect(a.id)}
              >
                <ArtifactTile />
                <div>
                  <b>{fileLabel(s, a)}</b>
                  <small>
                    {a.kind.toUpperCase()} · {a.bytes} B
                  </small>
                  {expanded && <small>{new Date(a.at).toLocaleString()}</small>}
                </div>
              </button>
            ))}
            {!files.length && (
              <div className="empty">
                <Image />
                暂无素材
              </div>
            )}
          </div>
        )}
        {mounted.map((p) => (
          <article key={p.generation} hidden={p !== selected || !!file}>
            {p.enabled && p.kind === 'record' ? (
              <RecordTask
                publications={publications}
                p={p}
                s={s}
                active={visible && p === selected && !file}
              />
            ) : p.enabled && p.kind === 'canvas' ? (
              <CanvasView
                p={p}
                s={s}
                report={report}
                incoming={instruction}
                views={views}
                memory={memory}
                activeView={visible && p === selected && !file}
              />
            ) : (
              <>
                <div className="viewer panel">
                  <div className="empty">
                    {icon(p)}
                    {display(p)}
                  </div>
                </div>
                <div className="panel inspector">
                  <h2>{presentation(p).title}</h2>
                  <p>{presentation(p).description}</p>
                </div>
              </>
            )}
            <div className="details">
              <div className="line">
                <small className="cut" title={p.id}>
                  {presentation(p).title} · v{p.version}
                </small>
                <div className="grow" />
                {p.ready && <Check size={17} />}
                {display(p)}
                <Toggle s={s} p={p} report={report} />
              </div>
              <SavedTool s={s} report={report} />
            </div>
          </article>
        ))}
        {visible && file && (
          <>
            <div className="viewer panel">
              {file.kind === 'txt' ? (
                <ResultText key={file.id} s={s} id={file.id} />
              ) : (
                <ArtifactTile />
              )}
            </div>
            <div className="inspector panel">
              <h2>文件信息</h2>
              <p>
                {file.id}.{file.kind}
              </p>
              <p>
                {file.provider} · v{file.version}　{file.bytes} B
              </p>
              <p>SHA-256　{file.sha}</p>
              <button className="outline" onClick={() => (selected ? choose(selected.id) : home())}>
                返回编辑
              </button>
            </div>
          </>
        )}
        {!selected && !file && (
          <div className="viewer panel empty">
            <PuzzleIcon />
            未加载可用能力
          </div>
        )}
        {visible && (
          <div className="track panel">
            <div className="line">
              <SquareStack />
              版本
              <div className="grow" />
              <small>当前修订 R{s.revision}</small>
            </div>
            <div className="sequence">
              {files
                .slice()
                .reverse()
                .map((a) => (
                  <button key={a.id} onClick={() => inspect(a.id)} aria-pressed={a === file}>
                    <ArtifactTile />
                    {a.kind} · {a.kind === 'txt' ? a.action : a.value}
                  </button>
                ))}
              {!files.length && <small>发布后，在这里查看版本</small>}
            </div>
          </div>
        )}
        {notice && (
          <button {...noticeProps} className="notice" role="status" onClick={() => show(null)}>
            {notice}
          </button>
        )}
      </div>
    </section>
  )
}
