import { z } from 'zod'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { source, encodeVideo, run, probe, ingest, output } from './media.ts'
import { localVision } from './review.ts'
import { activeJob, type StudioInput, type StudioState } from '../../../shared/studio.ts'
import {
  direction,
  referenceImage,
  generationInputs,
  sourceChanged,
  wanFrames,
  dimensions,
  wanSizes,
} from '../../../shared/video.ts'
import type { StudioPlan } from '../../pack.ts'
import { asset, fault, hash, id, parse, selected } from './model.ts'
import { runWan, service, parameters } from './wan.ts'

const options = z.strictObject({
  episode: id,
  shot: id,
  reference: z.enum(['shot', 'cast', 'location', 'none']),
  seed: z.int().min(0).max(4294967295),
  width: z.int().refine((v) => wanSizes.some((w) => w === v)),
  steps: z.int().min(8).max(50),
  length: z
    .int()
    .min(17)
    .max(121)
    .refine((n) => n % 4 === 1)
    .optional(),
})
export function services() {
  const model = localVision()
  return {
    review: model ? model.replace('-Instruct-4bit', '') + ' + Qwen3-ASR' : '',
    generation: service() ? 'Wan 2.2 TI2V · 5B' : '',
  }
}
export const checkServices: NonNullable<import('../../pack.ts').StudioPack['checkServices']> = async (checkLocalVideo) => {
  const generationStatus = await checkLocalVideo()
  return { generationStatus, generation: generationStatus === 'ready' ? services().generation : '' }
}

// An independent continuation must start at the actual end of the current silent source.
export function continuation(call: StudioInput, state: StudioState): StudioPlan {
  const input = parse(z.strictObject({ episode: id, shot: id, candidate: id }), call.args)
  const { project: p, shot } = selected(state, input.episode, input.shot)
  const a = state.assets.find((a) => a.id === shot.media && a.kind === 'video')
  const job = state.jobs.find(
    (j) =>
      j.id === input.candidate &&
      j.target === shot.id &&
      j.phase === 'ready' &&
      ['generate', 'recover'].includes(j.method),
  )
  const b = state.assets.find((a) => a.id === job?.media && a.kind === 'video')
  if (
    !a ||
    !b ||
    !job ||
    shot.locked ||
    a.id === b.id ||
    a.hasAudio ||
    b.hasAudio ||
    shot.trim ||
    shot.fit !== 'cut' ||
    a.width !== b.width ||
    a.height !== b.height
  )
    fault('续接需要同尺寸的两段独立无声原速视频，镜头不能裁头或锁定。')
  const ref = parse(asset, job.recipe?.request?.image)
  if (sourceChanged(p, shot, job) || ref !== shot.reference) fault('请先核对续拍依据的尾帧。')
  const request = {
    first: a.id,
    next: b.id,
    reference: 'shot',
    candidate: job.id,
    image: ref,
    frames: shot.frames,
  }
  return {
    task: {
      label: '尾帧续接 · ' + shot.title,
      provider: 'FFmpeg',
      target: shot.id,
      signature: hash(request),
      recipe: { request, inputs: generationInputs(p, shot, 'shot') },
      async run(io) {
        const first = await io.source(a.id),
          next = await io.source(b.id)
        const left = await probe(io, first, true),
          right = await probe(io, next, true)
        const n = Number(left.video?.nb_read_frames),
          m = Number(right.video?.nb_read_frames)
        if (
          left.video?.avg_frame_rate !== '24/1' ||
          right.video?.avg_frame_rate !== '24/1' ||
          !Number.isSafeInteger(n) ||
          !Number.isSafeInteger(m) ||
          n < 2 ||
          m < 2 ||
          n + m > 500
        )
          fault('仅支持短镜头的 24 fps 续接。')
        const frame = output(io, 'last.png')
        await run(io, 'ffmpeg', [
          ...source(first),
          '-vf',
          'select=eq(n\\,' + (n - 1) + ')',
          '-frames:v',
          '1',
          frame,
        ])
        if (createHash('sha256').update(readFileSync(frame)).digest('hex') !== ref)
          fault('续拍首帧与原片尾帧不符，未拼接。')
        const file = output(io, 'joined.mp4')
        await run(io, 'ffmpeg', [
          '-xerror',
          ...source(first),
          ...source(next),
          '-an',
          '-filter_complex',
          '[0:v]setpts=PTS-STARTPTS[a];[1:v]trim=start_frame=1,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0,fps=24[v]',
          '-map',
          '[v]',
          ...encodeVideo,
          file,
        ])
        const joined = await probe(io, file, true)
        if (Number(joined.video?.nb_read_frames) !== n + m - 1) fault('续接帧数不符，未保留。')
        return {
          ...(await ingest(io, file, '续接 · ' + shot.title + '.mp4', '尾帧续接', true)),
          output: { n, m, joined: n + m - 1 },
        }
      },
    },
  }
}

export function generation(call: StudioInput, state: StudioState): StudioPlan {
  const port = service()
  if (!port) fault('请先启动离线 ComfyUI 并配置本机端口。')
  if (call.method === 'recover') {
    const { job } = parse(z.strictObject({ job: id }), call.args)
    const source = state.jobs.find((j) => j.id === job)
    if (
      !source ||
      source.method !== 'generate' ||
      source.phase !== 'unknown' ||
      source.external !== source.id ||
      !z.uuid().safeParse(source.id).success
    )
      fault('没有可核对的原任务。')
    if (state.jobs.some((j) => j.retryOf === source.id && (j.phase === 'ready' || activeJob(j))))
      fault('此任务正在核对或已取回。')
    const request = parse(parameters, source.recipe?.request)
    return {
      task: {
        label: '核对 · ' + source.label,
        provider: 'Wan',
        retryOf: source.id,
        matches: () => true,
        target: source.target,
        signature: hash(['recover', source.id]),
        recipe: source.recipe,
        run: (io) => runWan(io, port, request, source.id),
      },
    }
  }
  const args = parse(options, call.args)
  const { project: p, shot: s } = selected(state, args.episode, args.shot)
  if (s.locked) fault('请先解锁镜头。')
  if (state.jobs.filter((j) => j.method === 'generate' && activeJob(j)).length >= p.budget.batch)
    fault('已达到本机批次上限，请等待现有任务完成。')
  const inputs = generationInputs(p, s, args.reference)
  const image = referenceImage(p, s, args.reference)
  if (args.reference !== 'none' && (!image || !asset.safeParse(image).success))
    fault('所选参考图不可用，请先设置。')
  if (!s.action.trim() && !s.prompt.trim()) fault('请先描述镜头动作或填写提示词。')
  const request = parse(parameters, {
    model: 'Wan2.2-TI2V-5B',
    prompt: direction(p, s),
    reference: args.reference,
    image,
    seed: args.seed,
    ...dimensions(p.aspect, args.width, 32),
    length: args.length ?? wanFrames(s),
    steps: args.steps,
    fps: 24,
    cfg: 5,
    shift: 8,
    sampler: 'uni_pc',
    scheduler: 'simple',
  })
  const signature = hash([s.id, request])
  if (
    state.jobs.some(
      (j) =>
        j.method === 'generate' &&
        j.signature === signature &&
        j.phase === 'unknown' &&
        !state.jobs.some((x) => x.retryOf === j.id && x.phase === 'ready'),
    )
  )
    fault('同一请求结果未知，请先核对原任务。需要新候选时请更换种子。')
  return {
    task: {
      label: '候选 · ' + s.title,
      provider: 'Wan',
      resource: 'local-accelerator',
      target: s.id,
      matches(latest) {
        const current = selected(latest, args.episode, s.id)
        return (
          !current.shot.locked &&
          generationInputs(current.project, current.shot, args.reference) === inputs
        )
      },
      signature,
      recipe: { request, inputs, brief: request.prompt },
      run: (io) => runWan(io, port, request),
    },
  }
}
