import type { Manifest } from './protocol.ts'

// Public, non-sensitive fields only. Both the sidebar and inactive archive consume this shape.
export type ThreadSummary = { id: string; title: string; last: string; plan: boolean }

// Keep insertion order for archives without timestamps. Sidebar follows the last turn.
export function threadSummaries(
  s: Pick<Manifest, 'turns' | 'threadMeta'>,
  order: 'first' | 'last',
) {
  const rows = new Map<string, ThreadSummary>()
  for (const turn of s.turns ?? []) {
    const id = turn.thread
    const meta = s.threadMeta?.[id]
    const prev = rows.get(id)
    if (order === 'last') rows.delete(id)
    rows.set(id, {
      id,
      title: meta?.title ?? prev?.title ?? turn.text,
      last: turn.id,
      plan: !!(prev?.plan || turn.plan),
    })
  }
  return rows
}
