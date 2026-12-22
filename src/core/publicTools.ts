import type { OperationSpec } from '../shared/protocol.ts'
import type { DraftSpec } from '../shared/studio.ts'

export type ToolContract = Pick<OperationSpec, 'name' | 'version' | 'effect'>
export const draftTools = {
  read: 'read_draft',
  preview: 'adjust_draft',
  version: 2,
  requiresApproval: true,
} as const
export type StudioReview = {
  create?: { description: string; next?: string; multiple?: true; confirmBrief?: true }
  draft?: DraftSpec[]
  data?: import('../shared/studio.ts').DataAccess
  id: string
  action: string
  tools: ToolContract[]
}

function validProperty(d: DraftSpec) {
  const text = (s: string, limit: number) =>
    typeof s === 'string' && !!s.trim() && s.length <= limit && !/[\x00-\x1f\u2028\u2029]/.test(s)
  return (
    !!d &&
    Object.keys(d).every((key) =>
      [
        'id',
        'label',
        'unit',
        'scale',
        'min',
        'max',
        'description',
        'example',
        'aliases',
        'deltaUnit',
      ].includes(key),
    ) &&
    (d.aliases === undefined ||
      (Array.isArray(d.aliases) &&
        d.aliases.length <= 12 &&
        new Set(d.aliases).size === d.aliases.length &&
        d.aliases.every((word) => text(word, 40)))) &&
    (d.deltaUnit === undefined || text(d.deltaUnit, 40)) &&
    (d.example === undefined || text(d.example, 40)) &&
    typeof d.id === 'string' &&
    /^[a-z][a-z0-9_]{0,31}$/.test(d.id) &&
    [d.label, d.unit, d.description].every((s) => text(s, 160)) &&
    [d.min, d.max, d.scale].every(Number.isSafeInteger) &&
    d.min < d.max &&
    d.scale > 0 &&
    d.scale <= 10000
  )
}

// Keep historical namespaces reserved even if their package is absent from the build.
const aliases = new Map([['video', 'videopack']])
const reserved = new Set(['workspace', 'compute', 'mcp', 'read', 'adjust'])
export function validReview({ id, action, tools, data, draft, create }: StudioReview) {
  return (
    (create === undefined ||
      (create && data !== 'read' &&
        Object.keys(create).every((k) => ['description', 'next', 'multiple', 'confirmBrief'].includes(k)) &&
        (create.confirmBrief === undefined || create.confirmBrief === true) &&
        (create.multiple === undefined || (create.multiple === true && data === undefined)) &&
        (create.next === undefined ||
          (typeof create.next === 'string' && /^[a-z][a-zA-Z0-9]{0,39}$/.test(create.next))) &&
        typeof create.description === 'string' &&
        !!create.description.trim() && create.description.length <= 480 &&
        !/[\x00-\x1f]/.test(create.description))) &&
    (draft === undefined ||
      (data !== 'read' &&
        Array.isArray(draft) &&
        draft.length > 0 &&
        draft.length <= 16 &&
        new Set(draft.map((d) => d?.id)).size === draft.length &&
        draft.every(validProperty))) &&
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
