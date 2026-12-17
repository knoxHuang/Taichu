import { request } from './client.ts'
import {
  codeOf,
  fail,
  type PublicationLookup,
  type Artifact,
  type Result,
  type ActionIntent,
  type RecordIntent,
  type Snapshot,
  type Provider,
} from './protocol.ts'

export async function resolvePublication(
  directory: string,
  intent: RecordIntent,
  p: Pick<Provider, 'id' | 'version'>,
): Promise<PublicationLookup> {
  const { snapshot, artifact, replayed, running } = await request(directory, {
    op: 'resolve',
    intent,
    provider: p.id,
    version: p.version,
  })
  if (snapshot.workspaceId !== intent.workspaceId) fail('CHANGED')
  if (artifact) {
    if (
      artifact.command !== intent.command ||
      artifact.provider !== p.id ||
      artifact.version !== p.version ||
      artifact.revision !== intent.revision ||
      replayed !== true ||
      running !== undefined
    )
      fail('PROTOCOL')
    return { snapshot, artifact, replayed }
  }
  if (typeof running !== 'boolean' || replayed !== undefined) fail('PROTOCOL')
  return { snapshot, running }
}

// Keep the original diagnostic for CLI and distinguish a failed lookup from a failed dispatch.
export class UnconfirmedPublication extends Error {}

type ExecutionReply = { snapshot: Snapshot } & (
  | { artifact: Artifact; replayed: boolean; draw?: never }
  | { draw: NonNullable<Result['draw']>; artifact?: never; replayed?: never }
)

// Only called for explicit commands from a trusted local user. Tickets stay outside the renderer.
export async function authorized(
  directory: string,
  intent: ActionIntent,
  mode: 'confirm' | 'reuse' | 'authorize' = 'authorize',
  cached?: Snapshot,
): Promise<ExecutionReply> {
  if ('input' in intent && mode !== 'authorize') throw Error('DENIED')
  const grant = 'input' in intent ? { op: 'authorize' as const, intent } : { op: mode, intent }
  const { ticket, snapshot: granted } = await request(directory, grant, { cached })
  if (!ticket) throw Error('DENIED')
  try {
    const result = await request(directory, { op: 'execute', ticket }, { cached: granted })
    const { snapshot, artifact, draw, replayed } = result
    if (snapshot.workspaceId !== intent.workspaceId) fail('UNKNOWN')
    if (
      draw &&
      !artifact &&
      draw.command === intent.command &&
      draw.generation === intent.generation &&
      'value' in intent &&
      draw.value === intent.value
    )
      return { snapshot, draw }
    if (
      artifact &&
      !draw &&
      artifact.command === intent.command &&
      artifact.revision === intent.revision &&
      typeof replayed === 'boolean'
    )
      return { snapshot, artifact, replayed }
    fail('UNKNOWN')
  } catch (error) {
    // A lost response says nothing about commit. Never replay the write here.
    if (codeOf(error) !== 'OFFLINE') throw error
    const provider = granted.extensions?.find((p) => p.generation === intent.generation)
    if (!('input' in intent)) throw error
    try {
      if (!provider || !granted.protocolVersion) fail('UNKNOWN')
      const result = await resolvePublication(directory, intent, provider)
      if (!result.artifact) fail('UNKNOWN')
      return result
    } catch (cause) {
      throw new UnconfirmedPublication(codeOf(cause), { cause })
    }
  }
}
