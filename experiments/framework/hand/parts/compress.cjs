const {gzipSync}=require('node:zlib'),fs=require('node:fs')
let blocked=''
try{fs.appendFileSync('read/canary','?')}catch(e){blocked=e.code}
let json=''
process.stdin.on('data',b=>json+=b).on('end',()=>{
const {value}=JSON.parse(json)
const ref=require('crypto').randomUUID()+'.gz';fs.writeFileSync('out/'+ref,gzipSync(fs.readFileSync('read/sample'),{level:value}))
console.log(JSON.stringify({value,ref,blocked}))
})
