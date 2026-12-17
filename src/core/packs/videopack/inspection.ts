import { z } from 'zod'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { StudioIO } from '../../pack.ts'
import type { Episode, Shot } from '../../../shared/video.ts'
import { timeline } from '../../../shared/video.ts'
import { output, run, source } from './media.ts'
import { inspectLead } from './preproduction.ts'
import { fault } from './model.ts'

const person = z.strictObject({
  coat: z.enum(['red', 'blue', 'green', 'white', 'black', 'gold', 'unknown']),
  hands: z.enum(['empty', 'book', 'letter', 'photo', 'other', 'unknown']),
  raised: z.enum(['yes', 'no', 'unknown']),
})
export const closeLook = z
  .strictObject({
    visible: z.enum(['clear', 'blocked', 'unknown']),
    count: z.int().min(0).max(2),
    people: z.array(person).max(2),
  })
  .refine((x) => x.people.length === x.count)
type Look = z.infer<typeof closeLook>
const labels = {
  red: '红衣',
  blue: '蓝衣',
  green: '绿衣',
  white: '白衣',
  black: '黑衣',
  gold: '金衣',
  unknown: '人物',
}
const held = {
  empty: '双手空着',
  letter: '拿着信封',
  book: '捧着书本',
  photo: '拿着照片',
  other: '手持其他物品',
  unknown: '',
}

// Preserve both readings. Unclear views, incompatible counts and discrepancies
// in explicit evidence are never turned into a positive fact by majority vote.
export function reconcile(seen: string, detail: Look | undefined) {
  if (!detail) return { text: seen, conflict: false }
  if (
    detail.visible !== 'clear' ||
    !detail.count ||
    /看不清|被.{0,8}遮[住挡]|无法辨|大面积灰色|无可见人物|无人物|无角色/.test(seen)
  )
    return { text: seen, conflict: true }
  const pair = /两人|两名|两位|二人|两女|两男|双人/
  const solo = /只有一人|仅一人|单人|独自/
  if ((detail.count === 1 && pair.test(seen)) || (detail.count === 2 && solo.test(seen)))
    return { text: seen, conflict: true }
  const lines: string[] = []
  for (const a of detail.people) {
    const coat = labels[a.coat]
    const direct =
      detail.count === 1
        ? seen
        : seen
            .split(/[。，；]/u)
            .filter((c) => c.startsWith(coat))
            .join('。')
    const actions = direct.replace(/(?:没有|未曾|并未|未|没)(?:挥手|举手|招手|抬手)/gu, '')
    if (
      (a.hands === 'empty' &&
        /(?:手持|捧着|拿着|抱着|手握|握着)(?:一[本封张])?(?:书|信|照)/.test(direct)) ||
      (a.hands !== 'empty' && a.hands !== 'unknown' && /空手|双手空着/.test(direct)) ||
      (a.raised === 'no' && /挥手|举手|招手|抬手/.test(actions)) ||
      (a.raised === 'yes' && /未举手|没有挥手|双手始终垂/.test(direct))
    )
      return { text: seen, conflict: true }
    if (
      detail.count > 1 &&
      (a.coat === 'unknown' || detail.people.filter((x) => x.coat === a.coat).length > 1)
    )
      continue
    if (a.hands !== 'unknown') lines.push(coat + '者' + held[a.hands])
    if (a.raised === 'yes') lines.push(coat + '者举手示意')
    if (a.raised === 'no') lines.push(coat + '者未举手')
  }
  const text = [
    seen.replace(/[。，；]$/u, ''),
    detail.count === 1 ? '前景只有一人' : '前景两人',
    ...lines,
  ].join('。')
  return { text: text.slice(0, 1200), conflict: false }
}
export const mixProof = z.strictObject({
  rms: z.number().finite(),
  voice: z.number().finite().optional(),
  margin: z.number().finite().optional(),
  result: z.enum(['静音', '偏低', '掩蔽', '可辨', '存疑', '无对白']),
})
type Mix = z.infer<typeof mixProof>
const db = (power: number) => Math.round(100 * Math.log10(Math.max(1e-10, power))) / 10
export function measureMix(mix: Buffer, ref?: Buffer): Mix {
  let m = 0
  const size = Math.floor(mix.length / 2)
  for (let i = 0; i < size; i++) m += (mix.readInt16LE(2 * i) / 32768) ** 2
  const rms = db(m / Math.max(1, size))
  if (!ref) return { rms, result: '无对白' }
  if (!size || !ref.length) return { rms, result: '存疑' }
  if (rms < -68) return { rms, result: '静音' }
  // Estimate the projection of the actual recording on the decoded mix. A
  // reference with too little energy or poor alignment cannot justify an edit.
  let a = 0,
    b = 0,
    c = 0
  const samples = Math.min(size, Math.floor(ref.length / 2))
  for (let i = 0; i < samples; i++) {
    const x = ref.readInt16LE(i * 2) / 32768,
      y = mix.readInt16LE(i * 2) / 32768
    a += x * x
    b += x * y
    c += y * y
  }
  if (samples < 800 || a / samples < 1e-7 || b <= 0 || b * b < 0.015 * a * c)
    return { rms, result: '存疑' }
  const speech = (b * b) / a
  const voice = db(speech / samples),
    margin = voice - db((c - speech) / samples)
  return {
    rms,
    voice,
    margin: Math.round(margin * 10) / 10,
    result: margin < 0 ? '掩蔽' : voice < -38 ? '偏低' : '可辨',
  }
}
export async function readMix(io: StudioIO, e: Episode, offset: number, count: number) {
  const rows = timeline(e).slice(offset, offset + count)
  const audio = readFileSync(join(io.dir, 'review.wav'))
  const data = audio.indexOf('data', 12, 'ascii')
  if (data < 0 || audio.toString('ascii', 0, 4) !== 'RIFF') fault('无法读取实际混音。')
  const pcm = audio.subarray(data + 8)
  const values: Mix[] = []
  for (const { shot: s, start, end, index } of rows) {
    io.recheck()
    const at = (start - rows[0].start) * 1280
    if (!s.voice || !s.line.trim()) {
      values.push(measureMix(pcm.subarray(at, at + (end - start) * 1280)))
      continue
    }
    if (s.delay >= s.frames) {
      values.push({ rms: -100, result: '存疑' })
      continue
    }
    const path = output(io, 'line-' + index + '.raw')
    await run(io, 'ffmpeg', [
      ...source(await io.source(s.voice)),
      '-t',
      String(Math.min(20, Math.max(1, s.frames - s.delay) / 25)),
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      's16le',
      path,
    ])
    const ref = readFileSync(path)
    const from = at + s.delay * 1280
    values.push(measureMix(pcm.subarray(from, from + ref.length), ref))
  }
  return values
}
export const headProof = z.strictObject({
  trim: z.int().positive().optional(),
  levels: z.array(z.number()).min(1).max(26),
})
export async function checkLead(
  io: StudioIO,
  p: import('../../../shared/video.ts').Project,
  e: Episode,
  s: Shot,
) {
  const state = { ...io.read!(), project: p }
  const file = state.assets.find((a) => a.id === s.media)
  if (
    !file ||
    file.kind !== 'video' ||
    s.fit !== 'cut' ||
    s.locked ||
    file.origin !== '本机导入' ||
    (file.hasAudio && s.originalGain > 0)
  )
    return
  const task = inspectLead(state, { episode: e.id, shot: s.id }, e.shots.indexOf(s))
  const proof = headProof.parse((await task.run(io)).output)
  return proof.trim
}
