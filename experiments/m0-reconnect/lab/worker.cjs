const fs=require('node:fs'),z=require('node:zlib');
const [run,mode,level]=process.argv.slice(2);
fs.appendFileSync('starts',run+' '+process.pid+'\n');
const packed=z.gzipSync(fs.readFileSync('source'),{level:+level});
fs.mkdirSync('stage/'+run,{recursive:true});
const file='stage/'+run+'/out.gz';
if(mode==='orphan'){
 fs.writeFileSync(file,packed.subarray(0,7),{flag:'wx'});
 process.on('disconnect',()=>{
  if(process.env.FAULT==='unowned')fs.appendFileSync(file,packed.subarray(7));
  fs.writeFileSync('worker-observation',JSON.stringify({pid:process.pid,size:fs.statSync(file).size}));
  process.exit(0)
 });
 process.send('partial');setTimeout(()=>process.exit(3),5000)
}else if(mode==='block'){
 setTimeout(()=>process.exit(3),5000);
 fs.writeFileSync(file,packed.subarray(0,7),{flag:'wx'});
 process.on('SIGTERM',()=>process.send('ignored'));
 process.send('partial');setInterval(()=>{},1000);
}else{
 fs.writeFileSync(file,packed,{flag:'wx'});
 process.send('ready',()=>process.exit(0))
}
