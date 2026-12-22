import type { Library, LibraryRequest, LibraryResult } from './composition.ts'
import type { StudioRead, StudioResponse, StudioProvider, StudioAsset, StudioCall, StudioConversationRef } from './studio.ts'
import { validModelId, validName } from './models.ts'
import type { Tool } from './controls.ts'
import type { Provider } from './capabilities.ts'
export type { Provider, NumericProvider, RecordProvider } from './capabilities.ts'
export type { Tool } from './controls.ts'
export type Goal = { text: string }
export type Save = {
  op: 'save'
  workspaceId: string
  id: string
  base: number
  goal: Goal
  useInChat?: boolean
}
export const approvalModes = ['chat', 'ask', 'auto', 'full'] as const
export type ApprovalMode = (typeof approvalModes)[number]
export type Approval = { mode: ApprovalMode; version: string }
export function validApproval(value: unknown): value is ApprovalMode {
  return approvalModes.some((mode) => mode === value)
}
export function autoPreview(mode: ApprovalMode) {
  return mode === 'auto' || mode === 'full'
}
export type ChatPick = string
export type ChatTurn = {
  tags?: string[]
  id: string
  thread: string
  text: string
  files: string[]
  reply: string
  stopped?: true
  plan?: true
}
export type ModelEndpoint = {
  agent?: 'codex'
  port: number
  modelId: string
  name: string
  relayToken?: string
  remote?: boolean
}
export type ModelRequest = {
  op: 'model'
  workspaceId: string
  epoch: string
  endpoint: ModelEndpoint
  apply: boolean
  rebind?: boolean
}
export type WanRequest = {
  op: 'wan'
  workspaceId: string
  epoch: string
  port: number | null
}
export function validEndpoint(x: ModelEndpoint) {
  return (
    !!x &&
    Number.isInteger(x.port) &&
    x.port >= 1024 &&
    x.port <= 65535 &&
    validModelId(x.modelId) &&
    validName(x.name) &&
    (x.agent === undefined ||
      (x.agent === 'codex' &&
        x.remote === true &&
        !!x.relayToken &&
        x.modelId.startsWith('codex/'))) &&
    (x.remote === undefined || typeof x.remote === 'boolean') &&
    (x.relayToken === undefined ||
      (typeof x.relayToken === 'string' && /^[0-9a-f]{64}$/.test(x.relayToken)))
  )
}
// Both components are validated IDs, which cannot contain a colon.
export const viewKey = (generation: string, target: string) => generation + ':' + target
export type CanvasState = {
  background?: true
  edit?: number
  generation: string
  target: string
  value: number
  revision: number
}
export type Offer = CanvasState & { command: string; tool: Tool; automaticVersion?: string }
export type ViewOutcome = 'restored' | 'untouched' | 'superseded'
export type ViewRevocation = Pick<Intent, 'generation' | 'target' | 'command'> & {
  initial: number
  baseEdit: number
  frozenAt: number
  phase: 'pending' | 'timeout' | 'verified'
  verified?: { outcome: ViewOutcome; edit: number; value: number; at: number }
}
export type OperationSpec = {
  name: string
  description: string
  version: number
  effect: 'read' | 'preview' | 'compute' | 'external'
  inputSchema: { type: 'object'; [key: string]: unknown }
}
export type ToolRequest = { workspaceId: string; epoch: string; accessKey?: string } & (
  | { op: 'listTools' }
  | { op: 'callTool'; name: string; args: unknown; revision: number; id: string }
)
export type EditorRequest = { target: string } & (
  | { phase: 'read' }
  | { phase: 'creationBrief'; title: string; text: string; previous?: string }
  | { phase: 'create'; summary: string; confirmedBrief?: true }
  | { phase: 'review' | 'apply'; change: Adjustment; summary: string }
)
export type EditorResult =
  | { approved: true }
  | { editBrief: true }
  | { reading: Adjustment }
  | { error: 'CHANGED' | 'DENIED' | 'UNKNOWN' }
export type EditorBridge = (request: EditorRequest, signal?: AbortSignal) => Promise<EditorResult>
export type EditorState =
  | { kind: 'canvas'; target: string }
  | {
      kind: 'studio'
      bindingId?: string
      label: string
      target: string
      generation: string
      projectId?: string
      base: number
      values: Record<string, number>
      recent?: string
    }
export type Adjustment =
  | { kind: 'canvas'; value: number }
  | { kind: 'studio'; values: Record<string, number> }
export type ChatRequest = {
  approvalVersion?: string
  discover?: true
  approval?: ApprovalMode
  editor?: EditorState
  studioTarget?: { generation: string; projectId?: string }
  steer?: true
  picks?: ChatPick[]
  canvases?: CanvasState[]
  modelGeneration: string
  op: 'chat'
  workspaceId: string
  epoch: string
  id: string
  thread: string
  parent: string | null
  plan?: boolean
  goalRevision?: number
  personalization?: string
  retryOf?: string
  text: string
  files: { name: string; text: string }[]
}
export type StopChat = Pick<ChatRequest, 'workspaceId' | 'epoch' | 'id'> & { op: 'stopChat' }
export type ThreadMeta = { title?: string; pinned?: boolean }
export type ThreadChange = {
  title?: string
  op: 'thread'
  action: 'archive' | 'restore' | 'delete' | 'rename' | 'pin' | 'unpin'
  workspaceId: string
  epoch: string
  thread: string
  last: string
  archived: boolean
  expectedArchivedAt?: string | null
}
export type Request =
  | ModelRequest
  | WanRequest
  | ThreadChange
  | ChatRequest
  | ToolRequest
  | StopChat
  | Save
  | ExtensionRequest
  | { op: 'subscribe'; catalog?: true; reuseTurns?: true }
  | { op: 'open' | 'capture' }
export type Receipt = { id: string; revision: number; digest: string; at: string }
export type Manifest = {
  version: 1
  workspaceId: string
  goal: Goal
  revision: number
  history: Receipt[]
  turns?: ChatTurn[]
  studioThreads?: Record<string, string>
  threadMeta?: Record<string, ThreadMeta>
  archivedThreads?: string[]
  archivedAt?: Record<string, string>
  useGoalInChat?: boolean
  artifacts?: Artifact[]
  cancelled?: Pick<Intent, 'command' | 'generation'>[]
  tool?: Tool
}
export const protocolVersion = 5

// The peer must have time to report a timeout before the caller gives up.
export function requestTimeout(op: Request['op'], side: 'client' | 'server') {
  switch (op) {
    case 'library':
    case 'chat':
      return 95000
    case 'listTools':
    case 'callTool':
      return side === 'server' ? 20000 : 25000
    case 'model':
    case 'suggest':
    case 'propose':
    case 'feedback':
      return 25000
    default:
      return 5000
  }
}
export const editorReplyTimeout = 6000

// One completed model request, never the cumulative conversation or billing total.
export type ContextUsage = { used: number; limit?: number }
export type UsageListener = (usage: ContextUsage | undefined) => void
export function tokenCount(n: unknown): number | undefined {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined
}
export function contextUsage(total: unknown, capacity?: unknown): ContextUsage | undefined {
  const used = tokenCount(total)
  if (!used) return
  const limit = tokenCount(capacity)
  return limit && limit >= used ? { used, limit } : { used }
}

export type Snapshot = Manifest & {
  library?: Library
  contextUsage?: Record<string, ContextUsage & { turn: string }>
  studios?: StudioProvider[]
  protocolVersion?: number
  pi?: boolean
  chatEnabled?: boolean
  approvalSupported?: true
  modelGeneration?: string
  nativeTools?: true
  steering?: true
  shortcuts?: {
    commands: string[]
    skills: { id: string; name: string; description: string; sources: string[] }[]
  }
  agent?: { name: string; model: string; port: number; modelId: string; remote?: boolean }
  epoch: string
  pid: number
  directory: string
  extensions?: Provider[]
  diagnostics?: string[]
  sequence?: number
  catalogRevision?: number
  turnsKey?: string
  running?: Pick<Intent, 'command' | 'generation'>[]
  revocations?: ViewRevocation[]
}
// Catalog references are local to one workspace and one Core incarnation.
export function catalogKey(s: Snapshot) {
  return s.catalogRevision === undefined
    ? undefined
    : JSON.stringify([s.workspaceId, s.epoch, s.catalogRevision])
}
export type StudioCreationProgress = 'preparing' | 'saving'
export type StudioCreationNext = Pick<StudioCall, 'method' | 'args'> & { base: number }
export type Result = {
  libraryResult?: LibraryResult
  studio?: StudioResponse
  media?: StudioAsset
  operations?: OperationSpec[]
  modelResponded?: true
  createdStudio?: string
  studioProjectId?: string
  studioConversation?: StudioConversationRef
  studioNext?: StudioCreationNext
  toolResult?: string
  snapshot: Snapshot
  offer?: Offer
  receipt?: Receipt
  replayed?: boolean
  running?: boolean
  tool?: Tool
  explanation?: string
  body?: string
  suggestion?: string
  ticket?: string
  artifact?: Artifact
  instance?: string
  mountKey?: string
  draw?: Pick<Intent, 'command' | 'value' | 'generation'>
}
// These replies are authoritative. Absence of an artifact alone never proves non-publication.
export type PublicationLookup = { snapshot: Snapshot } & (
  | { artifact: Artifact; replayed: true; running?: never }
  | { running: boolean; artifact?: never; replayed?: never }
)
export type SaveResult = { snapshot: Snapshot; receipt: Receipt; replayed: boolean }
export const errors = {
  PACK_CONFLICT: '能力包或内容已更新，请重新打开核对。未覆盖其他修改。',
  PACK_EXISTS: '名称、标识或目标目录已存在，请更换后再试。',
  PACK_INVALID: '请检查名称、标识、组件或模型返回的方案。',
  PACK_STORAGE: '无法读取或保存本机能力包，请检查目录和可用空间。',
  PACK_MODEL: '请先在设置中连接直连的本机 Pi 模型。',
  PACK_LIMIT: '内容超过当前能力包的存储限制，请缩短后再保存。',
  CATALOG_LIMIT: '工具目录超出限制，请减少启用的工具。',
  TOOL_OUTPUT_LIMIT: '工具回执超过 8192 字节，请缩小输入范围。',
  TOOL_FAILED: '工具未完成，请核对目标和实际状态。未自动重试。',
  TOOL_MODE: '本轮工具仅限本机模型和当前目标。请移除附件、额外引用或计划模式。',
  CHAT_ECHO: '模型只重复了问题，未保存这次回复。可修改问题后重试。',
  MODEL_BUSY: '请先完成或取消当前对话和提案，再切换模型。',
  MODEL_FAILED: '模型连接失败，请检查服务地址、密钥和模型 ID。',
  CHAT_COMPACT: '最近一轮过长，无法在当前上下文预算内压缩。原对话已保留。',
  SKILL_LIMIT: '所选技能正文合计超过 48 KiB，请减少技能或缩短正文。',
  CHAT_WAIT: '将在当前回复结束后处理。',
  CHAT_REFERENCE: '引用已变化或不可用，请移除后重新选择。',
  CHAT_BUDGET: '引用的文本和附件合计超过 8 KB，请减少引用。',
  CHAT_BUSY: '工作区正在回复，请等待或停止当前回复。',
  CHAT_CHANGED: '对话已更新，请核对最后一条消息后重试。',
  PREVIEW_DECLINED: '未批准预览，画布未修改。',
  APPROVAL: '当前批准策略不允许本次操作，请检查输入框旁的批准策略。',
  CHAT_INVALID: '消息或引用文件超出限制，请缩短内容。',
  PI_FAILED: '本地 Pi 未配置或未返回有效结果。',
  MISSING: '当前能力无法安全完成该指令，请检查目标、参数或所需能力。',
  NOT_FOUND: '未找到太初工作区，请先新建。',
  EXISTS: '该目录已有工作区，请选择打开。',
  INVALID: '工作区清单损坏，已停止写入。请检查原文件。',
  VERSION: '工作区版本不兼容，未迁移文件。',
  CHANGED: '工作区已被外部修改，请重新打开并核对。',
  TASK_BUSY: '已有任务正在执行，请稍后重试。',
  VIEW_PENDING: '撤权后尚未核实画布，已暂停写入。',
  PROTOCOL: 'Core 与客户端协议不兼容。请重启工作区的 Core 并使用匹配的客户端。',
  UNKNOWN: '连接中断，发布结果待核对。',
  BUSY: '工作区已由另一 Core 管理。',
  DENIED: '未获准连接该工作区。',
  INVALID_INPUT: '请求无效。项目偏好最多 4000 个字符。',
  CONFLICT: '其他入口已更新项目偏好。你的输入已保留，请核对后再保存。',
  ID_MISMATCH: '同一命令编号不能用于不同输入。',
  DISABLED: '扩展未就绪或已停用。',
  CANCELLED: '任务已取消，未发布结果。',
  TIMEOUT: '操作超时，未发布结果。',
  INPUT_LIMIT: '动作参数最多 4000 个字符。',
  OUTPUT_LIMIT: '结果超过 65536 字节，未发布。请缩小输入范围。',
  ACTION_INPUT: '参数与动作要求不符，请检查 JSON 格式和字段。',
  BAD_OUTPUT: '输入或产物校验失败。',
  NO_RENDERER: '没有可用的渲染环境。',
  OFFLINE: 'Core 连接中断，请重新连接并核对保存结果。',
  IO: '无法读写工作区，请检查目录、权限或磁盘空间。',
}
export type Code = keyof typeof errors
export function fail(code: Code): never {
  throw new Error(code)
}
export function codeOf(error: unknown): Code {
  return error instanceof Error && Object.hasOwn(errors, error.message)
    ? (error.message as Code)
    : 'IO'
}
export const validId = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-zA-Z0-9_./-]{1,128}$/.test(s)
export function validGoal(g: unknown): g is Goal {
  return (
    !!g &&
    typeof g === 'object' &&
    Object.keys(g).length === 1 &&
    'text' in g &&
    typeof g.text === 'string' &&
    g.text.length <= 4000
  )
}

type ArtifactIdentity = {
  provider: string
  generation: string
  version: number
  source: string
  command: string
  revision: number
}
// Legacy binary records can be reopened, but new publications must use the current format.
type LegacyArtifact = ArtifactIdentity & { kind: 'rgba' | 'gzip'; value: number }
export type ArtifactMeta = ArtifactIdentity & { kind: 'txt'; action: string; format: 1 }
export type Artifact = (ArtifactMeta | LegacyArtifact) & {
  id: string
  bytes: number
  sha: string
  at: string
}
export type Intent = {
  previewSeq?: number
  action: string
  workspaceId: string
  generation: string
  target: string
  value: number
  command: string
  revision: number
}
export type RecordIntent = Omit<Intent, 'value' | 'previewSeq'> & { input: string }
export type ActionIntent = Intent | RecordIntent
export type AgentRequest = { workspaceId: string; command: string } & (
  | {
      op: 'propose'
      generation: string
      target: string
      revision: number
      text: string
      current?: number
      edit?: number
    }
  | { op: 'revise'; value: number }
  | {
      op: 'undone'
      sourceCommand: string
      target: string
      generation: string
      value: number
      revision: number
    }
  | { op: 'feedback'; value: number }
  | { op: 'remember' | 'dismiss' | 'forget' }
)
export type ExtensionRequest =
  | LibraryRequest
  | StudioRead
  | { op: 'refreshSkills'; workspaceId: string }
  | (Pick<Intent, 'workspaceId' | 'generation' | 'target' | 'command' | 'value'> & {
      op: 'viewAck'
      mountKey: string
      edit: number
      outcome: ViewOutcome
      reading: string
    })
  | { op: 'resolve'; intent: RecordIntent; provider: string; version: number }
  | { op: 'readResult'; workspaceId: string; id: string }
  | { op: 'suggest'; intent: RecordIntent; goal: string }
  | AgentRequest
  | { op: 'confirm' | 'reuse'; intent: Intent }
  | { op: 'toggle'; workspaceId: string; generation: string; enable: boolean }
  | { op: 'authorize'; intent: ActionIntent }
  | { op: 'execute'; ticket: string }
  | { op: 'cancel'; workspaceId: string; generation: string; command: string }
  | { op: 'mount'; generation: string; workspaceId: string; instance: string }
