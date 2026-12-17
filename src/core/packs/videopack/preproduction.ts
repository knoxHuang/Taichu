import { z } from 'zod'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  coatColors,
  palettes,
  places,
  duration,
  shotCriteria,
  type Project,
} from '../../../shared/video.ts'
import type { StudioState } from '../../../shared/studio.ts'
import type { StudioTask } from '../../pack.ts'
import { id, hash, parse, selected, fault } from './model.ts'
import { perform, applyBlocking, staging, type Scene } from './performance.ts'
import { ingest, output, run, source } from './media.ts'

const board = z.strictObject({
  target: id,
  kind: z.enum(['cast', 'location', 'shot']),
  episode: id,
  palette: z.enum(Object.keys(palettes) as (keyof typeof palettes)[]),
  place: z.enum(Object.keys(places) as (keyof typeof places)[]),
  coat: z.enum(Object.keys(coatColors) as (keyof typeof coatColors)[]),
  hair: z.enum(['short', 'bob', 'long', 'tied']),
  light: z.enum(['morning', 'dusk', 'night', 'rain']),
})
// The sample uses the same bounded scene vocabulary as the local renderer.
export function sampleBoard(state: StudioState, args: unknown): StudioTask {
  const q = parse(board, args)
  const { project: p, shot: s } = selected(
    state,
    q.episode,
    q.kind === 'shot' ? q.target : undefined,
  )
  const role = p.cast.find((c) => c.id === q.target)
  const loc = p.locations.find((l) => l.id === q.target)
  if ((q.kind === 'cast' && !role) || (q.kind === 'location' && !loc) || s?.locked)
    fault('所选设定不存在或镜头已锁定。')
  const people = s ? s.cast.map((id) => p.cast.find((c) => c.id === id)!) : role ? [role] : []
  if (people.length > 2) fault('本机绘本样张最多支持两人。')
  const actors = people.map((c, i) => ({
    name: c.name,
    roleId: c.id,
    coat: i ? (q.coat === 'blue' ? 'red' : 'blue') : q.coat,
    hair: q.hair,
    gesture: 'look' as const,
    prop: 'none' as const,
  }))
  const initial: Scene = { place: q.place, light: q.light, boat: false, actors }
  const scene = s ? applyBlocking(p, s, initial) : initial
  if (scene.actors.length) parse(staging, scene)
  const name = (role?.name ?? loc?.name ?? s?.title) + ' · ' + palettes[q.palette]
  return {
    target: q.target,
    label: '样张 · ' + name,
    provider: '本机绘本',
    signature: hash([state.revision, q, scene]),
    recipe: { request: { ...q, model: 'scene-v6', seed: 531 } },
    async run(io) {
      io.recheck()
      const canvas = perform(
        { ...p, palette: q.palette },
        scene,
        0,
        s?.frames ?? 1,
        531,
        s?.continuity,
      )
      const file = output(io, 'board.png')
      writeFileSync(file, canvas.toBuffer('image/png'), { flag: 'wx' })
      return {
        ...(await ingest(io, file, name + '.png', '本机绘本样张', true)),
        output: scene,
        detail: '样张待比较，尚未绑定。',
      }
    },
  }
}

const verdict = z.strictObject({
  job: id,
  choice: z.enum(['入围', '退回', '选定']),
  reason: z.string().trim().max(300),
  session: z
    .strictObject({
      mode: z.enum(['手工', '导演辅助']),
      activeMs: z.int().nonnegative().max(86400000),
      waitingMs: z.int().nonnegative().max(86400000),
    })
    .optional(),
})
export const assessment = verdict.extend({
  criteria: z.string().length(64),
  frames: z.int().nonnegative(),
  media: z.string().length(64),
})
export function evaluateTake(state: StudioState, args: unknown): StudioTask {
  const q = parse(verdict, args)
  const job = state.jobs.find((j) => j.id === q.job && j.phase === 'ready')
  if (
    !job?.media ||
    ![
      'render',
      'generate',
      'recover',
      'joinTake',
      'sampleBoard',
      'animate',
      'remoteVideo',
    ].includes(job.method)
  )
    fault('只能评选已完成的作品或候选。')
  if (q.choice === '退回' && !q.reason) fault('请写明退回原因。')
  const p = state.project as Project
  const e = p?.episodes.find((ep) => ep.id === job.target)
  if (!p) fault('请先保存工程。')
  if (
    q.session &&
    (job.method !== 'render' ||
      !e ||
      job.recipe?.request?.draft !== false ||
      !job.recipe?.request?.criteria)
  )
    fault('该版本没有可比的成片验收依据。')
  const criteria = e && job.recipe?.request?.criteria
  const result = parse(assessment, {
    ...q,
    media: job.media,
    frames: e ? Number((job.output as { frames?: number })?.frames ?? duration(e)) : 0,
    criteria: criteria || hash([job.target, job.signature]),
  })
  return {
    target: q.job,
    label: '选片 · ' + q.choice,
    signature: hash(result),
    provider: 'local',
    recipe: { brief: q.reason },
    run: async (io) => {
      await io.source(result.media)
      if (job.sidecar) await io.source(job.sidecar)
      io.recheck()
      return { output: result, detail: '已记录选片意见，不会自动替换工程。' }
    },
  }
}
export function criteriaHash(p: Project, episode: string) {
  const e = p.episodes.find((e) => e.id === episode)!
  return hash([
    p.idea,
    e.name,
    duration(e),
    e.beats ?? [],
    e.shots.map((s) => [s.frames, shotCriteria(p, s)]),
  ])
}

// Only suggest a trim after a visible transition and with enough material
// to preserve the original shot duration. This analysis never edits the cut.
export function inspectLead(state: StudioState, args: unknown, slot = 0): StudioTask {
  const q = parse(z.strictObject({ episode: id, shot: id }), args)
  const { shot: s } = selected(state, q.episode, q.shot)
  const file = state.assets.find((a) => a.id === s.media && a.kind === 'video')
  if (!file?.frames || s.trim >= file.frames || s.fit !== 'cut') fault('请先选择原速裁切的视频。')
  const remaining = file.frames - s.trim
  return {
    target: s.id,
    provider: 'FFmpeg',
    label: '核对开场 · ' + s.title,
    signature: hash([state.revision, s.id, s.media, s.trim, s.frames]),
    recipe: { request: q },
    async run(io) {
      const path = output(io, 'lead-' + slot + '.gray')
      const count = Math.min(26, s.frames, remaining)
      await run(io, 'ffmpeg', [
        '-xerror',
        ...source(await io.source(file.id)),
        '-an',
        '-vf',
        'fps=25,trim=start_frame=' + s.trim + ',scale=96:54:flags=area,format=gray',
        '-frames:v',
        String(count),
        '-f',
        'rawvideo',
        path,
      ])
      const data = readFileSync(path)
      const pixels = 96 * 54
      if (data.length !== count * pixels) fault('开场取样帧不完整。')
      const levels = Array.from(
        { length: count },
        (_, i) =>
          data.subarray(i * pixels, (i + 1) * pixels).reduce((n, x) => n + Number(x < 16), 0) /
          pixels,
      )
      let n = 0
      while (n < count && levels[n] > 0.98) n++
      const transition = n > 0 && n < count && levels[n] < 0.75
      const available = remaining >= s.frames + n
      const trim = transition && available ? s.trim + n : undefined
      return {
        output: { trim, levels },
        detail: transition
          ? '开头 ' +
            n +
            ' 帧接近全黑。' +
            (available ? '可推进入点，镜长不变。' : '尾部余量不足，请手工调整。')
          : '没有明确的开场黑帧过渡，保留原入点。',
      }
    },
  }
}
