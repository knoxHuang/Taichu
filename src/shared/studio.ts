// Professional workspaces extend the reviewed registry, never the user's manifest with code.
export type DataAccess = 'read' | 'write' | 'export'
// Only reviewed properties of one selected object. Bounds and values use integer ticks.
export type DraftSpec = {
  aliases?: string[]
  deltaUnit?: string
  example?: string
  id: string
  label: string
  unit: string
  scale: number
  min: number
  max: number
  description: string
}
export type StudioSelection = {
  label: string
  target: string
  base: number
  values: Record<string, number>
  recent?: string
  apply: (property: string, value: number) => void
  undo: () => void
}
export const jsonAssetLimit = 64 * 1024
export type StudioProvider = {
  draft?: DraftSpec[]
  data?: DataAccess
  id: string
  version: number
  generation: string
  action: string
  kind: 'studio'
  title: string
  description: string
  requires: string[]
  permission: 'project'
  ready: boolean
  enabled: boolean
  unavailable?: 'disabled' | 'dependency' | 'load' | 'view'
  sequence?: number
  saved?: boolean
  projects?: string[]
}
export type FileKind = 'image' | 'video' | 'audio' | 'subtitle' | 'data'
export type StudioAsset = {
  id: string
  name: string
  ext: string
  kind: FileKind
  sha: string
  bytes: number
  created: number
  width?: number
  height?: number
  duration?: number
  frames?: number
  hasAudio?: boolean
  colorSpace?: string
  samples?: number
  proxy?: string
  poster?: string
  internal?: boolean
  origin: string
}
export type JobPhase =
  | 'queued'
  | 'running'
  | 'checking'
  | 'ready'
  | 'failed'
  | 'cancelled'
  | 'unknown'
export type StudioConversationRef = { thread: string; after?: string; attached?: true }
export type StudioJob = {
  conversation?: StudioConversationRef
  id: string
  command: string
  created: number
  started?: number
  ended?: number
  method: string
  label: string
  target: string
  base: number
  signature: string
  stop?: 'pause' | 'cancel'
  phase: JobPhase
  progress: number
  detail?: string
  provider: string
  external?: string
  retryOf?: string
  parent?: string
  adoptedRevision?: number
  adoptedVersion?: number
  version?: number
  cost: number
  recipe?: { request?: Record<string, unknown>; inputs?: string; brief?: string }
  output?: unknown
  media?: string
  sidecar?: string
}
export type SavedVersion = { id: number; at: number; parent: number; current: boolean }
export type StudioState = {
  reviewKeys?: Record<string, string>
  versions?: SavedVersion[]
  revision: number
  project?: unknown
  assets: StudioAsset[]
  jobs: StudioJob[]
  canUndo: boolean
  canRedo: boolean
  sequence: number
  profiles?: MediaProfile[]
  services?: Record<string, string>
}
export type StudioScope = {
  approvalVersion?: string
  forceConfirm?: true
  workspaceId: string
  epoch: string
  generation: string
  base: number
  id: string
  projectId?: string
}
export type StudioCall = {
  conversation?: StudioConversationRef
  method: string
  args?: unknown
  command: string
}
// A reviewed pack supplies the file list. Only Desktop selects a destination.
export type DeliveryGroup = {
  selection: unknown
  label: string
  detail: string
  evidence: unknown
  files: { id: string; name: string }[]
}
export type DeliveryProgress = {
  groups: DeliveryGroup[]
  states: ('ready' | 'pending' | 'new')[]
  message?: string
}
export type StudioResponse = {
  delivery?: DeliveryGroup[]
  progress?: DeliveryProgress
  missing?: boolean
  overview?: { title?: string }
  preview?: unknown
  state?: StudioState
  job?: string
  media?: string
  replayed?: boolean
  error?: string
  cancelled?: true
}
export type StudioInput = StudioCall & {
  base: number
  epoch: string
  file?: string
  link?: StudioLink
  projectId?: string
}
export type StudioRead = {
  op: 'studioRead'
  overview?: boolean
  workspaceId: string
  epoch: string
  generation: string
  media?: string
  projectId?: string
}

export const validStudioProjectId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
export const studioProjectKey = (id: string, projectId?: string) =>
  projectId ? id + '/' + projectId : id
export const assetUrl = (scope: Pick<StudioScope, 'epoch' | 'generation' | 'projectId'>, id: string) =>
  'taichu-media://' + scope.epoch + '/' + scope.generation + '/' + id +
  (scope.projectId ? '?project=' + scope.projectId : '')
export const activeJob = (j: StudioJob) => ['running', 'queued', 'checking'].includes(j.phase)

export type MediaProfile = {
  id: string
  name: string
  kind: 'video' | 'image' | 'review'
  base: string
  model: string
  reference: boolean
  maxFrames: number
  hasKey: boolean
}
// Ephemeral trusted transport, never part of the project document or tool schemas.
export type StudioLink = {
  port: number
  nonce: string
  models?: { id: string; model: string }[]
}
