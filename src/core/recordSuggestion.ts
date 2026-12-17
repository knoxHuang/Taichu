import { askPi } from './agent/pi/rpc.ts'
import { fail, type ExtensionRequest } from '../shared/protocol.ts'
import type { OperationHost } from './operations.ts'

export function recordSuggestion({ check, compute, snapshot }: OperationHost) {
  let pendingSuggestion: { generation: string; controller: AbortController } | undefined
  async function suggest(x: Extract<ExtensionRequest, { op: 'suggest' }>) {
    const p = check(x.intent)
    if (p.kind !== 'record' || typeof x.goal !== 'string' || !x.goal.trim() || x.goal.length > 500)
      fail('DENIED')
    if (pendingSuggestion) fail('BUSY')
    const controller = new AbortController()
    pendingSuggestion = { generation: p.generation, controller }
    try {
      const suggestion = await askPi(
        '仅生成下列动作的 JSON 参数，禁止输出指令。' +
          p.title +
          '。示例 ' +
          p.example +
          '。要求 ' +
          x.goal,
        controller.signal,
      )
      await compute({ ...x.intent, input: suggestion }, controller.signal, check, true)
      return { snapshot: snapshot(), suggestion }
    } finally {
      pendingSuggestion = undefined
    }
  }

  return {
    suggest,
    busy: () => !!pendingSuggestion,
    abort(generation?: string) {
      if (!generation || pendingSuggestion?.generation === generation)
        pendingSuggestion?.controller.abort()
    },
  }
}
