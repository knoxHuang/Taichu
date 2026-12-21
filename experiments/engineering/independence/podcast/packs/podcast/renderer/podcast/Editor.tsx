import { useLayoutEffect, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { StudioProps, StudioState } from 'taichu/studio'
import { edit, undo, volumeOf, type Draft } from './draft.ts'

export default function Editor(props: StudioProps) {
  const { s, provider } = props
  return <Episode key={JSON.stringify([s.workspaceId, s.epoch, provider.generation])} {...props} />
}

function Episode({ s, provider, visible, online, dirty, report, registerSelection }: StudioProps) {
  const [saved, setSaved] = useState<StudioState>()
  const [local, setLocal] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = visible && online && provider.enabled && provider.ready
  const request = useRef(0)
  const writing = useRef(false)
  const conflict = saved && local && saved.revision !== local.base
  const text = local?.values.at(-1) ?? ''
  const volume = volumeOf(text)
  const baseline = (saved?.project as { volume: number } | undefined)?.volume ?? 75
  const changed = !!local && (!!conflict || volume !== baseline)
  const locked = !active || busy || !!error || !!conflict || !local

  const notifyDirty = useEffectEvent(dirty)
  const notifySaved = useEffectEvent(report)
  useEffect(() => { notifyDirty(!!changed) }, [changed])
  useEffect(() => { if (saved) notifySaved(saved) }, [saved])

  async function sync(mode: 'refresh' | 'reload' | 'save') {
    const token = ++request.current
    const scope = { id: provider.id, workspaceId: s.workspaceId, epoch: s.epoch,
      generation: provider.generation, base: local?.base ?? 0 }
    setBusy(true)
    setError('')
    try {
      if (mode === 'save') {
        writing.current = true
        const result = await window.taichu.studio(scope, {
          method: 'save', args: { volume }, command: crypto.randomUUID(),
        })
        if (result.cancelled) return
        if (result.error) throw new Error(result.error)
      }
      const reply = await window.taichu.studio(scope)
      if (token !== request.current || reply.cancelled) return
      if (reply.error || !reply.state) throw new Error(reply.error || '无法读取播客工程')
      const state = reply.state
      const value = state.project === undefined ? 75 : (state.project as { volume: number }).volume
      if (mode === 'save' && (state.revision !== scope.base + 1 || value !== volume)) {
        throw new Error('工程已改变，请核对最新音量。')
      }
      setSaved(state)
      if (mode !== 'refresh' || (!changed && local?.base !== state.revision)) {
        setLocal({ base: state.revision, values: [String(value)] })
      }
    } catch (cause) {
      if (token === request.current) setError(cause instanceof Error ? cause.message : '读写失败')
    } finally {
      if (mode === 'save') writing.current = false
      if (token === request.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (active && !writing.current) void sync('refresh')
    return () => { if (!writing.current) request.current++ }
  }, [active, provider.sequence])

  function change(value: string) {
    if (!locked) setLocal(previous => previous && edit(previous, value))
  }

  useLayoutEffect(() => {
    if (!registerSelection || locked || saved?.project === undefined || volume === undefined) return
    return registerSelection({
      label: '节目音量', target: 'episode', base: local.base, values: { volume },
      apply(property, next) {
        if (property !== 'volume' || !Number.isInteger(next) || next < 0 || next > 100)
          throw new Error('音量超出范围')
        change(String(next))
      },
      undo: () => setLocal(previous => previous && undo(previous)),
    })
  }, [registerSelection, locked, local, saved, volume])

  if (!visible) return null
  return <section style={{ padding: 24, maxWidth: 540, margin: 'auto' }}>
    <h2>播客</h2>
    <p>节目音量 · 0 至 100 点</p>
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <input aria-label="音量滑杆" type="range" min={0} max={100} value={volume ?? 0}
        disabled={locked} style={{ flex: 1 }} onChange={e => change(e.target.value)} />
      <input aria-label="节目音量" type="number" min={0} max={100} step={1} value={text}
        disabled={locked} style={{ width: 76 }} onChange={e => change(e.target.value)} />
    </div>
    <p role="status">{!active ? '播客编辑器暂不可用' : busy ? '正在同步…' : error ||
      (conflict ? '工程已更新。重新载入将丢弃本地修改。' :
      volume === undefined ? '请输入 0 至 100 的整数。' :
      !saved?.project ? '首次保存后可在太初对话中调节音量。' : changed ? '音量尚未保存' : '已保存')}</p>
    <div style={{ display: 'flex', gap: 12 }}>
      <button disabled={locked || volume === undefined || (!changed && !!saved?.project)}
        onClick={() => void sync('save')}>保存</button>
      <button disabled={locked || local.values.length < 2}
        onClick={() => setLocal(previous => previous && undo(previous))}>撤销</button>
      {(error || conflict) && <button disabled={!active || busy}
        onClick={() => void sync('reload')}>重新载入</button>}
    </div>
  </section>
}
