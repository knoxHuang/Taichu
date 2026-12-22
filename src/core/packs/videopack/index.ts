import { create } from './create.ts'
import { delivery } from './delivery.ts'
import { anchorSchema, assessmentPlan, reviewKeys, validAssessment } from './assessment.ts'
import { auditStory, plotReport } from './storyAudit.ts'
import { inspectLead, assessment, evaluateTake, sampleBoard } from './preproduction.ts'
import { soundEffects } from './studioMedia.ts'
import { production, validProduction } from './production.ts'
import { basename } from 'node:path'
import { z } from 'zod'
import type { StudioPack, StudioPlan } from '../../pack.ts'
import type { StudioState, StudioInput } from '../../../shared/studio.ts'
import { activeJob } from '../../../shared/studio.ts'
import {
  checkCut,
  currentRender,
  renderReview,
  frameAnchor,
  frameThreads,
  deliveryRender,
  duration,
  findShot,
  seconds,
  voiceInputs,
  sourceChanged,
  voiceOptions,
  type Project,
} from '../../../shared/video.ts'
import { imported, speak } from './media.ts'
import { generation, services, checkServices, continuation } from './generation.ts'
import { director, savedReply } from './director.ts'
import { writing } from './writing.ts'
import { compose, renderTask } from './render.ts'
import { parse, parseProject, selected, hash, id, fault, asset, draftSchema } from './model.ts'

const shotRef = z.strictObject({ episode: id, shot: id })
const feedback = z.strictObject({
  render: id,
  episode: id,
  frame: z.int().nonnegative(),
  status: z.enum(['通过', '待改']),
  text: z.string().trim().max(500),
})
const exportArgs = z.strictObject({
  episode: id,
  draft: z.boolean(),
  burn: z.boolean(),
  fit: z.enum(['cover', 'contain']),
  review: z.boolean().default(false),
})
function plan(
  call: StudioInput,
  state: StudioState,
  version?: (id: number) => unknown,
): StudioPlan {
  const args = call.args
  switch (call.method) {
    case 'reviewFrame':
    case 'decideFrame':
    case 'reviewCut':
      return assessmentPlan(call.method, args, state)
    case 'storyAudit': {
      const q = parse(z.strictObject({ episode: id }), args)
      if (!state.services?.model) fault('请先连接本机直连模型。')
      const { project, episode } = selected(state, q.episode)
      return { task: auditStory(project, episode) }
    }
    case 'inspectLead':
      return { task: inspectLead(state, args) }
    case 'sampleBoard':
      return { task: sampleBoard(state, args) }
    case 'evaluateTake':
      return { task: evaluateTake(state, args) }
    case 'cueEffect': {
      const q = parse(
        shotRef.extend({
          frame: z.int().nonnegative(),
          sound: z.enum([
            'switch',
            'paper',
            'rain',
            'footstep',
            'bell',
            'train',
            'wind',
            'surf',
            'splash',
          ]),
        }),
        args,
      )
      const { episode, shot } = selected(state, q.episode, q.shot)
      if (shot.locked || q.frame >= shot.frames) fault('拟音位置超出镜头或镜头已锁定。')
      const single = { ...episode, shots: [shot], sounds: [] }
      return {
        task: {
          ...soundEffects(single, { frame: q.frame, shot: 1, sound: q.sound }),
          target: shot.id,
        },
      }
    }
    case 'markFrame': {
      const note = parse(feedback, args)
      const { episode } = selected(state, note.episode)
      const render = state.jobs.find((j) => j.id === note.render)
      const anchor = frameAnchor(episode, note.frame)
      if (!render || !currentRender(state, episode, render) || !anchor)
        fault('请在当前工程的有效回放帧上记录意见。')
      if (note.status === '待改' && !note.text) fault('请填写需要修改的内容。')
      return {
        append: {
          target: note.render,
          label: '人审 · ' + note.status,
          sources: [render.media!],
          output: {
            ...note,
            shot: anchor.shot,
            media: render.media,
            anchor,
            key: state.reviewKeys?.[episode.id],
          },
        },
      }
    }
    case 'produce':
    case 'adopt':
    case 'dismiss':
      return production(call, state, plan, version)
    case 'direct':
    case 'approve':
      return director(call, state)
    case 'joinTake':
      return continuation(call, state)
    case 'generate':
    case 'recover':
      return generation(call, state)
    case 'write':
      return writing(call, state)
    case 'save': {
      const project = parseProject(args, state.assets)
      if (state.project) {
        const old = state.project as Project
        for (const e of old.episodes)
          for (const s of e.shots)
            if (s.locked) {
              const fresh = findShot(project, s.id)
              if (
                !fresh ||
                fresh.episode.id !== e.id ||
                hash({ ...fresh.shot, locked: true }) !== hash(s)
              )
                fault('镜头已锁定。请先解锁并保存。')
            }
      }
      const sources = new Set<string>()
      for (const e of project.episodes)
        for (const s of e.shots) {
          const old = state.project ? findShot(state.project as Project, s.id)?.shot : undefined
          if (s.media && s.media !== old?.media) sources.add(s.media)
          if (s.voice && s.voice !== old?.voice) sources.add(s.voice)
          if (s.reference && s.reference !== old?.reference) sources.add(s.reference)
          for (const key of ['take', 'recording'] as const) {
            const job = s[key],
              media = key === 'take' ? 'media' : 'voice'
            if (!job || (old?.[key] === job && old[media] === s[media])) continue
            const candidate = state.jobs.find((j) => j.id === job)
            if (
              !candidate ||
              candidate.phase !== 'ready' ||
              candidate.media !== s[media] ||
              !s[media] ||
              !(
                key === 'take'
                  ? ['generate', 'recover', 'joinTake', 'animate', 'remoteVideo', 'linkResult']
                  : ['speech']
              ).includes(candidate.method) ||
              sourceChanged(project, s, candidate)
            )
              fault('候选不属于当前镜头或输入已变化。请核对后使用。')
          }
        }
      for (const e of project.episodes)
        for (const a of e.sounds) {
          const prior = (state.project as Project | undefined)?.episodes.find(
            (ep) => ep.id === e.id,
          )
          if (!prior?.sounds.some((x) => x.id === a.id && x.asset === a.asset)) sources.add(a.asset)
        }
      return { project, sources: [...sources] }
    }
    case 'linkResult': {
      // The operator has obtained an original out of band. Never post or adopt it here.
      const q = parse(
        z.strictObject({ job: id, media: asset, reason: z.string().trim().min(1).max(300) }),
        args,
      )
      const original = state.jobs.find((x) => x.id === q.job)
      const a = state.assets.find((x) => x.id === q.media && !x.internal)
      const request = original?.recipe?.request
      if (
        !original ||
        original.external !== q.job ||
        !['unknown', 'cancelled'].includes(original.phase) ||
        request?.recovery !== 'manual' ||
        !['remoteVideo', 'illustrate'].includes(original.method) ||
        !a ||
        a.kind !== request.kind ||
        a.width !== request.width ||
        a.height !== request.height ||
        (a.kind === 'video' && a.frames !== request.frames) ||
        !state.jobs.some(
          (j) => j.method === 'import' && j.media === q.media && j.phase === 'ready',
        ) ||
        state.jobs.some((j) => j.retryOf === q.job && (j.phase === 'ready' || activeJob(j)))
      )
        fault('原号不可核对、已有结果或导入件规格不匹配。')
      return {
        task: {
          label: '人工核对 · ' + original.label,
          provider: '手工导入',
          target: original.target,
          signature: hash(q),
          retryOf: q.job,
          recipe: { ...original.recipe, brief: q.reason },
          async run(io) {
            await io.source(q.media)
            io.recheck()
            return { media: q.media, detail: '已关联手工导入件，未自动采用。' }
          },
        },
      }
    }
    case 'import': {
      const { restore } = parse(z.strictObject({ restore: asset.optional() }), args ?? {})
      if (
        restore &&
        !state.assets.some((a) => a.id === restore && !a.internal && a.kind !== 'subtitle')
      )
        fault('找不到需要修复的原件。')
      const name = basename(call.file!).slice(-180)
      return {
        task: {
          target: restore ?? 'library',
          matches: () => true,
          restore,
          provider: 'local',
          label: (restore ? '修复 · ' : '导入 · ') + name,
          signature: hash(call.file),
          async run(io) {
            const result = await imported(io, name)
            if (restore) result.detail = '已核对媒体摘要并恢复工作区副本。损坏文件单独保留。'
            return result
          },
        },
      }
    }
    case 'speech': {
      const ref = parse(shotRef, args)
      const { project: p, shot: s } = selected(state, ref.episode, ref.shot)
      if (s.locked || !s.line.trim()) fault('请解锁镜头并填写台词。')
      const voice = p.cast.find((c) => c.id === s.speaker)?.voice ?? voiceOptions[0][0]
      const inputs = voiceInputs(p, s)
      return {
        task: {
          target: s.id,
          resource: voice.startsWith('qwen:') ? 'local-accelerator' : undefined,
          provider: voice.startsWith('qwen:') ? 'Qwen3-TTS' : 'say',
          label: '试音 · ' + s.title,
          signature: hash([s.id, inputs]),
          matches(latest) {
            const current = selected(latest, ref.episode, s.id)
            return !current.shot.locked && voiceInputs(current.project, current.shot) === inputs
          },
          recipe: {
            inputs,
            request: {
              voice,
              rate: s.rate,
              text: s.line,
              direction: s.delivery,
              model: voice.startsWith('qwen:')
                ? 'Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit'
                : 'macOS say',
              recovery: 'local',
            },
          },
          run: (io) => speak(io, s.title, s.line, voice, s.rate, s.delivery),
        },
      }
    }
    case 'context': {
      const options = parse(
        shotRef.extend({
          candidate: id.optional(),
          quality: z.enum(['draft', 'final']).optional(),
        }),
        args,
      )
      const { project: p, episode, shot } = selected(state, options.episode, options.shot)
      const e = structuredClone(episode)
      if (options.candidate) {
        const j = state.jobs.find((x) => x.id === options.candidate)
        if (
          !j ||
          j.phase !== 'ready' ||
          j.target !== shot.id ||
          !['generate', 'recover', 'joinTake'].includes(j.method) ||
          !j.media
        )
          fault('未找到当前镜头的候选。')
        const clip = e.shots.find((x) => x.id === shot.id)!
        Object.assign(clip, { media: j.media, trim: 0, take: j.id, fit: 'hold' })
      }
      return {
        task: {
          target: shot.id,
          provider: 'FFmpeg',
          label: '连看 · ' + shot.title,
          signature: hash([state.revision, options]),
          recipe: { request: options },
          run: (io) =>
            compose(
              io,
              state,
              p,
              e,
              {
                draft: options.quality !== 'final',
                burn: p.captions.burn !== false,
                fit: p.fit ?? 'cover',
                review: true,
              },
              shot.id,
            ),
        },
      }
    }
    case 'render': {
      const options = parse(exportArgs, args)
      const { project: p, episode: e } = selected(state, options.episode)
      return { task: renderTask(state, p, e, options) }
    }
    default:
      fault('此版本未提供所请求的动作。')
  }
}
const tools: StudioPack['tools'] = (read, define) => {
  const query = z.strictObject({
    episode: z.int().min(1).max(40).optional().describe('第几集，从 1 开始。省略读取第一集。'),
    offset: z.int().min(0).max(2048).optional().describe('跳过的记录条数。默认 0。'),
  })
  function context(args: z.infer<typeof query>) {
    const state = read()
    const p = state.project as Project
    const e = p.episodes[(args.episode ?? 1) - 1]
    if (!e) throw Error('MISSING')
    return { state, p, e, offset: args.offset ?? 0 }
  }
  return [
    define(
      'video_summary',
      '读取一集的镜头总数、总时长（秒）及素材状态。每页最多 24 镜。只读。',
      'read',
      query,
      (args) => {
        const { state, p, e, offset } = context(args)
        return {
          revision: state.revision,
          episode: e.id,
          result: {
            seconds: seconds(duration(e)),
            count: e.shots.length,
            episodes: p.episodes.length,
            shots: e.shots.slice(offset, offset + 24).map((s, i) => ({
              number: offset + i + 1,
              id: s.id,
              frames: s.frames,
              hasPicture: !!s.media,
              hasVoice: !!s.voice,
              locked: s.locked,
            })),
          },
        }
      },
    ),
    define(
      'video_check',
      '读取本集剪辑和复审提示，含待处理意见。每页最多 24 条。只读。提示数不代表作品通过验收。',
      'read',
      query,
      (args) => {
        const { state, p, e, offset } = context(args)
        const issues = checkCut(p, e, state.assets, state.jobs)
        const render = deliveryRender(state, e)
        const review = render && renderReview(state, e, render)
        const openNotes = frameThreads(state, e, render).filter((item) => !item.closed).length
        if (review && !review.reviewed) issues.push({ level: 'review', message: review.label })
        if (openNotes) issues.push({ level: 'review', message: openNotes + ' 条逐帧意见未处理。' })
        return {
          revision: state.revision,
          episode: e.id,
          count: issues.length,
          openNotes,
          review: review?.label,
          result: issues.slice(offset, offset + 24),
        }
      },
    ),
    define(
      'video_episodes',
      '只在查询整部短剧的剧集目录时使用。无参数，不读取剧本和媒体。',
      'read',
      z.strictObject({}),
      () => {
        const state = read(),
          p = state.project as Project
        return {
          revision: state.revision,
          episodes: p.episodes.map((e, i) => ({
            number: i + 1,
            id: e.id,
            shots: e.shots.length,
            seconds: seconds(duration(e)),
          })),
        }
      },
    ),
  ].map((op) => ({
    ...op,
    classify: (value) =>
      z.object({ revision: z.int().nonnegative() }).safeParse(value).success
        ? 'read'
        : 'unconfirmed',
  }))
}
export default {
  create,
  parse: parseProject,
  delivery,
  title: (project) => (project as Project).name,
  reviewKeys,
  plan,
  tools,
  services,
  checkServices,
  validResult(job) {
    switch (job.method) {
      case 'reviewFrame':
      case 'decideFrame':
      case 'reviewCut':
        return validAssessment(job)
      case 'storyAudit':
        return plotReport.safeParse(job.output).success
      case 'inspectLead':
        return z
          .strictObject({
            trim: z.int().nonnegative().optional(),
            levels: z.array(z.number().min(0).max(1)).min(1).max(26),
          })
          .safeParse(job.output).success
      case 'evaluateTake':
        return assessment.safeParse(job.output).success
      case 'markFrame':
        return feedback
          .extend({
            shot: id,
            media: asset,
            anchor: anchorSchema.optional(),
            key: asset.optional(),
          })
          .refine(
            (n) =>
              n.render === job.target &&
              (n.anchor
                ? n.anchor.shot === n.shot &&
                  n.anchor.frame === n.frame &&
                  hash(job.output) === job.signature
                : !!job.recipe?.request),
          )
          .safeParse(job.output).success
      case 'produce':
        return validProduction(job.output)
      case 'write':
        return draftSchema.safeParse(job.output).success
      case 'direct':
        return savedReply.safeParse(job.output).success
      default:
        return true
    }
  },
} satisfies StudioPack
