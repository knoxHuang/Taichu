import { z } from 'zod'
import type { StudioPack } from '../../pack.ts'
import { aspectOptions, duration, fps, project, seconds, shot } from '../../../shared/video.ts'
import { requirements } from './decisions.ts'
import { answer } from './writing.ts'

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

const shortText = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u)
const remoteShot = z.strictObject({
  action: shortText(96).min(1),
  prompt: shortText(180).min(1),
  line: shortText(24).optional(),
})
const remoteDraft = z.strictObject({
  title: shortText(100).min(1),
  style: shortText(80).min(1),
  shots: z.array(remoteShot).length(3),
  makeDraft: z.boolean(),
})
const remoteProposal = z.union([remoteDraft, z.strictObject({ question: shortText(240).min(1) })])
const draftStep = '\n\n分镜保存后，可在导演台制作草片。'

export const create: NonNullable<StudioPack['create']> = async (
  text, { ask, previous, remote, services },
) => {
  const newProject = /(?:新建|创建|另做)(?:一部|一个)?(?:微)?短剧/u.test(text)
  const carry = previous && (remote || (!newProject &&
    ((premise(previous).length >= 2 && premise(text).length < 2) || wantsDraft(previous))))
  const brief = carry ? previous + '\n' + text : text
  const aspect = aspectOptions.find((value) => brief.replace('：', ':').includes(value)) ?? '9:16'
  if (remote) {
    const draft = await ask(
      [
        '根据用户创意写一部原创微短剧。用户最新要求优先。只返回 JSON 对象。',
        '若缺少具体的故事设想，只返回 {"question":"一句澄清问题"}。',
        '字段为 title（剧名，100 字以内）、style（画面风格，80 字以内）、shots（恰好三项，依次是开始、冲突和结局）。',
        'makeDraft 是布尔值。明确要求制作可看的草片或粗剪时为 true；只要求创建、写剧本或编写分镜时为 false。',
        '每镜填写 action（画面动作，96 字以内）、prompt（视频生成画面描述，180 字以内，说明人物外观、场景和可见动作）。',
        'line 是一句能直接朗读的对白或旁白，尽量不超过 12 字，最多 24 字。明确要求有声草片时，至少一镜填写 line。用户要求无对白无旁白时省略。',
        '保持人物外观和道具连续，保留用户指定的人物和情节。每个字段用单行字符串。',
      ].join('\n'),
      brief,
    )
    if (draft.length > 4000) throw Error('BAD_OUTPUT')
    const parsed = remoteProposal.safeParse(answer(draft))
    if (!parsed.success) throw Error('BAD_OUTPUT')
    if ('question' in parsed.data) return parsed.data
    const { title, style, shots, makeDraft } = parsed.data
    const picture = services?.generation ? 'wan' : 'assets'
    const perShot = requirements(brief).seconds
    const total = brief.match(/(?:全片(?:时长|长)?|总时长|共)\s*[为：:]?\s*(\d+(?:\.\d+)?)\s*秒/u)?.[1]
    const totalFrames = total === undefined ? undefined : Math.round(Number(total) * fps)
    const frames = perShot === undefined ? undefined : Math.round(perShot * fps)
    const shotFrames = frames === undefined && totalFrames !== undefined
      ? [0, 1, 2].map((i) => Math.round((totalFrames * (i + 1)) / 3) - Math.round((totalFrames * i) / 3))
      : Array<number>(3).fill(frames ?? 100)
    if (
      shotFrames.some((n) => !Number.isSafeInteger(n) || n < 1) ||
      (frames !== undefined && totalFrames !== undefined && frames * 3 !== totalFrames)
    ) throw Error('STUDIO:请核对总时长与三镜时长。')
    if (shotFrames.reduce((sum, n) => sum + n, 0) > 15000)
      throw Error('STUDIO:每集最长 10 分钟，请缩短镜头时长。')
    if (makeDraft && picture === 'wan' && shotFrames.some((n) => n > 126))
      throw Error('STUDIO:Wan 单镜最多 5.04 秒，请缩短镜头时长。')
    const item = project(title)
    item.aspect = aspect
    item.idea = brief
    item.style = style
    const [episode] = item.episodes
    episode.script = shots.map(({ action, line }) => action + (line ? '\n「' + line + '」' : '')).join('\n\n')
    episode.shots = shots.map(({ action, prompt, line }, i) => ({
      ...shot(i + 1),
      action,
      prompt,
      line: line ?? '',
      frames: shotFrames[i],
    }))
    const detail = shots.map(({ action, prompt, line }, i) =>
      `${i + 1}. ${action}\n画面 · ${prompt}` + (line ? '\n对白 · ' + line : ''),
    ).join('\n')
    return {
      project: item,
      summary: `《${title}》 · ${aspect} · ${fps} fps · 3 镜 · ${seconds(duration(episode))} 秒\n${style}\n${detail}` +
        (makeDraft
          ? picture === 'wan'
            ? '\n\n创建后另行确认使用本机 Wan 2.2 生成三镜视频，并用系统语音制作有声草片。'
            : '\n\n本机 Wan 未就绪。创建后可另行确认，用分镜占位卡和系统语音制作有声草片。'
          : draftStep),
      next: makeDraft ? { method: 'produce', args: { episode: episode.id, existingDraft: true, picture } } : undefined,
    }
  }
  if (premise(brief).length < 2) return { question: '这部短剧想讲什么故事？给我一句设想就行。' }
  const makeDraft = wantsDraft(brief)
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
      (makeDraft ? '\n\n创建后另行确认制作本机有声草片，使用这三镜的绘本静帧和系统旁白。' : draftStep),
    next: makeDraft ? { method: 'produce', args: { episode: episode.id, existingDraft: true } } : undefined,
  }
}
