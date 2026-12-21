import type { StudioPack } from '../../pack.ts'
import { aspectOptions, project, shot } from '../../../shared/video.ts'

const draftRequest = /^(?:(?:并且?|然后|接着|再|先|直接|同时|请|帮我|继续)\s*)*(?:制作|做|生成|出|合成)\s*(?:一版|一份|一个)?\s*(?:本机)?有声草片(?:吧|给我看看)?$/u
const clauses = (value: string) => value.split(/[，。；！？,;!?、\n]/u).map((part) => part.trim())
function wantsDraft(text: string) {
  return (
    clauses(text).some((part) => draftRequest.test(part)) &&
    !/只(?:想|要|需|打算)?(?:新建|创建|讨论)|(?:不要|不用|暂不|先不|别).{0,8}(?:草片|制作)/u.test(text)
  )
}
const premise = (value: string) =>
  clauses(value)
    .filter((part) => !draftRequest.test(part))
    .join('')
    .replace(/请|我要|我想|想|帮我|给我|新建|创建|做|一个|一部|微?短剧|工程|项目|吧|\s/gu, '')

export const create: NonNullable<StudioPack['create']> = async (text, { ask, previous }) => {
  const newProject = /(?:新建|创建|另做)(?:一部|一个)?(?:微)?短剧/u.test(text)
  const carry =
    previous && !newProject &&
    ((premise(previous).length >= 2 && premise(text).length < 2) || wantsDraft(previous))
  const brief = carry ? previous + '\n' + text : text
  if (premise(brief).length < 2) return { question: '这部短剧想讲什么故事？给我一句设想就行。' }
  const makeDraft = wantsDraft(brief)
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
  const [episode] = item.episodes
  episode.script = scenes.join('\n')
  episode.shots = scenes.map((action, i) => ({ ...shot(i + 1), action }))
  return {
    project: item,
    summary:
      '《' + name + '》 · ' + aspect + ' · 25 fps · 3 镜\n' + episode.script +
      (makeDraft ? '\n\n创建后另行确认制作本机有声草片，使用这三镜的绘本静帧和系统旁白。' : ''),
    next: makeDraft ? { method: 'produce', args: { episode: episode.id, existingDraft: true } } : undefined,
  }
}
