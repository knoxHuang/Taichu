import type { Snapshot, Provider } from '../../shared/protocol.ts'
import type { ProviderAction } from '../../desktop/bridge.ts'
export function call(s: Snapshot, p: Provider, action: ProviderAction) {
  return window.taichu.extension({
    ...action,
    workspaceId: s.workspaceId,
    generation: p.generation,
  })
}
