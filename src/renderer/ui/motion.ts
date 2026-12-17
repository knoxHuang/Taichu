import { flushSync } from 'react-dom'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

// Shift alone can turn on :focus-visible in Chromium, even on a dialog's
// auto-focused close button. Keep the indication chosen when focus arrived.
document.addEventListener('focusin', ({ target }) => {
  if (target instanceof HTMLButtonElement)
    target.toggleAttribute('data-pointer-focus', !target.matches(':focus-visible'))
})

// Native popovers remain in the DOM when closed.
export function overlayOpen() {
  return !!document.querySelector('dialog[open],.popup:not([inert]):not([popover]),:popover-open')
}

// Relinquish focus and input immediately, but keep the outgoing surface until
// its fade finishes. A rapid reopen must not inherit the old cleanup.
export function useOverlay<T, E extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<E>(null)
  const [value, setValue] = useState<T | null>(null)
  const [closing, setClosing] = useState(false)
  const show = useCallback((next: T | null) => {
    if (next !== null) setValue(next)
    setClosing(next === null)
  }, [])
  const exiting = closing && value !== null
  useLayoutEffect(() => {
    if (!exiting) return
    const fade = ref.current
      ?.getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSTransition && animation.transitionProperty === 'opacity',
      )
    if (!fade) {
      setValue(null)
      return
    }
    let cancelled = false
    const finish = () => {
      if (!cancelled) setValue(null)
    }
    fade.finished.then(finish, finish)
    return () => {
      cancelled = true
    }
  }, [exiting])
  return {
    active: closing ? null : value,
    value,
    show,
    props: { ref, inert: exiting, 'aria-hidden': exiting || undefined },
  }
}

// Sample the current visual bounds before cancelling a previous move. An
// immediate reversal then starts at the visible frame, not at its old target.
function animateLayout(
  elements: HTMLElement[],
  commit: () => void,
  play: (el: HTMLElement, from: DOMRect, to: DOMRect, timing: KeyframeAnimationOptions) => void,
) {
  if (!elements.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return commit()
  const before = elements.map((el) => el.getBoundingClientRect())
  const previous = elements
    .flatMap((el) => el.getAnimations())
    .filter((a) => a.id === 'layout-move')
  for (const a of previous) a.cancel()
  flushSync(commit)
  const after = elements.map((el) => el.getBoundingClientRect())
  const style = getComputedStyle(document.documentElement)
  const timing = {
    id: 'layout-move',
    duration: Number(style.getPropertyValue('--slide-ms')),
    easing: style.getPropertyValue('--ease-out'),
  }
  elements.forEach((el, i) => {
    const from = before[i],
      to = after[i]
    if (!to || !from || !to.width || !to.height || !from.width || !from.height) return
    if (Math.min(from.top, to.top) > innerHeight || Math.max(from.bottom, to.bottom) < 0) return
    play(el, from, to, timing)
  })
}

export function resizeViewer(el: HTMLElement, commit: () => void) {
  // Move the actual viewport edges so its text and buttons keep their scale.
  animateLayout([el], commit, (viewer, from, to, timing) => {
    viewer.animate(
      [from, to].map(({ x, y, width, height }) => ({
        position: 'fixed',
        inset: 'auto',
        margin: '0',
        left: x + 'px',
        top: y + 'px',
        width: width + 'px',
        height: height + 'px',
        zIndex: 4,
      })),
      timing,
    )
  })
}

export function rearrangeCards(grid: HTMLElement, commit: () => void) {
  const covers = Array.from(grid.querySelectorAll<HTMLElement>('.card .cover'))
  // Shrink before the columns converge, then expand once rows have separated.
  animateLayout(covers, commit, (cover, from, to, timing) => {
    const ratio = from.width / to.width
    cover.animate(
      [
        { translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: ratio },
        { offset: ratio > 1 ? 0.65 : 0.35, scale: Math.min(1, ratio) * 0.8 },
        { translate: '0 0', scale: 1 },
      ],
      timing,
    )
    for (const label of cover.parentElement!.querySelectorAll('b,small')) {
      label.animate([{ opacity: 0 }, { opacity: 0, offset: 0.58 }, { opacity: 1 }], {
        duration: timing.duration,
      })
    }
  })
}
