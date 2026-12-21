import { validReview } from './publicTools.ts'
import { randomUUID } from 'node:crypto'
import { inputLimit } from '../shared/capabilities.ts'
import { validControl, type Control } from '../shared/controls.ts'
import type { StudioProvider } from '../shared/studio.ts'
import type { Provider } from '../shared/protocol.ts'

import type { Bundle } from './pack.ts'

type Descriptor = {
  id: string
  action: string
  version: number
  api: number
  requires: string[]
  input: string
  output: string
  permission: string
  entry?: string
} & (
  | { kind: 'studio'; title: string; description: string }
  | { kind: 'record'; title: string; description: string; example: unknown }
  | { kind: 'canvas'; control: Control; min: number; max: number }
)
export type Extension = { provider: Provider | StudioProvider }

// Only static declarations from the reviewed build. A view never loads package code.
export function registry(bundled: Bundle[]) {
  const reviewed = new Map<string, Bundle['review']>()
  const diagnostics: string[] = []
  const entries = new Map<string, Extension>()
  const bad = new Set<string>()
  const byId = new Map<string, Descriptor>()
  const byAction = new Map<string, Descriptor>()
  const owners = new Map(
    bundled.flatMap(({ review }) =>
      review && validReview(review) ? [[review.action, review.id] as const] : [],
    ),
  )
  function add({ id: name, manifest, load, studio, review }: Bundle) {
    try {
      const m = JSON.parse(manifest)
      if (
        !m ||
        typeof m.id !== 'string' ||
        !Array.isArray(m.requires) ||
        !m.requires.every((v: unknown) => typeof v === 'string')
      )
        throw Error()
      if (
        m.id !== name ||
        (owners.has(m.action) && owners.get(m.action) !== name) ||
        (review &&
          (!studio || review.id !== name || review.action !== m.action || !validReview(review)))
      ) {
        diagnostics.push(name + ': incompatible owner')
        return
      }
      for (const other of [byId.get(m.id), byAction.get(m.action)]) {
        if (!other) continue
        bad.add(other.id)
        bad.add(m.id)
        diagnostics.push(name + ': duplicate')
      }
      if (review) reviewed.set(name, review)
      byId.set(m.id, m)
      byAction.set(m.action, m)
      if (
        m.api !== 1 ||
        m.version !== 1 ||
        !!load !== (m.kind === 'record') ||
        !!studio !== (m.kind === 'studio')
      ) {
        bad.add(m.id)
        diagnostics.push(name + ': incompatible')
      }
    } catch {
      diagnostics.push(name + ': invalid manifest')
    }
  }
  for (const pack of bundled) add(pack)
  function load(spec: Descriptor, chain: string[]): boolean {
    const { id, action, version, kind } = spec
    if (entries.has(id)) return true
    if (bad.has(id)) return false
    if (chain.includes(id)) {
      diagnostics.push(id + ': cycle')
      return false
    }
    for (const name of spec.requires) {
      const dep = byId.get(name)
      if (!dep || !load(dep, [...chain, id])) {
        bad.add(id)
        diagnostics.push(id + ': missing ' + name)
        return false
      }
    }
    if (
      !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
      typeof action !== 'string' ||
      !/^[a-z][a-z0-9-]{0,47}$/.test(action)
    ) {
      diagnostics.push(id + ': invalid control')
      return false
    }
    const identity = {
      id,
      action,
      version,
      requires: spec.requires,
      permission: spec.permission,
      generation: randomUUID(),
      enabled: true,
      ready: kind !== 'canvas',
    }
    if (kind === 'studio') {
      if (
        spec.permission !== 'project' ||
        spec.input !== 'document' ||
        spec.output !== (reviewed.get(id)?.data ? 'data' : 'media') ||
        spec.entry !== undefined ||
        typeof spec.title !== 'string' ||
        !spec.title.trim() ||
        spec.title.length > 80 ||
        typeof spec.description !== 'string' ||
        !spec.description.trim() ||
        spec.description.length > 240
      ) {
        diagnostics.push(id + ': invalid studio')
        return false
      }
      entries.set(id, {
        provider: {
          ...identity,
          kind,
          data: reviewed.get(id)?.data,
          draft: reviewed.get(id)?.draft,
          title: spec.title,
          description: spec.description,
          permission: 'project',
        },
      })
      return true
    }
    if (kind === 'record') {
      const { title, description } = spec
      const example = JSON.stringify(spec.example)
      if (
        typeof title !== 'string' ||
        !title.trim() ||
        title.length > 80 ||
        typeof description !== 'string' ||
        !description.trim() ||
        description.length > 240 ||
        !example ||
        example.length > inputLimit ||
        spec.permission !== 'publish-result' ||
        spec.input !== 'json' ||
        spec.output !== 'text' ||
        spec.entry !== undefined
      ) {
        diagnostics.push(id + ': invalid record')
        return false
      }
      // Keep the display projection for unversioned desktop clients.
      const provider = {
        ...identity,
        kind,
        title,
        description,
        example,
        control: { label: title, title, description },
      } as const
      entries.set(id, { provider })
      return true
    }
    const { control: c, min, max } = spec
    if (!validControl(c, min, max)) {
      diagnostics.push(id + ': invalid control')
      return false
    }
    if (
      kind !== 'canvas' ||
      spec.permission !== 'preview' ||
      spec.input !== c.unit ||
      spec.output !== 'value' ||
      spec.entry !== undefined
    ) {
      diagnostics.push(id + ': unsupported')
      return false
    }
    entries.set(id, { provider: { ...identity, control: c, kind, min, max } })
    return true
  }
  for (const spec of byId.values()) load(spec, [])
  return { entries, diagnostics }
}
