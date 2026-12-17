import fs from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { fail } from './protocol.ts'

export function endpoint(path: string) {
  const directory = fs.realpathSync(path)
  const stat = fs.statSync(directory, { bigint: true })
  if (!stat.isDirectory()) fail('INVALID_INPUT')
  const key = createHash('sha256')
    .update(stat.dev + ':' + stat.ino)
    .digest('hex')
    .slice(0, 32)
  const root = join(homedir(), '.taichu')
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  const owner = fs.lstatSync(root)
  if (!owner.isDirectory() || owner.uid !== process.getuid?.() || owner.mode & 0o077) fail('DENIED')
  const base = join(root, key)
  if (Buffer.byteLength(base + '.sock') >= 104) fail('IO')
  return {
    directory,
    socket: base + '.sock',
    lock: join(directory, '.taichu.lock'),
    secret: base + '.key',
  }
}
