const Ajv=require('ajv')
const check=new Ajv({coerceTypes:false}).compile({type:'object',additionalProperties:false,required:['action','value'],properties:{action:{const:'preview.rate'},value:{type:'number',minimum:.5,maximum:2,multipleOf:.25}}})
let input=[.5,1.25,2,3,1.1,'1',null].map(value=>({action:'preview.rate',value}))
input.push({action:'unknown',value:1},{...input[0],script:'x'})
console.log(input.map(x=>check(x)))
const html=require('fs').readFileSync(__dirname+'/../../docs/archive/v1.0/docs/Taichu-M0.html','utf8')
let f=html.match(/function submit\(action,v\)\{[^}]+\}/)[0]
let msg={},out={},submit=require('vm').runInNewContext('('+f+')',{$:s=>s==='output'?out:msg})
for(const x of input){submit(x.action,x.value);console.log(x,msg.textContent)}
