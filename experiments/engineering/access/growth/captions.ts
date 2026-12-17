import type {Pack} from '../pack.ts'

type Cue = {id: string, start: number, end: number}
type Input = {cues: Cue[]}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 86400000
}

function valid(value: unknown): value is Input {
  if (!fields(value, ['cues']) || !Array.isArray(value.cues)) return false
  if (value.cues.length < 1 || value.cues.length > 24) return false
  const ids = new Set<string>()
  for (const cue of value.cues) {
    if (!fields(cue, ['id', 'start', 'end'])) return false
    if (typeof cue.id !== 'string' || !/^[a-z]+$/.test(cue.id) || ids.has(cue.id)) return false
    if (!time(cue.start) || !time(cue.end) || cue.start >= cue.end) return false
    ids.add(cue.id)
  }
  return true
}

function overlaps({cues}: Input): string {
  const pairs: [string, string, number][] = []
  for (let i = 0; i < cues.length; i++) {
    const a = cues[i]
    for (let j = i + 1; j < cues.length; j++) {
      const b = cues[j]
      const ms = Math.min(a.end, b.end) - Math.max(a.start, b.start)
      if (ms > 0) pairs.push([a.id, b.id, ms])
    }
  }
  return JSON.stringify(pairs)
}

const captions: Pack = {
  id: 'captions',
  title: '字幕重叠检测',
  version: 1,
  example: '{"cues":[{"id":"b","start":6,"end":10},{"id":"a","start":1,"end":8},{"id":"c","start":8,"end":12}]}',
  valid,
  async run(value) {
    if (!valid(value)) throw new Error('字幕输入无效')
    return overlaps(value)
  },
  verify(value, result) {
    if (!valid(value)) return false
    try {
      return JSON.stringify(JSON.parse(result)) === overlaps(value)
    } catch {
      return false
    }
  },
}

export default captions
