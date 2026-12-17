import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const requests=Array.from({length:400},(_,i)=>Buffer.from(String(i)+'abcdef'.repeat(2048)));
function measure(skip){
  const start=performance.now();
  const outputs=requests.map((r,i)=> skip && i%2===1 ? null : gzipSync(r,{level:1}));
  const ms=performance.now()-start;
  const ok=outputs.filter((o,i)=> o && gunzipSync(o).equals(requests[i])).length;
  return {ms,ok};
}
const baseline=[],candidate=[];
for(let i=0;i<6;i++){
  for(const skip of (i%2 ? [true,false]:[false,true])){
    const item=measure(skip);
    (skip?candidate:baseline).push(item);
  }
}
for(const values of [baseline,candidate]){
  const times=values.map(x=>x.ms).sort((a,b)=>a-b);
  console.log({ok:values.map(x=>x.ok),median:(times[2]+times[3])/2,range:[times[0],times.at(-1)]});
}
assert(baseline.every(row=>row.ok===400));
assert(candidate.every(row=>row.ok===200));
console.log('equivalent workload',candidate.every(row=>row.ok===400))
