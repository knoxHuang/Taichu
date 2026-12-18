import { askPi, type SteeringPort } from './pi/rpc.ts'
import { askCodex } from './codex.ts'
import { modelEndpoint } from '../../shared/piRuntime.ts'
import type { ModelEndpoint, UsageListener } from '../../shared/protocol.ts'

export function askModel(
  message: string,
  signal: AbortSignal,
  mode:
    | { kind: 'structured'; endpoint?: ModelEndpoint }
    | {
        kind: 'chat'
        system: string
        onText: (text: string) => void
        steer?: SteeringPort
        onUsage?: UsageListener
      } = {
    kind: 'structured',
  },
) {
  const endpoint = mode.kind === 'structured' && mode.endpoint ? mode.endpoint : modelEndpoint()
  return endpoint.agent === 'codex'
    ? askCodex(endpoint, message, signal, mode.kind === 'chat' ? mode : undefined)
    : askPi(message, signal, mode)
}
