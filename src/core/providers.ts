import { randomUUID } from 'node:crypto'
import type { Socket } from 'node:net'
import { fail, validId, type Snapshot, type ExtensionRequest } from '../shared/protocol.ts'
import { runRecord } from './runRecord.ts'
import { bundled } from './bundled.ts'
import { registry } from './registry.ts'

export function providerHost(
  snapshot: () => Snapshot,
  changed: () => void,
  revoke: (generation: string, target?: string) => void,
  temporary = false,
  remember?: (id: string, enable: boolean) => void,
) {
  const { entries, diagnostics } = registry(temporary ? bundled.filter((b) => !b.studio) : bundled)
  const providers = Array.from(entries.values(), (e) => e.provider)
  let revision = 0
  type Mount = { socket: Socket; mountKey: string; latest: number }
  const views = new Map<string, Map<string, Mount>>()

  // Registry inserts dependencies before their consumers and rejects cycles.
  function refreshReadiness() {
    for (const p of providers) {
      p.unavailable = !p.enabled
        ? p.unavailable === 'load'
          ? 'load'
          : 'disabled'
        : p.requires.some((id) => !entries.get(id)?.provider.ready)
          ? 'dependency'
          : p.kind === 'canvas' && !views.has(p.id)
            ? 'view'
            : undefined
      p.ready = !p.unavailable
    }
  }
  function notify() {
    refreshReadiness()
    revision++
    changed()
  }
  refreshReadiness()
  function lookup(generation: string) {
    const found = providers.find((p) => p.generation === generation)
    if (!found) fail('DISABLED')
    return found
  }
  function invalidate(id: string, reason: 'disconnect' | 'disable') {
    const p = entries.get(id)!.provider
    if (!p.enabled) return
    p.enabled = reason === 'disconnect'
    revoke(p.generation)
    if (p.kind === 'canvas') {
      const mounts = views.get(id)
      views.delete(id)
      mounts?.forEach(({ socket }) => socket.destroy())
    }
    p.ready = false
    p.generation = randomUUID()
    for (const dep of providers) if (dep.requires.includes(id)) invalidate(dep.id, 'disable')
  }
  function mount(x: Extract<ExtensionRequest, { op: 'mount' }>, socket: Socket) {
    const p = lookup(x.generation)
    if (
      x.workspaceId !== snapshot().workspaceId ||
      !validId(x.instance) ||
      !p.enabled ||
      p.kind !== 'canvas'
    )
      fail('DENIED')
    const mounts = views.get(p.id) ?? new Map<string, Mount>()
    if (mounts.has(x.instance)) fail('BUSY')
    // Only the desktop holding the mount receives the readback credential.
    const mountKey = randomUUID()
    mounts.set(x.instance, { socket, mountKey, latest: 0 })
    views.set(p.id, mounts)
    socket.setTimeout(0)
    socket.once('close', () => {
      if (views.get(p.id)?.get(x.instance)?.socket !== socket) return
      mounts.delete(x.instance)
      if (mounts.size) revoke(p.generation, x.instance)
      else invalidate(p.id, 'disconnect')
      try {
        notify()
      } catch {
        /* external workspace edit; the next read will fail closed */
      }
    })
    notify()
    socket.write(JSON.stringify({ snapshot: snapshot(), instance: x.instance, mountKey }) + '\n')
  }

  function change(x: Extract<ExtensionRequest, { op: 'toggle' }>) {
    if (x.workspaceId !== snapshot().workspaceId || typeof x.enable !== 'boolean') fail('DENIED')
    const p = lookup(x.generation)
    if (x.enable !== p.enabled) {
      if (!x.enable) {
        remember?.(p.id, false)
        invalidate(p.id, 'disable')
      } else {
        if (p.requires.some((d) => !entries.get(d)?.provider.ready)) fail('DISABLED')
        remember?.(p.id, true)
        p.generation = randomUUID()
        p.enabled = true
      }
      notify()
    }
    return { snapshot: snapshot() }
  }
  return {
    reserved: new Set(bundled.map((b) => b.id)),
    configure(disabled: Set<string>, boot = false) {
      for (const p of providers) {
        if (disabled.has(p.id)) {
          if (boot) p.enabled = false
          else invalidate(p.id, 'disable')
        } else if (!boot && !p.enabled) {
          p.generation = randomUUID()
          p.enabled = true
        }
      }
      if (boot) refreshReadiness()
      else notify()
    },
    providers: providers.filter((p) => p.kind !== 'studio'),
    studios: providers.filter((p) => p.kind === 'studio'),
    review(id: string) {
      return bundled.find((b) => b.id === id)?.review
    },
    loadStudio(id: string) {
      const pack = bundled.find((b) => b.id === id)
      if (!pack?.studio) fail('DISABLED')
      return pack.studio()
    },
    diagnostics,
    revision: () => revision,
    async record(generation: string, input: string, signal: AbortSignal, checkOnly = false) {
      const p = lookup(generation)
      if (!p.ready || p.kind !== 'record') fail('DISABLED')
      try {
        return await runRecord(p.id, input, signal, checkOnly)
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === 'DISABLED' &&
          p.generation === generation &&
          p.enabled
        ) {
          invalidate(p.id, 'disable')
          p.unavailable = 'load'
          notify()
        }
        throw error
      }
    },
    lookup,
    mount,
    change,
    mounted: (id: string, target: string) => !!views.get(id)?.has(target),
    ownsMount: (id: string, target: string, key: string) =>
      !!key && views.get(id)?.get(target)?.mountKey === key,
    advancePreview(id: string, target: string, sequence: number) {
      const mount = views.get(id)?.get(target)
      if (!mount) fail('DENIED')
      if (sequence <= mount.latest) fail('ID_MISMATCH')
      mount.latest = sequence
    },
  }
}
