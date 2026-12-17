import { fail, validEndpoint, type ModelRequest, type Snapshot } from '../shared/protocol.ts'
import { selectModel } from '../shared/piRuntime.ts'
import { askModel } from './agent/text.ts'

export function modelSession(
  snapshot: () => Snapshot,
  busy: () => boolean,
  publishSnapshot: () => void,
) {
  let checkingModel = false
  return async (x: ModelRequest) => {
    const s = snapshot()
    if (
      x.workspaceId !== s.workspaceId ||
      x.epoch !== s.epoch ||
      typeof x.apply !== 'boolean' ||
      !validEndpoint(x.endpoint)
    )
      fail('DENIED')
    if (checkingModel || busy()) fail('MODEL_BUSY')
    checkingModel = true
    try {
      // Reattaching an already selected relay must not silently send another billable probe.
      if (!(x.rebind === true && x.apply && x.endpoint.relayToken))
        await askModel('Reply with the JSON object {"ok":true}.', AbortSignal.timeout(16000), {
          kind: 'structured',
          endpoint: x.endpoint,
        }).catch(() => fail('MODEL_FAILED'))
      if (x.apply) {
        if (busy()) fail('MODEL_BUSY')
        selectModel(x.endpoint)
        publishSnapshot()
      }
      return { snapshot: snapshot() }
    } finally {
      checkingModel = false
    }
  }
}
