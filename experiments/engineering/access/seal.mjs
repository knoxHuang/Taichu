// Explicit build-time input list, never read a workspace or a module name from IPC.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const names = process.argv.slice(2)
const imports = names.map((name, i) => {
  assert.match(name, /^[a-z][a-z0-9-]*$/)
  assert(fs.lstatSync('src/core/packs/' + name + '.ts').isFile())
  return "import p"+i+" from './packs/"+name+".ts'"
})
fs.writeFileSync('src/core/sealed.ts', [...imports, 'export default ['+names.map((_,i)=>'p'+i).join(', ')+']', ''].join('\n'))
