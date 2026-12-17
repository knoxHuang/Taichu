// Three-shaft draft. The caller owns all file access.
export type Draft = {
  name: string
  threading: number[]
  lifts: number[][]
  repeat: number
}

function shaft(n: number) {
  return Number.isInteger(n) && n >= 1 && n <= 3
}

export function toggleLift(draft: Draft, pick: number, n: number): Draft {
  if (!Number.isInteger(pick) || !draft.lifts[pick] || !shaft(n)) throw Error('CELL')
  const lifts = draft.lifts.map((row, i) =>
    pick !== i ? row : row.includes(n) ? row.filter(x => x !== n) : [...row, n],
  )
  return { ...draft, lifts }
}

export async function* drawdown({ name, threading, lifts, repeat }: Draft) {
  if (!name.trim() || !threading.length || !threading.every(shaft)) throw Error('THREADING')
  if (!lifts.length || !lifts.every(row => row.every(shaft) && new Set(row).size === row.length))
    throw Error('LIFTS')
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 64) throw Error('REPEAT')
  yield 'pick,' + threading.map((_, i) => 'w' + (i + 1)).join(',') + '\n'
  for (let p = 0; p < lifts.length * repeat; p++) {
    const raised = lifts[p % lifts.length]
    yield [p + 1, ...threading.map(n => Number(raised.includes(n)))].join(',') + '\n'
  }
}
