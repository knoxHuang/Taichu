import { outputLimit } from './capabilities.ts'
import { validWidgets, units } from './controls.ts'
import fs from 'node:fs'
import { join } from 'node:path'
import { fail, validGoal, validId, type ChatTurn, type Manifest } from './protocol.ts'

export function parse(raw: string): Manifest {
  let m
  try {
    m = JSON.parse(raw)
  } catch {
    fail('INVALID')
  }
  if (!m || !Number.isInteger(m.version)) fail('INVALID')
  if (m.version !== 1) fail('VERSION')
  if (
    typeof m.workspaceId !== 'string' ||
    !validId(m.workspaceId) ||
    !validGoal(m.goal) ||
    !Array.isArray(m.history) ||
    m.revision !== m.history.length
  )
    fail('INVALID')
  if (m.turns !== undefined) {
    if (!Array.isArray(m.turns)) fail('INVALID')
    const ids = new Set<string>()
    for (const turn of m.turns) {
      if (
        !turn ||
        !validId(turn.id) ||
        ids.has(turn.id) ||
        !validId(turn.thread) ||
        !validGoal({ text: turn.text }) ||
        !turn.text.trim() ||
        typeof turn.reply !== 'string' ||
        !turn.reply.trim() ||
        turn.reply.length > 12000 ||
        !Array.isArray(turn.files) ||
        turn.files.length > 5 ||
        turn.files.some(
          (name: unknown) => typeof name !== 'string' || !name || name.length > 255,
        ) ||
        (turn.plan !== undefined && turn.plan !== true) ||
        (turn.stopped !== undefined && turn.stopped !== true) ||
        (turn.tags !== undefined &&
          (!Array.isArray(turn.tags) ||
            !turn.tags.length ||
            turn.tags.length > 8 ||
            turn.tags.some(
              (tag: unknown) =>
                typeof tag !== 'string' || tag.length > 260 || !/^(?:[$@].+|\/compact)$/.test(tag),
            ) ||
            (turn.tags.includes('/compact') &&
              (turn.tags.length !== 1 || turn.plan || turn.stopped || turn.files.length)))) ||
        Object.keys(turn).length !==
          5 + Number(!!turn.plan) + Number(!!turn.tags) + Number(!!turn.stopped)
      )
        fail('INVALID')
      ids.add(turn.id)
    }
  }
  if (m.studioThreads !== undefined && (
    !m.studioThreads || typeof m.studioThreads !== 'object' || Array.isArray(m.studioThreads) ||
    Object.entries(m.studioThreads).some(([studio, thread]) => !validId(studio) || !validId(thread))
  )) fail('INVALID')
  if (m.threadMeta !== undefined) {
    const threads = new Set(m.turns?.map((t: ChatTurn) => t.thread))
    if (
      !m.threadMeta ||
      Array.isArray(m.threadMeta) ||
      typeof m.threadMeta !== 'object' ||
      Object.entries(m.threadMeta).some(
        ([id, v]: [string, any]) =>
          !threads.has(id) ||
          !v ||
          typeof v !== 'object' ||
          Array.isArray(v) ||
          Object.keys(v).some((k) => !['title', 'pinned'].includes(k)) ||
          (v.title !== undefined &&
            (typeof v.title !== 'string' || !v.title.trim() || v.title.length > 120)) ||
          (v.pinned !== undefined && typeof v.pinned !== 'boolean'),
      )
    )
      fail('INVALID')
  }
  if (m.useGoalInChat !== undefined && typeof m.useGoalInChat !== 'boolean') fail('INVALID')
  if (m.archivedThreads !== undefined) {
    const threads = new Set(m.turns?.map((turn: ChatTurn) => turn.thread))
    if (
      !Array.isArray(m.archivedThreads) ||
      new Set(m.archivedThreads).size !== m.archivedThreads.length ||
      m.archivedThreads.some((id: unknown) => !threads.has(id))
    )
      fail('INVALID')
  }
  if (m.archivedAt !== undefined) {
    const ids = new Set(m.archivedThreads)
    if (
      !m.archivedAt ||
      typeof m.archivedAt !== 'object' ||
      Array.isArray(m.archivedAt) ||
      Object.entries(m.archivedAt).some(
        ([id, at]) => !ids.has(id) || typeof at !== 'string' || !Number.isFinite(Date.parse(at)),
      )
    )
      fail('INVALID')
  }
  const t = m.tool
  if (
    t !== undefined &&
    (!t ||
      Object.keys(t).length !== 6 ||
      !validId(t.action) ||
      !validWidgets(t.type) ||
      !validId(t.provider) ||
      t.version !== 1 ||
      !units.includes(t.unit) ||
      !Number.isInteger(t.value) ||
      t.value < 0 ||
      t.value > 0xffffff)
  )
    fail('INVALID')
  const ids = new Set()
  for (const [i, r] of m.history.entries()) {
    if (
      !r ||
      !validId(r.id) ||
      ids.has(r.id) ||
      r.revision !== i + 1 ||
      typeof r.at !== 'string' ||
      !Number.isFinite(Date.parse(r.at)) ||
      typeof r.digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(r.digest)
    )
      fail('INVALID')
    ids.add(r.id)
  }
  if (
    m.artifacts !== undefined &&
    (!Array.isArray(m.artifacts) ||
      m.artifacts.some(
        (a: any) =>
          !a ||
          !validId(a.command) ||
          !validId(a.provider) ||
          !validId(a.generation) ||
          !Number.isSafeInteger(a.revision) ||
          a.revision < 0 ||
          a.revision > m.revision ||
          !Number.isSafeInteger(a.version) ||
          a.version < 1 ||
          typeof a.at !== 'string' ||
          !Number.isFinite(Date.parse(a.at)) ||
          (a.kind === 'txt'
            ? Object.keys(a).length !== 13 ||
              a.format !== 1 ||
              !validId(a.action) ||
              !/^[0-9a-f]{64}$/.test(a.source)
            : !['rgba', 'gzip'].includes(a.kind) || !Number.isInteger(a.value)) ||
          !Number.isSafeInteger(a.bytes) ||
          a.bytes < 1 ||
          a.bytes > outputLimit ||
          typeof a.id !== 'string' ||
          !/^[a-f0-9-]{36}$/.test(a.id) ||
          typeof a.sha !== 'string' ||
          !/^[0-9a-f]{64}$/.test(a.sha) ||
          typeof a.source !== 'string',
      ))
  )
    fail('INVALID')
  const files = new Set<string>()
  if (m.cancelled !== undefined && !Array.isArray(m.cancelled)) fail('INVALID')
  for (const record of m.cancelled ?? []) {
    if (
      !validId(record?.command) ||
      !validId(record.generation) ||
      Object.keys(record).length !== 2 ||
      ids.has(record.command)
    )
      fail('INVALID')
    ids.add(record.command)
  }
  for (const a of m.artifacts ?? []) {
    if (ids.has(a.command) || files.has(a.id)) fail('INVALID')
    ids.add(a.command)
    files.add(a.id)
  }
  return m
}

export function manifestPath(directory: string) {
  return join(directory, 'workspace.taichu.json')
}

// Captures directory identity once. No write handle or command API for desktop indexing.
export function manifestReader(directory: string) {
  const path = manifestPath(directory)
  const identity = fs.statSync(directory, { bigint: true })
  // Only repeated read-only snapshots opt into the fast path. Commits always reread bytes.
  let cached: { stamp: string; raw: string } | undefined
  function read(allowCached = false) {
    const dir = fs.statSync(directory, { bigint: true })
    if (dir.dev !== identity.dev || dir.ino !== identity.ino) fail('CHANGED')
    const info = fs.lstatSync(path, { throwIfNoEntry: false, bigint: true })
    if (!info) fail('NOT_FOUND')
    if (!info.isFile() || info.nlink !== 1n) fail('INVALID')
    const stamp = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
    if (allowCached && cached?.stamp === stamp) return cached.raw
    const raw = fs.readFileSync(path, 'utf8')
    cached = { stamp, raw }
    return raw
  }
  return read
}
