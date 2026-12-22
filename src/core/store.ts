import { manifestReader, manifestPath, parse } from '../shared/manifest.ts'
import fs from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fail, validGoal, validId } from '../shared/protocol.ts'
import type {
  ChatTurn,
  ThreadChange,
  Tool,
  Artifact,
  Manifest,
  Save,
  SaveResult,
  Snapshot,
} from '../shared/protocol.ts'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
// One process owns this directory. The manifest is the only durable source of truth.
export function workspace(directory: string, create: boolean) {
  const path = manifestPath(directory)
  const epoch = randomUUID()
  const read = manifestReader(directory)
  function persist(next: Manifest, previous?: string) {
    const temp = join(directory, '.taichu-' + randomUUID() + '.tmp')
    const data = JSON.stringify(next) + '\n'
    try {
      fs.writeFileSync(temp, data, { mode: 0o600, flag: 'wx', flush: true })
      if (previous === undefined) {
        // Exclusive creation: never overwrite a file that appeared during startup.
        fs.copyFileSync(temp, path, fs.constants.COPYFILE_EXCL)
      } else {
        if (read() !== previous) fail('CHANGED')
        fs.renameSync(temp, path)
      }
    } finally {
      fs.rmSync(temp, { force: true })
    }
    return data
  }
  if (create) {
    if (fs.lstatSync(path, { throwIfNoEntry: false })) fail('EXISTS')
    persist({ version: 1, workspaceId: randomUUID(), revision: 0, goal: { text: '' }, history: [] })
  }
  let raw = read()
  let data = parse(raw)
  // A fresh opaque identity on every change, including deletion, feedback and Core restart.
  let turnsKey = randomUUID()
  function commit(next: Manifest) {
    raw = persist(next, raw)
    if (next.turns !== data.turns) turnsKey = randomUUID()
    data = next
  }
  function snapshot(fresh = false): Snapshot {
    const current = read(!fresh)
    if (current !== raw) {
      parse(current)
      fail('CHANGED')
    }
    return { ...data, directory, epoch, pid: process.pid, turnsKey }
  }
  function save(x: Save): SaveResult {
    if (x.workspaceId !== data.workspaceId) fail('CHANGED')
    if (
      !validId(x.id) ||
      !Number.isSafeInteger(x.base) ||
      x.base < 0 ||
      !validGoal(x.goal) ||
      (x.useInChat !== undefined && typeof x.useInChat !== 'boolean') ||
      Object.keys(x).length !== (x.useInChat === undefined ? 5 : 6)
    )
      fail('INVALID_INPUT')
    const before = snapshot()
    const digest = hash(
      JSON.stringify([x.workspaceId, x.op, x.base, x.goal.text, ...(x.useInChat ? [true] : [])]),
    )
    if (
      data.artifacts?.some((a) => a.command === x.id) ||
      data.cancelled?.some((a) => a.command === x.id)
    )
      fail('ID_MISMATCH')
    const prior = data.history.find((r) => r.id === x.id)
    if (prior) {
      if (digest !== prior.digest) fail('ID_MISMATCH')
      return { receipt: prior, replayed: true, snapshot: before }
    }
    if (x.base !== data.revision) fail('CONFLICT')
    const revision = data.revision + 1
    const receipt = { id: x.id, revision, digest, at: new Date().toISOString() }
    const next = {
      ...data,
      goal: x.goal,
      useGoalInChat: x.useInChat && x.goal.text.trim() ? true : undefined,
      revision,
      history: [...data.history, receipt],
    }
    commit(next)
    return { snapshot: snapshot(), receipt, replayed: false }
  }
  function cancel(command: string, generation: string) {
    snapshot()
    if (data.cancelled?.some((a) => a.command === command)) return
    if (
      data.history.some((r) => r.id === command) ||
      data.artifacts?.some((a) => a.command === command)
    )
      fail('ID_MISMATCH')
    const next = { ...data, cancelled: [...(data.cancelled ?? []), { command, generation }] }
    commit(next)
  }
  function publish(artifact: Artifact) {
    snapshot()
    if (data.cancelled?.some((a) => a.command === artifact.command)) fail('CANCELLED')
    const next = { ...data, artifacts: [...(data.artifacts ?? []), artifact] }
    commit(next)
  }
  function setTool(tool?: Tool) {
    snapshot()
    const next = { ...data, tool }
    commit(next)
  }
  function appendTurn(turn: ChatTurn, studio?: { key: string; copy?: { thread: string; id: string } }) {
    const turns = [...(data.turns ?? []), turn]
    if (studio?.copy) turns.push({ ...turn, ...studio.copy })
    const next = { ...data, turns }
    if (studio) next.studioThreads = { ...data.studioThreads, [studio.key]: studio.copy?.thread ?? turn.thread }
    commit(next)
  }
  function recordOutcome(id: string, line: string) {
    const turn = data.turns?.find((t) => t.id === id)
    if (!turn) return false
    const next = {
      ...data,
      turns: data.turns!.map((t) =>
        t === turn ? { ...t, reply: (t.reply + '\n' + line).slice(0, 12000) } : t,
      ),
    }
    commit(next)
    return true
  }
  // A restore followed by another archive must change the identity even within one clock tick.
  let lastArchive = 0
  function changeThread(x: ThreadChange) {
    const s = snapshot()
    if (s.epoch !== x.epoch || s.workspaceId !== x.workspaceId) fail('CHANGED')
    const ids = new Set(s.archivedThreads)
    const last = s.turns?.findLast((t) => t.thread === x.thread)
    if (!last || last.id !== x.last || ids.has(x.thread) !== x.archived) fail('CHAT_CHANGED')
    if (x.archived && (x.action === 'restore' || x.action === 'delete')) {
      const at =
        s.archivedAt && Object.hasOwn(s.archivedAt, x.thread) ? s.archivedAt[x.thread] : null
      if (at !== x.expectedArchivedAt) fail('CHAT_CHANGED')
      if (at) lastArchive = Math.max(lastArchive, Date.parse(at))
    }
    const threadMeta = { ...data.threadMeta }
    if (['pin', 'unpin', 'rename'].includes(x.action)) {
      const meta = { ...(Object.hasOwn(threadMeta, x.thread) ? threadMeta[x.thread] : {}) }
      if (x.action === 'rename') {
        if (typeof x.title !== 'string' || !x.title.trim() || x.title.length > 120)
          fail('INVALID_INPUT')
        meta.title = x.title.trim()
      } else meta.pinned = x.action === 'pin'
      const next = { ...data, threadMeta: { ...threadMeta, [x.thread]: meta } }
      commit(next)
      return
    }
    if (x.action === 'delete') delete threadMeta[x.thread]
    if (x.action === 'archive' && !x.archived) ids.add(x.thread)
    else if ((x.action === 'restore' && x.archived) || x.action === 'delete') ids.delete(x.thread)
    else fail('INVALID_INPUT')
    const turns = x.action === 'delete' ? s.turns!.filter((t) => t.thread !== x.thread) : s.turns
    if (x.action === 'archive') lastArchive = Math.max(Date.now(), lastArchive + 1)
    const archivedAt = { ...data.archivedAt, [x.thread]: new Date(lastArchive).toISOString() }
    if (x.action !== 'archive') delete archivedAt[x.thread]
    const studioThreads = x.action === 'delete' && data.studioThreads
      ? Object.fromEntries(Object.entries(data.studioThreads).filter(([, thread]) => thread !== x.thread))
      : data.studioThreads
    const next = { ...data, turns, threadMeta, archivedThreads: [...ids], archivedAt, studioThreads }
    commit(next)
  }
  return { snapshot, save, cancel, publish, setTool, appendTurn, recordOutcome, changeThread }
}
