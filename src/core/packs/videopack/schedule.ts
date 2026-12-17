import { z } from 'zod'
import type { StudioIO } from '../../pack.ts'
import { fault } from './model.ts'
export const planRow = z.strictObject({
  key: z.string().min(1).max(170),
  label: z.string().max(340),
  needs: z.array(z.string().max(170)).max(130),
  status: z.enum(['待执行', '执行中', '已完成', '复用', '失败', '等待前置', '待处理']),
  reason: z.string().max(360).optional(),
})
type Row = z.infer<typeof planRow>
type Node = {
  row: Row
  run: () => Promise<void | { pending: string }>
  independent: boolean
  priority: number
}
// Execution functions are always rebuilt by the pack. Stored rows are display-only.
export function schedule(io: StudioIO, rows: Row[], checkpoint: () => void) {
  const nodes = new Map<string, Node>()
  function add(
    key: string,
    label: string,
    needs: string[],
    run: Node['run'],
    options: { done?: boolean; independent?: boolean; priority?: number } = {},
  ) {
    if (nodes.has(key)) fault('制作计划包含重复步骤。')
    const row: Row = {
      key,
      label: label.slice(0, 340),
      needs: [...new Set(needs)],
      status: options.done ? '复用' : '待执行',
    }
    rows.push(row)
    nodes.set(key, {
      row,
      run,
      independent: !!options.independent,
      priority: options.priority ?? 0,
    })
    return key
  }
  async function run() {
    if (rows.some((row) => row.needs.some((k) => !nodes.has(k)))) fault('制作计划缺少前置步骤。')
    let failure: unknown
    while (true) {
      io.recheck()
      const pending = [...nodes.values()].filter((x) => x.row.status === '待执行')
      if (!pending.length) break
      const ready = pending.filter((x) =>
        x.row.needs.every((k) => ['已完成', '复用'].includes(nodes.get(k)!.row.status)),
      )
      if (!ready.length) {
        for (const { row } of pending) {
          row.status = '等待前置'
          row.reason = row.needs
            .filter((k) => !['已完成', '复用'].includes(nodes.get(k)!.row.status))
            .map((k) => nodes.get(k)!.row.label)
            .join('、')
            .slice(0, 360)
        }
        checkpoint()
        if (failure) throw failure
        fault('制作计划存在无法满足的依赖。')
      }
      const node = ready.sort((a, b) => b.priority - a.priority)[0]
      node.row.status = '执行中'
      checkpoint()
      try {
        const result = await node.run()
        io.recheck()
        if (result) {
          node.row.status = '待处理'
          node.row.reason = result.pending.slice(0, 360)
        } else node.row.status = '已完成'
      } catch (err) {
        io.signal.throwIfAborted()
        io.recheck()
        const msg = err instanceof Error ? err.message : ''
        node.row.status = '失败'
        node.row.reason = msg.startsWith('STUDIO:')
          ? msg.slice(7, 367)
          : '未取得有效回执，保留检查点。'
        checkpoint()
        // Never move past an uncertain external request, permission loss or a host failure.
        if (
          !node.independent ||
          !msg.startsWith('STUDIO:') ||
          /授权|撤销|未知|过期|已变化|未连接/.test(msg)
        )
          throw err
        failure ??= err
      }
      checkpoint()
    }
    if (failure) throw failure
  }
  return { add, run }
}
