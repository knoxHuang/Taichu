import {fork} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {mountView,request} from '../../../src/shared/client.ts'
import {authorized} from '../../../src/shared/actions.ts'
const home=fs.mkdtempSync('/tmp/tc-bound-')
process.env.HOME=home
const sha=b=>createHash('sha256').update(b).digest('hex')
let dir=home+'/before',core,view,a
const send=x=>request(dir,x)
const snap=async()=> (await send({op:'open'})).snapshot
async function start(flags=[],extra={}) {
  core=fork('src/core/main.ts',[dir,...flags],{env:{HOME:home,...extra}})
  const [r]=await once(core,'message')
  assert.equal(r.ready,true)
  return snap()
}
async function stop() {view?.close();const done=once(core,'exit');core.kill();await done}
const raw=Buffer.alloc(1024,Buffer.from([150,0,0,255]))
const read=()=>fs.readFileSync(dir+'/.taichu-artifacts/'+a.id+'.rgba')
try {
  const plain=await start(['--init'])
  assert.equal(plain.extensions.length,0)
  await send({op:'preview',workspaceId:plain.workspaceId})
  const enabled=await snap()
  console.log('plain -> opt-in',enabled.extensions.map(p=>p.id))
  assert.deepEqual(enabled.extensions.map(p=>p.id),['preview'])
  await stop()
  const s=await start([],{TAICHU_VALIDATION:'1'})
  const {workspaceId,revision}=s
  const generation=s.extensions.find(p=>p.kind==='canvas').generation
  view=await mountView(dir,workspaceId,generation,'instance',()=>{})
  const intent={workspaceId,revision,generation,target:'instance',action:'gain',command:'manual',value:3}
  const replies=[]
  for (const value of [3,3,4]) {
    const r=await authorized(dir,{...intent,value}).catch(e=>({error:e.message}))
    replies.push(r.draw?.value??r.error)
  }
  console.log('manual same id, fresh grants, expected one draw',replies)
  if(process.argv.includes("--guard")) assert.deepEqual(replies,[3,"ID_MISMATCH","ID_MISMATCH"])
  const {ticket}=await send({op:'authorize',intent:{...intent,command:'before-change'}})
  view.close()
  while((await snap()).extensions.find(p=>p.id==='preview').ready)await new Promise(r=>setTimeout(r,10))
  const gen=(await snap()).extensions.find(p=>p.id==='preview').generation
  view=await mountView(dir,workspaceId,gen,'other',()=>{})
  await assert.rejects(send({op:'execute',ticket}),/DENIED|DISABLED/)
  console.log('old target refused')
  const freeze={...intent,action:'freeze',command:'frozen',generation:gen,target:'other'}
  a=(await authorized(dir,freeze,raw.toString('base64'))).artifact
  const again=await authorized(dir,freeze,raw.toString('base64'))
  assert.equal(a.id,again.artifact.id)
  const pack=s.extensions.find(p=>p.kind==='process')
  const packed=await authorized(dir,{...intent,target:a.id,generation:pack.generation,action:pack.action,command:'packed',value:1})
  const replay=await authorized(dir,{...intent,target:a.id,generation:pack.generation,action:pack.action,command:'packed',value:1})
  assert.equal(packed.artifact.id,replay.artifact.id)
  console.log('replays',again.replayed,replay.replayed,'bytes',sha(read()))
  await stop()
  fs.renameSync(dir,home+'/after')
  dir=home+'/after'
  const cold=await start()
  assert.equal(sha(read()),a.sha)
  assert.equal(cold.workspaceId,workspaceId)
  assert.equal(cold.extensions.length,0)
  console.log('moved, no packages',cold.artifacts.length,sha(read()))
  const path=dir+'/.taichu-artifacts/'+a.id+'.rgba'
  fs.renameSync(path,path+'.moved')
  console.log('after rename, snapshot', (await snap()).artifacts.length,
              'sample',await send({op:'sample',workspaceId,id:a.id}).catch(e=>e.message))
  fs.renameSync(path+'.moved',path)
  console.log('restore sample',(await send({op:'sample',workspaceId,id:a.id})).color)
} finally {if(core?.exitCode===null&&!core.killed) await stop()}
// Independent data model. Neither actual engine nor Taichu source writeback.
const file=home+'/scene.json'
const scene={asset:{water:10},nodes:['A','B'].map(key=>({key,name:'喷头',ref:'water',overrides:{},revision:0}))}
const persist=d=>fs.writeFileSync(file,JSON.stringify(d))
persist(scene)
const open=()=>JSON.parse(fs.readFileSync(file))
const hydrate=d=>d.nodes.map(n=>({...n,runtime:randomUUID(),value:n.overrides.power??d.asset[n.ref]}))
const before=hydrate(open())
const current=open()
const candidate=structuredClone(current)
candidate.nodes[0].overrides.power=12
candidate.nodes[0].revision++
assert.deepEqual(hydrate(current).map(n=>n.value),[10,10])
persist(candidate)
const reopened=hydrate(open())
assert.deepEqual(reopened.map(n=>n.value),[12,10])
assert.notEqual(before[0].runtime,reopened[0].runtime)
function undo(){
  const doc=open(),matches=doc.nodes.filter(n=>n.key==='A'&&n.ref==='water')
  if(matches.length!==1||matches[0].revision!==1||matches[0].overrides.power!==12)return false
  delete matches[0].overrides.power
  matches[0].revision++
  persist(doc)
  return true
}
assert(undo())
assert.deepEqual(hydrate(open()).map(n=>n.value),[10,10])
candidate.nodes[0].revision+=2
persist(candidate)
assert(!undo())
const shared=open()
shared.asset.water=14
delete shared.nodes[0].overrides.power
assert.deepEqual(hydrate(shared).map(n=>n.value),[14,14])
console.log('synthetic: shared edit [14,14], instance [12,10], reload new ids, undo [10,10], same value newer revision refused')
