import type { Side, Scene as SceneData } from '../../shared/gamepack.ts'
import { useEffect, useState } from 'react'
import type { StudioProps, StudioState } from 'taichu/studio'

function height(speed: number, frame: number) {
  return Math.max(0, (speed * frame - 8 * frame * (frame + 1)) / 60)
}
export function GameStudio(props: StudioProps) {
  return <Scene key={props.provider.generation} {...props} />
}
function Scene({ provider, s, visible, report, online }: StudioProps) {
  const { generation, sequence, ready, id } = provider
  const { workspaceId, epoch } = s
  const [state, load] = useState<StudioState>()
  const [side, select] = useState<Side>('East')
  const [frame, seek] = useState(0)
  const [text, edit] = useState('')
  const [message, show] = useState('')
  const [job, track] = useState('')
  useEffect(() => {
    if (!online || !ready) return
    let live = true
    void window.taichu.studio({ id, epoch, workspaceId, generation, base: 0 }).then(({ state }) => {
      if (live) {
        load(state)
        report(state)
      }
    })
    return () => {
      live = false
    }
  }, [online, ready, id, epoch, workspaceId, generation, sequence, report])
  const p = state?.project as SceneData | undefined
  if (!visible || !ready || !online || !state) return null
  const base = state.revision
  const candidate = state.jobs.find((j) => j.id === job && j.target === side && j.base === base)
  const speed = (candidate?.output as { speed?: number })?.speed
  async function call(method: string, args?: unknown) {
    const result = await window.taichu.studio(
      { id, epoch, workspaceId, generation, base },
      { method, args, command: crypto.randomUUID() },
    )
    if (result.job && method === 'playtest') track(result.job)
    show(result.error ?? (result.cancelled ? '已取消' : '已受理'))
  }
  if (!p)
    return (
      <button onClick={() => call('save', { title: '双弹板', West: 360, East: 360 })}>
        创建双弹板
      </button>
    )
  return (
    <section aria-label="双弹板测试" style={{ padding: 28 }}>
      <h2>双弹板 · 修订 {base}</h2>
      {(['West', 'East'] as const).map((k) => (
        <button key={k} aria-pressed={k === side} onClick={() => select(k)}>
          {k} {p[k]}
        </button>
      ))}
      <p>原版与候选 · 高度（px）</p>
      <svg width="320" height="190" style={{ display: 'block', background: '#182637' }}>
        {[p[side], speed].map(
          (v, i) =>
            v && (
              <circle
                key={i}
                cx={80 + i * 160}
                cy={175 - height(v, frame)}
                r="7"
                fill={i ? '#ffe193' : '#91c6fc'}
              />
            ),
        )}
      </svg>
      <input
        aria-label="帧"
        type="range"
        min={0}
        max={80}
        value={frame}
        onChange={(e) => seek(e.target.valueAsNumber)}
      />
      <output>
        {side} · {frame} · {p[side]} → {speed ?? '—'}
      </output>
      <p>
        <input aria-label="试玩要求" value={text} onChange={(e) => edit(e.target.value)} />
        <button onClick={() => call('playtest', { side, text })}>生成候选</button>
        <button
          disabled={!speed || candidate?.phase !== 'ready'}
          onClick={() => call('adoptPad', { side, job })}
        >
          采纳弹板
        </button>
        <button disabled={!state.canUndo} onClick={() => call('undo')}>
          撤销弹板
        </button>
        <button disabled={!state.canRedo} onClick={() => call('redo')}>
          重做弹板
        </button>
      </p>
      <button onClick={() => call('snapshotPads')}>生成参数快照</button>
      <button onClick={() => call('reportPads')}>生成试玩报告</button>
      {state.assets.map((a) => (
        <button key={a.id} onClick={() => call('deliver', { id: a.id })}>
          另存 {a.name}
        </button>
      ))}
      <p>
        {message} {candidate?.phase}
      </p>
    </section>
  )
}
