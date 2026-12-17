import { useState, useEffect } from 'react'
import { FileArchive } from 'lucide-react'
import type { Snapshot } from '../../shared/protocol.ts'
export function ArtifactTile() {
  return (
    <div className="cover">
      <FileArchive />
    </div>
  )
}

export function ResultText({ s, id }: { s: Snapshot; id: string }) {
  const [text, set] = useState('正在核验文件…')
  useEffect(() => {
    let open = true
    window.taichu
      .extension({ op: 'readResult', workspaceId: s.workspaceId, target: id })
      .then((r) => {
        if (open) set(r.body ?? r.error ?? '无法读取结果')
      })
    return () => {
      open = false
    }
  }, [id, s.workspaceId])
  return <pre className="recordText">{text}</pre>
}
