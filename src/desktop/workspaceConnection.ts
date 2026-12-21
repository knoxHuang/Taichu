import { open, request, subscribe } from '../shared/client.ts'
import { codeOf, errors, fail, type Snapshot } from '../shared/protocol.ts'
import type { Workspace } from './bridge.ts'

export function workspaceConnection(options: {
  emit: () => void
  prepare: (start: Snapshot) => Promise<void>
  release: () => void
  remember: (entry: Workspace) => void
  destroyed: () => boolean
  changingModel: () => boolean
}) {
  const { emit } = options
  let snapshot: Snapshot | undefined
  let online = false,
    serial = 0,
    activeConnection = 0,
    notice = ''
  let missingWorkspace: { directory: string; request: number } | undefined
  let disconnect: (() => void) | undefined
  let retry: NodeJS.Timeout | undefined
  function close() {
    serial++
    clearTimeout(retry)
    activeConnection = 0
    options.release()
    disconnect?.()
    disconnect = undefined
    online = false
    snapshot = undefined
    notice = ''
    missingWorkspace = undefined
  }
  async function attach(directory: string, create = false, expected?: string) {
    const generation = ++serial
    clearTimeout(retry)
    let candidate: Snapshot | undefined
    let active = false,
      ended = false
    try {
      const start = await open(directory, create, { summary: true })
      if (expected && start.workspaceId !== expected) fail('CHANGED')
      if (generation !== serial || options.destroyed()) return
      await options.prepare(start)
      if (generation !== serial || options.destroyed()) return
      const result = await subscribe(directory, {
        change(s) {
          candidate = s
          if (active && generation === activeConnection) {
            if (s.epoch !== start.epoch || s.workspaceId !== start.workspaceId) return offline()
            if (snapshot && (s.sequence ?? 0) <= (snapshot.sequence ?? 0)) return
            snapshot = s
            // Applying a model also commits the desktop preference before it is shown as active.
            if (!options.changingModel()) emit()
          }
        },
        closed() {
          ended = true
          if (active && generation === activeConnection) offline()
        },
      })
      if (generation !== serial || options.destroyed()) {
        result.close()
        return
      }
      if (
        ended ||
        !candidate ||
        candidate.workspaceId !== start.workspaceId ||
        candidate.epoch !== start.epoch
      ) {
        result.close()
        fail('CHANGED')
      }
      options.release()
      disconnect?.()
      disconnect = result.close
      activeConnection = generation
      active = true
      snapshot = candidate
      online = true
      notice = ''
      missingWorkspace = undefined
      const entry = { directory: snapshot.directory, workspaceId: snapshot.workspaceId }
      options.remember(entry)
      emit()
      return entry
    } catch (e) {
      if (generation !== serial) return
      const code = codeOf(e)
      if (!create && code === 'NOT_FOUND' && (snapshot?.directory !== directory || online)) {
        notice = ''
        missingWorkspace = { directory, request: generation }
        emit()
        return
      }
      missingWorkspace = undefined
      notice = errors[code]
      if (snapshot && !online) offline(notice)
      else emit()
    }
  }
  function offline(reason = errors.OFFLINE) {
    options.release()
    activeConnection = 0
    online = false
    notice = reason
    disconnect?.()
    clearTimeout(retry)
    if (snapshot && !options.destroyed()) {
      const { directory, workspaceId } = snapshot
      retry = setTimeout(() => attach(directory, false, workspaceId), 800)
    }
    emit()
  }
  async function refresh() {
    const s = snapshot,
      generation = activeConnection
    if (!s || !online) {
      emit()
      return
    }
    try {
      const next = (await request(s.directory, { op: 'open' }, { cached: s })).snapshot
      if (activeConnection !== generation) return
      if (next.workspaceId !== s.workspaceId || next.epoch !== s.epoch) return offline()
      if ((next.sequence ?? 0) >= (snapshot!.sequence ?? 0)) {
        snapshot = next
        notice = ''
        emit()
      }
    } catch (e) {
      if (activeConnection === generation) offline(errors[codeOf(e)])
    }
  }

  return {
    attach,
    refresh,
    close,
    get online() {
      return online
    },
    get snapshot() {
      return snapshot
    },
    get generation() {
      return activeConnection
    },
    get missingWorkspace() {
      return missingWorkspace
    },
    get notice() {
      return notice
    },
  }
}
