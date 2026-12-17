import { ResultText } from './Artifacts.tsx'
import { memo, useState } from 'react'
import { inputLimit, outputLimit } from '../../shared/capabilities.ts'
import type { RecordProvider, Snapshot } from '../../shared/protocol.ts'
import type { Publications } from './usePublications.ts'
import { call } from './extensionClient.ts'

export const RecordTask = memo(RecordEditor)
function RecordEditor({
  s,
  p,
  active,
  publications,
}: {
  publications: Publications
  s: Snapshot
  p: RecordProvider
  active: boolean
}) {
  const [input, edit] = useState(p.example)
  const [goal, setGoal] = useState('')
  const [pending, wait] = useState(false)
  const [status, report] = useState('')
  const job = publications(s, p, report)
  const last = s.artifacts?.find(
    (a) =>
      a.id === job.resultId && a.kind === 'txt' && a.provider === p.id && a.action === p.action,
  )
  const busy = !active || pending || job.busy || !p.ready
  async function submit(op: 'suggest' | 'run') {
    report('')
    if (op === 'run') return job.run({ input, target: s.workspaceId })
    wait(true)
    try {
      const result = await call(s, p, {
        op,
        goal,
        input,
        action: p.action,
        command: crypto.randomUUID(),
        revision: s.revision,
        target: s.workspaceId,
      })
      if (result.suggestion) edit(result.suggestion)
      report(result.error ?? '请核对参数，尚未执行。')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="viewer panel">
        {last && active ? (
          <>
            <small>本窗口上次发布的结果</small>
            <ResultText key={last.id} s={s} id={last.id} />
          </>
        ) : (
          <div className="empty">发布后在这里查看结果</div>
        )}
      </div>
      <div className="inspector panel toolbox">
        <b>{p.title}</b>
        <p>{p.description}</p>
        {s.chatEnabled && s.agent?.name !== 'Codex' && (
          <div className="line">
            <input
              aria-label="操作要求"
              placeholder="输入操作要求"
              maxLength={500}
              value={goal}
              disabled={busy}
              onChange={(e) => setGoal(e.target.value)}
            />
            <button disabled={busy || !goal.trim()} onClick={() => submit('suggest')}>
              请 Pi 生成参数
            </button>
          </div>
        )}
        <label>
          结构化参数 · JSON
          <textarea
            aria-label="结构化参数"
            rows={5}
            value={input}
            disabled={busy}
            onChange={(e) => {
              edit(e.target.value)
              report('')
            }}
          />
        </label>
        <small>
          输入 {input.length}/{inputLimit} 个字符 · 结果最多 {outputLimit} 字节
        </small>
        {job.other && <small>其他入口正在执行</small>}
        {job.cancel ? (
          <button onClick={job.cancel}>取消任务</button>
        ) : job.reconcile ? (
          <button onClick={job.reconcile}>核对发布结果</button>
        ) : (
          <button
            className="primary"
            disabled={busy || !input.trim() || input.length > inputLimit}
            onClick={() => submit('run')}
          >
            核对并发布
          </button>
        )}
        {status && <p role="status">{status}</p>}
      </div>
    </>
  )
}
