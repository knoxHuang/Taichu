import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const script = process.argv[2] ?? fileURLToPath(new URL('../../.agents/skills/taichu-verify/scripts/check-replay.mjs', import.meta.url));
const initial = [1,2,3,4].map(seq=>['A',1,seq]);
const history = [...initial,['B',1,1],['A',2,1]];
const obs=changes=>changes.map(event=>event.join('/'));
const good=obs(history.slice(4));
const n=history.length;
const inputs = [
 ['attempt', [obs(history.filter(e=>e[2]>4)),[]],1],
 ['workspace', [good,obs(history.slice(n))],0],
 ['wrong-order', [[...good].reverse(),[]],1],
 ['equal-count', [[good[0],good[0]],[]],1],
 ['stale', [good,[good[1]]],1],
 ['same-total', [[good[0]],[good[1]]],1],
 ['wrong-attempt', [[good[0],'A/1/1'],[]],1],
 ['no-batch', [good],2],
 ['null', [null,[]],2],
 ['bad-json', '{',2],
 ['bad-element', [[1,2],[]],2]
];
for(const [name,v,code] of inputs){
 const x=spawnSync(process.execPath,[script],{input:typeof v==='string'?v:JSON.stringify(v),encoding:'utf8'});
 console.log(name,x.status,x.stdout.trim()||x.stderr.trim());assert.equal(x.status,code)
}
