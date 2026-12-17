import type { ArchiveGroup, ArchiveEntry } from './bridge.ts'
import type { Snapshot, Manifest } from '../shared/protocol.ts'
import { threadSummaries } from '../shared/threads.ts'

// Only the shared summary and the archive date may leave an inactive workspace.
export function archiveGroup(
  s: Manifest & Pick<Snapshot, 'directory' | 'epoch'>,
  temporary: boolean,
): ArchiveGroup {
  const ids = new Set(s.archivedThreads)
  const entries: ArchiveEntry[] = []
  if (ids.size)
    for (const row of threadSummaries(s, 'first').values()) {
      if (ids.has(row.id))
        entries.push({
          ...row,
          at:
            s.archivedAt && Object.hasOwn(s.archivedAt, row.id) ? s.archivedAt[row.id] : undefined,
        })
    }
  return {
    workspaceId: s.workspaceId,
    directory: s.directory,
    epoch: s.epoch,
    temporary,
    entries: entries.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')),
  }
}
