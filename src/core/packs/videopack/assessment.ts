import { z } from 'zod'
import type { StudioPlan } from '../../pack.ts'
import type { StudioJob, StudioState } from '../../../shared/studio.ts'
import {
  previousStates,
  renderReview,
  frameAnchor,
  frameThreads,
  shotCriteria,
  visualInputs,
  voiceInputs,
  type Episode,
  type Project,
} from '../../../shared/video.ts'
import { asset, fault, hash, id, parse, selected } from './model.ts'
import { criteriaHash } from './preproduction.ts'

// A render can still play when its requirements or referenced settings have changed.
// Do not change the existing grouping key for historical comparisons.
export function reviewRequirements(p: Project, e: Episode, prior = previousStates(p)) {
  const shots = e.shots.map((s) =>
    hash([
      s.id,
      shotCriteria(p, s),
      visualInputs(p, s),
      voiceInputs(p, s),
      // Legacy names are advisory. Never invalidate an existing approval
      // by inferring an identity the author has not confirmed.
      ...[...(prior.get(s.id) ?? [])]
        .filter(([k]) => k.startsWith('id:'))
        .map(([k, v]) => [k, v.shot, v.state]),
    ]),
  )
  return { shots, key: hash(['review-v1', e.id, criteriaHash(p, e.id), shots]) }
}

export function reviewKeys(project: unknown) {
  const p = project as Project
  const keys: Record<string, string> = Object.create(null)
  const prior = previousStates(p)
  for (const e of p.episodes) {
    const { shots, key } = reviewRequirements(p, e, prior)
    keys[e.id] = key
    e.shots.forEach((s, i) => (keys[s.id] = shots[i]))
  }
  return keys
}

const target = z.strictObject({ episode: id, render: id })
const proof = target.extend({
  format: z.literal(1),
  key: asset,
  media: asset,
  sidecar: asset.optional(),
  picture: asset,
})
const cut = target.extend({ previous: id.nullable(), reason: z.string().trim().min(1).max(500) })
const cutProof = proof.extend({
  previous: id.nullable(),
  reason: cut.shape.reason,
  shots: z.array(asset).max(120).optional(),
})

export const anchorSchema = z.strictObject({
  shot: id,
  frame: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  source: asset.optional(),
  trim: z.int().nonnegative(),
  length: z.int().positive(),
  fit: z.enum(['cut', 'stretch', 'loop', 'hold']),
})
const frame = cut.extend({
  note: id,
  decision: id.nullable(),
  frame: anchorSchema.shape.frame,
  relocate: z.boolean(),
})
const frameProof = cutProof.extend({
  note: id,
  decision: id.nullable(),
  anchor: anchorSchema,
  relocate: z.boolean(),
})
const decide = cut.extend({
  note: id,
  evidence: id,
  verdict: z.enum(['关闭', '退回', '例外']),
})
const decisionProof = cutProof.extend({
  note: id,
  evidence: id,
  verdict: decide.shape.verdict,
})

export function validAssessment(job: StudioJob) {
  const schema =
    job.method === 'reviewCut'
      ? cutProof
      : job.method === 'reviewFrame'
        ? frameProof
        : decisionProof
  const result = schema.safeParse(job.output)
  return (
    result.success &&
    hash(job.output) === job.signature &&
    ('note' in result.data ? result.data.note : result.data.render) === job.target
  )
}

export function assessmentPlan(method: string, args: unknown, state: StudioState): StudioPlan {
  const q =
    method === 'reviewCut'
      ? { kind: 'cut' as const, ...parse(cut, args) }
      : method === 'reviewFrame'
        ? { kind: 'frame' as const, ...parse(frame, args) }
        : { kind: 'decision' as const, ...parse(decide, args) }
  const { episode: e } = selected(state, q.episode)
  const render = state.jobs.find((j) => j.id === q.render)
  if (!render?.media || !renderReview(state, e, render).eligible)
    fault('只能复审当前工程、规格相符的成片。')
  const key = state.reviewKeys?.[e.id]
  const picture = (render.output as { pictureKey?: string })?.pictureKey
  if (!key || !picture) fault('缺少验收依据，请重新合成。')
  const target = 'note' in q ? q.note : render.id
  const latest = state.jobs.find((j) => j.method === method && j.target === target)
  if ((latest?.id ?? null) !== q.previous) fault('已有新决定，请刷新后重新核对。')
  const binding = { format: 1, key, picture, media: render.media, sidecar: render.sidecar }
  let output: unknown
  let label = '整集人工复审'
  if (q.kind !== 'cut') {
    const item = frameThreads(state, e, render).find((x) => x.id === q.note)
    if (!item) fault('未找到本集的待改意见。')
    if (q.kind === 'frame') {
      const anchor = frameAnchor(e, q.frame)
      if (!anchor || (!q.relocate && item.frame !== q.frame))
        fault('画面或剪点变化，请在当前回放明确重新定位。')
      if (q.decision !== (item.decision?.id ?? null)) fault('原意见已有新决定。')
      const { kind: _kind, frame: _frame, ...rest } = q
      output = parse(frameProof, { ...rest, ...binding, anchor })
      label = '逐帧人工复审'
    } else {
      if (!item.current || item.proof?.id !== q.evidence || item.evidence?.decision !== q.previous)
        fault('复审依据已变化或已使用，请重新看片。')
      const { kind: _kind, ...rest } = q
      output = parse(decisionProof, { ...rest, ...binding })
      label = '逐帧决定 · ' + q.verdict
    }
  } else {
    const { kind: _kind, ...rest } = q
    output = parse(cutProof, {
      ...rest,
      ...binding,
      shots: e.shots.map((s) => state.reviewKeys?.[s.id]),
    })
  }
  return {
    append: {
      label,
      target,
      output,
      sources: [render.media, ...(render.sidecar ? [render.sidecar] : [])],
    },
  }
}
