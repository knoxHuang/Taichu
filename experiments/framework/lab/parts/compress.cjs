const {gzipSync}=require('node:zlib'),fs=require('node:fs')
let blocked=''
try{fs.appendFileSync('read/canary','?')}catch(e){blocked=e.code}
let json=''
process.stdin.on('data',b=>json+=b).on('end',()=>{
const {value}=JSON.parse(json)
fs.writeFileSync('out/candidate.gz',gzipSync(fs.readFileSync('read/sample'),{level:value}))
console.log(JSON.stringify({value,ref:'candidate.gz',blocked}))
})
