import type { StudioPack } from '../../../src/core/pack.ts'
import { z } from 'zod'

const note = z.strictObject({ title: z.string().trim().min(1).max(80) })
export default {
  parse: (data) => note.parse(data),
  plan({ method, args }) {
    if (method !== 'produce') throw Error('ACTION_INPUT')
    return { project: note.parse(args) }
  },
  tools(read, define) {
    const title = () => note.parse(read().project).title
    return [
      define('notes_title', '读取笔记标题', 'read', z.strictObject({}), () => title()),
      define(
        'notes_length',
        '读取标题字符数',
        'read',
        z.strictObject({}),
        () => Array.from(title()).length,
      ),
    ]
  },
} satisfies StudioPack
