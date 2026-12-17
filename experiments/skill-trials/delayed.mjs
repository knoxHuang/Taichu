import assert from 'node:assert/strict';
// (attempt, action, candidate)
const cases=[
  [[1,'start'],[1,'ok','one']],
  [[1,'start'],[1,'cancel'],[1,'ok','late']],
  [[1,'start'],[1,'cancel'],[2,'start'],[1,'ok','late'],[2,'ok','new']],
  [[1,'start'],[1,'cancel'],[2,'start'],[2,'ok','new'],[1,'ok','late']],
  [[1,'start'],[1,'ok','one'],[1,'ok','one']]
];
const expected=[['one'],[],['new'],['new'],['one']];
for(const policy of ['all','running','same-attempt']){
 const actual=cases.map(events=>{
  let active; const published=[];
  for(const [attempt,action,out] of events){
   if(action==='start')active=attempt;
   if(action==='cancel')active=undefined;
   if(action==='ok'&&(policy==='all'||(policy==='running'?active!==undefined:active===attempt))){
    published.push(out);active=undefined;
   }
  }
  return published;
 });
 console.log(policy,actual);
 if(policy==='same-attempt')assert.deepEqual(actual,expected)
}
