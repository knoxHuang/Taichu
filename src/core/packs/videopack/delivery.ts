import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { StudioPack } from '../../pack.ts'
import {
  cues,
  deliveryVersion,
  dimensions,
  duration,
  frameThreads,
  renderBasis,
  renderReview,
  timeline,
  type Project,
} from '../../../shared/video.ts'
import { fault, hash, id, parse } from './model.ts'
import { pictureSignature, subtitleText } from './render.ts'

const picks = z
  .array(z.strictObject({ episode: id, render: id, subtitles: z.boolean() }))
  .min(1)
  .max(40)

export const delivery: NonNullable<StudioPack['delivery']> = (input, state, version) => {
  const selection = parse(picks, input)
  const current = state.project as Project | undefined
  if (!current || new Set(selection.map((x) => x.episode)).size !== selection.length)
    fault('请为每集选择一版成片。')
  const versions = new Map<number, Project>()
  return selection.map((pick) => {
    const index = current.episodes.findIndex((e) => e.id === pick.episode)
    const job = state.jobs.find((j) => j.id === pick.render)
    const source = job && deliveryVersion(state, pick.episode, job)
    if (index < 0 || !source || !job?.media) fault('请选择本集独立合成或已采用的成片。')
    if (!versions.has(source)) versions.set(source, version(source) as Project)
    const p = versions.get(source)!
    const e = p.episodes.find((e) => e.id === pick.episode)
    const req = job.recipe?.request
    if (
      !e ||
      !req ||
      req.episode !== pick.episode ||
      req.basis !== renderBasis(p, e) ||
      (req.fit !== 'cover' && req.fit !== 'contain') ||
      typeof req.burn !== 'boolean'
    )
      fault('成片与来源版本不符，请重新合成。')
    const frames = duration(e)
    const { width, height } = dimensions(p.aspect, p.resolution)
    const captions = cues(e, state.assets)
    if (captions.some((c) => c.start < 0 || c.start >= c.end || c.end > frames))
      fault('字幕时段超出成片范围。')
    const burn = p.captions.enabled && req.burn && captions.length > 0
    const key = pictureSignature(p, timeline(e), width, height, req.fit, burn ? captions : null)
    const info = job.output as
      | { frames: number; burned: boolean; pictureKey: string; pair?: string; captions: number }
      | undefined
    const film = state.assets.find((a) => a.id === job.media)
    if (
      !info ||
      info.frames !== frames ||
      info.pictureKey !== key ||
      info.burned !== burn ||
      info.captions !== captions.length ||
      !film ||
      film.internal ||
      film.kind !== 'video' ||
      film.ext !== 'mp4' ||
      film.frames !== frames ||
      film.width !== width ||
      film.height !== height ||
      (info.pair !== undefined && info.pair !== hash([job.id, e.id, job.media, job.sidecar, key]))
    )
      fault('成片规格或文件配对不符。')
    const expected =
      p.captions.enabled && captions.length
        ? createHash('sha256').update(subtitleText(captions)).digest('hex')
        : undefined
    if (
      expected !== job.sidecar ||
      (pick.subtitles && !expected) ||
      (expected &&
        !state.assets.some(
          (a) => a.id === expected && !a.internal && a.kind === 'subtitle' && a.ext === 'srt',
        ))
    )
      fault('字幕与选定版本的内容或时段不符。')
    const ep = current.episodes[index]
    const review = renderReview(state, ep, job)
    const pending = frameThreads(state, ep, job).filter((n) => !n.closed)
    const label = String(index + 1).padStart(2, '0') + ' · ' + ep.name + ' · V' + source
    const safe = Array.from(ep.name.replace(/[\\/:*?"<>|]/g, '_'))
      .slice(0, 36)
      .join('')
    const stem =
      String(index + 1).padStart(2, '0') + '-' + safe + '-V' + source + '-' + job.id.slice(0, 8)
    return {
      selection: pick,
      label,
      detail: [
        burn ? '内嵌字幕' : '无内嵌字幕',
        pick.subtitles ? '附 SRT' : '仅 MP4',
        review.eligible ? review.label : '按历史版本或其他规格另存',
        '待改意见 ' + pending.length + ' 条',
      ].join(' · '),
      evidence: {
        version: source,
        media: job.media,
        sidecar: expected,
        picture: key,
        burned: burn,
        cues: expected ? captions.map((c) => [c.start, c.end]) : [],
        pending: pending.map((n) => n.id),
      },
      files: [
        { id: film.sha, name: stem + '.mp4' },
        ...(pick.subtitles && expected ? [{ id: expected, name: stem + '.srt' }] : []),
      ],
    }
  })
}
