import { useCallback } from 'react'
import type { Publication } from '../../desktop/bridge.ts'
import type { Provider, Snapshot } from '../../shared/protocol.ts'
import { call } from './extensionClient.ts'

// Only the desktop main process owns the pending command and its receipt.
export function usePublications(publications: Publication[] | undefined) {
  return useCallback(
    (s: Snapshot, p: Provider, report: (text: string) => void) => {
      const own = publications?.find((entry) => entry.provider === p.id)
      const running =
        own?.phase === 'pending' &&
        s.running?.some(
          (job) =>
            job.command === own.command &&
            job.generation === own.generation &&
            job.generation === p.generation,
        )
      const other = s.running?.some(
        (job) => job.generation === p.generation && job.command !== own?.command,
      )
      async function run(input: { target: string; input: string }) {
        if (own && own.phase !== 'published') return
        const result = await call(s, p, {
          op: 'run',
          ...input,
          command: crypto.randomUUID(),
          revision: s.revision,
          action: p.action,
        })
        report(result.error ?? '已核验并发布。')
      }
      async function reconcile() {
        if (!own) return
        const r = await call(s, p, { op: 'resolve', command: own.command })
        if (r.error) return report(r.error)
        if (r.running) return report('任务仍在执行，请稍后核对。')
        report(r.artifact ? '已找到原发布结果。' : '已核对，未发布结果。')
      }
      async function cancel() {
        if (!running || !own) return
        const r = await call(s, p, { op: 'cancel', command: own.command })
        if (r.error) report(r.error)
      }
      return {
        run,
        busy: !!own && own.phase !== 'published',
        resultId: own?.phase === 'published' ? own.resultId : undefined,
        other,
        cancel: running ? cancel : undefined,
        reconcile: own?.phase === 'uncertain' ? reconcile : undefined,
      }
    },
    [publications],
  )
}
export type Publications = ReturnType<typeof usePublications>
