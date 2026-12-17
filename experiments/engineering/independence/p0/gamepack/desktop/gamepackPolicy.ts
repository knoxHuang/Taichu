import type { StudioPolicy } from 'taichu/studio'

export const gamePolicy: StudioPolicy = {
  confirm: {
    playtest(input) {
      const x = input as { side?: unknown; text?: unknown }
      if (!['West', 'East'].includes(String(x?.side)) || typeof x?.text !== 'string')
        return { error: '请选择弹板' }
      return {
        message: '请本机模型生成试玩候选？',
        detail: x.side + ' · ' + x.text,
        approve: '生成',
      }
    },
    adoptPad(input, state) {
      const x = input as { job?: unknown; side?: unknown }
      const j = state.jobs.find((v) => v.id === x?.job && v.phase === 'ready')
      const after = (j?.output as { speed?: number })?.speed
      if (!j || j.base !== state.revision || j.target !== x.side || !after)
        return { error: '候选已过期' }
      return {
        message: '应用并保存？',
        detail: j.target + ' → ' + after + ' px/s',
        approve: '保存',
      }
    },
  },
}

export default gamePolicy
