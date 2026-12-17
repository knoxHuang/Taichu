import type { Pack } from '../panels.ts'
import { drawdown, type Draft } from './drawdown.ts'
const loom: Pack = {
  id: 'loom', title: '织纹排版', version: 1,
  example: JSON.stringify({ name:'波纹A', threading:[1,2,3,2], lifts:[[1,3],[2],[1,2]], repeat:1 }),
  valid(input) {
    const d = input as Draft
    const shaft = (i:number) => Number.isInteger(i) && i >= 1 && i <= 3
    return !!d && Object.keys(d).length===4 && typeof d.name==='string' && !!d.name.trim() &&
      Array.isArray(d.threading) && d.threading.length > 0 && d.threading.every(shaft) &&
      Array.isArray(d.lifts) && d.lifts.length > 0 && d.lifts.every(row =>
        Array.isArray(row) && row.every(shaft) && new Set(row).size === row.length) &&
      Number.isInteger(d.repeat) && d.repeat > 0 && d.repeat <= 64 &&
      d.threading.length*d.repeat*d.lifts.length <= 2000
  },
  async run(input) {
    let result = ''
    for await (const line of drawdown(input as Draft)) result += line
    return result
  },
  verify(input, body) {
    const d = input as Draft, rows = body.trim().split('\n').slice(1)
    return rows.length === d.repeat*d.lifts.length && rows.every((line, i) =>
      line === [i+1,...d.threading.map(n=>+new Set(d.lifts[i%d.lifts.length]).has(n))].join(','))
  },
}
export default loom
