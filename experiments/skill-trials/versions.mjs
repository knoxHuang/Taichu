import {writeFileSync,readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const hash=b=>createHash('sha256').update(b).digest('hex');
const input=Buffer.from('abcdef'.repeat(2048));
for(const separate of [false,true]){
 const dir=mkdtempSync(join(tmpdir(),'taichu-versions-'));
 const refs=[1,9].map(level=>{
  const path=join(dir,separate?level+'.gz':'out.gz');
  const b=gzipSync(input,{level});
  writeFileSync(path,b);
  return {path,bytes:b.length,digest:hash(b)}
 });
 const check=refs.map(ref=>{
   const b=readFileSync(ref.path);
   return [ref.bytes,b.length,gunzipSync(b).equals(input),hash(b)===ref.digest]
 });
 console.log({separate,check});assert.equal(check[0][3],separate);assert.equal(check[1][3],true);
}
