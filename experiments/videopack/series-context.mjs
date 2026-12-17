// Real, local model readback. Use an isolated copy with a known first-episode promise.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { control } from './control.mjs'
import { observe } from './observe.mjs'
const root=fs.mkdtempSync('/tmp/tc-tide-context-')
console.log(root)
const dir=join(root,'cut')
fs.cpSync(process.argv[2],dir,{recursive:true,filter:x=>!x.endsWith('.taichu.lock')})
process.env.TAICHU_VIDEO_TRACE=join(root,'trace')
await observe(join(root,'requests'),true)
await control(dir,async({read,call,task})=>{
 const p=(await read()).project
 const [a,,c]=p.episodes
 a.shots[2].end='退潮前回来'
 await call('save',p)
 const job=await task('produce',{episode:c.id,focus:c.shots[0].id,referenceEpisode:a.id,page:'导演台',
   text:'只读第一集和当前镜头的关联事实，第一集结尾约定的归期是什么？请补读获准的前集后再回答。',mode:'plan'})
 console.log(job.output.message,job.output.trace)
 const reqs=fs.readFileSync(join(root,'requests'),'utf8').trim().split('\n').map(JSON.parse)
 const prior=reqs.flatMap(r=>r.messages).find(m=>m.role==='tool'&&m.content.includes('退潮前回来')&&m.content.includes('关联事实'))
 assert(prior)
 assert(job.output.calls.some(c=>c.name==='inspect_cut'&&c.outcome==='read'&&c.callId===prior.tool_call_id))
 assert.deepEqual((await read()).project,p)
 assert.match(job.output.message,/退潮前/)
 console.log('PASS prior read returned to the model', prior.tool_call_id)
})
