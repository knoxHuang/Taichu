import { authorized, resolvePublication, UnconfirmedPublication } from '../shared/actions.ts'
import { fail, type RecordIntent, type Snapshot, type Provider } from '../shared/protocol.ts'
import type { Publication, Workspace } from './bridge.ts'

const identity = (s: Workspace) => JSON.stringify([s.directory, s.workspaceId])
export function publicationSessions(emit: () => void) {
  // One desktop-owned command per workspace and provider. No parameters or
  // tickets cross into the renderer when it reconnects.
  type Entry = { state: Publication; intent?: RecordIntent; version: number }
  const sessions = new Map<string, Map<string, Entry>>()
  function publications(s: Workspace) {
    return Array.from(sessions.get(identity(s))?.values() ?? [], (entry) => entry.state)
  }

  function bind(
    snapshot: Snapshot,
    provider: Provider | undefined,
    current: () => Snapshot | undefined,
    confirmResult: (title: string, input: string) => Promise<boolean>,
  ) {
    const { directory } = snapshot
    const key = identity(snapshot)
    const session = sessions.get(key) ?? new Map<string, Entry>()
    const name = provider?.id
    const own = name ? session.get(name) : undefined
    function completed(entry: Entry, resultId: string) {
      entry.state = { ...entry.state, phase: 'published', resultId }
      delete entry.intent
    }
    async function publish(intent: RecordIntent) {
      if (!provider || !name) fail('DISABLED')
      // Reserve before opening the dialog, including while the renderer reloads.
      const pending = session.get(name)
      if (pending && pending.state.phase !== 'published') fail('TASK_BUSY')
      const state: Publication = {
        provider: provider.id,
        command: intent.command,
        generation: intent.generation,
        phase: 'pending',
      }
      const entry: Entry = { state, intent, version: provider.version }
      sessions.set(key, session)
      session.set(name, entry)
      emit()
      try {
        if (provider.kind !== 'record' || !(await confirmResult(provider.title, intent.input)))
          fail('CANCELLED')
        const live = current()
        if (
          !live ||
          live.revision !== intent.revision ||
          !live.extensions?.some((q) => q.generation === intent.generation && q.ready)
        )
          fail('CHANGED')
        const { artifact } = await authorized(directory, intent, 'authorize', live)
        if (!artifact) fail('UNKNOWN')
        completed(entry, artifact.id)
        return { artifact }
      } catch (error) {
        if (
          error instanceof UnconfirmedPublication ||
          (error instanceof Error && error.message === 'UNKNOWN')
        ) {
          entry.state = { ...state, phase: 'uncertain' }
          fail('UNKNOWN')
        }
        if (pending) session.set(name, pending)
        else session.delete(name)
        throw error
      } finally {
        emit()
      }
    }

    async function reconcile(command: string) {
      if (!name || !own?.intent || own.state.phase !== 'uncertain' || own.state.command !== command)
        fail('DENIED')
      if (!snapshot.protocolVersion) fail('PROTOCOL')
      const result = await resolvePublication(directory, own.intent, {
        id: own.state.provider,
        version: own.version,
      })
      if (!current() || session.get(name) !== own || own.state.phase !== 'uncertain')
        fail('CHANGED')
      if (!result.running) {
        if (result.artifact) completed(own, result.artifact.id)
        else session.delete(name)
        emit()
      }
      return { artifact: result.artifact, running: result.running }
    }
    function checkCancel(command: string, generation: string) {
      if (
        own?.state.phase !== 'pending' ||
        own.state.command !== command ||
        own.state.generation !== generation
      )
        fail('DENIED')
    }
    return { publish, reconcile, checkCancel }
  }
  return { bind, publications }
}
