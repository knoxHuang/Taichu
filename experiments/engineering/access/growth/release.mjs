// One self-contained trusted module, no package manager, workspace input or external IO.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {stripTypeScriptTypes} from 'node:module'
const hash=s=>createHash('sha256').update(s).digest('hex')
const code=stripTypeScriptTypes(fs.readFileSync(new URL('./captions.ts',import.meta.url),'utf8'))
const expected='[["b","a",2],["b","c",2]]'
const input={cues:[{id:'b',start:6,end:10},{id:'a',start:1,end:8},{id:'c',start:8,end:12}]}
const releases=[code,code.replace('version: 1','version: 2'),"throw Error('init failed');"+code]
const pins=releases.map(hash)
const uri=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64')
for(const strategy of ['bundled','external']){
  let build=0,host='',live,epoch=0
  const saved=[]
  async function change(i,src=releases[i]){
    if(hash(src)!==pins[i])throw Error('digest mismatch')
    // Host build binds a module; the independent case only writes a separate artifact.
    const file=strategy==='bundled'?'host-'+(++build)+'.mjs':'artifact-'+i+'.mjs'
    const body=strategy==='bundled'?'export {default} from "'+uri(src)+'"':src
    fs.writeFileSync(file,body)
    const frozen=fs.readFileSync(file,'utf8')
    if(frozen!==body)throw Error('changed')
    const next=(await import(uri(frozen))).default
    assert.equal(next.id,'captions')
    assert.equal(next.version,i+1)
    assert.ok(next.valid(input))
    assert.equal(await next.run(input),expected)
    live=next
    epoch++
    if(strategy==='bundled')host=file
  }
  async function run(permit,wait){
    const at=epoch,pack=live
    if(!permit||!pack||!pack.valid(input))return 'denied'
    const text=await pack.run(input)
    await wait
    if(at!==epoch||!pack.verify(input,text)||text!==expected)return 'stale'
    saved.push({version:pack.version,sha:hash(text),text})
    return 'committed'
  }
  await change(0)
  assert.equal(await run(false),'denied')
  assert.equal(await run(true),'committed')
  const first=host
  await assert.rejects(change(1,code),/digest mismatch/)
  await assert.rejects(change(2),/init failed/)
  assert.equal(live.version,1)
  assert.equal(await run(true),'committed')
  const {promise,resolve}=Promise.withResolvers()
  const old=run(true,promise)
  await change(1)
  assert.equal(first===host,strategy==='external')
  resolve()
  assert.equal(await old,'stale')
  assert.equal(await run(true),'committed')
  await change(0)
  assert.equal(await run(true),'committed')
  live=undefined
  epoch++
  assert.equal(await run(true),'denied')
  assert.deepEqual(saved.map(x=>x.version),[1,1,2,1])
  assert.ok(saved.every(x=>x.text===expected&&hash(x.text)===x.sha))
  console.log(strategy,{build,versions:saved.map(x=>x.version),sha:saved[0].sha})
}
