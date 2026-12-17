// Preload only in the test Core. Observe actual spawns. Delay delivery after validation.
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import cp from 'node:child_process'
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { processBytes as run } from '../../../../src/core/artifacts.ts'
export * from '../../../../src/core/artifacts.ts'

const root = process.env.HOME
const spawn = cp.spawn
let count = 0
cp.spawn = function (...args) {
  const child = spawn(...args)
  // The worker waits for stdin while ps checks parentage in a separate process.
  const stat = cp.execFileSync('/bin/ps', ['-p', String(child.pid), '-o', 'pid=,ppid=,comm='],
    { encoding: 'utf8' }).trim()
  appendFileSync(root + '/workers.log', stat + '\n')
  return child
}
syncBuiltinESMExports()

export async function processBytes(...args) {
  const id = ++count
  const bytes = await run(...args)
  writeFileSync(root + '/candidate-' + id, bytes, { flag: 'wx' })
  const deadline = Date.now() + 4000
  while (!existsSync(root + '/release-' + id)) {
    if (Date.now() > deadline) throw Error('gate timeout')
    await sleep(5)
  }
  return bytes
}

registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/src/core/extensions.ts') && specifier === './artifacts.ts')
      return { url: import.meta.url, shortCircuit: true }
    return next(specifier, context)
  },
})
