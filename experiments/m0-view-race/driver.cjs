const {app} = require('electron');
const {add} = require('./route.cjs');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
app.dock?.hide();
app.commandLine.appendSwitch('disable-background-networking');
let core;
const deadline = setTimeout(()=>app.exit(2),45000);

async function main() {
  await app.whenReady();
  const h = await add('glow.json');
  const js = code => h.w.webContents.executeJavaScript(code);
  const state = () => h.do({op:'state'});
  while (!(await state()).ticks) await new Promise(r=>setTimeout(r,20));
  core = spawn(process.env.NODE,['core.cjs'],{stdio:['ignore','inherit','inherit','ipc']});
  const [ready] = await once(core,'message');
  assert.equal(ready.kind,'ready');
  let count=0, serial=0, trace=[];
  async function command(op,a,params={}) {
    const x={op,view:h.epoch,id:String(++serial),...a,...params};
    core.send(x);
    for (;;) {
      const [r]=await once(core,'message');
      if(r.kind!=='preview')continue;
      trace.push({op,attempt:a.attempt,w:r.w,reply:r.reply});
      return r.reply;
    }
  }
  async function pixel() {
    const b=Buffer.from(await js('Array.from(c.getImageData(0,0,16,16).data)'));
    const sha=createHash('sha256').update(b).digest('hex');
    fs.writeFileSync(sha+'.rgba',b);
    return {red:b[0],sha};
  }
  async function authorize(value) {
    const a={attempt:++count};
    await command('start',a,{from:count-1,goal:'brightness'});
    const raw=JSON.stringify({action:'gain',type:'slider',value});
    a.digest=(await command('propose',a,{raw})).digest;
    await command('approve',a,{grant:true});
    const job=await command('dispatch',a);
    assert.equal(job.run.value,value);
    assert.equal((await command('permit',a)).permit,true);
    return a;
  }
  async function commit(value) {
    const a=await authorize(value);
    await h.do({op:'paint',value,attempt:a.attempt,revision:(await state()).revision,policy:'guard'});
    assert.equal((await command('observe',a,await pixel())).phase,'published');
  }
  async function manual(value) {
    await js('(()=>{const el=document.querySelector("input");el.value='+value+';el.dispatchEvent(new Event("input"));})()');
    trace.push({manual:value,actual:await pixel()});
  }
  async function hold(q) {
    const done=h.do({...q,hold:true});
    assert((await state()).waiting);
    trace.push({queued:q,at:await state()});
    return {done};
  }
  for (const scenario of ['cancel','retry','restore','restore-retry','manual','same-value','prior-edit','late-fence','late-repair','late-manual']) {
    for (const policy of ['plain','value','guard']) {
      trace=[];
      await commit(3);
      if(scenario==='prior-edit') await manual(4);
      const base=await state();
      const a=await authorize(2);
      const delayed=scenario.startsWith('late-');
      const paint=delayed || ['cancel','retry'].includes(scenario);
      let queued;
      const q={op:'paint',value:2,attempt:a.attempt,revision:base.revision,expected:base.value,policy};
      if(paint) queued=await hold(q);
      else await h.do(q);
      const painted=await state();
      const cancel=await command('cancel',a);
      assert.equal(cancel.restore,3);
      assert.equal((await command('permit',a)).permit,false);
      const revoke=async()=>trace.push({revoked:(await h.do({op:'cancel',attempt:a.attempt})).cancelled});
      if(!delayed) await revoke();
      if(!paint)queued=await hold({op:'restore',attempt:a.attempt,revision:painted.revision,
        expected:2,value:policy==='guard'?base.value:cancel.restore,policy});
      if(['retry','restore-retry'].includes(scenario))await commit(4);
      if(['manual','same-value'].includes(scenario))await manual(4);
      if(scenario==='same-value')await manual(2);
      const before=await pixel(), atRelease=await state();
      await h.do({op:'release'});
      const result=await queued.done;
      if(delayed) {
        trace.push({transient:await pixel()});
        const revision=(await state()).revision;
        if(scenario==='late-manual')await manual(4);
        await revoke();
        if(policy==='guard' && scenario!=='late-fence'){
          const repair=await h.do({op:'restore',attempt:a.attempt,revision,
            value:base.value,policy});
          trace.push({repair});
        }
      }
      const final=await pixel();
      const stale=await command('observe',a,final);
      assert(['stale','terminal'].includes(stale.error));
      const manifest=JSON.parse(fs.readFileSync('workspace.json')).state;
      const record={scenario,policy,base,painted,before,atRelease,result,final,end:await state(),
        old:a.attempt,published:manifest.published,trace};
      fs.appendFileSync('rows.jsonl',JSON.stringify(record)+'\n');
    }
  }
  fs.writeFileSync('complete.json',JSON.stringify({core:ready.pid,renderer:h.w.webContents.getOSProcessId(),
    electron:process.versions.electron,attempts:count}));
}
main().then(()=>finish(0)).catch(e=>{console.error(e);finish(1)});
function finish(code){
  clearTimeout(deadline);
  if(core?.connected)core.disconnect();
  app.exit(code);
}
