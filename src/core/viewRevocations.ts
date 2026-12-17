import { valueLabel } from '../shared/controls.ts'
import {
  fail,
  type ExtensionRequest,
  type Intent,
  type ViewRevocation,
} from '../shared/protocol.ts'
import type { providerHost } from './providers.ts'

// One reversible AI draw per mounted canvas. Never transfer a restore to a new instance.
export function viewRevocations(
  host: ReturnType<typeof providerHost>,
  dropTickets: (generation: string, target: string) => void,
  notify: () => void,
) {
  type Draw = Pick<ViewRevocation, 'command' | 'generation' | 'target' | 'initial' | 'baseEdit'>
  const draws = new Map<string, Draw>()
  const states = new Map<string, ViewRevocation>()
  const timers = new Map<string, NodeJS.Timeout>()

  function forget(generation: string, target?: string) {
    for (const [command, draw] of draws) {
      if (draw.generation !== generation || (target && draw.target !== target)) continue
      clearTimeout(timers.get(command))
      timers.delete(command)
      states.delete(command)
      draws.delete(command)
    }
  }
  function freeze({ command, generation }: Pick<Intent, 'command' | 'generation'>) {
    const draw = draws.get(command)
    if (!draw || draw.generation !== generation) return false
    if (states.has(command)) return true
    dropTickets(generation, draw.target)
    const state: ViewRevocation = { ...draw, frozenAt: Date.now(), phase: 'pending' }
    states.set(command, state)
    // Request a fresh read on timeout. Elapsed time never releases the write barrier.
    timers.set(
      command,
      setTimeout(() => {
        if (states.get(command) !== state) return
        states.set(command, { ...state, phase: 'timeout' })
        try {
          notify()
        } catch {
          // If the workspace changed externally, keep writes blocked.
        }
      }, 1500).unref(),
    )
    return true
  }

  function acknowledge(x: Extract<ExtensionRequest, { op: 'viewAck' }>) {
    const { command, generation, target, value, edit, outcome, reading } = x
    const state = states.get(command)
    const p = host.lookup(generation)
    if (
      !state ||
      state.verified ||
      state.target !== target ||
      state.generation !== generation ||
      p.kind !== 'canvas' ||
      !x.mountKey ||
      !host.ownsMount(p.id, target, x.mountKey) ||
      !Number.isSafeInteger(edit) ||
      !Number.isInteger(value) ||
      value < p.min ||
      value > p.max ||
      !['untouched', 'restored', 'superseded'].includes(outcome) ||
      (outcome !== 'superseded' && value !== state.initial) ||
      (outcome === 'untouched' ? edit !== state.baseEdit : edit <= state.baseEdit) ||
      (outcome === 'restored' && edit < state.baseEdit + 2)
    )
      fail('DENIED')
    if (reading !== valueLabel(p, value)) fail('BAD_OUTPUT')
    clearTimeout(timers.get(command))
    timers.delete(command)
    states.set(command, {
      ...state,
      phase: 'verified',
      verified: { outcome, value, edit, at: Date.now() },
    })
  }
  return {
    track({ generation, target, command }: Intent, initial: number, baseEdit: number) {
      forget(generation, target)
      draws.set(command, { generation, target, command, initial, baseEdit })
    },
    freeze,
    acknowledge,
    forget,
    snapshot: () => (states.size ? Array.from(states.values()) : undefined),
    stop: () => timers.forEach((timer) => clearTimeout(timer)),
  }
}
