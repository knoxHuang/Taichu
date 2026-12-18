import type { ReactNode } from 'react'
import { ArrowUp, Plus, Square } from 'lucide-react'
import { ApprovalMenu } from './ApprovalMenu.tsx'
import { ContextButton, type ComposerInfo, type Meter } from './ContextWindow.tsx'
import { ModelButton, ModelPicker, type ModelControls } from './ComposerModels.tsx'
import type { useComposerMenu } from './useComposerMenu.ts'

type Props = {
  controls: ReturnType<typeof useComposerMenu>
  connection?: ModelControls
  info: ComposerInfo
  meter: Meter
  busy: boolean
  locked: boolean
  localOnly?: boolean
  add: () => void
  sendLabel: string
  send: () => void
  canSend: boolean
  stop?: () => void
  stopping?: boolean
  extra?: ReactNode
  children: ReactNode
}

export function ComposerBar({
  controls,
  connection,
  info,
  meter,
  busy,
  locked,
  localOnly = false,
  add,
  sendLabel,
  send,
  canSend,
  stop,
  stopping,
  extra,
  children,
}: Props) {
  const { active, show } = controls.popup
  const more = active === 'choices' || active === 'files'
  const model = connection && { connection, controls, locked, localOnly }
  return (
    <>
      <div className="composer">
        {children}
        <div className="line controls">
          <button
            className="icon"
            title={localOnly ? '添加' : '添加 · / 命令 · $ 技能 · @ 引用'}
            aria-label="添加"
            disabled={busy}
            aria-expanded={more}
            onClick={() => (more ? show(null) : add())}
          >
            <Plus />
          </button>
          <ApprovalMenu
            rule={info.rule}
            details={info.details}
            disabled={busy}
            onOpen={() => show(null)}
          />
          {extra}
          <div className="grow" />
          <ContextButton
            meter={meter}
            info={info}
            active={active === 'context'}
            show={() => show(active === 'context' ? null : 'context')}
          />
          {model ? <ModelButton {...model} local={!!info.local} /> : <small>独立预览</small>}
          <button
            className="icon send"
            aria-label={stop ? '停止回复' : sendLabel}
            title={stop ? '停止回复（Esc）' : sendLabel + '（Enter）'}
            disabled={stop ? stopping : !canSend}
            onClick={stop ?? send}
          >
            {stop ? <Square size={15} fill="currentColor" /> : <ArrowUp />}
          </button>
        </div>
      </div>
      {model && <ModelPicker {...model} />}
    </>
  )
}
