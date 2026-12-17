import { useLayoutEffect, useRef, useState } from 'react'

// Split the available area, excluding navigation. Remember the proportion per window.
export function PaneDivider({ shown }: { shown: boolean }) {
  const bar = useRef<HTMLDivElement>(null)
  const [percent, setPercent] = useState<number>()
  const [dragging, setDragging] = useState(false)
  useLayoutEffect(() => {
    const el = bar.current!
    const parent = el.parentElement!
    const report = () => {
      if (!parent.clientWidth) return
      const x = el.getBoundingClientRect().right - parent.getBoundingClientRect().left
      el.setAttribute('aria-valuenow', String(Math.round((100 * x) / parent.clientWidth)))
    }
    const observer = new ResizeObserver(report)
    observer.observe(parent)
    if (el.nextElementSibling) observer.observe(el.nextElementSibling)
    return () => observer.disconnect()
  }, [shown])
  useLayoutEffect(() => {
    const style = bar.current!.parentElement!.style
    if (percent === undefined) style.removeProperty('--split')
    else style.setProperty('--split', percent + '%')
  }, [percent])
  function resize(width: number) {
    const total = bar.current!.parentElement!.clientWidth
    if (!total) return
    const style = getComputedStyle(bar.current!.parentElement!)
    const actual = Math.max(
      parseFloat(style.getPropertyValue('--chat-min')),
      Math.min(total - parseFloat(style.getPropertyValue('--editor-min')), width),
    )
    setPercent((actual * 100) / total)
  }
  return (
    <div
      ref={bar}
      className="paneDivider"
      hidden={!shown}
      role="separator"
      aria-orientation="vertical"
      aria-label="调整画布与对话宽度"
      title="拖动调整宽度，双击还原"
      tabIndex={0}
      data-dragging={dragging}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        const rect = event.currentTarget.parentElement!.getBoundingClientRect()
        resize(rect.right - event.clientX - event.currentTarget.offsetWidth / 2)
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => setPercent(undefined)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') setPercent(undefined)
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
          resize(
            event.currentTarget.nextElementSibling!.clientWidth +
              (event.key === 'ArrowLeft' ? 24 : -24),
          )
        else return
        event.preventDefault()
      }}
    />
  )
}
