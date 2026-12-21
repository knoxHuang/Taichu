import type { StudioProvider } from '../shared/studio.ts'
import { inputLimit, outputLimit } from '../shared/capabilities.ts'
import {
  fail,
  validId,
  type ActionIntent,
  type RecordIntent,
  type ArtifactMeta,
  type Provider,
  type Snapshot,
  type Result,
  type PublicationLookup,
} from '../shared/protocol.ts'
import { digest, readArtifact, publish } from './artifacts.ts'
import type { workspace } from './store.ts'
import type { providerHost } from './providers.ts'

export function execution(
  store: ReturnType<typeof workspace>,
  host: ReturnType<typeof providerHost>,
  snapshot: () => Snapshot,
  changed: () => void,
  studio: (intent: RecordIntent, p: StudioProvider, beforeWrite?: () => void) => Promise<Result>,
) {
  const jobs = new Map<
    string,
    { intent: RecordIntent; controller: AbortController; transient: boolean }
  >()
  // Lookups are read-only, including after a restart or the removal of a provider.
  function metadata(i: RecordIntent, p: Pick<Provider, 'id' | 'version'>): ArtifactMeta {
    return {
      provider: p.id,
      generation: i.generation,
      version: p.version,
      command: i.command,
      revision: i.revision,
      kind: 'txt',
      format: 1,
      action: i.action,
      source: digest(Buffer.from(i.input)),
    }
  }
  function resolve(i: RecordIntent, p: Pick<Provider, 'id' | 'version'>): PublicationLookup {
    const s = snapshot()
    if (
      !i ||
      s.workspaceId !== i.workspaceId ||
      !validId(i.command) ||
      !validId(p.id) ||
      !validId(i.action) ||
      !validId(i.target) ||
      !Number.isInteger(p.version) ||
      typeof i.input !== 'string' ||
      i.input.length > inputLimit ||
      i.target !== s.workspaceId
    )
      fail('DENIED')
    return lookup(s, metadata(i, p))
  }

  function lookup(s: Snapshot, meta: ArtifactMeta): PublicationLookup {
    if (s.history.some((r) => r.id === meta.command)) fail('ID_MISMATCH')
    const prior = s.artifacts?.find((a) => a.command === meta.command)
    if (prior) {
      if (
        prior.kind !== meta.kind ||
        prior.version !== meta.version ||
        prior.provider !== meta.provider ||
        prior.source !== meta.source ||
        prior.revision !== meta.revision ||
        prior.action !== meta.action ||
        prior.format !== meta.format
      )
        fail('ID_MISMATCH')
      readArtifact(s.directory, prior)
      return { snapshot: s, artifact: prior, replayed: true }
    }
    return { snapshot: s, running: jobs.has(meta.command) }
  }

  // A computation has the same resource limit and revocation scope whether
  // the caller wants a transient result or a new published artifact.
  function reserve(i: RecordIntent, transient: boolean) {
    if (jobs.has(i.command)) fail('BUSY')
    if (
      jobs.size >= 4 ||
      Array.from(jobs.values()).filter((job) => job.intent.generation === i.generation).length >= 2
    )
      fail('TASK_BUSY')
    const controller = new AbortController()
    jobs.set(i.command, { intent: i, controller, transient })
    return controller
  }
  async function compute(
    i: RecordIntent,
    signal: AbortSignal,
    check: (i: ActionIntent) => Provider,
    checkOnly = false,
  ) {
    check(i)
    const controller = reserve(i, true)
    const attempt = AbortSignal.any([signal, controller.signal])
    try {
      const data = await host.record(i.generation, i.input, attempt, checkOnly)
      if (attempt.aborted) fail('CANCELLED')
      check(i)
      return data
    } finally {
      jobs.delete(i.command)
    }
  }

  async function execute(
    i: RecordIntent,
    p: Provider,
    check: (i: ActionIntent) => Provider,
  ): Promise<Result> {
    const s = snapshot()
    const meta = metadata(i, p)
    const previous = lookup(s, meta)
    if (previous.artifact) return previous
    if (previous.running) fail('BUSY')
    const controller = reserve(i, false)
    let artifact
    try {
      changed()
      const bytes = await host.record(i.generation, i.input, controller.signal)
      if (controller.signal.aborted) fail('CANCELLED')
      // No await between the last target check and the durable receipt.
      check(i)
      artifact = publish(s.directory, meta, bytes)
      store.publish(artifact)
    } finally {
      jobs.delete(i.command)
      changed()
    }
    return { snapshot: snapshot(), artifact, replayed: false }
  }
  // Manual exports come from a saved Core revision, never a renderer file path.
  function publishText(meta: ArtifactMeta, bytes: Buffer) {
    const s = snapshot()
    if (
      !validId(meta.generation) ||
      !validId(meta.provider) ||
      !validId(meta.command) ||
      meta.revision !== s.revision ||
      s.cancelled?.some((c) => c.command === meta.command)
    )
      fail('CHANGED')
    if (!bytes.length || bytes.length > outputLimit) fail('OUTPUT_LIMIT')
    const previous = lookup(s, meta)
    if (previous.artifact) return previous.artifact
    if (previous.running) fail('BUSY')
    const artifact = publish(s.directory, meta, bytes)
    store.publish(artifact)
    changed()
    return artifact
  }
  // A durable refusal to publish does not imply the process has stopped.
  function cancel(command: string, generation: string) {
    const job = jobs.get(command)
    try {
      store.cancel(command, generation)
    } finally {
      job?.controller.abort()
    }
  }
  return {
    studio,
    publishText,
    reserve,
    release: (id: string) => jobs.delete(id),
    working: () => jobs.size > 0,
    cancel,
    compute,
    execute,
    resolve,
    find: (command: string) => jobs.get(command),
    running: () =>
      Array.from(jobs.values())
        .filter((job) => !job.transient)
        .map(({ intent: { command, generation } }) => ({ command, generation })),
    abort(generation?: string) {
      for (const job of jobs.values())
        if (!generation || job.intent.generation === generation) job.controller.abort()
    },
  }
}
