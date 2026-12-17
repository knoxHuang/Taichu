import type { StudioState } from '../../shared/studio.ts'
import {
  previousStates,
  soundImpact,
  checkCut,
  visualInputs,
  voiceInputs,
  timeline,
  type Project,
} from '../../shared/video.ts'

const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)
export function impact(before: Project, next: Project, state: StudioState) {
  const previous = new Map(before.episodes.map((e) => [e.id, e]))
  const priorStates = previousStates(before),
    currentStates = previousStates(next)
  const roles = new Set<string>(),
    sites = new Set<string>()
  let storyChanged = false
  return next.episodes.map((e, i) => {
    const old = previous.get(e.id)
    const prior = new Map(old ? timeline(old).map((row) => [row.shot.id, row]) : [])
    const memo = (p: Project) => p.memory?.continuity.find((x) => x.episode === e.id)
    const rewrite =
      !!old &&
      (old.script !== e.script || differs(old.beats, e.beats) || differs(memo(before), memo(next)))
    const audio = old && soundImpact(old, e, state.assets)
    const output = differs(
      [before.grade, before.fit, before.captions, before.resolution],
      [next.grade, next.fit, next.captions, next.resolution],
    )
    const findings = checkCut(next, e, state.assets, state.jobs)
    const touched = new Set<string>()
    const rows = timeline(e).map(({ shot: s, index, start }) => {
      const base = prior.get(s.id),
        oldShot = base?.shot
      const reasons = new Set<string>()
      const picture = !s.media,
        voice = !!s.line.trim() && !s.voice
      const cast = s.cast.filter((id) => roles.has(id))
      const inputs = (states: typeof priorStates) =>
        [...(states.get(s.id) ?? [])].map(([k, v]) => [k, v.shot, v.state])
      if (differs(inputs(priorStates), inputs(currentStates))) reasons.add('前序道具或状态变化')
      if (storyChanged) reasons.add('前集剧情或揭晓顺序变化')
      if (cast.length)
        reasons.add(
          '前集角色变化 · ' +
            next.cast
              .filter((c) => cast.includes(c.id))
              .map((c) => c.name)
              .join('、'),
        )
      if (s.location && sites.has(s.location)) reasons.add('前集同场景变化')
      if (rewrite) reasons.add('本集剧本或场记变化')
      if (audio?.has(s.id)) reasons.add('声音或字幕区间变化')
      if (output) reasons.add('输出或字幕样式变化')
      if (!oldShot) {
        reasons.add('新镜头')
        touched.add(s.id)
      } else {
        if (visualInputs(before, oldShot) !== visualInputs(next, s) || oldShot.media !== s.media) {
          const detail = /特写|手部|局部/.test(s.framing)
          reasons.add(
            oldShot.media !== s.media
              ? '画面已替换'
              : detail
                ? '局部细节 · 复核可见服饰或道具'
                : '画面依据变化',
          )
          touched.add(s.id)
        }
        if (oldShot.voice !== s.voice || voiceInputs(before, oldShot) !== voiceInputs(next, s))
          reasons.add('对白或声音变化')
        if (base?.start !== start || base?.index !== index || oldShot.frames !== s.frames)
          reasons.add('剪点或位置变化')
        if (differs(oldShot.acceptance, s.acceptance)) reasons.add('验收标准变化')
        if (
          differs(
            [
              oldShot.caption,
              oldShot.captionFrames,
              oldShot.delay,
              oldShot.trim,
              oldShot.fit,
              oldShot.voiceGain,
              oldShot.originalGain,
            ],
            [s.caption, s.captionFrames, s.delay, s.trim, s.fit, s.voiceGain, s.originalGain],
          )
        )
          reasons.add('剪辑、字幕或混音变化')
      }
      for (const f of findings) if (f.id === s.id) reasons.add(f.message)
      const prev = e.shots[index - 1]
      if (prev && touched.has(prev.id)) reasons.add('前一镜发生变化，检查衔接')
      const status = picture || voice ? '补制' : reasons.size ? '复核' : '保留'
      return { s, index, start, picture, voice, status, reasons: [...reasons] }
    })
    const removed = old?.shots.filter((s) => !e.shots.some((x) => s.id === x.id)) ?? []
    for (const s of [...(old?.shots ?? []), ...e.shots]) {
      if (touched.has(s.id) || removed.includes(s)) {
        const after = e.shots.find((row) => row.id === s.id)
        if (
          !after ||
          after.end !== s.end ||
          differs(after.cast, s.cast) ||
          after.location !== s.location
        ) {
          for (const id of s.cast) roles.add(id)
          if (s.location) sites.add(s.location)
        }
      }
    }
    storyChanged ||= rewrite || !!removed.length || before.episodes[i]?.id !== e.id
    return { e, rows, removed, findings }
  })
}
