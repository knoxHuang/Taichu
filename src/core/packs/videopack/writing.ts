import { z } from 'zod'
import { hash, id, parse, selected, draftSchema, fault } from './model.ts'
import type { StudioPlan } from '../../pack.ts'
import type { StudioInput, StudioState } from '../../../shared/studio.ts'

const request = z.strictObject({
  episode: id,
  shot: id.optional(),
  field: z.enum(['line', 'movement', 'action', 'seconds', 'all']).default('all'),
  instruction: z.string().trim().max(2000),
  count: z.int().min(1).max(10),
})
const proposal = z.strictObject({
  name: z.string().min(1).max(80),
  script: z.string().max(8000),
  shots: z.array(
    z.tuple([
      z.string(),
      z.string(),
      z.string(),
      z.string(),
      z.string(),
      z.string(),
      z.number().min(1).max(60),
    ]),
  ),
})

export function answer(text: string) {
  try {
    return JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, ''),
    ) as unknown
  } catch {
    fault('模型回复不完整，原稿未修改。请缩小范围或减少镜头数。')
  }
}

export function writing(call: StudioInput, state: StudioState): StudioPlan {
  const { episode, shot, instruction, count, field } = parse(request, call.args)
  const { project: p, episode: e, shot: s } = selected(state, episode, shot)
  if (!s && !e.script.trim() && !p.idea.trim() && !instruction)
    fault('请先输入梗概、剧本或创作要求。')
  if (s && !instruction) fault('请描述要修改的内容。')
  if (!s && field !== 'all') fault('请先选择要改写的镜头。')
  if (s?.locked) fault('请先解锁目标镜头。')
  const n = s ? 1 : count
  const fieldNames = {
    line: '台词',
    movement: '运镜',
    action: '画面与表演',
    seconds: '秒数',
    all: '整镜',
  }
  const context = {
    剧名: p.name,
    风格: p.style,
    梗概: p.idea,
    人物: p.cast
      .filter((c) => !s || s.speaker === c.id || s.cast.includes(c.id))
      .map((c) => [c.name, c.look]),
    场景: p.locations.filter((l) => !s || l.id === s.location).map((l) => [l.name, l.description]),
    剧本: e.script,
    目标: s
      ? {
          标题: s.title,
          景别: s.framing,
          运镜: s.movement,
          画面: s.action,
          对白: s.line,
          发声人: p.cast.find((c) => c.id === s.speaker)?.name,
          秒数: s.frames / 25,
          开始: s.start,
          结束: s.end,
        }
      : undefined,
  }
  if (e.script.length > 6000) fault('当前模型单次最多处理 6000 字剧本，请按集拆分。')
  const material = JSON.stringify(context)
  if (material.length > 13000) fault('单次文字材料过长，请缩短梗概和设定，或选一镜改写。')
  const prompt = [
    '你是短剧导演，画幅为' +
      (p.aspect ?? '9:16') +
      '。创作可拍摄的原创短剧。只返回一个合法 JSON 对象，不要 Markdown、解释或多余字段。',
    '严格按此结构 {"name":"片名","script":"剧本摘要","shots":[["标题","景别","运镜","画面与表演","发声人","台词",5]]}。',
    'shots 里每项是七个字段的数组，最后一项为整数秒。只有人物确实开口时才写台词，台词必须有发声人。用动作、表情或画面作答时，发声人和台词都填""，不能替物件编台词或用旁白复述画面。每镜一个动作，标题八字内，动作三十字内，台词十六字内，摘要一百字内。',
    '无对白镜头仍有七项，格式为 ["标题","景别","运镜","画面动作","","",4]。最后检查所有镜头的字段数量。',
    s
      ? '只改写目标这一镜的' + fieldNames[field] + '。保留其余字段原值，完整返回七个字段。'
      : '按剧本顺序分镜。保留输入剧本中的原有因果和结尾。无原稿时写出开场、转折与结尾。',
    '严格输出 ' + n + ' 个镜头。' + (s ? '尽量保留原时长。' : '每镜约 4 到 6 秒。'),
    '创作要求 ' + JSON.stringify(instruction),
    '素材数据 ' + material,
  ].join('\n')
  return {
    task: {
      label: s ? '改写 · ' + s.title : '剧本与分镜 · ' + e.name,
      provider: 'Pi',
      resource: 'local-accelerator',
      target: s?.id ?? e.id,
      signature: hash([episode, shot, prompt]),
      recipe: {
        request: { episode, shot, field, instruction, count: n, model: state.services?.model },
        brief: instruction,
      },
      async run(io) {
        io.progress(10, '正在本机编排镜头与对白。')
        const result = await io.ask(prompt)
        io.progress(92, '检查分镜结构和目标数量。')
        const reply = proposal.safeParse(answer(result))
        if (!reply.success) {
          const path = reply.error.issues[0]?.path
          const target =
            path?.[0] === 'shots' && typeof path[1] === 'number'
              ? '第 ' + (path[1] + 1) + ' 镜'
              : '分镜'
          fault(target + '的返回字段不完整或格式错误。原稿未修改，请重试或减少镜头数。')
        }
        const r = reply.data
        if (r.shots.length !== n)
          fault('模型返回 ' + r.shots.length + ' 镜，请求为 ' + n + ' 镜。原稿未修改。')
        if (s && field !== 'all') {
          const row = r.shots[0]!
          r.shots[0] = [
            s.title,
            s.framing,
            field === 'movement' ? row[2] : s.movement,
            field === 'action' ? row[3] : s.action,
            p.cast.find((c) => c.id === s.speaker)?.name ?? '',
            field === 'line' ? row[5] : s.line,
            field === 'seconds' ? row[6] : s.frames / 25,
          ]
        }
        return {
          output: parse(draftSchema, {
            name: r.name,
            script: r.script,
            shots: r.shots.map(([title, framing, movement, action, speaker, line, seconds]) => ({
              title,
              framing,
              movement,
              action,
              speaker,
              line,
              seconds,
            })),
          }),
          detail: '分镜草案已就绪，尚未替换原稿。',
        }
      },
    },
  }
}
