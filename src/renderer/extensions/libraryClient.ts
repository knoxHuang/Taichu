import {
  FileText,
  MessagesSquare,
  PanelsTopLeft,
  SquareDashed,
  Table2,
  Terminal,
} from 'lucide-react'
import type { LibraryAction, LibraryResult } from '../../shared/composition.ts'
import type { Snapshot } from '../../shared/protocol.ts'

export const packIcons = {
  blank: SquareDashed,
  chat: MessagesSquare,
  data: Table2,
  tool: Terminal,
  doc: FileText,
  canvas: PanelsTopLeft,
}
export async function libraryCall(
  s: Snapshot,
  action: LibraryAction,
  signal?: AbortSignal,
): Promise<LibraryResult> {
  if (!s.library) return { error: '当前 Core 不支持组合能力包，请重启后再试。' }
  const id = signal && crypto.randomUUID()
  const stop = () => id && window.taichu.stopLibrary(id)
  if (signal?.aborted) return { cancelled: true }
  signal?.addEventListener('abort', stop, { once: true })
  try {
    return await window.taichu.library(
      {
        op: 'library',
        workspaceId: s.workspaceId,
        epoch: s.epoch,
        modelGeneration: s.modelGeneration,
        version: s.library.version,
        action,
      },
      id,
    )
  } catch {
    return { error: '未收到回执，请重新打开核对结果。' }
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
