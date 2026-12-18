import {
  createContext,
  useContext,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ShieldCheck, ShieldAlert } from 'lucide-react'
import {
  approvalModes,
  autoPreview,
  type Approval,
  type ApprovalMode,
} from '../../shared/protocol.ts'

type Settings = {
  approval?: Approval
  ready: boolean
  automatic: boolean
  busy: boolean
  select: (mode: ApprovalMode) => Promise<void>
}
export const ApprovalContext = createContext<Settings>({
  ready: false,
  automatic: false,
  busy: false,
  select: async () => {},
})
export function useApproval() {
  return useContext(ApprovalContext).approval
}

const choices = {
  chat: ['仅对话', '仅提供文字建议，不调用工具或读取画布。'],
  ask: ['请求批准', '修改预览或作品前先询问。'],
  auto: ['帮我批准', '自动应用可撤销的画布预览，允许本机导演拟案。'],
  full: ['完全访问权限', '还可在本机制作候选，自动应用授权的单镜文字修改。'],
}

export function ApprovalMenu({
  rule,
  details,
  disabled,
  onOpen,
}: {
  rule: string
  details: string
  disabled?: boolean
  onOpen?: () => void
}) {
  const { approval, ready, automatic, busy, select } = useContext(ApprovalContext)
  const mode = approval?.mode ?? 'ask'
  const id = useId()
  const keyboard = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [more, setMore] = useState(false)
  const blocked = disabled || busy
  const Icon = mode === 'full' ? ShieldAlert : ShieldCheck
  function position() {
    const trigger = button.current!,
      popup = panel.current!
    const rect = trigger.getBoundingClientRect()
    const owner = trigger.closest('.composer,.dd-input')
    const area = owner?.getBoundingClientRect() ?? rect
    const max = window.innerHeight - 12
    const above = area.top - 48
    const below = max - area.bottom - 8
    const up = above >= Math.min(360, popup.scrollHeight + 2) || above >= below
    popup.style.maxHeight = Math.max(145, up ? above : below) + 'px'
    popup.style.left =
      Math.max(
        10,
        Math.min(
          innerWidth - popup.offsetWidth - 10,
          owner?.matches('.dd-input') ? area.right - popup.offsetWidth : area.left,
        ),
      ) + 'px'
    popup.style.top =
      Math.max(
        38,
        Math.min(
          max - popup.offsetHeight,
          up ? area.top - popup.offsetHeight - 7 : area.bottom + 7,
        ),
      ) + 'px'
  }
  useLayoutEffect(() => {
    const popup = panel.current!
    const close = () => popup.hidePopover()
    close()
    window.addEventListener('resize', close)
    return () => window.removeEventListener('resize', close)
  }, [approval?.version, blocked])
  useLayoutEffect(() => {
    if (open) position()
  }, [open, more, details])
  function keys(e: KeyboardEvent) {
    const buttons = Array.from(
      panel.current!.querySelectorAll<HTMLButtonElement>('button[role=menuitemradio]:enabled'),
    )
    if (!buttons.length) return
    const index = buttons.indexOf(e.target as HTMLButtonElement)
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      buttons[(index + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length].focus()
    }
  }
  return (
    <>
      <button
        type="button"
        ref={button}
        className="turnButton ruleButton"
        data-mode={mode}
        title={'批准策略 · ' + choices[mode][0] + ' · ' + rule}
        aria-label="批准策略"
        aria-description={rule}
        aria-haspopup="menu"
        aria-expanded={open}
        popoverTarget={id}
        onClick={(event) => {
          keyboard.current = event.detail === 0
          onOpen?.()
          setMore(false)
        }}
      >
        <Icon />
        <span>{mode === 'full' ? '完全访问' : choices[mode][0]}</span>
      </button>
      {createPortal(
        <div
          id={id}
          popover="auto"
          className="approvalPanel"
          ref={panel}
          onKeyDown={keys}
          onToggle={(event) => {
            const visible = event.currentTarget.matches(':popover-open')
            setOpen(visible)
            if (visible) {
              position()
              if (keyboard.current)
                event.currentTarget
                  .querySelector<HTMLButtonElement>('[aria-checked=true]:enabled')
                  ?.focus({ preventScroll: true })
            }
          }}
        >
          <div className="line">
            <strong>如何批准 AI 操作？</strong>
            <div className="grow" />
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? '收起' : '了解更多'}
            </button>
          </div>
          {more && (
            <p>
              本窗口的 AI
              对话共用本次选择。切换工作区后恢复请求批准，换模型会清除自动授权。完全访问限于已授权能力，不开放任意文件或网络访问。素材外发、付费、覆盖、发布和成片采纳仍需单独授权。
            </p>
          )}
          <div role="menu" aria-label="批准策略选项">
            {approvalModes.map((key) => {
              const off = !ready || blocked || (!automatic && autoPreview(key))
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  data-mode={key}
                  aria-checked={key === mode}
                  disabled={off}
                  onClick={() => {
                    panel.current?.hidePopover()
                    button.current?.focus({ preventScroll: true })
                    if (key !== mode) void select(key)
                  }}
                >
                  <span>
                    <b>{choices[key][0]}</b>
                    <small>{choices[key][1]}</small>
                  </span>
                  {mode === key && <Check />}
                </button>
              )
            })}
          </div>
          <div className="approvalNote">
            <b>本轮 · {rule}</b>
            <p>
              {!ready
                ? '连接支持批准策略的新版工作区后可切换。'
                : blocked
                  ? '请等待当前操作结束再切换。'
                  : details}
            </p>
            {ready && !automatic && <p>当前组合没有可自动批准的工具或画布操作。</p>}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
