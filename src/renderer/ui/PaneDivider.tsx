import { useLayoutEffect, useRef, useState } from 'react'

type Props = { shown?: boolean } & (
  | { side: 'left' | 'right'; variable: `--${string}`; label: string }
  | { side?: never; variable?: never; label?: never }
)

// The project split is proportional. Side panes keep their pixel widths in this window.
// CSS clamps each preference against the space available in the current layout.
export function PaneDivider({ shown = true, side, variable, label }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; width: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const direction = side === 'left' ? 1 : -1
  function panel(el: HTMLElement) {
    return side === 'left' ? el.previousElementSibling : el.nextElementSibling
  }
  useLayoutEffect(() => {
    const el = bar.current!
    const parent = el.parentElement!
    const pane = panel(el)
    if (!shown || !pane) return
    const report = () => {
      if (!parent.clientWidth) return
      const rect = el.getBoundingClientRect()
      const x = rect.x + rect.width / 2 - parent.getBoundingClientRect().left
      el.setAttribute('aria-valuenow', String(Math.round((100 * x) / parent.clientWidth)))
      el.setAttribute('aria-valuetext', Math.round(pane.getBoundingClientRect().width) + ' 像素')
    }
    const observer = new ResizeObserver(report)
    observer.observe(parent)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [shown, side])
  function resize(width?: number) {
    const parent = bar.current!.parentElement!
    if (variable) {
      const style = document.documentElement.style
      if (width === undefined) style.removeProperty(variable)
      else style.setProperty(variable, Math.round(width) + 'px')
      return
    }
    if (width === undefined) return parent.style.removeProperty('--split')
    const total = parent.clientWidth
    if (!total) return
    const style = getComputedStyle(parent)
    const actual = Math.max(
      parseFloat(style.getPropertyValue('--chat-min')),
      Math.min(total - parseFloat(style.getPropertyValue('--editor-min')), width),
    )
    parent.style.setProperty('--split', (actual * 100) / total + '%')
  }
  return (
    <div
      ref={bar}
      className={side ? 'edgeDivider' : 'paneDivider'}
      data-side={side}
      hidden={!shown}
      role="separator"
      aria-orientation="vertical"
      aria-label={label ?? '调整画布与对话宽度'}
      title="拖动调整宽度，双击还原"
      tabIndex={0}
      data-dragging={dragging}
      onPointerDown={(event) => {
        const pane = panel(event.currentTarget)
        if (event.button !== 0 || !event.isPrimary || !pane) return
        start.current = { x: event.clientX, width: pane.getBoundingClientRect().width }
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
      }}
      onPointerMove={(event) => {
        if (!start.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        resize(start.current.width + direction * (event.clientX - start.current.x))
      }}
      onLostPointerCapture={(event) => {
        // A drag beyond the limit should not reappear as extra width in a larger window.
        const width = panel(event.currentTarget)?.getBoundingClientRect().width
        if (variable && width && width !== start.current?.width) resize(width)
        start.current = null
        setDragging(false)
      }}
      onDoubleClick={() => resize()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') resize()
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          const pane = panel(event.currentTarget)
          if (pane)
            resize(
              pane.getBoundingClientRect().width +
                direction * (event.key === 'ArrowRight' ? 24 : -24),
            )
        } else return
        event.preventDefault()
      }}
    />
  )
}
