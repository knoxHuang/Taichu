import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import electron from 'electron'
if (typeof electron !== 'string') throw Error('Start Electron through Node.js')
const child = spawn(
  electron,
  [
    resolve(import.meta.dirname, '../../dist/desktop/main.js'),
    ...process.argv.slice(2).map((p) => resolve(p)),
  ],
  {
    stdio: 'inherit',
    env: { ...process.env, TAICHU_NODE: process.execPath },
  },
)
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
