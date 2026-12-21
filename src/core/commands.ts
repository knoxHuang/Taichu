import { randomUUID } from 'node:crypto'
import { compatible } from '../shared/controls.ts'
import { inputLimit } from '../shared/capabilities.ts'
import {
  validId,
  fail,
  type Snapshot,
  type ActionIntent,
  type ExtensionRequest,
  type Result,
} from '../shared/protocol.ts'
import type { providerHost } from './providers.ts'
import type { proposals } from './proposals.ts'
import type { execution } from './execution.ts'

export function commands(
  snapshot: () => Snapshot,
  host: ReturnType<typeof providerHost>,
  tasks: ReturnType<typeof execution>,
  claimed: (command: string) => boolean,
) {
  const tickets = new Map<
    string,
    { intent: ActionIntent; expires: number; proposal?: boolean; saved?: Snapshot['tool'] }
  >()
  const spentDraws = new Map<string, string>()
  const retired = new Map<string, string>()
  function dropTickets(generation: string, target?: string) {
    for (const [key, { intent }] of tickets)
      if (intent.generation === generation && (!target || intent.target === target))
        tickets.delete(key)
  }
  function revoke(generation: string) {
    for (const seen of [spentDraws, retired])
      for (const [id, owner] of seen) if (owner === generation) seen.delete(id)
    dropTickets(generation)
  }
  function validate(i: ActionIntent, s: Snapshot) {
    if (
      !i ||
      typeof i !== 'object' ||
      Object.keys(i).length !== ('previewSeq' in i ? 8 : 7) ||
      !validId(i.command) ||
      !validId(i.target) ||
      i.workspaceId !== s.workspaceId ||
      i.revision !== s.revision
    )
      fail('DENIED')
    const p = host.lookup(i.generation)
    if (p.kind !== 'studio' && claimed(i.command)) fail('ID_MISMATCH')
    if (s.cancelled?.some((a) => a.command === i.command)) fail('CANCELLED')
    if (
      s.revocations?.some(
        (r) => r.generation === i.generation && r.target === i.target && !r.verified,
      )
    )
      fail('VIEW_PENDING')
    if (!p.enabled || !p.ready) fail('DISABLED')
    if (
      'previewSeq' in i &&
      (p.kind !== 'canvas' ||
        i.action !== p.action ||
        typeof i.previewSeq !== 'number' ||
        !Number.isSafeInteger(i.previewSeq) ||
        i.previewSeq < 1)
    )
      fail('INVALID_INPUT')
    if (p.kind === 'studio') {
      if (
        !('input' in i) ||
        typeof i.input !== 'string' ||
        i.target !== s.workspaceId ||
        i.action !== p.action ||
        'previewSeq' in i
      )
        fail('DENIED')
      if (i.input.length > 900000) fail('INPUT_LIMIT')
      return p
    }
    if (p.kind === 'record') {
      if (
        !('input' in i) ||
        i.target !== s.workspaceId ||
        i.action !== p.action ||
        typeof i.input !== 'string'
      )
        fail('DENIED')
      if (i.input.length > inputLimit) fail('INPUT_LIMIT')
      return p
    }
    if (!('value' in i)) fail('DENIED')
    if (!Number.isInteger(i.value) || i.value < p.min || i.value > p.max) fail('INVALID_INPUT')
    if (i.action !== p.action || !host.mounted(p.id, i.target)) fail('DENIED')
    return p
  }

  const check = (i: ActionIntent) => {
    const p = validate(i, snapshot())
    if (p.kind === 'studio') fail('DENIED')
    return p
  }
  function canSave(id: string) {
    return !spentDraws.has(id) && !retired.has(id) && !tasks.find(id) && !claimed(id)
  }
  async function handle(
    x: ExtensionRequest, agent: ReturnType<typeof proposals>, beforeWrite?: () => void,
  ): Promise<Result> {
    if (x.op === 'cancel') {
      const state = snapshot()
      if (
        spentDraws.has(x.command) ||
        state.history.some((r) => r.id === x.command) ||
        state.artifacts?.some((a) => a.command === x.command)
      )
        fail('DENIED')
      const job = tasks.find(x.command)
      if (
        job &&
        job.intent.generation === x.generation &&
        job.intent.workspaceId === x.workspaceId
      ) {
        tasks.cancel(x.command, x.generation)
      } else {
        if (job) fail('DENIED')
        const pending = Array.from(tickets.entries()).filter(
          ([, t]) =>
            t.intent.command === x.command &&
            t.intent.workspaceId === x.workspaceId &&
            t.intent.generation === x.generation,
        )
        if (!pending.length) fail('DENIED')
        if (host.lookup(x.generation).kind !== 'canvas') tasks.cancel(x.command, x.generation)
        for (const [key] of pending) tickets.delete(key)
      }
      retired.set(x.command, x.generation)
      return { snapshot: snapshot() }
    }
    if (x.op === 'authorize' || x.op === 'confirm' || x.op === 'reuse') {
      if (Object.keys(x).length !== 2) fail('DENIED')
      const s = snapshot()
      const p = validate(x.intent, s)
      if (p.kind !== 'canvas' && x.op !== 'authorize') fail('DENIED')
      const active = tasks.find(x.intent.command)
      if (
        active &&
        (active.intent.generation !== x.intent.generation ||
          active.intent.action !== x.intent.action ||
          active.intent.target !== x.intent.target)
      )
        fail('ID_MISMATCH')
      const saved = x.op === 'reuse' ? s.tool : undefined
      if (
        x.op === 'reuse' &&
        (!saved || p.kind !== 'canvas' || !compatible(saved, p) || saved.action !== x.intent.action)
      )
        fail('DENIED')
      if (retired.has(x.intent.command)) fail('CANCELLED')
      for (const [key, t] of tickets) if (t.expires <= Date.now()) tickets.delete(key)
      if (tickets.size >= 128) fail('BUSY')
      if (x.op === 'confirm') {
        if ('previewSeq' in x.intent) fail('DENIED')
        agent.confirm(x.intent)
      }
      const ticket = randomUUID()
      tickets.set(ticket, {
        proposal: x.op === 'confirm',
        saved,
        intent: x.intent,
        expires: Date.now() + 10000,
      })
      return { snapshot: s, ticket }
    }
    if (x.op !== 'execute') fail('INVALID_INPUT')
    const t = tickets.get(x.ticket)
    tickets.delete(x.ticket)
    if (!t || t.expires <= Date.now() || Object.keys(x).some((k) => !['op', 'ticket'].includes(k)))
      fail('DENIED')
    const i = t.intent,
      s = snapshot(),
      p = validate(i, s)
    if (retired.has(i.command)) fail('CANCELLED')
    if (t.saved && s.tool !== t.saved) fail('DENIED')
    if (spentDraws.has(i.command)) fail('ID_MISMATCH')
    if (p.kind === 'canvas' && i.action === p.action && 'value' in i) {
      if (tasks.find(i.command)) fail('BUSY')
      if (
        s.history.some((r) => r.id === i.command) ||
        s.artifacts?.some((a) => a.command === i.command)
      )
        fail('ID_MISMATCH')
      if (t.proposal) agent.dispatch(i)
      // Sequence numbers belong to a mounted preview. Never parse an opaque command ID.
      if (i.previewSeq !== undefined) {
        host.advancePreview(p.id, i.target, i.previewSeq)
      }
      // Reusing a saved tool spends a distinct grant, even for a sequenced preview.
      if (i.previewSeq === undefined || t.saved) spentDraws.set(i.command, i.generation)
      return { snapshot: s, draw: { command: i.command, value: i.value, generation: i.generation } }
    }
    if (p.kind === 'studio' && 'input' in i && !t.proposal) return tasks.studio(i, p, beforeWrite)
    if (t.proposal || p.kind !== 'record' || !('input' in i)) fail('DENIED')
    return tasks.execute(i, p, check)
  }
  return { check, canSave, revoke, dropTickets, handle }
}
