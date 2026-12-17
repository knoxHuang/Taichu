// Compare identical edits in separate copies. No source changes in the checkout.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const root = fs.mkdtempSync('/tmp/taichu-check-')
console.log(root)
const checks = [
  ['src/renderer/video/Fields.tsx', 'maxLength: max,', 'maxLength: max - 1,', 0],
  ['src/core/packs/videopack/wan.ts', 'peak >= 25', 'peak >= 27', 0],
  ['src/desktop/studios.ts', 'restore ? 1 : 32', 'restore ? 1 : 24', 0],
  ['src/renderer/video/Review.tsx', 'v.currentTime * fps', "v.currentTime * 'fps'", 2363],
  ['src/core/packs/videopack/render.ts', "return lines", "return lines\n  const dead = 1", 6133],
  ['src/shared/video.ts', 'frames: number', 'frames: string', 1],
]
const cases = [{ name: 'startup', bad: 0 }]
for(const [file, old, value, bad] of checks) {
  const original=fs.readFileSync(file,'utf8')
  assert(original.includes(old),old)
  cases.push({name:file,bad,text:original.replace(old,value),file},{name:'restore '+file,bad:0,text:original,file})
}
const compiler=resolve('node_modules/typescript/bin/tsc')
const common=[compiler,'-p','tsconfig.check.json','--pretty','false']
const results={}
for (const mode of (process.argv.slice(2).length ? process.argv.slice(2) : ['clean','watch','fast'])) {
  const cwd=join(root,mode)
  for(const name of ['src','tests','scripts','tsconfig.json','tsconfig.check.json','package.json'])
    fs.cpSync(name,join(cwd,name),{recursive:true})
  if(mode.startsWith('split')){
    const main=join(cwd,'src/renderer/main.tsx'),s=fs.readFileSync(main,'utf8')
    const block=s.slice(s.indexOf('declare global'),s.indexOf('const api = window.taichu'))
    fs.writeFileSync(main,s.replace(block,'').replace('Destination, Desktop, DesktopState','Destination, DesktopState'))
    fs.writeFileSync(join(cwd,'src/renderer/globals.d.ts'),"import type {Desktop} from '../desktop/bridge.ts'\n"+block)
  }
  if(mode.startsWith('native')){
    fs.writeFileSync(join(cwd,'src/renderer/style.d.ts'),"declare module '*.css' {}\n")
  }
  fs.symlinkSync(resolve('node_modules'),join(cwd,'node_modules'),'dir')
  let child,lines,closed
  const start=args=>{
    child=spawn(process.execPath,args,{cwd,stdio:['ignore','pipe','inherit']})
    closed=once(child,'close')
    lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  }
  const samples=results[mode]=[]
  try{
    for(const {file,text,name,bad} of cases){
      const t=performance.now()
      if(file)fs.writeFileSync(join(cwd,file),text)
      if(mode==='clean')start(common)
      else if(!child)start(mode.startsWith('native')?[process.env.V+'/compiler/node_modules/typescript/bin/tsc',...common.slice(1),'--watch','--preserveWatchOutput']:mode==='watch'?[...common,'--watch','--preserveWatchOutput']:[resolve('experiments/engineering/watch-probe.mjs'),mode])
      const timer=setTimeout(()=>child.kill(),25000)
      const diagnostics=[]
      let end=false
      try{
        for(;;){
          const {value,done}=await lines.next()
          if(done)break
          if(/error TS\d+:/.test(value))diagnostics.push(value)
          const match=value.match(/Found (\d+) errors?\. Watching for file changes./)
          if(match){assert.equal(+match[1],diagnostics.length);end=true;break}
        }
        if(mode==='clean')assert.equal((await closed)[0]===0,!bad)
        else assert(end,'no diagnostics summary')
      }finally{clearTimeout(timer)}
      const ms=+(performance.now()-t).toFixed(2)
      console.log(mode,name,ms,diagnostics.length)
      if (bad===0)assert.deepEqual(diagnostics,[])
      else if (bad===1) assert(diagnostics.some(s=>!s.startsWith(file+'(')),'downstream failure missing')
      else assert(diagnostics.some(s=>s.includes('TS'+bad+':')),diagnostics.join('\n'))
      samples.push({name,ms,diagnostics})
      fs.writeFileSync(join(root,'samples.json'),JSON.stringify(results,null,2))
    }
  }finally{
    if(child&&child.exitCode===null)child.kill()
    await closed
  }
  if(results.clean)for(const other of Object.values(results))assert.deepEqual(other.map(s=>s.diagnostics),results.clean.map(s=>s.diagnostics))
}
console.log('ok')
