import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { fail } from '../../shared/protocol.ts'
import type { StudioAsset, StudioJob, StudioState, StudioResponse } from '../../shared/studio.ts'
import { activeJob, jsonAssetLimit, validStudioProjectId, type DataAccess } from '../../shared/studio.ts'
import type { StudioPack } from '../pack.ts'

export function sha(data: string | Buffer) {
  return createHash('sha256').update(data).digest('hex')
}
export function safeFolder(parent: string, name: string, create = false) {
  if (!/^[.a-zA-Z0-9-]+$/.test(name) || name === '.' || name === '..') fail('DENIED')
  const folder = join(parent, name)
  if (create && !fs.lstatSync(folder, { throwIfNoEntry: false }))
    fs.mkdirSync(folder, { mode: 0o700 })
  if (!fs.lstatSync(folder).isDirectory()) fail('DENIED')
  return folder
}

export function fileInfo(file: string) {
  const info = fs.lstatSync(file)
  if (!info.isFile() || info.nlink !== 1) fail('DENIED')
  return info
}

function projectRoot(directory: string, id: string, projectId?: string, create = false) {
  const root = safeFolder(safeFolder(directory, '.taichu-studios', create), id, create)
  if (projectId === undefined) return root
  if (!validStudioProjectId(projectId)) fail('DENIED')
  return safeFolder(safeFolder(root, 'projects', create), projectId, create)
}

const projectOwner = (workspaceId: string, projectId?: string) =>
  projectId ? workspaceId + '/' + projectId : workspaceId

export function exists(directory: string, id: string, projectId?: string) {
  try {
    return !!fs.lstatSync(join(projectRoot(directory, id, projectId), 'project.sqlite'), { throwIfNoEntry: false })
  } catch {
    return false
  }
}

function readDatabase<T>(directory: string, id: string, projectId: string | undefined, read: (db: DatabaseSync) => T) {
  const file = join(projectRoot(directory, id, projectId), 'project.sqlite')
  fileInfo(file)
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    return read(db)
  } finally {
    db.close()
  }
}

export function storedProjects(directory: string, workspaceId: string, id: string) {
  try {
    const root = safeFolder(projectRoot(directory, id), 'projects')
    return fs.readdirSync(root).filter((projectId) => {
      if (!validStudioProjectId(projectId)) return false
      try {
        return readDatabase(directory, id, projectId, (db) => !!db
          .prepare('SELECT 1 FROM project WHERE id=1 AND owner=? AND current>0')
          .get(projectOwner(workspaceId, projectId)))
      } catch {
        return false
      }
    })
  } catch {
    return []
  }
}

// A workbench save can precede the first studio read after restart.
// Check the receipt without loading a pack or opening a writable project.
export function storedCommand(directory: string, workspaceId: string, id: string, command: string, projectId?: string) {
  if (!exists(directory, id, projectId)) return false
  return readDatabase(directory, id, projectId, (db) => !!db
    .prepare('SELECT 1 FROM commands WHERE id=? AND (SELECT owner FROM project WHERE id=1)=?')
    .get(command, projectOwner(workspaceId, projectId)))
}

function parse<T>(v: unknown): T {
  if (typeof v !== 'string') fail('INVALID')
  try {
    return JSON.parse(v)
  } catch {
    fail('INVALID')
  }
}

const types = new Set(['video', 'image', 'audio', 'subtitle'])
function asset(value: unknown, data: boolean): StudioAsset {
  const a = parse<StudioAsset>(value)
  if (
    !a ||
    !/^[a-f0-9]{64}$/.test(a.sha) ||
    a.id !== a.sha ||
    (data
      ? a.kind !== 'data' ||
        a.ext !== 'json' ||
        a.bytes > jsonAssetLimit ||
        a.internal ||
        a.proxy ||
        a.poster
      : !types.has(a.kind) || a.ext === 'json') ||
    !/^[a-z0-9]{2,5}$/.test(a.ext) ||
    !Number.isSafeInteger(a.bytes) ||
    a.bytes <= 0 ||
    typeof a.name !== 'string' ||
    typeof a.origin !== 'string' ||
    [a.proxy, a.poster].some(
      (x) => x !== undefined && (typeof x !== 'string' || !/^[a-f0-9]{64}$/.test(x)),
    ) ||
    [a.frames, a.samples, a.width, a.height].some(
      (x) => x !== undefined && (!Number.isSafeInteger(x) || x <= 0),
    ) ||
    (a.duration !== undefined && (!Number.isFinite(a.duration) || a.duration <= 0)) ||
    (a.internal !== undefined && typeof a.internal !== 'boolean') ||
    (a.hasAudio !== undefined && typeof a.hasAudio !== 'boolean')
  )
    fail('INVALID')
  return a
}

export function database(
  directory: string,
  workspaceId: string,
  id: string,
  pack: StudioPack,
  access?: DataAccess,
  projectId?: string,
) {
  const data = !!access
  const readOnly = access === 'read'
  const format = data ? 2 : 1
  const owner = projectOwner(workspaceId, projectId)
  const root = projectRoot(directory, id, projectId, !readOnly)
  const media = safeFolder(root, 'media', !readOnly)
  const file = join(root, 'project.sqlite')
  const prior = fs.lstatSync(file, { throwIfNoEntry: false })
  for (const f of [file, file + '-journal', file + '-wal', file + '-shm']) {
    if (fs.lstatSync(f, { throwIfNoEntry: false })) fileInfo(f)
  }
  const db = new DatabaseSync(file, {
    readOnly,
    enableDoubleQuotedStringLiterals: false,
    allowExtension: false,
  })
  const identity = fileInfo(file)
  function check() {
    projectRoot(directory, id, projectId)
    const info = fileInfo(file)
    if (info.dev !== identity.dev || info.ino !== identity.ino) fail('CHANGED')
  }
  function transaction<T>(action: () => T) {
    check()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  type Head = { revision: number; current: number; sequence: number; owner: string }
  function head(): Head {
    const row = db.prepare('SELECT revision,current,sequence,owner FROM project WHERE id=1').get()
    if (
      !row ||
      row.owner !== owner ||
      typeof row.current !== 'number' ||
      typeof row.revision !== 'number' ||
      typeof row.sequence !== 'number'
    )
      fail('INVALID')
    return {
      revision: row.revision,
      current: row.current,
      sequence: row.sequence,
      owner: row.owner,
    }
  }
  function interrupted() {
    for (const job of jobs().filter(activeJob)) {
      job.phase = job.external ? 'unknown' : 'failed'
      job.detail = job.external
        ? '连接已中断。请核对原任务，未重新提交。'
        : '任务已中断，未采纳任何结果。'
      job.ended = Date.now()
      storeJob(job)
    }
  }
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON')
    if (!prior)
      transaction(() => {
        db.exec(
          'CREATE TABLE project(id INTEGER PRIMARY KEY, owner TEXT, current INTEGER, revision INTEGER, sequence INTEGER);' +
            'CREATE TABLE versions(id INTEGER PRIMARY KEY, parent INTEGER, child INTEGER, body TEXT, digest TEXT, at INTEGER);' +
            'CREATE TABLE commands(id TEXT PRIMARY KEY, digest TEXT NOT NULL, receipt TEXT NOT NULL);' +
            'CREATE TABLE assets(id TEXT PRIMARY KEY, body TEXT NOT NULL);' +
            'CREATE TABLE jobs(id TEXT PRIMARY KEY, body TEXT NOT NULL);PRAGMA user_version=' +
            format,
        )
        db.prepare('INSERT INTO project VALUES (1,?,0,0,0)').run(owner)
      })
    if (db.prepare('PRAGMA user_version').get()?.user_version !== format) fail('VERSION')
    head()
    if (!readOnly) transaction(interrupted)
  } catch (e) {
    db.close()
    throw e
  }

  function jobs() {
    return db
      .prepare('SELECT id,body FROM jobs ORDER BY rowid DESC')
      .all()
      .map((row) => {
        const job = parse<StudioJob>(row.body)
        if (
          !job ||
          job.id !== row.id ||
          [
            job.id,
            job.command,
            job.method,
            job.label,
            job.target,
            job.provider,
            job.signature,
          ].some((x) => typeof x !== 'string') ||
          !['queued', 'running', 'checking', 'ready', 'failed', 'cancelled', 'unknown'].includes(
            job.phase,
          ) ||
          !Number.isSafeInteger(job.base) ||
          [job.version, job.adoptedVersion, job.adoptedRevision].some(
            (n) => n !== undefined && !Number.isSafeInteger(n),
          ) ||
          (job.parent !== undefined && typeof job.parent !== 'string') ||
          !Number.isSafeInteger(job.created) ||
          !Number.isFinite(job.progress) ||
          !Number.isFinite(job.cost) ||
          [job.ended, job.started].some((x) => x !== undefined && !Number.isSafeInteger(x)) ||
          [job.detail, job.external, job.recipe?.inputs, job.recipe?.brief, job.retryOf].some(
            (x) => x !== undefined && typeof x !== 'string',
          ) ||
          [job.media, job.sidecar].some(
            (x) => x !== undefined && (typeof x !== 'string' || !/^[a-f0-9]{64}$/.test(x)),
          )
        )
          fail('INVALID')
        if (job.phase === 'ready' && pack.validResult?.(job) === false) {
          // A broken candidate is not an instruction to discard the whole timeline.
          job.phase = 'failed'
          job.detail = '候选记录损坏，无法采纳。当前工程和媒体仍保留。'
          delete job.output
        }
        return job
      })
  }
  function appendJob(job: StudioJob) {
    const body = JSON.stringify(job)
    if (Buffer.byteLength(body) > 16384) fail('OUTPUT_LIMIT')
    if (job.phase !== 'ready' || !pack.validResult?.(job)) fail('BAD_OUTPUT')
    db.prepare('INSERT INTO jobs(id,body) VALUES (?,?)').run(job.id, body)
    db.exec('UPDATE project SET sequence=sequence+1')
  }
  function storeJob(job: StudioJob) {
    if (job.phase === 'ready' && pack.validResult?.(job) === false) fail('BAD_OUTPUT')
    db.prepare(
      'INSERT INTO jobs(id,body) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body',
    ).run(job.id, JSON.stringify(job))
    db.exec('UPDATE project SET sequence=sequence+1')
  }
  function version(n: number) {
    const row = db.prepare('SELECT parent,child,body,digest FROM versions WHERE id=?').get(n)
    if (!row || typeof row.body !== 'string' || row.digest !== sha(row.body)) fail('INVALID')
    return { parent: Number(row.parent), child: Number(row.child), body: row.body }
  }
  function preview(id: number, assets: StudioAsset[]) {
    check()
    if (!Number.isSafeInteger(id) || id < 1) fail('ACTION_INPUT')
    return pack.parse(parse(version(id).body), assets)
  }
  let cached: { version: number; keys: Record<string, string> } | undefined
  function readAssets() {
    return db
      .prepare('SELECT body FROM assets ORDER BY rowid DESC')
      .all()
      .map((r) => asset(r.body, data))
  }
  function state(): StudioState {
    check()
    const { revision, current, sequence } = head()
    const assets = readAssets()
    const v = current ? version(current) : undefined
    const project = v ? pack.parse(parse(v.body), assets) : undefined
    if (project && pack.reviewKeys && cached?.version !== current)
      cached = { version: current, keys: pack.reviewKeys(project) }
    return {
      revision,
      sequence,
      project,
      reviewKeys: cached?.version === current ? cached.keys : undefined,
      assets,
      versions: db
        .prepare('SELECT id,at,parent FROM versions ORDER BY id DESC LIMIT 100')
        .all()
        .map((r) => ({
          id: Number(r.id),
          at: Number(r.at),
          parent: Number(r.parent),
          current: r.id === current,
        })),
      canUndo: !!v?.parent,
      canRedo: !!v?.child,
      jobs: jobs(),
    }
  }
  function change(base: number, edit: { data: unknown } | { move: 'undo' | 'redo' }) {
    const { revision, current } = head()
    if (revision !== base) fail('CONFLICT')
    let next: number
    if ('move' in edit) {
      if (!current) fail('MISSING')
      const v = version(current)
      next = edit.move === 'undo' ? v.parent : v.child
      if (!next) fail('MISSING')
      const target = version(next)
      pack.parse(
        parse(target.body),
        db
          .prepare('SELECT body FROM assets')
          .all()
          .map((r) => asset(r.body, data)),
      )
    } else {
      const body = JSON.stringify(edit.data)
      if (!body || body.length > 850000) fail('INPUT_LIMIT')
      next = Number(
        db
          .prepare('INSERT INTO versions(parent,child,body,digest,at) VALUES(?,NULL,?,?,?)')
          .run(current, body, sha(body), Date.now()).lastInsertRowid,
      )
      if (current) db.prepare('UPDATE versions SET child=? WHERE id=?').run(next, current)
    }
    db.prepare(
      'UPDATE project SET current=?,revision=revision+1,sequence=sequence+1 WHERE id=1 AND revision=?',
    ).run(next, base)
  }
  return {
    state,
    data,
    // The unopened sidebar needs no task history, review keys or writable document.
    overview(title: (project: unknown) => string) {
      check()
      const { current } = head()
      return current ? { title: title(preview(current, readAssets())) } : {}
    },
    preview,
    head,
    transaction,
    change,
    jobs,
    root,
    media,
    read(id: string) {
      check()
      const row = db.prepare('SELECT body FROM assets WHERE id=?').get(id)
      if (!row) fail('MISSING')
      const a = asset(row.body, data)
      if (a.id !== id) fail('INVALID')
      return a
    },
    claimed(id: string) {
      check()
      return !!db.prepare('SELECT 1 FROM commands WHERE id=?').get(id)
    },
    replay(id: string, digest: string) {
      check()
      const saved = db.prepare('SELECT digest,receipt FROM commands WHERE id=?').get(id)
      if (!saved) return
      if (saved.digest !== digest) fail('ID_MISMATCH')
      return { ...parse<StudioResponse>(saved.receipt), replayed: true }
    },
    remember(id: string, digest: string, result: StudioResponse) {
      db.prepare('INSERT INTO commands VALUES (?,?,?)').run(id, digest, JSON.stringify(result))
    },
    storeJob,
    appendJob,
    update(job: StudioJob, assets: StudioAsset[] = [], restore?: string) {
      transaction(() => {
        // A normalized proxy can be byte-for-byte identical to its public source.
        // Never let the internal copy hide the source or replace public metadata.
        for (const a of assets) {
          asset(JSON.stringify(a), data)
          const row = db.prepare('SELECT body FROM assets WHERE id=?').get(a.id)
          if (!row) db.prepare('INSERT INTO assets VALUES (?,?)').run(a.id, JSON.stringify(a))
          else {
            const old = asset(row.body, data)
            if (!a.internal && (old.internal || restore === a.id)) {
              const next = old.internal ? a : { ...old, proxy: a.proxy, poster: a.poster }
              db.prepare('UPDATE assets SET body=? WHERE id=?').run(JSON.stringify(next), a.id)
            }
          }
        }
        storeJob(job)
      })
    },
    close: () => db.close(),
  }
}
export type StudioDB = ReturnType<typeof database>
