import type { Pack } from '../panels.ts'
function count(raw: unknown) {
  const [label, ...lines] = String(raw).trimEnd().split('\n')
  const cols = label.split(',').slice(1).map(()=>0)
  if (!lines.length || !cols.length || label !== 'pick,'+cols.map((_,i)=>'w'+(i+1)).join(',')) throw Error()
  lines.forEach((line,i)=>{
    const [n,...cells] = line.split(',')
    if (Number(n) !== i+1 || cells.length!==cols.length) throw Error()
    cells.forEach((v,j)=>{
      if(!/^[01]$/.test(v)) throw Error()
      cols[j]+=Number(v)
    })
  })
  return cols
}
const counter: Pack = {
  id:'count', version:1, title:'统计各列', example:JSON.stringify('pick,w1\n1,1\n'),
  valid: v=>typeof v==='string' && !!count(v),
  async run(raw) { return JSON.stringify(count(raw)) },
  verify: (raw, value)=> JSON.stringify(count(raw))===value,
}
export default counter
