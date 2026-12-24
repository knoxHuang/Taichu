import { z } from 'zod'

const key = z.string().min(1).max(160)
const text = z.string().max(100_000)
const frame = z.int().min(0).max(1_500_000)
const length = frame.min(1)
const point = z.strictObject({ x: z.number().finite(), y: z.number().finite() })
const revision = z.string().max(160)
const name = z.string().min(1).max(300)
const percent = z.number().min(0).max(100)
const ratio = z.enum(['9:16', '16:9', '1:1'])
const line = z.strictObject({ id: key, role: key, text })
const cue = z.strictObject({
  id: key, role: key, line: text, caption: text, start: frame, length,
  take: z.enum(['', '试音占位', '录音 B 占位']), gain: percent, origin: key.optional(),
})
const block = z.strictObject({
  id: key, name, text, rev: revision, lines: z.array(line).max(500),
  applied: z.array(key).max(500).optional(), draft: z.boolean().optional(),
})
const asset = z.strictObject({
  id: key, name, rev: revision, description: text, tone: z.int().min(0).max(5),
  kind: z.enum(['text', 'image', 'audio', 'video', 'role', 'scene', 'prop']),
  state: z.enum(['可用', '待核对', '停用']).optional(), draft: z.boolean().optional(),
  x: z.number().finite().optional(), y: z.number().finite().optional(),
})
const take = z.strictObject({
  id: key, name, tone: z.int().min(0).max(5), stamp: text, prompt: text, date: z.number(),
  inputs: z.array(z.strictObject({
    id: key, name, rev: revision, text,
    lines: z.array(line).max(500).optional(), state: z.enum(['待配置', '待核对', '停用']).optional(),
  })).max(500),
})
const shot = z.strictObject({
  id: key, name, action: text, actionNote: text, frames: length, size: name, camera: text,
  cues: z.array(cue).max(500), prompt: text, takes: z.array(take).max(250),
  used: key.nullable(), locked: z.boolean(), stamp: text.nullable(), draft: z.boolean().optional(),
  blocking: z.strictObject({ x: percent, y: percent, angle: z.number().min(0).max(359) }),
  job: z.strictObject({
    id: key, state: z.enum(['running', 'complete', 'failed', 'cancelled']),
    stamp: text, started: z.number(), error: text.optional(),
  }).nullable(),
})
const mix = z.strictObject({ ambience: percent, music: percent, musicAt: frame })
const manifest = z.strictObject({
  mix,
  picture: z.array(z.strictObject({
    id: key, title: name, frames: length, at: frame, take, cues: z.array(cue).max(500),
  })).max(500),
})
const version = z.strictObject({
  id: key, label: name, name, revision, manifest, frames: length, date: z.number(),
  ratio: ratio.optional(),
})
const episode = z.strictObject({
  id: key, name, blocks: z.array(block).max(500), shots: z.array(shot).max(500),
  nodes: z.array(asset).max(500), order: z.array(key).max(500),
  edges: z.array(z.strictObject({ from: key, to: key, kind: z.enum(['ref', 'flow']) })).max(2500),
  groups: z.array(point.extend({
    id: key, name, w: z.number().positive(), h: z.number().positive(), members: z.array(key).max(500),
  })).max(250),
  notes: z.array(z.strictObject({
    id: key, cut: revision, shot: key, local: frame, frame, text, kind: name.optional(),
    status: z.enum(['待处理', '已解决']),
  })).max(1000),
  exports: z.array(version.extend({
    dest: name, sourceVersion: key.nullable().optional(), sourceLabel: name.optional(),
    format: z.enum(['both', 'json', 'srt']), canvas: z.boolean(),
  })).max(250),
  snapshots: z.array(version).max(250), mix,
  positions: z.record(key, point).optional(),
  ui: point.extend({
    k: z.number().min(.27).max(2.3), selected: key.nullable(), frame,
    mode: z.enum(['inspect', 'director']), draft: text, timeline: z.boolean(),
    proposal: z.strictObject({
      id: key, shot: key, cue: key, role: key, line: text, before: frame, after: frame,
    }).nullable(),
    chat: z.array(z.strictObject({ text, user: z.boolean().optional() })).max(18),
    reviewFrames: z.record(key, frame).optional(),
  }),
})
const project = z.strictObject({
  id: key, name, ratio, episodes: z.array(episode).min(1).max(100),
  assets: z.array(asset).max(500), lastEpisode: key.optional(),
})
export const workbench = z.strictObject({
  projects: z.array(project).min(1).max(100), episodeId: key.nullable(),
}).superRefine((library, ctx) => {
  if (JSON.stringify(library).length > 3_000_000)
    ctx.addIssue({ code: 'custom', message: '短剧工作台快照超出保存上限。' })
})
