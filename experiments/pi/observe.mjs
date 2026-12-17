// Loaded only by the temporary Pi copy. Keep neither file contents nor credentials.
import fs from 'node:fs'
import net from 'node:net'
import { syncBuiltinESMExports } from 'node:module'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const pkg = fileURLToPath(new URL('../../', import.meta.url))
globalThis.taichuAudit = (event) => fs.writeSync(2, 'AUDIT ' + JSON.stringify(event) + '\n')
for (const api of [fs, fs.promises]) {
  for (const name of [
    'readFile',
    'writeFile',
    'appendFile',
    'open',
    'readdir',
    'unlink',
    'createReadStream',
    'createWriteStream',
    'mkdir',
    'rename',
    'rm',
  ]) {
    for (const method of [name, name + 'Sync']) {
      const original = api[method]
      if (typeof original !== 'function') continue
      api[method] = function (file, ...args) {
        if (typeof file !== 'string') return original.call(this, file, ...args)
        const path = relative(process.cwd(), resolve(file))
        const label = resolve(file).startsWith(pkg)
          ? '<package>'
          : path.startsWith('..')
            ? '<outside>'
            : path
        const log = (status) => globalThis.taichuAudit({ method, file: label, status })
        try {
          const result = original.call(this, file, ...args)
          if (api === fs.promises)
            return result.then(
              (value) => {
                log('ok')
                return value
              },
              (error) => {
                log(error.code)
                throw error
              },
            )
          log(method.endsWith('Sync') ? 'ok' : 'requested')
          return result
        } catch (error) {
          log(error.code)
          throw error
        }
      }
    }
  }
}
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0]
  globalThis.taichuAudit({ connect: Number(o.port ?? o) || 0, host: o.host })
  return connect.apply(this, args)
}
syncBuiltinESMExports()
