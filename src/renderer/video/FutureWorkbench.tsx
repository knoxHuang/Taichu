import { useEffect, useLayoutEffect, useRef } from 'react'
import { mountWorkbench } from './workbench-runtime.ts'
import type { Studio } from './useStudio.ts'
import './future-workbench.css'

export function FutureWorkbench({
  studio,
  dirty,
  active,
  openMediaTools,
}: {
  studio: Studio
  dirty: (dirty: boolean) => void
  active: boolean
  openMediaTools: () => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const runtime = useRef<ReturnType<typeof mountWorkbench>>(null)
  const latest = useRef({ studio, openMediaTools })
  latest.current = { studio, openMediaTools }
  const ready = !!studio.state || runtime.current !== null
  useLayoutEffect(() => {
    const host = element.current
    const { studio } = latest.current
    if (!host || !studio.state) return
    const surface = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    let revision = studio.state.revision
    const engine = mountWorkbench(surface, {
      initial: studio.p?.workbench,
      save: async (data) => {
        revision = await latest.current.studio.saveWorkbench(data, revision)
      },
      dirty,
      mediaTools: () => latest.current.openMediaTools(),
    })
    runtime.current = engine
    const onKey = (event: KeyboardEvent) => {
      // The Studio owns its save shortcut while its canvas has focus.
      if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    host.addEventListener('keydown', onKey)
    return () => {
      host.removeEventListener('keydown', onKey)
      engine.dispose()
      runtime.current = null
      dirty(false)
    }
  }, [ready, dirty])

  useEffect(() => {
    if (!active || !studio.online) runtime.current?.pause()
  }, [active, studio.online])

  if (!ready) return active ? (
    <div className="vp-center" role="status">{studio.notice || '正在读取短剧工作区…'}</div>
  ) : null
  return <div className="future-workbench" ref={element} aria-label="短剧画布工作台" hidden={!active} />
}
