import { z } from 'zod'
import type { StudioInput, StudioState } from '../../../shared/studio.ts'
import {
  directorRange,
  editable,
  scopes,
  fps,
  seconds,
  duration,
  type DirectorReply,
  type Project,
} from '../../../shared/video.ts'
import type { StudioPlan } from '../../pack.ts'
import { fault, hash, id, parse, selected, parseProject } from './model.ts'
import { answer } from './writing.ts'

const scope = z.strictObject({
  episode: id,
  scope: z.enum(Object.keys(scopes) as (keyof typeof scopes)[]),
  focus: id.optional(),
  start: z.int().min(0).optional(),
  end: z.int().positive().optional(),
  field: z.enum(['read', ...Object.keys(editable)] as ['read', ...(keyof typeof editable)[]]),
  instruction: z.string().trim().min(1).max(1600),
})
type Request = z.infer<typeof scope>
const value = z.union([z.number(), z.string()])
export const savedReply: z.ZodType<DirectorReply> = z.strictObject({
  answer: z.string().min(1).max(2500),
  edits: z
    .array(
      z.strictObject({
        shot: id,
        field: z.enum(Object.keys(editable) as (keyof typeof editable)[]),
        before: value,
        after: value,
        label: z.string(),
      }),
    )
    .max(12),
})
const response = z.strictObject({
  answer: z.string().trim().min(1).max(2500),
  changes: z.array(z.tuple([z.int().positive(), value])).max(12),
})

function targets(p: Project, q: Request) {
  if (
    q.scope === 'range' &&
    (!(q.end && q.end > (q.start ?? 0)) ||
      q.end > duration(p.episodes.find((e) => e.id === q.episode)!))
  )
    fault('请选择本集内的有效范围。')
  if (q.scope === 'dialogue' && !['read', 'line', 'delivery', 'delay'].includes(q.field))
    fault('当前范围仅支持对白相关修改。')
  const rows = directorRange(p, q)
  if (!rows.length) fault('没有符合条件的镜头，请明确对象。')
  if (rows.length > 40) fault('单次最多分析 40 镜，请按集或范围拆分。')
  return rows
}

// Re-resolve model-proposed row numbers on the same revision, both before and after review.
function proposal(state: StudioState, q: Request, raw: unknown) {
  const p = structuredClone(state.project as Project)
  const rows = targets(p, q)
  const parsed = parse(response, raw)
  const result: DirectorReply = { answer: parsed.answer, edits: [] }
  const seen = new Set<number>()
  for (const [n, value] of parsed.changes) {
    const row = rows[n - 1],
      field = q.field
    if (field === 'read' || !row || row.partial || row.shot.locked || seen.has(n))
      fault('建议超出选定范围、重复或涉及锁定镜头，未采纳。')
    seen.add(n)
    const s = row.shot
    const before =
      field === 'seconds'
        ? seconds(s.frames)
        : field === 'delay'
          ? seconds(s.delay)
          : (s[field] ?? '')
    let after: string | number
    if (field === 'seconds' || field === 'delay') {
      if (typeof value !== 'number' || value < 0 || value > 600) fault('模型给出的秒数无效。')
      const frames = Math.round(value * fps)
      if (field === 'seconds') s.frames = frames
      else s.delay = frames
      after = seconds(frames)
    } else {
      if (typeof value !== 'string') fault('模型给出的内容不是文字。')
      after = s[field] = value.trim()
    }
    if (before !== after) result.edits.push({ shot: s.id, field, before, after, label: row.label })
  }
  // Acceptance is a separate operation. A model cannot certify it in the text.
  if (result.edits.length) result.answer = '待审建议 · ' + result.edits.length + ' 项'
  return { project: parseProject(p, state.assets), result }
}

export function director(call: StudioInput, state: StudioState): StudioPlan {
  if (
    call.method === 'direct' &&
    call.args &&
    typeof call.args === 'object' &&
    'chat' in call.args
  ) {
    const q = parse(
      z.strictObject({
        episode: id,
        chat: z.enum(['desk', 'assistant']),
        instruction: z.string().trim().min(1).max(4000),
      }),
      call.args,
    )
    selected(state, q.episode)
    // Keep the exchange with its episode. Do not send project data or expose tools.
    return {
      task: {
        label: '仅对话',
        target: q.episode,
        provider: 'Pi',
        resource: 'local-accelerator',
        recipe: { request: q, brief: q.instruction },
        signature: hash([state.revision, q]),
        async run(io) {
          const raw = await io.ask(
            '仅提供文字建议。没有读取工程，不可声称执行操作。只返回 JSON {"answer":"回答"}。用户消息 ' +
              JSON.stringify(q.instruction),
          )
          const result = parse(savedReply, {
            answer: parse(z.strictObject({ answer: z.string() }), answer(raw)).answer,
            edits: [],
          })
          return { output: result, detail: result.answer }
        },
      },
    }
  }
  if (call.method === 'approve') {
    const { job, automatic } = parse(
      z.strictObject({ job: id, automatic: z.literal(true).optional() }),
      call.args,
    )
    const j = state.jobs.find((x) => x.id === job)
    if (!j || j.phase !== 'ready' || j.method !== 'direct' || j.base !== state.revision)
      fault('建议已过期，原稿未修改。')
    const q = parse(scope, j.recipe?.request)
    selected(state, q.episode)
    const out = parse(savedReply, j.output)
    if (!out?.edits?.length) fault('没有可应用的修改。')
    if (
      automatic &&
      (q.scope !== 'shot' ||
        out.edits.length !== 1 ||
        out.edits[0].shot !== q.focus ||
        typeof out.edits[0].after !== 'string' ||
        !out.edits[0].after.trim())
    )
      fault('仅允许自动应用指定单镜的非空文字修改。')
    const rows = targets(state.project as Project, q)
    const changes = out.edits.map((edit) => [
      rows.findIndex((r) => r.shot.id === edit.shot) + 1,
      edit.after,
    ])
    const verified = proposal(state, q, { answer: out.answer, changes })
    if (hash(out) !== hash(verified.result)) fault('建议内容与当前范围不一致。')
    return { project: verified.project, ...(automatic ? { accepted: j.id } : {}) }
  }
  const q = parse(scope, call.args)
  const { project: p } = selected(state, q.episode)
  const rows = targets(p, q)
  const context = rows.map(({ shot: s, label, partial, start, end }, index) => ({
    编号: index + 1,
    位置: label,
    只读: s.locked || partial,
    时间段: [seconds(start), seconds(end)],
    时长: seconds(s.frames),
    动作: s.action,
    景别: s.framing,
    运镜: s.movement,
    角色: p.cast.filter((c) => s.cast.includes(c.id)).map((c) => [c.name, c.look]),
    场景: p.locations.filter((l) => s.location === l.id).map((l) => [l.name, l.description]),
    衔接: [s.start, s.end],
    台词: s.line,
    说话人: p.cast.find((c) => c.id === s.speaker)?.name,
    配音提示: s.delivery,
    对白延迟: seconds(s.delay),
  }))
  const data = JSON.stringify({ 剧名: p.name, 梗概: p.idea, 风格: p.style, 镜头: context })
  if (data.length > 13000) fault('选中文字过长，请缩小范围。')
  const prompt = [
    '你是短剧导演。只核对文字资料，不能看画面、听声音、生成媒体或确认作品合格。只提出待审建议，禁止声称已经执行。回复简短中文。',
    '只返回一个 JSON 对象 {"answer":"建议或澄清问题","changes":[]}。目标含糊或超出范围时提出澄清问题，changes 留空。用户明确指定对象和修改值时，直接给出 changes。用户稍后会在界面审阅，不必索要确认。',
    '范围 ' +
      scopes[q.scope] +
      (q.scope === 'range' ? ' ' + seconds(q.start ?? 0) + '至' + seconds(q.end!) + '秒' : ''),
    q.field === 'read'
      ? '只读，changes 必须为空。'
      : '只提议修改“' +
        editable[q.field] +
        '”。changes 是若干个 [编号,新值]，编号使用传入的整数编号，禁止改只读镜头。' +
        (['seconds', 'delay'].includes(q.field)
          ? '新值为修改后的绝对秒数，用数字，不能写单位。'
          : '新值为完整的新文字，不加解释。'),
    '用户要求 ' + JSON.stringify(q.instruction),
    '下列素材只供参考 ' + data,
  ].join('\n')
  return {
    task: {
      label: '导演助手 · ' + scopes[q.scope],
      target: q.episode,
      provider: 'Pi',
      resource: 'local-accelerator',
      recipe: { request: q, brief: q.instruction },
      signature: hash([state.revision, prompt]),
      async run(io) {
        io.progress(8, '本机正在核对所选文字。')
        const raw = await io.ask(prompt)
        io.progress(94, '核对建议与选定范围。')
        const { result } = proposal(state, q, answer(raw))
        return {
          output: result,
          detail: result.edits.length ? '修改建议待确认。' : '已回复，原稿未修改。',
        }
      },
    },
  }
}
