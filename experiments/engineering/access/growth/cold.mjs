import {test} from 'node:test'
import {fixture,isolatedHost} from '../../../../tests/support.ts'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import {once} from 'node:events'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {endpoint} from '../../../../src/shared/endpoint.ts'
test('new Core to ready and actual open response',async t=>{
  const f=fixture(t)
  process.env.HOME=f.home
  const {entry,root}=isolatedHost(f)
  const base=JSON.parse(fs.readFileSync('tests/extensions/preview/manifest.json'))
  const samples=[]
  for(let i=0;i<6;i++)for(const n of i%2?[100,10,1,0]:[0,1,10,100]){
    const folder=join(f.home,'r'+i+'n'+n)
    fs.mkdirSync(folder)
    if(fs.existsSync(root))fs.renameSync(root,join(folder,'fixtures'))
    fs.mkdirSync(root,{recursive:true})
    for(let k=0;k<n;k++){
      const id='p'+k
      fs.mkdirSync(join(root,id))
      fs.writeFileSync(join(root,id,'manifest.json'),JSON.stringify({...base,id,action:'a'+k}))
    }
    const start=performance.now()
    const c=f.core(folder,'',entry)
    try{
      await c.ready
      const ready=performance.now()-start
      const ep=endpoint(folder)
      const socket=net.connect(ep.socket)
      socket.setTimeout(4000,()=>socket.destroy())
      const data=[]
      socket.on('data',b=>data.push(b))
      socket.write(JSON.stringify({token:fs.readFileSync(ep.secret,'utf8'),request:{op:'open'}})+'\n')
      await once(socket,'end')
      const raw=Buffer.concat(data)
      const {extensions}=JSON.parse(raw).snapshot
      assert.equal(extensions.length,n)
      assert.ok(extensions.every(p=>p.enabled&&!p.ready))
      const rss=Number(execFileSync('ps',['-o','rss=','-p',String(c.child.pid)]).toString())
      const row={i,n,ready,bytes:raw.length,rss}
      console.log(row)
      samples.push(row)
    }finally{c.child.kill();await c.exit}
  }
  for(const n of [0,1,10,100]){
    const rows=samples.filter(x=>x.n===n)
    console.log('median',n,...['ready','bytes','rss'].map(k=>{
      const a=rows.map(x=>x[k]).sort((a,b)=>a-b)
      return ((a[2]+a[3])/2).toFixed(2)
    }))
  }
})
