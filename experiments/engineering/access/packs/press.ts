import { setImmediate } from 'node:timers/promises'
import type { Pack } from '../panels.ts'

type Job = {
  paper: { w: number; h: number; margin: number }
  card: { w: number; h: number; bleed: number }
  gap: number
  quantity: number
  rotate: boolean
}

function valid(input: unknown): input is Job {
  const exact = (o: unknown, keys: string) => o && typeof o === 'object' &&
    !Array.isArray(o) && Object.keys(o).sort().join(',') === keys
  if (!exact(input,'card,gap,paper,quantity,rotate')) return false
  const {paper, card, gap, quantity, rotate} = input as Job
  if (!exact(paper,'h,margin,w') || !exact(card,'bleed,h,w')) return false
  return typeof rotate === 'boolean' && [paper.w, paper.h, card.w, card.h, quantity].every(n => n > 0)
    && [paper.w, paper.h, card.w, card.h, quantity, gap, paper.margin, card.bleed]
      .every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000)
}

function plan({paper, card, gap, quantity, rotate}: Job) {
  const count = (side: number, trim: number) =>
    Math.max(0, Math.floor((side - 2 * paper.margin + gap) / (trim + 2 * card.bleed + gap)))
  const grid = (w: number, h: number, rotation: number) => {
    const columns = count(paper.w, w)
    const rows = count(paper.h, h)
    return { rotation, columns, rows, perSheet: columns * rows }
  }
  const normal = grid(card.w, card.h, 0)
  const turned = grid(card.h, card.w, 90)
  const best = rotate && turned.perSheet > normal.perSheet ? turned : normal
  if (!best.perSheet) return null
  const sheets = Math.ceil(quantity / best.perSheet)
  return { ...best, sheets, extra: sheets * best.perSheet - quantity }
}

const press: Pack = {
  id: 'press',
  title: '印刷拼版单',
  version: 1,
  example: JSON.stringify({
    paper: {w: 420, h: 297, margin: 8}, card: {w: 85, h: 55, bleed: 3},
    gap: 3, quantity: 1000, rotate: true,
  }),
  valid: input => valid(input) && !!plan(input),
  async run(input) {
    await setImmediate()
    return JSON.stringify(plan(input as Job))
  },
  verify: (input, result) => valid(input) && result === JSON.stringify(plan(input)),
}
export default press
