import type { OperationSpec } from '../shared/protocol.ts'

export type ToolContract = Pick<OperationSpec, 'name' | 'version' | 'effect'>
export type StudioReview = {
  data?: import('../shared/studio.ts').DataAccess
  id: string
  action: string
  tools: ToolContract[]
}

// Keep historical namespaces reserved even if their package is absent from the build.
const aliases = new Map([['video', 'videopack']])
const reserved = new Set(['workspace', 'compute', 'mcp', 'read', 'adjust'])
export function validReview({ id, action, tools, data }: StudioReview) {
  return (
    (data === undefined || data === 'read' || data === 'write' || data === 'export') &&
    typeof id === 'string' &&
    typeof action === 'string' &&
    /^[a-z][a-z0-9-]{0,47}$/.test(id) &&
    !reserved.has(action) &&
    (aliases.get(action) ?? action) === id &&
    Array.isArray(tools) &&
    new Set(tools.map((t) => t?.name)).size === tools.length &&
    tools.every(
      (t) =>
        typeof t?.name === 'string' &&
        t.name.startsWith(action + '_') &&
        /^[a-z][a-z0-9_-]{0,63}$/.test(t.name) &&
        t.effect === 'read' &&
        Number.isSafeInteger(t.version) &&
        t.version > 0,
    )
  )
}

// Old name-only grants can only denote their original v1 identity.
export function legacyOwner(name: string, effect: OperationSpec['effect']) {
  if (name === 'workspace_status' && effect === 'read') return 'workspace'
  if (name.startsWith('compute_') && effect === 'compute') return name.slice(8)
  if (effect === 'read') return aliases.get(name.split('_')[0])
}
