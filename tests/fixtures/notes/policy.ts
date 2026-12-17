import type { StudioPolicy } from '../../../src/desktop/studioPolicy.ts'
export const notePolicy: StudioPolicy = {
  confirm: {
    produce(input, latest) {
      const before = (latest.project as { title: string } | undefined)?.title ?? '新笔记'
      const after = (input as { title?: unknown })?.title
      if (typeof after !== 'string' || !after.trim() || after.length > 80)
        return { error: '无效标题' }
      return {
        message: '保存笔记标题？',
        detail: before + ' → ' + after.trim() + '。仅修改当前笔记，可撤销。',
        approve: '保存标题',
      }
    },
  },
}
