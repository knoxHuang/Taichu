import fs from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fail } from '../shared/protocol.ts'
import type { Artifact, ArtifactMeta, Snapshot } from '../shared/protocol.ts'

export const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
// A crash can leave bytes without a receipt. Never adopt, open or remove them on boot.
export function publicationWarning(directory: string, artifacts: Artifact[] = []) {
  const path = join(directory, '.taichu-artifacts')
  try {
    const info = fs.lstatSync(path, { throwIfNoEntry: false })
    if (!info) return
    if (!info.isDirectory()) return '产物目录异常，无法核对未提交文件。'
    const committed = new Set(artifacts.map((a) => a.id + '.' + a.kind))
    const count = fs
      .readdirSync(path)
      .filter(
        (name) => /^[0-9a-f-]{36}\.(rgba|gzip|txt)$/.test(name) && !committed.has(name),
      ).length
    if (count) return '启动时发现 ' + count + ' 个未提交的产物文件。已保留原文件，未发布或重试。'
  } catch {
    return '无法核对产物目录，请检查读取权限。'
  }
}

function folder(directory: string, create = false) {
  const path = join(directory, '.taichu-artifacts')
  if (create && !fs.lstatSync(path, { throwIfNoEntry: false })) fs.mkdirSync(path, { mode: 0o700 })
  if (!fs.lstatSync(path).isDirectory()) fail('DENIED')
  return path
}
export function readArtifact(directory: string, a: Artifact) {
  if (!/^[0-9a-f-]{36}$/.test(a.id)) fail('DENIED')
  const path = join(folder(directory), a.id + '.' + a.kind)
  const info = fs.lstatSync(path)
  if (!info.isFile() || info.nlink !== 1 || info.size !== a.bytes) fail('BAD_OUTPUT')
  const bytes = fs.readFileSync(path)
  if (digest(bytes) !== a.sha) fail('BAD_OUTPUT')
  return bytes
}
export function publish(directory: string, meta: ArtifactMeta, bytes: Buffer) {
  const record = {
    ...meta,
    id: randomUUID(),
    sha: digest(bytes),
    bytes: bytes.length,
    at: new Date().toISOString(),
  }
  const path = join(folder(directory, true), record.id + '.' + record.kind)
  fs.writeFileSync(path, bytes, { flag: 'wx', mode: 0o400, flush: true })
  readArtifact(directory, record)
  return record
}

export function readPublished(s: Snapshot, id: string) {
  const file = s.artifacts?.find((a) => a.id === id && a.kind === 'txt')
  if (!file) fail('DENIED')
  return { body: readArtifact(s.directory, file).toString() }
}
