import type { StudioPack } from '../../pack.ts'
import { aspectOptions, project, shot } from '../../../shared/video.ts'

export const create: NonNullable<StudioPack['create']> = async (text, { ask, previous }) => {
  // A format-only request needs a story premise. This rule belongs to the short drama pack.
  const premise = (value: string) =>
    value.replace(
      /请|我要|我想|想|帮我|给我|新建|创建|做|一个|一部|微?短剧|工程|项目|吧|[\s，。！]/gu,
      '',
    )
  const brief =
    premise(text).length < 2 && previous && premise(previous).length >= 2
      ? previous + '\n' + text
      : text
  if (premise(brief).length < 2) return { question: '这部短剧想讲什么故事？给我一句设想就行。' }
  const aspect = aspectOptions.find((value) => brief.replace('：', ':').includes(value)) ?? '9:16'
  const draft = await ask(
    '根据用户创意写一部原创微短剧的文字分镜。第一行只写剧名。后面用三行叙述开始、冲突和结局，每行不超过60字。保留用户指定的人物和关系，第一幕明确写出人物设定。只写正文，不要格式标记。',
    brief,
  )
  const [title, ...scenes] = draft
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const name = title
    ?.replace(/^剧名[：:]\s*/u, '')
    .replace(/^《(.+)》$/u, '$1')
    .trim()
  if (!name || name.length > 100 || scenes.length !== 3 || scenes.some((s) => s.length > 400))
    throw Error('BAD_OUTPUT')
  const item = project(name)
  item.aspect = aspect
  item.idea = brief
  item.episodes[0].script = scenes.join('\n')
  item.episodes[0].shots = scenes.map((action, i) => ({ ...shot(i + 1), action }))
  return {
    project: item,
    summary: '《' + name + '》 · ' + aspect + ' · 25 fps · 3 镜\n' + item.episodes[0].script,
  }
}
