// Core process observer. Record only accepted draws and Pi process launches.
import { Socket } from 'node:net'
import { appendFileSync } from 'node:fs'
import { ChildProcess } from 'node:child_process'

const log = (event) => appendFileSync(process.env.TRACE, JSON.stringify({ at: Date.now(), ...event }) + '\n')
const end = Socket.prototype.end
Socket.prototype.end = function (...args) {
  if (typeof args[0] === 'string' && args[0].startsWith('{"snapshot":')) {
    const { draw } = JSON.parse(args[0])
    if (draw) log({ draw })
  }
  return end.apply(this, args)
}
const spawn = ChildProcess.prototype.spawn
ChildProcess.prototype.spawn = function (...args) {
  const result = spawn.apply(this, args)
  if (this.spawnfile === '/usr/bin/sandbox-exec') {
    log({ pid: this.pid, rpc: this.spawnargs.includes('rpc'), noTools: this.spawnargs.includes('--no-tools') })
  }
  return result
}
