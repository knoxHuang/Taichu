import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

type Props = {
  title: string
  icon?: ReactNode
  select?: () => void
  current?: boolean
  closeLabel?: string
  disabled?: boolean
  close: () => void
}

export function EditorTab({
  title,
  icon,
  select,
  current = true,
  closeLabel,
  disabled,
  close,
}: Props) {
  const tab = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (current) tab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current, title])
  const label = (
    <>
      {icon}
      <strong className="cut">{title}</strong>
    </>
  )
  return (
    <div className="projectTab" data-current={current} ref={tab} title={title}>
      {select ? (
        <button aria-pressed={current} onClick={select}>
          {label}
        </button>
      ) : (
        label
      )}
      <button
        className="closeTab icon"
        disabled={disabled}
        aria-label={closeLabel ?? '关闭' + title}
        title="关闭标签"
        onClick={() => {
          const strip = tab.current?.parentElement
          close()
          requestAnimationFrame(() => {
            if (strip?.isConnected && document.activeElement === document.body)
              strip.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus()
          })
        }}
      >
        <X />
      </button>
    </div>
  )
}
