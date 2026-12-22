import { z } from 'zod'
import type { StudioPack } from '../../pack.ts'
import { aspectOptions, duration, episode, fps, project, roughDraftIssue, seconds, shot, timeline, type Episode } from '../../../shared/video.ts'
import { requirements } from './decisions.ts'
import { fault } from './model.ts'
import { answer } from './writing.ts'

const draftRequest = /^(?:(?:并且?|然后|接着|再|先|直接|同时|请|帮我|继续)\s*)*(?:制作|做|生成|出|合成)\s*(?:一版|一份|一个)?\s*(?:本机)?有声草片(?:吧|给我看看)?$/u
const clauses = (value: string) => value.split(/[，。；！？,;!?、\n]/u).map((part) => part.trim())
const productionRequest = /(?:制作|做成|做|生成|剪出|剪成|合成|出|给我).{0,28}(?:草片|粗剪|占位预览)/u
function wantsDraft(text: string) {
  return (
    clauses(text).some((part) => productionRequest.test(part)) &&
    !/只(?:想|要|需|打算)?(?:新建|创建|讨论|写)|(?:不要|不用|无需|暂不|先不|别).{0,12}(?:草片|粗剪|占位预览|制作)/u.test(text)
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
const question = z.strictObject({ question: shortText(240).min(1) })
const remoteProposal = z.union([remoteDraft, question])
const outline = z.strictObject({ name: shortText(40).min(1), outline: shortText(140).min(1) })
const storyboardShot = remoteShot.extend({
  framing: shortText(20).min(1).optional(),
  movement: shortText(24).min(1).optional(),
})
const draftStep = '\n\n分镜保存后，可在导演台制作草片。'
function roughHandoff(target: Episode, text: string, legacyLocal: boolean, wanReady: boolean) {
  const wanRequested = /(?:用|使用|通过|指定)\s*(?:本机\s*)?(?:Wan|ComfyUI)/iu.test(text)
  const assetsRequested = /(?:用|使用|选择|制作)\s*(?:已绑定素材|占位(?:卡|分镜|草片|预览))/u.test(text)
  const picture = wanRequested ? 'wan' : assetsRequested ? 'assets' : legacyLocal ? undefined : wanReady ? 'wan' : 'assets'
  const issue = roughDraftIssue(target, picture) ?? (picture === 'wan' && !wanReady
    ? '本机 Wan 2.2 当前未就绪，请检查生成服务。' : undefined)
  if (issue) return { summary: '\n\n' + issue + draftStep }
  const count = target.shots.length === 3 ? '三' : String(target.shots.length)
  const details = picture === 'wan'
    ? `使用本机 Wan 2.2 制作本集${count}镜的画面，并用系统语音制作有声草片。`
    : picture === 'assets'
      ? '用分镜占位卡、已绑定素材和系统语音制作本集的有声占位分镜。'
      : '制作本机有声草片，使用本集的绘本静帧和系统旁白。'
  return {
    summary: '\n\n' + (picture === 'assets' && !wanReady && !assetsRequested ? '本机 Wan 未就绪。' : '') +
      '创建后可另行确认' + details,
    next: { method: 'produce', args: { episode: target.id, existingDraft: true, ...(picture ? { picture } : {}) } },
  }
}

const numeral = '[0-9零〇一二两三四五六七八九十]+'
const count = (value: string) => {
  if (/^\d+$/u.test(value)) return Number(value)
  const digit = (s: string) => '零一二三四五六七八九'.indexOf(s.replace('两', '二').replace('〇', '零'))
  if (!/^[零〇一二两三四五六七八九]?十[一二三四五六七八九]?$/u.test(value))
    return value.length === 1 ? digit(value) : NaN
  const [tens, ones] = value.split('十')
  return (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0)
}
const lastNumber = (text: string, pattern: RegExp) => {
  const value = Array.from(text.matchAll(pattern)).at(-1)?.[1]
  return value === undefined ? undefined : value.includes('.') ? Number(value) : count(value)
}
function format(text: string) {
  const normalized = text.normalize('NFKC')
  const parts = clauses(normalized)
  const numericSeconds = `(${numeral}(?:\\.\\d+)?|\\.\\d+)\\s*秒`
  const secondsAfter = (prefix: string) => lastNumber(normalized,
    new RegExp(`${prefix}\\s*(?:时长|片长)?\\s*(?:各|为|[:：])?\\s*${numericSeconds}`, 'gu'))
  const shots = new RegExp(`(${numeral})\\s*(?:个\\s*)?镜(?:头)?`, 'gu')
  const shotCount = parts.flatMap((part) => Array.from(part.matchAll(shots))
    .filter((match) => !/第\s*$/u.test(part.slice(0, match.index)))
    .map((match) => count(match[1]))).at(-1)
  const boardClauses = parts.filter((part) => /分镜/u.test(part) || part.search(shots) >= 0)
  const targets = boardClauses.flatMap((part) => [
    ...Array.from(part.matchAll(new RegExp(`第\\s*(${numeral})\\s*集`, 'gu')), (match) => count(match[1])),
    ...(/首集/u.test(part) ? [1] : []),
  ])
  return {
    episodes: lastNumber(normalized,
      new RegExp(`(?:^|[,。;\\n]|(?:共计|总共|一共|共|分成|写成|制作|写))\\s*(${numeral})\\s*集`, 'gu')) ??
      lastNumber(normalized, new RegExp(`(${numeral})\\s*集(?:的)?(?:微?短剧|剧集)`, 'gu')),
    episodeSeconds: secondsAfter('(?:每\\s*集|单\\s*集)'),
    totalSeconds: secondsAfter('(?:全片|总时长|共)'),
    shotSeconds: secondsAfter('每\\s*(?:个\\s*)?镜(?:头)?'),
    shots: shotCount,
    targets,
    outlines: /(?:全剧梗概|分集大纲)/u.test(normalized),
    allBoards: boardClauses.some((part) => /(?:每集|各集|全部剧集|每一集|所有剧集)/u.test(part)),
  }
}

function framesFor(shots: number, episodeSeconds: number | undefined, shotSeconds: number | undefined) {
  const fixed = shotSeconds === undefined ? undefined : Math.round(shotSeconds * fps)
  const total = episodeSeconds === undefined ? undefined : Math.round(episodeSeconds * fps)
  if (fixed !== undefined && total !== undefined && fixed * shots !== total)
    fault('请核对单集时长与各镜头时长之和。')
  if ((total ?? ((fixed ?? 100) * shots)) > 15000)
    fault('每集最长 10 分钟，请缩短镜头时长。')
  if ((total !== undefined && (!Number.isSafeInteger(total) || total < shots)) ||
      (fixed !== undefined && (!Number.isSafeInteger(fixed) || fixed < 1)))
    fault('镜头至少占 1 帧，请延长时长或减少镜头。')
  return Array.from({ length: shots }, (_, i) => fixed ?? (total === undefined ? 100 :
    Math.round(total * (i + 1) / shots) - Math.round(total * i / shots)))
}

type CreationContext = Parameters<NonNullable<StudioPack['create']>>[1]
async function createOutline(
  brief: string, aspect: typeof aspectOptions[number], spec: ReturnType<typeof format>,
  { ask, services }: CreationContext,
) {
  if (spec.episodes !== undefined && (!Number.isInteger(spec.episodes) || spec.episodes < 1 || spec.episodes > 40))
    fault('请输入 1 至 40 集的集数。')
  if (spec.shots !== undefined && (!Number.isInteger(spec.shots) || spec.shots < 1 || spec.shots > 120))
    fault('请输入 1 至 120 镜的镜头数。')
  const episodes = spec.episodes ?? 1
  const targets = [...new Set(spec.targets)]
  if (targets.some((n) => !Number.isInteger(n) || n < 1 || n > episodes))
    return { question: `分镜目标超出当前的 ${episodes} 集。请核对总集数和分镜集号。` }
  if (targets.length > 1 || (episodes > 1 && spec.allBoards))
    return { question: '这次先写各集大纲，并为其中一集写分镜。请指定要做分镜的集号。' }
  if (episodes > 1 && spec.totalSeconds !== undefined && spec.episodeSeconds === undefined)
    return { question: '请给出单集时长，方便核对要制作的分镜。' }
  const board = targets[0] ?? (spec.shots !== undefined || episodes === 1 && !spec.outlines ? 1 : undefined)
  const shotCount = board === undefined ? 0 : (spec.shots ?? 3)
  const plannedSeconds = spec.episodeSeconds ?? spec.totalSeconds
  if (plannedSeconds !== undefined && (!Number.isFinite(plannedSeconds) || plannedSeconds <= 0))
    fault('请输入大于 0 的单集时长。')
  if (plannedSeconds !== undefined && plannedSeconds > 600)
    fault('每集最长 10 分钟，请缩短单集时长。')
  const frameCounts = shotCount ? framesFor(shotCount, plannedSeconds, spec.shotSeconds) : []
  const rough = shotCount > 0 && shotCount <= 8
  const schema = z.union([z.strictObject({
    title: shortText(100).min(1),
    style: shortText(80).min(1),
    synopsis: shortText(240).min(1),
    episodes: z.array(outline).length(episodes),
    shots: z.array(storyboardShot).length(shotCount),
    makeDraft: z.boolean(),
  }), question])
  const raw = await ask([
    '根据用户创意拟一部原创微短剧的全剧梗概、分集大纲和指定集的文字分镜。用户最新要求优先。只返回 JSON 对象。',
    '若缺少故事设想且用户没有让你自选题材，只返回 {"question":"一句澄清问题"}。',
    '字段为 title（剧名，100字内）、style（画风，80字内）、synopsis（全剧梗概，240字内）、episodes、shots、makeDraft。',
    `episodes 按集号顺序，恰好 ${episodes} 项，每集填写 name（本集标题，40字内）和 outline（大纲，140字内）。`,
    board === undefined ? 'shots 填空数组。' :
      `shots 只写第 ${board} 集，恰好 ${shotCount} 项。每镜填写 action（可见动作，96字内）、prompt（场景、人物外观和动作，180字内），可补 framing（景别，20字内）、movement（运镜，24字内）和 line（可直接朗读的简短台词，24字内）。`,
    plannedSeconds === undefined ? '' : `每集节奏以 ${plannedSeconds} 秒为目标，台词和动作要适合这个时长。`,
    rough ? '只有用户明确要求制作可看的草片或粗剪时，makeDraft 才为 true。' : 'makeDraft 固定为 false。',
    '分集推进用户指定的冲突，分镜应实现本集大纲。保留人物设定，保证服装、道具和动作连续。所有文本字段用单行字符串。',
  ].filter(Boolean).join('\n'), brief)
  const invalid = () => fault(`没有得到完整的 ${episodes} 集大纲${board === undefined ? '' : `和第 ${board} 集的 ${shotCount} 镜分镜`}。请重试或缩小创作范围。`)
  if (raw.length > 12000) invalid()
  let output: unknown
  try { output = answer(raw) } catch { invalid() }
  const parsed = schema.safeParse(output)
  if (!parsed.success) return invalid()
  if ('question' in parsed.data) return parsed.data
  const plan = parsed.data
  if (new Set(plan.episodes.map(({ name }) => name)).size !== episodes)
    fault('有分集标题重复，请重试生成不同的标题。')
  const item = project(plan.title)
  item.aspect = aspect
  item.idea = brief
  item.style = plan.style
  item.episodes = plan.episodes.map(({ name, outline }, i) => ({
    ...episode(i + 1),
    name,
    script: i === 0 ? `全剧梗概\n${plan.synopsis}\n\n分集大纲\n${outline}` : outline,
  }))
  const target = board === undefined ? undefined : item.episodes[board - 1]
  if (target) target.shots = plan.shots.map(({ action, prompt, line, framing, movement }, i) => {
    const defaults = shot(i + 1)
    return { ...defaults, action, prompt, line: line ?? '', framing: framing ?? defaults.framing,
      movement: movement ?? defaults.movement, frames: frameCounts[i] }
  })
  const handoff = target && rough && plan.makeDraft && wantsDraft(brief)
    ? roughHandoff(target, brief, false, !!services?.generation) : undefined
  const overview = [`《${plan.title}》 · ${episodes} 集 · ${aspect} · ${fps} fps`, plan.style,
    `全剧梗概 · ${plan.synopsis}`]
  const outlines = plan.episodes.map(({ name, outline }, i) => `第 ${i + 1} 集 · ${name} · ${outline}`)
  const boardHeading = target
    ? `第 ${board} 集分镜 · ${shotCount} 镜 · ${seconds(duration(target))} 秒` : '本次保存全剧梗概与分集大纲。'
  const shots = target ? timeline(target).map(({ shot: entry, index, start, end }) =>
    `${index + 1}. ${seconds(start)}–${seconds(end)} 秒 · ${entry.action}` + (entry.line ? `「${entry.line}」` : '')) : []
  const closing = [
    episodes > 1 && plannedSeconds !== undefined ? `单集目标 ${plannedSeconds} 秒。` : '',
    target && episodes > 1 ? '其余各集已拟大纲，分镜待编写。' : '',
  ].filter(Boolean).join('') + (handoff?.summary ?? (target ? draftStep : ''))
  const sections = [...overview, '', '分集大纲', ...outlines, '', boardHeading, ...shots, closing]
  const fullSummary = sections.join('\n').trim()
  const preview = (line: string, max: number) => line.length <= max ? line : line.slice(0, max - 1) + '…'
  const summary = fullSummary.length <= 2400 ? fullSummary : [
    ...overview, '', '分集大纲', ...outlines.slice(0, 5).map((line) => preview(line, 141)),
    '', boardHeading, ...shots.slice(0, 8).map((line) => preview(line, 115)),
    target ? '确认后可在工程中查看全部大纲与分镜。' : '确认后可在工程中查看全部大纲。', closing,
  ].join('\n').trim()
  return {
    project: item,
    summary,
    next: handoff?.next,
  }
}

export const create: NonNullable<StudioPack['create']> = async (
  text, { ask, previous, remote, services },
) => {
  const newProject = /(?:新建|创建|另做)(?:一部|一个)?(?:微)?短剧/u.test(text)
  const carry = previous && (remote || (!newProject &&
    ((premise(previous).length >= 2 && premise(text).length < 2) || wantsDraft(previous))))
  const brief = carry ? previous + '\n' + text : text
  const aspect = aspectOptions.find((value) => brief.replace('：', ':').includes(value)) ?? '9:16'
  const spec = format(brief)
  if ((spec.episodes !== undefined && spec.episodes !== 1) || (spec.shots !== undefined && spec.shots !== 3) ||
      spec.episodeSeconds !== undefined || spec.targets.length || spec.outlines)
    return createOutline(brief, aspect, spec, { ask, remote, services })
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
    const handoff = makeDraft && wantsDraft(brief)
      ? roughHandoff(episode, brief, false, !!services?.generation) : undefined
    return {
      project: item,
      summary: `《${title}》 · ${aspect} · ${fps} fps · 3 镜 · ${seconds(duration(episode))} 秒\n${style}\n${detail}` +
        (handoff?.summary ?? draftStep),
      next: handoff?.next,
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
  const handoff = makeDraft ? roughHandoff(episode, brief, true, !!services?.generation) : undefined
  return {
    project: item,
    summary:
      '《' + name + '》 · ' + aspect + ' · 25 fps · 3 镜\n' + episode.script +
      (handoff?.summary ?? draftStep),
    next: handoff?.next,
  }
}
