import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { components, textAction, textInputs } from '../shared/composition.ts'
import { inputLimit } from '../shared/capabilities.ts'
import type { Snapshot } from '../shared/protocol.ts'
import type { execution } from './execution.ts'
import type { commands } from './commands.ts'
import { operation, type Operation } from './defineOperation.ts'
const empty = z.strictObject({})
export type ToolGroup = {
  owner: string
  ops: Operation[]
  review: import('./publicTools.ts').StudioReview
  check: () => void
}
export type OperationHost = {
  snapshot: () => Snapshot
  studioTools?: (target?: import('../shared/protocol.ts').ChatRequest['studioTarget']) => Promise<ToolGroup[]>
  checkDraft: (generation: string, base: number, projectId?: string) => void
  diagnose?: (owner: string, reason: string) => void
  compute: ReturnType<typeof execution>['compute']
  check: ReturnType<typeof commands>['check']
}

export function headless(host: OperationHost, state: Snapshot) {
  const list: { owner: string; op: Operation }[] = [
    {
      owner: 'workspace',
      op: operation(
        'workspace_status',
        '读取当前工作区的修订号和已发布产物数量。不能读取编辑器。',
        'read',
        empty,
        () => {
          const s = host.snapshot()
          return { revision: s.revision, artifacts: s.artifacts?.length ?? 0 }
        },
      ),
    },
  ]
  for (const p of state.extensions ?? []) {
    if (p.kind !== 'record' || !p.ready || !p.enabled) continue
    const generation = p.generation
    const description =
      p.title + '。' + p.description + ' 只计算，不保存。input 是 JSON 字符串，示例 ' + p.example
    list.push({
      owner: p.id,
      op: operation(
        'compute_' + p.action,
        description,
        'compute',
        z.strictObject({
          input: z.string().min(1).max(inputLimit).describe('按示例序列化为 JSON 字符串。'),
        }),
        async ({ input }, signal) => {
          // The same pack validates, runs and verifies both preview and publication.
          const data = await host.compute(
            {
              generation,
              input,
              command: randomUUID(),
              workspaceId: state.workspaceId,
              target: state.workspaceId,
              revision: state.revision,
              action: p.action,
            },
            signal,
            host.check,
          )
          return { output: data.toString('utf8') }
        },
        p.version,
      ),
    })
  }
  // Only reviewed pure actions. No names or descriptions supplied by the project
  // are used as instructions, and exposing them requires workspace opt-in.
  if (state.library?.tools)
    for (const p of state.library.entries) {
      if (!p.enabled || p.removed || p.kind !== 'tool') continue
      const action = p.parts[0]
      list.push({
        owner: 'composition.' + p.id,
        op: operation(
          'text_' + p.id,
          components[action] + '。仅处理本轮提供的文本，不读写文件。',
          'compute',
          z.strictObject({
            input: z.string().min(1).max(inputLimit).describe(textInputs[action] ?? '待处理的原文。'),
          }),
          ({ input }) => ({ output: textAction(action, input) }),
        ),
      })
    }
  return list
}
