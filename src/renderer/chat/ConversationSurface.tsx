import { Component, createRef, type ReactNode, type RefObject } from 'react'

type Props = {
  mode: 'welcome' | 'conversation' | 'editor'
  nav: RefObject<HTMLElement | null>
  children: ReactNode
}
type Frame = {
  box: DOMRect
  intro?: DOMRect
  navLeft?: number
  log?: DOMRect
  anchor?: { node: Element; offset: number }
}

// Read the visible frame before React moves the same composer to its new layout.
// This also captures a partially completed animation when navigation reverses.
export class ConversationSurface extends Component<Props, {}, Frame | null> {
  private pane = createRef<HTMLElement>()
  private moves: Animation[] = []

  getSnapshotBeforeUpdate(previous: Props) {
    if (previous.mode === this.props.mode) return null
    const pane = this.pane.current!
    const input = pane.querySelector('.composer')!
    const log = pane.querySelector('.messages')
    const bounds = log?.getBoundingClientRect()
    const frame: Frame = { box: input.getBoundingClientRect(), log: bounds }
    if (previous.mode === 'welcome') {
      frame.navLeft = this.props.nav.current?.getBoundingClientRect().left
      frame.intro = pane.querySelector('.intro')?.getBoundingClientRect()
    }
    if (log && bounds && log.scrollTop + log.clientHeight < log.scrollHeight - 2) {
      const node = Array.from(log.children).find(
        (el) => el.getBoundingClientRect().bottom > bounds.top,
      )
      if (node) frame.anchor = { node, offset: node.getBoundingClientRect().top - bounds.top }
    }
    return frame
  }

  componentDidUpdate(previous: Props, _state: {}, frame: Frame | null) {
    if (!frame) return
    this.moves.forEach((move) => move.cancel())
    this.moves = []
    const pane = this.pane.current!
    const log = pane.querySelector('.messages')
    if (log) {
      const anchor = frame.anchor
      if (anchor && log.contains(anchor.node))
        log.scrollTop +=
          anchor.node.getBoundingClientRect().top - log.getBoundingClientRect().top - anchor.offset
      else log.scrollTop = log.scrollHeight
    }
    if (!frame.box.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Reserve the expanded sidebar before measuring the composer destination.
    const nav = this.props.nav.current
    if (nav && frame.navLeft !== undefined && frame.navLeft < 0 && !nav.inert) {
      for (const animation of nav.getAnimations()) {
        if (animation instanceof CSSTransition) animation.finish()
      }
      nav.animate([{ translate: frame.navLeft + 'px 0' }, { translate: '0 0' }], {
        id: 'sidebar-enter',
        duration: 280,
        easing: 'cubic-bezier(.22,.65,.3,1)',
      })
    }
    const entering = previous.mode === 'welcome' && this.props.mode === 'conversation'
    const intro = pane.querySelector('.intro')
    if (entering && intro && frame.intro?.width) {
      const origin = {
        left: frame.intro.left + 'px',
        top: frame.intro.top + 'px',
        width: frame.intro.width + 'px',
        visibility: 'visible',
      }
      this.moves.push(
        intro.animate(
          [
            { ...origin, opacity: 1 },
            { ...origin, opacity: 0, translate: '0 -16px' },
          ],
          { duration: 175, easing: 'ease-in' },
        ),
      )
    }
    const input = pane.querySelector<HTMLElement>('.composer')!
    const to = input.getBoundingClientRect()
    if (!to.width) return
    const timing = entering
      ? { duration: 350, easing: 'cubic-bezier(.32,.04,.2,1)' }
      : { duration: 280, easing: 'cubic-bezier(.22,.72,.22,1)' }
    // Hold the destination space while the field travels. Text never scales.
    const block = input.parentElement!
    this.moves.push(
      block.animate(
        [{ height: block.offsetHeight + 'px' }, { height: block.offsetHeight + 'px' }],
        timing,
      ),
    )
    const move = input.animate(
      [frame.box, to].map(({ left, top, width, height }) => ({
        position: 'fixed',
        left: left + 'px',
        top: top + 'px',
        width: width + 'px',
        height: height + 'px',
        zIndex: 10,
        overflow: 'clip',
      })),
      { ...timing, id: 'conversation-move' },
    )
    this.moves.push(move)
    if (log && frame.log) {
      const next = log.getBoundingClientRect()
      const dx = frame.log.x + frame.log.width / 2 - next.x - next.width / 2
      this.moves.push(
        log.animate(
          [
            { opacity: 0.35, translate: dx + 'px 0' },
            { opacity: 1, translate: '0 0' },
          ],
          timing,
        ),
      )
    }
  }

  render() {
    const { mode, children } = this.props
    const style =
      mode === 'welcome' ? 'welcome' : mode === 'editor' ? 'assistant' : 'assistant standalone'
    return (
      <section className={style} ref={this.pane}>
        {children}
      </section>
    )
  }
}
