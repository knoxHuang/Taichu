import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { StudioProps } from '../../../src/renderer/ui/StudioSlot.tsx'

export function NoteStudio({ provider, s, online, visible, report, dirty }: StudioProps) {
  const { generation, id, sequence, ready } = provider
  const { workspaceId, epoch } = s
  const [note, set] = useState({ title: '', base: 0 })
  const [edit, change] = useState<typeof note>()
  const [notice, show] = useState('')
  const active = useRef('')
  useLayoutEffect(() => {
    active.current = generation
    return () => {
      active.current = ''
    }
  }, [generation])
  useEffect(() => {
    if (!ready || !online) return
    let live = true
    void window.taichu.studio({ workspaceId, epoch, generation, id, base: 0 }).then(({ state }) => {
      if (!live) return
      report(state)
      if (state)
        set({
          title: (state.project as { title: string } | undefined)?.title ?? '',
          base: state.revision,
        })
    })
    return () => {
      live = false
    }
  }, [workspaceId, epoch, generation, id, ready, online, sequence, report])
  useEffect(() => dirty(!!edit), [dirty, edit])
  async function act(method: string) {
    const result = await window.taichu.studio(
      { workspaceId, epoch, generation, id, base: (edit ?? note).base },
      { command: crypto.randomUUID(), method, args: edit && { title: edit.title } },
    )
    if (generation !== active.current) return
    show(result.error ?? (result.cancelled ? '已取消' : '已保存'))
    if (!result.error && !result.cancelled) change(undefined)
  }
  return (
    <section hidden={!visible} aria-label="笔记编辑">
      <input
        aria-label="笔记标题"
        value={(edit ?? note).title}
        onChange={(e) => change({ ...(edit ?? note), title: e.target.value })}
      />
      <button disabled={!edit || !online || !ready} onClick={() => void act('produce')}>
        保存标题
      </button>
      <button disabled={!!edit || !online || !ready} onClick={() => void act('undo')}>
        撤销标题
      </button>
      <output>{notice}</output>
    </section>
  )
}
