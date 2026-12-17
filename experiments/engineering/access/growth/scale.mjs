// Offline browser microbenchmark. No workspace input. Each pack uses the same trusted code.
import {chromium} from 'playwright-core'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const code=stripTypeScriptTypes(readFileSync(new URL('./captions.ts',import.meta.url),'utf8'))
const cases=[[1,1,1],[100,1,1],[100,100,1],[100,100,10],[100,100,100]]
const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking']})
const data=[]
try{
  console.log(browser.version())
  for(let round=0;round<3;round++){
    for(const [n,e,r] of round===1?cases.toReversed():cases){
      const page=await browser.newPage({offline:true})
      const stats=await page.evaluate(async({code,n,e,r})=>{
        const now=()=>performance.now()
        const start=now()
        const entries=Array.from({length:n},(_,i)=>({id:'p'+i,title:'字幕'+i,enabled:i<e,version:1}))
        const registry=new Map(entries.map(x=>[x.id,x]))
        const ready=now()-start
        const active=new Map(), urls=[]
        async function open(i){
          const id='p'+i
          if(!registry.get(id)?.enabled)throw Error(id)
          const url=URL.createObjectURL(new Blob([code.replace("id: 'captions'","id: '"+id+"'")],{type:'text/javascript'}))
          urls.push(url)
          const mod=(await import(url)).default
          if(mod.id!==id)throw Error(id)
          const buf=new Uint8Array(65536).fill(1)
          const input=JSON.parse(mod.example)
          const actual=await mod.run(input)
          if(!mod.verify(input,actual)||actual!=='[["b","a",2],["b","c",2]]')throw Error(actual)
          active.set(id,()=>++buf[0])
        }
        const begin=now()
        await open(0)
        const first=now()-begin
        for(let i=1;i<r;i++)await open(i)
        const all=now()-begin
        const el=document.body.appendChild(document.createElement('output'))
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
        const frames={}
        let targeted=true,calls=0
        const action=()=>{
          if(targeted){active.get('p0')();calls++}
          else for(const cb of active.values()){cb();calls++}
        }
        for(const type of ['input','pointermove','click'])el.addEventListener(type,action)
        for(const type of ['input','pointermove','click']){
          const times=[]
          for(let j=0;j<9;j++){
            await frame()
            const before=now()
            el.dispatchEvent(new Event(type))
            el.textContent=type+j
            if(el.textContent!==type+j)throw Error(type)
            await frame()
            times.push(now()-before)
          }
          frames[type]=times.sort((a,b)=>a-b)[4]
        }
        const batches=[]
        for(targeted of [true,false]){
          calls=0
          const before=now()
          for(let i=0;i<3000;i++)el.dispatchEvent(new Event('input'))
          batches.push([calls,now()-before])
        }
        active.clear()
        for(const url of urls)URL.revokeObjectURL(url)
        for(const type of ['input','pointermove','click'])el.removeEventListener(type,action)
        const last=calls
        el.dispatchEvent(new Event('input'))
        if(calls!==last)throw Error('leak')
        return {n,e,r,ready,first,all,frames,batches,bytes:new TextEncoder().encode(JSON.stringify(entries)).length,left:active.size}
      },{code,n,e,r})
      assert.deepEqual(stats.batches.map(x=>x[0]),[3000,3000*r])
      console.log(JSON.stringify(stats))
      data.push(stats)
      await page.close()
    }
  }
}finally{await browser.close()}
for(const [n,e,r] of cases){
  const rows=data.filter(x=>x.n===n&&x.e===e&&x.r===r)
  const med=f=>+rows.map(f).sort((a,b)=>a-b)[1].toFixed(2)
  console.log('median',n,e,r,...['ready','first','all','bytes'].map(k=>med(x=>x[k])),...['input','pointermove','click'].map(k=>med(x=>x.frames[k])),med(x=>x.batches[0][1]),med(x=>x.batches[1][1]))
}
