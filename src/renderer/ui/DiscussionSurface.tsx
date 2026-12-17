import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react'
import { MessageSquarePlus, X } from 'lucide-react'

// A location is a text reference. Only the selected position and text enter the draft.
export const Discuss = createContext<
  | {
      add: (draft: string) => boolean
    }
  | undefined
>(undefined)

export function DiscussionSurface({
  subject,
  revealChat,
  ...props
}: ComponentProps<'output'> & { subject: string; revealChat?: () => void }) {
  const add = useContext(Discuss)?.add
  const popup = useRef<HTMLDivElement>(null)
  const [point, place] = useState<{ left: number; top: number; offset: number; label: string }>()
  const [error, warn] = useState(false)
  function mark(canvas: HTMLOutputElement, x?: number, y?: number) {
    const rect = canvas.getBoundingClientRect()
    const host = canvas.closest('.host')!.getBoundingClientRect()
    const left = x ?? rect.left + rect.width / 2
    const top = y ?? rect.top + rect.height / 2
    const at = (fraction: number) => Math.round(fraction * 100) + '%'
    const offset = Math.max(host.left + 8, Math.min(left - 136, host.right - 280)) - left
    place({
      left,
      top,
      offset,
      label:
        subject +
        ' · 横向 ' +
        at((left - rect.left) / rect.width) +
        ' · 纵向 ' +
        at((top - rect.top) / rect.height),
    })
    warn(false)
  }
  useLayoutEffect(() => {
    const node = popup.current
    if (!point || !node) return
    const close = () => node.hidePopover()
    node.showPopover()
    node.querySelector('input')?.focus()
    window.addEventListener('resize', close)
    return () => window.removeEventListener('resize', close)
  }, [point])
  return (
    <>
      <output
        {...props}
        tabIndex={add ? 0 : undefined}
        title={add ? '点击画面讨论此处，按回车讨论中心位置' : undefined}
        onClick={(e) => {
          if (add) mark(e.currentTarget, e.clientX, e.clientY)
        }}
        onKeyDown={(e) => {
          if (add && e.key === 'Enter') mark(e.currentTarget)
        }}
      />
      {add && point && (
        <div
          className="pointNote"
          popover="auto"
          ref={popup}
          style={{ left: point.left, top: point.top }}
          onToggle={(e) => {
            if (e.newState === 'closed') place(undefined)
          }}
        >
          <form
            style={{
              left: point.offset,
              top: point.top < innerHeight - 168 ? 16 : 'auto',
              bottom: point.top < innerHeight - 168 ? 'auto' : 16,
            }}
            onSubmit={(e) => {
              e.preventDefault()
              const text = String(new FormData(e.currentTarget).get('note')).trim()
              if (!text) return
              if (add('仅讨论，不要执行。' + point.label + '。' + text)) {
                popup.current?.hidePopover()
                revealChat?.()
              } else warn(true)
            }}
          >
            <div className="line">
              <MessageSquarePlus />
              <strong className="cut">{point.label}</strong>
              <div className="grow" />
              <button
                type="button"
                aria-label="关闭标注"
                className="icon"
                onClick={() => popup.current?.hidePopover()}
              >
                <X />
              </button>
            </div>
            <input
              aria-label="标注内容"
              placeholder="这里想怎么调整？"
              name="note"
              required
              maxLength={500}
            />
            <div className="line">
              <small>{error ? '请先缩短对话草稿。' : '只带入位置和文字'}</small>
              <div className="grow" />
              <button className="primary">带入对话</button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
