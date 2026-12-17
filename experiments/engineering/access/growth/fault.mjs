// Call the candidate dispatcher directly with a recording store. No desktop or disk writes.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {panels} from '../../../../src/core/panels.ts'
import sealed from '../../../../src/core/sealed.ts'
const records=[]
const snapshot=()=>({workspaceId:'w',epoch:'e',revision:0,records})
const host=()=>panels({snapshot,record:r=>records.push(r)},snapshot,()=>{},()=>assert.fail())
const {list,handle}=host()
const cap=sealed.find(p=>p.id==='captions')
const req=id=>{
  const p=list.find(x=>x.id===id)
  return {op:'panel',mode:'publish',id,generation:p.generation,command:randomUUID(),
    input:p.example,workspaceId:'w',epoch:'e',base:0}
}
const original=cap.run
cap.run=async()=>{throw Error('simulated failure')}
await assert.rejects(handle(req('captions')),/simulated failure/)
const wait=Promise.withResolvers()
cap.run=async v=>{await wait.promise;return original(v)}
const x=req('captions')
const pending=handle(x)
await assert.rejects(handle(x),/DENIED/)
await handle({...req('captions'),mode:'disable'})
await handle(req('count'))
wait.resolve()
await assert.rejects(pending,/DENIED/)
await assert.rejects(handle(x),/DENIED/)
assert.deepEqual(records.map(r=>[r.provider,r.body]),[['count','[1]']])
console.log('throw, pending duplicate, disable, sibling published, late denied, old denied',records.length)
sealed.push({...cap})
assert.throws(host,/INVALID/)
sealed.pop()
cap.version=2
assert.throws(host,/INVALID/)
console.log('duplicate OR unsupported version aborts entire panel list')
