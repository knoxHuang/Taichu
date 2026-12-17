const fs=require('node:fs'),crypto=require('node:crypto')
const {value}=JSON.parse(fs.readFileSync(0,'utf8'))
const ref=crypto.randomUUID()+'.txt'
fs.writeFileSync('out/'+ref,crypto.createHash('sha256').update(fs.readFileSync('read/sample')).digest('hex').slice(0,value))
console.log(JSON.stringify({ref}))
