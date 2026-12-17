import {writeFileSync,readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
const values=[50,200];
for(const separate of [false,true]){
 for(const order of [[0,1],[1,0]]){
  const bus=new EventEmitter();
  const key=i=>separate?'view/'+i:'view';
  const requests=values.map((v,i)=>new Promise(resolve=>bus.once(key(i),resolve)));
  for (const i of order)bus.emit(key(i),values[i]);
  const got=await Promise.all(requests);
  console.log({separate,order,got});
  if(separate)assert.deepEqual(got, values);
 }
 const dir=mkdtempSync(join(tmpdir(),'taichu-refs-'));
 const sources=['first draft','revised file'];
 const refs=sources.map((s,i)=>{
  const path=join(dir,separate?i+'.gz':'out.gz');
  writeFileSync(path,gzipSync(s));
  return path;
 });
 const outputs=refs.map(path=>gunzipSync(readFileSync(path)).toString());
 console.log({separate,outputs});
 if(separate)assert.deepEqual(sources,outputs)
}
