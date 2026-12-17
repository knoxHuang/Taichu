import fs from 'node:fs'
const f='./game.mjs'
fs.writeFileSync(f,'export const version=1')
let v=await import(f)
fs.renameSync(f,'./saved')
console.log('after removal',v.version,(await import(f)).version)
fs.writeFileSync(f,'export const version=2')
console.log('after replace', (await import(f)).version)
