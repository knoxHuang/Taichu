import { z } from 'zod'
import type { StudioState } from '../../../shared/studio.ts'
import { timeline, type Episode, type Project } from '../../../shared/video.ts'
import { asset, id, episodeSchema } from './model.ts'
import { stageFor, type Scene } from './performance.ts'
import { performers, type auditRecord } from './review.ts'
import { selection, type Brief } from './decisions.ts'
type Audit = z.infer<typeof auditRecord>
type Sample = NonNullable<Audit['samples']>[number]
export const safeguard = z.strictObject({
  episode: episodeSchema,
  shot: id,
  media: asset,
  sidecar: asset.optional(),
  kind: z.enum(['trim', 'mix', 'actor', 'picture', 'repeat']),
})
type Action = {
  kind: 'trim' | 'mix' | 'actor'
  shot: number
  reason: string
  replacement: Episode
  scene?: Scene
}

function exchange(p: Project, e: Episode, sample: Sample, state: StudioState) {
  const s = e.shots[sample.shot - 1],
    detail = sample.detail
  if (
    !detail ||
    detail.visible !== 'clear' ||
    detail.count !== 2 ||
    s.cast.length !== 2 ||
    sample.incomplete ||
    sample.verdict !== '缺失'
  )
    return
  const source = stageFor(s, state.jobs)
  if (
    !source ||
    source.actors.length !== 2 ||
    source.boat ||
    new Set(source.actors.map((x) => x.coat)).size !== 2
  )
    return
  const actors = performers(p, s, sample.criteria?.required ?? s.action, state.jobs).filter(
    (a) => a.gesture === 'wave',
  )
  if (actors.length !== 1 || !actors[0].coat) return
  const scene = structuredClone(source)
  const target = scene.actors.find((a) => a.name === actors[0].name)
  const other = scene.actors.find((a) => a !== target)
  if (
    !target ||
    !other ||
    target.prop !== 'none' ||
    other.prop !== 'none' ||
    !['look', 'hold'].includes(target.gesture) ||
    other.gesture !== 'wave'
  )
    return
  if (!sample.checks?.some((x) => x.goal === target.name + ' · 挥手' && x.verdict === '缺失'))
    return
  const fixed = s.blocking?.roles.find((a) => a.actor === other.roleId)
  if (fixed && fixed.gesture !== 'look') return
  const seen = (coat: string) => detail.people.find((a) => a.coat === coat)
  if (seen(target.coat)?.raised !== 'no' || seen(other.coat)?.raised !== 'yes') return
  target.gesture = 'wave'
  other.gesture = 'look'
  return {
    scene,
    reason: '由' + target.name + '挥手，' + other.name + '改为看向。保留站位、服装和道具。',
  }
}

export function repairByEvidence(
  p: Project,
  e: Episode,
  audit: Audit,
  q: Brief,
  state: StudioState,
): Action | undefined {
  if (!q.extended || !q.rework || q.review !== 'local' || !audit.samples) return
  const rows = timeline(e)
  const allowed = selection(e, q).filter((row) => !row.shot.locked)
  // Prioritize measured local edits over regeneration. The system may change one
  // approved shot only, even when the report contains several independent issues.
  for (const kind of ['trim', 'mix', 'actor'] as const) {
    for (const { shot: s, index, start, end } of allowed) {
      const x = audit.samples[index]
      if (!x || x.shot !== index + 1) continue
      const copy = structuredClone(e)
      const patch = copy.shots[index]
      if (kind === 'trim' && x.lead !== undefined) {
        const f = state.assets.find((a) => a.id === s.media)
        if (
          !f?.frames ||
          f.origin !== '本机导入' ||
          f.kind !== 'video' ||
          (f.hasAudio && s.originalGain > 0) ||
          s.fit !== 'cut' ||
          x.lead <= s.trim ||
          x.lead + s.frames > f.frames
        )
          continue
        patch.trim = x.lead
        return {
          kind,
          shot: x.shot,
          replacement: copy,
          reason: '仅推进入点 ' + (x.lead - s.trim) + ' 帧，保留镜长及原件。',
        }
      }
      if (
        kind === 'mix' &&
        x.mix &&
        ['偏低', '掩蔽'].includes(x.mix.result) &&
        s.voice &&
        s.voiceGain > 0
      ) {
        const frames = state.assets.find((a) => a.id === s.voice)?.frames
        if (!frames || s.delay + frames > s.frames) continue
        const changes: string[] = []
        if (x.mix.result === '掩蔽')
          for (const track of copy.sounds) {
            if (!['music', 'fx'].includes(track.role) || !track.gain) continue
            const a = (rows.find((r) => r.shot.id === track.anchor)?.start ?? 0) + track.offset
            if (a >= end || a + track.frames <= start + s.delay || a >= start + s.delay + frames)
              continue
            const gain = track.levels?.find((l) => l.shot === s.id)?.percent ?? 100
            if (gain < 2) continue
            const percent = Math.max(1, Math.round(gain * 0.35))
            track.levels = [
              ...(track.levels ?? []).filter((l) => l.shot !== s.id),
              { shot: s.id, percent },
            ]
            changes.push((track.role === 'music' ? '配乐' : '音效') + gain + '% → ' + percent + '%')
          }
        if ((x.mix.result === '偏低' || !changes.length) && s.voiceGain < 160) {
          patch.voiceGain = Math.min(
            160,
            Math.max(
              s.voiceGain + 1,
              Math.round(s.voiceGain * Math.min(4, 10 ** ((-27 - (x.mix.voice ?? -38)) / 20))),
            ),
          )
          changes.push('对白 ' + s.voiceGain + '% → ' + patch.voiceGain + '%')
        }
        if (changes.length)
          return {
            kind,
            shot: x.shot,
            replacement: copy,
            reason: changes.join('、') + '，其他镜头音量不变。',
          }
      }
      if (kind === 'actor' && q.picture === 'local') {
        const fix = exchange(p, e, x, state)
        if (!fix) continue
        delete patch.media
        delete patch.take
        delete patch.reference
        if (patch.note) delete patch.note.referenceVersion
        return { kind, shot: x.shot, replacement: copy, ...fix }
      }
    }
  }
}

export function verifiedRepair(guard: z.infer<typeof safeguard>, before: Audit, after: Audit) {
  const i = guard.episode.shots.findIndex((s) => s.id === guard.shot)
  const old = before.samples?.[i],
    now = after.samples?.[i]
  if (
    i < 0 ||
    before.media === after.media ||
    before.episode !== after.episode ||
    after.episode !== guard.episode.id ||
    !now ||
    !old
  )
    return false
  const introduced = after.problems.some(
    (x) => !before.problems.some((y) => x.shot === y.shot && x.kind === y.kind),
  )
  if (introduced) return false
  if (guard.kind === 'trim') return old.lead !== undefined && now.lead === undefined
  if (guard.kind === 'mix') {
    const key = old.mix?.result === '掩蔽' ? 'margin' : 'voice'
    const a = old.mix?.[key],
      b = now.mix?.[key]
    return a !== undefined && b !== undefined && b - a >= 3 && now.mix?.result === '可辨'
  }
  if (guard.kind === 'repeat')
    return !now.dialogue && !now.subtitle && !after.problems.some((x) => x.kind === 'repeat')
  const missing = old.checks?.filter((x) => x.verdict === '缺失') ?? []
  return (
    now.verdict === '符合' &&
    missing.length > 0 &&
    missing.every((x) => now.checks?.some((y) => x.goal === y.goal && y.verdict === '符合'))
  )
}
