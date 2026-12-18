import { flushSync } from 'react-dom'
import { useApproval } from '../ui/ApprovalMenu.tsx'
import { EditorBinding } from '../ui/activeEditor.ts'
import { DiscussionSurface } from '../ui/DiscussionSurface.tsx'
import { useContext, memo, useState, useRef, useLayoutEffect, useEffect } from 'react'
import { Maximize, Minimize } from 'lucide-react'
import { resizeViewer } from '../ui/motion.ts'
import type {
  Snapshot,
  NumericProvider,
  Tool,
  Offer,
  CanvasState,
  ViewOutcome,
} from '../../shared/protocol.ts'
import { compatible } from '../../shared/controls.ts'
import { Preview } from './preview.ts'
import { call } from './extensionClient.ts'
import { Control } from './Control.tsx'
import { valueLabel } from '../ui/labels.ts'
export type EditorMemory = {
  level: number
  paused: boolean
  instruction: string
  undo?: { value: number; sourceCommand?: string }
}
export type CanvasProps = {
  memory: Map<string, EditorMemory>
  s: Snapshot
  p: NumericProvider
  report: (text: string) => void
  incoming?: { provider: string; text: string; offer?: Offer }
  views: Map<string, CanvasState> & { changed: () => void }
  activeView?: boolean
}
export function editorKey(s: Snapshot, p: NumericProvider) {
  return JSON.stringify([
    s.workspaceId,
    s.directory,
    p.id,
    p.version,
    p.action,
    p.min,
    p.max,
    p.control,
  ])
}
export const CanvasView = memo(function CanvasView({
  s,
  p,
  report,
  incoming,
  views,
  activeView,
  memory,
}: CanvasProps) {
  const grant = useApproval()
  const liveGrant = useRef(grant)
  useLayoutEffect(() => {
    liveGrant.current = grant
  }, [grant])
  const c = p.control
  // Never carry an old mount, proposal or authorization into another generation.
  const memoryKey = editorKey(s, p)
  const [saved] = useState(() => memory.get(memoryKey))
  const canvas = useRef<HTMLOutputElement>(null)
  const [instance] = useState(() => crypto.randomUUID())
  const [model] = useState(() => new Preview(saved?.level ?? c.initial))
  const revocation = s.revocations?.find(
    (r) => r.generation === p.generation && r.target === instance,
  )
  const blocked = !!revocation && !revocation.verified
  const observed = useRef<{ command: string; outcome: ViewOutcome } | undefined>(undefined)
  const [level, setLevel] = useState(model.value)
  const [paused, setPaused] = useState(saved?.paused ?? false)
  const [trial, setTrial] = useState<number | null>(null)
  const [mounted, setMounted] = useState(false)
  const [pending, setPending] = useState(false)
  const latest = useRef(0)
  const frame = useRef<number | undefined>(undefined)
  // Only direct previews may supersede each other. Never combine approvals or writes.
  function preview(value: number) {
    if (!activeView || blocked) return
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    latest.current++
    setPending(true)
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined
      void adjust(value)
    })
  }
  useLayoutEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
      frame.current = undefined
    },
    [activeView, s.revision, blocked],
  )
  const [instruction, setInstruction] = useState(saved?.instruction ?? '')
  const [large, zoom] = useState(false)
  const viewer = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<'idle' | 'waiting' | 'review' | 'drawing' | 'feedback'>('idle')
  const [proposal, setProposal] = useState<Tool>()
  const [candidate, setCandidate] = useState(level)
  const [undo, setUndo] = useState<EditorMemory['undo']>(saved?.undo)
  useLayoutEffect(() => {
    // A replacement instance must not inherit an unverified AI frame.
    if (blocked || stage === 'feedback') return
    const committed = trial === null ? level : (memory.get(memoryKey)?.level ?? c.initial)
    memory.set(memoryKey, { level: committed, paused, instruction, undo })
  }, [memory, memoryKey, level, paused, instruction, undo, trial, c.initial, blocked, stage])
  const [reading, setReading] = useState('')
  const active = useRef('')
  function dismiss() {
    const command = active.current
    active.current = ''
    if (command) {
      setPending(false)
      void call(s, p, { op: 'dismiss', command })
    }
    setStage('idle')
    setProposal(undefined)
  }
  useEffect(() => {
    return () => {
      if (active.current) void call(s, p, { op: 'dismiss', command: active.current })
      active.current = ''
    }
  }, [s.revision])
  useLayoutEffect(() => {
    latest.current++
    setPending(false)
    if (trial !== null && model.cancel(trial)) draw()
    setTrial(null)
    setStage('idle')
    setProposal(undefined)
    setReading('')
  }, [s.revision])
  useEffect(() => {
    if (stage !== 'review') return
    const timeout = setTimeout(() => {
      dismiss()
      report('提案已过期，请重新生成。')
    }, 60000)
    return () => clearTimeout(timeout)
  }, [stage])
  useLayoutEffect(() => {
    if (!activeView) {
      latest.current++
      setPending(false)
      if (trial !== null && model.cancel(trial)) draw()
      setTrial(null)
      dismiss()
      zoom(false)
    }
  }, [activeView])
  useEffect(() => {
    if (incoming?.provider !== p.id) return
    const offer = incoming.offer
    if (!offer) {
      if (instruction && instruction !== incoming.text)
        return report('保留了未提交的创作指令。请先清空再带入。')
      setInstruction(incoming.text)
      return
    }
    if (
      !activeView ||
      offer.generation !== p.generation ||
      offer.target !== instance ||
      offer.revision !== s.revision ||
      offer.value !== model.value ||
      (offer.edit !== undefined && offer.edit !== model.revision) ||
      paused ||
      blocked ||
      pending ||
      trial !== null ||
      stage !== 'idle'
    ) {
      void call(s, p, { op: 'dismiss', command: offer.command })
      report('预览状态已变化，请重新生成提案。')
      return
    }
    active.current = offer.command
    if (grant?.mode === 'chat') return dismiss()
    if (offer.automaticVersion && offer.automaticVersion === grant?.version) {
      void adjust(
        offer.tool.value,
        false,
        offer.command,
        false,
        undefined,
        () => liveGrant.current?.version === offer.automaticVersion,
      )
      return
    }
    setProposal(offer.tool)
    setCandidate(offer.tool.value)
    setReading('')
    setStage('review')
  }, [incoming])
  useLayoutEffect(() => {
    if (grant?.mode === 'chat' && incoming?.offer?.command === active.current && stage === 'review')
      dismiss()
  }, [grant?.mode])
  async function propose() {
    const command = (active.current = crypto.randomUUID())
    setStage('waiting')
    setReading('')
    report('')
    const r = await call(s, p, {
      op: 'propose',
      text: instruction,
      command,
      target: instance,
      revision: s.revision,
      value: level,
      edit: model.revision,
    })
    if (active.current !== command) return
    if (!r.tool) {
      dismiss()
      return report(r.error ?? '提案无效')
    }
    setProposal(r.tool)
    setCandidate(r.tool.value)
    setStage('review')
  }
  async function review(saveOnly: boolean) {
    if (!proposal || stage !== 'review' || pending) return
    const command = active.current
    setPending(true)
    if (proposal.value !== candidate) {
      const revised = await call(s, p, { op: 'revise', command, value: candidate })
      if (active.current !== command) return
      if (!revised.tool || revised.error) {
        setPending(false)
        dismiss()
        return report(revised.error ?? '提案已失效。')
      }
      setProposal(revised.tool)
    }
    if (!saveOnly) return adjust(candidate, false, command)
    const r = await call(s, p, { op: 'remember', command })
    if (active.current !== command) return
    setPending(false)
    report(r.error ?? '工具已保存，使用时需重新授权。')
  }
  function matches() {
    return canvas.current?.value === valueLabel(p, model.value)
  }
  function draw() {
    canvas.current!.value = valueLabel(p, model.value)
    setLevel(model.value)
  }
  useEffect(() => {
    draw()
    let closed = false
    const unmount = () => void call(s, p, { op: 'unmount', target: instance })
    const mountFrame = requestAnimationFrame(() => {
      call(s, p, { op: 'mount', target: instance }).then((r) => {
        if (closed) return unmount()
        if (r.error) report(r.error)
        else setMounted(true)
      })
    })
    return () => {
      closed = true
      cancelAnimationFrame(mountFrame)
      unmount()
      model.dispose()
    }
  }, [])
  function checkRevocation() {
    if (!revocation || revocation.verified || !canvas.current) return
    const { command, baseEdit } = revocation
    if (!matches()) return
    // Retry only the readback if an acknowledgement was lost.
    if (observed.current?.command !== command) {
      if (trial !== null && model.cancel(trial)) draw()
      setTrial(null)
      const restored = model.restore(command)
      if (restored) {
        draw()
        setUndo(undefined)
      }
      observed.current = {
        command,
        outcome: restored ? 'restored' : model.revision === baseEdit ? 'untouched' : 'superseded',
      }
    }
    if (!matches()) return
    void call(s, p, {
      op: 'viewAck',
      command,
      target: instance,
      edit: model.revision,
      value: model.value,
      outcome: observed.current.outcome,
      reading: canvas.current.value,
    })
  }
  useLayoutEffect(() => {
    if (!revocation) return
    if (revocation.verified) {
      const outcome = revocation.verified.outcome
      report(
        outcome === 'restored'
          ? '已撤权，画布已恢复。'
          : outcome === 'untouched'
            ? '已撤权，画布未修改。'
            : '已撤权，已保留后续编辑。',
      )
      return
    }
    latest.current++
    setPending(false)
    setReading('')
    dismiss()
    checkRevocation()
  }, [revocation?.command, revocation?.phase])
  const waiting = !mounted || !p.ready || blocked
  async function adjust(
    value: number,
    temporary = false,
    approval = '',
    reuse = false,
    operation?: 'undo' | 'chat',
    live?: () => boolean,
  ) {
    if (!activeView || blocked) return
    const reverting = operation === 'undo'
    if (approval) setStage('drawing')
    else {
      dismiss()
      setReading('')
    }
    const req = model.begin()
    latest.current = req.id
    setPending(true)
    if (temporary) setTrial(req.id)
    const command = approval || crypto.randomUUID()
    const r = await call(s, p, {
      op: approval ? 'confirm' : reuse ? 'reuse' : 'run',
      target: instance,
      revision: s.revision,
      value,
      action: p.action,
      command,
      ...(!approval && s.protocolVersion ? { previewSeq: req.id } : {}),
    })
    if (latest.current !== req.id || !canvas.current) return
    if (approval && active.current !== approval) return
    setPending(false)
    if (r.error) {
      if (approval) dismiss()
      if (temporary) setTrial(null)
      return report(r.error)
    }
    if (r.draw?.command !== command || r.draw.generation !== p.generation || r.draw.value !== value)
      return report('视图回执不匹配')
    // This is the last synchronous check before the mutation. The draw can outlive its chat.
    if (live && !live()) {
      if (approval) dismiss()
      return false
    }
    if (model.apply(req, r.draw.value, temporary, approval)) {
      // Commit before the caller re-reads the view. An animation frame alone
      // can run before React has installed the new editor binding.
      if (operation === 'chat') {
        flushSync(() => {
          setPending(false)
          draw()
          setUndo({ value: level })
        })
        report('')
        return true
      }
      draw()
      if (!temporary) {
        setTrial(null)
        setUndo(approval ? { value: level, sourceCommand: approval } : undefined)
      }
      report(reverting ? '已撤销本次应用。' : '')
      if (reverting && undo?.sourceCommand) {
        if (!matches()) return report('撤销后的画布读数不符。')
        const result = await call(s, p, {
          op: 'undone',
          sourceCommand: undo.sourceCommand,
          command,
          target: instance,
          value,
          revision: s.revision,
        })
        if (result.error) report('已撤销，未能同步到对话。')
      }
      if (approval) {
        if (!matches()) {
          dismiss()
          return report('画布读数不符，未回传。')
        }
        setReading('已核验 ' + c.label + ' ' + canvas.current.value)
        setStage('feedback')
        const reply = await call(s, p, { op: 'feedback', command, value: model.value })
        if (active.current !== approval) return
        setReading(
          '已核验 ' +
            c.label +
            ' ' +
            canvas.current.value +
            (reply.error ? ' · 回传失败' : ' · 已回传 Pi'),
        )
        dismiss()
      }
    }
  }
  function cancel() {
    if (trial === null) return
    if (latest.current === trial) {
      latest.current++
      setPending(false)
    }
    if (model.cancel(trial)) draw()
    setTrial(null)
  }
  const locked = waiting || paused || pending || trial !== null || stage !== 'idle'
  const editor = useContext(EditorBinding)
  useLayoutEffect(() => {
    if (!editor || !activeView) return
    editor.current = {
      state: { kind: 'canvas', target: instance },
      read() {
        if (
          locked ||
          !canvas.current?.isConnected ||
          frame.current !== undefined ||
          level !== model.value
        )
          return
        if (matches()) return { kind: 'canvas', value: level }
      },
      async apply(change, live) {
        if (change.kind !== 'canvas' || locked || frame.current !== undefined) return false
        return (await adjust(change.value, false, '', false, 'chat', live)) === true
      },
    }
    return () => {
      editor.current = undefined
    }
  }, [editor, activeView, instance, locked, s.revision, level])
  useLayoutEffect(() => {
    const view = p.generation
    if (!locked)
      views.set(view, {
        generation: p.generation,
        target: instance,
        revision: s.revision,
        value: level,
        edit: model.revision,
      })
    // The composer also previews the active binding when the canvas is locked or switched.
    views.changed()
    return () => {
      if (views.get(view)?.target === instance) views.delete(view)
      views.changed()
    }
  }, [views, locked, p.generation, instance, s.revision, level, activeView, editor])
  return (
    <>
      <div ref={viewer} className={'viewer panel ' + (large ? 'large' : '')}>
        <DiscussionSurface
          revealChat={() => zoom(false)}
          subject={c.title}
          ref={canvas}
          aria-label={c.title}
        />
        <div className="line">
          <button
            disabled={waiting || pending || stage !== 'idle'}
            onClick={() => setPaused(!paused)}
          >
            {paused ? '继续' : '暂停'}
          </button>
          <span>
            {c.label} {valueLabel(p, level)}
          </span>
          <div className="grow" />
          <button
            aria-label={large ? '还原' : '放大'}
            onClick={() => resizeViewer(viewer.current!, () => zoom(!large))}
          >
            {large ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div className="inspector panel">
        {blocked && (
          <div role="alert">
            {revocation.phase === 'timeout' ? (
              <>
                撤权确认超时，已暂停画布写入。
                <button onClick={checkRevocation}>重新核对画布</button>
              </>
            ) : (
              '正在核对撤权后的画布，已暂停写入。'
            )}
          </div>
        )}
        <div className="toolbox liveControl">
          <div className="line">
            {c.label}
            <output>{valueLabel(p, level)}</output>
          </div>
          <Control
            p={p}
            disabled={waiting || paused || stage !== 'idle'}
            value={level}
            change={preview}
          />
          <div className="line">
            {trial === null ? (
              <button
                className="outline"
                disabled={locked}
                onClick={() =>
                  adjust(
                    level === p.min + 1 && p.max > level
                      ? level + 1
                      : level === p.min + 1
                        ? p.min
                        : p.min + 1,
                    true,
                  )
                }
              >
                试调{c.label}
              </button>
            ) : (
              <button disabled={blocked || (pending && latest.current !== trial)} onClick={cancel}>
                取消试调
              </button>
            )}
            {undo !== undefined && (
              <button
                className="outline"
                disabled={blocked || (locked && stage !== 'feedback')}
                onClick={() => adjust(undo.value, false, '', false, 'undo')}
              >
                撤销应用
              </button>
            )}
          </div>
        </div>
        {stage === 'waiting' && <p>正在生成提案…</p>}
        {proposal && stage === 'review' && (
          <div className="toolbox reviewBox">
            <b>
              {c.label}　{level} → {candidate}
            </b>
            <Control
              p={p}
              label={'候选' + c.label}
              type={proposal.type}
              disabled={pending}
              value={candidate}
              change={setCandidate}
            />
            <small>应用后核对当前控件的读数，再回传给 Pi。</small>
            <div className="line reviewActions">
              <button onClick={dismiss} disabled={pending}>
                拒绝
              </button>
              <button disabled={pending} onClick={() => review(true)}>
                保存工具
              </button>
              <button className="primary" disabled={pending} onClick={() => review(false)}>
                授权并应用
              </button>
            </div>
          </div>
        )}
        {stage === 'drawing' && <p>正在核验画布…</p>}
        {reading && <p>{reading}</p>}
        {stage !== 'review' && s.tool && compatible(s.tool, p) && (
          <Saved
            key={JSON.stringify(s.tool)}
            p={p}
            tool={s.tool}
            level={level}
            disabled={locked}
            apply={(v) => adjust(v, false, '', true)}
          />
        )}
        {stage === 'review' ? null : s.pi ? (
          <form
            className="ask"
            onSubmit={(e) => {
              e.preventDefault()
              if (!locked && instruction.trim()) void propose()
            }}
          >
            <input
              aria-label="创作指令"
              placeholder="描述画布调整…"
              value={instruction}
              maxLength={500}
              disabled={stage !== 'idle'}
              onChange={(e) => setInstruction(e.target.value)}
            />
            {stage === 'idle' ? (
              <button
                key="submit"
                className="primary"
                type="submit"
                disabled={locked || !instruction.trim()}
              >
                生成提案
              </button>
            ) : (
              <button key="dismiss" type="button" onClick={dismiss}>
                {stage === 'feedback' ? '停止回传' : '取消请求'}
              </button>
            )}
          </form>
        ) : (
          <small>本地 Pi 未配置，可手动调整</small>
        )}
      </div>
    </>
  )
})
function Saved({
  tool,
  p,
  level,
  disabled,
  apply,
}: {
  tool: Tool
  p: NumericProvider
  level: number
  disabled: boolean
  apply: (n: number) => void
}) {
  const [value, setValue] = useState(tool.value)
  return (
    <div className="toolbox savedTool">
      <b>
        Pi · {p.control.label}　{level} → {value}
      </b>
      <small>
        范围 {p.min}–{p.max} · {tool.unit}
      </small>
      <Control
        p={p}
        type={tool.type}
        label={'已保存的' + p.control.label}
        value={value}
        disabled={disabled}
        change={setValue}
      />
      <button className="outline" disabled={disabled} onClick={() => apply(value)}>
        授权当前画布预览
      </button>
    </div>
  )
}
