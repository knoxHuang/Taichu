const {DatabaseSync}=require('node:sqlite'),fs=require('fs'),{spawnSync}=require('child_process')
const read=p=>fs.readFileSync(p,'utf8'),write=fs.writeFileSync
if(process.argv[2]){
 const db=new DatabaseSync('state.db');db.exec("BEGIN IMMEDIATE;UPDATE x SET n=1")
 fs.renameSync('one.new','one')
 process.kill(process.pid,'SIGKILL')
}
let db=new DatabaseSync('state.db')
db.exec("CREATE TABLE x(n integer);INSERT INTO x VALUES(0)");db.close()
for(let p of ['one','two']){write(p,'0');write(p+'.new','1')}
console.log(spawnSync(process.execPath,[__filename,'crash']).signal)
db=new DatabaseSync('state.db')
console.log('index,one,two',db.prepare("select n from x").get(),read('one'),read('two'))
const a=new DatabaseSync('state.db')
for(let c of [db,a])console.log('same expected',c.prepare('UPDATE x SET n=n+1 WHERE n=0').run().changes)
db.close();a.close()
const before={animation:0,label:'A'},after={animation:1,label:'A'}
write('scene',JSON.stringify({...after,label:'B'}))
const current=JSON.parse(read('scene'))
console.log('restore whole file',before,'conditional field only',current.animation===after.animation?{...current,animation:before.animation}:'conflict')
