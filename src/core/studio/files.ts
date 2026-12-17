import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { join, extname, isAbsolute, basename } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fail } from '../../shared/protocol.ts'
import { jsonAssetLimit, type StudioAsset, type StudioJob } from '../../shared/studio.ts'
import { safeFolder, fileInfo, type StudioDB } from './database.ts'

const limit = 2 * 1024 ** 3
const extensions = /^\.(mp4|mov|webm|m4v|mp3|wav|m4a|aif|aiff|flac|aac|png|jpg|jpeg|webp|srt)$/i
// Validate and hash the same bounded bytes. The staged copy must still match this hash.
function jsonDigest(file: string) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    const bytes = Buffer.alloc(jsonAssetLimit + 1)
    const count = fs.readSync(fd, bytes)
    if (count > jsonAssetLimit || count !== fs.fstatSync(fd).size) fail('BAD_OUTPUT')
    const body = bytes.subarray(0, count)
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    return createHash('sha256').update(body).digest('hex')
  } catch {
    fail('BAD_OUTPUT')
  } finally {
    fs.closeSync(fd)
  }
}

export async function digest(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256')
  const input = fs.createReadStream(file, {
    fd: fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW),
    signal,
  })
  for await (const chunk of input) hash.update(chunk)
  return hash.digest('hex')
}

export function sourcePath(db: StudioDB, a: StudioAsset) {
  const file = join(safeFolder(db.root, 'media'), a.sha + '.' + a.ext)
  const s = fileInfo(file)
  if (s.size !== a.bytes) fail('BAD_OUTPUT')
  return file
}
export async function verify(db: StudioDB, a: StudioAsset, signal?: AbortSignal) {
  const file = sourcePath(db, a)
  if ((db.data ? jsonDigest(file) : await digest(file, signal)) !== a.sha) fail('BAD_OUTPUT')
  return file
}

// Hash before entering SQLite, then check file identity again at the actual write.
export async function checkedSources(db: StudioDB, ids: string[], signal: AbortSignal) {
  const checks: (() => void)[] = []
  for (const id of new Set(ids)) {
    const asset = db.read(id)
    const path = sourcePath(db, asset)
    const before = fileInfo(path)
    await verify(db, asset, signal)
    checks.push(() => {
      const after = fileInfo(sourcePath(db, asset))
      if (before.dev !== after.dev || before.ino !== after.ino || before.ctimeMs !== after.ctimeMs)
        fail('CHANGED')
    })
  }
  return () => checks.forEach((check) => check())
}

export function staging(db: StudioDB, signal: AbortSignal, restore?: string) {
  if (restore && db.data) fail('DENIED')
  const original = restore ? db.read(restore) : undefined
  const writable = new Set(original ? [original.id, original.proxy, original.poster] : [])
  const files = new Map<string, { tmp: string; old?: fs.Stats }>()
  const dir = fs.mkdtempSync(join(safeFolder(db.root, 'pending', true), 'attempt-'))
  const pending: StudioAsset[] = []
  const used = new Map<string, Promise<string>>()
  async function copy(src: string, path: string) {
    const info = fileInfo(src)
    if (info.size > (db.data ? jsonAssetLimit : limit) || !info.size) fail('OUTPUT_LIMIT')
    await pipeline(
      fs.createReadStream(src, {
        fd: fs.openSync(src, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW),
      }),
      fs.createWriteStream(path, { flags: 'wx', mode: 0o600 }),
      { signal },
    )
    if (fileInfo(path).size !== info.size) fail('CHANGED')
  }
  return {
    dir,
    // Files remain private until the host rechecks the grant and cancellation state.
    commit(job: StudioJob) {
      signal.throwIfAborted()
      if (db.data) {
        if (job.sidecar || pending.length > 1 || pending[0]?.id !== job.media) fail('BAD_OUTPUT')
      }
      if (restore && job.media !== restore) fail('BAD_OUTPUT')
      const rollback: (() => void)[] = []
      try {
        for (const [dest, { tmp, old }] of files) {
          if (join(safeFolder(db.root, 'media'), basename(dest)) !== dest) fail('DENIED')
          if (old) {
            const live = fileInfo(dest)
            if (live.ino !== old.ino || live.dev !== old.dev || live.ctimeMs !== old.ctimeMs)
              fail('CHANGED')
            const quarantine = join(
              safeFolder(db.root, 'damaged', true),
              randomUUID() + '-' + basename(dest),
            )
            fs.renameSync(dest, quarantine)
            rollback.push(() => fs.renameSync(quarantine, dest))
          }
          fs.linkSync(tmp, dest)
          rollback.push(() => fs.unlinkSync(dest))
          fs.unlinkSync(tmp)
        }
        db.update(job, pending, restore)
      } catch (e) {
        for (const undo of rollback.reverse()) undo()
        throw e
      }
    },
    async input(src: string) {
      if (db.data || !isAbsolute(src) || !extensions.test(extname(src))) fail('ACTION_INPUT')
      const path = join(dir, 'original' + extname(src).toLowerCase())
      await copy(src, path)
      const key = await digest(path, signal)
      if (key !== (await digest(src, signal))) fail('CHANGED')
      if (original && (key !== original.id || extname(path) !== '.' + original.ext))
        throw Error('STUDIO:选择的文件与原件摘要或格式不符。保留现有文件。')
      return path
    },
    source(id: string) {
      if (!used.has(id)) used.set(id, verify(db, db.read(id), signal))
      return used.get(id)!
    },
    async put(file: string, meta: Omit<StudioAsset, 'id' | 'sha' | 'created' | 'bytes'>) {
      if (file !== join(dir, basename(file))) fail('DENIED')
      if (db.data) {
        if (
          meta.kind !== 'data' ||
          meta.ext !== 'json' ||
          extname(file) !== '.json' ||
          typeof meta.name !== 'string' ||
          !/^[^./\\][^/\\]*\.json$/.test(meta.name) ||
          Object.keys(meta).some((k) => !['kind', 'ext', 'name', 'origin'].includes(k))
        )
          fail('DENIED')
      } else if (meta.kind === 'data' || !extensions.test('.' + meta.ext)) fail('DENIED')
      const info = fileInfo(file)
      if (info.size > (db.data ? jsonAssetLimit : limit) || info.size < 1) fail('BAD_OUTPUT')
      const sha = db.data ? jsonDigest(file) : await digest(file, signal)
      const dest = join(safeFolder(db.root, 'media'), sha + '.' + meta.ext)
      signal.throwIfAborted()
      if (!files.has(dest)) {
        const old = fs.lstatSync(dest, { throwIfNoEntry: false }) ? fileInfo(dest) : undefined
        const intact = old && old.size === info.size && (await digest(dest, signal)) === sha
        if (old && !intact && !writable.has(sha))
          throw Error('STUDIO:工作区内的媒体已损坏。请在素材中用原件修复。')
        if (!intact) {
          const tmp = join(dir, 'commit-' + randomUUID())
          await copy(file, tmp)
          if ((await digest(tmp, signal)) !== sha) fail('CHANGED')
          fs.chmodSync(tmp, 0o400)
          files.set(dest, { tmp, old })
        }
      }
      pending.push({
        ...meta,
        proxy: meta.proxy === sha ? undefined : meta.proxy,
        poster: meta.poster === sha ? undefined : meta.poster,
        id: sha,
        sha,
        bytes: info.size,
        created: Date.now(),
      })
      return sha
    },
    dispose() {
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

export async function confirmDelivery(db: StudioDB, id: string, destination: string) {
  const item = db.read(id)
  try {
    if (fileInfo(destination).size !== item.bytes || (await digest(destination)) !== item.sha)
      fail('BAD_OUTPUT')
  } catch {
    throw Error('STUDIO:原导出文件已移动或内容不符。请核对后选择新文件名另存。')
  }
}

// The native dialog/CLI owns the filename. A conflict never overwrites an existing export.
export async function deliver(db: StudioDB, id: string, destination: string, check: () => void) {
  const asset = db.read(id)
  if (!isAbsolute(destination) || extname(destination).toLowerCase() !== '.' + asset.ext)
    fail('INVALID_INPUT')
  const file = await verify(db, asset)
  const tmp = join(fs.realpathSync(join(destination, '..')), '.taichu-export-' + randomUUID())
  try {
    await fs.promises.copyFile(file, tmp, fs.constants.COPYFILE_EXCL)
    if ((await digest(tmp)) !== asset.sha) fail('CHANGED')
    check()
    try {
      fs.linkSync(tmp, destination)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') fail('EXISTS')
      throw e
    }
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
