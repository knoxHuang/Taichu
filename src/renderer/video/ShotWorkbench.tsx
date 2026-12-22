import { Sparkles, X } from 'lucide-react'
import type { StudioAsset, StudioJob } from '../../shared/studio.ts'
import { seconds, type Shot } from '../../shared/video.ts'
import { Generate } from './Generate.tsx'
import { ShotInputs } from './ShotInputs.tsx'
import type { Studio } from './useStudio.ts'

export function ShotWorkbench({
  studio,
  shot,
  index,
  current,
  receipt,
  baseline,
  compare,
  show,
  blocked,
  handoff,
  close,
}: {
  studio: Studio
  shot: Shot
  index: number
  current: boolean
  receipt?: StudioJob
  baseline?: StudioAsset
  compare?: string
  show: (asset?: string, receipt?: StudioJob) => void
  blocked: boolean
  handoff?: () => void
  close: () => void
}) {
  const native = !!studio.state?.services?.model && studio.approval?.mode !== 'chat'
  return (
    <aside className="dd-shot-workbench" aria-label="镜头详情">
      <header>
        <div>
          <small>第 {index + 1} 镜 · {seconds(shot.frames)} 秒 · {current ? studio.draft ? '未保存' : `R${studio.state?.revision}` : '历史镜头'}</small>
          <h2>{shot.title}</h2>
        </div>
        <button type="button" aria-label="关闭镜头详情" title="关闭镜头详情" onClick={close}><X /></button>
      </header>
      <div className="dd-shot-workbench-body vp-stack">
        {blocked && current && <small>制作中可查看和比较。暂停或完成后可修改本镜并生成候选。</small>}
        {handoff && (
          <button type="button" className="outline" disabled={blocked && native} onClick={handoff}>
            <Sparkles /> {native ? '交给 AI 拟方案' : '与 AI 讨论本镜'}
          </button>
        )}
        {current ? (
          <Generate
            key={shot.id} studio={studio} compare={compare} show={show}
            workspace={{ receipt, baseline, blocked }}
          />
        ) : (
          <ShotInputs studio={studio} shot={shot} receipt={receipt} showCurrent={false} />
        )}
      </div>
    </aside>
  )
}
