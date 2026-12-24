import { z } from 'zod'
import { workbench } from './workbench.ts'
import { createHash } from 'node:crypto'
import {
  roleNames,
  propKey,
  voiceOptions,
  places,
  palettes,
  coatColors,
  gestures,
  props,
  aspectOptions,
  duration,
  type Project,
  type Shot,
  type Episode,
  type Draft,
} from '../../../shared/video.ts'
import type { StudioAsset, StudioState } from '../../../shared/studio.ts'

export function fault(text: string): never {
  throw Error('STUDIO:' + text)
}
export const hash = (data: unknown) =>
  createHash('sha256').update(JSON.stringify(data)).digest('hex')
const txt = (n: number) =>
  z
    .string()
    .max(n)
    .refine((s) => !s.includes('\0'))
const title = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\u0000-\u001f]+$/)
export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
export const asset = z.string().regex(/^[0-9a-f]{64}$/)
const frames = z.int().min(1).max(15000)
const offset = z.int().min(0).max(180000)
const gain = z.int().min(0).max(200)
const character = z.strictObject({
  aliases: txt(300).optional(),
  id,
  name: title,
  look: txt(2000),
  reference: asset.optional(),
  voice: z.enum(voiceOptions.map((x) => x[0])),
})
const location = z.strictObject({
  id,
  name: title,
  description: txt(2000),
  reference: asset.optional(),
})
const blocking = z.strictObject({
  place: z.enum(Object.keys(places) as (keyof typeof places)[]).optional(),
  roles: z
    .array(
      z.strictObject({
        actor: id,
        coat: z.enum(Object.keys(coatColors) as (keyof typeof coatColors)[]).optional(),
        gesture: z.enum(Object.keys(gestures) as (keyof typeof gestures)[]),
        prop: z.enum(Object.keys(props) as (keyof typeof props)[]),
      }),
    )
    .max(2),
})
const shot = z.strictObject({
  storyOrder: z.int().min(1).max(999999).optional(),
  blocking: blocking.optional(),
  continuity: z
    .array(
      z.strictObject({
        item: title,
        itemId: id.optional(),
        enter: title,
        leave: title,
        reason: txt(200),
        at: offset.optional(),
      }),
    )
    .max(12)
    .optional(),
  acceptance: z
    .strictObject({ required: txt(350), performance: txt(350), preference: txt(350) })
    .partial()
    .optional(),
  note: z
    .strictObject({
      scene: txt(200),
      costume: txt(300),
      props: txt(300),
      source: z.int().min(0),
      quote: txt(300).optional(),
      referenceVersion: asset.optional(),
    })
    .optional(),
  id,
  title,
  location: id.optional(),
  cast: z.array(id).max(30),
  framing: txt(60),
  movement: txt(120),
  action: txt(2000),
  start: txt(500),
  end: txt(500),
  prompt: txt(2000),
  reference: asset.optional(),
  media: asset.optional(),
  take: id.optional(),
  locked: z.boolean(),
  frames,
  trim: offset,
  originalGain: gain,
  fit: z.enum(['cut', 'hold', 'loop', 'stretch']),
  line: txt(1000),
  speaker: id.optional(),
  voice: asset.optional(),
  recording: id.optional(),
  voiceGain: gain,
  delay: offset,
  caption: txt(1000).optional(),
  captionFrames: frames.optional(),
  rate: z.int().min(80).max(280),
  delivery: txt(300).optional(),
})
const sound = z.strictObject({
  levels: z
    .array(z.strictObject({ shot: id, percent: gain }))
    .max(120)
    .optional(),
  id,
  role: z.enum(['music', 'fx', 'dialogue']),
  asset,
  anchor: id.optional(),
  offset,
  trim: offset,
  frames,
  gain,
  loop: z.boolean(),
  fade: offset,
})
export const episodeSchema = z.strictObject({
  beats: z.array(title).max(40).optional(),
  id,
  name: title,
  script: txt(30000),
  shots: z.array(shot).max(120),
  sounds: z.array(sound).max(64),
})
export const schema = z.strictObject({
  format: z.literal(1),
  workbench: workbench.optional(),
  palette: z.enum(Object.keys(palettes) as (keyof typeof palettes)[]).optional(),
  memory: z
    .strictObject({
      chapters: z.array(z.strictObject({ name: txt(160), text: txt(30000) })).max(200),
      identities: z
        .array(z.strictObject({ name: title, aliases: txt(300), description: txt(500) }))
        .max(64),
      continuity: z
        .array(
          z.strictObject({
            episode: id,
            chapters: z.array(z.int().positive()).max(200),
            time: txt(300),
            revealed: txt(500),
            state: txt(500),
          }),
        )
        .max(40),
    })
    .optional(),
  aspect: z.enum(aspectOptions).optional(),
  resolution: z.union([z.literal(720), z.literal(1080)]).optional(),
  grade: z.enum(['original', 'cool', 'warm']).optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  name: title,
  idea: txt(8000),
  style: txt(2000),
  cast: z.array(character).max(64),
  locations: z.array(location).max(64),
  episodes: z.array(episodeSchema).min(1).max(40),
  captions: z.strictObject({
    size: z.int().min(28).max(72),
    bottom: z.int().min(5).max(38),
    color: z.enum(['white', 'yellow']),
    enabled: z.boolean(),
    burn: z.boolean().optional(),
  }),
  budget: z.strictObject({
    limit: z.literal(0),
    shotLimit: z.literal(0),
    batch: z.int().min(1).max(8),
  }),
})
export function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    fault('参数不符合约定，检查 ' + (issue?.path.join('.') || '输入字段') + '。')
  }
  return parsed.data
}
export function parseProject(raw: unknown, assets: StudioAsset[]): Project {
  const p = parse(schema, raw)
  const used = new Set<string>()
  const unique = (key: string) => {
    if (used.has(key)) fault('对象标识重复。')
    used.add(key)
  }
  const files = new Map(assets.map((a) => [a.id, a]))
  const check = (key: string | undefined, ...kinds: string[]) => {
    if (key !== undefined && !kinds.includes(files.get(key)?.kind ?? ''))
      fault('媒体引用不存在或类型错误。')
  }
  for (const c of [...p.cast, ...p.locations]) {
    unique(c.id)
    check(c.reference, 'image')
  }
  const aliases = new Set(p.cast.map((c) => c.name))
  for (const c of p.cast) {
    for (const alias of roleNames(c).slice(1)) {
      if (aliases.has(alias) || alias.length > 120)
        fault('别名与角色名或另一别名冲突，或超过 120 字。')
      aliases.add(alias)
    }
  }
  const objects = new Map<string, string>()
  for (const e of p.episodes) {
    unique(e.id)
    if (duration(e) > 15000) fault('每集最长 10 分钟。')
    for (const s of e.shots) {
      unique(s.id)
      if (s.continuity?.some((x) => x.at !== undefined && x.at >= s.frames))
        fault('状态变化帧超出当前镜头。')
      if (s.continuity && new Set(s.continuity.map(propKey)).size !== s.continuity.length)
        fault('同一镜头不能重复登记同一件道具或状态。')

      for (const x of s.continuity ?? []) {
        if (!x.itemId) continue
        if (objects.has(x.itemId) && objects.get(x.itemId) !== x.item)
          fault('同一件道具的名称不一致。请核对或选择独立道具。')
        objects.set(x.itemId, x.item)
      }
      if (s.blocking) {
        const roles = s.blocking.roles
        if (
          !s.cast.length ||
          s.cast.length > 2 ||
          new Set(roles.map((a) => a.actor)).size !== roles.length ||
          roles.some((a) => !s.cast.includes(a.actor))
        )
          fault('绘本调度需要一至两名出镜角色，角色不能重复。')
        for (const a of roles) {
          if (
            (['read', 'open'].includes(a.gesture) && a.prop !== 'letter') ||
            (a.gesture === 'wave' && a.prop !== 'none') ||
            (['hold', 'offer', 'receive'].includes(a.gesture) && a.prop === 'none')
          )
            fault('请核对人物动作与道具。挥手需空手，拆信或阅读需要信件。')
        }
      }
      if (s.note?.source) {
        const source = p.memory?.chapters[s.note.source - 1]
        if (
          !source ||
          !p.memory?.continuity.some(
            (l) => l.episode === e.id && l.chapters.includes(s.note!.source),
          ) ||
          (s.note.quote && !source.text.includes(s.note.quote))
        )
          fault('镜头的原文出处无效。')
      }
      if (s.location && !p.locations.some((l) => l.id === s.location))
        fault('镜头引用的场景不存在。')
      for (const key of [...s.cast, s.speaker])
        if (key && !p.cast.some((c) => c.id === key)) fault('镜头引用的角色不存在。')
      check(s.media, 'video', 'image')
      check(s.reference, 'image')
      check(s.voice, 'audio')
    }
    for (const a of e.sounds) {
      unique(a.id)
      const covered = new Set<string>()
      for (const level of a.levels ?? []) {
        if (covered.has(level.shot) || !e.shots.some((s) => s.id === level.shot))
          fault('音量区间对应的镜头重复或已删除。')
        covered.add(level.shot)
      }
      check(a.asset, 'audio')
      if (a.anchor && !e.shots.some((s) => s.id === a.anchor))
        fault('音轨的锚点已删除，请先移除或移动音轨。')
    }
  }
  const memories = p.memory?.continuity ?? []
  if (new Set(memories.map((c) => c.episode)).size !== memories.length)
    fault('同一集不能登记多份分集记忆。')
  for (const row of memories) {
    if (
      !p.episodes.some((e) => e.id === row.episode) ||
      row.chapters.some((n) => n > p.memory!.chapters.length)
    )
      fault('原文章节或剧集引用已失效。')
  }
  return p
}
export function selected(
  state: StudioState,
  episodeId: string,
  shotId?: string,
): { project: Project; episode: Episode; shot: Shot } {
  if (!state.project) fault('请先保存短剧。')
  const p = state.project as Project
  const e = p.episodes.find((x) => x.id === episodeId)
  if (!e) fault('未找到目标剧集。')
  const s = e.shots.find((x) => x.id === shotId)
  if (shotId && !s) fault('镜头已删除。')
  return { project: p, episode: e, shot: s! }
}
export const draftSchema: z.ZodType<Draft> = z.strictObject({
  name: title,
  script: txt(20000),
  shots: z
    .array(
      z.strictObject({
        title,
        framing: txt(60),
        movement: txt(120),
        action: txt(2000),
        line: txt(1000),
        speaker: txt(80),
        seconds: z.number().min(0.04).max(600),
      }),
    )
    .min(1)
    .max(30),
})
