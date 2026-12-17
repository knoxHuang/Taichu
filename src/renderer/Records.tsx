import { CheckCircle2 } from 'lucide-react'
import type { Artifact, Snapshot } from '../shared/protocol.ts'
import { nameOf } from './workspace.ts'
import { fileLabel } from './ui/labels.ts'
export function Records({
  s,
  items,
  inspect,
}: {
  s: Snapshot
  items: Artifact[]
  inspect: (id: string) => void
}) {
  const history = [...s.history, ...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  return (
    <>
      <p>{nameOf(s)} · 工作区指令与素材的保存记录</p>
      <ol>
        {history.map((r) => (
          <li key={r.id}>
            <CheckCircle2 />
            {'kind' in r ? (
              <button onClick={() => inspect(r.id)}>{fileLabel(s, r)}</button>
            ) : (
              <>
                保存工作区指令 <code title={r.id}>R{r.revision}</code>
              </>
            )}
            <time>{new Date(r.at).toLocaleString('zh-CN', { hour12: false })}</time>
          </li>
        ))}
        {!history.length && <p>暂无工作区记录</p>}
      </ol>
    </>
  )
}
