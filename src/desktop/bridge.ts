import type { ThreadSummary } from '../shared/threads.ts'
import type {
  MediaProfileDraft,
  MediaProfileResult,
  VideoModelAction,
  VideoModelResult,
} from '../shared/videoModels.ts'
import type {
  AgentInstall,
  Runner,
  ModelEntry,
  ModelAction,
  ModelResult,
} from '../shared/models.ts'
import type {
  Approval,
  ApprovalMode,
  ThreadChange,
  Offer,
  ChatRequest,
  EditorRequest,
  EditorResult,
  StopChat,
  Artifact,
  Intent,
  Snapshot,
  ViewOutcome,
  Tool,
} from '../shared/protocol.ts'

export type Workspace = Pick<Snapshot, 'workspaceId' | 'directory'>
export type Destination =
  | 'create'
  | 'open'
  | 'temporary'
  | Workspace
  | { newName: string }
  | { createAtMissing: number }
export type ArchiveEntry = ThreadSummary & { at?: string }
export type ArchiveGroup = Workspace & {
  temporary: boolean
  epoch: string
  entries: ArchiveEntry[]
}
export type ModelSettings = {
  contextWindow?: number
  entries: ModelEntry[]
  agents: AgentInstall[]
  runner: Runner
  active?: string
  error?: string
  health?: 'unknown' | 'online' | 'offline'
}
export type Publication = {
  provider: string
  command: string
  generation: string
} & ({ phase: 'pending' | 'uncertain' } | { phase: 'published'; resultId: string })
export type DesktopState = {
  personalization?: { text: string; enabled: boolean }
  approval?: Approval
  reuseTurns?: true
  publications?: Publication[]
  models?: ModelSettings
  archives: ArchiveGroup[]
  snapshot?: Snapshot
  recent: Workspace[]
  temporary?: boolean
  online: boolean
  notice: string
  missingWorkspace?: { directory: string; request: number }
}

// Renderer commands never include an authorization ticket, worker path or raw Core operation.
type Values = Omit<Intent, 'workspaceId' | 'generation'>
type Input = Omit<Values, 'previewSeq' | 'value'> & { input: string }
export type ProviderAction =
  | { op: 'mount' | 'unmount'; target: string }
  | { op: 'enable' | 'disable' }
  | { op: 'cancel' | 'remember' | 'dismiss'; command: string }
  | { op: 'resolve'; command: string }
  | { op: 'feedback' | 'revise'; command: string; value: number }
  | {
      op: 'propose'
      command: string
      target: string
      revision: number
      value: number
      edit: number
      text: string
    }
  | {
      op: 'undone'
      command: string
      target: string
      revision: number
      value: number
      sourceCommand: string
    }
  | {
      op: 'viewAck'
      command: string
      target: string
      edit: number
      value: number
      outcome: ViewOutcome
      reading: string
    }
  | ({ op: 'suggest'; goal: string } & Input)
  | ({ op: 'run' } & Input)
  | ({ op: 'confirm' | 'reuse' | 'run' } & Values)

export type DesktopAction = { workspaceId: string } & (
  | { op: 'refreshSkills' }
  | { op: 'readResult'; target: string }
  | { op: 'forget'; command: string }
  | (ProviderAction & { generation: string })
)

export type ChatResult = {
  createdStudio?: string
  studioProjectId?: string
  studioConversation?: import('../shared/studio.ts').StudioConversationRef
  studioNext?: import('../shared/protocol.ts').StudioCreationNext
  error?: string
  settings?: { page: 'models'; id?: string } | { page: 'agents' }
  offer?: Offer
  deferred?: true
}

export interface Desktop {
  library(
    request: import('../shared/composition.ts').LibraryRequest,
    callId?: string,
  ): Promise<import('../shared/composition.ts').LibraryResult>
  stopLibrary(callId: string): void
  setApproval(version: string, mode: ApprovalMode): Promise<{ error?: string; cancelled?: true }>
  studio(
    scope: import('../shared/studio.ts').StudioScope,
    call?: import('../shared/studio.ts').StudioCall,
    read?: 'overview',
  ): Promise<import('../shared/studio.ts').StudioResponse>
  listen(fn: (v: DesktopState) => void): () => void
  choose(target: Destination): Promise<Workspace | 'temporary' | undefined>
  savePersonalization(text: string, enabled: boolean): Promise<{ error?: string }>
  save(
    target: Workspace,
    id: string,
    base: number,
    text: string,
    useInChat?: boolean,
  ): Promise<{ revision?: number; error?: string }>
  model(action: ModelAction): Promise<ModelResult>
  videoModel(action: VideoModelAction): Promise<VideoModelResult>
  configureMedia(draft: MediaProfileDraft): Promise<MediaProfileResult>
  changeThread(target: Workspace, change: ThreadChange): Promise<{ error?: string }>
  chat(
    target: Workspace,
    request: ChatRequest | StopChat,
    stream?: (delta: string) => void,
    view?: (edit: EditorRequest, live: () => boolean) => Promise<EditorResult>,
    creationProgress?: (progress: import('../shared/protocol.ts').StudioCreationProgress) => void,
  ): Promise<ChatResult>
  dirty(value: boolean): void
  refresh(): Promise<void>
  extension(data: DesktopAction): Promise<{
    error?: string
    tool?: Tool
    explanation?: string
    suggestion?: string
    body?: string
    running?: boolean
    artifact?: Artifact
    draw?: Pick<Intent, 'command' | 'value' | 'generation'>
  }>
}
