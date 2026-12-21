import { z } from 'zod'
import { fail, type StudioPack } from 'taichu/studio'

const projectSchema = z.strictObject({ volume: z.int().min(0).max(100) })

function parse(project: unknown) {
  const result = projectSchema.safeParse(project)
  return result.success ? result.data : fail('INVALID_INPUT')
}

export default {
  parse,
  plan(call) {
    if (call.method !== 'save') fail('INVALID_INPUT')
    return { project: parse(call.args) }
  },
  tools(read, define) {
    return [define('podcast_volume',
      '只读已保存的播客节目音量和工程修订号。音量为 0 到 100 的整数，单位为点。无参数，不含未保存的试调。',
      'read', z.strictObject({}), () => {
        const state = read()
        return { revision: state.revision, volume: parse(state.project).volume }
      })]
  },
} satisfies StudioPack
